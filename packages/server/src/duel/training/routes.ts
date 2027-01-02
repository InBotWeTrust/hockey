import { keeperPractice } from '../../progression/keeperPractice.js';
import { supportsCareerShot } from '../../progression/coreVersion.js';
import { goalieDrill, goalieDrillHistory } from '../../progression/goalieDrill.js';
import {randomUUID} from 'node:crypto';
import {openGear,beginOpen,openView,openSpeeds,settleOpenShot,type OpenPlan} from '../../progression/open.js';
import { openPresenceMs, readCareer, recordCareerActivity } from '../../progression/career.js';
import { movementFor } from '../../progression/wear.js';
import { rememberResultContext, readResultComparison, type ResultComparison } from '../resultComparison.js';
import { grantCompletionReward, readCompletionReward } from '../completionRewards.js';
import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  GAME_CORE_VERSION,
  amateurActivity, addAmateurSkillUnits,
  classicMotion,classicShot,PUCK_START,GOAL_OPENING,
  openShotEffects,
  getGoalie,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
  type DailyPeriodSpeedPreset,
} from '@hockey/game-core';
import {
  evaluatePendingDailyPeriodClosedAchievements,
  evaluateTrainingClosedAchievements,
} from '../../achievements/engine.js';
import { AppError } from '../../plugins/errors.js';
import { appendEvent } from '../eventLog.js';
import { deriveShotSeed, deriveTrainingSeed } from '../seed.js';
import { scheduleDailyCompletionSideEffect } from '../daily/completionSideEffects.js';
import { createGameplayTiming } from '../gameplayTiming.js';
import {
  getConfiguredDailyPeriodSpeedPreset,
  getGameSettings,
  type GameSettings,
} from '../gameSettings.js';
import {
  grantInitialTrainingOpenAccess,
} from './initialCourse.js';
import {
  assertGameplayActionAllowed,
  getTournamentGameplayLockState,
  getGameplayLockState,
  toGameplayLockDto,
  type GameplayLockDTO,
  lockUserGameplay,
  type GameplayLockState,
} from '../gameplayLocks.js';

const startBodySchema = z.object({
  goalie:z.enum(["own","guest"]).optional(),
  gear:openGear.optional(),
  period_number: z.number().int().min(1).max(3),
});

const shotBodySchema = z.object({
  training_seed: z.string().optional(),
  shot_index: z.number().int().min(1),
  input: z.object({
    tapTime: z.number(),
    shooterTapTime: z.number().optional(),
    puckSpeedPerMs: z.number().min(0.2).max(5).optional(),
    shooterFrequency: z.number().min(0.1).max(3).optional(),
    goalieFrequency: z.number().min(0.1).max(3).optional(),
    goalFrequency: z.number().min(0.1).max(3).optional(),
  }),
  claimed_result: z.enum(['goal', 'save', 'miss']),
});

