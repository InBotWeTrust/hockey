import { equipmentSnapshot } from '../progression/economy.js';
import {BONUS_RHYTHM_SETTLEMENT_GRACE_MS} from './rhythm.js';
import { countRhythmBoardContacts, projectRhythm } from '@hockey/game-core';
import { bonusLocationPrerequisiteSql } from './challengeLevels.js';
import {bonusPeriodSkater,settleBonusCareer,bonusCareerView} from './career.js';
import { getBonusRecordResult, settleBonusRecord } from './records.js';
import { challengeLevelPreview, buildChallengeLevelEnvironment, supportsChallengeLevels, type ChallengeLevel } from './challengeLevels.js';
import {cyberpunkEarliestTap,cyberpunkEnvironmentForHistory,cyberpunkShooterMotion} from '@hockey/game-core';
import {sampleCyberpunkEnvironment,cyberpunkCrossings,resolveCyberpunkCourtShot,type CyberpunkPanelEvent} from '@hockey/game-core';
import { assertVersionedSkiEnvironment } from './skiShot.js';
import { createSkiAttemptSampler, resolveSkiCourtShot } from '@hockey/game-core';
import { assertVersionedBeachEnvironment, resolveVersionedBeachShot } from './beachShot.js';
import { randomUUID } from 'node:crypto';
import {
  GAME_CORE_VERSION, isShotCoreVersionCompatible, classicMotion,
  createWindSchedule, beachWindMotion, beachCleanupRules, sampleBeachPuddles, type BeachCleanupEvent,
  GOAL_OPENING,
  PUCK_START,
  classifyMarksmanshipShot,
  getBonusChallengeCondition,
  getBeachPuckSpeed,
  getBonusChallengeShooterMotionTime,
  type BonusChallengeShotPause,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
  bonusShotEffects,
  type MarksmanshipDifficultyCode,
  type MarksmanshipSeriesGoal,
  type ShotInput,
} from '@hockey/game-core';
import type { Pool, PoolClient } from 'pg';
import { appendEvent } from '../duel/eventLog.js';
import { deriveBonusAttemptSeed, deriveShotSeed } from '../duel/seed.js';
import { AppError } from '../plugins/errors.js';
import {
  consumePeriodLoadout,
  hasPeriodLoadoutSelection,
  type PeriodLoadoutSelection,
  type PeriodLoadoutSnapshot,
} from '../inventory/periodLoadout.js';
import {
  grantFirstClearReward,
  lockBonusEconomyBalances,
  type BalanceSnapshot,
} from './economy.js';
import { assertBonusGameAccessibleToUser, lockBonusGameCatalogForRead } from './catalog.js';
import {
  BONUS_SHOT_RESULT_PAUSE_MS,
  nextEnduranceGoalWindow,
  pauseEnduranceGoalWindow,
} from './endurance.js';
import {
  toMarksmanshipScoreDetails,
  type MarksmanshipScoreDetails,
} from './marksmanshipScoreDetails.js';
import { closeBonusPeriod, reconcileBonusAttempt } from './reconcile.js';
import {
  advanceGoalStreak,
  evaluateBonusQualification,
  normalizeBonusQualificationRules,
  type BonusQualificationRules,
} from './qualification.js';
import {
  buildBonusGoalieConfig,
  parseBonusPeriodRules,
  parseBonusChallengeEnvironmentRules,
  type BonusArenaSnapshot,
  type BonusGameAccessType,
  type BonusGameAttemptDTO,
  type BonusGameAttemptRow,
  type BonusRewardSnapshot,
  type BonusGameStatus,
  type BonusSkillCode,
  type BonusPeriodRule,
  type BonusAttemptAllowanceDTO,
} from './types.js';

interface LockedUserRow {
  timezone: string;
}

type BonusShotResult = 'goal' | 'save' | 'miss';

export interface SubmitBonusShotInput {
  userId: string;
  attemptId: string;
  claimedShotIndex: number;
  input: ShotInput & { shooterTapTime: number };
  claimedResult: BonusShotResult;
  now: Date;
}

export interface SubmitBonusShotResult {
  serverResult: BonusShotResult;
  awardedPoints: number;
  totalPoints: number;
  difficultyCode: MarksmanshipDifficultyCode | null;
  counterDirection: boolean;
  scoreDetails: MarksmanshipScoreDetails | null;
  attempt: BonusGameAttemptDTO;
  rewardGranted: BonusRewardSnapshot | null;
  balances: BalanceSnapshot;
}

export type { MarksmanshipScoreDetails } from './marksmanshipScoreDetails.js';

interface BonusShotRow {
  period_number: number;
  shot_index: number;
  server_result: BonusShotResult;
  awarded_points: number;
  score_details: MarksmanshipScoreDetails | null;
}

interface BonusAttemptVersionRow {
  game_core_version: number;
  scoring_version: string | null;
}

/** Stable service conflict code for the Task 7 HTTP/client error mapping. */
export const BONUS_GAME_CORE_VERSION_MISMATCH_CODE = 'bonus_game_core_version_mismatch';
export const BONUS_SHOT_TIME_INVALID_CODE = 'bonus_shot_time_invalid';
export const BONUS_SHOT_TIME_STALE_CODE = 'bonus_shot_time_stale';
const LEGACY_BONUS_GAME_CORE_VERSIONS = [62, 63, 64, 65, 66, 67, 70, 71, 72, 73, 74, 75, 76, 77] as const;

export function supportsBonusGameCoreVersion(version: number): boolean {
  return (
    isShotCoreVersionCompatible(version) ||
    LEGACY_BONUS_GAME_CORE_VERSIONS.some((legacy) => version === legacy)
  );
}

export function supportsBonusGameScoringVersion(
  coreVersion: number,
  scoringVersion: number | null,
): boolean {
  return supportsBonusGameCoreVersion(coreVersion) &&
    (scoringVersion !== 6 || coreVersion >= 66);
}

export class BonusAttemptAlreadyActiveError extends AppError {
  constructor(public readonly activeAttempt: { id: string; gameId: string }) {
    super('bonus_attempt_already_active', 'another bonus attempt is already active', 409);
  }
}

export {
  BONUS_GAME_CATALOG_LOCK_CLASS_ID,
  BONUS_GAME_CATALOG_LOCK_OBJECT_ID,
  lockBonusGameCatalogForMutation,
} from './catalog.js';

interface StartableGameRow {
  id: string;
  slug: string;
  title: string;
  skill_code: BonusSkillCode;
  status: BonusGameStatus;
  access_type: BonusGameAccessType;
  target_goals: number;
  qualification_rules: unknown | null;
  total_periods: number;
  break_duration_ms: number;
  use_inventory: boolean;
  preview_title: string;
  preview_story: string;
  preview_artwork_url: string;
  preview_revision: number;
  period_rules: unknown;
  challenge_environment: unknown | null;
  reward_coins: number;
  reward_stars: number;
  reward_experience: number;
  arena_theme_id: string;
  goalkeeper_ready_url: string;
  goalkeeper_save_url: string;
  revision: number;
  arena_slug: string;
  arena_title: string;
  arena_artwork_url: string;
  arena_thumbnail_url: string;
  predecessor_id: string | null;
  predecessor_completed: boolean;
  unlock_id: string | null;
  completion_id: string | null;
  preview_dismissed_revision: number | null;
}

const EXPECTED_START_ERROR_CODES_AFTER_RECONCILE = new Set([
  'amateur_level_required',
  'bonus_previous_game_required',
  'bonus_purchase_required',
  'bonus_game_inactive',
]);

function isExpectedStartErrorAfterReconcile(error: unknown): error is AppError {
  return error instanceof AppError && EXPECTED_START_ERROR_CODES_AFTER_RECONCILE.has(error.code);
}

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

interface BonusAttemptDerivedState {
  currentPeriodShotsTaken: number;
  rewardGranted: boolean;
  currentLoadout: PeriodLoadoutSnapshot | null;
}

export function toBonusAttemptDto(
  attempt: BonusGameAttemptRow,
  derived: BonusAttemptDerivedState,
): BonusGameAttemptDTO {
  const rules = { ...attempt.rules_snapshot };
  delete rules.careerGear;
  delete rules.careerSkaters;
  return {
    id: attempt.id,
    gameId: attempt.bonus_game_id,
    status: attempt.status,
    state: attempt.state,
    currentPeriod: Number(attempt.current_period),
    periodStartedAt: toIso(attempt.period_started_at),
    goalWindowStartedAt: toIso(attempt.goal_window_started_at),
    goalWindowEndsAt: toIso(attempt.goal_window_ends_at),
    breakStartedAt: toIso(attempt.break_started_at),
    closedAt: toIso(attempt.closed_at),
    shotsTaken: Number(attempt.shots_taken),
    currentPeriodShotsTaken: derived.currentPeriodShotsTaken,
    rhythmShots: attempt.rhythm_shots ?? [],
    goals: Number(attempt.goals),
    totalPoints: Number(attempt.total_points),
    currentGoalStreak: Number(attempt.current_goal_streak),
    bestGoalStreak: Number(attempt.best_goal_streak),
    previewRequired: attempt.preview_acknowledged_at === null,
    currentLoadout: derived.currentLoadout,
    rewardGranted: derived.rewardGranted,
    attemptSeed: attempt.attempt_seed,
    gameCoreVersion: Number(attempt.game_core_version),
    rules,
    reward: attempt.reward_snapshot,
  };
}

