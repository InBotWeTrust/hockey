import { cupRulesVersion, createGame, advanceToTick, fatigue, shoot } from '@hockey/game-core/newYear';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NEW_YEAR_MODE, saveGameSetting } from '../../src/duel/gameSettings.js';
import { buildApp } from '../../src/app.js';
import { createJwt } from '../../src/auth/jwt.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { applyMigrations } from '../../src/db/migrations.js';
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

const JWT_SECRET = 'bonus-route-access-secret';
const REFRESH_SECRET = 'bonus-route-refresh-secret';
const BONUS_SEED_SECRET = 'bonus-route-seed-secret-at-least-16';
describe.skipIf(!hasIntegrationEnv)('/new-year', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  beforeAll(async () => {
    const initPool = createTestPool();
    await resetDatabase(initPool);
    await applyMigrations(initPool, MIGRATIONS_DIR);
    await initPool.end();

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
        TELEGRAM_BOT_TOKEN: 'test-bot-token',
        DAILY_SEED_SECRET: BONUS_SEED_SECRET,
        BONUS_DAILY_ATTEMPT_LIMIT: 2,
        NEW_YEAR_DAILY_ATTEMPT_LIMIT: 3,
      },
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
    pool = app.pg;
  });

  afterAll(async () => {
    await app.close();
  });

  it('counts unique starts and awards each replayed level once', async () => {
    expect((await app.inject({ method: 'GET', url: '/new-year' })).statusCode).toBe(401);
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: 'cup-player',
      displayName: 'Cup Player',
      timezone: 'Europe/Moscow',
    });
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    const headers = { authorization: 'Bearer ' + (await jwt.issueAccessToken({ sub: user.id })) };
    const post = (url: string, payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/new-year/' + url, headers, payload });
    const mode = () => app.inject({ method: 'GET', url: '/new-year/mode', headers });
    expect((await mode()).json()).toEqual({ enabled: false });
    expect(
      (await post('start', { rulesVersion: cupRulesVersion, level: 1, requestId: randomUUID() })).statusCode,
    ).toBe(403);
    await saveGameSetting(pool, NEW_YEAR_MODE, 'enabled', user.id);
    expect((await mode()).json()).toEqual({ enabled: true });
    expect(
      (await post('start', { rulesVersion: cupRulesVersion, level: 3, requestId: randomUUID() })).statusCode,
    ).toBe(409);
    for (const level of [1, 2, 3]) {
      const requestId = randomUUID();
      const start = await post('start', { rulesVersion: cupRulesVersion, level, requestId });
      expect(start.statusCode, start.body).toBe(200);
      expect(start.json().limit).toBe(3);
      expect(start.json().remaining).toBe(3 - level);
      expect((await post('start', { rulesVersion: cupRulesVersion, level, requestId })).json()).toEqual(
        start.json(),
      );
      const id = start.json().id as string;
      expect((await post('finish', { id, shots: Array(27).fill(0) })).statusCode).toBe(409);
      const game = createGame(level, id);
      const shots: number[] = [];
      if (level === 1) {
        for (const tick of [108, 147]) {
          advanceToTick(game, tick);
          expect(shoot(game)).toBe(true);
          shots.push(tick);
        }
        advanceToTick(game, 198);
        expect(game.result).toBe('scatter');
      }
      for (let tick = level === 1 ? 198 : 0; game.status === 'playing'; tick += 6) {
        advanceToTick(game, tick);
        if (game.shot || game.next > game.t || !fatigue(game).canShoot) continue;
        const future = structuredClone(game);
        shoot(future);
        advanceToTick(future, tick + 54);
        if ((future.result === 'goal' || future.result === 'frost') && shoot(game))
          shots.push(tick);
      }
      expect(game.status).toBe('won');
      await pool.query(
        "update new_year_cup_attempt set started_at=now()-interval '181 seconds' where id=$1",
        [id],
      );
      if (level === 3) {
        const fourth = await post('start', { rulesVersion: cupRulesVersion, level: 1, requestId: randomUUID() });
        expect(fourth.statusCode).toBe(409);
        expect(fourth.json().error.code).toBe('limit');
        await saveGameSetting(pool, NEW_YEAR_MODE, 'disabled', user.id);
      }
      const result = await post('finish', { id, shots });
      expect(result.statusCode, result.body).toBe(200);
      expect(result.json().cleared).toEqual([1, 2, 3].slice(0, level));
      expect(result.json().ornaments).toEqual([1, 2, 3].slice(0, level));
      expect((await post('finish', { id, shots })).json()).toEqual(result.json());
      expect(
        (
          await pool.query(
            "select * from user_arena_unlock where user_id=$1 and source_type='new_year_2027'",
            [user.id],
          )
        ).rowCount,
      ).toBe(0);
    }
    expect(
      (await pool.query('select xp,experience from users where id=$1', [user.id])).rows[0],
    ).toMatchObject({ xp: 30, experience: 30 });
  });
});
