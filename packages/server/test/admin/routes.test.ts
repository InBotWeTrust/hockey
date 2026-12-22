import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { createJwt } from '../../src/auth/jwt.js';
import {
  createTestPool,
  createTestRedis,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
} from '../helpers/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';
const ADMIN_TG_ID = '432014500';

describe.skipIf(!hasIntegrationEnv)('/admin/*', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  let adminToken: string;
  let playerToken: string;
  let adminId: string;
  let playerId: string;

  beforeAll(async () => {
    const initPool = createTestPool();
    await resetDatabase(initPool);
    await applyMigrations(initPool, MIGRATIONS_DIR);
    await initPool.end();
    const redis = createTestRedis();
    await resetRedis(redis);
    redis.disconnect();

    app = await buildApp({
      config: loadConfig({
        DEPLOYMENT_ENV: 'dev',
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: '3000',
        LOG_LEVEL: 'warn',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET,
        REFRESH_SECRET,
        TELEGRAM_BOT_TOKEN: 'test-bot-token',
        DAILY_SEED_SECRET: 'daily-seed-secret-at-least-16!!',
      }),
    });
    pool = app.pg;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await pool.query(
      `truncate users, auth_providers, user_equipment, user_sticks,
              training_session, day_pool, period_log, shot_session, event_log,
              payments, admin_inventory_items, feedback_messages,
              push_delivery_log, push_subscriptions, user_push_preferences
              restart identity cascade`,
    );

    const admin = await findOrCreateTelegramUser(pool, {
      providerUid: ADMIN_TG_ID,
      displayName: 'Egor Admin',
      timezone: 'Europe/Moscow',
    });
    const player = await findOrCreateTelegramUser(pool, {
      providerUid: 'player-1',
      displayName: 'Regular Player',
      timezone: 'Europe/Moscow',
    });
    adminId = admin.id;
    playerId = player.id;

    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    adminToken = await jwt.issueAccessToken({ sub: adminId });
    playerToken = await jwt.issueAccessToken({ sub: playerId });
  });

  function auth(token: string) {
    return { authorization: `Bearer ${token}` };
  }

  it('versions economy drafts, validates them and schedules a checked revision only once',async()=>{
   const read=(token=adminToken)=>app.inject({method:'GET',url:'/admin/economy',headers:auth(token)});
   const post=(path:string,payload:Record<string,unknown>,token=adminToken)=>app.inject({method:'POST',url:'/admin/economy/'+path,headers:auth(token),payload});
   expect((await app.inject({method:'GET',url:'/admin/economy'})).statusCode).toBe(401);
   expect((await read(playerToken)).statusCode).toBe(403);
   for (const action of ['draft','check','publish'])expect((await post(action,{},playerToken)).statusCode).toBe(403);
   const {config,id:base}=(await read()).json();
   const bad=structuredClone(config);
   bad.gear.stick[0].resource=0;
   expect((await post('draft',{base,config:bad})).statusCode).toBe(400);
   const oversized=structuredClone(config);
   oversized.gear.nutrition[2].resource=35792;
   expect((await post('draft',{base,config:oversized})).statusCode).toBe(400);
   config.gear.stick[0].stars=12;
   config.gear.stick[0].bonus=15;
   config.gear.stick[1].replacement=false;
   const drafts=await Promise.all([post('draft',{base,config}),post('draft',{base,config})]);
   expect(drafts.map(r=>r.statusCode).sort()).toEqual([200,409]);
   const id=drafts.find(r=>r.statusCode===200)!.json().id;
   expect((await post('publish',{id})).statusCode).toBe(409);
   const report=(await post('check',{id})).json();
   expect(report.scenarios).toHaveLength(8);
   expect(report.scenarios[7]).toMatchObject({days:360,duels:130,adminStars:0,testStars:0,free:{club:4,stars:0,coins:0}});
   expect(report.scenarios[7].free.missingFood).toBeGreaterThan(0);
   expect(report.scenarios[7].tiers[2].orders).toBeGreaterThan(report.scenarios[6].tiers[2].orders);
   const results=await Promise.all([post('publish',{id}),post('publish',{id})]);
   expect(results[0]!.statusCode).toBe(200);
   expect(results[0]!.json()).toEqual(results[1]!.json());
   expect((await pool.query('select * from duel_fund_version')).rowCount).toBe(1);
   const {activeGear,equipmentSnapshot}=await import('../../src/progression/economy.js');
   expect(await activeGear(pool)).toBeUndefined();
   await pool.query("update career_economy_revision set effective_month='2000-01' where id=$1",[id]);
   expect((await activeGear(pool))?.gear.stick[0]?.stars).toBe(12);
   expect(await equipmentSnapshot(pool)).toMatchObject({bonuses:{stick:[15,24,28]},replacements:{stick:[true,false,true]}});
   expect((await read()).json().history[0]).toMatchObject({id,author:adminId,checked_by:adminId,published_by:adminId});
   expect((await post('draft',{base:id,config})).statusCode).toBe(200);
   expect((await post('publish',{id})).statusCode).toBe(409);
  });
  it('reads tournament finances for admins, counting paid fees once and excluding refunds', async () => {
    const read = (token: string) => app.inject({method:'GET',url:'/admin/economy/tournament-fees',headers:auth(token)});
    expect((await read(playerToken)).statusCode).toBe(403);
    const { rows: [cup] } = await pool.query(
      "insert into tournament(slug,title,status,regular_source,created_by) values('fee-test','Cup','registration','head_to_head',$1) returning id",[adminId]);
    await pool.query(`insert into tournament_participant(tournament_id,user_id,state,entry_fee_state,entry_fee_coins) values
      ($1,$2,'approved','paid',4500),($1,$3,'withdrawn','refunded',9000)`,[cup.id,adminId,playerId]);
    const summary = async () => (await read(adminToken)).json().tournaments[0];
    expect(await summary()).toEqual({id:cup.id,title:'Cup',participants:1,paid:1,coins:4500});
    await pool.query("update tournament_participant set entry_fee_state='pending',state='applied' where user_id=$1",[playerId]);
    expect(await summary()).toMatchObject({participants:1,paid:1,coins:4500});
    await pool.query("update tournament_participant set entry_fee_state='paid',state='approved' where user_id=$1",[playerId]);
    expect(await summary()).toMatchObject({participants:2,paid:2,coins:13500});
  });

  it('approves a separate tournament estimate without activating the shop or rating',async()=>{
    const post=(path:string,payload:Record<string,unknown>,token=adminToken)=>app.inject({method:'POST',url:'/admin/economy/'+path,headers:auth(token),payload});
    const read=async()=>(await app.inject({method:'GET',url:'/admin/economy',headers:auth(adminToken)})).json();
    const {config,id:base}=await read();
    config.tour.daily=true;
    config.tour.fee=3500;
    config.tour.bronze=false;
    const {id}=(await post('draft',{base,config})).json();
    expect((await post('approve-tournament',{id},playerToken)).statusCode).toBe(403);
    expect((await post('approve-tournament',{id})).statusCode).toBe(409);
    const {tournament}=(await post('check',{id})).json();
    expect(tournament.map((r:{length:number})=>r.length)).toEqual([3,4,5]);
    for(const result of tournament){
      expect(result.stages[0]).toMatchObject({games:13,wear:0,cost:3500});
      expect(result.stages[1].games).toBe(3*result.length);
      expect(result.stages[1].cost).toBe(result.stages[1].wear);
      expect(result.stages[1].prizes).toHaveLength(3);
      expect(result.coins%100).toBe(0);
    }
    const saved=await Promise.all([post('approve-tournament',{id}),post('approve-tournament',{id})]);
    expect(saved.map(r=>r.statusCode)).toEqual([200,200]);
    config.tour.daily=false;
    const next=(await post('draft',{base:id,config})).json().id;
    const revised=(await post('check',{id:next})).json().tournament;
    expect(revised[0].stages[0].cost).toBeGreaterThan(3500);
    const original=(await read()).approvals.find((r:{revision:number})=>r.revision===id);
    expect(original.snapshot.tournament).toEqual(tournament);
    const approved = (token: string) => app.inject({method:'GET',url:'/admin/economy/tournament-approvals',headers:auth(token)});
    expect((await approved(playerToken)).statusCode).toBe(403);
    expect((await approved(adminToken)).json().approvals).toEqual([{revision:id,tour:original.snapshot.tour,plans:tournament}]);
    expect(original.snapshot.tour.daily).toBe(true);
    expect((await read()).history[0].effective_month).toBeNull();
  });
  const packageInput = {
    slug: 'admin-test-package',
    title: ' Игровой запас ',
    description: ' Для новых побед ',
    coinAmount: 40000,
    priceRub: 699,
    badgeText: ' Выгодно ',
    marker: 'hit',
    sortOrder: -10,
    isActive: true,
  };

  it('coin packages deny unauthenticated and non-admin reads and writes', async () => {
    for (const method of ['GET', 'POST', 'PATCH'] as const) {
      const url = `/admin/coin-packages${method === 'PATCH' ? '/11111111-1111-4111-8111-111111111111' : ''}`;
      for (const [token, expected] of [
        [null, 401],
        [playerToken, 403],
      ] as const) {
        const response = await app.inject({
          method,
          url,
          headers: token ? auth(token) : {},
          ...(method === 'GET' ? {} : { payload: packageInput }),
        });
        expect(response.statusCode).toBe(expected);
      }
    }
  });

  it('coin packages create, update and deactivate with audited immutable payments snapshots', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/coin-packages',
      headers: auth(adminToken),
      payload: packageInput,
    });
    expect(created.statusCode).toBe(201);
    const item = created.json().package;
    expect(item).toMatchObject({
      ...packageInput,
      title: 'Игровой запас',
      description: 'Для новых побед',
      badgeText: 'Выгодно',
    });
    expect(item.createdAt).toEqual(expect.any(String));
    expect(item.updatedAt).toEqual(expect.any(String));

    const paymentId = (
      await pool.query(
        `insert into payments (user_id, coin_package_id, title, coin_amount, amount_rub, provider, provider_payment_id, status, paid_at)
       values ($1, $2, 'Игровой запас', 40000, 699, 'yookassa', 'provider-admin-snapshot', 'paid', now()) returning id`,
        [playerId, item.id],
      )
    ).rows[0].id;
    const updated = await app.inject({
      method: 'PATCH',
      url: `/admin/coin-packages/${item.id}`,
      headers: auth(adminToken),
      payload: {
        title: 'Новый запас',
        description: 'Новое описание',
        coinAmount: 50000,
        priceRub: 799,
        badgeText: '',
        marker: null,
        sortOrder: -20,
        isActive: false,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().package).toMatchObject({
      id: item.id,
      slug: packageInput.slug,
      title: 'Новый запас',
      coinAmount: 50000,
      priceRub: 799,
      badgeText: null,
      marker: null,
      isActive: false,
    });
    const listing = await app.inject({
      method: 'GET',
      url: '/admin/coin-packages',
      headers: auth(adminToken),
    });
    expect(listing.json().packages[0]).toMatchObject({
      id: item.id,
      isActive: false,
      sortOrder: -20,
    });
    const publicListing = await app.inject({ method: 'GET', url: '/bank/packages' });
    expect(publicListing.json().packages.some((row: { id: string }) => row.id === item.id)).toBe(
      false,
    );

    const payments = await app.inject({
      method: 'GET',
      url: `/admin/payments?q=${paymentId}`,
      headers: auth(adminToken),
    });
    expect(payments.json()).toMatchObject({
      total: 1,
      payments: [
        {
          id: paymentId,
          providerPaymentId: 'provider-admin-snapshot',
          provider: 'yookassa',
          title: 'Игровой запас',
          coinAmount: 40000,
          amountRub: 699,
          status: 'paid',
          createdAt: expect.any(String),
          paidAt: expect.any(String),
        },
      ],
    });
    const audit = await pool.query(
      "select type, payload from event_log where user_id = $1 and type like 'admin_coin_package_%' order by created_at",
      [adminId],
    );
    expect(audit.rows).toEqual([
      {
        type: 'admin_coin_package_created',
        payload: expect.objectContaining({ package_id: item.id }),
      },
      {
        type: 'admin_coin_package_updated',
        payload: expect.objectContaining({
          package_id: item.id,
          fields: expect.arrayContaining(['isActive', 'coinAmount', 'priceRub']),
        }),
      },
    ]);
  });

  it('coin packages enforce unique stable slugs while allowing tied display orders', async () => {
    const create = (slug: string) =>
      app.inject({
        method: 'POST',
        url: '/admin/coin-packages',
        headers: auth(adminToken),
        payload: { ...packageInput, slug, sortOrder: -100 },
      });
    const second = await create('admin-tie-b');
    const first = await create('admin-tie-a');
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect((await create('admin-tie-a')).statusCode).toBe(409);
    const id = first.json().package.id;
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/admin/coin-packages/${id}`,
          headers: auth(adminToken),
          payload: { slug: 'renamed' },
        })
      ).statusCode,
    ).toBe(400);
    const listing = await app.inject({
      method: 'GET',
      url: '/admin/coin-packages',
      headers: auth(adminToken),
    });
    const publicListing = await app.inject({ method: 'GET', url: '/bank/packages' });
    for (const response of [listing, publicListing]) {
      expect(
        response
          .json()
          .packages.slice(0, 2)
          .map((row: { slug: string }) => row.slug),
      ).toEqual(['admin-tie-a', 'admin-tie-b']);
    }
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/admin/coin-packages/${id}`,
          headers: auth(adminToken),
        })
      ).statusCode,
    ).toBe(404);
  });

  it.each([
    { title: '   ' },
    { coinAmount: 0 },
    { coinAmount: 1.5 },
    { coinAmount: 100000001 },
    { priceRub: -1 },
    { priceRub: 1.5 },
    { priceRub: 2147483648 },
    { marker: 'other' },
    { sortOrder: 1.5 },
    { sortOrder: 2147483648 },
    { isActive: 'yes' },
  ])('coin packages reject invalid commercial fields on create and update: %j', async (invalid) => {
    const id = (await pool.query("select id from coin_packages where slug = 'starter'")).rows[0].id;
    for (const method of ['POST', 'PATCH'] as const) {
      const response = await app.inject({
        method,
        url: `/admin/coin-packages${method === 'PATCH' ? `/${id}` : ''}`,
        headers: auth(adminToken),
        payload: method === 'POST' ? { ...packageInput, ...invalid } : invalid,
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it('coin packages reject empty patches and slugs and return missing rows as 404', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/admin/coin-packages',
          headers: auth(adminToken),
          payload: { ...packageInput, slug: ' ' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/admin/coin-packages/${id}`,
          headers: auth(adminToken),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/admin/coin-packages/${id}`,
          headers: auth(adminToken),
          payload: { coinAmount: 100000000 },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('coin packages accept the maximum coin amount and preserve omitted fields on partial updates', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/coin-packages',
      headers: auth(adminToken),
      payload: { slug: ' admin-max ', title: 'Максимум', coinAmount: 100000000, priceRub: 1 },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().package).toMatchObject({
      slug: 'admin-max',
      description: '',
      coinAmount: 100000000,
      badgeText: null,
      marker: null,
      sortOrder: 0,
      isActive: true,
    });
    const { id } = created.json().package;
    const updated = await app.inject({
      method: 'PATCH',
      url: `/admin/coin-packages/${id}`,
      headers: auth(adminToken),
      payload: { marker: 'top', badgeText: ' Топ ' },
    });
    expect(updated.json().package).toMatchObject({
      title: 'Максимум',
      coinAmount: 100000000,
      priceRub: 1,
      marker: 'top',
      badgeText: 'Топ',
      isActive: true,
    });
    const deactivated = await app.inject({
      method: 'PATCH',
      url: `/admin/coin-packages/${id}`,
      headers: auth(adminToken),
      payload: { isActive: false },
    });
    expect(deactivated.json().package).toMatchObject({
      coinAmount: 100000000,
      priceRub: 1,
      marker: 'top',
      badgeText: 'Топ',
      isActive: false,
    });
  });

  it('coin packages roll back catalog writes when the required audit event cannot be saved', async () => {
    await pool.query(`create function reject_admin_package_audit() returns trigger language plpgsql as $$
      begin
        if new.type in ('admin_coin_package_created', 'admin_coin_package_updated') then
          raise exception 'audit unavailable';
        end if;
        return new;
      end $$;
      create trigger reject_admin_package_audit before insert on event_log for each row execute function reject_admin_package_audit()`);
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/admin/coin-packages',
        headers: auth(adminToken),
        payload: { ...packageInput, slug: 'audit-rollback' },
      });
      expect(created.statusCode).toBe(500);
      expect(
        (await pool.query("select id from coin_packages where slug = 'audit-rollback'")).rowCount,
      ).toBe(0);
      const original = (await pool.query("select * from coin_packages where slug = 'starter'"))
        .rows[0];
      const updated = await app.inject({
        method: 'PATCH',
        url: `/admin/coin-packages/${original.id}`,
        headers: auth(adminToken),
        payload: { priceRub: 1, isActive: false },
      });
      expect(updated.statusCode).toBe(500);
      expect(
        (await pool.query('select * from coin_packages where id = $1', [original.id])).rows[0],
      ).toEqual(original);
    } finally {
      await pool.query(
        'drop trigger reject_admin_package_audit on event_log; drop function reject_admin_package_audit()',
      );
    }
  });

  it('gates admin routes by global user role', async () => {
    const playerRes = await app.inject({
      method: 'GET',
      url: '/admin/summary',
      headers: auth(playerToken),
    });
    expect(playerRes.statusCode).toBe(403);

    const adminRes = await app.inject({
      method: 'GET',
      url: '/admin/summary',
      headers: auth(adminToken),
    });
    expect(adminRes.statusCode).toBe(200);
    const adminSummary = adminRes.json();
    expect(adminSummary).toMatchObject({
      users: {
        total: 2,
        admins: 1,
        notifications: {
          subscribed: { count: 0, percent: 0 },
          types: {
            chatNewDialogMessage: { count: 0, percent: 0 },
            dailyGame: { count: 0, percent: 0 },
            trainingAvailable: { count: 0, percent: 0 },
            gameNews: { count: 0, percent: 0 },
          },
        },
      },
      gameCoreVersion: expect.any(Number),
    });
    expect(adminSummary.dashboard).toMatchObject({ period: '30d', periodDays: 30 });
    expect(adminSummary.dashboard.series).toHaveLength(30);

    const sevenDaysRes = await app.inject({
      method: 'GET',
      url: '/admin/summary?period=7d',
      headers: auth(adminToken),
    });
    expect(sevenDaysRes.statusCode).toBe(200);
    expect(sevenDaysRes.json().dashboard).toMatchObject({ period: '7d', periodDays: 7 });
    expect(sevenDaysRes.json().dashboard.series).toHaveLength(7);

    const invalidPeriodRes = await app.inject({
      method: 'GET',
      url: '/admin/summary?period=all',
      headers: auth(adminToken),
    });
    expect(invalidPeriodRes.statusCode).toBe(400);
  });

  it('lists anti-cheat mismatch logs with shot context', async () => {
    const poolInsert = await pool.query<{ id: string }>(
      `insert into day_pool
         (user_id, day_date, state, current_period, game_core_version, daily_seed)
       values ($1, current_date, 'closed', 1, 43, 'daily-seed')
       returning id`,
      [playerId],
    );
    const dayPoolId = poolInsert.rows[0]!.id;
    const shotInsert = await pool.query<{ id: string }>(
      `insert into shot_session
         (user_id, mode, day_pool_id, period_number, shot_index, seed,
          input_payload, server_result, game_core_version)
       values ($1, 'daily', $2, 1, 3, 'shot-seed', '{}'::jsonb, 'save', 43)
       returning id`,
      [playerId, dayPoolId],
    );
    const shotSessionId = shotInsert.rows[0]!.id;
    await pool.query(
      `insert into event_log (user_id, type, payload)
       values ($1, 'shot_mismatch', $2::jsonb)`,
      [
        playerId,
        JSON.stringify({
          mode: 'daily',
          day_pool_id: dayPoolId,
          period_number: 1,
          shot_index: 3,
          claimed_result: 'goal',
          server_result: 'save',
        }),
      ],
    );

    const denied = await app.inject({
      method: 'GET',
      url: '/admin/mismatches',
      headers: auth(playerToken),
    });
    expect(denied.statusCode).toBe(403);

    const list = await app.inject({
      method: 'GET',
      url: '/admin/mismatches?period=7d',
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      period: '7d',
      periodDays: 7,
      total: 1,
      periodTotal: 1,
      last24h: 1,
      usersAffected: 1,
      logs: [
        expect.objectContaining({
          userId: playerId,
          userDisplayName: 'Regular Player',
          mode: 'daily',
          sessionId: dayPoolId,
          shotSessionId,
          periodNumber: 1,
          shotIndex: 3,
          claimedResult: 'goal',
          serverResult: 'save',
          gameCoreVersion: 43,
        }),
      ],
    });

    const invalid = await app.inject({
      method: 'GET',
      url: '/admin/mismatches?period=all',
      headers: auth(adminToken),
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('lists and updates push notification templates', async () => {
    const denied = await app.inject({
      method: 'GET',
      url: '/admin/notifications',
      headers: auth(playerToken),
    });
    expect(denied.statusCode).toBe(403);

    const list = await app.inject({
      method: 'GET',
      url: '/admin/notifications',
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().notifications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'news.posted',
          title: 'Новости игры',
          body: '{{postContent}}',
          trigger: 'Админ публикует новый пост в новостном канале.',
          clickUrl: '/chat/{{chatId}}',
          isEnabled: true,
        }),
        expect.objectContaining({ key: 'tournament.registration_blocked' }),
        expect.objectContaining({ key: 'tournament.playoff_blocked' }),
        expect.objectContaining({ key: 'tournament.playoff_schedule_missing' }),
      ]),
    );

    const playoffTemplatePatch = await app.inject({
      method: 'PATCH',
      url: '/admin/notifications/tournament.playoff_schedule_missing',
      headers: auth(adminToken),
      payload: { isEnabled: false },
    });
    expect(playoffTemplatePatch.statusCode).toBe(200);
    expect(playoffTemplatePatch.json()).toMatchObject({
      notification: { key: 'tournament.playoff_schedule_missing', isEnabled: false },
    });

    const patch = await app.inject({
      method: 'PATCH',
      url: '/admin/notifications/news.posted',
      headers: auth(adminToken),
      payload: {
        title: 'Срочная новость',
        body: 'Открывай канал',
        trigger: 'Публикация важной новости',
        clickUrl: '/chat/news',
        isEnabled: false,
      },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      notification: {
        key: 'news.posted',
        title: 'Срочная новость',
        body: 'Открывай канал',
        trigger: 'Публикация важной новости',
        clickUrl: '/chat/news',
        isEnabled: false,
        updatedBy: adminId,
        updatedByDisplayName: 'Egor Admin',
      },
    });

    const invalid = await app.inject({
      method: 'PATCH',
      url: '/admin/notifications/news.posted',
      headers: auth(adminToken),
      payload: { clickUrl: 'https://example.com' },
    });
    expect(invalid.statusCode).toBe(400);

    const delivery = await pool.query<{ id: string }>(
      `insert into push_delivery_log
         (user_id, event_type, event_key, status, payload, subscription_count, sent_count)
       values
         ($1, 'news.posted', 'news:p1:player', 'sent', $2::jsonb, 1, 1)
       returning id`,
      [
        playerId,
        JSON.stringify({
          title: 'Новости игры',
          body: 'Матч уже в игре',
          url: '/chat/news',
        }),
      ],
    );
    await pool.query(
      `insert into push_delivery_log
         (user_id, event_type, event_key, status, payload, next_attempt_at, created_at, updated_at)
       values (
         $1,
         'daily.period_ending',
         'daily:player:period-ending',
         'queued',
         $2::jsonb,
         now() - interval '1 minute',
         now() - interval '20 minutes',
         now() - interval '20 minutes'
       )`,
      [
        playerId,
        JSON.stringify({
          title: 'Период заканчивается',
          body: 'Осталось 5 минут.',
          url: '/?view=daily',
        }),
      ],
    );

    const click = await app.inject({
      method: 'POST',
      url: '/push/click',
      payload: { deliveryId: delivery.rows[0]!.id },
    });
    expect(click.statusCode).toBe(200);
    const duplicateClick = await app.inject({
      method: 'POST',
      url: '/push/click',
      payload: { deliveryId: delivery.rows[0]!.id },
    });
    expect(duplicateClick.statusCode).toBe(200);

    const monitoringDenied = await app.inject({
      method: 'GET',
      url: '/admin/push-monitoring',
      headers: auth(playerToken),
    });
    expect(monitoringDenied.statusCode).toBe(403);

    const monitoring = await app.inject({
      method: 'GET',
      url: '/admin/push-monitoring',
      headers: auth(adminToken),
    });
    expect(monitoring.statusCode).toBe(200);
    expect(monitoring.json()).toMatchObject({
      overview: {
        totalDeliveries: 2,
        queued: 1,
        sent: 1,
        dueQueued: 1,
        clickedDeliveryCount: 1,
        clickCount: 1,
        failed24h: 0,
        partial24h: 0,
        sent24h: 1,
        skipped24h: 0,
        deliveryClickRate: 100,
      },
      alerts: expect.arrayContaining([
        expect.objectContaining({
          key: 'queue_delayed',
          severity: 'warning',
        }),
      ]),
      byStatus: expect.arrayContaining([
        { status: 'queued', count: 1 },
        { status: 'sent', count: 1 },
      ]),
      byEventType: expect.arrayContaining([
        expect.objectContaining({
          eventType: 'news.posted',
          total: 1,
          sent: 1,
          clickCount: 1,
          deliveryClickRate: 100,
        }),
      ]),
      recent: expect.arrayContaining([
        expect.objectContaining({
          id: delivery.rows[0]!.id,
          eventType: 'news.posted',
          status: 'sent',
          clickCount: 1,
        }),
      ]),
    });
  });

  it('stores player feedback and lets admins mark it read manually', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/feedback',
      headers: auth(playerToken),
      payload: {
        kind: 'review',
        rating: 5,
        message: 'Игра стала быстрее и приятнее.',
      },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toMatchObject({
      feedback: {
        kind: 'review',
        rating: 5,
        message: 'Игра стала быстрее и приятнее.',
        isRead: false,
      },
    });
    const feedbackId = created.json().feedback.id;

    const denied = await app.inject({
      method: 'GET',
      url: '/admin/feedback',
      headers: auth(playerToken),
    });
    expect(denied.statusCode).toBe(403);

    const list = await app.inject({
      method: 'GET',
      url: '/admin/feedback?status=unread',
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      total: 1,
      unreadCount: 1,
      ratingStats: {
        count: 1,
        average: 5,
      },
      feedback: [
        {
          id: feedbackId,
          userId: playerId,
          userDisplayName: 'Regular Player',
          kind: 'review',
          rating: 5,
          message: 'Игра стала быстрее и приятнее.',
          isRead: false,
        },
      ],
    });

    const markRead = await app.inject({
      method: 'PATCH',
      url: `/admin/feedback/${feedbackId}`,
      headers: auth(adminToken),
      payload: { isRead: true },
    });
    expect(markRead.statusCode).toBe(200);
    expect(markRead.json()).toMatchObject({
      feedback: {
        id: feedbackId,
        isRead: true,
        readBy: adminId,
        readByDisplayName: 'Egor Admin',
      },
    });

    const afterRead = await app.inject({
      method: 'GET',
      url: '/admin/feedback',
      headers: auth(adminToken),
    });
    expect(afterRead.statusCode).toBe(200);
    expect(afterRead.json()).toMatchObject({
      total: 1,
      unreadCount: 0,
      feedback: [expect.objectContaining({ id: feedbackId, isRead: true })],
    });

    const markUnread = await app.inject({
      method: 'PATCH',
      url: `/admin/feedback/${feedbackId}`,
      headers: auth(adminToken),
      payload: { isRead: false },
    });
    expect(markUnread.statusCode).toBe(200);
    expect(markUnread.json()).toMatchObject({
      feedback: {
        id: feedbackId,
        isRead: false,
        readAt: null,
        readBy: null,
      },
    });
  });

  it('aggregates only feedback ratings from 1 to 5', async () => {
    await pool.query(
      `insert into feedback_messages (user_id, kind, rating, message)
       values ($1, 'review', 0, 'Без оценки'),
              ($1, 'review', 3, 'Нормально'),
              ($1, 'review', 5, 'Отлично'),
              ($1, 'suggestion', null, 'Добавьте турнир')`,
      [playerId],
    );

    const list = await app.inject({
      method: 'GET',
      url: '/admin/feedback?status=all',
      headers: auth(adminToken),
    });

    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      total: 4,
      unreadCount: 4,
      ratingStats: {
        count: 2,
        average: 4,
      },
    });
  });

  it('reports news channel analytics and lets admins manage posts', async () => {
    const chats = await app.inject({
      method: 'GET',
      url: '/chat/list',
      headers: auth(adminToken),
    });
    expect(chats.statusCode).toBe(200);
    const news = (
      chats.json() as Array<{ id: string; type: string; channelSlug?: string | null }>
    ).find((chat) => chat.type === 'channel' && chat.channelSlug === 'news');
    expect(news).toBeDefined();

    const created = await app.inject({
      method: 'POST',
      url: `/chat/${news!.id}/messages`,
      headers: auth(adminToken),
      payload: { content: '**Большой апдейт** уже в игре' },
    });
    expect(created.statusCode).toBe(201);
    const postId = created.json().id as string;

    const viewed = await app.inject({
      method: 'GET',
      url: `/chat/${news!.id}/messages`,
      headers: auth(playerToken),
    });
    expect(viewed.statusCode).toBe(200);

    const comment = await app.inject({
      method: 'POST',
      url: `/chat/channel/posts/${postId}/comments`,
      headers: auth(playerToken),
      payload: { content: 'Ждём турнир' },
    });
    expect(comment.statusCode).toBe(201);

    const reaction = await app.inject({
      method: 'POST',
      url: `/chat/messages/${postId}/reactions`,
      headers: auth(playerToken),
      payload: { emoji: '👍' },
    });
    expect(reaction.statusCode).toBe(201);

    const analytics = await app.inject({
      method: 'GET',
      url: '/admin/channel/news?period=7d',
      headers: auth(adminToken),
    });
    expect(analytics.statusCode).toBe(200);
    expect(analytics.json()).toMatchObject({
      channel: { id: news!.id, slug: 'news' },
      summary: {
        posts: 1,
        comments: 1,
        reactions: 1,
        likes: 1,
        viewEvents: 1,
        engagedUsers: 1,
      },
      posts: [
        expect.objectContaining({
          id: postId,
          content: '**Большой апдейт** уже в игре',
          comments: 1,
          reactionsCount: 1,
          likes: 1,
          viewers: 1,
          reactions: [{ emoji: '👍', count: 1 }],
        }),
      ],
    });
    expect(analytics.json().periods[0]).toMatchObject({
      comments: 1,
      reactions: 1,
      likes: 1,
      engagedUsers: 1,
    });

    const updated = await app.inject({
      method: 'PATCH',
      url: `/admin/channel/posts/${postId}`,
      headers: auth(adminToken),
      payload: { content: '__Обновлено__' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      post: {
        id: postId,
        content: '__Обновлено__',
      },
    });

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/channel/posts/${postId}`,
      headers: auth(adminToken),
    });
    expect(deleted.statusCode).toBe(200);

    const afterDelete = await app.inject({
      method: 'GET',
      url: '/admin/channel/news?period=7d',
      headers: auth(adminToken),
    });
    expect(afterDelete.statusCode).toBe(200);
    expect(afterDelete.json().posts).toEqual([]);
  });

  it('lists and updates users', async () => {
    await pool.query(
      `update users
          set lifetime_shots_total = 20,
              lifetime_goals_total = 8,
              display_name = 'Regular Player',
              avatar_url = 'https://stale.example/avatar.jpg',
              display_source = 'vk',
              vk_first_name = 'Viktor',
              vk_last_name = 'Goalie',
              vk_avatar_url = 'https://vk.example/avatar.jpg'
        where id = $1`,
      [playerId],
    );
    await pool.query(
      `insert into push_subscriptions (user_id, endpoint, p256dh, auth)
       values ($1, 'https://push.example/regular', 'p256dh', 'auth')`,
      [playerId],
    );
    await pool.query(
      `insert into user_push_preferences
         (user_id, chat_new_dialog_message, daily_game, training_available, game_news)
       values ($1, true, false, true, false)`,
      [playerId],
    );

    const list = await app.inject({
      method: 'GET',
      url: '/admin/users?q=Viktor&role=player&level=beginner&sort=goals_desc&minGoals=1&minAccuracy=1',
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      total: 1,
      users: [
        {
          id: playerId,
          displayName: 'Viktor Goalie',
          avatarUrl: 'https://vk.example/avatar.jpg',
          displaySource: 'vk',
          role: 'player',
          lifetimeGoalsTotal: 8,
          accuracy: 40,
          competitionLevel: 'beginner',
          identities: expect.arrayContaining([
            expect.objectContaining({
              source: 'vk',
              displayName: 'Viktor Goalie',
              avatarUrl: 'https://vk.example/avatar.jpg',
              active: true,
            }),
          ]),
          xp: 0,
          experience: 0,
          beginnerOnboardingCompleted: false,
          amateurOnboardingCompleted: false,
          wallet: { coins: 0 },
          pushNotifications: {
            subscribed: true,
            subscriptionCount: 1,
            types: {
              chatNewDialogMessage: true,
              dailyGame: false,
              trainingAvailable: true,
              gameNews: false,
            },
          },
        },
      ],
      notificationStats: {
        totalUsers: 2,
        subscribed: { count: 1, percent: 50 },
        types: {
          chatNewDialogMessage: { count: 1, percent: 50 },
          dailyGame: { count: 0, percent: 0 },
          trainingAvailable: { count: 1, percent: 50 },
          gameNews: { count: 0, percent: 0 },
        },
      },
    });

    const patch = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: {
        role: 'admin',
        xp: 5,
        experience: 17,
        wallet: { coins: 250 },
      },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      user: {
        id: playerId,
        role: 'admin',
        xp: 5,
        experience: 17,
        wallet: { coins: 250 },
      },
    });
    const balance = await pool.query<{ balance: number; xp: number; experience: number }>(
      `select coalesce(uca.balance, 0) as balance, u.xp, u.experience
         from users u
         left join user_currency_account uca on uca.user_id = u.id
        where u.id = $1`,
      [playerId],
    );
    expect(balance.rows[0]).toEqual({ balance: 250, xp: 5, experience: 17 });

    const resetBeginner = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { beginnerOnboardingCompleted: true, amateurOnboardingCompleted: false },
    });
    expect(resetBeginner.statusCode).toBe(200);
    expect(resetBeginner.json().user).toMatchObject({
      beginnerOnboardingCompleted: true,
      amateurOnboardingCompleted: false,
    });
    const resetAmateur = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { beginnerOnboardingCompleted: false, amateurOnboardingCompleted: true },
    });
    expect(resetAmateur.statusCode).toBe(200);
    expect(resetAmateur.json().user).toMatchObject({
      beginnerOnboardingCompleted: false,
      amateurOnboardingCompleted: true,
    });
    const onboardingState = await pool.query<{
      beginner_onboarding_reset_at: Date | null;
      amateur_onboarding_reset_at: Date | null;
    }>(
      `select beginner_onboarding_reset_at, amateur_onboarding_reset_at
         from users where id = $1`,
      [playerId],
    );
    expect(onboardingState.rows[0]?.beginner_onboarding_reset_at).not.toBeNull();
    expect(onboardingState.rows[0]?.amateur_onboarding_reset_at).toBeNull();
    const audits = await pool.query<{ payload: Record<string, unknown> }>(
      `select payload from event_log
        where user_id = $1 and type = 'admin_user_updated'
          and payload ? 'field'
        order by created_at`,
      [playerId],
    );
    expect(audits.rows.map((row) => row.payload)).toEqual([
      {
        field: 'beginnerOnboardingCompleted',
        previous: false,
        next: true,
        administratorId: adminId,
      },
      {
        field: 'beginnerOnboardingCompleted',
        previous: true,
        next: false,
        administratorId: adminId,
      },
      {
        field: 'amateurOnboardingCompleted',
        previous: false,
        next: true,
        administratorId: adminId,
      },
    ]);
    const unchangedOnboarding = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { beginnerOnboardingCompleted: false, amateurOnboardingCompleted: true },
    });
    expect(unchangedOnboarding.statusCode).toBe(200);
    const auditCount = await pool.query<{ count: string }>(
      `select count(*) from event_log
        where user_id = $1 and type = 'admin_user_updated' and payload ? 'field'`,
      [playerId],
    );
    expect(Number(auditCount.rows[0]?.count)).toBe(3);

    const detail = await app.inject({
      method: 'GET',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
    });
    expect(detail.json().user).toMatchObject({
      beginnerOnboardingCompleted: false,
      amateurOnboardingCompleted: true,
    });

    const block = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { isBlocked: true },
    });
    expect(block.statusCode).toBe(200);
    expect(block.json()).toMatchObject({
      user: { id: playerId, isBlocked: true },
    });

    const blockedMe = await app.inject({
      method: 'GET',
      url: '/me',
      headers: auth(playerToken),
    });
    expect(blockedMe.statusCode).toBe(403);

    const unblock = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { isBlocked: false },
    });
    expect(unblock.statusCode).toBe(200);
    expect(unblock.json()).toMatchObject({
      user: { id: playerId, isBlocked: false },
    });

    const selfDemote = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${adminId}`,
      headers: auth(adminToken),
      payload: { role: 'player' },
    });
    expect(selfDemote.statusCode).toBe(409);
  });

  it('keeps the career experience stage claimable after an admin experience update', async () => {
    const catalogue = await app.inject({
      method: 'GET',
      url: '/achievements',
      headers: auth(playerToken),
    });
    expect(catalogue.statusCode).toBe(200);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
      payload: { experience: 1_000 },
    });
    expect(patch.statusCode).toBe(200);

    const claim = await app.inject({
      method: 'POST',
      url: '/achievements/career-experience/claim',
      headers: auth(playerToken),
    });
    expect(claim.statusCode).toBe(200);
    expect(claim.json()).toMatchObject({
      stage: { claimed: 1, opened: 2 },
    });
  });

  it('updates game settings', async () => {
    const update = await app.inject({
      method: 'PATCH',
      url: '/admin/game-settings/training.shots_limit',
      headers: auth(adminToken),
      payload: { value: 120 },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({
      key: 'training.shots_limit',
      value: 120,
      updatedBy: adminId,
    });

    const list = await app.inject({
      method: 'GET',
      url: '/admin/game-settings',
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().settings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'training.shots_limit', value: 120 }),
      ]),
    );

    const speedUpdate = await app.inject({
      method: 'PATCH',
      url: '/admin/game-settings/daily.period_2.puck_speed_per_ms',
      headers: auth(adminToken),
      payload: { value: 1.72 },
    });
    expect(speedUpdate.statusCode).toBe(200);
    expect(speedUpdate.json()).toMatchObject({
      key: 'daily.period_2.puck_speed_per_ms',
      value: 1.72,
      updatedBy: adminId,
    });
  });

  it('lists payments with analytics and manages inventory', async () => {
    const createdItem = await app.inject({
      method: 'POST',
      url: '/admin/inventory',
      headers: auth(adminToken),
      payload: {
        photoUrl: 'https://cdn.example/stick.png',
        title: 'Клюшка',
        description: 'Бросает красиво',
        priceRub: 199,
      },
    });
    expect(createdItem.statusCode).toBe(200);
    expect(createdItem.json()).toMatchObject({
      item: {
        title: 'Клюшка',
        description: 'Бросает красиво',
        priceRub: 199,
        paymentsCount: 0,
      },
    });
    const itemId = createdItem.json().item.id;

    const updatedItem = await app.inject({
      method: 'PATCH',
      url: `/admin/inventory/${itemId}`,
      headers: auth(adminToken),
      payload: { priceRub: 249, title: 'Про-клюшка' },
    });
    expect(updatedItem.statusCode).toBe(200);
    expect(updatedItem.json()).toMatchObject({
      item: { id: itemId, title: 'Про-клюшка', priceRub: 249 },
    });

    const gameplay = await app.inject({
      method: 'PATCH',
      url: `/admin/inventory/${itemId}/gameplay`,
      headers: auth(adminToken),
      payload: {
        itemKind: 'stick',
        currencyPrice: 1490,
        chargesPerPurchase: 1300,
        lowStockThreshold: 12,
        duelPeriodCost: 0,
        powerScore: 25,
        resourceUnit: 'shot',
        effectPuckSpeedPoints: 25,
        effectPuckSpeedDelta: 0.25,
      },
    });
    expect(gameplay.statusCode).toBe(200);

    const inventoryAfterGameplay = await app.inject({
      method: 'GET',
      url: '/admin/inventory',
      headers: auth(adminToken),
    });
    expect(inventoryAfterGameplay.statusCode).toBe(200);
    expect(inventoryAfterGameplay.json().items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: itemId, lowStockThreshold: 12 })]),
    );

    await pool.query(
      `insert into payments
         (user_id, inventory_item_id, title, amount_rub, status, provider, provider_payment_id, paid_at)
       values
         ($1, $2, 'Про-клюшка', 249, 'paid', 'test', 'paid-1', now()),
         ($1, $2, 'Про-клюшка', 199, 'pending', 'test', 'pending-1', null)`,
      [playerId, itemId],
    );

    const payments = await app.inject({
      method: 'GET',
      url: '/admin/payments?q=Regular&status=paid&sort=amount_desc&minAmount=200',
      headers: auth(adminToken),
    });
    expect(payments.statusCode).toBe(200);
    expect(payments.json()).toMatchObject({
      total: 1,
      payments: [
        {
          userId: playerId,
          userDisplayName: 'Regular Player',
          title: 'Про-клюшка',
          amountRub: 249,
          coinAmount: null,
          status: 'paid',
        },
      ],
      analytics: {
        month: { revenueRub: 249, paidCount: 1 },
        quarter: { revenueRub: 249, paidCount: 1 },
        year: { revenueRub: 249, paidCount: 1 },
      },
    });

    const inventory = await app.inject({
      method: 'GET',
      url: '/admin/inventory',
      headers: auth(adminToken),
    });
    expect(inventory.statusCode).toBe(200);
    expect(inventory.json()).toMatchObject({
      items: [
        {
          id: itemId,
          title: 'Про-клюшка',
          itemKind: 'stick',
          currencyPrice: 1490,
          chargesPerPurchase: 1300,
          duelPeriodCost: 0,
          powerScore: 25,
          resourceUnit: 'shot',
          effectPuckSpeedPoints: 25,
          effectPuckSpeedDelta: '0.2500',
          paymentsCount: 2,
          paidRevenueRub: 249,
        },
      ],
    });

    const detail = await app.inject({
      method: 'GET',
      url: `/admin/users/${playerId}`,
      headers: auth(adminToken),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      purchaseSummary: { totalRubSpent: 249, purchasesCount: 2 },
      purchases: expect.arrayContaining([
        expect.objectContaining({ title: 'Про-клюшка', amountRub: 249, status: 'paid' }),
      ]),
    });

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/inventory/${itemId}`,
      headers: auth(adminToken),
    });
    expect(deleted.statusCode).toBe(200);

    const afterDelete = await app.inject({
      method: 'GET',
      url: '/admin/inventory',
      headers: auth(adminToken),
    });
    expect(afterDelete.json()).toMatchObject({ items: [] });
  });

  it('allows nutrition inventory measured in milliseconds', async () => {
    const createdItem = await app.inject({
      method: 'POST',
      url: '/admin/inventory',
      headers: auth(adminToken),
      payload: {
        title: 'Энерго-комплекс',
        description: 'Питание на 300 минут активной игры',
        priceRub: 0,
      },
    });
    expect(createdItem.statusCode).toBe(200);

    const itemId = createdItem.json().item.id;
    const gameplay = await app.inject({
      method: 'PATCH',
      url: `/admin/inventory/${itemId}/gameplay`,
      headers: auth(adminToken),
      payload: {
        itemKind: 'nutrition',
        currencyPrice: 24_950,
        chargesPerPurchase: 18_000_000,
        resourceUnit: 'energy_ms',
      },
    });

    expect(gameplay.statusCode).toBe(200);
    expect(gameplay.json()).toEqual({ ok: true });

    const inventory = await app.inject({
      method: 'GET',
      url: '/admin/inventory',
      headers: auth(adminToken),
    });
    expect(inventory.statusCode).toBe(200);
    expect(inventory.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: itemId,
          itemKind: 'nutrition',
          currencyPrice: 24_950,
          chargesPerPurchase: 18_000_000,
          resourceUnit: 'energy_ms',
        }),
      ]),
    );
  });

  it('lists and updates achievement stages while protecting claimed rewards', async () => {
    const listed = await app.inject({
      method: 'GET',
      url: '/admin/achievements/career-goals/stages',
      headers: auth(adminToken),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().stages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          achievementId: 'career-goals',
          stageNumber: 1,
          currentPlayers: expect.any(Number),
        }),
      ]),
    );

    const updated = await app.inject({
      method: 'PATCH',
      url: '/admin/achievements/career-goals/stages/2',
      headers: auth(adminToken),
      payload: { requirement: 'Забросить 6 000 шайб', isEnabled: false },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().stage).toMatchObject({
      stageNumber: 2,
      requirement: 'Забросить 6 000 шайб',
      isEnabled: false,
    });

    await pool.query(
      `insert into user_achievement_stages
         (user_id, achievement_id, stage_number, opened_at, completed_at, claimed_at,
          progress, reward_snapshot)
       values ($1, 'career-goals', 1, now(), now(), now(), '{}'::jsonb,
               '{"currency":1,"stars":1,"experience":1,"tokens":0}'::jsonb)
       on conflict (user_id, achievement_id, stage_number) do update
         set completed_at = excluded.completed_at,
             claimed_at = excluded.claimed_at,
             reward_snapshot = excluded.reward_snapshot`,
      [playerId],
    );
    const rejected = await app.inject({
      method: 'PATCH',
      url: '/admin/achievements/career-goals/stages/1',
      headers: auth(adminToken),
      payload: { rewardStars: 999 },
    });
    expect(rejected.statusCode).toBe(409);
  });
});