export async function loadBonusAttemptDto(
  client: PoolClient,
  attempt: BonusGameAttemptRow,
): Promise<BonusGameAttemptDTO> {
  const { rows } = await client.query<{
    current_period_shots_taken: number;
    last_tap_ms: number | null;
    reward_granted: boolean;
    current_loadout: PeriodLoadoutSnapshot | null;
  }>(
    `select
       (select count(*)::int
          from shot_session
         where mode = 'bonus'
           and bonus_game_attempt_id = $1
           and period_number = $2) as current_period_shots_taken,
       (select (input_payload->>'tapTime')::float8 from shot_session
         where mode='bonus' and bonus_game_attempt_id=$1 and period_number=$2
         order by shot_index desc limit 1) as last_tap_ms,
       exists(
         select 1
           from bonus_game_economy_event
          where attempt_id = $1
            and kind = 'first_clear_reward'
       ) as reward_granted,
       (select loadout.snapshot
          from bonus_game_period_loadout loadout
         where loadout.attempt_id = $1 and loadout.period_number = $2) as current_loadout`,
    [attempt.id, attempt.current_period],
  );
  const derived = rows[0]!;
  const dto = toBonusAttemptDto(attempt, {
    currentPeriodShotsTaken: Number(derived.current_period_shots_taken),
    rewardGranted: derived.reward_granted,
    currentLoadout: derived.current_loadout,
  });
  dto.record = await getBonusRecordResult(client, attempt.id);
  const skater = attempt.state === 'period_active' ? attempt.rules_snapshot.careerSkaters?.[attempt.current_period] : null;
  const career = skater
    ? { player: { fatigue: skater.player.fatigue }, skater, lastTapMs: derived.last_tap_ms }
    : await bonusCareerView(client, attempt);
  if (career) dto.career = career;
  if (Number(attempt.game_core_version) >= 71 && (attempt.rules_snapshot.challengeEnvironment || attempt.rules_snapshot.skillCode === 'rhythm')) {
    dto.currentPeriodShotPauses = (await fetchBonusPeriodShotState(client, attempt.id, Number(attempt.current_period))).shotPauses;
  }
  if (attempt.rules_snapshot.challengeEnvironment?.beach?.interactive) {
    dto.currentPeriodCleanupEvents = await loadBeachCleanupEvents(client, attempt.id, Number(attempt.current_period));
  }
  if (attempt.rules_snapshot.challengeEnvironment?.cyberpunk) {
    dto.currentPeriodPanelEvents=(await loadCyberpunkPanelEvents(client,attempt.id,Number(attempt.current_period))).map(({id,eventId,tapTime})=>({id,eventId,tapTime}));
  }
  return dto;
}

