import { readAim } from '../../profile/aim.js';
import { officialShot } from '@hockey/game-core';
import { assertShotVersion } from '../../progression/coreVersion.js';
import { dailyCareerState, debitDailyStick, soloPlan, soloSpeeds, soloStart, type SoloPlan } from '../../progression/solo.js';
import { rememberResultContext, readResultComparison, type ResultComparison } from '../resultComparison.js';
import { grantCompletionReward, readCompletionReward } from '../completionRewards.js';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  GAME_CORE_VERSION,
  classicMotion,
  PUCK_START,
  GOAL_OPENING,
  soloShotEffects,
  getGoalie,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
  type DailyPeriodSpeedPreset,
} from '@hockey/game-core';
import {
  evaluateDailyClosedAchievements,
  evaluatePendingDailyPeriodClosedAchievements,
  evaluateDailyShotAchievements,
  type DailyClosedAchievementEvent,
} from '../../achievements/engine.js';
import { observeCareerActivityStreak, observeCareerGoal } from '../../achievements/service.js';
import { AppError } from '../../plugins/errors.js';
import { reconcileReferralQualification } from '../../referrals/service.js';
import { appendEvent } from '../eventLog.js';
import { deriveDailySeed, deriveShotSeed } from '../seed.js';
import { reconcileDayPool, type DayPoolRow } from './reconcile.js';
import {
  CAREER_UNLOCK_GOALS,
  getConfiguredDailyPeriodSpeedPreset,
  getGameSettings,
  type GameSettings,
} from '../gameSettings.js';
import { scheduleDailyCompletionSideEffect } from './completionSideEffects.js';
import {
  assertDailyShotGameplayAllowed,
  assertGameplayActionAllowed,
  assertSafeSegmentStart,
  getGameplayLockState,
  getSafeSegmentStartLockState,
  toGameplayLockDto,
  type GameplayLockDTO,
  lockUserGameplay,
} from '../gameplayLocks.js';

const shotBodySchema = z.object({
  shot_index: z.number().int().min(1),
  input: z.object({
    tapTime: z.number(),
    shooterTapTime: z.number().optional(),
    puckSpeedPerMs: z.number().optional(),
    shooterFrequency: z.number().optional(),
    goalieFrequency: z.number().optional(),
    goalFrequency: z.number().optional(),
  }),
  claimed_result: z.enum(['goal', 'save', 'miss']),
});

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const TAP_TIME_FUTURE_TOLERANCE_MS = 2500;

type DailyShotRejectReason =
  | 'no_active_day_pool'
  | 'state_not_active'
  | 'shot_index_mismatch'
  | 'quota_exhausted'
  | 'invalid_tap_time'
  | 'missing_period_started_at'
  | 'tap_time_stale';

interface PeriodLogEntry {
  period_number: number;
  shots_taken: number;
  goals: number;
  closed_reason: 'quota' | 'timeout' | 'day_end';
  duration_ms: number;
  ended_at: string;
}

interface DailyGameStats {
  day_date: string;
  total_shots: number;
  total_goals: number;
  total_duration_ms: number;
  periods: PeriodLogEntry[];
}

interface DailyTapTimeReject {
  reason: Extract<
    DailyShotRejectReason,
    'invalid_tap_time' | 'missing_period_started_at' | 'tap_time_stale'
  >;
  statusCode: 400 | 409;
  message: string;
  elapsed_ms?: number;
  stale_limit_ms?: number;
  future_limit_ms?: number;
}

async function rejectDailyShot(
  app: FastifyInstance,
  userId: string,
  reason: DailyShotRejectReason,
  details: Record<string, unknown>,
  error: AppError,
): Promise<never> {
  const payload = {
    mode: 'daily',
    reason,
    ...details,
  };
  try {
    await appendEvent(app.pg, userId, 'daily_shot_rejected', payload);
  } catch (err) {
    app.log.warn({ err, payload }, 'failed to write daily shot rejection event');
  }
  throw error;
}

interface DailyHistorySummary {
  possible_games: number;
  played_games: number;
  completed_games: number;
  total_shots: number;
  total_goals: number;
}

