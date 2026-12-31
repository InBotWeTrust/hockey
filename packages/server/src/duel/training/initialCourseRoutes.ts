import { beginnerSpeeds } from '../../progression/solo.js';
import { readCareer, recordCareerActivity } from '../../progression/career.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  amateurActivity, addAmateurSkillUnits, GAME_CORE_VERSION, isShotCoreVersionCompatible,
  STICK_NEUTRAL,
  getPerspectiveCourtGoalOpening,
  getGoalie,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtEmptyGoalShot,
  resolvePerspectiveCourtShot,
  simulateShooter,
  type DailyPeriodSpeedPreset,
  type GoalieConfig,
  type SessionPhaseOffsets,
  type ShotInput,
  type ShotResult,
} from '@hockey/game-core';
import { observeCareerExperience } from '../../achievements/service.js';
import { AppError } from '../../plugins/errors.js';
import { resolveAmateurAccess } from '../../profile/amateurAccess.js';
import { appendEvent } from '../eventLog.js';
import {
  assertGameplayActionAllowed,
  getGameplayLockState,
  lockUserGameplay,
  toGameplayLockDto,
} from '../gameplayLocks.js';
import { getConfiguredDailyPeriodSpeedPreset, getGameSettings } from '../gameSettings.js';
import { deriveInitialTrainingSeed, deriveShotSeed } from '../seed.js';
import {
  INITIAL_TRAINING_EXERCISE_KEYS,
  buildInitialTrainingCatalog,
  evaluateInitialTrainingGoal,
  exerciseSceneForProgress,
  fetchInitialTrainingCompletions,
  fetchInitialTrainingOpenAccess,
  grantInitialTrainingOpenAccess,
  isInitialTrainingCompleted,
  isInitialTrainingExerciseKey,
  loadInitialTrainingConfig,
  requiredInitialTrainingZone,
  resolveInitialTrainingGoalieId,
  type InitialTrainingConfig,
  type InitialTrainingExerciseKey,
} from './initialCourse.js';
import {
  loadAdvancedTrainingConfig,
  resolveAdvancedTrainingAccess,
} from './advancedCourse.js';
import { ADVANCED_TRAINING_V2_EXERCISES, buildAdvancedTrainingV2Catalog,
  fetchAdvancedTrainingV2Completions } from './advancedCourseV2.js';
import { buildOpenWindowCatalog, fetchOpenWindowCompletions } from './openWindowCourse.js';

const paramsSchema = z.object({ exerciseKey: z.string().min(1).max(80) });
const shotBodySchema = z.object({
  run_id: z.string().uuid(),
  shot_index: z.number().int().min(1),
  input: z.object({
    tapTime: z.number().finite().min(0),
    shooterTapTime: z.number().finite().min(0).optional(),
  }),
  claimed_result: z.enum(['goal', 'save', 'miss']),
});

interface InitialTrainingRunRow {
  id: string;
  user_id: string;
  exercise_key: InitialTrainingExerciseKey;
  state: 'active' | 'abandoned' | 'completed';
  seed: string;
  game_core_version: number;
  started_at: Date;
  completed_at: Date | null;
}

interface InitialTrainingStats {
  shots: number;
  goals: number;
}

// Only a new best fraction earns points. Restarts and changes to the goal count
// cannot pay more than the original first-clear budget across all attempts.
async function lessonBudget(client: PoolClient, user: string, key: InitialTrainingExerciseKey) {
  const lesson = INITIAL_TRAINING_EXERCISE_KEYS.indexOf(key) + 1;
  const activity = { kind: 'lesson', lesson, firstCompletion: true } as const;
  const full = amateurActivity(activity).skills[0].units;
  const { rows } = await client.query<{ paid: number }>(
    `select coalesce(sum((result #>> '{skills,0,units}')::int),0)::int as paid
       from amateur_career_event where user_id=$1 and source='lesson'
        and (attempt_id=$2 or attempt_id like $2 || ':%')`, [user, key]);
  return { activity, full, paid: rows[0]!.paid };
}