export async function reconcileCurrentBonusAttempt(
  pool: Pool,
  input: { userId: string; now: Date },
): Promise<BonusGameAttemptDTO | null> {
  const client = await begin(pool);
  try {
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const attempt = await fetchActiveAttempt(client, input.userId);
    if (attempt === null) {
      await client.query('commit');
      return null;
    }
    const reconciled = await reconcileBonusAttempt(client, attempt, input.now);
    const result =
      reconciled.status === 'active' ? await loadBonusAttemptDto(client, reconciled) : null;
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function reconcileOwnedBonusAttempt(
  pool: Pool,
  input: { userId: string; attemptId: string; now: Date },
): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  try {
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const attempt = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    const reconciled =
      attempt.status === 'active'
        ? await reconcileBonusAttempt(client, attempt, input.now)
        : attempt;
    const result = await loadBonusAttemptDto(client, reconciled);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function lockUser(client: PoolClient, userId: string): Promise<LockedUserRow> {
  const { rows } = await client.query<LockedUserRow>(
    `select timezone
       from users
      where id = $1
      for update`,
    [userId],
  );
  const user = rows[0];
  if (user === undefined) throw new AppError('not_found', 'user not found', 404);
  return user;
}

export function bonusDailyAttemptLimit(skillCode: BonusSkillCode): number {
  return skillCode === 'marksmanship' || skillCode === 'endurance' || skillCode === 'rhythm' ? 100 : 2;
}

async function reserveDailyAttemptSlot(
  client: PoolClient,
  input: {
    userId: string;
    timezone: string;
    skillCode: BonusSkillCode;
    now: Date;
    dailyAttemptLimit?: number;
  },
): Promise<{ localDate: string; slot: number }> {
  const dateResult = await client.query<{ local_date: string }>(
    `select ($1::timestamptz at time zone $2)::date::text as local_date`,
    [input.now, input.timezone],
  );
  const localDate = dateResult.rows[0]?.local_date;
  if (localDate === undefined)
    throw new AppError('internal_error', 'local bonus date missing', 500);

  await client.query('select pg_advisory_xact_lock(hashtext($1), hashtext($2))', [
    input.userId,
    `${localDate}:${input.skillCode}`,
  ]);
  const slotResult = await client.query<{ slot: number }>(
    `select candidate.slot
       from generate_series(1, $4::int) candidate(slot)
      where not exists (
        select 1
          from bonus_game_daily_attempt_slot used
         where used.user_id = $1
           and used.local_date = $2::date
           and used.skill_code = $3
           and used.slot = candidate.slot
      )
      order by candidate.slot
      limit 1`,
    [
      input.userId,
      localDate,
      input.skillCode,
      input.dailyAttemptLimit ?? bonusDailyAttemptLimit(input.skillCode),
    ],
  );
  const slot = slotResult.rows[0]?.slot;
  if (slot === undefined) {
    throw new AppError('bonus_daily_attempt_limit', 'daily bonus attempt limit reached', 409);
  }
  return { localDate, slot };
}

export async function fetchBonusAttemptAllowances(
  pool: Pool,
  userId: string,
  now: Date,
  configuredDailyLimit?: number,
): Promise<Record<BonusSkillCode, BonusAttemptAllowanceDTO>> {
  const { rows } = await pool.query<{
    skill_code: BonusSkillCode;
    used: number | string;
    resets_at: Date;
  }>(
    `with player as (
       select timezone,
              ($2::timestamptz at time zone timezone)::date as local_date,
              ((date_trunc('day', $2::timestamptz at time zone timezone) + interval '1 day')
                at time zone timezone) as resets_at
         from users
        where id = $1
     ), skills(skill_code) as (
       values ('speed'::text), ('accuracy'::text), ('marksmanship'::text), ('endurance'::text), ('rhythm'::text),
              ('challenge'::text)
     )
     select skills.skill_code,
            count(slot.attempt_id)::int as used,
            player.resets_at
       from player
       cross join skills
       left join bonus_game_daily_attempt_slot slot
         on slot.user_id = $1
        and slot.local_date = player.local_date
        and slot.skill_code = skills.skill_code
      group by skills.skill_code, player.resets_at`,
    [userId, now],
  );
  const fallbackReset = new Date(now.getTime() + 86_400_000).toISOString();
  const result = {} as Record<BonusSkillCode, BonusAttemptAllowanceDTO>;
  for (const skillCode of ['speed', 'accuracy', 'marksmanship', 'endurance', 'rhythm', 'challenge'] as const) {
    const row = rows.find((candidate) => candidate.skill_code === skillCode);
    const dailyLimit = configuredDailyLimit ?? bonusDailyAttemptLimit(skillCode);
    const used = Math.min(dailyLimit, Number(row?.used ?? 0));
    result[skillCode] = {
      skillCode,
      dailyLimit,
      used,
      remaining: dailyLimit - used,
      resetsAt: row?.resets_at.toISOString() ?? fallbackReset,
    };
  }
  return result;
}

async function fetchActiveAttempt(
  client: PoolClient,
  userId: string,
): Promise<BonusGameAttemptRow | null> {
  const { rows } = await client.query<BonusGameAttemptRow>(
    `select * from bonus_game_attempt
      where user_id = $1 and status = 'active'
      for update`,
    [userId],
  );
  return rows[0] ?? null;
}

async function hasActiveAttempt(client: PoolClient, userId: string): Promise<boolean> {
  const { rows } = await client.query<{ active: boolean }>(
    `select exists(
       select 1 from bonus_game_attempt
        where user_id = $1 and status = 'active'
     ) as active`,
    [userId],
  );
  return rows[0]?.active === true;
}

async function fetchOwnedAttempt(
  client: PoolClient,
  userId: string,
  attemptId: string,
): Promise<BonusGameAttemptRow> {
  const { rows } = await client.query<BonusGameAttemptRow>(
    `select * from bonus_game_attempt
      where id = $1 and user_id = $2
      for update`,
    [attemptId, userId],
  );
  const attempt = rows[0];
  if (attempt === undefined) {
    throw new AppError('bonus_attempt_not_active', 'bonus attempt is not active', 409);
  }
  return attempt;
}

async function fetchOwnedAttemptVersion(
  client: PoolClient,
  userId: string,
  attemptId: string,
): Promise<BonusAttemptVersionRow> {
  const { rows } = await client.query<BonusAttemptVersionRow>(
    `select game_core_version,
            rules_snapshot #>> '{qualificationRules,scoring,version}' as scoring_version
       from bonus_game_attempt
      where id = $1 and user_id = $2`,
    [attemptId, userId],
  );
  const attempt = rows[0];
  if (attempt === undefined) {
    throw new AppError('bonus_attempt_not_active', 'bonus attempt is not active', 409);
  }
  return attempt;
}

function unsupportedBonusGameCoreVersion(): AppError {
  // There is no historical bonus resolver: never validate an old snapshot with current rules.
  return new AppError(
    BONUS_GAME_CORE_VERSION_MISMATCH_CODE,
    'bonus game version is no longer supported',
    409,
  );
}

async function fetchStartableGame(
  client: PoolClient,
  userId: string,
  gameId: string,
): Promise<StartableGameRow> {
  const { rows } = await client.query<StartableGameRow>(
    `select game.id, game.slug, game.title, game.status, game.access_type,
            game.skill_code, game.target_goals, game.qualification_rules, game.total_periods,
            game.break_duration_ms, game.use_inventory, game.preview_title,
            game.preview_story, game.preview_artwork_url, game.preview_revision,
            game.period_rules, game.challenge_environment, game.reward_coins, game.reward_stars,
            game.reward_experience, game.arena_theme_id,
            game.goalkeeper_ready_url, game.goalkeeper_save_url, game.revision,
            arena.slug as arena_slug, arena.title as arena_title,
            arena.artwork_url as arena_artwork_url,
            arena.thumbnail_url as arena_thumbnail_url,
            predecessor.id as predecessor_id,
            ${bonusLocationPrerequisiteSql('predecessor', 'predecessor_completion')} as predecessor_completed,
            unlock.id as unlock_id, completion.id as completion_id,
            preview_preference.dismissed_revision as preview_dismissed_revision
       from bonus_game game
       join arena_theme arena on arena.id = game.arena_theme_id
       left join lateral (
         select previous.id, previous.slug
           from bonus_game previous
          where previous.status = 'active'
            and previous.skill_code = game.skill_code
            and (previous.sort_order, previous.id) < (game.sort_order, game.id)
          order by previous.sort_order desc, previous.id desc
          limit 1
       ) predecessor on true
       left join user_bonus_game_completion predecessor_completion
         on predecessor_completion.user_id = $1
        and predecessor_completion.bonus_game_id = predecessor.id
       left join user_bonus_game_unlock unlock
         on unlock.user_id = $1 and unlock.bonus_game_id = game.id
       left join user_bonus_game_completion completion
         on completion.user_id = $1 and completion.bonus_game_id = game.id
       left join user_bonus_game_preview_preference preview_preference
         on preview_preference.user_id = $1 and preview_preference.bonus_game_id = game.id
      where game.id = $2
      for share of game, arena`,
    [userId, gameId],
  );
  const game = rows[0];
  if (game === undefined || game.status !== 'active') {
    throw new AppError('bonus_game_inactive', 'bonus game is inactive', 409);
  }
  return game;
}

function parseGameRules(game: StartableGameRow): BonusPeriodRule[] {
  try {
    return parseBonusPeriodRules(game.period_rules, game.total_periods, game.target_goals);
  } catch {
    throw new AppError('internal_error', 'active bonus game has invalid rules', 500);
  }
}

async function begin(pool: Pool): Promise<PoolClient> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    return client;
  } catch (error) {
    client.release();
    throw error;
  }
}

async function rollbackAndRelease(client: PoolClient): Promise<void> {
  await client.query('rollback').catch(() => undefined);
  client.release();
}

export async function startOrResumeBonusAttempt(
  pool: Pool,
  input: {
    userId: string;
    gameId: string;
    now: Date;
    seedSecret: string;
    level?: ChallengeLevel;
    dailyAttemptLimit?: number;
  },
): Promise<{ attempt: BonusGameAttemptDTO; created: boolean }> {
  const client = await begin(pool);
  let deferredError: AppError | null = null;
  let terminalReconcilePerformed = false;
  try {
    const user = await lockUser(client, input.userId);
    await lockBonusGameCatalogForRead(client);
    await assertBonusGameAccessibleToUser(client, input.userId, input.gameId);
    if (await hasActiveAttempt(client, input.userId)) {
      await lockBonusEconomyBalances(client, input.userId, input.now);
    }
    const active = await fetchActiveAttempt(client, input.userId);
    if (active !== null) {
      await assertBonusGameAccessibleToUser(client, input.userId, active.bonus_game_id);
      const reconciled = await reconcileBonusAttempt(client, active, input.now);
      terminalReconcilePerformed = reconciled.status !== 'active';
      if (reconciled.status === 'active') {
        if (reconciled.bonus_game_id === input.gameId) {
          const attempt = await loadBonusAttemptDto(client, reconciled);
          await client.query('commit');
          return { attempt, created: false };
        }
        deferredError = new BonusAttemptAlreadyActiveError({
          id: reconciled.id,
          gameId: reconciled.bonus_game_id,
        });
      }
    }

    if (deferredError === null) {
      const game = await fetchStartableGame(client, input.userId, input.gameId);
      if (game.predecessor_id !== null && !game.predecessor_completed) {
        throw new AppError(
          'bonus_previous_game_required',
          'previous bonus game completion required',
          409,
        );
      }
      if (game.access_type === 'paid' && game.unlock_id === null && game.completion_id === null) {
        throw new AppError('bonus_purchase_required', 'bonus game purchase required', 409);
      }

      const challengeLevel = supportsChallengeLevels(game.slug) ? input.level ?? 1 : null;
      if (input.level !== undefined && challengeLevel === null) {
        throw new AppError('bonus_level_not_supported', 'game does not support levels', 400);
      }
      if (challengeLevel !== null && ![1, 2, 3].includes(challengeLevel)) {
        throw new AppError('bonus_invalid_level', 'invalid challenge level', 400);
      }
      if (challengeLevel !== null && challengeLevel > 1) {
        const previous = await client.query(`select id from user_bonus_game_level_completion
          where user_id = $1 and bonus_game_id = $2 and level = $3`,
          [input.userId, game.id, challengeLevel - 1]);
        if (previous.rows.length === 0) throw new AppError('bonus_previous_level_required', 'previous level completion required', 409);
      }
      const periods = parseGameRules(game);
      const qualificationRules = normalizeBonusQualificationRules(game.qualification_rules, {
        targetGoals: Number(game.target_goals),
        shotsLimit: periods.reduce((sum, period) => sum + (period.shotsLimit ?? 0), 0),
      });
      const arena: BonusArenaSnapshot = {
        id: game.arena_theme_id,
        slug: game.arena_slug,
        title: game.arena_title,
        artworkUrl: game.arena_artwork_url,
        thumbnailUrl: game.arena_thumbnail_url,
      };
      const rulesSnapshot = {
        ...(game.use_inventory ? { careerGear: await equipmentSnapshot(client) } : {}),
        ...(challengeLevel === null ? {} : { challengeLevel }),
        gameId: game.id,
        slug: game.slug,
        title: game.title,
        skillCode: game.skill_code,
        revision: Number(game.revision),
        targetGoals: Number(game.target_goals),
        qualificationRules,
        totalPeriods: Number(game.total_periods),
        breakDurationMs: Number(game.break_duration_ms),
        useInventory: game.use_inventory,
        previewTitle: game.preview_title,
        previewStory: game.preview_story,
        previewArtworkUrl: game.preview_artwork_url,
        previewRevision: Number(game.preview_revision),
        periods,
        challengeEnvironment: parseBonusChallengeEnvironmentRules(game.challenge_environment),
        goalkeeperReadyUrl: game.goalkeeper_ready_url,
        goalkeeperSaveUrl: game.goalkeeper_save_url,
        arena,
      };
      if (challengeLevel !== null) {
        const preview = challengeLevelPreview(game.slug, challengeLevel, game.preview_artwork_url);
        rulesSnapshot.previewStory = preview.preview_story;
        rulesSnapshot.previewArtworkUrl = preview.preview_artwork_url;
      }
      if (challengeLevel !== null && rulesSnapshot.challengeEnvironment) {
        rulesSnapshot.challengeEnvironment = buildChallengeLevelEnvironment(game.slug, challengeLevel, rulesSnapshot.challengeEnvironment);
      }
      assertVersionedBeachEnvironment(rulesSnapshot.challengeEnvironment, rulesSnapshot.slug, GAME_CORE_VERSION);
      assertVersionedSkiEnvironment(rulesSnapshot.challengeEnvironment, rulesSnapshot.slug, GAME_CORE_VERSION);
      const rewardSnapshot = {
        coins: Number(game.reward_coins),
        stars: Number(game.reward_stars) * (challengeLevel ?? 1),
        experience: Number(game.reward_experience) * (challengeLevel ?? 1),
      };
      const attemptId = randomUUID();
      await reserveDailyAttemptSlot(client, {
        userId: input.userId,
        timezone: user.timezone,
        skillCode: game.skill_code,
        now: input.now,
        ...(input.dailyAttemptLimit === undefined
          ? {}
          : { dailyAttemptLimit: input.dailyAttemptLimit }),
      });
      const attemptSeed = deriveBonusAttemptSeed(
        attemptId,
        input.userId,
        game.id,
        input.seedSecret,
      );
      if (rulesSnapshot.challengeEnvironment?.cyberpunk) {
        if (game.slug !== 'challenge-cyberpunk-yard') throw new Error('cyberpunk requires cyberpunk catalog');
        rulesSnapshot.challengeEnvironment.cyberpunk.seed=attemptSeed;
      }
      if (rulesSnapshot.challengeEnvironment?.ski) { rulesSnapshot.challengeEnvironment.ski.seed = attemptSeed; }
      if (rulesSnapshot.challengeEnvironment?.beach?.interactive) {
        rulesSnapshot.challengeEnvironment.beach.interactive.wind = createWindSchedule(attemptSeed, periods[0]!.durationMs);
      }
      const { rows } = await client.query<BonusGameAttemptRow>(
        `insert into bonus_game_attempt
           (id, user_id, bonus_game_id, status, state, current_period,
            shots_taken, goals, attempt_seed, game_core_version,
            definition_revision, rules_snapshot, reward_snapshot,
            arena_theme_id_snapshot, arena_snapshot, goalkeeper_ready_url,
            goalkeeper_save_url, preview_acknowledged_at, created_at, updated_at, challenge_level)
         values ($1, $2, $3, 'active', 'idle', 0,
                 0, 0, $4, $5,
                 $6, $7::jsonb, $8::jsonb,
                 $9, $10::jsonb, $11, $12, $13, $14, $14, $15)
         returning *`,
        [
          attemptId,
          input.userId,
          game.id,
          attemptSeed,
          GAME_CORE_VERSION,
          game.revision,
          JSON.stringify(rulesSnapshot),
          JSON.stringify(rewardSnapshot),
          game.arena_theme_id,
          JSON.stringify(arena),
          game.goalkeeper_ready_url,
          game.goalkeeper_save_url,
          game.preview_dismissed_revision !== null &&
          Number(game.preview_dismissed_revision) >= Number(game.preview_revision)
            ? input.now
            : null,
          input.now,
          challengeLevel,
        ],
      );
      const attempt = await loadBonusAttemptDto(client, rows[0]!);
      await client.query('commit');
      return { attempt, created: true };
    }

    await client.query('commit');
  } catch (error) {
    if (terminalReconcilePerformed && isExpectedStartErrorAfterReconcile(error)) {
      await client.query('commit');
      deferredError = error;
    } else {
      await client.query('rollback').catch(() => undefined);
      throw error;
    }
  } finally {
    client.release();
  }
  throw deferredError!;
}

export async function startBonusPeriod(
  pool: Pool,
  input: {
    userId: string;
    attemptId: string;
    now: Date;
    loadout?: PeriodLoadoutSelection;
    dailyAttemptLimit?: number;
  },
): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  let deferredError: AppError | null = null;
  let result: BonusGameAttemptDTO | null = null;
  try {
    const user = await lockUser(client, input.userId);
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const owned = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await lockBonusGameCatalogForRead(client);
    await assertBonusGameAccessibleToUser(client, input.userId, owned.bonus_game_id);
    const attempt = await reconcileBonusAttempt(client, owned, input.now);
    if (attempt.status !== 'active') {
      deferredError = new AppError('bonus_attempt_not_active', 'bonus attempt is not active', 409);
    } else if (attempt.preview_acknowledged_at === null) {
      deferredError = new AppError(
        'bonus_preview_required',
        'bonus game preview must be acknowledged',
        409,
      );
    } else if (!attempt.rules_snapshot.useInventory && hasPeriodLoadoutSelection(input.loadout)) {
      deferredError = new AppError(
        'bonus_inventory_disabled',
        'inventory is disabled for this bonus game',
        409,
      );
    } else if (
      attempt.state !== 'idle' ||
      attempt.current_period >= attempt.rules_snapshot.totalPeriods
    ) {
      deferredError = new AppError('bonus_period_not_ready', 'bonus period is not ready', 409);
    } else {
      const nextPeriod = Number(attempt.current_period) + 1;
      if (nextPeriod === 1) {
        const dailySlot = await reserveDailyAttemptSlot(client, {
          userId: input.userId,
          timezone: user.timezone,
          skillCode: attempt.rules_snapshot.skillCode,
          now: input.now,
          ...(input.dailyAttemptLimit === undefined ? {} : { dailyAttemptLimit: input.dailyAttemptLimit }),
        });
        await client.query(
          `insert into bonus_game_daily_attempt_slot
             (user_id, local_date, skill_code, slot, attempt_id, created_at)
           values ($1, $2::date, $3, $4, $5, $6)`,
          [
            input.userId,
            dailySlot.localDate,
            attempt.rules_snapshot.skillCode,
            dailySlot.slot,
            attempt.id,
            input.now,
          ],
        );
      }
      const qualificationRules = qualificationForAttempt(attempt);
      const goalWindowEndsAt =
        qualificationRules.type === 'survive_goal_windows'
          ? new Date(input.now.getTime() + qualificationRules.goalWindowMs)
          : null;
      const loadout = attempt.rules_snapshot.useInventory
        ? await consumePeriodLoadout(client, {
          userId: input.userId,
          attemptId: attempt.id,
          periodNumber: nextPeriod,
          selection: input.loadout ?? {},
          now: input.now,
        }) : null;
      const skater = await bonusPeriodSkater(client, attempt, loadout);
      const skaters = skater ? { ...attempt.rules_snapshot.careerSkaters, [nextPeriod]: skater } : null;
      const { rows } = await client.query<BonusGameAttemptRow>(
        `update bonus_game_attempt
            set state = 'period_active', current_period = current_period + 1,
                rules_snapshot = case when $5::jsonb is null then rules_snapshot
                  else jsonb_set(rules_snapshot, '{careerSkaters}', $5::jsonb) end,
                period_started_at = $1,
                goal_window_started_at = $2,
                goal_window_ends_at = $3,
                break_started_at = null, updated_at = $1
          where id = $4
        returning *`,
        [
          input.now,
          qualificationRules.type === 'survive_goal_windows' ? input.now : null,
          goalWindowEndsAt,
          attempt.id,
          skaters,
        ],
      );
      result = await loadBonusAttemptDto(client, rows[0]!);
    }
    await client.query('commit');
  } catch (error) {
    await rollbackAndRelease(client);
    throw error;
  }
  client.release();
  if (deferredError !== null) throw deferredError;
  return result!;
}