interface DailyStateResponse {
  aim?: number;
  career?: NonNullable<Awaited<ReturnType<typeof dailyCareerState>>>['career'];
  completion_comparison?: ResultComparison | null;
  completion_reward?: { stars: number; experience: number } | null;
  state: 'idle' | 'period_active' | 'break_active' | 'closed';
  current_period: number;
  current_period_shots: number;
  current_period_goals: number;
  daily_total_shots: number;
  daily_total_goals: number;
  lifetime_total_shots: number;
  lifetime_total_goals: number;
  amateur_unlock_goals_required: number;
  amateur_qualifying_goals: number;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  day_date: string | null;
  next_day_starts_at: string;
  server_now: string;
  daily_seed: string | null;
  goalie_id: string;
  shots_per_period: number;
  total_periods: number;
  period_speed_presets: DailyPeriodSpeedPreset[];
  recent_periods: PeriodLogEntry[];
  previous_game: DailyGameStats | null;
  training_cooldown_ends_at: string | null;
  gameplay_lock: GameplayLockDTO | null;
}

async function fetchUserTimezone(client: PoolClient, userId: string): Promise<string> {
  const { rows } = await client.query<{ timezone: string }>(
    'select timezone from users where id = $1',
    [userId],
  );
  return rows[0]?.timezone ?? 'UTC';
}

async function nextDayStartsAt(
  client: PoolClient,
  localToday: string,
  timezone: string,
): Promise<string> {
  const { rows } = await client.query<{ ts: string }>(
    `select (($1::date + interval '1 day')::timestamp at time zone $2)::text as ts`,
    [localToday, timezone],
  );
  return new Date(rows[0]!.ts).toISOString();
}

async function fetchRecentPeriods(
  client: PoolClient,
  dayPoolId: string,
): Promise<PeriodLogEntry[]> {
  const { rows } = await client.query<{
    period_number: number;
    shots_taken: number;
    goals: number;
    closed_reason: 'quota' | 'timeout' | 'day_end';
    started_at: Date;
    ended_at: Date;
  }>(
    `select period_number, shots_taken, goals, closed_reason, started_at, ended_at
       from period_log
      where day_pool_id = $1
      order by period_number asc`,
    [dayPoolId],
  );
  return rows.map((r) => ({
    period_number: r.period_number,
    shots_taken: r.shots_taken,
    goals: r.goals,
    closed_reason: r.closed_reason,
    duration_ms: Math.max(0, r.ended_at.getTime() - r.started_at.getTime()),
    ended_at: r.ended_at.toISOString(),
  }));
}

async function fetchPreviousGameStats(
  client: PoolClient,
  userId: string,
): Promise<DailyGameStats | null> {
  const { rows } = await client.query<{ id: string; day_date: string }>(
    `select id, to_char(day_date, 'YYYY-MM-DD') as day_date
       from day_pool
      where user_id = $1
        and state = 'closed'
      order by closed_at desc nulls last, day_date desc, created_at desc
      limit 1`,
    [userId],
  );
  const pool = rows[0];
  if (!pool) return null;

  const periods = await fetchRecentPeriods(client, pool.id);
  const totals = await aggregateDailyTotals(client, pool.id);

  return {
    day_date: pool.day_date,
    total_shots: totals.shots,
    total_goals: totals.goals,
    total_duration_ms: periods.reduce((sum, period) => sum + period.duration_ms, 0),
    periods,
  };
}