const historyQuerySchema = z.object({
  athlete: z.enum(['player', 'goalie']).default('player'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const TAP_TIME_FUTURE_TOLERANCE_MS = 2500;
const TAP_TIME_STALE_TOLERANCE_MS = 12_000;
const TAP_TIME_PAUSE_ALLOWANCE_PER_SHOT_MS = 2_000;

interface TrainingSessionRow {
  career_plan?:OpenPlan|null;
  career_resumed_at?:Date|null;
  id: string;
  user_id: string;
  day_date: string;
  selected_period: number;
  state: 'active' | 'closed';
  game_core_version: number;
  training_seed: string;
  shots_limit: number;
  started_at: Date;
  closed_at: Date | null;
}

interface TrainingStateResponse {
  preparation?: { player: number; goalie: number | null; playerRewards?: number[]; goalieRewards?: number[]; skillUnits?: number[] };
  career?:Awaited<ReturnType<typeof openView>>["career"];
  completion_comparison?: ResultComparison | null;
  completion_reward?: { stars: number; experience: number } | null;
  state: 'idle' | 'active' | 'closed';
  selected_period: number | null;
  shots_taken: number;
  goals: number;
  shots_limit: number;
  day_date: string;
  next_day_starts_at: string;
  training_seed: string | null;
  started_at: string | null;
  server_now: string;
  goalie_id: string;
  period_speed_presets: DailyPeriodSpeedPreset[];
  tournament_day_locked: boolean;
  gameplay_lock: GameplayLockDTO | null;
  tournament_day_starts_at: string | null;
}

interface TrainingShotSubmitResponse {
  server_result: 'goal' | 'save' | 'miss';
  state: TrainingStateResponse;
}

interface TrainingHistorySession {
  day_date: string;
  selected_period: number;
  shots_limit: number;
  total_shots: number;
  total_goals: number;
  completed: boolean;
}

interface TrainingHistorySummary {
  played_trainings: number;
  completed_trainings: number;
  total_shots: number;
  total_goals: number;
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

async function fetchUserTimezone(client: PoolClient, userId: string): Promise<string> {
  const { rows } = await client.query<{ timezone: string }>(
    'select timezone from users where id = $1',
    [userId],
  );
  return rows[0]?.timezone ?? 'UTC';
}

async function fetchLocalToday(client: PoolClient, timezone: string, now: Date): Promise<string> {
  const { rows } = await client.query<{ local_today: string }>(
    `select to_char($1::timestamptz at time zone $2, 'YYYY-MM-DD') as local_today`,
    [now.toISOString(), timezone],
  );
  return rows[0]!.local_today;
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

async function aggregateTraining(
  client: PoolClient,
  trainingSessionId: string,
): Promise<{ shots: number; goals: number }> {
  const { rows } = await client.query<{ shots: string; goals: string }>(
    `select count(*)::int as shots,
            count(*) filter (where server_result = 'goal')::int as goals
       from shot_session
      where mode = 'training' and training_session_id = $1`,
    [trainingSessionId],
  );
  return {
    shots: Number(rows[0]!.shots),
    goals: Number(rows[0]!.goals),
  };
}

async function fetchTodayTrainingSession(
  client: PoolClient,
  userId: string,
  localToday: string,
): Promise<TrainingSessionRow | null> {
  const { rows } = await client.query<TrainingSessionRow>(
    `select id, user_id, day_date::text as day_date, selected_period, state,
            game_core_version, training_seed, shots_limit, started_at, closed_at,career_plan,career_resumed_at
       from training_session
      where user_id = $1 and day_date = $2::date
      for update`,
    [userId, localToday],
  );
  return rows[0] ?? null;
}

async function reconcileTrainingSession(
  client: PoolClient,
  userId: string,
  now: Date,
): Promise<{ session: TrainingSessionRow | null; localToday: string; timezone: string }> {
  const timezone = await fetchUserTimezone(client, userId);
  const localToday = await fetchLocalToday(client, timezone, now);
  await client.query(
    `update training_session
        set state = 'closed', closed_at = coalesce(closed_at, $3)
      where user_id = $1 and day_date <> $2::date and state = 'active'`,
    [userId, localToday, now],
  );
  const session = await fetchTodayTrainingSession(client, userId, localToday);
  return { session, localToday, timezone };
}

async function buildTrainingState(
  client: PoolClient,
  userId: string,
  session: TrainingSessionRow | null,
  localToday: string,
  timezone: string,
  settings: GameSettings,
  now: Date,
  knownTournamentLock?: GameplayLockState,
): Promise<TrainingStateResponse> {
  const nextDay = await nextDayStartsAt(client, localToday, timezone);
  const tournamentLock = knownTournamentLock?.blocked
    ? knownTournamentLock
    : await getGameplayLockState(client, { userId, action: 'start_training', now });
  const gameplayLock = toGameplayLockDto(tournamentLock);
  const tournamentDayLocked =
    tournamentLock.blocked &&
    (tournamentLock.reason === 'scheduled_tournament' ||
      tournamentLock.reason === 'active_classic');
  if (session === null) {
    const preview=await openView(client,userId);
    return {
      state: 'idle',
      selected_period: null,
      shots_taken: 0,
      goals: 0,
      shots_limit: preview.career ? Math.min(100,settings.training.shotsLimit) : settings.training.shotsLimit,
      day_date: localToday,
      next_day_starts_at: nextDay,
      training_seed: null,
      started_at: null,
      server_now: now.toISOString(),
      goalie_id: settings.training.goalieId,
      period_speed_presets: settings.daily.periodSpeedPresets,
      ...preview,
      tournament_day_locked: tournamentDayLocked,
      gameplay_lock: gameplayLock,
      tournament_day_starts_at: tournamentLock.tournamentStartsAt?.toISOString() ?? null,
    };
  }

  if (session.state === 'active') await rememberResultContext(client, userId, 'training', session.id, settings, session.selected_period);
  const stats = await aggregateTraining(client, session.id);
  return {
    state: session.state,
    completion_reward: await readCompletionReward(client, 'training', session.id),
    completion_comparison: session.state === 'closed' ? await readResultComparison(client, userId, 'training', session.id, session.day_date, stats.shots, stats.goals) : null,
    selected_period: session.selected_period,
    shots_taken: stats.shots,
    goals: stats.goals,
    shots_limit: session.shots_limit,
    day_date: session.day_date,
    next_day_starts_at: nextDay,
    training_seed: session.training_seed,
    started_at: (session.career_plan && session.career_resumed_at || session.started_at).toISOString(),
    server_now: now.toISOString(),
    goalie_id: settings.training.goalieId,
    period_speed_presets: settings.daily.periodSpeedPresets,
    ...(session.career_plan && supportsCareerShot(session.game_core_version) ? await openView(client,userId,session.career_plan,session.game_core_version) : {}),
    tournament_day_locked: tournamentDayLocked,
    gameplay_lock: gameplayLock,
    tournament_day_starts_at: tournamentLock.tournamentStartsAt?.toISOString() ?? null,
  };
}

async function fetchTrainingHistory(
  client: PoolClient,
  userId: string,
  limit: number,
  offset: number,
): Promise<{
  sessions: TrainingHistorySession[];
  hasMore: boolean;
  nextOffset: number | null;
  summary: TrainingHistorySummary;
}> {
  const { rows } = await client.query<{
    day_date: string;
    selected_period: number;
    shots_limit: number;
    total_shots: number;
    total_goals: number;
  }>(
    `select to_char(ts.day_date, 'YYYY-MM-DD') as day_date,
            ts.selected_period,
            ts.shots_limit,
            count(ss.id)::int as total_shots,
            count(ss.id) filter (where ss.server_result = 'goal')::int as total_goals
       from training_session ts
       left join shot_session ss
         on ss.training_session_id = ts.id
        and ss.user_id = ts.user_id
        and ss.mode = 'training'
      where ts.user_id = $1
      group by ts.id
      order by ts.day_date desc, ts.started_at desc
      limit $2 offset $3`,
    [userId, limit + 1, offset],
  );
  const sessions = rows.slice(0, limit).map((row) => ({
    day_date: row.day_date,
    selected_period: Number(row.selected_period),
    shots_limit: Number(row.shots_limit),
    total_shots: Number(row.total_shots),
    total_goals: Number(row.total_goals),
    completed: Number(row.total_shots) >= Number(row.shots_limit),
  }));
  const { rows: summaryRows } = await client.query<TrainingHistorySummary>(
    `with session_totals as (
       select ts.id,
              ts.shots_limit,
              count(ss.id)::int as total_shots,
              count(ss.id) filter (where ss.server_result = 'goal')::int as total_goals
         from training_session ts
         left join shot_session ss
           on ss.training_session_id = ts.id
          and ss.user_id = ts.user_id
          and ss.mode = 'training'
        where ts.user_id = $1
        group by ts.id
     )
     select count(*) filter (where total_shots > 0)::int as played_trainings,
            count(*) filter (where total_shots >= shots_limit)::int as completed_trainings,
            coalesce(sum(total_shots), 0)::int as total_shots,
            coalesce(sum(total_goals), 0)::int as total_goals
       from session_totals`,
    [userId],
  );
  const summary = summaryRows[0] ?? {
    played_trainings: 0,
    completed_trainings: 0,
    total_shots: 0,
    total_goals: 0,
  };
  const hasMore = rows.length > limit;
  return {
    sessions,
    hasMore,
    nextOffset: hasMore ? offset + sessions.length : null,
    summary: {
      played_trainings: Number(summary.played_trainings),
      completed_trainings: Number(summary.completed_trainings),
      total_shots: Number(summary.total_shots),
      total_goals: Number(summary.total_goals),
    },
  };
}

function assertTrainingTapTimeFresh(
  session: TrainingSessionRow,
  previousShots: number,
  tapTime: number,
  now: Date,
): void {
  if (!Number.isFinite(tapTime) || tapTime < 0) {
    throw new AppError('bad_request', 'invalid training shot tapTime', 400);
  }

  const start = session.career_plan && session.career_resumed_at || session.started_at;
  const elapsedMs = Math.max(0, now.getTime() - start.getTime());
  const futureLimit = elapsedMs + TAP_TIME_FUTURE_TOLERANCE_MS;
  const staleLimit = Math.max(
    0,
    elapsedMs - TAP_TIME_STALE_TOLERANCE_MS - previousShots * TAP_TIME_PAUSE_ALLOWANCE_PER_SHOT_MS,
  );

  if (tapTime > futureLimit || tapTime < staleLimit) {
    throw new AppError('conflict', 'training shot tapTime is stale', 409);
  }
}

export const trainingRoutes: FastifyPluginAsync<{ trainingSeedSecret: string }> = async (
  app,
  opts,
) => {
  const schedulePendingAchievementRecovery = (userId: string): void => {
    scheduleDailyCompletionSideEffect(
      () => evaluatePendingDailyPeriodClosedAchievements(app.pg, userId),
      (error) => {
        app.log.warn({ err: error, userId }, 'failed to recover pending daily period achievements');
      },
    );
  };

  app.post('/duel/training/keeper', { preHandler: [app.authenticate], bodyLimit: 2500000 }, async (req) =>
    withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const day = await fetchLocalToday(client, await fetchUserTimezone(client, req.user.id), now);
      return keeperPractice(client, req.user.id, day, now, req.body);
    }),
  );

  app.post('/duel/training/goalie', { preHandler: [app.authenticate] }, async (req) =>
    withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const day = await fetchLocalToday(client, await fetchUserTimezone(client, req.user.id), now);
      return goalieDrill(client, req.user.id, day, now, req.body);
    }),
  );

  app.get('/duel/training/state', { preHandler: [app.authenticate] }, async (req) =>
    withTransaction(app, async (client): Promise<TrainingStateResponse> => {
      const now = new Date();
      const settings = await getGameSettings(client);
      const { session, localToday, timezone } = await reconcileTrainingSession(
        client,
        req.user.id,
        now,
      );
      const state = await buildTrainingState(client, req.user.id, session, localToday, timezone, settings, now);
      // A goalie can still train after the skater has finished for the day.
      if (state.career && (state.state !== 'closed' || state.career.amateur)) {
        const current = await readCareer(client, req.user.id);
        if (current) {
          const preview = amateurActivity({
            kind: 'open', ownGoalie: !!current.goalie, priorShots: state.shots_taken, priorEntryShots: 0,
            shots: Math.max(0, state.shots_limit - state.shots_taken), activeMs: 1,
          });
          const rewards = (skills: { units: number }[], offset: number) =>
            skills.map(({ units }, i) =>
              addAmateurSkillUnits(units, preview.skills[i + offset]!.units / 300) - units);
          state.preparation = {
            player: current.player.fatigue.total, goalie: current.goalie?.fatigue.total ?? null,
            skillUnits: [...current.player.skills, ...(current.goalie?.skills ?? [])].map(s => s.units),
            playerRewards: rewards(current.player.skills, 0),
            ...(current.goalie ? { goalieRewards: rewards(current.goalie.skills, 3) } : {}),
          };
        }
      }
      return state;
    }),
  );

  app.get('/duel/training/history', { preHandler: [app.authenticate] }, async (req) => {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError('bad_request', 'invalid training history query', 400);
    return withTransaction(app, async (client) => {
      const now = new Date();
      if (parsed.data.athlete === 'goalie') {
        return goalieDrillHistory(client, req.user.id, parsed.data.limit, parsed.data.offset);
      }
      await reconcileTrainingSession(client, req.user.id, now);
      return fetchTrainingHistory(client, req.user.id, parsed.data.limit, parsed.data.offset);
    });
  });

  app.post('/duel/training/presence', { preHandler: [app.authenticate] }, async (req) => {
    const { training_seed, active } = z.object({
      training_seed: z.string().min(1).max(256),
      active: z.boolean(),
    }).strict().parse(req.body);
    return withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const today = await fetchLocalToday(client, await fetchUserTimezone(client, req.user.id), now);
      // A late heartbeat cannot reopen a finished entry or affect a new seed.
      await client.query(
        `update training_session set career_plan=career_plan || $4::jsonb
          where user_id=$1 and day_date=$2 and training_seed=$3 and state='active'
            and career_plan is not null and not (career_plan ? 'leftIce')`,
        [req.user.id, today, training_seed, active
          ? { iceUntil: now.getTime() + openPresenceMs }
          : { iceUntil: now.getTime(), leftIce: true }],
      );
      return { ok: true };
    });
  });

  app.post('/duel/training/start', { preHandler: [app.authenticate] }, async (req) => {
    const parsed = startBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('bad_request', 'invalid training start payload', 400);
    }
    if (parsed.data.gear && !parsed.data.goalie)
      throw new AppError('bad_request','Сначала выбери вратаря.',400);
    const selectedPeriod = parsed.data.goalie ? 1 : parsed.data.period_number;

    const state = await withTransaction(app, async (client): Promise<TrainingStateResponse> => {
      await lockUserGameplay(client, req.user.id);
      const now = new Date();
      const settings = await getGameSettings(client);
      await assertGameplayActionAllowed(client, {
        userId: req.user.id,
        action: 'start_training',
        now,
      });
      const tournamentLock = await getTournamentGameplayLockState(client, req.user.id, now);
      const { session, localToday, timezone } = await reconcileTrainingSession(
        client,
        req.user.id,
        now,
      );
      if (parsed.data.goalie && session?.state!=='closed') {
        if (session && !supportsCareerShot(session.game_core_version))
          throw new AppError('conflict','Обнови тренировку после смены дня.',409);
        const plan: OpenPlan = await beginOpen(client,req.user.id,parsed.data.goalie==='own',session?.career_plan,parsed.data.gear);
        plan.iceUntil = now.getTime() + openPresenceMs;
        const seed=deriveTrainingSeed(req.user.id,localToday+':'+randomUUID(),1,opts.trainingSeedSecret);
        const created=(await client.query<TrainingSessionRow>(
          `insert into training_session(user_id,day_date,selected_period,state,game_core_version,
           training_seed,shots_limit,started_at,career_resumed_at,career_plan)
           values ($1,$2,1,'active',$3,$4,$5,$6,$6,$7)
           on conflict(user_id,day_date) do update set selected_period=1,training_seed=excluded.training_seed,
           game_core_version=excluded.game_core_version,
           career_resumed_at=excluded.career_resumed_at,career_plan=excluded.career_plan
           where training_session.state='active' returning *`,
          [req.user.id,localToday,GAME_CORE_VERSION,seed,Math.min(100,settings.training.shotsLimit),now,plan]
        )).rows[0]!;
        if(!session)await appendEvent(client,req.user.id,'training_session_created',{training_session_id:created.id,day_date:localToday,selected_period:1});
        return buildTrainingState(client,req.user.id,created,localToday,timezone,settings,now,tournamentLock);
      }
      if (session !== null) {
        if(session.career_plan)return buildTrainingState(client,req.user.id,session,localToday,timezone,settings,now,tournamentLock);
        if (session.state === 'active') {
          await client.query(
            `update training_session set career_resumed_at=$2
              where id=$1 and exists(select 1 from amateur_career where user_id=$3)`,
            [session.id, now, req.user.id],
          );
        }
        if (session.state === 'active' && session.selected_period !== selectedPeriod) {
          const { rows } = await client.query<TrainingSessionRow>(
            `update training_session
                set selected_period = $1
              where id = $2
              returning id, user_id, day_date::text as day_date, selected_period, state,
                        game_core_version, training_seed, shots_limit, started_at, closed_at`,
            [selectedPeriod, session.id],
          );
          return buildTrainingState(
            client,
            req.user.id,
            rows[0]!,
            localToday,
            timezone,
            settings,
            now,
            tournamentLock,
          );
        }
        return buildTrainingState(
          client,
          req.user.id,
          session,
          localToday,
          timezone,
          settings,
          now,
          tournamentLock,
        );
      }

      const trainingSeed = deriveTrainingSeed(
        req.user.id,
        localToday,
        selectedPeriod,
        opts.trainingSeedSecret,
      );
      const { rows } = await client.query<TrainingSessionRow>(
        `insert into training_session
             (user_id, day_date, selected_period, state, game_core_version,
              training_seed, shots_limit, started_at)
           values ($1, $2::date, $3, 'active', $4, $5,
               case when exists(select 1 from amateur_career where user_id=$1) then least(100,$6::int) else $6 end, $7)
           on conflict (user_id, day_date) do update
             set selected_period = case
                   when training_session.state = 'active' then excluded.selected_period
                   else training_session.selected_period
                 end
           returning id, user_id, day_date::text as day_date, selected_period, state,
                     game_core_version, training_seed, shots_limit, started_at, closed_at`,
        [
          req.user.id,
          localToday,
          selectedPeriod,
          GAME_CORE_VERSION,
          trainingSeed,
          settings.training.shotsLimit,
          now,
        ],
      );
      const created = rows[0]!;
      await appendEvent(client, req.user.id, 'training_session_created', {
        training_session_id: created.id,
        day_date: localToday,
        selected_period: selectedPeriod,
      });
      return buildTrainingState(
        client,
        req.user.id,
        created,
        localToday,
        timezone,
        settings,
        now,
        tournamentLock,
      );
    });
    schedulePendingAchievementRecovery(req.user.id);
    return state;
  });

  app.post('/duel/training/shot', { preHandler: [app.authenticate] }, async (req) => {
    const timing = createGameplayTiming();
    const parsed = shotBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('bad_request', 'invalid training shot payload', 400);
    }
    const body = parsed.data;

    const response = await withTransaction(
      app,
      async (client): Promise<TrainingShotSubmitResponse> => {
        await lockUserGameplay(client, req.user.id);
        timing.mark('lock_wait');
        const now = new Date();
        const settings = await getGameSettings(client);
        await assertGameplayActionAllowed(client, {
          userId: req.user.id,
          now,
          action: 'start_training',
        });
        const tournamentLock = await getTournamentGameplayLockState(client, req.user.id, now);
        const { session, localToday, timezone } = await reconcileTrainingSession(
          client,
          req.user.id,
          now,
        );
        if (session === null) {
          throw new AppError('conflict', 'no active training session', 409);
        }
        if (session.state !== 'active') {
          throw new AppError('conflict', 'training session is closed', 409);
        }

        if (session.career_plan && !supportsCareerShot(session.game_core_version))
          throw new AppError('conflict', 'Версия тренировки недоступна.', 409);
        if (session.career_plan && (session.career_plan.leftIce || body.training_seed !== session.training_seed)) {
          throw new AppError('conflict', 'Тренировка уже перезапущена.', 409);
        }
        const stats = await aggregateTraining(client, session.id);
        if (stats.shots >= session.shots_limit) {
          throw new AppError('conflict', 'training shot quota exhausted', 409);
        }
        const expectedShotIndex = stats.shots + 1;
        if (body.shot_index !== expectedShotIndex) {
          throw new AppError(
            'conflict',
            `shot_index mismatch: expected ${expectedShotIndex}, got ${body.shot_index}`,
            409,
          );
        }
        assertTrainingTapTimeFresh(session, stats.shots, body.input.tapTime, now);

        const shotSeed = deriveShotSeed(
          session.training_seed,
          session.selected_period,
          body.shot_index,
        );
        const plan=session.career_plan;
        const shooterMs=body.input.shooterTapTime??body.input.tapTime;
        if(plan && (shooterMs<0 || shooterMs>body.input.tapTime+1))throw new AppError('bad_request','Некорректное время броска.',400);
        const motion=plan && classicMotion(plan.skater,shooterMs);
        if(motion && !motion.canShoot)throw new AppError('conflict','Хоккеист восстанавливается.',409);
        const periodSpeeds = plan?openSpeeds(plan):getConfiguredDailyPeriodSpeedPreset(
          settings.daily.periodSpeedPresets,
          session.selected_period,
        );
        const shotInput = {
          ...(motion ? {shooterMotionTime:motion.motion}:{}),
          tapTime: body.input.tapTime,
          ...(body.input.shooterTapTime !== undefined
            ? { shooterTapTime: body.input.shooterTapTime }
            : {}),
          puckSpeedPerMs: periodSpeeds.puckSpeedPerMs,
          shooterFrequency: periodSpeeds.shooterFrequency,
          goalieFrequency: periodSpeeds.goalieFrequency,
          goalFrequency: periodSpeeds.goalFrequency,
        };
        const effects = openShotEffects(session.game_core_version, plan?.skater, plan?.aim, plan?.team);
        const personal=plan?.team ? classicShot({attack:plan.team,defense:plan.team,practiceGap:effects.practiceGap,sceneMs:body.input.tapTime,
          shooterMs,seed:shotSeed,index:body.shot_index,offsets:getSessionPhaseOffsets(session.training_seed)}) : null;
        const result = personal?.result??resolvePerspectiveCourtShot(
          shotInput,
          getGoalie(settings.training.goalieId),
          shotSeed,
          body.shot_index,
          effects,
          getSessionPhaseOffsets(session.training_seed),
        );
        const serverResult: 'goal' | 'save' | 'miss' = result.type;

        timing.mark('prepare_and_simulate');
        await client.query(
          `insert into shot_session
           (user_id, mode, training_session_id, period_number, shot_index, seed,
            input_payload, server_result, game_core_version, created_at)
         values ($1, 'training', $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            req.user.id,
            session.id,
            session.selected_period,
            body.shot_index,
            shotSeed,
            JSON.stringify(shotInput),
            serverResult,
            session.game_core_version,
            now,
          ],
        );

        if (body.claimed_result !== serverResult) {
          await appendEvent(client, req.user.id, 'shot_mismatch', {
            mode: 'training',
            training_session_id: session.id,
            period_number: session.selected_period,
            shot_index: body.shot_index,
            claimed_result: body.claimed_result,
            server_result: serverResult,
          });
        }

        const previous = await client.query<{ previous: Date }>(
          `select greatest(coalesce((
          select created_at + interval '1 second' from shot_session where training_session_id=$2 and shot_index=$3
          and mode='training' limit 1),$4::timestamptz),
          (select career_resumed_at from training_session where id=$2)) as previous
          from amateur_career where user_id=$1`,
          [req.user.id, session.id, expectedShotIndex - 1, session.started_at],
        );
        if (previous.rows[0]) {
          const activeMs = Math.max(1, now.getTime() - previous.rows[0].previous.getTime());
          if (plan) {
            await settleOpenShot(client, req.user.id, session.id, plan, stats.shots, now, activeMs,
              personal?.flightMs ?? (PUCK_START.y - GOAL_OPENING.y) / periodSpeeds.puckSpeedPerMs,
              session.game_core_version, session.game_core_version >= 156 ? serverResult : undefined);
          } else await recordCareerActivity(
            client,
            req.user.id,
            session.id + ':' + expectedShotIndex,
            { kind: 'open', ownGoalie: false, shots: 1, priorShots: stats.shots, activeMs },
            { occurredAt: now, movement: movementFor(activeMs, periodSpeeds.shooterFrequency) },
          );
        }

        timing.mark('persist_shot');
        if (expectedShotIndex >= session.shots_limit) {
          await client.query(
            `update training_session
              set state = 'closed', closed_at = $1
            where id = $2`,
            [now, session.id],
          );
          await appendEvent(client, req.user.id, 'training_session_closed', {
            training_session_id: session.id,
            closed_reason: 'quota',
          });
          await grantCompletionReward(client, req.user.id, 'training', session.id, session.shots_limit);
          await grantInitialTrainingOpenAccess(client, req.user.id, 'legacy', now);
          await evaluateTrainingClosedAchievements(client, {
            userId: req.user.id,
            trainingSessionId: session.id,
            dayDate: session.day_date,
            shotsLimit: session.shots_limit,
            dailyTotalPeriods: settings.daily.totalPeriods,
            dailyShotsPerPeriod: settings.daily.shotsPerPeriod,
          });
        }

        timing.mark('completion_achievements');
        const nextSession = await fetchTodayTrainingSession(client, req.user.id, localToday);
        const state = await buildTrainingState(
          client,
          req.user.id,
          nextSession,
          localToday,
          timezone,
          settings,
          now,
          tournamentLock,
        );
        timing.mark('build_state');
        return { server_result: serverResult, state };
      },
    );
    timing.mark('commit');
    timing.logIfSlow(req.log, { operation: 'training_shot', userId: req.user.id });
    schedulePendingAchievementRecovery(req.user.id);
    return response;
  });
};