export async function acknowledgeBonusPreview(
  pool: Pool,
  input: { userId: string; attemptId: string; dismissFuture: boolean; now: Date },
): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  try {
    await lockUser(client, input.userId);
    const attempt = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await lockBonusGameCatalogForRead(client);
    await assertBonusGameAccessibleToUser(client, input.userId, attempt.bonus_game_id);
    if (attempt.status !== 'active') {
      throw new AppError('bonus_attempt_not_active', 'bonus attempt is not active', 409);
    }
    if (input.dismissFuture) {
      await client.query(
        `insert into user_bonus_game_preview_preference
           (user_id, bonus_game_id, dismissed_revision, updated_at)
         values ($1, $2, $3, $4)
         on conflict (user_id, bonus_game_id) do update
           set dismissed_revision = greatest(
                 user_bonus_game_preview_preference.dismissed_revision,
                 excluded.dismissed_revision
               ),
               updated_at = excluded.updated_at`,
        [input.userId, attempt.bonus_game_id, attempt.rules_snapshot.previewRevision, input.now],
      );
    }
    const { rows } = await client.query<BonusGameAttemptRow>(
      `update bonus_game_attempt
          set preview_acknowledged_at = coalesce(preview_acknowledged_at, $1),
              updated_at = $1
        where id = $2
      returning *`,
      [input.now, attempt.id],
    );
    const result = await loadBonusAttemptDto(client, rows[0]!);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function abandonBonusAttempt(
  pool: Pool,
  input: { userId: string; attemptId: string; now: Date },
): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  let deferredError: AppError | null = null;
  let result: BonusGameAttemptDTO | null = null;
  try {
    await lockUser(client, input.userId);
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const owned = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await lockBonusGameCatalogForRead(client);
    await assertBonusGameAccessibleToUser(client, input.userId, owned.bonus_game_id);
    const attempt = await reconcileBonusAttempt(client, owned, input.now);
    if (attempt.status !== 'active') {
      deferredError = new AppError('bonus_attempt_not_active', 'bonus attempt is not active', 409);
    } else {
      if (attempt.state === 'period_active') {
        await closeBonusPeriod(client, attempt, input.now, 'attempt_abandoned');
      }
      const { rows } = await client.query<BonusGameAttemptRow>(
        `update bonus_game_attempt
            set status = 'abandoned', state = 'closed', closed_at = $1,
                period_started_at = null, goal_window_started_at = null,
                goal_window_ends_at = null, break_started_at = null, updated_at = $1
          where id = $2
        returning *`,
        [input.now, attempt.id],
      );
      await settleBonusCareer(client,rows[0]!);
      result = await loadBonusAttemptDto(client, rows[0]!);
    }
    await client.query('commit');
  } catch (error) {
    await rollbackAndRelease(client);
    throw error;
  }
  client.release();
  if (deferredError !== null) throw deferredError;
  return result!;
}

async function fetchAcceptedBonusShot(
  client: PoolClient,
  attemptId: string,
  periodNumber: number,
  shotIndex: number,
): Promise<BonusShotRow | null> {
  const { rows } = await client.query<BonusShotRow>(
    `select period_number, shot_index, server_result, awarded_points, score_details
       from shot_session
      where mode = 'bonus'
        and bonus_game_attempt_id = $1
        and period_number = $2
        and shot_index = $3
      order by id
      limit 1`,
    [attemptId, periodNumber, shotIndex],
  );
  return rows[0] ?? null;
}

interface BonusPeriodShotState {
  count: number;
  lastTapTime: number | null;
  lastShooterTapTime: number | null;
  goalInputs: MarksmanshipSeriesGoal[];
  shotPauses: BonusChallengeShotPause[];
}