export async function fetchDailyHistoryStats(
  client: PoolClient,
  userId: string,
  limit: number,
  offset: number,
  localToday: string,
  totalPeriods: number,
): Promise<{
  games: DailyGameStats[];
  hasMore: boolean;
  nextOffset: number | null;
  summary: DailyHistorySummary;
}> {
  const { rows } = await client.query<{ id: string; day_date: string }>(
    `select id, to_char(day_date, 'YYYY-MM-DD') as day_date
       from day_pool
      where user_id = $1
        and state = 'closed'
      order by closed_at desc nulls last, day_date desc, created_at desc
      limit $2
      offset $3`,
    [userId, limit + 1, offset],
  );

  const page = rows.slice(0, limit);
  const periodsByPool = new Map<string, PeriodLogEntry[]>();
  if (page.length > 0) {
    const result = await client.query<{
      day_pool_id: string; period_number: number; shots_taken: number; goals: number;
      closed_reason: 'quota' | 'timeout' | 'day_end'; started_at: Date; ended_at: Date;
    }>(
      `select day_pool_id, period_number, shots_taken, goals, closed_reason, started_at, ended_at
         from period_log where day_pool_id = any($1::uuid[])
         order by day_pool_id, period_number asc`,
      [page.map(pool => pool.id)],
    );
    for (const row of result.rows) {
      const periods = periodsByPool.get(row.day_pool_id) ?? [];
      periods.push({
        period_number: row.period_number, shots_taken: row.shots_taken, goals: row.goals,
        closed_reason: row.closed_reason,
        duration_ms: Math.max(0, row.ended_at.getTime() - row.started_at.getTime()),
        ended_at: row.ended_at.toISOString(),
      });
      periodsByPool.set(row.day_pool_id, periods);
    }
  }
  const games: DailyGameStats[] = page.map(pool => {
    const periods = periodsByPool.get(pool.id) ?? [];
    return {
      day_date: pool.day_date,
      total_shots: periods.reduce((sum, period) => sum + period.shots_taken, 0),
      total_goals: periods.reduce((sum, period) => sum + period.goals, 0),
      total_duration_ms: periods.reduce((sum, period) => sum + period.duration_ms, 0),
      periods,
    };
  });
  const hasMore = rows.length > limit;
  const { rows: summaryRows } = await client.query<{
    possible_games: number;
    played_games: number;
    completed_games: number;
    total_shots: number;
    total_goals: number;
  }>(
    `with user_days as (
       select greatest(1, ($2::date - (created_at at time zone timezone)::date + 1))::int
              as possible_games
         from users
        where id = $1
     ),
     pool_shots as (
       select dp.id,
              count(ss.id)::int as shots,
              count(ss.id) filter (where ss.server_result = 'goal')::int as goals
         from day_pool dp
         left join shot_session ss
           on ss.day_pool_id = dp.id
          and ss.user_id = dp.user_id
          and ss.mode = 'daily'
        where dp.user_id = $1
        group by dp.id
     ),
     pool_periods as (
       select dp.id,
              count(pl.id)::int as closed_periods
         from day_pool dp
         left join period_log pl on pl.day_pool_id = dp.id
        where dp.user_id = $1
        group by dp.id
     )
     select coalesce((select possible_games from user_days), 1)::int as possible_games,
            count(ps.id) filter (where ps.shots > 0)::int as played_games,
            count(ps.id) filter (where ps.shots > 0 and coalesce(pp.closed_periods, 0) >= $3)::int
              as completed_games,
            coalesce(sum(ps.shots), 0)::int as total_shots,
            coalesce(sum(ps.goals), 0)::int as total_goals
       from pool_shots ps
       left join pool_periods pp on pp.id = ps.id`,
    [userId, localToday, totalPeriods],
  );
  const summary = summaryRows[0] ?? {
    possible_games: 1,
    played_games: 0,
    completed_games: 0,
    total_shots: 0,
    total_goals: 0,
  };
  return {
    games,
    hasMore,
    nextOffset: hasMore ? offset + games.length : null,
    summary: {
      possible_games: Number(summary.possible_games),
      played_games: Number(summary.played_games),
      completed_games: Number(summary.completed_games),
      total_shots: Number(summary.total_shots),
      total_goals: Number(summary.total_goals),
    },
  };
}

async function fetchLifetime(
  client: PoolClient,
  userId: string,
): Promise<{ shots: number; goals: number; qualifyingGoals: number }> {
  const { rows } = await client.query<{ shots: number; goals: number; daily_goals_total: number }>(
    `select lifetime_shots_total as shots, lifetime_goals_total as goals, daily_goals_total
       from users where id = $1`,
    [userId],
  );
  if (rows.length === 0) return { shots: 0, goals: 0, qualifyingGoals: 0 };
  return { shots: Number(rows[0]!.shots), goals: Number(rows[0]!.goals), qualifyingGoals: Number(rows[0]!.daily_goals_total) };
}

interface ShotSubmitResponse {
  server_result: 'goal' | 'save' | 'miss';
  state: DailyStateResponse;
}

async function aggregateCurrentPeriod(
  client: PoolClient,
  dayPoolId: string,
  periodNumber: number,
) {
  const { rows } = await client.query<{
    shots: string;
    goals: string;
    flight_ms: number;
    last_flight_ms: number;
    last_tap_time: string | null;
  }>(
    `select count(*)::int as shots,
            count(*) filter (where server_result = 'goal')::int as goals,
            coalesce((array_agg((input_payload->>'flightMs')::float8 order by shot_index desc))[1],0) as last_flight_ms,
            coalesce(sum((input_payload->>'flightMs')::float8),0)::float8 as flight_ms,
            (array_agg(
              (input_payload->>'tapTime')::double precision
              order by shot_index desc
            ))[1] as last_tap_time
       from shot_session
      where mode = 'daily' and day_pool_id = $1 and period_number = $2`,
    [dayPoolId, periodNumber],
  );
  return {
    shots: Number(rows[0]!.shots),
    goals: Number(rows[0]!.goals),
    flightMs: rows[0]!.flight_ms,
    lastFlightMs: rows[0]!.last_flight_ms,
    lastTapTime: rows[0]!.last_tap_time === null ? null : Number(rows[0]!.last_tap_time),
  };
}

