import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createJwt } from '../../src/auth/jwt.js';
import { buildApp } from '../../src/app.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
} from '../helpers/testDb.js';
import { waitForBlockedWriter } from '../helpers/postgresLocks.js';
import { openFirstAchievementStages } from '../../src/achievements/stageProgress.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';

async function createUser(app: FastifyInstance): Promise<string> {
  const id = randomUUID();
  await app.pg.query(
    `insert into users (id, display_name, avatar_url, level, timezone)
     values ($1, 'Achievement Player', null, 1, 'UTC')`,
    [id],
  );
  return id;
}

async function issueAccessToken(userId: string): Promise<string> {
  const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
  return jwt.issueAccessToken({ sub: userId });
}

describe.skipIf(!hasIntegrationEnv)('achievement claim routes', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;

  beforeAll(async () => {
    const pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, MIGRATIONS_DIR);
    await pool.end();

    const redis = createTestRedis();
    await resetRedis(redis);
    redis.disconnect();

    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: 3000,
        LOG_LEVEL: 'warn',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET,
        REFRESH_SECRET,
        TELEGRAM_BOT_TOKEN: '111:test-bot-token',
        DAILY_SEED_SECRET: 'daily-seed-secret-at-least-16!!',
      },
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each([
    ['hunter-streak', 'duel_win_streak'],
    ['dangerous-host', 'duel_host_win_streak'],
    ['dangerous-guest', 'duel_guest_win_streak'],
    ['stable-student', 'training_40_of_50_streak'],
  ])('retains the ongoing internal series after claiming %s', async (achievementId, key) => {
    const userId = await createUser(app);
    if (key.startsWith('duel_'))
      await app.pg.query('update users set level=2 where id=$1', [userId]);
    await openFirstAchievementStages(app.pg, userId, new Date('2026-09-13T10:00Z'));
    await app.pg.query(
      `update user_achievement_stages set completed_at=now(),progress='{"wins":9,"days":9}'
      where user_id=$1 and achievement_id=$2`,
      [userId, achievementId],
    );
    await app.pg.query(
      `insert into achievement_progress(user_id,key,state) values($1,$2,'{"count":9,"lastMatchId":"last","lastTrainingSessionId":"last-training"}')`,
      [userId, key],
    );
    const token = await issueAccessToken(userId);
    const response = await app.inject({
      method: 'POST',
      url: `/achievements/${achievementId}/claim`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const progress = (
      await app.pg.query('select state from achievement_progress where user_id=$1 and key=$2', [
        userId,
        key,
      ])
    ).rows[0].state;
    expect(progress).toMatchObject({
      count: 9,
      lastMatchId: 'last',
      lastTrainingSessionId: 'last-training',
    });
  });

  it('claims a completed achievement once and grants configured rewards', async () => {
    const userId = await createUser(app);
    const token = await issueAccessToken(userId);
    await app.pg.query(
      `update achievements
          set reward_currency = 12, reward_stars = 3, reward_experience = 3,
              reward_tokens = 2
        where id = 'first-goal'`,
    );
    await app.pg.query(
      `insert into user_achievements (user_id, achievement_id, completed_at)
       values ($1, 'first-goal', now())`,
      [userId],
    );

    const res = await app.inject({
      method: 'POST',
      url: '/achievements/first-goal/claim',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      achievement: { id: 'first-goal', status: 'claimed' },
      balances: {
        currencyBalance: 12,
        starBalance: 3,
        experienceBalance: 3,
        tokenBalance: 2,
      },
      rewards: { currency: 12, stars: 3, experience: 3, tokens: 2 },
    });

    const again = await app.inject({
      method: 'POST',
      url: '/achievements/first-goal/claim',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(again.statusCode).toBe(409);

    const userRows = await app.pg.query<{ xp: number; experience: number }>(
      `select xp, experience from users where id = $1`,
      [userId],
    );
    expect(userRows.rows[0]).toMatchObject({ xp: 3, experience: 3 });

    const experienceStage = await app.pg.query<{ progress: Record<string, number> }>(
      `select progress from user_achievement_stages
        where user_id = $1 and achievement_id = 'career-experience' and stage_number = 1`,
      [userId],
    );
    expect(experienceStage.rows).toEqual([{ progress: { total: 3 } }]);

    const tokenRows = await app.pg.query<{ balance: number }>(
      `select balance from user_reward_token_account where user_id = $1`,
      [userId],
    );
    expect(tokenRows.rows).toEqual([{ balance: 2 }]);
    const tokenLedgerRows = await app.pg.query<{ amount: number; balance_after: number }>(
      `select amount, balance_after
         from achievement_token_ledger
        where user_id = $1 and achievement_id = 'first-goal'`,
      [userId],
    );
    expect(tokenLedgerRows.rows).toEqual([{ amount: 2, balance_after: 2 }]);

    const ledgerRows = await app.pg.query<{
      available_delta: number;
      balance_after: number;
      metadata: Record<string, unknown>;
    }>(
      `select available_delta, balance_after, metadata
         from currency_ledger
        where user_id = $1 and reason = 'achievement_reward'`,
      [userId],
    );
    expect(ledgerRows.rows).toEqual([
      {
        available_delta: 12,
        balance_after: 12,
        metadata: {
          achievement_id: 'first-goal',
          experience: 3,
          stars: 3,
          tokens: 2,
          title: 'Награда за достижение «Первая шайба»',
        },
      },
    ]);

    const inventory = await app.inject({
      method: 'GET',
      url: '/inventory/transactions?filter=credit&limit=20',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(inventory.statusCode).toBe(200);
    expect(inventory.json().transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Награда за достижение «Первая шайба»',
          category: 'reward',
          flow: 'credit',
          amounts: [
            { currency: 'coin', value: 12 },
            { currency: 'star', value: 3 },
            { currency: 'experience', value: 3 },
          ],
        }),
      ]),
    );
  });

  it('claims one completed stage atomically and opens only the next stage', async () => {
    const userId = await createUser(app);
    const token = await issueAccessToken(userId);
    const openedAt = new Date('2026-09-13T10:00:00.000Z');
    await openFirstAchievementStages(app.pg, userId, openedAt);
    await app.pg.query(
      `update achievement_stages
          set reward_currency = 12, reward_stars = 3, reward_experience = 3, reward_tokens = 2
        where achievement_id = 'ice-hand' and stage_number = 1`,
    );
    await app.pg.query(
      `update user_achievement_stages
          set completed_at = '2026-09-13T10:01:00.000Z', progress = '{"accuracyPercent":100}'
        where user_id = $1 and achievement_id = 'ice-hand' and stage_number = 1`,
      [userId],
    );

    const response = await app.inject({
      method: 'POST',
      url: '/achievements/ice-hand/claim',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      stage: { claimed: 1, opened: 2 },
      rewards: { currency: 12, stars: 3, experience: 3, tokens: 2 },
      balances: {
        currencyBalance: 12,
        starBalance: 3,
        experienceBalance: 3,
        tokenBalance: 2,
      },
    });

    const stages = await app.pg.query<{
      stage_number: number;
      claimed_at: Date | null;
      completed_at: Date | null;
      reward_snapshot: Record<string, number> | null;
    }>(
      `select stage_number, claimed_at, completed_at, reward_snapshot
         from user_achievement_stages
        where user_id = $1 and achievement_id = 'ice-hand'
        order by stage_number`,
      [userId],
    );
    expect(stages.rows).toEqual([
      expect.objectContaining({
        stage_number: 1,
        claimed_at: expect.any(Date),
        completed_at: expect.any(Date),
        reward_snapshot: { currency: 12, stars: 3, experience: 3, tokens: 2 },
      }),
      expect.objectContaining({
        stage_number: 2,
        claimed_at: null,
        completed_at: null,
        reward_snapshot: null,
      }),
    ]);

    const ledger = await app.pg.query<{ metadata: Record<string, unknown> }>(
      `select metadata from currency_ledger
        where user_id = $1 and reason = 'achievement_reward'`,
      [userId],
    );
    expect(ledger.rows[0]?.metadata).toMatchObject({
      achievement_id: 'ice-hand',
      stage_number: 1,
    });

    const again = await app.inject({
      method: 'POST',
      url: '/achievements/ice-hand/claim',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(again.statusCode).toBe(409);
  });

  it('completes the next experience stage from claim reward experience', async () => {
    const userId = await createUser(app);
    const token = await issueAccessToken(userId);
    await openFirstAchievementStages(app.pg, userId, new Date('2026-09-13T10:00:00.000Z'));
    await app.pg.query(
      `update achievement_stages
          set reward_experience = 1000
        where achievement_id = 'career-experience' and stage_number = 1`,
    );
    await app.pg.query(
      `update user_achievement_stages
          set completed_at = '2026-09-13T10:01:00.000Z'
        where user_id = $1 and achievement_id = 'career-experience' and stage_number = 1`,
      [userId],
    );

    const response = await app.inject({
      method: 'POST',
      url: '/achievements/career-experience/claim',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);

    const next = await app.pg.query<{
      progress: Record<string, number>;
      completed_at: Date | null;
    }>(
      `select progress, completed_at from user_achievement_stages
        where user_id = $1 and achievement_id = 'career-experience' and stage_number = 2`,
      [userId],
    );
    expect(next.rows).toEqual([
      {
        progress: { total: 1000 },
        completed_at: expect.any(Date),
      },
    ]);
  });

  it('waits for the users row before taking a currency-account write lock', async () => {
    const userId = await createUser(app);
    const token = await issueAccessToken(userId);
    await app.pg.query(
      `insert into user_achievements (user_id, achievement_id, completed_at)
       values ($1, 'first-goal', now())`,
      [userId],
    );

    const blocker = await app.pg.connect();
    try {
      await blocker.query('begin');
      const blockerBackend = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
      await blocker.query('select id from users where id = $1 for update', [userId]);

      const claimPromise = app.inject({
        method: 'POST',
        url: '/achievements/first-goal/claim',
        headers: { authorization: `Bearer ${token}` },
      });
      const blocked = await waitForBlockedWriter(
        app.pg,
        blockerBackend.rows[0]!.pid,
        /select id\s+from users/i,
      );

      await blocker.query('commit');
      const claim = await claimPromise;
      expect(claim.statusCode).toBe(200);
      expect(blocked.accountWriteLockHeld).toBe(false);
      expect(blocked.query).toMatch(/users/i);
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }
  });

  it('lists active and future achievements with status and unclaimed count', async () => {
    const userId = await createUser(app);
    const token = await issueAccessToken(userId);
    await app.pg.query(
      `insert into user_achievements (user_id, achievement_id, completed_at)
       values ($1, 'first-goal', now())`,
      [userId],
    );

    const res = await app.inject({
      method: 'GET',
      url: '/achievements',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      unclaimedCount: number;
      achievements: Array<{
        id: string;
        availability: string;
        futureTag: string | null;
        status: string;
        isClaimable: boolean;
      }>;
    };
    expect(body.unclaimedCount).toBe(1);
    expect(body.achievements.find((achievement) => achievement.id === 'first-goal')).toMatchObject({
      status: 'completed_unclaimed',
      isClaimable: true,
    });
    expect(body.achievements.find((achievement) => achievement.id === 'pro-ticket')).toMatchObject({
      availability: 'future',
      futureTag: 'future/pro',
      status: 'locked',
    });
  });
});