async function fetchBonusPeriodShotState(
  client: PoolClient,
  attemptId: string,
  periodNumber: number,
): Promise<BonusPeriodShotState> {
  const { rows } = await client.query<{
    count: number;
    last_tap_time: number | null;
    last_shooter_tap_time: number | null;
    goal_inputs: MarksmanshipSeriesGoal[];
    shot_pauses: BonusChallengeShotPause[];
  }>(
    `select count(*)::int as count,
            (array_agg(
              (input_payload->>'tapTime')::double precision
              order by shot_index desc
            ))[1] as last_tap_time,
            (array_agg(
              (input_payload->>'shooterTapTime')::double precision
              order by shot_index desc
            ))[1] as last_shooter_tap_time,
            coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'tapTime', (input_payload->>'tapTime')::double precision,
                  'shooterTapTime', (input_payload->>'shooterTapTime')::double precision
                ) order by shot_index
              ) filter (where server_result = 'goal'),
              '[]'::jsonb
            ) as goal_inputs,
            coalesce(jsonb_agg(jsonb_build_object(
              'tapTime', (input_payload->>'tapTime')::double precision,
              'flightMs', coalesce((input_payload->>'flightMs')::double precision,
                ($3::double precision / (input_payload->>'puckSpeedPerMs')::double precision))
            ) order by shot_index), '[]'::jsonb) as shot_pauses
       from shot_session
      where mode = 'bonus'
        and bonus_game_attempt_id = $1
        and period_number = $2`,
    [attemptId, periodNumber, PUCK_START.y - GOAL_OPENING.y],
  );
  const row = rows[0]!;
  return {
    count: Number(row.count),
    lastTapTime: row.last_tap_time === null ? null : Number(row.last_tap_time),
    lastShooterTapTime:
      row.last_shooter_tap_time === null ? null : Number(row.last_shooter_tap_time),
    goalInputs: row.goal_inputs.map((goal) => ({
      tapTime: Number(goal.tapTime),
      shooterTapTime: Number(goal.shooterTapTime),
    })),
    shotPauses: row.shot_pauses,
  };
}

function periodRuleForAttempt(attempt: BonusGameAttemptRow): BonusPeriodRule {
  let periods: BonusPeriodRule[];
  try {
    periods = parseBonusPeriodRules(
      attempt.rules_snapshot.periods,
      attempt.rules_snapshot.totalPeriods,
      attempt.rules_snapshot.targetGoals,
    );
  } catch {
    throw new AppError('internal_error', 'invalid bonus attempt rules snapshot', 500);
  }
  const period = periods[attempt.current_period - 1];
  if (period === undefined) {
    throw new AppError('internal_error', 'active bonus period is outside its snapshot', 500);
  }
  return period;
}

function qualificationForAttempt(attempt: BonusGameAttemptRow): BonusQualificationRules {
  return normalizeBonusQualificationRules(attempt.rules_snapshot.qualificationRules, {
    targetGoals: attempt.rules_snapshot.targetGoals,
    shotsLimit: attempt.rules_snapshot.periods.reduce(
      (sum, period) => sum + (period.shotsLimit ?? 0),
      0,
    ),
  });
}

async function activeElapsedMs(
  client: PoolClient,
  attempt: BonusGameAttemptRow,
  now: Date,
): Promise<number> {
  const { rows } = await client.query<{ elapsed_ms: number }>(
    `select coalesce(sum(duration_ms), 0)::int as elapsed_ms
       from bonus_game_period_log
      where attempt_id = $1`,
    [attempt.id],
  );
  const archivedMs = Number(rows[0]?.elapsed_ms ?? 0);
  const currentMs =
    attempt.state === 'period_active' && attempt.period_started_at !== null
      ? Math.max(0, now.getTime() - attempt.period_started_at.getTime())
      : 0;
  return archivedMs + currentMs;
}

function authoritativeShotInput(
  input: SubmitBonusShotInput['input'],
  rule: BonusPeriodRule,
  challengeEnvironment: BonusGameAttemptRow['rules_snapshot']['challengeEnvironment'],
): ShotInput {
  const condition = getBonusChallengeCondition(challengeEnvironment, input.tapTime);
  return {
    tapTime: input.tapTime,
    shooterTapTime: input.shooterTapTime,
    puckSpeedPerMs: challengeEnvironment?.beach
      ? getBeachPuckSpeed(rule.puckSpeedPerMs, condition.puckSpeedMultiplier)
      : rule.puckSpeedPerMs * condition.puckSpeedMultiplier,
    shooterFrequency: rule.shooterFrequency * condition.shooterSpeedMultiplier,
    goalieFrequency: rule.goalieFrequency * condition.goalieSpeedMultiplier,
    goalFrequency: rule.goalFrequency * condition.goalSpeedMultiplier,
  };
}

// Keep bonus play as resilient to browser/main-thread stalls as daily play.
// These are wall-clock freshness bounds, not game-rule constants, so they must
// remain independent of an admin-edited target, quota, period count, or skill.
const BONUS_SHOT_STALE_TOLERANCE_MS = 12_000;
const BONUS_SHOT_FUTURE_TOLERANCE_MS = 2_500;
const BONUS_SHOT_CLOCK_RELATION_TOLERANCE_MS = 100;
const BONUS_SHOT_TIMER_DRIFT_ALLOWANCE_PER_SHOT_MS = 2_000;
function invalidBonusShotTime(): AppError {
  return new AppError(BONUS_SHOT_TIME_INVALID_CODE, 'bonus shot timing is invalid', 400);
}

function assertBonusShotInputClockBase(
  input: unknown,
): asserts input is SubmitBonusShotInput['input'] {
  if (typeof input !== 'object' || input === null) {
    throw invalidBonusShotTime();
  }
  const clocks = input as { tapTime?: unknown; shooterTapTime?: unknown };
  if (
    typeof clocks.tapTime !== 'number' ||
    !Number.isFinite(clocks.tapTime) ||
    clocks.tapTime < 0 ||
    typeof clocks.shooterTapTime !== 'number' ||
    !Number.isFinite(clocks.shooterTapTime) ||
    clocks.shooterTapTime < 0
  ) {
    throw invalidBonusShotTime();
  }
}

function assertBonusShotTimeFresh(
  attempt: BonusGameAttemptRow,
  previousShots: number,
  previousInput: { tapTime: number; shooterTapTime: number } | null,
  input: SubmitBonusShotInput['input'],
  rule: BonusPeriodRule,
  now: Date,
  shotPauses?: readonly BonusChallengeShotPause[],
): void {
  if (attempt.period_started_at === null) {
    throw new AppError('bonus_period_not_ready', 'active bonus period has no start time', 409);
  }

  const elapsedMs = Math.max(0, now.getTime() - attempt.period_started_at.getTime());
  const flightMs = (PUCK_START.y - GOAL_OPENING.y) / rule.puckSpeedPerMs;
  const skater = attempt.rules_snapshot.careerSkaters?.[attempt.current_period];
  if (skater && previousInput && elapsedMs < Math.floor(previousInput.tapTime + flightMs + previousShots * skater.resultMs)) {
    throw invalidBonusShotTime();
  }
  const expectedSceneTime = Math.max(0, elapsedMs - previousShots * (skater?.resultMs ?? BONUS_SHOT_RESULT_PAUSE_MS));
  const expectedShooterTime = expectedSceneTime - (shotPauses
    ? shotPauses.reduce((total, pause) => total + pause.flightMs, 0)
    : previousShots * flightMs);
  const accumulatedTimerDrift = previousShots * BONUS_SHOT_TIMER_DRIFT_ALLOWANCE_PER_SHOT_MS;
  const isNearAuthoritativeClock = (actual: number, expected: number): boolean =>
    actual >= expected - BONUS_SHOT_STALE_TOLERANCE_MS - accumulatedTimerDrift &&
    actual <= expected + BONUS_SHOT_FUTURE_TOLERANCE_MS;

  if (
    !isNearAuthoritativeClock(input.tapTime, expectedSceneTime) ||
    !isNearAuthoritativeClock(input.shooterTapTime, expectedShooterTime)
  ) {
    throw new AppError(BONUS_SHOT_TIME_STALE_CODE, 'bonus shot timing is stale', 409);
  }

  const shooterLag = input.tapTime - input.shooterTapTime;
  const previousShooterLag =
    previousInput === null ? 0 : previousInput.tapTime - previousInput.shooterTapTime;
  const expectedLagIncrease = previousInput === null ? 0 : (shotPauses?.at(-1)?.flightMs ?? flightMs);
  // Validate one rendered flight at a time. Comparing against a theoretical
  // zero-drift total made a harmless few milliseconds per animation accumulate
  // until a later shot was rejected solely because its index was high.
  if (
    Math.abs(shooterLag - previousShooterLag - expectedLagIncrease) >
    BONUS_SHOT_CLOCK_RELATION_TOLERANCE_MS
  ) {
    throw invalidBonusShotTime();
  }
}

