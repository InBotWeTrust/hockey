import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { GAME_CORE_VERSION, getDailyPeriodSpeedPreset } from '@hockey/game-core';
import { buildApp } from '../../src/app.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { createJwt } from '../../src/auth/jwt.js';
import { waitForDailyCompletionSideEffects } from '../../src/duel/daily/completionSideEffects.js';
import { lockUserGameplay } from '../../src/duel/gameplayLocks.js';
import {
  createTestPool,
  createTestRedis,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
  getTestUrls,
} from '../helpers/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';
const DAILY_SEED_SECRET = 'daily-seed-secret-at-least-16!!';

interface ShotInputBody {
  tapTime: number;
}

const SAMPLE_INPUT: ShotInputBody = { tapTime: 1500 };

describe.skipIf(!hasIntegrationEnv)('/duel/daily/*', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  let userId: string;
  let accessToken: string;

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
        DAILY_SEED_SECRET,
      },
    });
    pool = app.pg;
  });

  afterAll(async () => {
    await waitForDailyCompletionSideEffects();
    await app.close();
  });

  beforeEach(async () => {
    await waitForDailyCompletionSideEffects();
    await pool.query(
      `truncate users, auth_providers, user_equipment, user_sticks,
              training_session, day_pool, period_log, shot_session, event_log
              restart identity cascade`,
    );
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: 'duel-test-1',
      displayName: 'Tester',
      timezone: 'Europe/Moscow',
    });
    userId = user.id;
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    accessToken = await jwt.issueAccessToken({ sub: userId });
  });

  function authHeader() {
    return { authorization: `Bearer ${accessToken}` };
  }

  async function getState() {
    const res = await app.inject({
      method: 'GET',
      url: '/duel/daily/state',
      headers: authHeader(),
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  async function startPeriod() {
    const res = await app.inject({
      method: 'POST',
      url: '/duel/daily/period/start',
      headers: authHeader(),
    });
    return res;
  }

  async function submitShot(shotIndex: number, claimedResult = 'goal') {
    return app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      headers: authHeader(),
      payload: {
        shot_index: shotIndex,
        input: { tapTime: 1000 + shotIndex * 50 },
        claimed_result: claimedResult,
      },
    });
  }

  async function startTraining(periodNumber = 1) {
    return app.inject({
      method: 'POST',
      url: '/duel/training/start',
      headers: authHeader(),
      payload: { period_number: periodNumber },
    });
  }

  async function submitTrainingShot(shotIndex: number, claimedResult = 'goal') {
    return app.inject({
      method: 'POST',
      url: '/duel/training/shot',
      headers: authHeader(),
      payload: {
        shot_index: shotIndex,
        input: { tapTime: 1000 + shotIndex * 50 },
        claimed_result: claimedResult,
      },
    });
  }

  async function createPlayoffDayBlock(firstGameStartsAt: Date): Promise<void> {
    const opponent = await findOrCreateTelegramUser(pool, {
      providerUid: `daily-lock-opponent-${Date.now()}-${Math.random()}`,
      displayName: 'Opponent',
      timezone: 'Europe/Moscow',
    });
    const tournament = await pool.query<{ id: string }>(
      `insert into tournament (slug, title, status, regular_source, created_by)
       values ($1, 'Daily lock cup', 'playoff', 'head_to_head', $2)
       returning id`,
      [`daily-lock-${Date.now()}-${Math.random()}`, userId],
    );
    const home = await pool.query<{ id: string }>(
      `insert into tournament_participant (tournament_id, user_id, state)
       values ($1, $2, 'approved') returning id`,
      [tournament.rows[0]!.id, userId],
    );
    const away = await pool.query<{ id: string }>(
      `insert into tournament_participant (tournament_id, user_id, state)
       values ($1, $2, 'approved') returning id`,
      [tournament.rows[0]!.id, opponent.id],
    );
    const round = await pool.query<{ id: string }>(
      `insert into tournament_round (tournament_id, stage, number, status)
       values ($1, 'playoff', 1, 'open') returning id`,
      [tournament.rows[0]!.id],
    );
    const gameDay = await pool.query<{ id: string }>(
      `insert into tournament_round_game_day
         (round_id, day_number, local_date, first_game_local_time, first_game_starts_at,
          max_result_bearing_games, readiness_duration, planned_start_interval, status)
       values ($1, 1, ($2::timestamptz at time zone 'Europe/Moscow')::date, '18:00', $2,
               7, interval '10 minutes', interval '15 minutes', 'open') returning id`,
      [round.rows[0]!.id, firstGameStartsAt],
    );
    const fixture = await pool.query<{ id: string }>(
      `insert into tournament_fixture
         (tournament_id, round_id, fixture_number, home_participant_id,
          away_participant_id, scheduled_starts_at, window_ends_at, status)
       values ($1, $2, 1, $3, $4, $5, $6, 'active') returning id`,
      [
        tournament.rows[0]!.id,
        round.rows[0]!.id,
        home.rows[0]!.id,
        away.rows[0]!.id,
        firstGameStartsAt,
        new Date(firstGameStartsAt.getTime() + 60 * 60_000),
      ],
    );
    await pool.query(
      `insert into tournament_fixture_attempt
         (fixture_id, round_game_day_id, attempt_number, kind, status,
          scheduled_starts_at, readiness_expires_at, hard_deadline_at, is_result_bearing)
       values ($1, $2, 1, 'initial', 'active', $3, $4, $5, true)`,
      [
        fixture.rows[0]!.id,
        gameDay.rows[0]!.id,
        firstGameStartsAt,
        new Date(firstGameStartsAt.getTime() + 10 * 60_000),
        new Date(firstGameStartsAt.getTime() + 60 * 60_000),
      ],
    );
  }

  it('initial state is idle with no day_pool', async () => {
    const s = await getState();
    expect(s.state).toBe('idle');
    expect(s.current_period).toBe(0);
    expect(s.shots_per_period).toBe(30);
    expect(s.total_periods).toBe(3);
    expect(s.period_started_at).toBeNull();
    expect(s.server_now).toEqual(expect.any(String));
    expect(s.previous_game).toBeNull();
    expect(s.training_cooldown_ends_at).toBeNull();
    expect(s.gameplay_lock).toBeNull();

    const { rows } = await pool.query('select count(*)::int as n from day_pool');
    expect(rows[0].n).toBe(0);
  });

  it('lets a novice at 99 of 100 goals start daily immediately after an open-training shot', async () => {
    await pool.query(`insert into game_settings (key, value, label, description)
      values ('amateur.unlock_goals_required', '100'::jsonb, 'Qualification', 'Test')
      on conflict (key) do update set value = excluded.value`);
    await pool.query('update users set daily_goals_total = 99 where id = $1', [userId]);
    expect((await startTraining(1)).statusCode).toBe(200);
    expect((await submitTrainingShot(1)).statusCode).toBe(200);
    const state = await getState();
    expect(state.training_cooldown_ends_at).toBeNull();
    expect(state.gameplay_lock).toBeNull();
    expect((await startPeriod()).statusCode).toBe(200);
  });

  it('applies recovery when a level-one player reaches the configured 100-goal threshold', async () => {
    await pool.query(`insert into game_settings (key, value, label, description)
      values ('amateur.unlock_goals_required', '100'::jsonb, 'Qualification', 'Test')
      on conflict (key) do update set value = excluded.value`);
    expect((await startTraining(1)).statusCode).toBe(200);
    expect((await submitTrainingShot(1)).statusCode).toBe(200);
    await pool.query('update users set daily_goals_total = 100 where id = $1', [userId]);
    expect((await getState()).gameplay_lock).toMatchObject({ reason: 'recent_gameplay' });
    expect((await startPeriod()).statusCode).toBe(409);
  });

  it('locks amateur daily start for one hour after a training shot', async () => {
    await pool.query('update users set level = 2 where id = $1', [userId]);
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values (
         'training.daily_cooldown_minutes',
         to_jsonb(60),
         'Блокировка дневной игры',
         'test'
       )
       on conflict (key) do update set value = excluded.value`,
    );

    const training = await startTraining(1);
    expect(training.statusCode).toBe(200);
    const shot = await submitTrainingShot(1);
    expect(shot.statusCode).toBe(200);

    const lockedState = await getState();
    expect(lockedState.training_cooldown_ends_at).not.toBeNull();
    expect(lockedState.gameplay_lock).toEqual({
      blocked: true,
      reason: 'recent_gameplay',
      ends_at: lockedState.training_cooldown_ends_at,
      tournament_starts_at: null,
    });

    const lockedStart = await startPeriod();
    expect(lockedStart.statusCode).toBe(409);

    await pool.query(
      `update shot_session
          set created_at = now() - interval '61 minutes'
        where user_id = $1 and mode = 'training'`,
      [userId],
    );
    const unlockedState = await getState();
    expect(unlockedState.training_cooldown_ends_at).toBeNull();
    expect(unlockedState.gameplay_lock).toBeNull();

    const start = await startPeriod();
    expect(start.statusCode).toBe(200);
    expect(start.json().state).toBe('period_active');
  });

  it('start first period creates a day_pool with daily_seed and period_active', async () => {
    const res = await startPeriod();
    expect(res.statusCode).toBe(200);
    const s = res.json();
    expect(s.state).toBe('period_active');
    expect(s.current_period).toBe(1);
    expect(s.period_started_at).toEqual(expect.any(String));
    expect(s.period_ends_at).not.toBeNull();
    expect(s.server_now).toEqual(expect.any(String));
    expect(s.current_period_shots).toBe(0);

    const { rows } = await pool.query('select * from day_pool where user_id=$1', [userId]);
    expect(rows.length).toBe(1);
    expect(rows[0].state).toBe('period_active');
    expect(rows[0].current_period).toBe(1);
    expect(rows[0].daily_seed).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].game_core_version).toBeGreaterThan(0);
  });

  it('allows a daily period whose full duration ends before the T-60 boundary', async () => {
    await createPlayoffDayBlock(new Date(Date.now() + 81 * 60_000));

    const response = await startPeriod();

    expect(response.statusCode).toBe(200);
  });

  it('rejects a daily period whose full duration can reach the T-60 boundary', async () => {
    await createPlayoffDayBlock(new Date(Date.now() + 80 * 60_000));

    const response = await startPeriod();

    expect(response.statusCode).toBe(409);
  });

  it('allows an accepted daily period to continue after the scheduled lock begins', async () => {
    const started = await startPeriod();
    expect(started.statusCode).toBe(200);
    await createPlayoffDayBlock(new Date(Date.now() + 20 * 60_000));

    const response = await submitShot(1);

    expect(response.statusCode).toBe(200);
  });

  it('rejects an accepted daily period shot once the scheduled tournament block starts', async () => {
    expect((await startPeriod()).statusCode).toBe(200);
    await createPlayoffDayBlock(new Date(Date.now() - 1_000));

    expect((await submitShot(1)).statusCode).toBe(409);
    expect((await getState()).gameplay_lock).toMatchObject({ reason: 'scheduled_tournament' });
    expect(
      (await pool.query('select id from shot_session where user_id = $1', [userId])).rowCount,
    ).toBe(0);
  });

  it('persists post-lock daily acceptance time and exposes an active daily lock', async () => {
    const arrivedAt = new Date();
    const acceptedAt = new Date(arrivedAt.getTime() + 2_000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(arrivedAt);
    const gate = await pool.connect();
    try {
      expect((await startPeriod()).statusCode).toBe(200);
      await gate.query('begin');
      await lockUserGameplay(gate, userId);
      const pending = submitShot(1);
      await vi.waitFor(async () => {
        const { rows } = await pool.query<{ waiting: number }>(
          `select count(*)::int as waiting from pg_locks
           where locktype = 'advisory' and not granted
             and database = (select oid from pg_database where datname = current_database())`,
        );
        expect(rows[0]!.waiting).toBe(1);
      });
      vi.setSystemTime(acceptedAt);
      await gate.query('commit');
      const response = await pending;
      expect(response.statusCode).toBe(200);
      expect(response.json().state.server_now).toBe(acceptedAt.toISOString());
      const shot = await pool.query<{ created_at: Date }>(
        "select created_at from shot_session where user_id = $1 and mode = 'daily'",
        [userId],
      );
      expect(shot.rows[0]!.created_at.toISOString()).toBe(acceptedAt.toISOString());
      const training = await app.inject({
        method: 'GET',
        url: '/duel/training/state',
        headers: authHeader(),
      });
      expect(training.json().gameplay_lock).toEqual({
        blocked: true,
        reason: 'active_daily',
        ends_at: null,
        tournament_starts_at: null,
      });
    } finally {
      await gate.query('rollback');
      gate.release();
      vi.useRealTimers();
    }
  });

  it('returns authoritative state without waiting for pending achievement recovery', async () => {
    const started = await startPeriod();
    expect(started.statusCode).toBe(200);

    const locker = await pool.connect();
    await locker.query('begin');
    await locker.query('lock table event_log in access exclusive mode');
    const responsePromise = app.inject({
      method: 'GET',
      url: '/duel/daily/state',
      headers: authHeader(),
    });

    try {
      const outcome = await Promise.race([
        responsePromise.then((response) => ({ kind: 'response' as const, response })),
        new Promise<{ kind: 'timeout' }>((resolve) => {
          setTimeout(() => resolve({ kind: 'timeout' }), 300);
        }),
      ]);
      expect(outcome.kind).toBe('response');
      if (outcome.kind === 'response') {
        expect(outcome.response.statusCode).toBe(200);
        expect(outcome.response.json().state).toBe('period_active');
      }
    } finally {
      await locker.query('rollback');
      locker.release();
      await responsePromise;
    }
  });

  it('daily history includes all-time summary from registration day', async () => {
    await pool.query(`update users set created_at = now() - interval '9 days' where id = $1`, [
      userId,
    ]);
    const completed = await pool.query<{ id: string }>(
      `insert into day_pool
         (user_id, day_date, state, current_period, closed_at, game_core_version, daily_seed)
       values ($1, ((now() at time zone 'Europe/Moscow')::date - 2), 'closed', 3, now(), 45, 'seed-completed')
       returning id`,
      [userId],
    );
    const partial = await pool.query<{ id: string }>(
      `insert into day_pool
         (user_id, day_date, state, current_period, closed_at, game_core_version, daily_seed)
       values ($1, ((now() at time zone 'Europe/Moscow')::date - 1), 'closed', 1, now(), 45, 'seed-partial')
       returning id`,
      [userId],
    );
    await pool.query(
      `insert into period_log
         (day_pool_id, period_number, started_at, ended_at, shots_taken, goals, closed_reason)
       values
         ($1, 1, now() - interval '30 minutes', now() - interval '10 minutes', 10, 4, 'quota'),
         ($1, 2, now() - interval '30 minutes', now() - interval '10 minutes', 10, 3, 'quota'),
         ($1, 3, now() - interval '30 minutes', now() - interval '10 minutes', 10, 3, 'quota'),
         ($2, 1, now() - interval '30 minutes', now() - interval '10 minutes', 5, 2, 'timeout')`,
      [completed.rows[0]!.id, partial.rows[0]!.id],
    );
    await pool.query(
      `insert into shot_session
         (user_id, mode, day_pool_id, period_number, shot_index, seed, input_payload, server_result, game_core_version)
       select $1::uuid, 'daily', $2::uuid, 1, n, 'seed-completed-' || n, '{}'::jsonb,
              case when n <= 10 then 'goal' else 'save' end,
              45
         from generate_series(1, 30) as n
       union all
       select $1::uuid, 'daily', $3::uuid, 1, n, 'seed-partial-' || n, '{}'::jsonb,
              case when n <= 2 then 'goal' else 'save' end,
              45
         from generate_series(1, 5) as n`,
      [userId, completed.rows[0]!.id, partial.rows[0]!.id],
    );

    const res = await app.inject({
      method: 'GET',
      url: '/duel/daily/history?limit=20',
      headers: authHeader(),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().games).toHaveLength(2);
    expect(res.json().summary).toMatchObject({
      possible_games: 10,
      played_games: 2,
      completed_games: 1,
      total_shots: 35,
      total_goals: 12,
    });
  });

  it('rejects a shot whose tapTime moves backwards from the last accepted shot', async () => {
    const start = await startPeriod();
    expect(start.statusCode).toBe(200);

    const first = await submitShot(1);
    expect(first.statusCode).toBe(200);

    const shot = await app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      headers: authHeader(),
      payload: {
        shot_index: 2,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });

    expect(shot.statusCode).toBe(409);
  });

  it('completes the second period on the 30th monotonic shot after a long client-side pause', async () => {
    const firstPeriod = await startPeriod();
    expect(firstPeriod.statusCode).toBe(200);
    for (let shotIndex = 1; shotIndex <= 30; shotIndex += 1) {
      const accepted = await submitShot(shotIndex);
      expect(accepted.statusCode).toBe(200);
    }
    await pool.query(
      `update day_pool
          set break_started_at = now() - interval '16 minutes'
        where user_id = $1`,
      [userId],
    );
    expect((await getState()).state).toBe('idle');

    const secondPeriod = await startPeriod();
    expect(secondPeriod.statusCode).toBe(200);
    expect(secondPeriod.json().current_period).toBe(2);

    for (let shotIndex = 1; shotIndex < 30; shotIndex += 1) {
      const accepted = await submitShot(shotIndex);
      expect(accepted.statusCode).toBe(200);
    }

    await pool.query(
      `update day_pool
          set period_started_at = now() - interval '5 minutes'
        where user_id = $1`,
      [userId],
    );

    const resumed = await submitShot(30);

    expect(resumed.statusCode).toBe(200);
    expect(resumed.json().state.state).toBe('break_active');
    expect(resumed.json().state.current_period).toBe(2);
  });

  it('uses the latest accepted shot instead of the historical maximum tapTime', async () => {
    const start = await startPeriod();
    expect(start.statusCode).toBe(200);

    expect((await submitShot(1)).statusCode).toBe(200);
    expect((await submitShot(2)).statusCode).toBe(200);
    await pool.query(
      `update shot_session
          set input_payload = jsonb_set(
            input_payload,
            '{tapTime}',
            to_jsonb(case shot_index when 1 then 2000 else 1000 end)
          )
        where user_id = $1
          and mode = 'daily'
          and period_number = 1
          and shot_index in (1, 2)`,
      [userId],
    );

    const resumed = await app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      headers: authHeader(),
      payload: {
        shot_index: 3,
        input: { tapTime: 1500 },
        claimed_result: 'goal',
      },
    });
    expect(resumed.statusCode).toBe(200);

    const backwards = await app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      headers: authHeader(),
      payload: {
        shot_index: 4,
        input: { tapTime: 1400 },
        claimed_result: 'goal',
      },
    });
    expect(backwards.statusCode).toBe(409);
  });

  it('writes a diagnostic event when a daily shot is rejected as stale', async () => {
    const start = await startPeriod();
    expect(start.statusCode).toBe(200);

    const first = await submitShot(1);
    expect(first.statusCode).toBe(200);

    const shot = await app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      headers: authHeader(),
      payload: {
        shot_index: 2,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });

    expect(shot.statusCode).toBe(409);

    const { rows } = await pool.query(
      `select payload
         from event_log
        where user_id = $1 and type = 'daily_shot_rejected'
        order by created_at desc
        limit 1`,
      [userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toMatchObject({
      mode: 'daily',
      reason: 'tap_time_stale',
      requested_shot_index: 2,
      current_shots: 1,
    });
  });

  it('rejects starting period when state is period_active', async () => {
    const first = await startPeriod();
    expect(first.statusCode).toBe(200);
    expect(first.json().state).toBe('period_active');
    const res = await startPeriod();
    expect(res.statusCode).toBe(409);
  });

  it('shot index must equal expected (server count + 1)', async () => {
    await startPeriod();
    const wrong = await submitShot(2);
    expect(wrong.statusCode).toBe(409);

    const ok = await submitShot(1);
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(['goal', 'save', 'miss']).toContain(body.server_result);
    expect(body.state.current_period_shots).toBe(1);
  });

  it('30th shot transitions to break_active and writes period_log with closed_reason=quota', async () => {
    await startPeriod();
    let last;
    for (let i = 1; i <= 30; i += 1) {
      const r = await submitShot(i);
      expect(r.statusCode).toBe(200);
      last = r.json();
    }
    expect(last.state.state).toBe('break_active');
    expect(last.state.current_period).toBe(1);
    expect(last.state.break_ends_at).not.toBeNull();

    const { rows } = await pool.query(
      `select shots_taken, goals, closed_reason
         from period_log where day_pool_id = (select id from day_pool where user_id=$1)`,
      [userId],
    );
    expect(rows.length).toBe(1);
    expect(rows[0].shots_taken).toBe(30);
    expect(rows[0].closed_reason).toBe('quota');

    await vi.waitFor(async () => {
      const evaluated = await pool.query<{ count: string }>(
        `select count(*)::text as count
           from event_log
          where user_id = $1
            and type = 'daily_period_achievements_evaluated'`,
        [userId],
      );
      expect(Number(evaluated.rows[0]?.count)).toBe(1);
    });

    // A missing completion marker represents a process interruption after
    // the period commit. The next state request must safely replay evaluation.
    await pool.query(
      `delete from event_log
        where user_id = $1
          and type = 'daily_period_achievements_evaluated'`,
      [userId],
    );
    await getState();
    await vi.waitFor(async () => {
      const retried = await pool.query<{ count: string }>(
        `select count(*)::text as count
           from event_log
          where user_id = $1
            and type = 'daily_period_achievements_evaluated'`,
        [userId],
      );
      expect(Number(retried.rows[0]?.count)).toBe(1);
    });
  });

  it('rejects 31st shot (state is break_active after quota)', async () => {
    await startPeriod();
    for (let i = 1; i <= 30; i += 1) {
      await submitShot(i);
    }
    const r = await submitShot(31);
    expect(r.statusCode).toBe(409);
  });

  it('break_active times out after 15m → state idle, can start period 2', async () => {
    await startPeriod();
    for (let i = 1; i <= 30; i += 1) await submitShot(i);

    // Backdate break_started_at by 16 minutes to simulate timer expiry.
    await pool.query(
      `update day_pool set break_started_at = now() - interval '16 minutes' where user_id=$1`,
      [userId],
    );
    const s = await getState();
    expect(s.state).toBe('idle');
    expect(s.current_period).toBe(1);

    const start2 = await startPeriod();
    expect(start2.statusCode).toBe(200);
    expect(start2.json().current_period).toBe(2);
  });

  it('period timeout (20m) closes period with closed_reason=timeout and partial shots', async () => {
    await startPeriod();
    await submitShot(1);
    await submitShot(2);
    await pool.query(
      `update day_pool set period_started_at = now() - interval '21 minutes' where user_id=$1`,
      [userId],
    );
    const s = await getState();
    expect(s.state).toBe('break_active');
    expect(s.recent_periods[0].duration_ms).toBe(20 * 60 * 1000);

    const { rows } = await pool.query(
      `select shots_taken, closed_reason from period_log
        where day_pool_id = (select id from day_pool where user_id=$1)`,
      [userId],
    );
    expect(rows.length).toBe(1);
    expect(rows[0].shots_taken).toBe(2);
    expect(rows[0].closed_reason).toBe('timeout');
  });

  it.each([141, 142, 160])('resumes version %i daily period without enrolling an existing player', async version => {
    expect((await startPeriod()).statusCode).toBe(200);
    await pool.query('update day_pool set game_core_version=$2, aim=null where user_id=$1', [userId, version]);
    expect((await getState()).state).toBe('period_active');
    expect((await submitShot(1)).statusCode).toBe(200);
    expect((await submitShot(1)).statusCode).toBe(409);
    const shots = await pool.query('select game_core_version from shot_session where user_id=$1', [userId]);
    expect(shots.rows).toEqual([{ game_core_version: version }]);
    expect((await pool.query('select 1 from amateur_career where user_id=$1', [userId])).rowCount).toBe(0);
  });

  it('pins the daily version across reloads, rejects incompatible shots and starts fresh tomorrow', async () => {
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    const start = (await startPeriod()).json();
    const version = (v: number) => pool.query('update day_pool set game_core_version=$2 where user_id=$1', [userId, v]);
    await version(999);
    expect((await submitShot(1)).statusCode).toBe(409);
    await version(142);
    expect((await getState()).period_speed_presets).toEqual(start.period_speed_presets);
    expect((await submitShot(1)).statusCode).toBe(200);
    expect((await submitShot(1)).statusCode).toBe(409);
    await pool.query('update day_pool set day_date=day_date-1 where user_id=$1', [userId]);
    expect((await getState()).state).toBe('idle');
    expect((await startPeriod()).statusCode).toBe(200);
    expect((await submitShot(1)).statusCode).toBe(200);
    const shots = await pool.query(
      'select game_core_version from shot_session where user_id=$1 order by created_at', [userId],
    );
    expect(shots.rows.map(row => row.game_core_version)).toEqual([142, GAME_CORE_VERSION]);
    expect((await pool.query("select 1 from amateur_career_event where user_id=$1 and source='daily'", [userId])).rowCount).toBe(1);
  });

  it('uses the same novice physics for preview, play and server resolution', async () => {
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    const preview = await getState();
    expect(preview.career).toMatchObject({ amateur: false, player: { fatigue: 0 } });
    const first = (await startPeriod()).json();
    expect(first.period_speed_presets).toEqual(preview.period_speed_presets);
    for (const periodNumber of [1,2,3]) {
      expect(first.period_speed_presets).toContainEqual({periodNumber, goalFrequency:0.35,
        goalieFrequency:0.52, shooterFrequency:0.45, puckSpeedPerMs:0.7});
    }
    expect((await submitShot(1)).statusCode).toBe(200);
    const shot = (await pool.query("select input_payload from shot_session where user_id=$1", [userId])).rows[0].input_payload;
    expect(shot).toMatchObject({goalFrequency:0.35,goalieFrequency:0.52, shooterFrequency:0.45,
      puckSpeedPerMs:0.7,shooterMotionTime:1050});
  });

  it('checks fatigue stops and derives motion without trusting client speed or motion',async()=>{
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    await startPeriod();
    await pool.query("update day_pool set period_started_at=now()-interval '30 seconds' where user_id=$1",[userId]);
    const shoot=(shooterTapTime:number)=>app.inject({method:'POST',url:'/duel/daily/shot',headers:authHeader(),
      payload:{shot_index:1,input:{tapTime:20500,shooterTapTime,shooterMotionTime:123,shooterFrequency:9},claimed_result:'miss'}});
    expect((await shoot(25000)).statusCode).toBe(400);
    expect((await shoot(17001)).statusCode).toBe(409);
    expect((await shoot(20000)).statusCode).toBe(200);
    expect((await pool.query('select input_payload from shot_session where user_id=$1',[userId])).rows[0].input_payload)
      .toMatchObject({shooterFrequency:0.45,shooterMotionTime:14900});
  });

  it('restores daily skater time without replaying flights and result pauses',async()=>{
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    await startPeriod();
    expect((await submitShot(1)).statusCode).toBe(200);
    await pool.query("update day_pool set period_started_at=now()-interval '10 seconds' where user_id=$1",[userId]);
    const state=await getState();
    const flight=(await pool.query('select input_payload from shot_session where user_id=$1',[userId])).rows[0].input_payload.flightMs;
    const elapsed=Date.parse(state.server_now)-Date.parse(state.period_started_at);
    expect(state.career.sceneMs).toBeCloseTo(elapsed-1000,0);
    expect(state.career.skaterMs).toBeCloseTo(elapsed-1000-flight,0);
  });

  it('day boundary: pool dated yesterday gets closed and state returns idle/period=0', async () => {
    await pool.query('insert into amateur_career(user_id, version) values ($1, 1)', [userId]);
    await startPeriod();
    await submitShot(1);
    // Force pool's day_date to yesterday in user's timezone.
    await pool.query(
      `update day_pool set day_date = (now() at time zone 'Europe/Moscow')::date - 1
         where user_id=$1`,
      [userId],
    );
    const s = await getState();
    expect(s.state).toBe('idle');
    expect(s.current_period).toBe(0);
    expect(s.previous_game).not.toBeNull();
    expect(s.previous_game.day_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.previous_game.total_shots).toBe(1);
    expect(s.previous_game.periods).toHaveLength(1);
    expect(s.previous_game.periods[0].period_number).toBe(1);
    expect(s.previous_game.periods[0].closed_reason).toBe('day_end');
    expect(s.previous_game.periods[0].duration_ms).toBeGreaterThanOrEqual(0);
    expect(s.previous_game.total_duration_ms).toBe(s.previous_game.periods[0].duration_ms);

    const { rows } = await pool.query(
      `select state, closed_reason
         from day_pool dp
         left join period_log pl on pl.day_pool_id = dp.id
        where dp.user_id=$1
        order by dp.created_at desc`,
      [userId],
    );
    expect(rows[0].state).toBe('closed');
    expect(rows[0].closed_reason).toBe('day_end');
    const events = await pool.query(
      `select activity, occurred_at < date_trunc('day', now(), 'Europe/Moscow') as previous_day
         from amateur_career_event where user_id=$1`,
      [userId],
    );
    expect(events.rows).toMatchObject([{ activity: { kind: 'daily', shots: 1 }, previous_day: true }]);
  });

  it('starts a fresh 15-minute second break after the first break was shortened', async () => {
    expect((await startPeriod()).statusCode).toBe(200);
    for(let i=1;i<=30;i++) expect((await submitShot(i)).statusCode).toBe(200);
    await pool.query("update day_pool set caretaker_ready_at=now()-interval '1 second' where user_id=$1",[userId]);
    expect((await getState()).state).toBe('idle');
    expect((await startPeriod()).statusCode).toBe(200);
    expect((await pool.query("select caretaker_ready_at from day_pool where user_id=$1 and state='period_active'", [userId])).rows[0].caretaker_ready_at).toBeNull();
    for(let i=1;i<30;i++) expect((await submitShot(i)).statusCode).toBe(200);
    await pool.query("update day_pool set caretaker_ready_at=now()-interval '1 second' where user_id=$1",[userId]);
    const finalShot=await submitShot(30);
    expect(finalShot.statusCode).toBe(200);
    const result=finalShot.json().state;
    expect(result.state).toBe('break_active');
    expect(Date.parse(result.break_ends_at)-Date.parse(result.server_now)).toBe(15*60*1000);
    expect((await getState()).state).toBe('break_active');
    const game=await app.inject({method:'POST',url:'/duel/daily/caretaker/drift/start',headers:authHeader(),payload:{requestId:randomUUID()}});
    expect(game.statusCode).toBe(200);
    expect(game.json().completed).toBe(false);
  });
  it('runs 3 periods with 2 breaks, then stays closed until the next local day', async () => {
    await pool.query('insert into amateur_career(user_id, version) values ($1, 1)', [userId]);
    const beforeReward = await pool.query('select xp, experience from users where id=$1', [userId]);
    for (let p = 1; p <= 3; p += 1) {
      const start = await startPeriod();
      expect(start.statusCode).toBe(200);
      expect(start.json().current_period).toBe(p);
      for (let i = 1; i <= 30; i += 1) {
        const r = await submitShot(i);
        expect(r.statusCode).toBe(200);
        if (i === 30) {
          expect(r.json().state.state).toBe(p === 3 ? 'closed' : 'break_active');
          expect(r.json().state.current_period).toBe(p);
        }
      }

      if (p < 3) {
        const breakState = await getState();
        expect(breakState.state).toBe('break_active');
        expect(breakState.break_ends_at).not.toBeNull();
        await pool.query(
          `update day_pool set break_started_at = now() - interval '16 minutes' where user_id=$1`,
          [userId],
        );
        const idleState = await getState();
        expect(idleState.state).toBe('idle');
        expect(idleState.current_period).toBe(p);
      }
    }

    const s = await getState();
    expect(s.state).toBe('closed');
    expect(s.completion_reward).toEqual({ stars: 2, experience: 2 });
    expect(s.career.gainedUnits).toEqual([1200,600,1200]);
    expect(s.career.gainedLevels).toEqual([2,1,2]);
    expect(s.completion_comparison).toMatchObject({kind: 'daily', current: {shots:90,limit:90}, previous:null});
    const afterReward = await pool.query('select xp, experience from users where id=$1', [userId]);
    expect(Number(afterReward.rows[0].xp)).toBe(Number(beforeReward.rows[0].xp) + 2);
    expect(Number(afterReward.rows[0].experience)).toBe(Number(beforeReward.rows[0].experience) + 2);
    await getState();
    await getState();
    const repeatedReward = await pool.query('select xp, experience from users where id=$1', [userId]);
    expect(repeatedReward.rows).toEqual(afterReward.rows);
    const career = await pool.query(
      `select c.player, e.activity from amateur_career c
         join amateur_career_event e using(user_id) where user_id=$1`,
      [userId],
    );
    expect(career.rows).toMatchObject([{
      activity: { kind: 'daily', shots: 90 },
      player: { skills: [{ units: 1200 }, { units: 600 }, { units: 1200 }] },
    }]);
    const ledger = await pool.query("select metadata from currency_ledger where user_id=$1 and reason=$2", [userId, 'daily_completion_reward']);
    expect(ledger.rows).toHaveLength(1);
    expect(ledger.rows[0].metadata).toMatchObject({ stars: 2, experience: 2 });
    for (const filter of ['all', 'credit']) {
      const history = await app.inject({ method: 'GET', url: `/inventory/transactions?filter=${filter}`, headers: authHeader() });
      expect(history.statusCode).toBe(200);
      expect(history.json().transactions).toEqual(expect.arrayContaining([expect.objectContaining({
        title: 'Награда за ежедневную игру', category: 'reward', flow: 'credit',
        amounts: [{ currency: 'star', value: 2 }, { currency: 'experience', value: 2 }],
      })]));
    }


    expect(s.current_period).toBe(3);
    expect(s.daily_total_shots).toBe(90);
    expect(s.recent_periods).toHaveLength(3);
    expect(s.recent_periods.map((p: { period_number: number }) => p.period_number)).toEqual([
      1, 2, 3,
    ]);
    expect(s.previous_game).not.toBeNull();
    expect(s.previous_game.total_shots).toBe(90);
    expect(s.previous_game.total_goals).toBe(s.daily_total_goals);
    expect(s.previous_game.total_duration_ms).toBeGreaterThanOrEqual(0);
    expect(s.previous_game.periods.map((p: { period_number: number }) => p.period_number)).toEqual([
      1, 2, 3,
    ]);
    expect(s.previous_game.periods.every((p: { duration_ms: number }) => p.duration_ms >= 0)).toBe(
      true,
    );

    const start4 = await startPeriod();
    expect(start4.statusCode).toBe(409);

    await pool.query(
      `update day_pool set day_date = (now() at time zone 'Europe/Moscow')::date - 1
         where user_id=$1`,
      [userId],
    );
    const nextDay = await getState();
    expect(nextDay.state).toBe('idle');
    expect(nextDay.current_period).toBe(0);
    expect(nextDay.previous_game).not.toBeNull();
    expect(nextDay.previous_game.total_shots).toBe(90);
    expect(nextDay.previous_game.total_goals).toBe(s.daily_total_goals);
    expect(nextDay.previous_game.total_duration_ms).toBe(s.previous_game.total_duration_ms);

    const newDayStart = await startPeriod();
    expect(newDayStart.statusCode).toBe(200);
    expect(newDayStart.json().current_period).toBe(1);
  });

  it('claimed_result mismatch with server_result writes shot_mismatch event', async () => {
    await startPeriod();
    // Force a claimed_result that almost certainly differs (claim 'goal' for shot #1)
    // This may or may not match the server result; we test that IF it differs,
    // event_log captures it. So we run two attempts to maximize variation.
    const r = await submitShot(1, 'goal');
    expect(r.statusCode).toBe(200);
    const serverResult = r.json().server_result;
    if (serverResult !== 'goal') {
      const { rows } = await pool.query(
        `select payload from event_log
          where user_id=$1 and type='shot_mismatch'
          order by created_at desc`,
        [userId],
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].payload.claimed).toBe('goal');
      expect(rows[0].payload.server).toBe(serverResult);
    } else {
      // If it happened to match, no mismatch row is written.
      const { rows } = await pool.query(
        `select count(*)::int as n from event_log where user_id=$1 and type='shot_mismatch'`,
        [userId],
      );
      expect(rows[0].n).toBe(0);
    }
  });

  it('shot is rejected without bearer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/duel/daily/shot',
      payload: { shot_index: 1, input: SAMPLE_INPUT, claimed_result: 'goal' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('lifetime totals accumulate to users when periods close', async () => {
    let s = await getState();
    expect(s.lifetime_total_shots).toBe(0);
    expect(s.lifetime_total_goals).toBe(0);

    await startPeriod();
    const url = '/me/shot-statistics';
    expect((await app.inject({ method:'GET', url })).statusCode).toBe(401);
    const stats = async () => (await app.inject({ method:'GET', url, headers:authHeader() })).json();
    let confirmedGoals = 0;
    for (let i = 1; i <= 30; i += 1) {
      const r = await submitShot(i);
      expect(r.statusCode).toBe(200);
      if (i === 29) expect(await stats()).toMatchObject({ shots:0, aim:0, aimShots:0, rateShots:0, rate:null, perMinute:null });
      expect(r.json().state.aim).toBe(0);
      confirmedGoals += r.json().server_result === 'goal' ? 1 : 0;
      expect(r.json().state.amateur_qualifying_goals).toBe(confirmedGoals);
      expect((await pool.query('select daily_goals_total from users where id=$1', [userId])).rows[0].daily_goals_total).toBe(confirmedGoals);
    }

    expect((await submitShot(30)).statusCode).toBe(409);
    s = await getState();
    expect((await pool.query('select daily_goals_total from users where id=$1', [userId])).rows[0].daily_goals_total).toBe(confirmedGoals);
    expect(s.lifetime_total_shots).toBe(30);
    expect(await stats()).toMatchObject({ shots:30, goals:confirmedGoals, index:null, aimShots:30, rateShots:30, recentShots:30 });
    // Goals depend on RNG but daily_total_goals must equal lifetime_total_goals
    // because we only have one closed period.
    expect(s.lifetime_total_goals).toBe(s.daily_total_goals);

    const { rows } = await pool.query(
      'select lifetime_shots_total, lifetime_goals_total from users where id=$1',
      [userId],
    );
    expect(rows[0].lifetime_shots_total).toBe(30);
    expect(rows[0].lifetime_goals_total).toBe(s.daily_total_goals);
  });

  it('separates scored goals, period streaks and active clocks without guessing historical quality', async () => {
    await startPeriod();
    const id = (await pool.query('select id from day_pool where user_id=$1',[userId])).rows[0].id;
    const stats = async () => (await app.inject({
      method:'GET', url:'/me/shot-statistics', headers:authHeader(),
    })).json();
    await pool.query(
      `insert into period_log (day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
       values ($1,1,now()-interval '2 minutes',now(),8,7,'timeout'),
              ($1,2,now()-interval '1 minute',now(),1,1,'timeout')`,[id]);
    for (const [i,points] of [18,20,10,10,10,0,10,18,null].entries()) {
      const official = {points, contacts:[0,1,3,4,7,7,7,7][i],elapsedMs:i===7?59999:(i+1)*17000};
      await pool.query(
        `insert into shot_session
           (user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
         values ($1,'daily',$2,$3,$4,'seed',$5,$6,154)`,
        [userId,id,i===7?2:1,i===7?1:i+1,points===null?{}:{official},points===0?'save':'goal']);
    }
    const before = await stats();
    expect(before).toMatchObject({shots:8,goals:7,edge:2,precise:1,best:5,rhythm:4,index:null});
    expect(before).toMatchObject({ rateShots:8, rateGoals:7, rateMs:178999, recentShots:9, recentGoals:8, rhythmPercent:56.25 });
    expect(before.perMinute).toBeCloseTo(420000/178999);
    expect(before.aim).toBeCloseTo(0.8);
    expect(before.aimShots).toBe(8);
    await pool.query(`update shot_session set input_payload=jsonb_set(input_payload,'{official,elapsedMs}','61000')
      where day_pool_id=$1 and period_number=2`,[id]);
    expect((await stats()).index).toBeNull();
    await pool.query(`update shot_session set input_payload=jsonb_set(input_payload,'{official,elapsedMs}','180000')
      where day_pool_id=$1 and period_number=2`,[id]);
    expect((await stats()).index).toBeCloseTo(10/180);
  });

  it('replays legacy aim from the saved seed without inventing scores for incomplete shots', async () => {
    const { rows } = await pool.query(
      `insert into day_pool(user_id,day_date,state,current_period,game_core_version,daily_seed)
       values ($1,current_date-2,'closed',1,153,'old') returning id`, [userId]);
    const old = rows[0].id;
    await pool.query(
      `insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
       values ($1,1,now()-interval '2 days',now()-interval '47 hours',3,2,'timeout')`, [old]);
    await pool.query(
      `insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
       values ($1,'daily',$2,1,1,'seed','{"tapTime":1500,"puckSpeedPerMs":1.2}','goal',153),
              ($1,'daily',$2,1,2,'seed','{}','goal',153),
              ($1,'daily',$2,1,3,'seed','{}','save',153)`, [userId,old]);
    const stats = await app.inject({ method:'GET', url:'/me/shot-statistics', headers:authHeader() });
    expect(stats.json()).toMatchObject({ shots:0, aim:0.2, aimShots:2 });
    expect((await startPeriod()).json().aim).toBe(0.2);
  });

  it('clips series at the last thousand shots while preserving lifetime streaks',async()=>{
    await startPeriod();
    const id=(await pool.query('select id from day_pool where user_id=$1',[userId])).rows[0].id;
    await pool.query(`insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
      values ($1,1,now()-interval '2 hours',now(),1001,8,'quota')`,[id]);
    await pool.query(`insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
      select $1,'daily',$2,1,i,'cut',jsonb_build_object('official',jsonb_build_object('points',10,'contacts',i,'elapsedMs',60000+i*1000)),
      case when i<=4 or i>=998 then 'goal' else 'save' end,156 from generate_series(1,1001) as i`,[userId,id]);
    const stats=await app.inject({method:'GET',url:'/me/shot-statistics',headers:authHeader()});
    expect(stats.json()).toMatchObject({shots:1001,goals:8,recentShots:1000,recentGoals:7,best:4,rhythm:4});
    expect(stats.json().rhythmPercent).toBeCloseTo(400/7);
    expect(stats.json()).toMatchObject({rateShots:1000,rateGoals:7,rateMs:1000000,perMinute:0.42});
  });

  it('pins full aim from past closed periods through reloads even if the profile changes', async () => {
    const { rows } = await pool.query(
      `insert into day_pool(user_id,day_date,state,current_period,game_core_version,daily_seed)
       values ($1,current_date-2,'closed',1,154,'old') returning id`, [userId]);
    const old = rows[0].id;
    await pool.query(
      `insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
       values ($1,1,now()-interval '2 days',now()-interval '47 hours',1000,1000,'quota')`, [old]);
    await pool.query(
      `insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
       select $1,'daily',$2,1,i,'old','{"official":{"points":14}}','goal',154 from generate_series(1,1000) as i`,
      [userId,old]);
    expect((await startPeriod()).json().aim).toBe(100);
    await pool.query("update shot_session set server_result='save' where day_pool_id=$1", [old]);
    const stats = await app.inject({ method:'GET', url:'/me/shot-statistics', headers:authHeader() });
    expect(stats.json()).toMatchObject({ aim:0, aimShots:1000 });
    expect((await getState()).aim).toBe(100);
    expect((await submitShot(1)).json().state.aim).toBe(100);
  });

  it('records shot_session row with correct shape', async () => {
    await startPeriod();
    const r = await submitShot(1);
    expect(r.statusCode).toBe(200);
    const { rows } = await pool.query(
      `select mode, period_number, shot_index, server_result, game_core_version,
              input_payload, day_pool_id, story_task_id
         from shot_session where user_id=$1`,
      [userId],
    );
    expect(rows.length).toBe(1);
    expect(rows[0].mode).toBe('daily');
    expect(rows[0].period_number).toBe(1);
    expect(rows[0].shot_index).toBe(1);
    expect(['goal', 'save', 'miss']).toContain(rows[0].server_result);
    expect(rows[0].day_pool_id).not.toBeNull();
    expect(rows[0].story_task_id).toBeNull();
    const periodSpeeds = getDailyPeriodSpeedPreset(1);
    expect(rows[0].input_payload).toEqual({
      official: { points: expect.any(Number), contacts: expect.any(Number), elapsedMs: expect.any(Number) },
      tapTime: 1050,
      puckSpeedPerMs: periodSpeeds.puckSpeedPerMs,
      shooterFrequency: periodSpeeds.shooterFrequency,
      goalieFrequency: periodSpeeds.goalieFrequency,
      goalFrequency: periodSpeeds.goalFrequency,
    });
  });
});