interface InitialTrainingShotResponse {
  skill_gains?: number[];
  server_result: ShotResult['type'];
  feedback_code: ReturnType<typeof feedbackCode>;
  credited_goal: boolean;
  completed: boolean;
  reward_granted: { stars: number; experience: number } | null;
  state: {
    run_id: string;
    exercise_key: InitialTrainingExerciseKey;
    shots_taken: number;
    goals: number;
    target_goals: number;
    required_zone: ReturnType<typeof requiredInitialTrainingZone>;
    scene: ReturnType<typeof sceneDto>;
  };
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
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function parseExerciseKey(value: string): InitialTrainingExerciseKey {
  if (!isInitialTrainingExerciseKey(value)) {
    throw new AppError('not_found', 'initial training exercise not found', 404);
  }
  return value;
}

async function fetchRunStats(
  client: PoolClient,
  runId: string,
): Promise<InitialTrainingStats> {
  const { rows } = await client.query<{ shots: number | string; goals: number | string }>(
    `select count(*)::int as shots,
            count(*) filter (
              where coalesce((response_payload->>'credited_goal')::boolean, server_result = 'goal')
            )::int as goals
       from initial_training_shot
      where run_id = $1`,
    [runId],
  );
  return {
    shots: Number(rows[0]?.shots ?? 0),
    goals: Number(rows[0]?.goals ?? 0),
  };
}

function resolvedGoalieConfig(
  base: GoalieConfig,
  preset: DailyPeriodSpeedPreset,
  scene: ReturnType<typeof exerciseSceneForProgress>,
): GoalieConfig {
  return {
    ...base,
    goalOffsetX: scene.goalOffsetX,
    goalAmplitude: scene.movingGoal ? base.goalAmplitude : 0,
    goalFrequency: scene.movingGoal
      ? preset.goalFrequency * scene.goalFrequencyMultiplier
      : 0,
    frequency: scene.hasGoalie
      ? preset.goalieFrequency * scene.goalieFrequencyMultiplier
      : preset.goalieFrequency,
  };
}

function sceneDto(
  key: InitialTrainingExerciseKey,
  stats: InitialTrainingStats,
  config: InitialTrainingConfig,
  preset: DailyPeriodSpeedPreset,
  baseGoalie: GoalieConfig,
) {
  const scene = exerciseSceneForProgress(
    key,
    { shotIndex: stats.shots + 1, goals: stats.goals },
    config,
  );
  const goalieConfig = resolvedGoalieConfig(baseGoalie, preset, scene);
  return {
    has_goalie: scene.hasGoalie,
    goalie_id: baseGoalie.id,
    goalie_config: goalieConfig,
    speeds: {
      shooter_frequency: preset.shooterFrequency,
      goalie_frequency: goalieConfig.frequency,
      goal_frequency: goalieConfig.goalFrequency,
      puck_speed_per_ms: preset.puckSpeedPerMs,
    },
  };
}

function feedbackCode(
  result: ShotResult,
  input: ShotInput,
  goalieConfig: GoalieConfig,
  offsets: SessionPhaseOffsets,
  wrongZone = false,
): 'goal_timing' | 'goal_wrong_zone' | 'shot_wrong_zone' | 'goalie_blocked' | 'miss_left' | 'miss_right' {
  if (wrongZone) return result.type === 'goal' ? 'goal_wrong_zone' : 'shot_wrong_zone';
  if (result.type === 'goal') return 'goal_timing';
  if (result.type === 'save') return 'goalie_blocked';
  const shooterTime = input.shooterTapTime ?? input.tapTime;
  const shooterX = simulateShooter(
    shooterTime + offsets.shooter,
    input.shooterFrequency,
  ).x;
  const opening = getPerspectiveCourtGoalOpening(input, goalieConfig, offsets);
  const goalCenter = (opening.xMin + opening.xMax) / 2;
  return shooterX < goalCenter ? 'miss_left' : 'miss_right';
}

export const initialTrainingCourseRoutes: FastifyPluginAsync<{
  trainingSeedSecret: string;
}> = async (app, opts) => {
  app.post('/duel/training/course/invitation', { preHandler: [app.authenticate] }, async (req) => {
    return withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      const config = await loadInitialTrainingConfig(client);
      if (!config.enabled) return { exercise: null };
      const completed = await fetchInitialTrainingCompletions(client, req.user.id);
      const exercise = buildInitialTrainingCatalog(completed, config).find(item => item.state === 'available');
      if (!exercise) return { exercise: null };
      const lock = await getGameplayLockState(client, { userId: req.user.id, action: 'start_initial_training', now: new Date() });
      if (lock.blocked) return { exercise: null };
      const settings = await getGameSettings(client);
      const offered = await client.query(
        `update users u set initial_training_invitation_offered_at = now()
          where u.id = $1 and u.initial_training_invitation_offered_at is null
            and u.level < 2 and not u.amateur_access_preserved and not u.amateur_onboarding_completed
            and exists (
              select 1 from day_pool dp
              where dp.user_id=u.id and dp.state='closed' and dp.current_period=$2
                and dp.day_date=(now() at time zone u.timezone)::date
                and dp.closed_at>=u.initial_training_invitation_eligible_after
                and (select count(*) from period_log pl where pl.day_pool_id=dp.id
                     and pl.closed_reason in ('quota','timeout'))=$2
                and not exists (
                  select 1 from day_pool previous
                  where previous.user_id=u.id and previous.id<>dp.id and previous.state='closed'
                    and previous.current_period=$2
                    and (select count(*) from period_log pl where pl.day_pool_id=previous.id
                         and pl.closed_reason in ('quota','timeout'))=$2
                )
            ) returning u.id`,
        [req.user.id, settings.daily.totalPeriods],
      );
      return { exercise: offered.rowCount ? { key: exercise.key, title: exercise.title } : null };
    });
  });

  app.get('/duel/training/course', { preHandler: [app.authenticate] }, async (req) => {
    return withTransaction(app, async (client) => {
      const config = await loadInitialTrainingConfig(client);
      const completed = await fetchInitialTrainingCompletions(client, req.user.id);
      const beginnerTrainingCompleted = await isInitialTrainingCompleted(client, req.user.id);
      const advancedConfig = await loadAdvancedTrainingConfig(client);
      const advancedCompleted = await fetchAdvancedTrainingV2Completions(client, req.user.id);
      const openWindowCompleted = await fetchOpenWindowCompletions(client, req.user.id);
      const amateurAccess = await resolveAmateurAccess(client, req.user.id);
      const advancedAccess = resolveAdvancedTrainingAccess(
        amateurAccess.hasFullAccess,
        beginnerTrainingCompleted,
      );
      const openWindowCatalog = buildOpenWindowCatalog(openWindowCompleted,
        advancedConfig.enabled && advancedAccess.unlocked);
      const accessSource = await fetchInitialTrainingOpenAccess(client, req.user.id);
      const now = new Date();
      const gameplayLock = await getGameplayLockState(client, {
        userId: req.user.id,
        action: 'start_training',
        now,
      });
      const initialCourseGameplayLock = await getGameplayLockState(client, {
        userId: req.user.id,
        action: 'start_initial_training',
        now,
      });
      const exercises = buildInitialTrainingCatalog(completed, config);
      return {
        enabled: config.enabled,
        completed_count: completed.size,
        beginner_training_completed: beginnerTrainingCompleted,
        total_count: INITIAL_TRAINING_EXERCISE_KEYS.length,
        open_training_unlocked: true,
        open_training_unlock_source: accessSource,
        gameplay_lock: toGameplayLockDto(gameplayLock),
        initial_course_gameplay_lock: toGameplayLockDto(initialCourseGameplayLock),
        exercises,
        advanced_training: {
          enabled: advancedConfig.enabled,
          access: advancedAccess,
          completed_count: openWindowCatalog.completed_count,
          total_count: openWindowCatalog.total_count,
          exercises: openWindowCatalog.steps,
        },
        legacy_advanced_training: {
          completed_count: advancedCompleted.size,
          total_count: ADVANCED_TRAINING_V2_EXERCISES.length,
          exercises: buildAdvancedTrainingV2Catalog(advancedCompleted,
            advancedConfig.enabled && advancedAccess.unlocked),
        },
      };
    });
  });

  app.post(
    '/duel/training/course/:exerciseKey/start',
    { preHandler: [app.authenticate] },
    async (req) => {
      const parsedParams = paramsSchema.safeParse(req.params);
      if (!parsedParams.success) throw new AppError('bad_request', 'invalid exercise key', 400);
      const exerciseKey = parseExerciseKey(parsedParams.data.exerciseKey);
      return withTransaction(app, async (client) => {
        await lockUserGameplay(client, req.user.id);
        const now = new Date();
        await assertGameplayActionAllowed(client, {
          userId: req.user.id,
          action: 'start_initial_training',
          now,
        });
        const config = await loadInitialTrainingConfig(client, { lockRow: true });
        if (!config.enabled) {
          throw new AppError(
            'initial_training_disabled',
            'initial training course is disabled',
            409,
          );
        }
        const completed = await fetchInitialTrainingCompletions(client, req.user.id);
        const exercise = buildInitialTrainingCatalog(completed, config).find(
          (candidate) => candidate.key === exerciseKey,
        )!;
        if (exercise.state === 'locked') {
          throw new AppError(
            'initial_training_exercise_locked',
            'initial training exercise is locked',
            409,
          );
        }
        await client.query(
          `update initial_training_run
              set state = 'abandoned'
            where user_id = $1 and state = 'active'`,
          [req.user.id],
        );
        const runId = randomUUID();
        const seed = deriveInitialTrainingSeed(
          runId,
          req.user.id,
          exerciseKey,
          opts.trainingSeedSecret,
        );
        const { rows } = await client.query<InitialTrainingRunRow>(
          `insert into initial_training_run
             (id, user_id, exercise_key, state, seed, game_core_version, started_at)
           values ($1, $2, $3, 'active', $4, $5, $6)
           returning id, user_id, exercise_key, state, seed, game_core_version,
                     started_at, completed_at`,
          [runId, req.user.id, exerciseKey, seed, GAME_CORE_VERSION, now],
        );
        const settings = await getGameSettings(client);
        const preset = beginnerSpeeds();
        const career = exercise.state === 'available' ? await readCareer(client, req.user.id) : null;
        let rewards: number[] | undefined;
        if (career) {
          const { full, paid } = await lessonBudget(client, req.user.id, exerciseKey);
          rewards = career.player.skills.map(({ units }) =>
            addAmateurSkillUnits(units, Math.max(0, full - paid) / 300) - units);
        }
        return {
          run_id: runId,
          ...(rewards && career ? {
            skill_rewards: rewards,
            skill_units: career.player.skills.map(({ units }) => units),
          } : {}),
          exercise,
          seed,
          game_core_version: GAME_CORE_VERSION,
          shots_taken: 0,
          goals: 0,
          target_goals: exercise.targetGoals,
          required_zone: requiredInitialTrainingZone(exerciseKey, 0, exercise.targetGoals),
          started_at: rows[0]!.started_at.toISOString(),
          server_now: now.toISOString(),
          scene: sceneDto(
            exerciseKey,
            { shots: 0, goals: 0 },
            config,
            preset,
            getGoalie(resolveInitialTrainingGoalieId(settings.training.goalieId)),
          ),
        };
      });
    },
  );

  app.post(
    '/duel/training/course/:exerciseKey/shot',
    { preHandler: [app.authenticate] },
    async (req) => {
      const parsedParams = paramsSchema.safeParse(req.params);
      const parsedBody = shotBodySchema.safeParse(req.body);
      if (!parsedParams.success || !parsedBody.success) {
        throw new AppError('bad_request', 'invalid initial training shot payload', 400);
      }
      const exerciseKey = parseExerciseKey(parsedParams.data.exerciseKey);
      const body = parsedBody.data;
      return withTransaction(app, async (client) => {
        await lockUserGameplay(client, req.user.id);
        const now = new Date();
        await assertGameplayActionAllowed(client, {
          userId: req.user.id,
          action: 'start_initial_training',
          now,
        });
        const { rows } = await client.query<InitialTrainingRunRow>(
          `select id, user_id, exercise_key, state, seed, game_core_version,
                  started_at, completed_at
             from initial_training_run
            where id = $1 and user_id = $2
            for update`,
          [body.run_id, req.user.id],
        );
        const run = rows[0];
        if (!run || run.exercise_key !== exerciseKey) {
          throw new AppError('not_found', 'initial training run not found', 404);
        }
        const replay = await client.query<{ response_payload: InitialTrainingShotResponse }>(
          `select response_payload
             from initial_training_shot
            where run_id = $1 and shot_index = $2`,
          [run.id, body.shot_index],
        );
        if (replay.rows[0]) return replay.rows[0].response_payload;
        if (run.state !== 'active') {
          throw new AppError('initial_training_run_closed', 'initial training run is closed', 409);
        }
        if (!isShotCoreVersionCompatible(run.game_core_version)) {
          throw new AppError(
            'initial_training_game_core_version_mismatch',
            'initial training run uses an outdated game core version',
            409,
          );
        }
        const stats = await fetchRunStats(client, run.id);
        const expectedShotIndex = stats.shots + 1;
        if (body.shot_index !== expectedShotIndex) {
          throw new AppError(
            'initial_training_shot_index_mismatch',
            `shot_index mismatch: expected ${expectedShotIndex}`,
            409,
          );
        }
        const config = await loadInitialTrainingConfig(client);
        const settings = await getGameSettings(client);
        const preset = run.game_core_version >= 151
          ? beginnerSpeeds()
          : getConfiguredDailyPeriodSpeedPreset(settings.daily.periodSpeedPresets, 1);
        const scene = exerciseSceneForProgress(
          exerciseKey,
          { shotIndex: expectedShotIndex, goals: stats.goals },
          config,
        );
        const goalieConfig = resolvedGoalieConfig(
          getGoalie(resolveInitialTrainingGoalieId(settings.training.goalieId)),
          preset,
          scene,
        );
        const shotInput: ShotInput = {
          tapTime: body.input.tapTime,
          ...(body.input.shooterTapTime === undefined
            ? {}
            : { shooterTapTime: body.input.shooterTapTime }),
          puckSpeedPerMs: preset.puckSpeedPerMs,
          shooterFrequency: preset.shooterFrequency,
          goalieFrequency: goalieConfig.frequency,
          goalFrequency: goalieConfig.goalFrequency,
        };
        const shotSeed = deriveShotSeed(run.seed, 1, expectedShotIndex);
        const offsets = getSessionPhaseOffsets(run.seed);
        const result = scene.hasGoalie
          ? resolvePerspectiveCourtShot(
              shotInput,
              goalieConfig,
              shotSeed,
              expectedShotIndex,
              STICK_NEUTRAL,
              offsets,
            )
          : resolvePerspectiveCourtEmptyGoalShot(shotInput, goalieConfig, offsets);
        if (body.claimed_result !== result.type) {
          await appendEvent(client, req.user.id, 'shot_mismatch', {
            mode: 'initial_training',
            run_id: run.id,
            exercise_key: exerciseKey,
            shot_index: expectedShotIndex,
            claimed_result: body.claimed_result,
            server_result: result.type,
          });
        }
        const targetGoals = config.targetGoals[exerciseKey];
        const shooterX = simulateShooter(
          (shotInput.shooterTapTime ?? shotInput.tapTime) + offsets.shooter,
          preset.shooterFrequency,
        ).x;
        const assessment = evaluateInitialTrainingGoal(
          exerciseKey,
          stats.goals,
          targetGoals,
          result.type,
          shooterX,
        );
        const nextStats = {
          shots: expectedShotIndex,
          goals: stats.goals + (assessment.credited ? 1 : 0),
        };
        const completed = nextStats.goals >= targetGoals;
        let rewardGranted: { stars: number; experience: number } | null = null;
        if (completed) {
          await client.query(
            `update initial_training_run
                set state = 'completed', completed_at = $2
              where id = $1`,
            [run.id, now],
          );
          const completion = await client.query<{ exercise_key: string }>(
            `insert into initial_training_completion
               (user_id, exercise_key, completed_at, reward_stars, reward_experience)
             values ($1, $2, $3, $4, $5)
             on conflict (user_id, exercise_key) do nothing
             returning exercise_key`,
            [
              req.user.id,
              exerciseKey,
              now,
              config.rewardStars,
              config.rewardExperience,
            ],
          );
          if (completion.rows[0]) {
            const user = await client.query<{ experience: number }>(
              `update users
                  set xp = xp + $2,
                      experience = experience + $3
                where id = $1
                returning experience`,
              [req.user.id, config.rewardStars, config.rewardExperience],
            );
            if (user.rows[0] === undefined) {
              throw new AppError('not_found', 'user not found', 404);
            }
            if (config.rewardExperience > 0) {
              await observeCareerExperience(client, req.user.id, {
                eventKey: `initial-training:${exerciseKey}:reward`,
                occurredAt: now,
                lifetimeTotal: Number(user.rows[0].experience),
              });
            }
            rewardGranted = {
              stars: config.rewardStars,
              experience: config.rewardExperience,
            };
          }
          const completions = await fetchInitialTrainingCompletions(client, req.user.id);
          if (completions.size === INITIAL_TRAINING_EXERCISE_KEYS.length) {
            await grantInitialTrainingOpenAccess(client, req.user.id, 'course', now);
          }
        }
        let gains: number[] | undefined;
        if (assessment.credited && (completed ? !!rewardGranted :
          !(await fetchInitialTrainingCompletions(client, req.user.id)).has(exerciseKey))) {
          const { activity, full, paid } = await lessonBudget(client, req.user.id, exerciseKey);
          const earned = Math.min(full, Math.round(full * nextStats.goals / targetGoals));
          if (earned > paid) {
            const receipt = await recordCareerActivity(client, req.user.id,
              completed ? exerciseKey : exerciseKey + ':' + earned,
              activity, { occurredAt: now, lessonUnits: earned - paid });
            gains = receipt?.gainedUnits;
          }
        }
        const response: InitialTrainingShotResponse = {
          ...(gains ? { skill_gains: gains } : {}),
          server_result: result.type,
          feedback_code: feedbackCode(result, shotInput, goalieConfig, offsets, assessment.wrongZone),
          credited_goal: assessment.credited,
          completed,
          reward_granted: rewardGranted,
          state: {
            run_id: run.id,
            exercise_key: exerciseKey,
            shots_taken: nextStats.shots,
            goals: nextStats.goals,
            target_goals: targetGoals,
            required_zone: requiredInitialTrainingZone(exerciseKey, nextStats.goals, targetGoals),
            scene: sceneDto(
              exerciseKey,
              nextStats,
              config,
              preset,
              getGoalie(resolveInitialTrainingGoalieId(settings.training.goalieId)),
            ),
          },
        };
        await client.query(
          `insert into initial_training_shot
             (run_id, user_id, shot_index, seed, input_payload, server_result,
              response_payload, game_core_version, created_at)
           values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8, $9)`,
          [
            run.id,
            req.user.id,
            expectedShotIndex,
            shotSeed,
            JSON.stringify(shotInput),
            result.type,
            JSON.stringify(response),
            run.game_core_version,
            now,
          ],
        );
        return response;
      });
    },
  );
};