export async function submitBonusShot(
  pool: Pool,
  input: SubmitBonusShotInput,
): Promise<SubmitBonusShotResult> {
  assertBonusShotInputClockBase(input.input);
  const client = await begin(pool);
  let deferredError: AppError | null = null;
  let response: SubmitBonusShotResult | null = null;
  try {
    // Read-only preflight keeps unsupported attempts free of account, shot, reward, and audit writes.
    const savedVersion = await fetchOwnedAttemptVersion(client, input.userId, input.attemptId);
    if (!supportsBonusGameScoringVersion(
      Number(savedVersion.game_core_version),
      savedVersion.scoring_version === null ? null : Number(savedVersion.scoring_version),
    )) {
      throw unsupportedBonusGameCoreVersion();
    }

    // Keep the global economy lock order stable: users, currency account, attempt.
    let balances = await lockBonusEconomyBalances(client, input.userId, input.now);
    const owned = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await lockBonusGameCatalogForRead(client);
    await assertBonusGameAccessibleToUser(client, input.userId, owned.bonus_game_id);
    const ownedQualification = qualificationForAttempt(owned);
    if (!supportsBonusGameScoringVersion(
      Number(owned.game_core_version),
      ownedQualification.type === 'points_in_time' ? ownedQualification.scoring.version ?? null : null,
    )) {
      throw unsupportedBonusGameCoreVersion();
    }
    let attempt = owned;
    const isMarksmanship = ownedQualification.type === 'points_in_time';
    const isEndurance = ownedQualification.type === 'survive_goal_windows';
    const isRhythm = ownedQualification.type === 'rhythm_in_time';
    const acceptsLateSettlement = isMarksmanship || isEndurance || isRhythm;
    // Interactive Beach can retry a lost delivery while the period is active.
    // The account/attempt lock makes concurrent copies replay one receipt.
    const canReplayActiveShot = acceptsLateSettlement || Boolean(owned.rules_snapshot.challengeEnvironment?.beach?.interactive);
    const acceptedBeforeReconcile = canReplayActiveShot
      ? await fetchAcceptedBonusShot(client, attempt.id, attempt.current_period, input.claimedShotIndex)
      : null;
    if (acceptedBeforeReconcile !== null) {
      response = {
        serverResult: acceptedBeforeReconcile.server_result,
        awardedPoints: Number(acceptedBeforeReconcile.awarded_points),
        totalPoints: Number(attempt.total_points),
        difficultyCode: acceptedBeforeReconcile.score_details?.difficultyCode ?? null,
        counterDirection: acceptedBeforeReconcile.score_details?.counterDirection ?? false,
        scoreDetails: acceptedBeforeReconcile.score_details,
        attempt: await loadBonusAttemptDto(client, attempt),
        rewardGranted: null,
        balances,
      };
    } else {
      if (!acceptsLateSettlement || (isRhythm && attempt.period_started_at !== null && input.now.getTime() >= attempt.period_started_at.getTime() + attempt.rules_snapshot.periods[0]!.durationMs + BONUS_RHYTHM_SETTLEMENT_GRACE_MS)) {
        attempt = await reconcileBonusAttempt(client, attempt, input.now);
      }

      if (attempt.status !== 'active' || attempt.state !== 'period_active') {
        const acceptedAfterReconcile = !acceptsLateSettlement
          ? await fetchAcceptedBonusShot(
              client,
              attempt.id,
              attempt.current_period,
              input.claimedShotIndex,
            )
          : null;
        if (acceptedAfterReconcile !== null) {
          response = {
            serverResult: acceptedAfterReconcile.server_result,
            awardedPoints: Number(acceptedAfterReconcile.awarded_points),
            totalPoints: Number(attempt.total_points),
            difficultyCode: acceptedAfterReconcile.score_details?.difficultyCode ?? null,
            counterDirection: acceptedAfterReconcile.score_details?.counterDirection ?? false,
            scoreDetails: acceptedAfterReconcile.score_details,
            attempt: await loadBonusAttemptDto(client, attempt),
            rewardGranted: null,
            balances,
          };
        } else if (attempt.status !== 'active') {
          deferredError = new AppError(
            'bonus_attempt_not_active',
            'bonus attempt is not active',
            409,
          );
        } else {
          deferredError = new AppError('bonus_period_not_ready', 'bonus period is not active', 409);
        }
      } else {
        const template = periodRuleForAttempt(attempt);
        const skater = attempt.rules_snapshot.careerSkaters?.[attempt.current_period];
        const rule = skater ? { ...template, shooterFrequency: skater.shooterHz, puckSpeedPerMs: skater.puck } : template;
        const resultMs = skater?.resultMs ?? BONUS_SHOT_RESULT_PAUSE_MS;
        if (attempt.period_started_at === null) {
          throw new AppError('internal_error', 'active bonus period has no start time', 500);
        }
        const periodShotState = await fetchBonusPeriodShotState(
          client,
          attempt.id,
          attempt.current_period,
        );
        const acceptedShotCount = periodShotState.count;
        const expectedShotIndex = acceptedShotCount + 1;
        const authoritativeShotStartedAt = new Date(
          attempt.period_started_at.getTime() +
            input.input.tapTime +
            acceptedShotCount * resultMs,
        );
        const periodEndsAt = new Date(attempt.period_started_at.getTime() + rule.durationMs);
        const enduranceDeadlineExceeded =
          isEndurance &&
          (attempt.goal_window_ends_at === null ||
            authoritativeShotStartedAt > attempt.goal_window_ends_at ||
            authoritativeShotStartedAt > periodEndsAt);
        if (
          ((isMarksmanship || isRhythm) && authoritativeShotStartedAt > periodEndsAt) ||
          enduranceDeadlineExceeded
        ) {
          attempt = await reconcileBonusAttempt(client, attempt, input.now);
          deferredError = new AppError('bonus_period_not_ready', 'bonus period is not active', 409);
        } else if (input.claimedShotIndex !== expectedShotIndex) {
          deferredError = new AppError(
            'bonus_shot_index_mismatch',
            `bonus shot index mismatch: expected ${expectedShotIndex}`,
            409,
          );
        } else if (rule.shotsLimit !== null && acceptedShotCount >= rule.shotsLimit) {
          deferredError = new AppError(
            'bonus_period_not_ready',
            'bonus period shot quota is exhausted',
            409,
          );
        } else {
          const cyberRules=attempt.rules_snapshot.challengeEnvironment?.cyberpunk;
          if(cyberRules && (attempt.rules_snapshot.slug!=='challenge-cyberpunk-yard' || Number(attempt.game_core_version)<76)) throw new Error('invalid cyberpunk snapshot version');
          const panelEvents=cyberRules?await loadCyberpunkPanelEvents(client,attempt.id,attempt.current_period):[];
          if(panelEvents.length && input.input.tapTime<panelEvents.at(-1)!.tapTime) throw new AppError('bonus_shot_time_stale','shot predates panel',409);
          const cleanupEvents = attempt.rules_snapshot.challengeEnvironment?.beach?.interactive
            ? await loadBeachCleanupEvents(client, attempt.id, attempt.current_period) : [];
          if (cleanupEvents.length && input.input.tapTime < cleanupEvents.at(-1)!.tapTime) {
            throw new AppError('bonus_shot_time_stale', 'shot predates accepted cleanup', 409);
          }
          const previousInput =
            periodShotState.lastTapTime === null || periodShotState.lastShooterTapTime === null
              ? null
              : {
                  tapTime: periodShotState.lastTapTime,
                  shooterTapTime: periodShotState.lastShooterTapTime,
                };
          const effectiveEnvironment=cyberpunkEnvironmentForHistory(attempt.rules_snapshot.challengeEnvironment??{},periodShotState.shotPauses);
          const challengeCondition = getBonusChallengeCondition(
            effectiveEnvironment,
            input.input.tapTime,
          );
          const skiRules=attempt.rules_snapshot.challengeEnvironment?.ski;
          assertVersionedSkiEnvironment(attempt.rules_snapshot.challengeEnvironment,attempt.rules_snapshot.slug,Number(attempt.game_core_version));
          const skiSampler=skiRules?createSkiAttemptSampler(skiRules,{goal:rule.goalFrequency,goalie:rule.goalieFrequency,player:rule.shooterFrequency}):null;

          if (!challengeCondition.canShoot) {
            deferredError = new AppError(
              'bonus_shot_time_invalid',
              'bonus shot is blocked by the challenge environment',
              409,
            );
          } else {
          const shotInput = authoritativeShotInput(
            input.input,
            rule,
            attempt.rules_snapshot.challengeEnvironment,
          );
          const useMotionClock = isRhythm || (Number(attempt.game_core_version) >= 71 &&
            attempt.rules_snapshot.challengeEnvironment !== null &&
            attempt.rules_snapshot.challengeEnvironment !== undefined);
          const effectiveRule = {
            ...rule,
            puckSpeedPerMs: shotInput.puckSpeedPerMs ?? rule.puckSpeedPerMs,
            shooterFrequency: shotInput.shooterFrequency ?? rule.shooterFrequency,
          };
          assertBonusShotTimeFresh(
            attempt,
            acceptedShotCount,
            previousInput,
            input.input,
            effectiveRule,
            input.now,
            useMotionClock ? periodShotState.shotPauses : undefined,
          );
          if(skiSampler && !skiSampler.player(input.input.tapTime,periodShotState.shotPauses).canShoot) {
            throw new AppError('bonus_shot_time_invalid','bonus shot is blocked by ski rest or slip',409);
          }
          // Check wall-clock bounds before integrating a client-supplied elapsed time.
          if (skater) {
            const flight = (PUCK_START.y - GOAL_OPENING.y) / skater.puck;
            const shooterMs = Math.max(0, input.input.tapTime - acceptedShotCount * flight);
            if ((previousInput && input.input.tapTime + 1 < previousInput.tapTime + flight) ||
                Math.abs(input.input.shooterTapTime - shooterMs) > BONUS_SHOT_CLOCK_RELATION_TOLERANCE_MS)
              throw invalidBonusShotTime();
            const motion = classicMotion(skater, shooterMs);
            if (!motion.canShoot)
              throw new AppError(BONUS_SHOT_TIME_INVALID_CODE, 'Хоккеист восстанавливается.', 409);
            shotInput.shooterTapTime = shooterMs;
            shotInput.shooterMotionTime = motion.motion;
          } else if (useMotionClock) {
            shotInput.shooterMotionTime = getBonusChallengeShooterMotionTime(
              attempt.rules_snapshot.challengeEnvironment ?? {}, input.input.tapTime,
              rule.shooterFrequency, periodShotState.shotPauses);
            if (attempt.rules_snapshot.challengeEnvironment?.beach?.interactive) {
              shotInput.shooterMotionTime = beachWindMotion(attempt.rules_snapshot.challengeEnvironment,
                input.input.tapTime, rule.shooterFrequency, periodShotState.shotPauses,
                attempt.rules_snapshot.challengeEnvironment.beach.interactive.wind);
            }
            if(cyberRules) shotInput.shooterMotionTime=cyberpunkShooterMotion(effectiveEnvironment,input.input.tapTime,rule.shooterFrequency,periodShotState.shotPauses);
            if(skiSampler) shotInput.shooterMotionTime=skiSampler.player(input.input.tapTime,periodShotState.shotPauses).clock;
            shotInput.shooterFrequency = rule.shooterFrequency;
          }
          const shotSeed = deriveShotSeed(
            attempt.attempt_seed,
            attempt.current_period,
            expectedShotIndex,
          );
          const goalie = buildBonusGoalieConfig(
            attempt.rules_snapshot.slug,
            attempt.rules_snapshot.title,
            rule,
          );
          const qualificationRules = qualificationForAttempt(attempt);
          const stickEffects = bonusShotEffects(Number(attempt.game_core_version), skater);
          const classification =
            qualificationRules.type === 'points_in_time'
              ? classifyMarksmanshipShot({
                  shotInput,
                  stickEffects,
                  goalie,
                  seed: shotSeed,
                  shotIndex: expectedShotIndex,
                  phaseOffsets: getSessionPhaseOffsets(attempt.attempt_seed),
                  earliestTapTime:
                    cyberRules ? cyberpunkEarliestTap(periodShotState.shotPauses) : previousInput === null
                      ? 0
                      : previousInput.tapTime +
                        (PUCK_START.y - GOAL_OPENING.y) / rule.puckSpeedPerMs,
                  shooterMotionAt: skater
                    ? time => classicMotion(skater, Math.max(0, time - shotInput.tapTime + shotInput.shooterTapTime!)).motion
                    : cyberRules?time=>cyberpunkShooterMotion(effectiveEnvironment,time,rule.shooterFrequency,periodShotState.shotPauses):undefined,
                  courtCrossings:cyberRules?(shot)=>cyberpunkCrossings(shot,cyberRules,panelEvents,getSessionPhaseOffsets(attempt.attempt_seed)):undefined,
                  scoring: qualificationRules.scoring,
                  previousGoals: periodShotState.goalInputs,
                })
              : null;
          const cyberShot=cyberRules?resolveCyberpunkCourtShot(shotInput,goalie,shotSeed,expectedShotIndex,cyberRules,panelEvents,getSessionPhaseOffsets(attempt.attempt_seed)):null;
          const beachShot = cyberShot ?? resolveVersionedBeachShot({
            input: shotInput, goalie, seed: shotSeed, shotIndex: expectedShotIndex,
            environment: attempt.rules_snapshot.challengeEnvironment,
            slug: attempt.rules_snapshot.slug, coreVersion: Number(attempt.game_core_version),
            phaseOffsets: getSessionPhaseOffsets(attempt.attempt_seed),
            cleanupEvents,
          });
          const serverResult = (skiRules ? resolveSkiCourtShot(shotInput,goalie,shotSeed,expectedShotIndex,skiRules,periodShotState.shotPauses).type : null) ?? beachShot?.result.type ??
            classification?.result.type ??
            resolvePerspectiveCourtShot(
              shotInput,
              goalie,
              shotSeed,
              expectedShotIndex,
              stickEffects,
              getSessionPhaseOffsets(attempt.attempt_seed),
            ).type;
          const rhythmShots = isRhythm ? [...(attempt.rhythm_shots ?? []), {
            travel: (shotInput.shooterMotionTime ?? input.input.shooterTapTime) * rule.shooterFrequency * 2 / 1000,
            boardContacts: countRhythmBoardContacts(shotInput.shooterMotionTime ?? input.input.shooterTapTime,rule.shooterFrequency,getSessionPhaseOffsets(attempt.attempt_seed).shooter),
            goal: serverResult === 'goal',
          }] : [];
          const rhythm = qualificationRules.type === 'rhythm_in_time' ? projectRhythm({shots:rhythmShots,travel:rhythmShots.at(-1)!.travel,minimumSeries:qualificationRules.minimumSeries,breakOnMiss:qualificationRules.breakOnMiss??false,...(qualificationRules.boardContactLimit ? {boardContactLimit:qualificationRules.boardContactLimit,currentBoardContacts:rhythmShots.at(-1)!.boardContacts} : {})}) : null;
          const awardedPoints = rhythm ? rhythm.score - Number(attempt.total_points) : classification?.awardedPoints ?? 0;
          const scoreDetails = classification !== null && qualificationRules.type === 'points_in_time'
            ? toMarksmanshipScoreDetails(classification, qualificationRules.scoring)
            : null;

          if (input.claimedResult !== serverResult) {
            await appendEvent(
              client,
              input.userId,
              'shot_mismatch',
              {
                mode: 'bonus',
                bonus_game_attempt_id: attempt.id,
                period_number: attempt.current_period,
                shot_index: expectedShotIndex,
                claimed_result: input.claimedResult,
                server_result: serverResult,
              },
              input.now,
            );
            deferredError = new AppError(
              'bonus_shot_result_mismatch',
              'bonus shot result mismatch',
              409,
            );
          } else {
            await client.query(
              `insert into shot_session
                 (user_id, mode, bonus_game_attempt_id, period_number, shot_index,
                  seed, input_payload, server_result, game_core_version,
                  awarded_points, score_details, created_at)
               values ($1, 'bonus', $2, $3, $4,
                       $5, $6::jsonb, $7, $8, $9, $10::jsonb, $11)`,
              [
                input.userId,
                attempt.id,
                attempt.current_period,
                expectedShotIndex,
                shotSeed,
                JSON.stringify(beachShot ? { ...shotInput, flightMs: beachShot.flight.durationMs,
                  blockedByWater: beachShot.blockedByWater } : shotInput),
                serverResult,
                attempt.game_core_version,
                awardedPoints,
                scoreDetails === null ? null : JSON.stringify(scoreDetails),
                input.now,
              ],
            );
            const nextStreak = advanceGoalStreak(
              {
                current: Number(attempt.current_goal_streak),
                best: Number(attempt.best_goal_streak),
              },
              serverResult,
            );
            const updated = await client.query<BonusGameAttemptRow>(
              `update bonus_game_attempt
                  set shots_taken = shots_taken + 1,
                      goals = goals + $2,
                      total_points = total_points + $3,
                      current_goal_streak = $4,
                      best_goal_streak = $5,
                      updated_at = $6,
                      rhythm_shots = coalesce($7::jsonb, rhythm_shots)
                where id = $1
                returning *`,
              [
                attempt.id,
                serverResult === 'goal' ? 1 : 0,
                awardedPoints,
                rhythm?.currentSeries ?? nextStreak.current,
                rhythm ? Math.max(0,...rhythm.series) : nextStreak.best,
                input.now,
                rhythm ? JSON.stringify(rhythmShots) : null,
              ],
            );
            attempt = updated.rows[0]!;

            let rewardGranted: BonusRewardSnapshot | null = null;
            if (isEndurance && serverResult === 'goal') {
              if (qualificationRules.type !== 'survive_goal_windows') {
                throw new AppError('internal_error', 'invalid endurance rules snapshot', 500);
              }
              const flightMs = (PUCK_START.y - GOAL_OPENING.y) / rule.puckSpeedPerMs;
              const nextWindow = nextEnduranceGoalWindow({
                shotStartedAt: authoritativeShotStartedAt,
                flightMs,
                resultMs,
                goalWindowMs: qualificationRules.goalWindowMs,
              });
              const windowUpdate = await client.query<BonusGameAttemptRow>(
                `update bonus_game_attempt
                    set goal_window_started_at = $2,
                        goal_window_ends_at = $3,
                        updated_at = $4
                  where id = $1
                  returning *`,
                [attempt.id, nextWindow.startsAt, nextWindow.endsAt, input.now],
              );
              attempt = windowUpdate.rows[0]!;
              attempt = await reconcileBonusAttempt(client, attempt, input.now);
              balances = await lockBonusEconomyBalances(client, input.userId, input.now);
            } else if (isEndurance) {
              const pausedWindow = attempt.goal_window_ends_at === null
                ? null
                : pauseEnduranceGoalWindow({
                    goalWindowEndsAt: attempt.goal_window_ends_at,
                    resultMs,
                    shotStartedAt: authoritativeShotStartedAt,
                    flightMs: (PUCK_START.y - GOAL_OPENING.y) / rule.puckSpeedPerMs,
                  });
              if (pausedWindow !== null) {
                const windowUpdate = await client.query<BonusGameAttemptRow>(
                  `update bonus_game_attempt
                      set goal_window_started_at = $2, goal_window_ends_at = $3, updated_at = $4
                    where id = $1 returning *`,
                  [attempt.id, pausedWindow.startsAt, pausedWindow.endsAt, input.now],
                );
                attempt = windowUpdate.rows[0]!;
              }
              attempt = await reconcileBonusAttempt(client, attempt, input.now);
              balances = await lockBonusEconomyBalances(client, input.userId, input.now);
            } else if (!isEndurance) {
              const recordElapsedMs = await activeElapsedMs(client, attempt, (isMarksmanship || isRhythm) ? authoritativeShotStartedAt : input.now);
              const qualification = evaluateBonusQualification(qualificationRules, {
                goals: Number(attempt.goals),
                shotsTaken: Number(attempt.shots_taken),
                bestGoalStreak: Number(attempt.best_goal_streak),
                activeElapsedMs: await activeElapsedMs(
                  client,
                  attempt,
                  (isMarksmanship || isRhythm) ? authoritativeShotStartedAt : input.now,
                ),
                totalPoints: Number(attempt.total_points),
              });
              if (qualification.passed) {
                await closeBonusPeriod(client, attempt, input.now, 'target_reached');
                const reward = await grantFirstClearReward(client, {
                  userId: input.userId,
                  gameId: attempt.bonus_game_id,
                  attemptId: attempt.id,
                  reward: attempt.reward_snapshot,
                  challengeLevel: attempt.rules_snapshot.challengeLevel ?? null,
                  now: input.now,
                });
                balances = reward.balances;
                rewardGranted = reward.granted ? attempt.reward_snapshot : null;
                const completed = await client.query<BonusGameAttemptRow>(
                  `update bonus_game_attempt
                    set status = 'completed', state = 'closed', closed_at = $1,
                        period_started_at = null, goal_window_started_at = null,
                        goal_window_ends_at = null, break_started_at = null, updated_at = $1
                  where id = $2
                  returning *`,
                  [input.now, attempt.id],
                );
                attempt = completed.rows[0]!;
                await settleBonusRecord(client, attempt, recordElapsedMs, input.now);
                await settleBonusCareer(client,attempt);
                balances = await lockBonusEconomyBalances(client, input.userId, input.now);
              } else if (
                isMarksmanship || isRhythm ||
                (rule.shotsLimit !== null && expectedShotIndex >= rule.shotsLimit)
              ) {
                attempt = await reconcileBonusAttempt(client, attempt, input.now);
              }
            }

            response = {
              serverResult,
              awardedPoints,
              totalPoints: Number(attempt.total_points),
              difficultyCode: scoreDetails?.difficultyCode ?? null,
              counterDirection: scoreDetails?.counterDirection ?? false,
              scoreDetails,
              attempt: await loadBonusAttemptDto(client, attempt),
              rewardGranted,
              balances,
            };
          }
          }
        }
      }
    }

    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  if (deferredError !== null) throw deferredError;
  return response!;
}

export async function loadBeachCleanupEvents(client: PoolClient, attemptId: string, period: number): Promise<BeachCleanupEvent[]> {
  const { rows } = await client.query<{ id: string; puddle_id: string; tap_time: number }>(
    'select id, puddle_id, tap_time from bonus_beach_cleanup_event where attempt_id = $1 and period_number = $2 order by tap_time, id',
    [attemptId, period]);
  return rows.map(row => ({ id: row.id, puddleId: row.puddle_id, tapTime: Number(row.tap_time) }));
}

export async function cleanupBeachPuddle(pool: Pool, input: {
  userId: string; attemptId: string; eventId: string; period: number; puddleId: string;
  tapTime: number; expectedShots: number; expectedCleanups: number; now: Date;
}): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  try {
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const owned = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await assertBonusGameAccessibleToUser(client, input.userId, owned.bonus_game_id);
    const events = await loadBeachCleanupEvents(client, owned.id, input.period);
    const existing = events.find(event => event.id === input.eventId);
    if (existing) {
      if (existing.puddleId !== input.puddleId || existing.tapTime !== input.tapTime) throw new AppError('bad_request', 'cleanup retry differs', 400);
      const result = await loadBonusAttemptDto(client, owned);
      await client.query('commit'); return result;
    }
    const attempt = await reconcileBonusAttempt(client, owned, input.now);
    const environment = attempt.rules_snapshot.challengeEnvironment;
    if (attempt.status !== 'active' || attempt.state !== 'period_active' || attempt.current_period !== input.period || !attempt.period_started_at) {
      throw new AppError('bonus_period_not_ready', 'period is not active', 409);
    }
    if (attempt.rules_snapshot.slug !== 'challenge-beach' || !environment?.beach?.interactive || Number(attempt.game_core_version) < 74) {
      throw new AppError('bad_request', 'cleanup is unavailable for this attempt', 400);
    }
    const shots = await fetchBonusPeriodShotState(client, attempt.id, input.period);
    if (shots.count !== input.expectedShots || events.length !== input.expectedCleanups || events.length >= 1000) {
      throw new AppError('bonus_shot_index_mismatch', 'scene history changed', 409);
    }
    const elapsed = input.now.getTime() - attempt.period_started_at.getTime() - shots.count * BONUS_SHOT_RESULT_PAUSE_MS;
    const lastPause = shots.shotPauses.at(-1);
    if (!Number.isFinite(input.tapTime) || input.tapTime < 0 || input.tapTime > elapsed + BONUS_SHOT_FUTURE_TOLERANCE_MS ||
      input.tapTime < elapsed - BONUS_SHOT_STALE_TOLERANCE_MS - shots.count * BONUS_SHOT_TIMER_DRIFT_ALLOWANCE_PER_SHOT_MS ||
      (lastPause && input.tapTime < lastPause.tapTime + lastPause.flightMs) ||
      (events.length && input.tapTime < events.at(-1)!.tapTime + 180)) {
      throw new AppError('bonus_shot_time_stale', 'cleanup timing is stale', 409);
    }
    // Clearing water is allowed during rest/stumbles; only shooting is blocked.
    if (!sampleBeachPuddles(beachCleanupRules(environment.beach.puddles, events, input.tapTime), input.tapTime)
        .some(puddle => puddle.id === input.puddleId && puddle.active)) {
      throw new AppError('bonus_shot_time_invalid', 'puddle is unavailable', 409);
    }
    const inserted = await client.query(
      'insert into bonus_beach_cleanup_event(id, attempt_id, period_number, puddle_id, tap_time, created_at) values ($1,$2,$3,$4,$5,$6) on conflict (id) do nothing returning id',
      [input.eventId, attempt.id, input.period, input.puddleId, input.tapTime, input.now]);
    if (!inserted.rowCount) throw new AppError('bad_request', 'cleanup id is already used', 400);
    const result = await loadBonusAttemptDto(client, attempt);
    await client.query('commit'); return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined); throw error;
  } finally { client.release(); }
}

