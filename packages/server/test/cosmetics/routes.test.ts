import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { resolveDuelVenue } from '../../src/arenas/service.js';
import { buildApp } from '../../src/app.js';
import { createJwt } from '../../src/auth/jwt.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
} from '../helpers/testDb.js';

const secret = 'cosmetics-test-access-secret';
describe.skipIf(!hasIntegrationEnv)('permanent cosmetic shop', () => {
  let app: FastifyInstance;
  let userId: string;
  let headers: Record<string, string>;
  beforeAll(async () => {
    const pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, path.resolve('db/migrations'));
    await pool.end();
    const urls = getTestUrls();
    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: 3000,
        LOG_LEVEL: 'warn',
        DATABASE_URL: urls.databaseUrl,
        REDIS_URL: urls.redisUrl,
        JWT_SECRET: secret,
        REFRESH_SECRET: 'cosmetics-test-refresh-secret',
        TELEGRAM_BOT_TOKEN: 'test-bot-token',
        DAILY_SEED_SECRET: 'cosmetics-test-daily-seed-secret',
      },
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await app.pg.query('delete from users');
    const u = await findOrCreateTelegramUser(app.pg, {
      providerUid: 'cosmetics-fixture',
      displayName: 'Cosmetics fixture',
      timezone: 'Europe/Moscow',
    });
    userId = u.id;
    await app.pg.query('update users set amateur_access_preserved=true,xp=10000 where id=$1', [
      userId,
    ]);
    await app.pg.query(
      'insert into user_currency_account(user_id,balance) values($1,200000) on conflict(user_id) do update set balance=200000',
      [userId],
    );
    const jwt = createJwt({ accessSecret: secret, refreshSecret: 'cosmetics-test-refresh-secret' });
    headers = { authorization: `Bearer ${await jwt.issueAccessToken({ sub: userId })}` };
  });
  const buy = (
    productId = 'uniform-start',
    currency = 'coins',
    requestKey = '00000000-0000-4000-8000-000000000001',
  ) =>
    app.inject({
      method: 'POST',
      url: '/cosmetics/purchase',
      headers,
      payload: {
        product_id: productId,
        currency,
        request_key: requestKey,
        expected_price: currency === 'coins' ? 9500 : 190,
      },
    });
  it('requires authentication and exposes exactly 21 uniforms and 50 arenas', async () => {
    expect((await app.inject({ method: 'GET', url: '/cosmetics' })).statusCode).toBe(401);
    const res = await app.inject({ method: 'GET', url: '/cosmetics', headers });
    expect(res.statusCode).toBe(200);
    expect(res.json().products.filter((p: { kind: string }) => p.kind === 'uniform')).toHaveLength(
      21,
    );
    expect(res.json().products.filter((p: { kind: string }) => p.kind === 'arena')).toHaveLength(
      50,
    );
  });
  it('includes ready/save goalkeepers in every uniform and equipped appearance', async () => {
    const res = await app.inject({method:'GET',url:'/cosmetics',headers});
    const uniforms = res.json().products.filter((p: {kind:string})=>p.kind==='uniform');
    for(const kit of uniforms){
      expect(kit.sprites['goalie-ready']).toBeTruthy();
      expect(kit.sprites['goalie-save']).toBeTruthy();
      expect(kit.images).toEqual(expect.arrayContaining([
        expect.objectContaining({src:kit.sprites['goalie-ready']}),
        expect.objectContaining({src:kit.sprites['goalie-save']}),
      ]));
    }
    await buy();
    const equip = await app.inject({method:'PATCH',url:'/cosmetics/selection',headers,payload:{kind:'uniform',product_id:'uniform-start'}});
    expect(equip.statusCode).toBe(200);
    const {selectedUniformSprites}=await import('../../src/cosmetics/appearance.js');
    const selected=await selectedUniformSprites(app.pg,[userId]);
    expect(selected.get(userId)).toMatchObject({
      'goalie-ready':'/shop/cosmetics/uniforms/start/goalie-ready.webp',
      'goalie-save':'/shop/cosmetics/uniforms/start/goalie-save.webp',
    });
  });
  it.each(['canada-1972','usa-1980','sweden-1978','finland-1980','czechia-1998'])('offers and equips national retro %s without bonus completion', async (slug) => {
    const id = `uniform-retro-${slug}`;
    const response = await app.inject({ method:'GET', url:'/cosmetics', headers });
    const product = response.json().products.find((p: { id: string }) => p.id === id);
    expect(product).toMatchObject({ coins:74500, starPrice:1490, available:true, lockedReason:null });
    expect(Object.keys(product.sprites)).toHaveLength(8);
    const purchase = await app.inject({ method:'POST', url:'/cosmetics/purchase', headers,
      payload:{ product_id:id, currency:'coins', expected_price:74500, request_key:'00000000-0000-4000-8000-000000000088' } });
    expect(purchase.statusCode).toBe(200);
    const equip = await app.inject({ method:'PATCH', url:'/cosmetics/selection', headers, payload:{kind:'uniform',product_id:id} });
    expect(equip.statusCode).toBe(200);
    expect(equip.json().selectedUniformId).toBe(id);
  });
  it('offers Red Machine as the highest-priced uniform without bonus completion', async () => {
    const res = await app.inject({ method: 'GET', url: '/cosmetics', headers });
    const uniforms = res.json().products.filter((p: { kind: string }) => p.kind === 'uniform');
    const product = uniforms.find((p: { id: string }) => p.id === 'uniform-red-machine');
    expect(product).toMatchObject({ title: 'Красная машина', coins: 99500, available: true, lockedReason: null });
    expect(uniforms.at(-1)?.id).toBe('uniform-red-machine');
    expect(product.starPrice).toBe(1990);
    const purchase = await app.inject({ method: 'POST', url: '/cosmetics/purchase', headers,
      payload: { product_id: 'uniform-red-machine', currency: 'coins', expected_price: 99500,
        request_key: '00000000-0000-4000-8000-000000000099' } });
    expect(purchase.statusCode).toBe(200);
    expect(purchase.json().products.find((p: { id: string }) => p.id === 'uniform-red-machine').owned).toBe(true);
  });
  it('charges once for concurrent repeated purchases and preserves ownership', async () => {
    const responses = await Promise.all([buy(), buy()]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    const row = await app.pg.query('select balance from user_currency_account where user_id=$1', [
      userId,
    ]);
    expect(Number(row.rows[0].balance)).toBe(190500);
    const owned = await app.pg.query('select * from user_cosmetic_ownership where user_id=$1', [
      userId,
    ]);
    expect(owned.rows).toHaveLength(1);
    expect(
      (await buy('uniform-start', 'stars', '00000000-0000-4000-8000-000000000002')).statusCode,
    ).toBe(200);
    expect(
      Number((await app.pg.query('select xp from users where id=$1', [userId])).rows[0].xp),
    ).toBe(10000);
  });
  it('purchases for stars using the current rate and permits free switching back', async () => {
    expect((await buy('uniform-start', 'stars')).statusCode).toBe(200);
    expect(
      Number((await app.pg.query('select xp from users where id=$1', [userId])).rows[0].xp),
    ).toBe(9810);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/cosmetics/selection',
          headers,
          payload: { kind: 'uniform', product_id: 'uniform-start' },
        })
      ).statusCode,
    ).toBe(200);
    const reset = await app.inject({
      method: 'PATCH',
      url: '/cosmetics/selection',
      headers,
      payload: { kind: 'uniform', product_id: null },
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json().selectedUniformId).toBeNull();
  });
  it('blocks beginner purchases, unowned selections and unfinished cities', async () => {
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/cosmetics/selection',
          headers,
          payload: { kind: 'uniform', product_id: 'uniform-start' },
        })
      ).statusCode,
    ).toBe(403);
    expect((await buy('arena-toronto')).statusCode).toBe(403);
    await app.pg.query(
      'update users set amateur_access_preserved=false,level=1,daily_goals_total=0 where id=$1',
      [userId],
    );
    expect((await buy()).statusCode).toBe(403);
  });
  it('rejects insufficient balance and conflicting reuse of request keys', async () => {
    await app.pg.query('update user_currency_account set balance=0 where user_id=$1', [userId]);
    expect((await buy()).statusCode).toBe(409);
    await app.pg.query('update user_currency_account set balance=200000 where user_id=$1', [
      userId,
    ]);
    expect((await buy()).statusCode).toBe(200);
    const conflict = await app.inject({
      method: 'POST',
      url: '/cosmetics/purchase',
      headers,
      payload: {
        product_id: 'uniform-forest',
        currency: 'coins',
        request_key: '00000000-0000-4000-8000-000000000001',
        expected_price: 19000,
      },
    });
    expect(conflict.statusCode).toBe(409);
  });
  it('buys a completed city, equips it and resolves the host venue with default fallback', async () => {
    const product = (await app.pg.query(`select * from cosmetic_product where id='arena-toronto'`))
      .rows[0];
    const attempt = await app.pg.query(
      `insert into bonus_game_attempt(user_id,bonus_game_id,status,state,current_period,closed_at,attempt_seed,game_core_version,definition_revision,rules_snapshot,reward_snapshot,arena_theme_id_snapshot,arena_snapshot,goalkeeper_ready_url,goalkeeper_save_url) values($1,$2,'completed','closed',1,now(), 'cosmetics-test',1,1,'{"gameId":"test","slug":"test","title":"test","revision":1,"targetGoals":1,"totalPeriods":1,"breakDurationMs":0,"periods":[],"goalkeeperReadyUrl":"/ready.webp","goalkeeperSaveUrl":"/save.webp","arena":{"id":"test","slug":"test","title":"test","artworkUrl":"/ice.webp","thumbnailUrl":"/ice.webp"}}','{}',$3,'{}' ,'/ready.webp','/save.webp') returning id`,
      [userId, product.bonus_game_id, product.arena_theme_id],
    );
    await app.pg.query(
      `insert into user_bonus_game_completion(user_id,bonus_game_id,attempt_id,reward_snapshot) values($1,$2,$3,'{}')`,
      [userId, product.bonus_game_id, attempt.rows[0].id],
    );
    expect((await buy('arena-toronto')).statusCode).toBe(200);
    const selected = await app.inject({
      method: 'PATCH',
      url: '/cosmetics/selection',
      headers,
      payload: { kind: 'arena', product_id: 'arena-toronto' },
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json().selectedArenaId).toBe('arena-toronto');
    const client = await app.pg.connect();
    try {
      const venue = await resolveDuelVenue(client, {
        source: 'challenge',
        policy: 'neutral_default',
        challengerUserId: userId,
        opponentUserId: userId,
        randomUnit: 0,
      });
      expect(venue.arenaThemeId).toBe(product.arena_theme_id);
      expect(venue.homeUserId).toBe(userId);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/cosmetics/selection',
            headers,
            payload: { kind: 'arena', product_id: null },
          })
        ).statusCode,
      ).toBe(200);
      const reset = await resolveDuelVenue(client, {
        source: 'challenge',
        policy: 'neutral_default',
        challengerUserId: userId,
        opponentUserId: userId,
        randomUnit: 0,
      });
      expect(reset.arena.slug).toBe('default');
    } finally {
      client.release();
    }
  });
  it('rejects stale prices, insufficient stars and malformed requests without a debit', async () => {
    const stale = await app.inject({
      method: 'POST',
      url: '/cosmetics/purchase',
      headers,
      payload: {
        product_id: 'uniform-start',
        currency: 'coins',
        request_key: '00000000-0000-4000-8000-000000000001',
        expected_price: 1,
      },
    });
    expect(stale.statusCode).toBe(409);
    await app.pg.query('update users set xp=0 where id=$1', [userId]);
    expect((await buy('uniform-start', 'stars')).statusCode).toBe(409);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/cosmetics/purchase',
          headers,
          payload: { product_id: 'uniform-start', currency: 'rubles' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      Number(
        (await app.pg.query('select balance from user_currency_account where user_id=$1', [userId]))
          .rows[0].balance,
      ),
    ).toBe(200000);
    expect(
      (await app.pg.query('select * from user_cosmetic_ownership where user_id=$1', [userId])).rows,
    ).toHaveLength(0);
  });
});