async function aggregateDailyTotals(
  client: PoolClient,
  dayPoolId: string,
): Promise<{ shots: number; goals: number }> {
  const { rows } = await client.query<{ shots: string; goals: string }>(
    `select coalesce(sum(shots_taken), 0)::int as shots,
            coalesce(sum(goals), 0)::int as goals
       from period_log
      where day_pool_id = $1`,
    [dayPoolId],
  );
  return {
    shots: Number(rows[0]!.shots),
    goals: Number(rows[0]!.goals),
  };
}

async function buildState(
  client: PoolClient,
  pool: DayPoolRow | null,
  localToday: string,
  userId: string,
  settings: GameSettings,
  now = new Date(),
): Promise<DailyStateResponse> {
  const timezone = await fetchUserTimezone(client, userId);
  const nextDay = await nextDayStartsAt(client, localToday, timezone);
  let lock = await getGameplayLockState(client, {
    userId,
    now,
    action: 'start_daily_period',
  });
  if (!lock.blocked && (pool === null || pool.state === 'idle')) {
    lock = await getSafeSegmentStartLockState(client, {
      userId,
      now,
      maxSegmentDurationMs: settings.daily.periodDurationMs,
    });
  }
  const gameplayLock = toGameplayLockDto(lock);
  // Compatibility for one release; clients must use gameplay_lock.
  const trainingCooldownEndsAtIso =
    gameplayLock?.reason === 'recent_gameplay' ? gameplayLock.ends_at : null;
  const previousGame = await fetchPreviousGameStats(client, userId);
  const solo = await dailyCareerState(client,userId,pool,settings.daily.totalPeriods);
  const unlockGoalsRequired = solo ? CAREER_UNLOCK_GOALS : settings.amateur.unlockGoalsRequired;

  if (pool === null) {
    const lifetime = await fetchLifetime(client, userId);
    return {
      state: 'idle',
      current_period: 0,
      current_period_shots: 0,
      current_period_goals: 0,
      daily_total_shots: 0,
      daily_total_goals: 0,
      lifetime_total_shots: lifetime.shots,
      lifetime_total_goals: lifetime.goals,
      amateur_qualifying_goals: lifetime.qualifyingGoals,
      amateur_unlock_goals_required: unlockGoalsRequired,
      period_started_at: null,
      period_ends_at: null,
      break_ends_at: null,
      day_date: localToday,
      next_day_starts_at: nextDay,
      server_now: now.toISOString(),
      daily_seed: null,
      goalie_id: settings.daily.goalieId,
      shots_per_period: settings.daily.shotsPerPeriod,
      total_periods: settings.daily.totalPeriods,
      period_speed_presets: settings.daily.periodSpeedPresets,
      ...solo,
      recent_periods: [],
      previous_game: previousGame,
      training_cooldown_ends_at: trainingCooldownEndsAtIso,
      gameplay_lock: gameplayLock,
    };
  }

  if (pool.state === 'period_active') await rememberResultContext(client, userId, 'daily', pool.id, settings);
  const archived = await aggregateDailyTotals(client, pool.id);
  let currentShots = 0;
  let currentGoals = 0;
  if (pool.state === 'period_active') {
    const cur = await aggregateCurrentPeriod(client, pool.id, pool.current_period);
    currentShots = cur.shots;
    currentGoals = cur.goals;
    if (solo && pool.period_started_at) {
      const elapsed = Math.max(0, now.getTime() - pool.period_started_at.getTime());
      const previousPauses = Math.max(0, cur.shots - 1) * 1000;
      const contact = (cur.lastTapTime ?? 0) + previousPauses + cur.lastFlightMs;
      const pause = cur.shots ? Math.min(1000, Math.max(0, elapsed - contact)) : 0;
      solo.career.sceneMs = Math.max(0,elapsed - previousPauses - pause);
      solo.career.skaterMs = Math.max(0,solo.career.sceneMs-cur.flightMs);
      if (cur.shots && elapsed < contact + 1000) {
        solo.career.pauseStart = new Date(pool.period_started_at.getTime()+contact).toISOString();
        solo.career.pauseEnd = new Date(pool.period_started_at.getTime()+contact+1000).toISOString();
      }
    }
  }
  // lifetime_*_total in users only includes closed periods. Add the still-open
  // period's shots so the response stays in sync with what the player sees.
  const lifetimeStored = await fetchLifetime(client, userId);
  const recentPeriods = await fetchRecentPeriods(client, pool.id);

  const periodEndsAt =
    pool.state === 'period_active' && pool.period_started_at !== null
      ? new Date(pool.period_started_at.getTime() + settings.daily.periodDurationMs).toISOString()
      : null;
  const periodStartedAt =
    pool.state === 'period_active' && pool.period_started_at !== null
      ? pool.period_started_at.toISOString()
      : null;
  const breakEndsAt =
    pool.state === 'break_active' && pool.break_started_at !== null
      ? new Date(Math.min(pool.break_started_at.getTime() + settings.daily.breakDurationMs,pool.caretaker_ready_at?.getTime() ?? Infinity)).toISOString()
      : null;

  return {
    state: pool.state,
    current_period: pool.current_period,
    current_period_shots: currentShots,
    current_period_goals: currentGoals,
    daily_total_shots: archived.shots + currentShots,
    daily_total_goals: archived.goals + currentGoals,
    lifetime_total_shots: lifetimeStored.shots + currentShots,
    lifetime_total_goals: lifetimeStored.goals + currentGoals,
    amateur_qualifying_goals: lifetimeStored.qualifyingGoals,
    amateur_unlock_goals_required: unlockGoalsRequired,
    period_started_at: periodStartedAt,
    period_ends_at: periodEndsAt,
    break_ends_at: breakEndsAt,
    day_date: pool.day_date,
    next_day_starts_at: nextDay,
    server_now: now.toISOString(),
    daily_seed: pool.daily_seed,
    ...(pool.game_core_version >= 155 && pool.aim != null ? { aim: pool.aim } : {}),
    goalie_id: settings.daily.goalieId,
    shots_per_period: settings.daily.shotsPerPeriod,
    total_periods: settings.daily.totalPeriods,
    period_speed_presets: settings.daily.periodSpeedPresets,
    ...solo,
    completion_reward: await readCompletionReward(client, 'daily', pool.id),
    completion_comparison: pool.state === 'closed' ? await readResultComparison(client, userId, 'daily', pool.id, pool.day_date, archived.shots, archived.goals) : null,
    recent_periods: recentPeriods,
    previous_game: previousGame,
    training_cooldown_ends_at: trainingCooldownEndsAtIso,
    gameplay_lock: gameplayLock,
  };
}