async function loadCyberpunkPanelEvents(client:PoolClient,attemptId:string,period:number):Promise<(CyberpunkPanelEvent & {expectedShots:number;expectedPanels:number})[]> {
 const {rows}=await client.query('select id,strip_event_id,tap_time,expected_shots,expected_panels from bonus_cyberpunk_panel_event where attempt_id=$1 and period_number=$2 order by tap_time,id',[attemptId,period]);
 return rows.map(row=>({id:row.id,eventId:row.strip_event_id,tapTime:Number(row.tap_time),expectedShots:Number(row.expected_shots),expectedPanels:Number(row.expected_panels)}));
}
export async function tapCyberpunkPanel(pool: Pool, input: {
  userId: string; attemptId: string; eventId: string; period: number; stripEventId: string;
  tapTime: number; expectedShots: number; expectedPanels: number; now: Date;
}): Promise<BonusGameAttemptDTO> {
  const client = await begin(pool);
  try {
    await lockBonusEconomyBalances(client, input.userId, input.now);
    const owned = await fetchOwnedAttempt(client, input.userId, input.attemptId);
    await assertBonusGameAccessibleToUser(client, input.userId, owned.bonus_game_id);
    const events = await loadCyberpunkPanelEvents(client, owned.id, input.period);
    const existing = events.find(event => event.id === input.eventId);
    if (existing) {
      if (existing.eventId !== input.stripEventId || existing.tapTime !== input.tapTime || existing.expectedShots !== input.expectedShots || existing.expectedPanels !== input.expectedPanels) throw new AppError('bad_request', 'cleanup retry differs', 400);
      const result = await loadBonusAttemptDto(client, owned);
      await client.query('commit'); return result;
    }
    const attempt = await reconcileBonusAttempt(client, owned, input.now);
    const environment = attempt.rules_snapshot.challengeEnvironment;
    if (attempt.status !== 'active' || attempt.state !== 'period_active' || attempt.current_period !== input.period || !attempt.period_started_at) {
      throw new AppError('bonus_period_not_ready', 'period is not active', 409);
    }
    if (attempt.rules_snapshot.slug !== 'challenge-cyberpunk-yard' || !environment?.cyberpunk || Number(attempt.game_core_version) < 76) {
      throw new AppError('bad_request', 'cleanup is unavailable for this attempt', 400);
    }
    const shots = await fetchBonusPeriodShotState(client, attempt.id, input.period);
    if (shots.count !== input.expectedShots || events.length !== input.expectedPanels || events.length >= 1000) {
      throw new AppError('bonus_shot_index_mismatch', 'scene history changed', 409);
    }
    const elapsed = input.now.getTime() - attempt.period_started_at.getTime() - shots.count * BONUS_SHOT_RESULT_PAUSE_MS;
    const lastPause = shots.shotPauses.at(-1);
    if (!Number.isFinite(input.tapTime) || input.tapTime < 0 || input.tapTime > elapsed + BONUS_SHOT_FUTURE_TOLERANCE_MS ||
      input.tapTime < elapsed - BONUS_SHOT_STALE_TOLERANCE_MS - shots.count * BONUS_SHOT_TIMER_DRIFT_ALLOWANCE_PER_SHOT_MS ||
      (lastPause && input.tapTime < lastPause.tapTime + lastPause.flightMs) ||
      (events.length && input.tapTime < events.at(-1)!.tapTime + 180)) {
      throw new AppError('bonus_shot_time_stale', 'cleanup timing is stale', 409);
    }
    // Clearing water is allowed during rest/stumbles; only shooting is blocked.
    const scene=sampleCyberpunkEnvironment(environment.cyberpunk!,input.tapTime,events);
    if(scene.activeStrip?.id!==input.stripEventId) throw new AppError('bonus_shot_time_invalid','magnetic event unavailable',409);
    const inserted = await client.query(
      'insert into bonus_cyberpunk_panel_event(id, attempt_id, period_number, strip_event_id, tap_time, created_at, expected_shots, expected_panels) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing returning id',
      [input.eventId, attempt.id, input.period, input.stripEventId, input.tapTime, input.now,input.expectedShots,input.expectedPanels]);
    if (!inserted.rowCount) throw new AppError('bad_request', 'cleanup id is already used', 400);
    const result = await loadBonusAttemptDto(client, attempt);
    await client.query('commit'); return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined); throw error;
  } finally { client.release(); }
}
