import { transitionAchievementRewards } from '../../src/achievements/rewardTransition.js';
import {
  recordBarGameResult,
  refreshBarAchievementStages,
} from '../../src/achievements/barProgress.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createJwt } from '../../src/auth/jwt.js';
import { loadConfig } from '../../src/config.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { fetchAchievementCatalogueForUser } from '../../src/achievements/service.js';
import {
  createTestPool,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
} from '../helpers/testDb.js';
import { applyMigrationsThrough } from '../helpers/migrations.js';

const migrations = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
const secret = 'test-achievement-transition';
const jwt = createJwt({ accessSecret: secret, refreshSecret: secret });
describe.skipIf(!hasIntegrationEnv)('career achievement rewards', () => {
  let app: FastifyInstance;
  const historical = randomUUID();
  const user = async (id = randomUUID()) => {
    await app.pg.query(
      "insert into users(id,display_name,timezone,level,amateur_onboarding_completed) values($1,'Player','UTC',2,true)",
      [id],
    );
    return id;
  };
  const headers = async (id: string) => ({
    authorization: 'Bearer ' + (await jwt.issueAccessToken({ sub: id })),
  });
  const claim = async (id: string, task: string) =>
    app.inject({
      method: 'POST',
      url: '/achievements/' + task + '/claim',
      headers: await headers(id),
    });
  beforeAll(async () => {
    const pool = createTestPool();
    try {
      await resetDatabase(pool);
      await applyMigrationsThrough(pool, migrations, '299_economy_revisions.sql');
      await pool.query("insert into users(id,display_name,timezone) values($1,'Before','UTC')", [
        historical,
      ]);
      await pool.query(
        "insert into user_achievements(user_id,achievement_id) values($1,'first-period')",
        [historical],
      );
      await pool.query(
        "insert into user_achievement_stages(user_id,achievement_id,stage_number,opened_at,completed_at) values($1,'bar-1-online',1,now(),now())",
        [historical],
      );
      await applyMigrations(pool, migrations);
    } finally {
      await pool.end();
    }
    const { databaseUrl, redisUrl } = getTestUrls();
    app = await buildApp({
      config: loadConfig({
        DEPLOYMENT_ENV: 'dev',
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET: secret,
        REFRESH_SECRET: secret,
        TELEGRAM_BOT_TOKEN: 'test-token',
        DAILY_SEED_SECRET: secret,
      }),
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
  }, 60000);
  afterAll(async () => {
    await app?.close();
  });
  it('preserves pending pre-upgrade amounts without paying during schema migration', async () => {
    await app.pg.query("update achievements set reward_stars=87 where id='first-period'");
    await app.pg.query(
      "update achievement_stages set reward_stars=88 where achievement_id='bar-1-online' and stage_number=1",
    );
    const cards = await fetchAchievementCatalogueForUser(app.pg, historical);
    expect(cards.find((c) => c.id === 'first-period')).toMatchObject({
      rewardStars: 2,
      status: 'completed_unclaimed',
    });
    expect(cards.find((c) => c.id === 'bar-1-online')).toMatchObject({
      rewardStars: 3,
      status: 'completed_unclaimed',
    });
    expect((await app.pg.query('select xp from users where id=$1', [historical])).rows[0].xp).toBe(
      0,
    );
  });
  it.each(['first-goal', 'ice-hand'])(
    'freezes all four rewards at completion for %s in the card, claim and feed',
    async (task) => {
      const id = await user();
      const tiered = task === 'ice-hand';
      const update = tiered
        ? 'update achievement_stages set reward_stars=$1,reward_currency=$1,reward_tokens=$1,reward_experience=$1 where achievement_id=$2 and stage_number=1'
        : 'update achievements set reward_stars=$1,reward_currency=$1,reward_tokens=$1,reward_experience=$1 where id=$2';
      await app.pg.query(update, [1, task]);
      await fetchAchievementCatalogueForUser(app.pg, id);
      await app.pg.query(update, [7, task]);
      await app.pg.query(
        tiered
          ? 'update user_achievement_stages set completed_at=now() where user_id=$1 and achievement_id=$2 and stage_number=1'
          : 'insert into user_achievements(user_id,achievement_id) values($1,$2)',
        [id, task],
      );
      await app.pg.query(update, [19, task]);
      const card = {
        id: task,
        rewardStars: 7,
        rewardCurrency: 7,
        rewardTokens: 7,
        rewardExperience: 7,
      };
      const get = await app.inject({
        method: 'GET',
        url: '/achievements',
        headers: await headers(id),
      });
      expect(get.json().achievements).toContainEqual(
        expect.objectContaining({ ...card, status: 'completed_unclaimed' }),
      );
      const results = await Promise.all([claim(id, task), claim(id, task)]);
      expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
      expect(results.map((r) => r.statusCode)).toContain(409);
      expect(results.find((r) => r.statusCode === 200)!.json().rewards).toEqual({
        stars: 7,
        currency: 7,
        tokens: 7,
        experience: 7,
      });
      expect(
        (
          await app.pg.query(
            "select data->'achievement' as card from social_activity where source_key=$1",
            ['achievement:' + id + ':' + task + ':' + (tiered ? '1' : 'single')],
          )
        ).rows[0].card,
      ).toMatchObject(card);
      expect(
        (
          await app.pg.query(
            "select count(*)::int n from currency_ledger where user_id=$1 and reason='achievement_reward'",
            [id],
          )
        ).rows[0].n,
      ).toBe(1);
    },
  );
  it('requires authentication, a valid id and ownership for a claim', async () => {
    const outsider = await user();
    const url = '/achievements/first-period/claim';
    expect((await app.inject({ method: 'POST', url })).statusCode).toBe(401);
    // Fastify rejects overlong path parameters before the claim handler runs.
    expect((await claim(outsider, 'x'.repeat(121))).statusCode).toBe(404);
    expect((await claim(outsider, 'first-period')).statusCode).toBe(404);
    expect(
      (await app.pg.query('select 1 from currency_ledger where user_id=$1', [outsider])).rowCount,
    ).toBe(0);
  });

  it('does not advertise a currency reward if the story settles an existing ticket', async () => {
    const id = await user();
    await app.pg.query('insert into amateur_career(user_id,version) values($1,1)', [id]);
    await app.pg.query(
      "insert into user_achievements(user_id,achievement_id) values($1,'amateur-ticket')",
      [id],
    );
    await app.pg.query(
      `insert into user_achievements(user_id,achievement_id,claimed_at,completion_context)
      values($1,'amateur-ticket',now(),'{"source":"amateur_onboarding"}')
      on conflict (user_id,achievement_id) do update set claimed_at=now(),completion_context=excluded.completion_context`,
      [id],
    );
    const activity = await app.pg.query(
      "select data->'achievement' card from social_activity where source_key=$1",
      ['achievement:' + id + ':amateur-ticket:single'],
    );
    expect(activity.rows[0].card).toMatchObject({
      rewardStars: 0,
      rewardCurrency: 0,
      rewardExperience: 0,
      rewardTokens: 0,
    });
  });

  it('leaves locked duel rewards claimable at their saved price after amateur access opens', async () => {
    const id = await user();
    await app.pg.query('update users set level=1,amateur_onboarding_completed=false where id=$1', [
      id,
    ]);
    await app.pg.query(
      "insert into user_achievement_stages(user_id,achievement_id,stage_number,opened_at,completed_at) values($1,'monthly-top-3',1,now(),now())",
      [id],
    );
    const pending = async () =>
      (
        await app.pg.query(
          "select claimed_at,reward_snapshot from user_achievement_stages where user_id=$1 and achievement_id='monthly-top-3' and stage_number=1",
          [id],
        )
      ).rows[0];
    const before = await pending();
    expect(before.claimed_at).toBeNull();
    await transitionAchievementRewards(app.pg, { apply: false });
    expect(await pending()).toEqual(before);
    expect((await claim(id, 'monthly-top-3')).statusCode).toBe(403);
    await app.pg.query('update users set level=2,amateur_onboarding_completed=true where id=$1', [
      id,
    ]);
    expect((await claim(id, 'monthly-top-3')).json().rewards).toEqual(before.reward_snapshot);
  });

  it('settles earned chains once, keeps partial progress, retires old tasks and switches prices atomically', async () => {
    const id = await user(),
      partial = await user(),
      newcomer = await user();
    await app.pg.query(
      "update achievements set reward_stars=19,reward_experience=19,reward_currency=19,reward_tokens=19 where id='first-goal'",
    );
    await app.pg.query(
      "update achievement_stages set reward_stars=3 where achievement_id='bar-1-online' and stage_number=1",
    );
    await app.pg.query('insert into amateur_career(user_id,version) values($1,1)', [newcomer]);
    await app.pg.query(
      "insert into user_achievements(user_id,achievement_id) values($1,'amateur-ticket')",
      [newcomer],
    );
    await app.pg.query(
      "insert into user_achievements(user_id,achievement_id) values($1,'first-goal')",
      [id],
    );
    await app.pg.query(
      "insert into bar_achievement_totals(user_id,achievement_id,value,updated_at) values($1,'bar-1-online',100,now()),($1,'bar-1-character',1,now()),($2,'bar-1-online',99,now())",
      [id, partial],
    );
    await app.pg.query(
      `insert into user_achievement_stages(user_id,achievement_id,stage_number,opened_at,completed_at,claimed_at,progress)
 select $1,'bar-1-online',n,now(),now(),now(),'{}' from generate_series(1,4) n`,
      [partial],
    );
    await app.pg.query(
      "insert into user_achievement_stages(user_id,achievement_id,stage_number,opened_at) values($1,'bar-1-online',5,now())",
      [partial],
    );
    await app.pg.query(
      "insert into bar_achievement_state(user_id,key,state) values($1,'darts:online',$2)",
      [
        partial,
        {
          wins: 99,
          streak: 0,
          bestStreak: 1,
          lastOpponent: 'other',
          lastWon: false,
          rematch: false,
        },
      ],
    );
    const client = await app.pg.connect();
    try {
      for (const who of [id, partial]) await refreshBarAchievementStages(client, who, new Date());
    } finally {
      client.release();
    }
    const old = await fetchAchievementCatalogueForUser(app.pg, id);
    expect(old.find((a) => a.id === 'bar-1-online')?.rewardStars).toBe(3);
    const partialCard = async () =>
      (await fetchAchievementCatalogueForUser(app.pg, partial)).find(
        (a) => a.id === 'bar-1-online',
      );
    expect(await partialCard()).toMatchObject({
      rewardStars: 50,
      stage: { current: 5, progressValue: 99 },
    });
    const balances = async () =>
      (await app.pg.query('select xp,experience from users where id=$1', [id])).rows[0];
    // A missing price must roll back even the settlements already processed.
    await app.pg.query(
      "update achievement_stages set is_enabled=false where achievement_id='bar-44-social' and stage_number=8",
    );
    await expect(transitionAchievementRewards(app.pg, { apply: true })).rejects.toThrow(
      'Missing career bar definitions',
    );
    expect(await balances()).toEqual({ xp: 0, experience: 0 });
    expect(
      (await app.pg.query('select 1 from currency_ledger where user_id=$1', [id])).rowCount,
    ).toBe(0);
    await app.pg.query(
      "update achievement_stages set is_enabled=true where achievement_id='bar-44-social' and stage_number=8",
    );
    const preview = await transitionAchievementRewards(app.pg, { apply: false });
    expect(preview).toMatchObject({
      applied: false,
      alreadyApplied: false,
      report: { stars: 132, players: 2, rewards: 9, tokens: 19, currency: 19, experience: 132 },
    });
    expect(await balances()).toEqual({ xp: 0, experience: 0 });
    expect((await partialCard())?.rewardStars).toBe(50);
    const results = await Promise.all(
      [true, true].map((apply) => transitionAchievementRewards(app.pg, { apply })),
    );
    expect(results.filter((x) => x.applied)).toHaveLength(1);
    expect(results.find((x) => x.applied)?.report).toEqual(preview.report);
    expect(await balances()).toEqual({ xp: 127, experience: 127 });
    expect(
      (await app.pg.query('select xp from users where id=any($1::uuid[])', [[partial, newcomer]]))
        .rows,
    ).toEqual([{ xp: 0 }, { xp: 0 }]);
    expect((await app.pg.query('select xp from users where id=$1', [historical])).rows[0].xp).toBe(
      5,
    );
    const after = await fetchAchievementCatalogueForUser(app.pg, id);
    expect(after.filter((a) => a.category === 'bar')).toHaveLength(38);
    const live = await app.pg.query(`select count(*)::int levels,sum(s.reward_stars)::int stars
        from achievement_stages s join achievements a on a.id=s.achievement_id
        where s.is_enabled and a.category='bar' and a.availability='active'`);
    expect(live.rows[0]).toEqual({ levels: 127, stars: 3247 });
    expect(after.find((a) => a.id === 'bar-1-character')).toBeUndefined();
    expect(after.find((a) => a.id === 'bar-1-online')).toMatchObject({
      rewardStars: 50,
      stage: { current: 6, progressValue: 100 },
    });
    expect(await partialCard()).toMatchObject({
      rewardStars: 20,
      stage: { current: 5, progressValue: 99 },
    });
    const ledger = await app.pg.query(
      "select (metadata->>'stars')::int stars from currency_ledger where user_id=$1 and reason='achievement_reward' order by 1",
      [id],
    );
    expect(ledger.rows.map((r) => r.stars)).toEqual([3, 3, 7, 15, 19, 30, 50]);
    expect(
      (
        await app.pg.query(
          'select 1 from achievement_notifications where user_id=$1 and shown_at is null',
          [id],
        )
      ).rowCount,
    ).toBe(0);
    expect((await claim(id, 'first-goal')).statusCode).toBe(409);
    expect((await claim(newcomer, 'amateur-ticket')).statusCode).toBe(409);
    const c = await app.pg.connect();
    const play = async (mode: 'online' | 'character') =>
      recordBarGameResult(c, {
        eventId: randomUUID(),
        game: 'darts',
        mode,
        startedAt: new Date(),
        occurredAt: new Date(),
        participants: [
          {
            userId: partial,
            opponentId: mode === 'online' ? id : 'daria',
            won: true,
            qualifiers: {},
          },
        ],
      });
    try {
      await c.query('begin');
      await play('character');
      expect(
        (
          await c.query(
            "select value from bar_achievement_totals where user_id=$1 and achievement_id='bar-44-social'",
            [partial],
          )
        ).rows[0].value,
      ).toBe(1);
      await play('online');
      await c.query('commit');
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
    expect(
      (
        await app.pg.query(
          "select 1 from user_achievement_stages where user_id=$1 and achievement_id like '%-character' and completed_at is not null",
          [partial],
        )
      ).rowCount,
    ).toBe(0);
    expect((await transitionAchievementRewards(app.pg, { apply: true })).applied).toBe(false);
    expect(await partialCard()).toMatchObject({ status: 'completed_unclaimed', rewardStars: 20 });
    expect((await claim(partial, 'bar-1-online')).json().rewards).toMatchObject({ stars: 20 });
    expect((await claim(partial, 'bar-44-social')).json().rewards).toMatchObject({ stars: 1 });
    expect(await balances()).toEqual({ xp: 127, experience: 127 });
  }, 30000);
});