function validateDailyTapTimeFresh(
  pool: DayPoolRow,
  previousTapTime: number | null,
  tapTime: number,
  now: Date,
): DailyTapTimeReject | null {
  if (!Number.isFinite(tapTime) || tapTime < 0) {
    return {
      reason: 'invalid_tap_time',
      statusCode: 400,
      message: 'invalid shot tapTime',
    };
  }
  if (pool.period_started_at === null) {
    return {
      reason: 'missing_period_started_at',
      statusCode: 409,
      message: 'active period has no start timestamp',
    };
  }

  const elapsedMs = Math.max(0, now.getTime() - pool.period_started_at.getTime());
  const futureLimit = elapsedMs + TAP_TIME_FUTURE_TOLERANCE_MS;
  const staleLimit = previousTapTime ?? 0;

  if (tapTime > futureLimit || tapTime < staleLimit) {
    return {
      reason: 'tap_time_stale',
      statusCode: 409,
      message: 'shot tapTime is stale',
      elapsed_ms: elapsedMs,
      stale_limit_ms: staleLimit,
      future_limit_ms: futureLimit,
    };
  }
  return null;
}

async function withTransaction<T>(
  app: { pg: { connect: () => Promise<PoolClient> } },
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await app.pg.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export const dailyRoutes: FastifyPluginAsync<{ dailySeedSecret: string }> = async (app, opts) => {
  const schedulePendingAchievementRecovery = (userId: string): void => {
    scheduleDailyCompletionSideEffect(
      () => evaluatePendingDailyPeriodClosedAchievements(app.pg, userId),
      (error) => {
        app.log.warn({ err: error, userId }, 'failed to recover pending daily period achievements');
      },
      userId,
      app.pg,
    );
  };

  app.get('/duel/daily/state', { preHandler: [app.authenticate] }, async (req) => {
    const state = await withTransaction(app, async (client) => {
      const now = new Date();
      const settings = await getGameSettings(client);
      const reconciled = await reconcileDayPool(client, req.user.id, now, settings.daily);
      const { pool, localToday } = reconciled;
      return buildState(client, pool, localToday, req.user.id, settings, now);
    });
    schedulePendingAchievementRecovery(req.user.id);
    return state;
  });

  app.get('/duel/daily/history', { preHandler: [app.authenticate] }, async (req) => {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError('bad_request', 'invalid daily history query', 400);
    const history = await withTransaction(app, async (client) => {
      const now = new Date();
      const settings = await getGameSettings(client);
      const reconciled = await reconcileDayPool(client, req.user.id, now, settings.daily);
      const { localToday } = reconciled;
      return fetchDailyHistoryStats(
        client,
        req.user.id,
        parsed.data.limit,
        parsed.data.offset,
        localToday,
        settings.daily.totalPeriods,
      );
    });
    schedulePendingAchievementRecovery(req.user.id);
    return history;
  });

  app.post('/duel/daily/period/start', { preHandler: [app.authenticate] }, async (req) => {
    const state = await withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const settings = await getGameSettings(client);
      await assertGameplayActionAllowed(client, {
        userId: req.user.id,
        action: 'start_daily_period',
        now,
      });
      await assertSafeSegmentStart(client, {
        userId: req.user.id,
        now,
        maxSegmentDurationMs: settings.daily.periodDurationMs,
      });
      const reconciled = await reconcileDayPool(client, req.user.id, now, settings.daily);
      const { pool, timezone, localToday } = reconciled;
      const parsed = soloStart.safeParse(req.body ?? {});
      if (!parsed.success) throw new AppError('bad_request','Проверь инвентарь хоккеиста.',400);
      if (pool !== null) {
        assertShotVersion(pool.game_core_version, !!pool.career_plan);
        if (parsed.data.gear) throw new AppError('conflict','Выбор сохранён до конца игры.',409);
        if (pool.state !== 'idle') {
          throw new AppError('conflict', `cannot start period in state '${pool.state}'`, 409);
        }
        if (pool.current_period >= settings.daily.totalPeriods) {
          throw new AppError('conflict', 'all periods completed for this day', 409);
        }
        const { rows } = await client.query<DayPoolRow>(
          `update day_pool
                set state='period_active',
                    current_period = current_period + 1,
                    period_started_at = $1,
                    break_started_at = null,
                    caretaker_ready_at = null
              where id = $2
            returning *`,
          [now, pool.id],
        );
        return buildState(client, rows[0]!, localToday, req.user.id, settings, now);
      }

      // Lazy create new day_pool — first period of the day.
      const dailySeed = deriveDailySeed(req.user.id, localToday, opts.dailySeedSecret);
      const { rows } = await client.query<DayPoolRow>(
        `insert into day_pool
             (user_id, day_date, state, current_period,
              period_started_at, game_core_version, daily_seed, career_plan, aim)
           values ($1, $2, 'period_active', 1, $3, $4, $5, $6, $7)
        returning *`,
        [req.user.id, localToday, now, GAME_CORE_VERSION, dailySeed, await soloPlan(client,req.user.id,parsed.data.gear), (await readAim(client, req.user.id)).aim],
      );
      await appendEvent(client, req.user.id, 'day_pool_created', {
        day_pool_id: rows[0]!.id,
        day_date: localToday,
        timezone,
        game_core_version: GAME_CORE_VERSION,
      });
      return buildState(client, rows[0]!, localToday, req.user.id, settings, now);
    });
    schedulePendingAchievementRecovery(req.user.id);
    return state;
  });

  app.post('/duel/daily/shot', { preHandler: [app.authenticate] }, async (req) => {
    const parsed = shotBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('bad_request', 'invalid shot payload', 400);
    }
    const body = parsed.data;
    let closedAchievementEvent: DailyClosedAchievementEvent | null = null;

    const response = await withTransaction(app, async (client): Promise<ShotSubmitResponse> => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const settings = await getGameSettings(client);
      const reconciled = await reconcileDayPool(client, req.user.id, now, settings.daily);
      const { pool, localToday } = reconciled;
      if (pool === null) {
        return rejectDailyShot(
          app,
          req.user.id,
          'no_active_day_pool',
          {
            requested_shot_index: body.shot_index,
            tap_time_ms: body.input.tapTime,
          },
          new AppError('conflict', 'no active day_pool', 409),
        );
      }
      if (pool.state !== 'period_active') {
        await rejectDailyShot(
          app,
          req.user.id,
          'state_not_active',
          {
            day_pool_id: pool.id,
            state: pool.state,
            period_number: pool.current_period,
            requested_shot_index: body.shot_index,
            tap_time_ms: body.input.tapTime,
          },
          new AppError('conflict', `cannot submit shot in state '${pool.state}'`, 409),
        );
      }
      assertShotVersion(pool.game_core_version, !!pool.career_plan);
      await assertDailyShotGameplayAllowed(client, req.user.id, now);

      const cur = await aggregateCurrentPeriod(client, pool.id, pool.current_period);
      const expectedShotIndex = cur.shots + 1;
      if (body.shot_index !== expectedShotIndex) {
        await rejectDailyShot(
          app,
          req.user.id,
          'shot_index_mismatch',
          {
            day_pool_id: pool.id,
            state: pool.state,
            period_number: pool.current_period,
            current_shots: cur.shots,
            expected_shot_index: expectedShotIndex,
            requested_shot_index: body.shot_index,
            tap_time_ms: body.input.tapTime,
          },
          new AppError(
            'conflict',
            `shot_index mismatch: expected ${expectedShotIndex}, got ${body.shot_index}`,
            409,
          ),
        );
      }
      if (cur.shots >= settings.daily.shotsPerPeriod) {
        await rejectDailyShot(
          app,
          req.user.id,
          'quota_exhausted',
          {
            day_pool_id: pool.id,
            state: pool.state,
            period_number: pool.current_period,
            current_shots: cur.shots,
            shots_per_period: settings.daily.shotsPerPeriod,
            requested_shot_index: body.shot_index,
            tap_time_ms: body.input.tapTime,
          },
          new AppError('conflict', 'shot quota for this period exhausted', 409),
        );
      }
      const tapTimeReject = validateDailyTapTimeFresh(
        pool,
        cur.lastTapTime,
        body.input.tapTime,
        now,
      );
      if (tapTimeReject) {
        await rejectDailyShot(
          app,
          req.user.id,
          tapTimeReject.reason,
          {
            day_pool_id: pool.id,
            state: pool.state,
            period_number: pool.current_period,
            current_shots: cur.shots,
            requested_shot_index: body.shot_index,
            tap_time_ms: body.input.tapTime,
            elapsed_ms: tapTimeReject.elapsed_ms,
            stale_limit_ms: tapTimeReject.stale_limit_ms,
            future_limit_ms: tapTimeReject.future_limit_ms,
          },
          new AppError(
            tapTimeReject.statusCode === 400 ? 'bad_request' : 'conflict',
            tapTimeReject.message,
            tapTimeReject.statusCode,
          ),
        );
      }

      const shotSeed = deriveShotSeed(pool.daily_seed, pool.current_period, body.shot_index);
      const goalieCfg = getGoalie(settings.daily.goalieId);
      const phaseOffsets = getSessionPhaseOffsets(pool.daily_seed);
      const plan = pool.career_plan;
      const skater = plan?.skater;
      const shooterMs = body.input.shooterTapTime ?? body.input.tapTime;
      if (skater && (shooterMs < 0 || shooterMs > body.input.tapTime + 1))
        throw new AppError('bad_request','Некорректное время броска.',400);
      const motion = skater && classicMotion(skater,shooterMs);
      if (motion && !motion.canShoot) throw new AppError('conflict','Хоккеист восстанавливается.',409);
      const periodSpeeds = skater ? soloSpeeds(plan as SoloPlan,pool.current_period) : getConfiguredDailyPeriodSpeedPreset(
        settings.daily.periodSpeedPresets,
        pool.current_period,
      );
      const shotInput = {
        ...(motion ? {
          shooterMotionTime: motion.motion,
          flightMs: (PUCK_START.y - GOAL_OPENING.y) / periodSpeeds.puckSpeedPerMs,
          stickPaid: true,
        } : {}),
        tapTime: body.input.tapTime,
        ...(body.input.shooterTapTime !== undefined
          ? { shooterTapTime: body.input.shooterTapTime }
          : {}),
        puckSpeedPerMs: periodSpeeds.puckSpeedPerMs,
        shooterFrequency: periodSpeeds.shooterFrequency,
        goalieFrequency: periodSpeeds.goalieFrequency,
        goalFrequency: periodSpeeds.goalFrequency,
      };
      const effects = { ...soloShotEffects(pool.game_core_version, skater), aim: pool.game_core_version >= 155 ? pool.aim ?? undefined : undefined };
      const result = resolvePerspectiveCourtShot(
        shotInput,
        goalieCfg,
        shotSeed,
        body.shot_index,
        effects,
        phaseOffsets,
      );
      const serverResult: 'goal' | 'save' | 'miss' = result.type;

      await client.query(
        `insert into shot_session
             (user_id, mode, day_pool_id, period_number, shot_index, seed,
              input_payload, server_result, game_core_version, created_at)
           values ($1, 'daily', $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          req.user.id,
          pool.id,
          pool.current_period,
          body.shot_index,
          shotSeed,
          JSON.stringify({
            ...shotInput,
            official: officialShot({
              input: shotInput, skater, goalie: goalieCfg, seed: shotSeed, index: body.shot_index,
              offsets: phaseOffsets, goal: serverResult === 'goal',
              effects,
            }),
          }),
          serverResult,
          pool.game_core_version,
          now,
        ],
      );
      if (plan?.skater) await debitDailyStick(client,req.user.id,pool.id,plan);
      await evaluateDailyShotAchievements(client, {
        userId: req.user.id,
        dayPoolId: pool.id,
        periodNumber: pool.current_period,
        shotIndex: body.shot_index,
        result: serverResult,
      });
      await observeCareerActivityStreak(client, req.user.id, now);

      if (body.claimed_result !== serverResult) {
        await appendEvent(client, req.user.id, 'shot_mismatch', {
          mode: 'daily',
          day_pool_id: pool.id,
          period_number: pool.current_period,
          shot_index: body.shot_index,
          claimed: body.claimed_result,
          server: serverResult,
          claimed_result: body.claimed_result,
          server_result: serverResult,
        });
      }

      // Quota reached — close period, enter break.
      let currentPool: DayPoolRow = pool;
      if (body.shot_index === settings.daily.shotsPerPeriod) {
        const periodEndedAt = now;
        const goals = cur.goals + (serverResult === 'goal' ? 1 : 0);
        await client.query(
          `insert into period_log
               (day_pool_id, period_number, started_at, ended_at, shots_taken, goals, closed_reason)
             values ($1, $2, $3, $4, $5, $6, 'quota')`,
          [
            pool.id,
            pool.current_period,
            pool.period_started_at,
            periodEndedAt,
            settings.daily.shotsPerPeriod,
            goals,
          ],
        );
        const updatedUser = await client.query<{ lifetime_goals_total: number }>(
          `update users
                set lifetime_shots_total = lifetime_shots_total + $1,
                    lifetime_goals_total = lifetime_goals_total + $2
              where id = $3
          returning lifetime_goals_total`,
          [settings.daily.shotsPerPeriod, goals, req.user.id],
        );
        if (goals > 0) {
          await observeCareerGoal(client, req.user.id, {
            eventKey: `daily-period:${pool.id}:${pool.current_period}`,
            occurredAt: now,
            mode: 'daily',
            lifetimeTotal: Number(updatedUser.rows[0]!.lifetime_goals_total),
          });
        }
        await reconcileReferralQualification(client, req.user.id);
        await appendEvent(client, req.user.id, 'period_closed', {
          day_pool_id: pool.id,
          period_number: pool.current_period,
          closed_reason: 'quota',
          shots_taken: settings.daily.shotsPerPeriod,
          goals,
        });
        // After the LAST period — close the day directly. Otherwise enter
        // the regular break.
        const isFinalPeriod = pool.current_period >= settings.daily.totalPeriods;
        const updateSql = isFinalPeriod
          ? `update day_pool
                  set state='closed',
                      closed_at=$1,
                      period_started_at=null
                where id=$2
              returning *`
          : `update day_pool
                  set state='break_active',
                      break_started_at=$1,
                      caretaker_ready_at=null,
                      period_started_at=null
                where id=$2
              returning *`;
        const { rows } = await client.query<DayPoolRow>(updateSql, [periodEndedAt, pool.id]);
        currentPool = rows[0]!;
        if (isFinalPeriod) {
          await grantCompletionReward(client, req.user.id, 'daily', pool.id, settings.daily.totalPeriods * settings.daily.shotsPerPeriod);
          await appendEvent(client, req.user.id, 'day_pool_closed', {
            day_pool_id: pool.id,
            reason: 'completed',
          });
          closedAchievementEvent = {
            userId: req.user.id,
            dayPoolId: pool.id,
            dayDate: pool.day_date,
            totalPeriods: settings.daily.totalPeriods,
            shotsPerPeriod: settings.daily.shotsPerPeriod,
          };
        }
      }

      const state = await buildState(client, currentPool, localToday, req.user.id, settings, now);
      return { server_result: serverResult, state };
    });
    schedulePendingAchievementRecovery(req.user.id);
    if (closedAchievementEvent !== null) {
      const event: DailyClosedAchievementEvent = closedAchievementEvent;
      scheduleDailyCompletionSideEffect(
        () => evaluateDailyClosedAchievements(app.pg, event),
        (error) => {
          app.log.warn(
            { err: error, userId: req.user.id, dayPoolId: event.dayPoolId },
            'failed to evaluate achievements after daily completion',
          );
        },
      );
    }
    return response;
  });
};
