import { readAim } from '../../profile/aim.js';
import { officialShot } from '@hockey/game-core';
import {classicTeam,classicCondition,classicKeeperTime,classicMotion,classicRhythmPosition,classicShot,classicSkater,classicStick} from '@hockey/game-core';
import { assertShotVersion } from '../../progression/coreVersion.js';
import {equipmentSnapshot} from '../../progression/economy.js';
import { announcedFunds, forecast, previewTables } from './funds.js';
import { duelPair } from '../../progression/comparison.js';
import { equipmentTier, projectKit, projectTeam } from '../../progression/classic.js';
import type { ClassicTeam, DuelTotals } from '@hockey/game-core';
import { readCareerReceipt, recordCareerActivity } from '../../progression/career.js';
import { movementFor, projectPeriodStock, spendCareerWear, spendMatchStick, spendTournamentKeeper, type PeriodSpend, type WearPlan } from '../../progression/wear.js';
import { matchOptions, matchPlan } from '../../progression/preferences.js';
import { createGameplayRequestTiming, type GameplayRequestTiming } from '../requestTiming.js';
import { randomInt } from 'node:crypto';
import { selectedHomeArenaArtwork, selectedUniformSprites } from '../../cosmetics/appearance.js';
import { sniperBreakdown, type SniperCategory } from './sniperBreakdown.js';
import { createRhythmMovementSampler, projectRhythm, compareRhythmSeries } from '@hockey/game-core';
import { projectMarathon, restoreScoredSceneClocks, compareScoredDuel, type MarathonProjection, type MarathonWindowMs } from './scoredFormats.js';
import type { PersistedFight } from './fight/service.js';
import { getParticipantClock, getEffectivePeriodStart, elapsedResultPauseMs } from './clock.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pairAvailability } from './pairAvailability.js';
import { lockRatingLifecycle, nextRatingMonthBoundary } from './ratingLock.js';
import { warmRhythmHistory } from './rhythmHistory.js';
import { REWARD_AMOUNT_LIMIT } from './rewardRules.js';
import {
  ordinaryDuelReward,
  ordinaryRewardSettingsSchema,
  type OrdinaryRewardSettings,
} from './ordinaryReward.js';
import {
  assertDuelCapacity,
  assertOutgoingInviteCapacity,
  duelCapacities,
  duelCapacity,
  duelLimitUsage,
  reserveDuelCapacity,
} from './admission.js';
import {
  DEFAULT_DUEL_INVENTORY_TIMING,
  GAME_CORE_VERSION,
  DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  classifyMarksmanshipShot,
  parseMarksmanshipScoringRules,
  GOAL_OPENING,
  PUCK_START,
  type MarksmanshipScoringRules,
  SHOOTER_AMPLITUDE,
  STICK_NEUTRAL,
  getGoalie,
  getTimedDuelPlayerCondition,
  type DuelTimedSpeedStage,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
  type DailyPeriodSpeedPreset,
  type DuelInventoryItemSnapshot,
  type DuelInventoryLoadoutSnapshot,
  type DuelInventoryResourceUnit,
  type DuelInventoryTiming,
  type StickEffects,
} from '@hockey/game-core';
import { assertAdminUser } from '../../chat/channel.js';
import { invalidateUnreadCache } from '../../chat/cache.js';
import { publishChatRead, publishMessageNew } from '../../chat/events.js';
import { findOrCreateDM, markChatAsRead, sendMessage } from '../../chat/service.js';
import { evaluateDuelSettledAchievements } from '../../achievements/engine.js';
import { enqueueDuelShotProgress, startDuelShotProgressWorker } from './shotProgress.js';
import { AppError } from '../../plugins/errors.js';
import { assertFullAmateurAccess } from '../../profile/amateurAccess.js';
import { enqueueDuelPush } from '../../push/duel.js';
import { appendEvent } from '../eventLog.js';
import { getGameSettings } from '../gameSettings.js';
import {
  assertSafeSegmentStart,
  assertTournamentGameplayAllowed,
  getTournamentGameplayLockState,
  getTournamentGameplayLockStates,
  getActiveClassicTournamentLock,
  throwGameplayLock,
  getSafeSegmentStartLockFromState,
  lockUserGameplay,
  GAMEPLAY_RECOVERY_MS,
  toGameplayLockDto,
  type GameplayLockDTO,
  type GameplayLockState,
} from '../gameplayLocks.js';
import { deriveAmateurDuelSeed, deriveShotSeed } from '../seed.js';
import { resolveDuelVenue } from '../../arenas/service.js';
import type { ArenaSnapshot, MatchmakingVenuePolicy } from '../../arenas/types.js';
import {
  getDuelSettlementPolicy,
  releasePendingTournamentPeriodReservation,
  releaseRemainingDuelInventoryReserve,
  type AmateurDuelSource,
} from './lifecycle.js';
import type { TournamentDuelTemplateSnapshot } from './tournamentTemplateSnapshot.js';
import {
  getPendingMonthlyRatingCongratulations,
  acknowledgeMonthlyRatingCongratulations,
} from './monthlyRewards.js';
import { settleTournamentSegmentForDuel } from '../../tournament/fixtureLifecycle.js';
import { lockTournament } from '../../tournament/locks.js';
import { resolveTournamentDuelResult } from '../../tournament/playoffScheduling.js';
import { publishTournamentFixtureProgress } from '../../tournament/realtimeProgress.js';
import {
  hasActiveTournamentAttemptForDuel,
  markTournamentAttemptActive,
  mirrorTournamentAttemptReady,
  reconcileTournamentAttemptForDuel,
} from '../../tournament/fixtureAttempts.js';
import {
  adjustTournamentPeriodReservation,
  TOURNAMENT_PERIOD_LOADOUT_LIFECYCLE_VERSION,
  usesTournamentPeriodLoadoutLifecycle,
} from './periodLoadout.js';
import { assertNotPlayoffOpponents, getBlockedPlayoffOpponentIds } from './playoffOpponentLock.js';
import {
  mergeEquipmentSelection,
  equipmentSelectionChanged,
  type EquipmentSelection,
} from '../equipmentSelection.js';
import {
  DEFAULT_DUEL_REWARD_RULES,
  duelRewardRulesSchema,
  parseDuelRewardRules,
  storedDuelRewardRulesSchema,
  duelRewardStorageCompatible,
  selectDuelRewardCategory,
  type DuelRewardRules,
} from './rewardRules.js';

type MatchStatus = 'invited' | 'ready_check' | 'active' | 'settled' | 'cancelled' | 'expired';

async function duelLockDto(
  client: PoolClient,
  userId: string,
  now: Date,
  maxSegmentDurationMs?: number,
): Promise<GameplayLockDTO | null> {
  const lock = await getTournamentGameplayLockState(client, userId, now);
  return toDuelLockDto(maxSegmentDurationMs === undefined
    ? lock
    : getSafeSegmentStartLockFromState(lock, now, maxSegmentDurationMs));
}

function toDuelLockDto(lock: GameplayLockState): GameplayLockDTO | null {
  return toGameplayLockDto(lock);
}

function duelAdmissionDurationMs(rules: DuelRulesSnapshot): number {
  return rules.readyDurationMs + getDuelPeriodRule(rules, 1).durationMs;
}

async function duelFormatLocks(
  client: PoolClient,
  userId: string,
  now: Date,
): Promise<Partial<Record<DuelKind, GameplayLockDTO | null>>> {
  const templates = await fetchMatchmakingTemplates(
    client,
    ['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'],
    now,
    false,
  );
  const settings = await getGameSettings(client);
  const locks: Partial<Record<DuelKind, GameplayLockDTO | null>> = {};
  for (const template of templates) {
    locks[template.duel_kind] = await duelLockDto(
      client,
      userId,
      now,
      duelAdmissionDurationMs(makeRulesSnapshot(template, settings)),
    );
  }
  return locks;
}

async function lockDuelPlayers(client: PoolClient, userIds: string[]): Promise<void> {
  // Acceptance and monthly settlement take this gate before player locks.
  // A shot/fight must not hold a player while waiting for the same gate.
  await lockRatingLifecycle(client);
  for (const userId of [...new Set(userIds)].sort()) await lockUserGameplay(client, userId);
}

async function lockMatchGameplay(client: PoolClient, matchId: string): Promise<void> {
  // Read immutable participants before taking the rating gate, then gameplay and match locks.
  const { rows } = await client.query<{ challenger_user_id: string; opponent_user_id: string }>(
    "select challenger_user_id, opponent_user_id from amateur_duel_match where id = $1 and source <> 'tournament'",
    [matchId],
  );
  if (rows[0])
    await lockDuelPlayers(client, [rows[0].challenger_user_id, rows[0].opponent_user_id]);
}

async function assertOrdinaryDuelStart(
  client: PoolClient,
  userIds: string[],
  rules: DuelRulesSnapshot,
  now: Date,
): Promise<void> {
  const locks = await getTournamentGameplayLockStates(client, userIds, now);
  for (const userId of userIds) {
    const lock = getSafeSegmentStartLockFromState(locks.get(userId)!, now, duelAdmissionDurationMs(rules));
    if (lock.blocked) throwGameplayLock(lock);
  }
}

async function cancelLockedMatchmakingTicket(client: PoolClient, userId: string): Promise<void> {
  await client.query(
    "update amateur_duel_matchmaking_ticket set status = 'cancelled', updated_at = now() where user_id = $1 and status = 'queued'",
    [userId],
  );
}
type ParticipantState =
  | 'invited'
  | 'loadout_pending'
  | 'ready'
  | 'accepted'
  | 'period_active'
  | 'break_active'
  | 'completed'
  | 'forfeit';
type ParticipantSide = 'challenger' | 'opponent';
type DuelDifficulty = 'easy' | 'medium' | 'hard';
type DuelVariant = 'classic' | 'time_attack';
type DuelKind = 'express' | 'express_plus' | 'classic' | 'sniper' | 'marathon' | 'rhythm';

function isExpressOrMix(kind: DuelKind) {
  return kind === 'express' || kind === 'express_plus';
}

function usesCareerShot(rules: DuelRulesSnapshot) {
  return rules.duelKind === 'classic' || isExpressOrMix(rules.duelKind) || rules.duelKind === 'marathon' ||
    (rules.duelKind === 'rhythm' && rules.rhythmVersion === 4) ||
    (rules.duelKind === 'sniper' && rules.sniperScoring?.version === 6);
}

// Share shot physics without routing tournament inventory through ordinary duel settlement.
function shotPlan(p: DuelParticipantRow) {
  return p.career_plan ?? p.tournament_keeper;
}

type DuelPeriodMode = 'quota' | 'time_attack';
type DuelOutcome = 'challenger_win' | 'opponent_win' | 'draw' | 'double_loss';
type DuelShotResult = 'goal' | 'save' | 'miss';
type InventoryKind = 'stick' | 'skates' | 'nutrition';

const TAP_TIME_FUTURE_TOLERANCE_MS = 2500;
const TAP_TIME_STALE_TOLERANCE_MS = 12_000;
const TAP_TIME_PAUSE_ALLOWANCE_PER_SHOT_MS = 2_000;
const MATCHMAKING_TIMEOUT_MS = 120_000;
const MAX_OPEN_DUEL_SLOTS = 2;
const DUEL_INTERMISSION_CONTINUE_GRACE_MS = 5 * 60_000;

const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });
const duelKindSchema = z.enum(['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm']);
const matchmakingVenuePolicySchema = z.enum([
  'neutral_default',
  'random_participant_home',
  'random_unselected',
]);
const duelInventoryResourceUnitSchema = z.enum(['period', 'shot', 'distance', 'energy_ms']);

const periodPresetSchema = z.object({
  periodNumber: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  goalFrequency: z.number().min(0.1).max(3),
  goalieFrequency: z.number().min(0.1).max(3),
  shooterFrequency: z.number().min(0.1).max(3),
  puckSpeedPerMs: z.number().min(0.2).max(5),
});

const periodRuleSchema = z
  .object({
    periodNumber: z.number().int().min(1).max(9),
    mode: z.enum(['quota', 'time_attack']),
    durationMs: z.number().int().min(1000).max(10_800_000),
    shotsLimit: z.number().int().min(1).max(1000).nullable(),
  })
  .refine((rule) => (rule.mode === 'quota' ? rule.shotsLimit !== null : true), {
    message: 'quota period requires shotsLimit',
  });

const duelInventoryTimingSchema = z.object({
  stumbleIntervalMinRolls: z
    .number()
    .default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMinRolls),
  stumbleIntervalMaxRolls: z
    .number()
    .default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMaxRolls),
  stumbleIntervalMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMinMs),
  stumbleIntervalMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMaxMs),
  stumbleDurationMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleDurationMinMs),
  stumbleDurationMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleDurationMaxMs),
  stumbleOffsetMinPx: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleOffsetMinPx),
  stumbleOffsetMaxPx: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleOffsetMaxPx),
  stumbleRecoveryMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleRecoveryMinMs),
  stumbleRecoveryMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleRecoveryMaxMs),
  nutritionSlowdownMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.nutritionSlowdownMs),
  nutritionStopMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.nutritionStopMs),
  energyBaselineSpeed: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.energyBaselineSpeed),
  fatigueDelayMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueDelayMs),
  fatigueSpeedMultiplier: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSpeedMultiplier),
  fatigueGraceMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueGraceMs),
  fatigueSlowdownStartMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSlowdownStartMs),
  fatigueHeavySlowdownStartMs: z
    .number()
    .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueHeavySlowdownStartMs),
  fatigueStopStartMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueStopStartMs),
  fatigueStopDurationMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueStopDurationMs),
  fatigueAfterRestMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueAfterRestMs),
  fatigueSlowMultiplier: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSlowMultiplier),
  fatigueHeavyMultiplier: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueHeavyMultiplier),
});

const noInventoryTimingSchema = z
  .object({
    skates: duelInventoryTimingSchema.default(DEFAULT_DUEL_INVENTORY_TIMING),
    nutrition: duelInventoryTimingSchema.default(DEFAULT_DUEL_INVENTORY_TIMING),
  })
  .default({
    skates: DEFAULT_DUEL_INVENTORY_TIMING,
    nutrition: DEFAULT_DUEL_INVENTORY_TIMING,
  });

const shotBodySchema = z.object({
  shot_index: z.number().int().min(1),
  input: z.object({
    tapTime: z.number(),
    periodTapTime: z.number().nonnegative().optional(),
    resultPauseMs: z.union([z.literal(1), z.number().int().min(700).max(1000)]).optional(),
    shooterTapTime: z.number().optional(),
    puckSpeedPerMs: z.number().optional(),
    shooterFrequency: z.number().optional(),
    goalieFrequency: z.number().optional(),
    goalFrequency: z.number().optional(),
  }),
  claimed_result: z.enum(['goal', 'save', 'miss']),
});

const createTemplateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(''),
  isActive: z.boolean().default(true),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('hard'),
  duelKind: z.enum(['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm']).default('classic'),
  marathonWindowMs: z.union([z.literal(4000), z.literal(7000)]).optional(),
  sniperScoring: z.unknown().optional(),
  duelVariant: z.enum(['classic', 'time_attack']).default('classic'),
  rankedEnabled: z.boolean().default(true),
  matchmakingEnabled: z.boolean().default(true),
  matchmakingVenuePolicy: matchmakingVenuePolicySchema.default('neutral_default'),
  startsAt: isoDate,
  endsAt: isoDate,
  totalPeriods: z.number().int().min(1).max(9).default(3),
  shotsPerPeriod: z.number().int().min(1).max(100).default(30),
  periodDurationMs: z.number().int().min(1000).max(10_800_000).default(60_000),
  breakDurationMs: z.number().int().min(0).max(10_800_000).default(60_000),
  challengeTtlMs: z.number().int().min(1000).max(86_400_000).default(900_000),
  readyDurationMs: z.number().int().min(1000).max(86_400_000).default(900_000),
  readyNoShowCooldownMs: z.number().int().min(0).max(86_400_000).default(900_000),
  matchmakingTimeoutMs: z.number().int().min(1000).max(86_400_000).default(180_000),
  rankedDailyLimit: z.number().int().min(0).max(1000).default(100),
  rankedSameOpponentLimit: z.number().int().min(0).max(1000).default(100),
  powerCap: z.number().int().min(0).max(100_000).default(100),
  goalieId: z.string().trim().min(1).max(80).default('rookie'),
  periodSpeedPresets: z.array(periodPresetSchema).min(1).max(9),
  periodRules: z.array(periodRuleSchema).min(1).max(9).nullable().default(null),
  stakeAmount: z
    .number()
    .int()
    .min(0)
    .max(Math.floor(REWARD_AMOUNT_LIMIT / 2))
    .default(0),
  entryFeeAmount: z.number().int().min(0).max(REWARD_AMOUNT_LIMIT).default(0),
  requiredInventoryItemId: uuid.nullable().default(null),
  inventoryChargesPerPeriod: z.number().int().min(0).max(1000).default(0),
  winPoints: z.number().int().min(0).max(1_000_000).default(3),
  drawPoints: z.number().int().min(0).max(1_000_000).default(1),
  winCurrencyReward: z.number().int().min(0).max(REWARD_AMOUNT_LIMIT).default(0),
  drawCurrencyReward: z.number().int().min(0).max(REWARD_AMOUNT_LIMIT).default(0),
  winStarReward: z.number().int().min(0).max(REWARD_AMOUNT_LIMIT).default(0),
  rewardRules: duelRewardRulesSchema.default(DEFAULT_DUEL_REWARD_RULES),
});

const updateTemplateSchema = createTemplateSchema.partial().refine((value) => {
  return Object.keys(value).length > 0;
}, 'no changes');

const adminDuelHistoryQuerySchema = z.object({
  q: z.string().trim().max(120).default(''),
  status: z
    .enum(['all', 'invited', 'ready_check', 'active', 'settled', 'cancelled', 'expired'])
    .default('all'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const seasonKeySchema = z.string().regex(/^\d{4}-\d{2}$/);

const duelHistoryQuerySchema = z.object({
  season_key: seasonKeySchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const duelRatingQuerySchema = z.object({
  season_key: seasonKeySchema.optional(),
  scope: z
    .enum(['overall', 'express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'])
    .default('overall'),
});

const duelHistoryCalendarQuerySchema = z.object({
  month_key: seasonKeySchema.optional(),
});

const matchmakingJoinSchema = z
  .object({
    template_id: uuid.optional(),
    duel_kinds: z.array(duelKindSchema).min(1).max(6).optional(),
    marathon_windows_ms: z
      .array(z.union([z.literal(4000), z.literal(7000)]))
      .min(1)
      .max(2)
      .optional(),
  })
  .refine((value) => value.template_id !== undefined || value.duel_kinds !== undefined, {
    message: 'template_id or duel_kinds is required',
  });

const matchmakingLeaveSchema = z.object({ template_id: uuid.optional() }).optional();

const inventoryItemPatchSchema = z
  .object({
    itemKind: z
      .enum(['bundle', 'stick', 'skates', 'nutrition', 'consumable', 'recovery'])
      .optional(),
    rarity: z.enum(['common', 'rare', 'epic', 'legendary']).optional(),
    currencyPrice: z.number().int().min(0).max(9_000_000_000).optional(),
    chargesPerPurchase: z.number().int().min(0).max(100_000_000).optional(),
    lowStockThreshold: z.number().int().min(0).max(10_000_000).optional(),
    duelPeriodCost: z.number().int().min(0).max(100_000).optional(),
    powerScore: z.number().int().min(0).max(100_000).optional(),
    resourceUnit: duelInventoryResourceUnitSchema.optional(),
    effectPuckSpeedPoints: z.number().int().min(-500).max(500).optional(),
    effectPuckSpeedDelta: z.number().min(-5).max(5).optional(),
    effectShooterFrequencyDelta: z.number().min(-3).max(3).optional(),
    effectGoalieFrequencyDelta: z.number().min(-3).max(3).optional(),
    effectGoalFrequencyDelta: z.number().min(-3).max(3).optional(),
    effectShotZoneMultiplier: z.number().min(1).max(5).optional(),
    effectRecoveryDelayMs: z.number().int().min(0).max(60_000).optional(),
    effectStumbleChance: z.number().min(0).max(1).optional(),
    effectStumbleMs: z.number().int().min(0).max(60_000).optional(),
    effectStumbleBlocksPerPeriod: z.number().int().min(0).max(1000).optional(),
    effectStumbleIntervalMinRolls: z.number().min(0).max(10_000).optional(),
    effectStumbleIntervalMaxRolls: z.number().min(0).max(10_000).optional(),
    effectStumbleIntervalMinMs: z.number().int().min(0).max(3_600_000).optional(),
    effectStumbleIntervalMaxMs: z.number().int().min(0).max(3_600_000).optional(),
    effectStumbleDurationMinMs: z.number().int().min(0).max(60_000).optional(),
    effectStumbleDurationMaxMs: z.number().int().min(0).max(60_000).optional(),
    effectStumbleOffsetMinPx: z.number().int().min(0).max(500).optional(),
    effectStumbleOffsetMaxPx: z.number().int().min(0).max(500).optional(),
    effectStumbleRecoveryMinMs: z.number().int().min(0).max(60_000).optional(),
    effectStumbleRecoveryMaxMs: z.number().int().min(0).max(60_000).optional(),
    effectEnergyBaselineSpeed: z.number().min(0.1).max(3).optional(),
    effectNutritionSlowdownMs: z.number().int().min(0).max(60_000).optional(),
    effectNutritionStopMs: z.number().int().min(0).max(60_000).optional(),
    effectFatigueDelayMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueSpeedMultiplier: z.number().min(0).max(1).optional(),
    effectFatigueGraceMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueSlowdownStartMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueHeavySlowdownStartMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueStopStartMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueStopDurationMs: z.number().int().min(0).max(60_000).optional(),
    effectFatigueAfterRestMs: z.number().int().min(0).max(600_000).optional(),
    effectFatigueSlowMultiplier: z.number().min(0).max(1).optional(),
    effectFatigueHeavyMultiplier: z.number().min(0).max(1).optional(),
    effectRecoveryMinutes: z.number().int().min(0).max(60).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'no changes');

const loadoutSchema = z
  .object({
    stick: uuid.nullable().optional(),
    skates: uuid.nullable().optional(),
    nutrition: uuid.nullable().optional(),
  })
  .default({});

const readyBodySchema = z.object({
  loadout: loadoutSchema.removeDefault().extend({preferences: matchOptions.optional()}).default({}),
});

const startPeriodBodySchema = z
  .object({
    loadout: loadoutSchema.optional(),
  })
  .default({});

const activeLoadoutBodySchema = z.object({
  loadout: z.union([
    z.object({ stick: uuid.nullable() }).strict(),
    z.object({
      slot: z.enum(['stick','skates','nutrition','goalie_skates','goalie_protection']),
      id: uuid.nullable(),
      period: z.number().int().positive(),
      opponentPeriod: z.number().int().nonnegative(),
    }).strict(),
  ]),
});

const timedPlayerSpeedStagesSchema = z.array(z.object({
  startsAtMs: z.number().int().nonnegative(),
  shooterSpeedDelta: z.number().min(-3).max(0),
})).max(2);

interface DuelTemplateRow {
  id: string;
  title: string;
  description: string;
  is_active: boolean;
  difficulty: DuelDifficulty;
  duel_kind: DuelKind;
  marathon_window_ms?: MarathonWindowMs;
  sniper_scoring_rules?: unknown;
  marathon_speed_stages?: unknown;
  duel_variant: DuelVariant;
  ranked_enabled: boolean;
  matchmaking_enabled: boolean;
  matchmaking_venue_policy: MatchmakingVenuePolicy;
  starts_at: Date;
  ends_at: Date;
  total_periods: number;
  shots_per_period: number;
  period_duration_ms: number;
  break_duration_ms: number;
  challenge_ttl_ms: number;
  ready_duration_ms: number;
  ready_no_show_cooldown_ms: number;
  matchmaking_timeout_ms: number;
  ranked_daily_limit: number;
  ranked_same_opponent_limit: number;
  power_cap: number;
  goalie_id: string;
  period_speed_presets: unknown;
  period_rules: unknown | null;
  stake_amount: number;
  entry_fee_amount: number;
  required_inventory_item_id: string | null;
  inventory_charges_per_period: number;
  win_points: number;
  draw_points: number;
  win_currency_reward: number;
  draw_currency_reward: number;
  win_star_reward: number;
  reward_rules: unknown;
  created_at: Date;
  updated_at: Date;
}

interface DuelMatchRow {
  state_revision: number;
  fight_paused_at: Date | null;
  id: string;
  template_id: string | null;
  challenger_user_id: string;
  opponent_user_id: string;
  status: MatchStatus;
  source: AmateurDuelSource;
  ranked: boolean;
  season_key: string;
  duel_kind: DuelKind;
  rules_snapshot: unknown;
  reward_rules: unknown;
  ordinary_reward_snapshot: unknown | null;
  match_seed: string;
  home_user_id: string | null;
  arena_theme_id: string | null;
  arena_snapshot: unknown | null;
  venue_policy: MatchmakingVenuePolicy | 'direct_challenge' | 'home_selected' | null;
  starts_at: Date;
  ends_at: Date;
  ready_expires_at: Date | null;
  cooldown_user_id: string | null;
  cooldown_until: Date | null;
  stake_amount: number;
  entry_fee_amount: number;
  bank_amount: number;
  winner_user_id: string | null;
  outcome: DuelOutcome | null;
  settled_reason: string | null;
  game_core_version: number;
  accepted_at: Date | null;
  settled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  challenger_name?: string;
  opponent_name?: string;
  challenger_avatar_url?: string | null;
  opponent_avatar_url?: string | null;
  challenger_last_seen_at?: Date | null;
  opponent_last_seen_at?: Date | null;
}

interface ReconciledMatch {
  match: DuelMatchRow;
  changed: boolean;
  newlySettledRegularFixture?: { fixtureId: string; tournamentId: string };
}

interface DuelPeriodRule {
  periodNumber: number;
  mode: DuelPeriodMode;
  durationMs: number;
  shotsLimit: number | null;
}

interface DuelParticipantRow {
  aim?: number | null;
  sniper_points: number;
  career_plan?: (WearPlan & { marathon?: MarathonProjection }) | null;
  tournament_keeper?: WearPlan | null;
  result_pause_stops_period: boolean;
  result_paused_ms: number;
  result_pause_starts_at: Date | null;
  result_pause_ends_at: Date | null;
  period_paused_ms: number;
  period_paused_at: Date | null;
  recovery_until: Date | null;
  fight_aid_until: Date | null;
  match_id: string;
  user_id: string;
  side: ParticipantSide;
  state: ParticipantState;
  ready_at: Date | null;
  loadout_snapshot: unknown;
  current_period: number;
  period_started_at: Date | null;
  break_started_at: Date | null;
  completed_at: Date | null;
  shots_taken: number;
  goals: number;
  active_duration_ms: number;
  stake_reserved: number;
  entry_fee_paid: number;
  reserved_inventory_item_id: string | null;
  reserved_inventory_charges: number;
  consumed_inventory_charges: number;
  inventory_effects_snapshot: unknown;
  inventory_report: unknown;
  result_points: number;
  experience_snapshot: number;
  tournament_loadout_period: number | null;
  tournament_loadout_version: number;
  tournament_loadout_confirmed_at: Date | null;
}

interface PeriodLogRow {
  period_number: number;
  shots_taken: number;
  goals: number;
  duration_ms: number;
  closed_reason: 'quota' | 'timeout' | 'window_end';
  ended_at: Date;
}

interface InventoryItemEffects {
  puckSpeedPoints: number;
  puckSpeedDelta: number;
  shooterFrequencyDelta: number;
  goalieFrequencyDelta: number;
  goalFrequencyDelta: number;
  shotZoneMultiplier: number;
  recoveryDelayMs: number;
  stumbleChance: number;
  stumbleMs: number;
  stumbleBlocksPerPeriod: number;
  stumbleIntervalMinRolls: number;
  stumbleIntervalMaxRolls: number;
  stumbleIntervalMinMs: number;
  stumbleIntervalMaxMs: number;
  stumbleDurationMinMs: number;
  stumbleDurationMaxMs: number;
  stumbleOffsetMinPx: number;
  stumbleOffsetMaxPx: number;
  stumbleRecoveryMinMs: number;
  stumbleRecoveryMaxMs: number;
  nutritionSlowdownMs: number;
  nutritionStopMs: number;
  energyBaselineSpeed: number;
  fatigueDelayMs: number;
  fatigueSpeedMultiplier: number;
  fatigueGraceMs: number;
  fatigueSlowdownStartMs: number;
  fatigueHeavySlowdownStartMs: number;
  fatigueStopStartMs: number;
  fatigueStopDurationMs: number;
  fatigueAfterRestMs: number;
  fatigueSlowMultiplier: number;
  fatigueHeavyMultiplier: number;
}

interface LoadoutSelection {
  stick?: string | null | undefined;
  skates?: string | null | undefined;
  nutrition?: string | null | undefined;
}

interface LoadoutItemSnapshot {
  id: string;
  itemId: string;
  instanceId: string | null;
  kind: InventoryKind;
  title: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  powerScore: number;
  duelPeriodCost: number;
  chargesReserved: number;
  resourceUnit: DuelInventoryResourceUnit;
  resourceAvailable: number;
  lowStockThreshold: number;
  effectPuckSpeedPoints: number;
  timing: DuelInventoryTiming;
  effects: InventoryItemEffects;
}

interface LoadoutSnapshot {
  items: LoadoutItemSnapshot[];
  powerScore: number;
  powerCap: number;
  profileSelection?: EquipmentSelection;
  reservationStartPeriod?: number;
}

interface InventoryAvailabilityItem {
  id: string;
  itemId: string;
  instanceId: string | null;
  kind: InventoryKind;
  title: string;
  description: string;
  imageUrl: string | null;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  powerScore: number;
  duelPeriodCost: number;
  resourceUnit: DuelInventoryResourceUnit;
  lowStockThreshold: number;
  chargesAvailable: number;
  chargesReserved: number;
}

interface InventoryPeriodReport {
  periodNumber: number;
  consumed: Array<{
    id: string;
    itemId?: string;
    instanceId?: string | null;
    kind: InventoryKind;
    title: string;
    charges: number;
    remainingReserved: number;
  }>;
}

interface DuelRulesSnapshot {
  templateId: string;
  title: string;
  description: string;
  difficulty: DuelDifficulty;
  duelKind: DuelKind;
  rhythmVersion?: 1 | 2 | 3 | 4;
  rhythmWindowTraversals?: 2;
  rhythmBoardContactLimit?: 3;
  rhythmMinimumSeries?: 4;
  scoredClockVersion?: 2;
  shotResultPauseMs?: number;
  marathonWindowMs?: MarathonWindowMs;
  marathonSpeedStages?: DuelTimedSpeedStage[];
  sniperScoring?: MarksmanshipScoringRules;
  duelVariant: DuelVariant;
  rankedEnabled: boolean;
  matchmakingEnabled: boolean;
  matchmakingVenuePolicy: MatchmakingVenuePolicy;
  totalPeriods: number;
  shotsPerPeriod: number;
  periodDurationMs: number;
  breakDurationMs: number;
  periodRules: DuelPeriodRule[];
  challengeTtlMs: number;
  readyDurationMs: number;
  readyNoShowCooldownMs: number;
  matchmakingTimeoutMs: number;
  rankedDailyLimit: number;
  rankedSameOpponentLimit: number;
  powerCap: number;
  goalieId: string;
  periodSpeedPresets: DailyPeriodSpeedPreset[];
  noInventoryTiming: {
    skates: DuelInventoryTiming;
    nutrition: DuelInventoryTiming;
  };
  stakeAmount: number;
  entryFeeAmount: number;
  requiredInventoryItemId: string | null;
  inventoryChargesPerPeriod: number;
  winPoints: number;
  drawPoints: number;
  winCurrencyReward: number;
  drawCurrencyReward: number;
  winStarReward: number;
  rewardRules: DuelRewardRules;
  tournamentLoadoutLifecycleVersion?: 1;
}

// Only expose the owner's depleted instance and the replacement class. Old
// receipts without tier metadata must not be interpreted as a switch to club gear.
function gearUpdates(changes: WearPlan['changes'] | null) {
  const updates = changes?.flatMap(({ slot, from, tier, to }) =>
    tier || !to ? [{ slot, from, tier: tier ?? null }] : []);
  return updates?.length ? { gear_changes: updates } : {};
}

interface DuelParticipantDTO {
  break_gear?: Awaited<ReturnType<typeof breakGear>>['break_gear'];
  break_balances?: Record<string, number>;
  gear_changes?: ReturnType<typeof gearUpdates>['gear_changes'];
  classic?: ClassicTeam;
  team?: ClassicTeam;
  uniform_sprites: Record<string, string> | null;
  home_arena_artwork_url: string | null;
  last_shot_ends_ms?: number;
  scene_elapsed_ms?: number;
  shooter_elapsed_ms?: number;
  rhythm_series?: number[];
  rhythm_current_series?: number;
  rhythm_travel?: number;
  rhythm_last_goal_travel?: number;
  rhythm_shots?: Array<{tapTime:number; flightMs:number; travel:number; boardContacts?:number; goal:boolean}>;
  format_score?: number;
  sniper_points?: number;
  sniper_breakdown?: SniperCategory[];
  marathon_penalties?: number;
  result_pause_starts_at?: string | null;
  result_pause_ends_at?: string | null;
  marathon_window_started_at?: string | null;
  marathon_window_ends_at?: string | null;
  average_goal_ms?: number | null;
  clock?: ReturnType<typeof getParticipantClock>;
  recovery_until?: string | null;
  fight_aid_until?: string | null;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  last_seen_at: string | null;
  side: ParticipantSide;
  state: ParticipantState;
  current_period: number;
  shots_taken: number;
  goals: number;
  accuracy: number;
  active_duration_ms: number;
  active_duration_seconds: number;
  result_points: number;
  current_period_shots: number;
  current_period_goals: number;
  ready_at: string | null;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  loadout: LoadoutSnapshot;
  inventory_available: InventoryAvailabilityItem[];
  inventory_report: InventoryPeriodReport[];
  tournament_loadout_period: number | null;
  tournament_loadout_version: number;
}

interface DuelMatchDTO {
  gainedUnits?: number[];
  gainedLevels?: number[];
  state_revision?: number;
  fight?: PersistedFight | null;
  fight_enabled?: boolean;
  fight_availability?: { allowed:boolean; reason:string; remainingMs:number; remainingCalls:number };
  fight_paused_at?: string | null;
  duel_lock: GameplayLockDTO | null;
  gameplay_lock: GameplayLockDTO | null;
  id: string;
  template_id: string | null;
  status: MatchStatus;
  source: AmateurDuelSource;
  ranked: boolean;
  season_key: string;
  duel_kind: DuelKind;
  home_user_id: string | null;
  venue_role: 'home' | 'away' | 'neutral';
  venue_policy: MatchmakingVenuePolicy | 'direct_challenge' | 'home_selected';
  arena: {
    id: string;
    slug: string;
    title: string;
    artwork_url: string;
    thumbnail_url: string;
  };
  starts_at: string;
  ends_at: string;
  ready_expires_at: string | null;
  cooldown_user_id: string | null;
  cooldown_until: string | null;
  stake_amount: number;
  entry_fee_amount: number;
  bank_amount: number;
  winner_user_id: string | null;
  outcome: DuelOutcome | null;
  settled_reason: string | null;
  accepted_at: string | null;
  settled_at: string | null;
  earned_reward: { stars: number; experience: number } | null;
  fight_rewards?: Array<{ fight_id: string; won: boolean; stars: number; experience: number }>;
  created_at: string;
  server_now: string;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  rules: DuelRulesSnapshot;
  me: DuelParticipantDTO;
  opponent: DuelParticipantDTO;
}

export function duelVenueRole(
  match: {
    source: AmateurDuelSource;
    venuePolicy: MatchmakingVenuePolicy | 'direct_challenge' | 'home_selected' | null;
    homeUserId: string | null;
  },
  currentUserId: string,
): 'home' | 'away' | 'neutral' {
  if (
    match.venuePolicy === 'neutral_default' ||
    match.homeUserId === null
  ) {
    return 'neutral';
  }
  return match.homeUserId === currentUserId ? 'home' : 'away';
}

interface DuelMatchStateDTO extends DuelMatchDTO {
  head_to_head?: { me: DuelTotals; opponent: DuelTotals };
  match_seed: string | null;
  current_period_shots: number;
  current_period_goals: number;
  period_speed_presets: DailyPeriodSpeedPreset[];
  stick_effects: StickEffects;
  recent_periods: Array<{
    period_number: number;
    shots_taken: number;
    goals: number;
    duration_ms: number;
    closed_reason: 'quota' | 'timeout' | 'window_end';
    ended_at: string;
  }>;
  opponent_recent_periods: Array<{
    period_number: number;
    shots_taken: number;
    goals: number;
    duration_ms: number;
    closed_reason: 'quota' | 'timeout' | 'window_end';
    ended_at: string;
  }>;
}

interface SubmitAmateurDuelShotResponse {
  server_now?: string;
  period_started_at?: string | null;
  period_ends_at?: string | null;
  awarded_points?: number;
  state_revision?:number;
  match_id: string;
  server_result: DuelShotResult;
  confirmed_shot_index: number;
  participant: Partial<DuelParticipantDTO> & {
    state: ParticipantState;
    current_period: number;
    current_period_shots: number;
    current_period_goals: number;
    shots_taken: number;
    goals: number;
  };
  current_period_inventory: InventoryPeriodReport;
  updated_loadout?: LoadoutSnapshot;
  settled: boolean;
}

interface RatingRow {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  matches_played: number;
  active_duration_seconds: number;
  head_to_head_points?: number;
}

interface AmateurDuelInviteMessageMetadata extends Record<string, unknown> {
  type: 'amateur_duel_invite';
  matchId: string;
  templateTitle: string;
  challengerName: string;
  startsAt: string;
  endsAt: string;
  totalPeriods: number;
  shotsPerPeriod: number;
  periodDurationMs: number;
  breakDurationMs: number;
  stakeAmount: number;
  entryFeeAmount: number;
  bankAmount: number;
}

function numberFromUnknown(value: unknown, fallback = 0): number {
  const raw = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(raw) ? raw : fallback;
}

function puckSpeedPointsFromValues(points: unknown, delta: unknown): number {
  const rawPoints = numberFromUnknown(points);
  if (rawPoints !== 0) return Math.round(rawPoints);
  const rawDelta = numberFromUnknown(delta);
  return rawDelta !== 0 ? Math.round(rawDelta * 100) : 0;
}

function parsePeriodSpeedPresets(value: unknown): DailyPeriodSpeedPreset[] {
  const parsed = z.array(periodPresetSchema).safeParse(value);
  if (!parsed.success) {
    throw new AppError('server_error', 'invalid duel speed preset snapshot', 500);
  }
  return parsed.data.map((preset) => ({
    periodNumber: preset.periodNumber,
    goalFrequency: preset.goalFrequency,
    goalieFrequency: preset.goalieFrequency,
    shooterFrequency: preset.shooterFrequency,
    puckSpeedPerMs: preset.puckSpeedPerMs,
  }));
}

function effectsFromUnknown(value: unknown): InventoryItemEffects {
  const parsed = z
    .object({
      puckSpeedPoints: z.number().default(0),
      puckSpeedDelta: z.number().default(0),
      shooterFrequencyDelta: z.number().default(0),
      goalieFrequencyDelta: z.number().default(0),
      goalFrequencyDelta: z.number().default(0),
      shotZoneMultiplier: z.number().min(1).default(1),
      recoveryDelayMs: z.number().default(0),
      stumbleChance: z.number().default(0),
      stumbleMs: z.number().default(0),
      stumbleBlocksPerPeriod: z.number().default(0),
      stumbleIntervalMinRolls: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMinRolls),
      stumbleIntervalMaxRolls: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMaxRolls),
      stumbleIntervalMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMinMs),
      stumbleIntervalMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleIntervalMaxMs),
      stumbleDurationMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleDurationMinMs),
      stumbleDurationMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleDurationMaxMs),
      stumbleOffsetMinPx: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleOffsetMinPx),
      stumbleOffsetMaxPx: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleOffsetMaxPx),
      stumbleRecoveryMinMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleRecoveryMinMs),
      stumbleRecoveryMaxMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.stumbleRecoveryMaxMs),
      nutritionSlowdownMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.nutritionSlowdownMs),
      nutritionStopMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.nutritionStopMs),
      energyBaselineSpeed: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.energyBaselineSpeed),
      fatigueDelayMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueDelayMs),
      fatigueSpeedMultiplier: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSpeedMultiplier),
      fatigueGraceMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueGraceMs),
      fatigueSlowdownStartMs: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSlowdownStartMs),
      fatigueHeavySlowdownStartMs: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueHeavySlowdownStartMs),
      fatigueStopStartMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueStopStartMs),
      fatigueStopDurationMs: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueStopDurationMs),
      fatigueAfterRestMs: z.number().default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueAfterRestMs),
      fatigueSlowMultiplier: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueSlowMultiplier),
      fatigueHeavyMultiplier: z
        .number()
        .default(DEFAULT_DUEL_INVENTORY_TIMING.fatigueHeavyMultiplier),
    })
    .safeParse(value ?? {});
  if (!parsed.success) {
    return {
      puckSpeedPoints: 0,
      puckSpeedDelta: 0,
      shooterFrequencyDelta: 0,
      goalieFrequencyDelta: 0,
      goalFrequencyDelta: 0,
      shotZoneMultiplier: 1,
      recoveryDelayMs: 0,
      stumbleChance: 0,
      stumbleMs: 0,
      stumbleBlocksPerPeriod: 0,
      ...DEFAULT_DUEL_INVENTORY_TIMING,
    };
  }
  return parsed.data;
}

function emptyLoadout(powerCap = 0): LoadoutSnapshot {
  return { items: [], powerScore: 0, powerCap };
}

function loadoutFromUnknown(value: unknown, powerCap = 0): LoadoutSnapshot {
  const parsed = z
    .object({
      items: z
        .array(
          z.object({
            id: uuid,
            itemId: uuid.optional(),
            instanceId: uuid.nullable().optional(),
            kind: z.enum(['stick', 'skates', 'nutrition']),
            title: z.string(),
            rarity: z.enum(['common', 'rare', 'epic', 'legendary']).default('common'),
            powerScore: z.number().int().min(0).default(0),
            duelPeriodCost: z.number().int().min(0).default(0),
            chargesReserved: z.number().int().min(0).default(0),
            resourceUnit: duelInventoryResourceUnitSchema.default('period'),
            resourceAvailable: z.number().int().min(0).default(0),
            lowStockThreshold: z.number().int().min(0).default(0),
            effectPuckSpeedPoints: z.number().int().default(0),
            timing: duelInventoryTimingSchema.default(DEFAULT_DUEL_INVENTORY_TIMING),
            effects: z.unknown().optional(),
          }),
        )
        .default([]),
      powerScore: z.number().int().min(0).default(0),
      powerCap: z.number().int().min(0).default(powerCap),
      profileSelection: z
        .object({ stick: uuid.nullable(), skates: uuid.nullable(), nutrition: uuid.nullable() })
        .optional(),
      reservationStartPeriod: z.number().int().min(1).optional(),
    })
    .safeParse(value ?? {});
  if (!parsed.success) return emptyLoadout(powerCap);
  return {
    items: parsed.data.items.map((item) => {
      const effects = effectsFromUnknown(item.effects);
      const resourceUnit =
        item.kind === 'stick' && item.resourceUnit === 'period' ? 'shot' : item.resourceUnit;
      return {
        ...item,
        itemId: item.itemId ?? item.id,
        instanceId: item.instanceId ?? null,
        resourceUnit,
        effectPuckSpeedPoints: puckSpeedPointsFromValues(
          item.effectPuckSpeedPoints,
          effects.puckSpeedDelta,
        ),
        timing: { ...DEFAULT_DUEL_INVENTORY_TIMING, ...item.timing },
        effects,
      };
    }),
    powerScore: parsed.data.powerScore,
    powerCap: parsed.data.powerCap,
    ...(parsed.data.profileSelection ? { profileSelection: parsed.data.profileSelection } : {}),
    ...(parsed.data.reservationStartPeriod
      ? { reservationStartPeriod: parsed.data.reservationStartPeriod }
      : {}),
  };
}

function inventoryReportFromUnknown(value: unknown): InventoryPeriodReport[] {
  const parsed = z
    .array(
      z.object({
        periodNumber: z.number().int().min(1),
        consumed: z.array(
          z.object({
            id: uuid,
            itemId: uuid.optional(),
            instanceId: uuid.nullable().optional(),
            kind: z.enum(['stick', 'skates', 'nutrition']),
            title: z.string(),
            charges: z.number().min(0),
            remainingReserved: z.number().min(0),
          }),
        ),
      }),
    )
    .safeParse(value ?? []);
  if (!parsed.success) return [];
  const periods = new Map<number, InventoryPeriodReport>();
  for (const entry of parsed.data) {
    let period = periods.get(entry.periodNumber);
    if (!period) {
      period = { periodNumber: entry.periodNumber, consumed: [] };
      periods.set(entry.periodNumber, period);
    }
    for (const item of entry.consumed) {
      const existingIndex = period.consumed.findIndex((candidate) => candidate.id === item.id);
      const normalized = {
        id: item.id,
        ...(item.itemId !== undefined ? { itemId: item.itemId } : {}),
        ...(item.instanceId !== undefined ? { instanceId: item.instanceId } : {}),
        kind: item.kind,
        title: item.title,
        charges: item.charges,
        remainingReserved: item.remainingReserved,
      };
      if (existingIndex === -1) {
        period.consumed.push(normalized);
      } else {
        const existing = period.consumed[existingIndex]!;
        period.consumed[existingIndex] = {
          ...normalized,
          charges: roundInventoryCharge(existing.charges + normalized.charges),
        };
      }
    }
  }
  return [...periods.values()];
}

function mergeInventoryReport(
  report: InventoryPeriodReport[],
  periodNumber: number,
  consumed: InventoryPeriodReport['consumed'],
): InventoryPeriodReport[] {
  return inventoryReportFromUnknown([
    ...report,
    ...(consumed.length > 0 ? [{ periodNumber, consumed }] : []),
  ]);
}

function duelInventoryItemFromSnapshot(
  item: LoadoutItemSnapshot | undefined,
  resourceAvailableOverride?: number,
): DuelInventoryItemSnapshot | null {
  if (!item || item.resourceUnit === 'period') return null;
  return {
    id: item.id,
    title: item.title,
    resourceUnit: item.resourceUnit,
    resourceAvailable: Math.max(0, resourceAvailableOverride ?? item.resourceAvailable),
    effectPuckSpeedPoints: item.effectPuckSpeedPoints,
    timing: item.timing,
  };
}

function consumedForPeriodItem(
  report: InventoryPeriodReport[],
  periodNumber: number,
  itemId: string,
): number {
  return report
    .filter((entry) => entry.periodNumber === periodNumber)
    .flatMap((entry) => entry.consumed)
    .filter((entry) => entry.id === itemId)
    .reduce((sum, entry) => sum + entry.charges, 0);
}

function consumedBeforePeriodItem(
  report: InventoryPeriodReport[],
  periodNumber: number,
  itemId: string,
): number {
  return report
    .filter((entry) => entry.periodNumber < periodNumber)
    .flatMap((entry) => entry.consumed)
    .filter((entry) => entry.id === itemId)
    .reduce((sum, entry) => sum + entry.charges, 0);
}

function consumedForItem(report: InventoryPeriodReport[], itemId: string): number {
  return report
    .flatMap((entry) => entry.consumed)
    .filter((entry) => entry.id === itemId)
    .reduce((sum, entry) => sum + entry.charges, 0);
}

function conditionLoadoutFromSnapshot(
  loadout: LoadoutSnapshot,
  report: InventoryPeriodReport[],
  periodNumber: number,
  rules: DuelRulesSnapshot,
): DuelInventoryLoadoutSnapshot {
  const stick = loadout.items.find((item) => item.kind === 'stick');
  const skates = loadout.items.find((item) => item.kind === 'skates');
  const nutrition = loadout.items.find((item) => item.kind === 'nutrition');
  const stickConsumed = stick ? consumedForItem(report, stick.id) : 0;
  const skatesConsumedBeforePeriod = skates
    ? consumedBeforePeriodItem(report, periodNumber, skates.id)
    : 0;
  const nutritionConsumedBeforePeriod = nutrition
    ? consumedBeforePeriodItem(report, periodNumber, nutrition.id)
    : 0;
  return {
    stick: duelInventoryItemFromSnapshot(
      stick,
      Math.max(0, (stick?.resourceAvailable ?? 0) - stickConsumed),
    ),
    skates: duelInventoryItemFromSnapshot(
      skates,
      Math.max(0, (skates?.resourceAvailable ?? 0) - skatesConsumedBeforePeriod),
    ),
    nutrition: duelInventoryItemFromSnapshot(
      nutrition,
      Math.max(0, (nutrition?.resourceAvailable ?? 0) - nutritionConsumedBeforePeriod),
    ),
    fallbackSkatesTiming: rules.noInventoryTiming.skates,
    fallbackNutritionTiming: rules.noInventoryTiming.nutrition,
  };
}

function movementDistancePxForElapsed(elapsedMs: number, shooterFrequency: number): number {
  const safeElapsed = Math.max(0, elapsedMs);
  const safeFrequency = Math.max(0, shooterFrequency);
  return (safeElapsed * SHOOTER_AMPLITUDE * 4 * safeFrequency) / 1000;
}

function roundInventoryCharge(value: number): number {
  return Number(value.toFixed(4));
}

function combineEffects(items: LoadoutItemSnapshot[]): InventoryItemEffects {
  return items.reduce<InventoryItemEffects>(
    (acc, item) => ({
      ...acc,
      puckSpeedPoints: acc.puckSpeedPoints + item.effects.puckSpeedPoints,
      puckSpeedDelta: acc.puckSpeedDelta + item.effects.puckSpeedDelta,
      shooterFrequencyDelta: acc.shooterFrequencyDelta + item.effects.shooterFrequencyDelta,
      goalieFrequencyDelta: acc.goalieFrequencyDelta + item.effects.goalieFrequencyDelta,
      goalFrequencyDelta: acc.goalFrequencyDelta + item.effects.goalFrequencyDelta,
      shotZoneMultiplier: Math.max(acc.shotZoneMultiplier, item.effects.shotZoneMultiplier),
      recoveryDelayMs: acc.recoveryDelayMs + item.effects.recoveryDelayMs,
      stumbleChance: acc.stumbleChance + item.effects.stumbleChance,
      stumbleMs: acc.stumbleMs + item.effects.stumbleMs,
      stumbleBlocksPerPeriod: acc.stumbleBlocksPerPeriod + item.effects.stumbleBlocksPerPeriod,
      stumbleIntervalMinMs: Math.min(acc.stumbleIntervalMinMs, item.effects.stumbleIntervalMinMs),
      stumbleIntervalMaxMs: Math.max(acc.stumbleIntervalMaxMs, item.effects.stumbleIntervalMaxMs),
      stumbleDurationMinMs: Math.min(acc.stumbleDurationMinMs, item.effects.stumbleDurationMinMs),
      stumbleDurationMaxMs: Math.max(acc.stumbleDurationMaxMs, item.effects.stumbleDurationMaxMs),
      nutritionSlowdownMs: Math.max(acc.nutritionSlowdownMs, item.effects.nutritionSlowdownMs),
      nutritionStopMs: Math.max(acc.nutritionStopMs, item.effects.nutritionStopMs),
      fatigueDelayMs: Math.max(acc.fatigueDelayMs, item.effects.fatigueDelayMs),
      fatigueSpeedMultiplier: Math.min(
        acc.fatigueSpeedMultiplier,
        item.effects.fatigueSpeedMultiplier,
      ),
    }),
    effectsFromUnknown(null),
  );
}

function periodSpeedEffectsForLoadout(
  effects: InventoryItemEffects,
  loadout: LoadoutSnapshot,
): InventoryItemEffects {
  const shotResourcePuckSpeedDelta = loadout.items
    .filter((item) => item.resourceUnit === 'shot')
    .reduce((sum, item) => sum + item.effects.puckSpeedDelta, 0);
  return {
    ...effects,
    puckSpeedDelta: effects.puckSpeedDelta - shotResourcePuckSpeedDelta,
  };
}

export function makeRulesSnapshot(
  template: DuelTemplateRow,
  settings: { amateur: { noInventoryTiming: DuelRulesSnapshot['noInventoryTiming'] } },
  rewardRulesOverride?: unknown,
): DuelRulesSnapshot {
  const startsAt = template.starts_at.getTime();
  const endsAt = template.ends_at.getTime();
  if (!(startsAt < endsAt)) {
    throw new AppError('bad_request', 'duel template window is invalid', 400);
  }
  const scored = template.duel_kind === 'sniper' || template.duel_kind === 'marathon' || template.duel_kind === 'rhythm';
  const totalPeriods = scored ? 1 : Number(template.total_periods);
  const presets = parsePeriodSpeedPresets(template.period_speed_presets);
  for (let period = 1; period <= totalPeriods; period += 1) {
    if (!presets.some((preset) => preset.periodNumber === period)) {
      throw new AppError('bad_request', `missing speed preset for period ${period}`, 400);
    }
  }
  const periodRules = parseTemplatePeriodRules(scored ? null : template.period_rules, {
    duelKind: template.duel_kind,
    totalPeriods,
    shotsPerPeriod: Number(template.shots_per_period),
    periodDurationMs: Number(template.period_duration_ms),
  });
  const snapshot: DuelRulesSnapshot = {
    ...(template.duel_kind === 'rhythm' ? {rhythmVersion: 4 as const, rhythmBoardContactLimit: 3 as const, rhythmMinimumSeries: 4 as const} : {}),
    templateId: template.id,
    title: template.title,
    description: template.description,
    difficulty: template.difficulty,
    duelKind: template.duel_kind,
    ...(['sniper', 'marathon', 'rhythm'].includes(template.duel_kind) ? { shotResultPauseMs: 1000 as const, scoredClockVersion: 2 as const } : {}),
    // New Marathons use fatigue alone. Existing snapshots still parse their timed stages.
    ...(template.duel_kind === 'marathon' ? { marathonWindowMs: template.marathon_window_ms ?? 7000 } : {}),
    ...(template.duel_kind === 'sniper'
      ? {
          sniperScoring: parseMarksmanshipScoringRules(
            template.sniper_scoring_rules ?? DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
          ),
        }
      : {}),
    duelVariant: template.duel_variant,
    rankedEnabled: template.ranked_enabled,
    matchmakingEnabled: template.matchmaking_enabled,
    matchmakingVenuePolicy: template.matchmaking_venue_policy,
    totalPeriods,
    shotsPerPeriod: Number(template.shots_per_period),
    periodDurationMs: Number(template.period_duration_ms),
    breakDurationMs: Number(template.break_duration_ms),
    periodRules,
    challengeTtlMs: Number(template.challenge_ttl_ms),
    readyDurationMs: Number(template.ready_duration_ms),
    readyNoShowCooldownMs: Number(template.ready_no_show_cooldown_ms),
    matchmakingTimeoutMs: Number(template.matchmaking_timeout_ms),
    rankedDailyLimit: Number(template.ranked_daily_limit),
    rankedSameOpponentLimit: Number(template.ranked_same_opponent_limit),
    powerCap: Number(template.power_cap),
    goalieId: template.goalie_id,
    periodSpeedPresets: presets,
    noInventoryTiming: settings.amateur.noInventoryTiming,
    stakeAmount: 0,
    entryFeeAmount: 0,
    requiredInventoryItemId: template.required_inventory_item_id,
    inventoryChargesPerPeriod: Number(template.inventory_charges_per_period),
    winPoints: Number(template.win_points),
    drawPoints: Number(template.draw_points),
    winCurrencyReward: Number(template.win_currency_reward),
    drawCurrencyReward: Number(template.draw_currency_reward),
    winStarReward: Number(template.win_star_reward),
    rewardRules: parseDuelRewardRules(rewardRulesOverride ?? template.reward_rules),
  };
  if (
    !duelRewardStorageCompatible({
      ...snapshot,
      stakeAmount: Number(template.stake_amount),
      entryFeeAmount: Number(template.entry_fee_amount),
    })
  ) {
    throw unsupportedRewardConfiguration();
  }
  return snapshot;
}

function defaultPeriodRules({
  duelKind,
  totalPeriods,
  shotsPerPeriod,
  periodDurationMs,
}: {
  duelKind: DuelKind;
  totalPeriods: number;
  shotsPerPeriod: number;
  periodDurationMs: number;
}): DuelPeriodRule[] {
  if (duelKind === 'sniper' || duelKind === 'marathon' || duelKind === 'rhythm') {
    return [
      {
        periodNumber: 1,
        mode: 'time_attack',
        durationMs: duelKind === 'marathon' ? 240_000 : periodDurationMs,
        shotsLimit: null,
      },
    ];
  }
  if (duelKind === 'express') {
    return [{ periodNumber: 1, mode: 'time_attack', durationMs: 180_000, shotsLimit: null }];
  }
  if (duelKind === 'express_plus') {
    return [
      { periodNumber: 1, mode: 'quota', durationMs: 180_000, shotsLimit: 30 },
      { periodNumber: 2, mode: 'time_attack', durationMs: 180_000, shotsLimit: null },
    ];
  }
  return Array.from({ length: totalPeriods }, (_, index) => ({
    periodNumber: index + 1,
    mode: 'quota' as const,
    durationMs: periodDurationMs,
    shotsLimit: shotsPerPeriod,
  }));
}

function parseTemplatePeriodRules(
  value: unknown,
  fallback: {
    duelKind: DuelKind;
    totalPeriods: number;
    shotsPerPeriod: number;
    periodDurationMs: number;
  },
): DuelPeriodRule[] {
  if (value === null || value === undefined) return defaultPeriodRules(fallback);
  const parsed = z.array(periodRuleSchema).min(1).max(9).safeParse(value);
  if (!parsed.success) throw new AppError('bad_request', 'invalid duel period rules', 400);
  const sorted = [...parsed.data].sort((a, b) => a.periodNumber - b.periodNumber);
  sorted.forEach((rule, index) => {
    if (rule.periodNumber !== index + 1) {
      throw new AppError('bad_request', 'duel period rules must be sequential', 400);
    }
  });
  return sorted;
}

function parseRulesSnapshot(value: unknown): DuelRulesSnapshot {
  const parsed = z
    .object({
      templateId: uuid,
      title: z.string(),
      description: z.string(),
      difficulty: z.enum(['easy', 'medium', 'hard']).default('hard'),
      duelKind: z
        .enum(['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'])
        .default('classic'),
      rhythmVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
      rhythmWindowTraversals: z.literal(2).optional(),
      rhythmBoardContactLimit: z.literal(3).optional(),
      rhythmMinimumSeries: z.literal(4).optional(),
      scoredClockVersion: z.literal(2).optional(),
      shotResultPauseMs: z.literal(1000).optional(),
      marathonWindowMs: z.union([z.literal(4000), z.literal(7000)]).optional(),
      sniperScoring: z.unknown().optional(),
      marathonSpeedStages: timedPlayerSpeedStagesSchema.optional(),
      duelVariant: z.enum(['classic', 'time_attack']).default('classic'),
      rankedEnabled: z.boolean().default(true),
      matchmakingEnabled: z.boolean().default(true),
      matchmakingVenuePolicy: matchmakingVenuePolicySchema.default('neutral_default'),
      totalPeriods: z.number().int().min(1).max(9),
      shotsPerPeriod: z.number().int().min(1).max(100),
      periodDurationMs: z.number().int().min(1000).max(10_800_000),
      breakDurationMs: z.number().int().min(0).max(10_800_000),
      periodRules: z.array(periodRuleSchema).min(1).max(9).optional(),
      challengeTtlMs: z.number().int().min(1000).default(900_000),
      readyDurationMs: z.number().int().min(1000).default(900_000),
      readyNoShowCooldownMs: z.number().int().min(0).default(900_000),
      matchmakingTimeoutMs: z.number().int().min(1000).default(180_000),
      rankedDailyLimit: z.number().int().min(0).default(100),
      rankedSameOpponentLimit: z.number().int().min(0).default(100),
      powerCap: z.number().int().min(0).default(100),
      goalieId: z.string(),
      periodSpeedPresets: z.array(periodPresetSchema).min(1).max(9),
      noInventoryTiming: noInventoryTimingSchema,
      stakeAmount: z.number().int().min(0),
      entryFeeAmount: z.number().int().min(0),
      requiredInventoryItemId: uuid.nullable(),
      inventoryChargesPerPeriod: z.number().int().min(0),
      winPoints: z.number().int().min(0).default(3),
      drawPoints: z.number().int().min(0).default(1),
      winCurrencyReward: z.number().int().min(0).default(0),
      drawCurrencyReward: z.number().int().min(0).default(0),
      winStarReward: z.number().int().min(0).default(0),
      rewardRules: storedDuelRewardRulesSchema.default(DEFAULT_DUEL_REWARD_RULES),
      tournamentLoadoutLifecycleVersion: z.literal(1).optional(),
    })
    .safeParse(value);
  if (!parsed.success) {
    throw new AppError('server_error', 'invalid duel rules snapshot', 500);
  }
  const { rhythmMinimumSeries, rhythmBoardContactLimit, rhythmWindowTraversals, rhythmVersion, tournamentLoadoutLifecycleVersion, sniperScoring, marathonWindowMs, marathonSpeedStages, shotResultPauseMs, scoredClockVersion, ...rules } =
    parsed.data;
  return {
    ...rules,
    ...(marathonWindowMs === undefined ? {} : { marathonWindowMs }),
    ...(marathonSpeedStages === undefined ? {} : { marathonSpeedStages }),
    ...(shotResultPauseMs === undefined ? {} : { shotResultPauseMs }),
    ...(scoredClockVersion === undefined ? {} : { scoredClockVersion }),
    ...(rhythmWindowTraversals === undefined ? {} : {rhythmWindowTraversals}),
    ...(rhythmVersion === undefined ? {} : { rhythmVersion }),
    ...(rhythmMinimumSeries === undefined ? {} : {rhythmMinimumSeries}),
    ...(rhythmBoardContactLimit === undefined ? {} : {rhythmBoardContactLimit}),
    ...(sniperScoring === undefined
      ? {}
      : { sniperScoring: parseMarksmanshipScoringRules(sniperScoring) }),
    ...(tournamentLoadoutLifecycleVersion === undefined
      ? {}
      : { tournamentLoadoutLifecycleVersion }),
    periodRules:
      rules.periodRules ??
      defaultPeriodRules({
        duelKind: rules.duelKind,
        totalPeriods: rules.totalPeriods,
        shotsPerPeriod: rules.shotsPerPeriod,
        periodDurationMs: rules.periodDurationMs,
      }),
  };
}

function arenaDtoFromSnapshot(snapshot: unknown): DuelMatchDTO['arena'] {
  const parsed = z
    .object({
      id: uuid,
      slug: z.string(),
      title: z.string(),
      artworkUrl: z.string(),
      thumbnailUrl: z.string(),
    })
    .safeParse(snapshot);
  if (!parsed.success) {
    throw new AppError('server_error', 'invalid duel arena snapshot', 500);
  }
  return {
    id: parsed.data.id,
    slug: parsed.data.slug,
    title: parsed.data.title,
    artwork_url: parsed.data.artworkUrl,
    thumbnail_url: parsed.data.thumbnailUrl,
  };
}

async function materializeLegacyVenueSnapshot(
  client: PoolClient,
  match: DuelMatchRow,
): Promise<DuelMatchRow> {
  if (
    match.arena_theme_id !== null &&
    match.arena_snapshot !== null &&
    match.venue_policy !== null
  ) {
    return match;
  }
  const { rows } = await client.query<{
    id: string;
    slug: string;
    title: string;
    artwork_url: string;
    thumbnail_url: string;
  }>(
    `select id, slug, title, artwork_url, thumbnail_url
       from arena_theme
      where slug = 'default'
      limit 1`,
  );
  const arena = rows[0];
  if (arena === undefined) {
    throw new AppError('arena_unavailable', 'home arena is unavailable', 503);
  }
  if (!matchRewardStorageCompatible(match)) {
    // NOT VALID constraints still reject any UPDATE of an unsafe old row.
    // Supply the established legacy neutral venue for display without rewriting it.
    return {
      ...match,
      home_user_id: null,
      arena_theme_id: arena.id,
      venue_policy: 'neutral_default',
      arena_snapshot: {
        id: arena.id,
        slug: arena.slug,
        title: arena.title,
        artworkUrl: arena.artwork_url,
        thumbnailUrl: arena.thumbnail_url,
      },
    };
  }
  await client.query(
    `update amateur_duel_match
        set home_user_id = null,
            arena_theme_id = $2,
            arena_snapshot = $3::jsonb,
            venue_policy = 'neutral_default'
      where id = $1
        and (arena_theme_id is null or arena_snapshot is null or venue_policy is null)`,
    [
      match.id,
      arena.id,
      JSON.stringify({
        id: arena.id,
        slug: arena.slug,
        title: arena.title,
        artworkUrl: arena.artwork_url,
        thumbnailUrl: arena.thumbnail_url,
      }),
    ],
  );
  return fetchMatchForUpdate(client, match.id);
}

function getDuelPeriodRule(rules: DuelRulesSnapshot, periodNumber: number): DuelPeriodRule {
  return (
    rules.periodRules.find((rule) => rule.periodNumber === periodNumber) ?? {
      periodNumber,
      mode: rules.duelVariant === 'time_attack' ? 'time_attack' : 'quota',
      durationMs: rules.periodDurationMs,
      shotsLimit: rules.duelVariant === 'time_attack' ? null : rules.shotsPerPeriod,
    }
  );
}

function estimateDuelPlayWindowMs(rules: DuelRulesSnapshot): number {
  const periodDurationMs = Array.from({ length: rules.totalPeriods }, (_, index) =>
    getDuelPeriodRule(rules, index + 1),
  ).reduce((sum, rule) => sum + rule.durationMs, 0);
  const breakDurationMs = Math.max(0, rules.totalPeriods - 1) * rules.breakDurationMs;
  const continueGraceMs = Math.max(0, rules.totalPeriods - 1) * DUEL_INTERMISSION_CONTINUE_GRACE_MS;
  return Math.max(rules.readyDurationMs, periodDurationMs + breakDurationMs + continueGraceMs);
}

function clampSpeed(value: number, min: number, max: number): number {
  return Number(Math.min(max, Math.max(min, value)).toFixed(4));
}

function effectivePeriodSpeedPresets(
  rules: DuelRulesSnapshot,
  effects: InventoryItemEffects,
): DailyPeriodSpeedPreset[] {
  return rules.periodSpeedPresets.map((preset) => ({
    periodNumber: preset.periodNumber,
    goalFrequency: clampSpeed(preset.goalFrequency + effects.goalFrequencyDelta, 0.1, 3),
    goalieFrequency: clampSpeed(preset.goalieFrequency + effects.goalieFrequencyDelta, 0.1, 3),
    shooterFrequency: clampSpeed(preset.shooterFrequency + effects.shooterFrequencyDelta, 0.1, 3),
    puckSpeedPerMs: clampSpeed(preset.puckSpeedPerMs + effects.puckSpeedDelta, 0.2, 5),
  }));
}

function stickEffectsFromInventory(effects: InventoryItemEffects): StickEffects {
  return {
    ...STICK_NEUTRAL,
    shotZoneMultiplier: Math.max(1, effects.shotZoneMultiplier),
  };
}

function durationSeconds(ms: number): number {
  return Math.max(0, Math.round(ms / 1000));
}

async function withTransaction<T>(
  app: { pg: { connect: () => Promise<PoolClient> } },
  fn: (client: PoolClient) => Promise<T>,
  timing?: GameplayRequestTiming,
): Promise<T> {
  timing?.phase('pool_wait');
  const client = await app.pg.connect();
  try {
    timing?.phase('transaction_begin');
    await client.query('begin');
    const result = await fn(client);
    timing?.phase('commit');
    await client.query('commit');
    return result;
  } catch (err) {
    timing?.phase('rollback');
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function fetchTemplate(client: PoolClient, templateId: string): Promise<DuelTemplateRow> {
  const { rows } = await client.query<DuelTemplateRow>(
    `select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
            matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
            period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
            ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
            ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
            stake_amount, entry_fee_amount, required_inventory_item_id,
            inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
            win_star_reward, reward_rules, created_at, updated_at
       from amateur_duel_template
      where id = $1 and deleted_at is null`,
    [templateId],
  );
  const template = rows[0];
  if (!template) throw new AppError('not_found', 'duel template not found', 404);
  return template;
}

function tournamentTemplateFromSnapshot(input: {
  templateId: string;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  snapshot: TournamentDuelTemplateSnapshot;
}): DuelTemplateRow {
  return {
    id: input.templateId,
    title: input.snapshot.title,
    description: input.snapshot.description,
    is_active: true,
    difficulty: input.snapshot.difficulty,
    duel_kind: input.snapshot.duelKind,
    duel_variant: input.snapshot.duelVariant,
    ranked_enabled: input.snapshot.rankedEnabled,
    matchmaking_enabled: input.snapshot.matchmakingEnabled,
    matchmaking_venue_policy: input.snapshot.matchmakingVenuePolicy,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    total_periods: input.snapshot.totalPeriods,
    shots_per_period: input.snapshot.shotsPerPeriod,
    period_duration_ms: input.snapshot.periodDurationMs,
    break_duration_ms: input.snapshot.breakDurationMs,
    challenge_ttl_ms: input.snapshot.challengeTtlMs,
    ready_duration_ms: input.snapshot.readyDurationMs,
    ready_no_show_cooldown_ms: input.snapshot.readyNoShowCooldownMs,
    matchmaking_timeout_ms: input.snapshot.matchmakingTimeoutMs,
    ranked_daily_limit: input.snapshot.rankedDailyLimit,
    ranked_same_opponent_limit: input.snapshot.rankedSameOpponentLimit,
    power_cap: input.snapshot.powerCap,
    goalie_id: input.snapshot.goalieId,
    period_speed_presets: input.snapshot.periodSpeedPresets,
    period_rules: input.snapshot.periodRules,
    stake_amount: 0,
    entry_fee_amount: 0,
    required_inventory_item_id: input.snapshot.requiredInventoryItemId,
    inventory_charges_per_period: input.snapshot.inventoryChargesPerPeriod,
    win_points: input.snapshot.winPoints,
    draw_points: input.snapshot.drawPoints,
    win_currency_reward: input.snapshot.winCurrencyReward,
    draw_currency_reward: input.snapshot.drawCurrencyReward,
    win_star_reward: input.snapshot.winStarReward,
    reward_rules: DEFAULT_DUEL_REWARD_RULES,
    created_at: input.now,
    updated_at: input.now,
  };
}

async function ensureCurrencyAccount(client: PoolClient, userId: string): Promise<void> {
  await client.query(
    `insert into user_currency_account (user_id) values ($1) on conflict do nothing`,
    [userId],
  );
}

async function applyCurrencyDelta(
  client: PoolClient,
  opts: {
    userId: string;
    availableDelta: number;
    reservedDelta: number;
    reason: string;
    matchId: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await ensureCurrencyAccount(client, opts.userId);
  const { rows } = await client.query<{ balance: number; reserved_balance: number }>(
    `update user_currency_account
        set balance = balance + $2,
            reserved_balance = reserved_balance + $3,
            updated_at = now()
      where user_id = $1
        and balance::bigint + $2 between 0 and ${REWARD_AMOUNT_LIMIT}
        and reserved_balance::bigint + $3 between 0 and ${REWARD_AMOUNT_LIMIT}
      returning balance, reserved_balance`,
    [opts.userId, opts.availableDelta, opts.reservedDelta],
  );
  const account = rows[0];
  if (!account) {
    throw new AppError('conflict', 'not enough currency balance', 409);
  }
  await client.query(
    `insert into currency_ledger
       (user_id, reason, available_delta, reserved_delta, balance_after, reserved_after,
        duel_match_id, metadata)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      opts.userId,
      opts.reason,
      opts.availableDelta,
      opts.reservedDelta,
      Number(account.balance),
      Number(account.reserved_balance),
      opts.matchId,
      JSON.stringify(opts.metadata ?? {}),
    ],
  );
}

async function buildLoadoutSnapshot(
  client: PoolClient,
  userId: string,
  selection: LoadoutSelection,
  rules: DuelRulesSnapshot,
  options: {
    reservationPeriods?: number;
    reservedCredits?: ReadonlyMap<string, number>;
    explicitSelection?: boolean;
    requirePositiveResource?: boolean;
    explicitSlots?: LoadoutSelection;
  } = {},
): Promise<LoadoutSnapshot> {
  const selectionProvided =
    selection.stick !== undefined ||
    selection.skates !== undefined ||
    selection.nutrition !== undefined;
  const hasExplicitSelection = options.explicitSelection ?? selectionProvided;
  let resolvedSelection = selection;
  if (!selectionProvided) {
    const { rows } = await client.query<{
      equipped_stick_id: string | null;
      equipped_skates_id: string | null;
      equipped_nutrition_id: string | null;
    }>(
      `select coalesce(equipped_stick_instance_id, equipped_stick_item_id) as equipped_stick_id,
              coalesce(equipped_skates_instance_id, equipped_skates_item_id) as equipped_skates_id,
              coalesce(equipped_nutrition_instance_id, equipped_nutrition_item_id)
                as equipped_nutrition_id
         from user_equipment
        where user_id = $1`,
      [userId],
    );
    const equipment = rows[0];
    if (equipment) {
      resolvedSelection = {
        stick: equipment.equipped_stick_id,
        skates: equipment.equipped_skates_id,
        nutrition: equipment.equipped_nutrition_id,
      };
    }
  }

  const selectedIds = [
    resolvedSelection.stick ?? null,
    resolvedSelection.skates ?? null,
    resolvedSelection.nutrition ?? null,
  ].filter((id): id is string => id !== null);
  if (selectedIds.length === 0) return emptyLoadout(rules.powerCap);

  const { rows } = await client.query<{
    id: string;
    item_id: string;
    instance_id: string | null;
    title: string;
    item_kind: InventoryKind;
    rarity: 'common' | 'rare' | 'epic' | 'legendary';
    power_score: number;
    duel_period_cost: number;
    resource_unit: DuelInventoryResourceUnit;
    low_stock_threshold: number;
    charges_available: number;
    effect_puck_speed_points: number;
    effect_puck_speed_delta: string | number;
    effect_shooter_frequency_delta: string | number;
    effect_goalie_frequency_delta: string | number;
    effect_goal_frequency_delta: string | number;
    effect_shot_zone_multiplier: string | number;
    effect_recovery_delay_ms: number;
    effect_stumble_chance: string | number;
    effect_stumble_ms: number;
    effect_stumble_blocks_per_period: number;
    effect_stumble_interval_min_rolls: string | number;
    effect_stumble_interval_max_rolls: string | number;
    effect_stumble_interval_min_ms: number;
    effect_stumble_interval_max_ms: number;
    effect_stumble_duration_min_ms: number;
    effect_stumble_duration_max_ms: number;
    effect_stumble_offset_min_px: number;
    effect_stumble_offset_max_px: number;
    effect_stumble_recovery_min_ms: number;
    effect_stumble_recovery_max_ms: number;
    effect_nutrition_slowdown_ms: number;
    effect_nutrition_stop_ms: number;
    effect_energy_baseline_speed: string | number;
    effect_fatigue_delay_ms: number;
    effect_fatigue_speed_multiplier: string | number;
    effect_fatigue_grace_ms: number;
    effect_fatigue_slowdown_start_ms: number;
    effect_fatigue_heavy_slowdown_start_ms: number;
    effect_fatigue_stop_start_ms: number;
    effect_fatigue_stop_duration_ms: number;
    effect_fatigue_after_rest_ms: number;
    effect_fatigue_slow_multiplier: string | number;
    effect_fatigue_heavy_multiplier: string | number;
  }>(
    `select coalesce(instance.id, i.id) as id,
            i.id as item_id,
            instance.id as instance_id,
            i.title, i.item_kind, i.rarity, i.power_score, i.duel_period_cost,
            i.resource_unit,
            i.low_stock_threshold,
            case
              when instance.id is not null then instance.charges_available
              else coalesce(legacy.charges_available, 0)
            end::int as charges_available,
            i.effect_puck_speed_points,
            i.effect_puck_speed_delta, i.effect_shooter_frequency_delta,
            i.effect_goalie_frequency_delta, i.effect_goal_frequency_delta,
            i.effect_shot_zone_multiplier, i.effect_recovery_delay_ms,
            i.effect_stumble_chance, i.effect_stumble_ms,
            i.effect_stumble_blocks_per_period,
            i.effect_stumble_interval_min_rolls, i.effect_stumble_interval_max_rolls,
            i.effect_stumble_interval_min_ms, i.effect_stumble_interval_max_ms,
            i.effect_stumble_duration_min_ms, i.effect_stumble_duration_max_ms,
            i.effect_stumble_offset_min_px, i.effect_stumble_offset_max_px,
            i.effect_stumble_recovery_min_ms, i.effect_stumble_recovery_max_ms,
            i.effect_nutrition_slowdown_ms, i.effect_nutrition_stop_ms,
            i.effect_energy_baseline_speed,
            i.effect_fatigue_delay_ms, i.effect_fatigue_speed_multiplier,
            i.effect_fatigue_grace_ms, i.effect_fatigue_slowdown_start_ms,
            i.effect_fatigue_heavy_slowdown_start_ms, i.effect_fatigue_stop_start_ms,
            i.effect_fatigue_stop_duration_ms, i.effect_fatigue_after_rest_ms,
            i.effect_fatigue_slow_multiplier, i.effect_fatigue_heavy_multiplier
       from admin_inventory_items i
       left join lateral (
         select owned.id, owned.charges_available
           from user_inventory_instance owned
          where owned.user_id = $1
            and owned.inventory_item_id = i.id
            and (owned.id = any($2::uuid[]) or i.id = any($2::uuid[]))
          order by case when owned.id = any($2::uuid[]) then 0 else 1 end,
                   case when owned.charges_available > 0 then 0 else 1 end,
                   owned.created_at,
                   owned.id
          limit 1
       ) instance on true
       left join user_inventory_item legacy
         on legacy.inventory_item_id = i.id and legacy.user_id = $1 and instance.id is null
      where (i.id = any($2::uuid[]) or instance.id = any($2::uuid[]))
        and i.deleted_at is null`,
    [userId, selectedIds],
  );

  const byId = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    byId.set(row.id, row);
    byId.set(row.item_id, row);
  }
  const requested: Array<{ kind: InventoryKind; id: string | null | undefined }> = [
    { kind: 'stick', id: resolvedSelection.stick },
    { kind: 'skates', id: resolvedSelection.skates },
    { kind: 'nutrition', id: resolvedSelection.nutrition },
  ];
  const items: LoadoutItemSnapshot[] = [];
  for (const requestedItem of requested) {
    if (!requestedItem.id) continue;
    const row = byId.get(requestedItem.id);
    const explicit = options.explicitSlots
      ? options.explicitSlots[requestedItem.kind] !== undefined : hasExplicitSelection;
    if (!row || row.item_kind !== requestedItem.kind) {
      if (!explicit) continue;
      throw new AppError('conflict', `invalid ${requestedItem.kind} loadout item`, 409);
    }
    const chargesReserved =
      Number(row.duel_period_cost) * (options.reservationPeriods ?? rules.totalPeriods);
    const reservationCredit = options.reservedCredits?.get(row.id) ?? 0;
    const resourceAvailable = Number(row.charges_available) + reservationCredit;
    if (
      (chargesReserved > 0 && resourceAvailable < chargesReserved) ||
      (options.requirePositiveResource === true && chargesReserved === 0 && resourceAvailable <= 0)
    ) {
      if (!explicit) continue;
      throw new AppError('conflict', 'not enough inventory charges for duel loadout', 409);
    }
    const effectPuckSpeedDelta = numberFromUnknown(row.effect_puck_speed_delta);
    const effectPuckSpeedPoints = puckSpeedPointsFromValues(
      row.effect_puck_speed_points,
      effectPuckSpeedDelta,
    );
    const timing: DuelInventoryTiming = {
      stumbleIntervalMinRolls: Number(row.effect_stumble_interval_min_rolls),
      stumbleIntervalMaxRolls: Number(row.effect_stumble_interval_max_rolls),
      stumbleIntervalMinMs: Number(row.effect_stumble_interval_min_ms),
      stumbleIntervalMaxMs: Number(row.effect_stumble_interval_max_ms),
      stumbleDurationMinMs: Number(row.effect_stumble_duration_min_ms),
      stumbleDurationMaxMs: Number(row.effect_stumble_duration_max_ms),
      stumbleOffsetMinPx: Number(row.effect_stumble_offset_min_px),
      stumbleOffsetMaxPx: Number(row.effect_stumble_offset_max_px),
      stumbleRecoveryMinMs: Number(row.effect_stumble_recovery_min_ms),
      stumbleRecoveryMaxMs: Number(row.effect_stumble_recovery_max_ms),
      nutritionSlowdownMs: Number(row.effect_nutrition_slowdown_ms),
      nutritionStopMs: Number(row.effect_nutrition_stop_ms),
      energyBaselineSpeed: Number(row.effect_energy_baseline_speed),
      fatigueDelayMs: Number(row.effect_fatigue_delay_ms),
      fatigueSpeedMultiplier: Number(row.effect_fatigue_speed_multiplier),
      fatigueGraceMs: Number(row.effect_fatigue_grace_ms),
      fatigueSlowdownStartMs: Number(row.effect_fatigue_slowdown_start_ms),
      fatigueHeavySlowdownStartMs: Number(row.effect_fatigue_heavy_slowdown_start_ms),
      fatigueStopStartMs: Number(row.effect_fatigue_stop_start_ms),
      fatigueStopDurationMs: Number(row.effect_fatigue_stop_duration_ms),
      fatigueAfterRestMs: Number(row.effect_fatigue_after_rest_ms),
      fatigueSlowMultiplier: Number(row.effect_fatigue_slow_multiplier),
      fatigueHeavyMultiplier: Number(row.effect_fatigue_heavy_multiplier),
    };
    items.push({
      id: row.id,
      itemId: row.item_id,
      instanceId: row.instance_id,
      kind: row.item_kind,
      title: row.title,
      rarity: row.rarity,
      powerScore: Number(row.power_score),
      duelPeriodCost: Number(row.duel_period_cost),
      chargesReserved,
      resourceUnit: row.resource_unit,
      lowStockThreshold: Number(row.low_stock_threshold),
      resourceAvailable,
      effectPuckSpeedPoints,
      timing,
      effects: {
        puckSpeedPoints: effectPuckSpeedPoints,
        puckSpeedDelta: effectPuckSpeedDelta,
        shooterFrequencyDelta: numberFromUnknown(row.effect_shooter_frequency_delta),
        goalieFrequencyDelta: numberFromUnknown(row.effect_goalie_frequency_delta),
        goalFrequencyDelta: numberFromUnknown(row.effect_goal_frequency_delta),
        shotZoneMultiplier: numberFromUnknown(row.effect_shot_zone_multiplier, 1),
        recoveryDelayMs: Number(row.effect_recovery_delay_ms),
        stumbleChance: numberFromUnknown(row.effect_stumble_chance),
        stumbleMs: Number(row.effect_stumble_ms),
        stumbleBlocksPerPeriod: Number(row.effect_stumble_blocks_per_period),
        ...timing,
      },
    });
  }

  const powerScore = items.reduce((sum, item) => sum + item.powerScore, 0);
  if (rules.rankedEnabled && powerScore > rules.powerCap) {
    if (!hasExplicitSelection) return emptyLoadout(rules.powerCap);
    throw new AppError('conflict', 'duel loadout exceeds power cap', 409);
  }
  return { items, powerScore, powerCap: rules.powerCap };
}

function loadoutSelectionFromSnapshot(loadout: LoadoutSnapshot): LoadoutSelection {
  return {
    stick: loadout.items.find((item) => item.kind === 'stick')?.id ?? null,
    skates: loadout.items.find((item) => item.kind === 'skates')?.id ?? null,
    nutrition: loadout.items.find((item) => item.kind === 'nutrition')?.id ?? null,
  };
}

async function profileEquipmentSelection(
  client: PoolClient,
  userId: string,
): Promise<EquipmentSelection> {
  const { rows } = await client.query<{
    stick: string | null;
    skates: string | null;
    nutrition: string | null;
  }>(
    `select coalesce(equipped_stick_instance_id, equipped_stick_item_id) as stick,
            coalesce(equipped_skates_instance_id, equipped_skates_item_id) as skates,
            coalesce(equipped_nutrition_instance_id, equipped_nutrition_item_id) as nutrition
       from user_equipment where user_id = $1`,
    [userId],
  );
  return rows[0] ?? { stick: null, skates: null, nutrition: null };
}

function unconsumedReservationItems(loadout: LoadoutSnapshot, report: InventoryPeriodReport[]) {
  const startPeriod = loadout.reservationStartPeriod ?? 1;
  return loadout.items.map((item) => {
    const consumed = report
      .filter((period) => period.periodNumber >= startPeriod)
      .flatMap((period) => period.consumed)
      .filter((entry) => entry.id === item.id)
      .reduce((sum, entry) => sum + entry.charges, 0);
    return { ...item, chargesReserved: Math.max(0, item.chargesReserved - consumed) };
  });
}

async function nextOrdinaryPeriodLoadout(
  client: PoolClient,
  participant: DuelParticipantRow,
  rules: DuelRulesSnapshot,
  changes: LoadoutSelection,
): Promise<{ loadout: LoadoutSnapshot; previous: LoadoutItemSnapshot[]; changed: boolean }> {
  const current = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
  if (participant.career_plan) return { loadout: current, previous: [], changed: false };
  const profile = await profileEquipmentSelection(client, participant.user_id);
  const selected = mergeEquipmentSelection(
    loadoutSelectionFromSnapshot(current) as EquipmentSelection,
    current.profileSelection ?? null,
    profile,
    changes,
  );
  const previous = unconsumedReservationItems(
    current,
    inventoryReportFromUnknown(participant.inventory_report),
  );
  if (
    !equipmentSelectionChanged(
      loadoutSelectionFromSnapshot(current) as EquipmentSelection,
      selected,
    )
  ) {
    return { loadout: { ...current, profileSelection: profile }, previous, changed: false };
  }
  const reservedCredits = new Map<string, number>();
  for (const item of previous) {
    reservedCredits.set(item.id, item.chargesReserved);
    reservedCredits.set(item.itemId, item.chargesReserved);
  }
  const loadout = await buildLoadoutSnapshot(client, participant.user_id, selected, rules, {
    reservationPeriods: rules.totalPeriods - participant.current_period,
    reservedCredits,
    explicitSelection: Object.keys(changes).length > 0,
  });
  return {
    loadout: {
      ...loadout,
      profileSelection: profile,
      reservationStartPeriod: participant.current_period + 1,
    },
    previous,
    changed: true,
  };
}

async function buildTournamentLoadoutSnapshot(
  client: PoolClient,
  input: {
    matchId: string;
    userId: string;
    selection: LoadoutSelection;
    rules: DuelRulesSnapshot;
    careerGear: boolean;
    previousBoundaryLoadout: LoadoutSnapshot | null;
    previousGameLoadout?: LoadoutSnapshot | null;
  },
): Promise<LoadoutSnapshot> {
  const profile = await profileEquipmentSelection(client, input.userId);
  const previous = input.previousBoundaryLoadout ?? input.previousGameLoadout ?? null;
  const selected = mergeEquipmentSelection(
    previous ? (loadoutSelectionFromSnapshot(previous) as EquipmentSelection) : profile,
    previous?.profileSelection ?? null,
    profile,
    input.selection,
  );
  const reservedCredits = new Map<string, number>();
  for (const item of input.previousBoundaryLoadout?.items ?? []) {
    reservedCredits.set(item.id, item.chargesReserved);
    reservedCredits.set(item.itemId, item.chargesReserved);
  }
  const loadout = await buildLoadoutSnapshot(client, input.userId, selected, input.rules, {
    reservationPeriods: 1,
    reservedCredits,
    explicitSelection: Object.keys(input.selection).length > 0,
    // Changing a stick must not make depleted inherited gear an explicit request.
    ...(input.careerGear || (isExpressOrMix(input.rules.duelKind) && input.rules.scoredClockVersion === 2)
      ? { explicitSlots: input.selection } : {}),
    requirePositiveResource: true,
  });
  return { ...loadout, profileSelection: profile };
}

function sameLoadoutSelection(left: LoadoutSnapshot, right: LoadoutSnapshot): boolean {
  const selection = (loadout: LoadoutSnapshot) =>
    loadout.items
      .map((item) => `${item.kind}:${item.id}`)
      .sort()
      .join('|');
  return selection(left) === selection(right);
}

function loadoutWithActiveShotStick(
  current: LoadoutSnapshot,
  stickOnly: LoadoutSnapshot,
  rules: DuelRulesSnapshot,
): LoadoutSnapshot {
  const nextStick = stickOnly.items.find((item) => item.kind === 'stick');
  if (nextStick) {
    if (nextStick.resourceUnit !== 'shot') {
      throw new AppError(
        'conflict',
        'only shot-resource sticks can be switched during a duel',
        409,
      );
    }
    if (nextStick.resourceAvailable <= 0) {
      throw new AppError('conflict', 'selected duel stick has no shots available', 409);
    }
  }
  const items = [
    ...current.items.filter((item) => item.kind !== 'stick'),
    ...(nextStick ? [nextStick] : []),
  ];
  const powerScore = items.reduce((sum, item) => sum + item.powerScore, 0);
  if (rules.rankedEnabled && powerScore > rules.powerCap) {
    throw new AppError('conflict', 'duel loadout exceeds power cap', 409);
  }
  return { ...current, items, powerScore, powerCap: rules.powerCap };
}

async function syncLegacyInventoryAggregate(
  client: PoolClient,
  userId: string,
  itemId: string,
): Promise<void> {
  const { rows } = await client.query<{ charges_available: number; charges_reserved: number }>(
    `select coalesce(sum(charges_available), 0)::int as charges_available,
            coalesce(sum(charges_reserved), 0)::int as charges_reserved
       from user_inventory_instance
      where user_id = $1 and inventory_item_id = $2`,
    [userId, itemId],
  );
  const aggregate = rows[0] ?? { charges_available: 0, charges_reserved: 0 };
  await client.query(
    `insert into user_inventory_item
       (user_id, inventory_item_id, charges_available, charges_reserved, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (user_id, inventory_item_id)
     do update
       set charges_available = excluded.charges_available,
           charges_reserved = excluded.charges_reserved,
           updated_at = now()`,
    [userId, itemId, Number(aggregate.charges_available), Number(aggregate.charges_reserved)],
  );
}

async function reserveLoadoutInventory(
  client: PoolClient,
  userId: string,
  matchId: string,
  loadout: LoadoutSnapshot,
): Promise<void> {
  for (const item of loadout.items) {
    if (item.chargesReserved <= 0) continue;
    if (item.instanceId) {
      const { rows } = await client.query<{ charges_available: number; charges_reserved: number }>(
        `update user_inventory_instance
            set charges_available = charges_available - $3,
                charges_reserved = charges_reserved + $3,
                updated_at = now()
          where user_id = $1
            and id = $2
            and charges_available >= $3
          returning charges_available, charges_reserved`,
        [userId, item.instanceId, item.chargesReserved],
      );
      if (!rows[0]) {
        throw new AppError('conflict', 'not enough inventory charges for duel loadout', 409);
      }
      await syncLegacyInventoryAggregate(client, userId, item.itemId);
    } else {
      const { rows } = await client.query<{ charges_available: number; charges_reserved: number }>(
        `update user_inventory_item
            set charges_available = charges_available - $3,
                charges_reserved = charges_reserved + $3,
                updated_at = now()
          where user_id = $1
            and inventory_item_id = $2
            and charges_available >= $3
          returning charges_available, charges_reserved`,
        [userId, item.itemId, item.chargesReserved],
      );
      if (!rows[0]) {
        throw new AppError('conflict', 'not enough inventory charges for duel loadout', 409);
      }
    }
    await appendEvent(client, userId, 'amateur_duel_inventory_reserved', {
      match_id: matchId,
      inventory_item_id: item.itemId,
      inventory_instance_id: item.instanceId,
      charges: item.chargesReserved,
    });
  }
}

async function consumeInventoryForPeriod(
  client: PoolClient,
  participant: DuelParticipantRow,
  rules: DuelRulesSnapshot,
): Promise<void> {
  const loadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
  const consumed: InventoryPeriodReport['consumed'] = [];
  if (loadout.items.length === 0) {
    return;
  }
  for (const item of loadout.items) {
    if (item.resourceUnit !== 'period') continue;
    if (item.duelPeriodCost <= 0) continue;
    if (item.instanceId) {
      await client.query(
        `update user_inventory_instance
            set charges_reserved = charges_reserved - $3,
                updated_at = now()
          where user_id = $1
            and id = $2
            and charges_reserved >= $3`,
        [participant.user_id, item.instanceId, item.duelPeriodCost],
      );
      await syncLegacyInventoryAggregate(client, participant.user_id, item.itemId);
    } else {
      await client.query(
        `update user_inventory_item
            set charges_reserved = charges_reserved - $3,
                updated_at = now()
          where user_id = $1
            and inventory_item_id = $2
            and charges_reserved >= $3`,
        [participant.user_id, item.itemId, item.duelPeriodCost],
      );
    }
    const alreadyConsumed = inventoryReportFromUnknown(participant.inventory_report)
      .filter((period) => period.periodNumber >= (loadout.reservationStartPeriod ?? 1))
      .flatMap((period) => period.consumed)
      .filter((entry) => entry.id === item.id)
      .reduce((sum, entry) => sum + entry.charges, 0);
    const remainingReserved = Math.max(
      0,
      item.chargesReserved - alreadyConsumed - item.duelPeriodCost,
    );
    consumed.push({
      id: item.id,
      itemId: item.itemId,
      instanceId: item.instanceId,
      kind: item.kind,
      title: item.title,
      charges: item.duelPeriodCost,
      remainingReserved,
    });
  }
  const periodReport: InventoryPeriodReport = {
    periodNumber: participant.current_period + 1,
    consumed,
  };
  const report = mergeInventoryReport(
    inventoryReportFromUnknown(participant.inventory_report),
    periodReport.periodNumber,
    periodReport.consumed,
  );
  const consumedCharges = consumed.reduce((sum, item) => sum + item.charges, 0);
  await client.query(
    `update amateur_duel_participant
        set consumed_inventory_charges = consumed_inventory_charges + $3,
            inventory_report = $4,
            updated_at = now()
      where match_id = $1 and user_id = $2`,
    [participant.match_id, participant.user_id, consumedCharges, JSON.stringify(report)],
  );
}

async function consumeInventoryForShot(
  client: PoolClient,
  participant: DuelParticipantRow,
  loadout: LoadoutSnapshot,
  reportBeforeShot: InventoryPeriodReport[],
  consumedTotals: {
    skatesConsumed: number;
    nutritionConsumed: number;
    consumeShot?: boolean;
  },
): Promise<void> {
  const periodNumber = participant.current_period;
  const consumed: InventoryPeriodReport['consumed'] = [];
  let consumedInventoryChargesDelta = 0;

  for (const item of loadout.items) {
    if (item.resourceUnit === 'period') continue;
    // Tournament period selections already contain the remaining stock after prior periods.
    const consumedBeforePeriod = participant.tournament_keeper?.classic && participant.tournament_loadout_period === periodNumber
      ? 0 : consumedBeforePeriodItem(reportBeforeShot, periodNumber, item.id);
    const previous = consumedForPeriodItem(reportBeforeShot, periodNumber, item.id);
    const availableForPeriod = Math.max(0, item.resourceAvailable - consumedBeforePeriod);
    let target = previous;
    if (item.resourceUnit === 'shot') {
      target =
        consumedTotals.consumeShot !== false && previous < availableForPeriod
          ? previous + 1
          : previous;
    } else if (item.resourceUnit === 'distance') {
      target = consumedTotals.skatesConsumed;
    } else if (item.resourceUnit === 'energy_ms') {
      target = consumedTotals.nutritionConsumed;
    }
    target = Math.min(availableForPeriod, Math.max(previous, target));
    let delta = roundInventoryCharge(target - previous);
    if (delta <= 0) continue;

    const integerBefore = Math.floor(previous);
    const integerAfter = Math.floor(target);
    const availableDelta =
      item.resourceUnit === 'shot' || item.resourceUnit === 'energy_ms'
        ? Math.ceil(delta)
        : Math.max(0, integerAfter - integerBefore);
    // Keep the old condition report for replay. Career debits have a separate receipt.
    const careerDebit = participant.tournament_keeper?.tournamentGear && item.instanceId;
    if (availableDelta > 0 && !participant.career_plan && !careerDebit) {
      let { rowCount } = item.instanceId
        ? await client.query(
            `update user_inventory_instance
                set charges_available = charges_available - $3,
                    updated_at = now()
              where user_id = $1
                and id = $2
                and charges_available >= $3`,
            [participant.user_id, item.instanceId, availableDelta],
          )
        : await client.query(
            `update user_inventory_item
                set charges_available = charges_available - $3,
                    updated_at = now()
              where user_id = $1
                and inventory_item_id = $2
                and charges_available >= $3`,
            [participant.user_id, item.itemId, availableDelta],
          );
      if (rowCount === 0) {
        if (consumedTotals.consumeShot !== false) {
          throw new AppError('conflict', 'not enough inventory resource for duel shot', 409);
        }
        const available = item.instanceId
          ? await client.query<{ charges_available: number }>(
              `select charges_available
                 from user_inventory_instance
                where user_id = $1 and id = $2
                for update`,
              [participant.user_id, item.instanceId],
            )
          : await client.query<{ charges_available: number }>(
              `select charges_available
                 from user_inventory_item
                where user_id = $1 and inventory_item_id = $2
                for update`,
              [participant.user_id, item.itemId],
            );
        const availableToConsume = Math.min(
          availableDelta,
          Math.max(0, Number(available.rows[0]?.charges_available ?? 0)),
        );
        if (availableToConsume > 0) {
          rowCount = item.instanceId
            ? (
                await client.query(
                  `update user_inventory_instance
                      set charges_available = charges_available - $3,
                          updated_at = now()
                    where user_id = $1 and id = $2`,
                  [participant.user_id, item.instanceId, availableToConsume],
                )
              ).rowCount
            : (
                await client.query(
                  `update user_inventory_item
                      set charges_available = charges_available - $3,
                          updated_at = now()
                    where user_id = $1 and inventory_item_id = $2`,
                  [participant.user_id, item.itemId, availableToConsume],
                )
              ).rowCount;
        }
        if (availableToConsume < availableDelta) {
          delta = roundInventoryCharge(Math.min(delta, availableToConsume));
          target = roundInventoryCharge(previous + delta);
        }
        if (delta <= 0) continue;
        consumedInventoryChargesDelta += availableToConsume;
      } else {
        consumedInventoryChargesDelta += availableDelta;
      }
      if (item.instanceId && rowCount !== 0) {
        await syncLegacyInventoryAggregate(client, participant.user_id, item.itemId);
      }
    }

    consumed.push({
      id: item.id,
      itemId: item.itemId,
      instanceId: item.instanceId,
      kind: item.kind,
      title: item.title,
      charges: delta,
      remainingReserved: roundInventoryCharge(
        Math.max(0, item.resourceAvailable - consumedBeforePeriod - target),
      ),
    });
  }

  if (consumed.length === 0) return;
  const nextReport = mergeInventoryReport(reportBeforeShot, periodNumber, consumed);
  await client.query(
    `update amateur_duel_participant
        set consumed_inventory_charges = consumed_inventory_charges + $3,
            inventory_report = $4,
            updated_at = now()
      where match_id = $1 and user_id = $2`,
    [
      participant.match_id,
      participant.user_id,
      consumedInventoryChargesDelta,
      JSON.stringify(nextReport),
    ],
  );
}

function usesAccuracyTiebreaker(rules: DuelRulesSnapshot): boolean {
  return (
    rules.duelKind === 'express' || rules.periodRules.every((rule) => rule.mode === 'time_attack')
  );
}

function compareAccuracy(
  a: Pick<DuelParticipantRow, 'goals' | 'shots_taken'>,
  b: Pick<DuelParticipantRow, 'goals' | 'shots_taken'>,
): number {
  const aShots = Math.max(0, Number(a.shots_taken));
  const bShots = Math.max(0, Number(b.shots_taken));
  const aGoals = Math.max(0, Number(a.goals));
  const bGoals = Math.max(0, Number(b.goals));
  const left = aGoals * (bShots === 0 ? 1 : bShots);
  const right = bGoals * (aShots === 0 ? 1 : aShots);
  return Math.sign(left - right);
}

async function resolveActiveTournamentAttemptOutcome(
  client: PoolClient,
  match: DuelMatchRow,
  challenger: DuelParticipantRow,
  opponent: DuelParticipantRow,
): Promise<{ outcome: DuelOutcome; winnerUserId: string | null } | null> {
  if (
    match.source !== 'tournament' ||
    !(await hasActiveTournamentAttemptForDuel(client, match.id))
  ) {
    return null;
  }
  const attempt = await client.query<{ duel_kind: string | null }>(
    `select result_snapshot->>'duelKind' as duel_kind
       from tournament_fixture_attempt
      where amateur_duel_match_id = $1 and status = 'active'
      limit 1`,
    [match.id],
  );
  const format = attempt.rows[0]?.duel_kind;
  if (
    format !== 'express' &&
    format !== 'mix' &&
    format !== 'express_plus' &&
    format !== 'classic'
  ) {
    throw new AppError('configuration_error', 'attempt duel format is not configured', 409);
  }
  const resolution = resolveTournamentDuelResult({
    format,
    home: {
      goals: Number(challenger.goals),
      accuracyPercent:
        Number(challenger.shots_taken) > 0
          ? (Number(challenger.goals) / Number(challenger.shots_taken)) * 100
          : 0,
      activeElapsedMs: Number(challenger.active_duration_ms),
    },
    away: {
      goals: Number(opponent.goals),
      accuracyPercent:
        Number(opponent.shots_taken) > 0
          ? (Number(opponent.goals) / Number(opponent.shots_taken)) * 100
          : 0,
      activeElapsedMs: Number(opponent.active_duration_ms),
    },
  });
  if (resolution === 'home_win') {
    return { outcome: 'challenger_win', winnerUserId: challenger.user_id };
  }
  if (resolution === 'away_win') {
    return { outcome: 'opponent_win', winnerUserId: opponent.user_id };
  }
  return { outcome: 'draw', winnerUserId: null };
}

async function lockMatchRewardRecipients(client: PoolClient, matchIds: string[]): Promise<void> {
  if (matchIds.length === 0) return;
  const identities = await client.query<{
    source: string;
    challenger_user_id: string;
    opponent_user_id: string;
  }>(
    'select source,challenger_user_id,opponent_user_id from amateur_duel_match where id=any($1::uuid[])',
    [matchIds],
  );
  if (identities.rows.some((row) => row.source !== 'tournament')) await lockRatingLifecycle(client);
  const tournaments = await client.query<{ tournament_id: string }>(
    `select distinct f.tournament_id from tournament_fixture f
       join tournament_fixture_segment s on s.fixture_id=f.id where s.duel_match_id=any($1::uuid[]) order by f.tournament_id`,
    [matchIds],
  );
  for (const row of tournaments.rows) await lockTournament(client, row.tournament_id);
  await client.query(
    'select m.id from amateur_duel_match m where m.id=any($1::uuid[]) order by m.id for update of m',
    [matchIds],
  );
  const tournamentUsers = tournaments.rows.length === 0 ? [] : (
    await client.query<{ user_id: string }>(
      'select user_id from tournament_participant where tournament_id=any($1::uuid[])',
      [tournaments.rows.map((row) => row.tournament_id)],
    )
  ).rows;
  // A final can pay players outside this duel. Batch readers must acquire their
  // entire recipient set before the first match, not extend locks in recent order.
  // Balance/experience writes must serialize, while unrelated shot FK checks may proceed.
  await client.query('select id from users where id = any($1::uuid[]) order by id for no key update', [
    [
      ...identities.rows.flatMap((row) => [row.challenger_user_id, row.opponent_user_id]),
      ...tournamentUsers.map((row) => row.user_id),
    ],
  ]);
}

async function fetchMatchForUpdate(client: PoolClient, matchId: string): Promise<DuelMatchRow> {
  return fetchMatchSnapshot(client, matchId, true);
}

async function fetchMatchSnapshot(client: PoolClient, matchId: string, forUpdate = false): Promise<DuelMatchRow> {
  if (forUpdate) await lockMatchRewardRecipients(client, [matchId]);
  const { rows } = await client.query<DuelMatchRow>(
    `select m.*, cu.display_name as challenger_name, cu.avatar_url as challenger_avatar_url,
            cu.last_seen_at as challenger_last_seen_at,
            ou.display_name as opponent_name, ou.avatar_url as opponent_avatar_url,
            ou.last_seen_at as opponent_last_seen_at
       from amateur_duel_match m
       join users cu on cu.id = m.challenger_user_id
       join users ou on ou.id = m.opponent_user_id
      where m.id = $1
      ${forUpdate ? 'for update of m' : ''}`,
    [matchId],
  );
  const match = rows[0];
  if (!match) throw new AppError('not_found', 'duel match not found', 404);
  return match;
}

async function assertTournamentDuelVisible(client: PoolClient, match: DuelMatchRow): Promise<void> {
  if (match.source !== 'tournament') return;
  const feature = await client.query<{ enabled: boolean }>(
    `select coalesce((value #>> '{}')::boolean, false) as enabled
       from game_settings where key = 'tournaments.enabled'`,
  );
  if (feature.rows[0]?.enabled !== true) {
    throw new AppError('not_found', 'duel match not found', 404);
  }
}

async function fetchVisibleMatchForUpdate(
  client: PoolClient,
  matchId: string,
): Promise<DuelMatchRow> {
  const match = await fetchMatchForUpdate(client, matchId);
  await assertTournamentDuelVisible(client, match);
  return match;
}

async function assertTournamentDuelPlayable(
  client: PoolClient,
  match: DuelMatchRow,
): Promise<void> {
  if (match.source === 'tournament') {
    const playable = await client.query<{ playable: boolean }>(
      `select exists(
         select 1
           from tournament_fixture_segment segment
           join tournament_fixture fixture on fixture.id = segment.fixture_id
           join tournament on tournament.id = fixture.tournament_id
           left join tournament_playoff_series series on series.id = fixture.series_id
          where segment.duel_match_id = $1
            and segment.status in ('scheduled', 'active')
            and fixture.status in ('scheduled', 'open', 'active')
            and tournament.status in ('regular', 'playoff')
            and (series.id is null or series.status in ('scheduled', 'active'))
       ) as playable`,
      [match.id],
    );
    if (playable.rows[0]?.playable !== true) {
      throw new AppError('conflict', 'tournament duel is not playable', 409);
    }
  }
}

async function fetchPlayableMatchForUpdate(
  client: PoolClient,
  matchId: string,
): Promise<DuelMatchRow> {
  const match = await fetchVisibleMatchForUpdate(client, matchId);
  await assertTournamentDuelPlayable(client, match);
  return match;
}

function isTerminalMatchStatus(status: MatchStatus): boolean {
  return status === 'settled' || status === 'cancelled' || status === 'expired';
}

async function fetchParticipants(
  client: PoolClient,
  matchId: string,
): Promise<DuelParticipantRow[]> {
  const { rows } = await client.query<DuelParticipantRow>(
    `select match_id, user_id, side, state, ready_at, loadout_snapshot, current_period, career_plan, tournament_keeper, sniper_points, aim,
            period_started_at, break_started_at, completed_at, shots_taken, goals, active_duration_ms,
            stake_reserved, entry_fee_paid, reserved_inventory_item_id,
            reserved_inventory_charges, consumed_inventory_charges,
            inventory_effects_snapshot, inventory_report, result_points, experience_snapshot,
            tournament_loadout_period, tournament_loadout_version,
            tournament_loadout_confirmed_at, period_paused_ms, period_paused_at, recovery_until, fight_aid_until,
            result_paused_ms, result_pause_starts_at, result_pause_ends_at,
            coalesce((select (m.rules_snapshot->>'scoredClockVersion')::int <> 2
              from amateur_duel_match m where m.id=match_id),true) as result_pause_stops_period
       from amateur_duel_participant
      where match_id = $1
      order by side`,
    [matchId],
  );
  return rows;
}

async function fetchCurrentPeriodStats(
  client: PoolClient,
  matchId: string,
  userId: string,
  periodNumber: number,
): Promise<{ shots: number; goals: number }> {
  const { rows } = await client.query<{ shots: string; goals: string }>(
    `select count(*)::int as shots,
            count(*) filter (where server_result = 'goal')::int as goals
       from shot_session
      where mode = 'amateur_duel'
        and amateur_duel_match_id = $1
        and user_id = $2
        and period_number = $3`,
    [matchId, userId, periodNumber],
  );
  return {
    shots: Number(rows[0]?.shots ?? 0),
    goals: Number(rows[0]?.goals ?? 0),
  };
}

async function fetchRecentPeriods(client: PoolClient, matchId: string) {
  const { rows } = await client.query<PeriodLogRow & { user_id: string }>(
    `select user_id, period_number, shots_taken, goals, duration_ms, closed_reason, ended_at
       from amateur_duel_period_log
      where match_id = $1
      order by period_number`,
    [matchId],
  );
  return rows;
}

function periodLogDto(period: PeriodLogRow): DuelMatchStateDTO['recent_periods'][number] {
  return {
    period_number: period.period_number,
    shots_taken: period.shots_taken,
    goals: period.goals,
    duration_ms: period.duration_ms,
    closed_reason: period.closed_reason,
    ended_at: period.ended_at.toISOString(),
  };
}

async function closeParticipantPeriod(
  client: PoolClient,
  participant: DuelParticipantRow,
  rules: DuelRulesSnapshot,
  now: Date,
  reason: 'quota' | 'timeout' | 'window_end',
): Promise<boolean> {
  if (participant.period_started_at === null) return false;
  const durationMs = getParticipantClock(participant, getDuelPeriodRule(rules, participant.current_period).durationMs, now.getTime()).periodElapsedMs;
  const loadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
  const inventoryReport = inventoryReportFromUnknown(participant.inventory_report);
  const classic = shotPlan(participant)?.classic;
  const last = shotPlan(participant)?.lastShot;
  const skatingMs = classic
    ? restoreScoredSceneClocks(durationMs, last, last?.flightMs ?? 0).shooter_elapsed_ms
    : null;
  if (loadout.items.some((item) => item.resourceUnit !== 'period')) {
    const effects = effectsFromUnknown(participant.inventory_effects_snapshot);
    const basePeriodSpeeds = rules.periodSpeedPresets.find(
      (preset) => preset.periodNumber === participant.current_period,
    );
    const periodSpeeds = effectivePeriodSpeedPresets(
      rules,
      periodSpeedEffectsForLoadout(effects, loadout),
    ).find((preset) => preset.periodNumber === participant.current_period);
    if (!basePeriodSpeeds || !periodSpeeds) {
      throw new AppError('server_error', 'missing duel period speeds', 500);
    }
    const condition = getTimedDuelPlayerCondition({
      seed: (await fetchMatchForUpdate(client, participant.match_id)).match_seed,
      userId: participant.user_id,
      periodNumber: participant.current_period,
      elapsedMs: durationMs,
      movementDistancePx: movementDistancePxForElapsed(durationMs, periodSpeeds.shooterFrequency),
      baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
      baselineShooterSpeed: basePeriodSpeeds.shooterFrequency,
      currentShooterSpeed: periodSpeeds.shooterFrequency,
      loadout: conditionLoadoutFromSnapshot(
        loadout,
        inventoryReport,
        participant.current_period,
        rules,
      ),
    }, rules.marathonSpeedStages, durationMs);
    await consumeInventoryForShot(client, participant, loadout, inventoryReport, {
      // Report the same distance as settlement, excluding flight and result pauses.
      skatesConsumed: classic && skatingMs !== null
        ? classicCondition(classic, skatingMs).skatesConsumed
        : condition.skatesConsumed,
      nutritionConsumed: condition.nutritionConsumed,
      consumeShot: false,
    });
  }
  const stats = await fetchCurrentPeriodStats(
    client,
    participant.match_id,
    participant.user_id,
    participant.current_period,
  );
  const endedAt = now;
  const insertedPeriod = await client.query(
    `insert into amateur_duel_period_log
       (match_id, user_id, period_number, started_at, ended_at, shots_taken, goals,
        duration_ms, closed_reason, career_movement_ms, career_skating_ms)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     on conflict (match_id, user_id, period_number) do nothing`,
    [
      participant.match_id,
      participant.user_id,
      participant.current_period,
      participant.period_started_at,
      endedAt,
      stats.shots,
      stats.goals,
      durationMs,
      reason,
      participant.result_pause_stops_period
        ? durationMs
        : Math.max(0, durationMs - elapsedResultPauseMs(
            { ...participant, result_pause_stops_period: true }, now.getTime(),
          )),
      skatingMs,
    ],
  );

  if (insertedPeriod.rowCount && participant.career_plan?.classic) {
    const match = await fetchMatchForUpdate(client, participant.match_id);
    if (match.game_core_version >= 169 && match.source !== 'tournament')
      await refreshPeriodGear(client, match, rules);
  }
  const gear = participant.tournament_keeper;
  const skates = loadout.items.find(item => item.kind === 'skates' && item.resourceUnit === 'distance');
  if (insertedPeriod.rowCount && gear?.tournamentGear && classic && skates?.instanceId && skatingMs !== null) {
    const wear = await spendCareerWear(client, participant.user_id, {
      kind: 'tournament', reusedDaily: false, shots: 0, faced: 0, activeMs: Math.max(1, durationMs),
    }, gear, {
      plan: { ...gear, nutritionFor: 'none', selected: { skates: skates.instanceId } },
      movement: movementFor(classicMotion(classic, skatingMs).motion, classic.shooterHz),
    });
    if (wear && wear.changes.length > (gear.changes?.length ?? 0)) {
      // Tournament skates are settled per period, before the next selection.
      await client.query(
        `update amateur_duel_participant
           set tournament_keeper=jsonb_set(tournament_keeper,'{changes}',$3::jsonb)
         where match_id=$1 and user_id=$2`,
        [participant.match_id, participant.user_id, JSON.stringify(wear.changes)],
      );
    }
  }

  const scored = await scoredParticipantFields(
    client,
    await fetchMatchForUpdate(client, participant.match_id),
    participant,
    rules,
    now,
  );
  if (scored.format_score !== undefined)
    await client.query(
      'update amateur_duel_participant set format_score=$3,sniper_points=$4,marathon_penalties=$5 where match_id=$1 and user_id=$2',
      [
        participant.match_id,
        participant.user_id,
        Math.round(scored.format_score * (rules.duelKind === 'sniper' ? 10 : 1)),
        scored.sniper_points ?? 0,
        scored.marathon_penalties ?? 0,
      ],
    );
  const periodCompleted = reason === 'quota' || reason === 'timeout';
  const completedAllPeriods = periodCompleted && participant.current_period >= rules.totalPeriods;
  const nextState: ParticipantState = completedAllPeriods
    ? 'completed'
    : periodCompleted
      ? 'break_active'
      : 'forfeit';
  const updated = await client.query(
    `update amateur_duel_participant
        set state = $3,
            recovery_until = null,
            period_started_at = null,
            break_started_at = case when $3 = 'break_active' then $4::timestamptz else null end,
            completed_at = case when $3 in ('completed','forfeit') then $4::timestamptz else completed_at end,
            ready_at = null,
            shots_taken = shots_taken + $5,
            goals = goals + $6,
            active_duration_ms = active_duration_ms + $7,
            updated_at = now()
      where match_id = $1 and user_id = $2`,
    [
      participant.match_id,
      participant.user_id,
      nextState,
      endedAt,
      stats.shots,
      stats.goals,
      durationMs,
    ],
  );
  return (updated.rowCount ?? 0) > 0;
}

async function markExpiredInvitedMatch(client: PoolClient, match: DuelMatchRow, now: Date) {
  await client.query(
    `update amateur_duel_match
        set status = 'expired',
            settled_reason = 'not_accepted',
            settled_at = $2,
            updated_at = now()
      where id = $1 and status = 'invited'`,
    [match.id, now],
  );
}

async function cancelReadyNoShow(
  client: PoolClient,
  match: DuelMatchRow,
  rules: DuelRulesSnapshot,
  now: Date,
): Promise<DuelMatchRow> {
  const participants = await fetchParticipants(client, match.id);
  const notReady = participants.filter((participant) => participant.state !== 'ready');
  const cooldownUserId = notReady.length === 1 ? notReady[0]!.user_id : null;
  const cooldownUntil =
    cooldownUserId !== null ? new Date(now.getTime() + rules.readyNoShowCooldownMs) : null;
  await client.query(
    `update amateur_duel_match
        set status = 'cancelled',
            settled_reason = 'ready_timeout',
            settled_at = $2,
            cooldown_user_id = $3,
            cooldown_until = $4,
            updated_at = now()
      where id = $1 and status = 'ready_check'`,
    [match.id, now, cooldownUserId, cooldownUntil],
  );
  if (match.source !== 'tournament') {
    await client.query(
      'update amateur_duel_limit_reservation set released_at = $2 where match_id = $1 and released_at is null',
      [match.id, now],
    );
  }
  await client.query(
    `update amateur_duel_participant
        set state = case when state = 'ready' then state else 'forfeit' end,
            updated_at = now()
      where match_id = $1`,
    [match.id],
  );
  return fetchMatchForUpdate(client, match.id);
}

async function careerPeriods(client: PoolClient, match: DuelMatchRow) {
  return (
    await client.query<{
      user_id: string;
      period_number: number;
      ms: number;
      shots: number;
      hz: number;
      goalie_hz: number;
      skating_ms: number | null;
    }>(
      `
 select p.user_id,p.period_number,p.career_movement_ms as ms,p.shots_taken as shots,p.career_skating_ms as skating_ms,
 coalesce(avg((s.input_payload->>'shooterFrequency')::float8),0)::float8 as hz,
 coalesce(avg((s.input_payload->>'goalieFrequency')::float8),0)::float8 as goalie_hz
 from amateur_duel_period_log p left join shot_session s on s.amateur_duel_match_id=p.match_id
 and s.user_id=p.user_id and s.period_number=p.period_number and s.mode='amateur_duel'
 where p.match_id=$1 group by p.user_id,p.period_number,p.career_movement_ms,p.shots_taken,p.career_skating_ms,p.ended_at order by p.ended_at,p.period_number,p.user_id`,
      [match.id],
    )
  ).rows;
}

function careerUsage(
  match: DuelMatchRow, rules: DuelRulesSnapshot, p: DuelParticipantRow,
  periods: Awaited<ReturnType<typeof careerPeriods>>,
) {
  const plan = shotPlan(p);
  const tournament = match.source === 'tournament' && match.game_core_version >= 151;
  // Older matches retain the settlement rules in effect when they were activated.
  const team = plan?.classic;
  const templateKeeper = !team && (
    (match.game_core_version >= 145 && isExpressOrMix(rules.duelKind)) ||
    (match.game_core_version >= 146 && rules.duelKind === 'sniper') ||
    (match.game_core_version >= 147 && rules.duelKind === 'marathon') ||
    (match.game_core_version >= 148 && rules.duelKind === 'rhythm') ||
    (match.game_core_version >= 151 && rules.duelKind === 'classic')
  );
  let playerMs = 0,
    goalieMs = 0,
    playerDistance = 0,
    goalieDistance = 0,
    nutritionMs = 0,
    shots = 0,
    faced = 0;
  const meals = new Map<number, { id: string | null; playerMs: number; goalieMs: number }>();
  const costs = new Map<string, PeriodSpend>();
  const add = (slot: PeriodSpend['slot'], id: string | null | undefined, amount: number, keeper = false) => {
    if (!id || !amount) return;
    const cost = costs.get(id) ?? {id, slot, amount: 0, goalieMs: 0};
    if (keeper) cost.goalieMs += amount;
    else cost.amount += amount;
    costs.set(id, cost);
  };
  for (const period of periods) {
    const n = period.period_number;
    const role = period.user_id === p.user_id ? 'player' : 'goalie';
    const kit = plan?.history?.[role][n];
    const selection = kit?.selected ?? plan?.selected;
    const skatingTeam = kit?.team ?? team;
    const food = kit?.nutritionFor ?? plan?.nutritionFor;
    const meal = meals.get(n) ?? { id: plan?.periodFood?.[n] ?? null, playerMs: 0, goalieMs: 0 };
    if (tournament) meals.set(n, meal);
    if (period.user_id === p.user_id) {
      shots += period.shots;
      playerMs += period.ms;
      if (!tournament) {
        const skating = skatingTeam ? classicMotion(skatingTeam, period.skating_ms ?? period.ms).motion : period.ms;
        const distance = movementFor(skating, skatingTeam?.shooterHz ?? period.hz).playerDistance;
        playerDistance += distance;
        add('skates', selection?.skates, distance);
      }
      meal.playerMs = period.ms * Math.max(1, period.hz / 0.75);
      nutritionMs += meal.playerMs;
      if (food === 'player' || food === 'both') add('nutrition', selection?.nutrition, meal.playerMs);
    } else if (!templateKeeper) {
      faced += period.shots;
      goalieMs += period.ms;
      meal.goalieMs = period.ms;
      const skating = skatingTeam ? classicKeeperTime(skatingTeam, period.ms) : period.ms;
      const distance = movementFor(skating, 0, skatingTeam?.keeperHz ?? period.goalie_hz).goalieDistance;
      goalieDistance += distance;
      add('goalie_skates', selection?.goalie_skates, distance);
      add('goalie_protection', selection?.goalie_protection, period.shots);
      if (food === 'goalie' || food === 'both') add('nutrition', selection?.nutrition, period.ms, true);
    }
  }
  return { playerMs, goalieMs, playerDistance, goalieDistance, nutritionMs, shots, faced, meals, costs };
}

function pinStartedPeriods(plan: WearPlan, team: NonNullable<WearPlan['classic']>, player: number, goalie: number) {
  const history = plan.history ??= {player:{},goalie:{}};
  for (const role of ['player','goalie'] as const) {
    const count = role === 'player' ? player : goalie;
    for (let n=1; n<=count; n++) history[role][n] ??= {
      selected:{...plan.selected}, team, nutritionFor:plan.nutritionFor,
    };
  }
}

async function refreshPeriodGear(client: PoolClient, match: DuelMatchRow, rules: DuelRulesSnapshot) {
  const participants = await fetchParticipants(client, match.id);
  const periods = await careerPeriods(client, match);
  for (const p of participants.sort((a,b) => a.user_id.localeCompare(b.user_id))) {
    const plan = p.career_plan;
    const team = plan?.classic;
    const rival = participants.find(other => other.user_id !== p.user_id);
    if (!plan || !team || !rival) continue;
    const { costs } = careerUsage(match, rules, p, periods);
    if (!costs.size) continue;
    const projected = await projectPeriodStock(client, p.user_id, plan, costs.values());
    const changes = projected.changes.filter(c => !plan.changes?.some(old => old.from === c.from));
    if (!changes.length) continue;
    pinStartedPeriods(plan, team, p.current_period, rival.current_period);
    plan.periodGear = true;
    for (const c of changes) if (plan.selected[c.slot] === c.from) plan.selected[c.slot] = c.to;
    plan.changes = [...(plan.changes ?? []), ...changes];
    const kit = await projectKit(client, p.user_id, plan);
    plan.classic = {...team,...classicTeam(team.player,team.goalie,kit,team.protection === undefined)};
    const loadout = await buildLoadoutSnapshot(client, p.user_id, {
      stick:plan.selected.stick ?? null, skates:plan.selected.skates ?? null, nutrition:plan.selected.nutrition ?? null,
    }, rules, {reservationPeriods:0,requirePositiveResource:true});
    await client.query(
      `update amateur_duel_participant set loadout_snapshot=$3, career_plan=$4,
         inventory_effects_snapshot=$5 where match_id=$1 and user_id=$2`,
      [match.id,p.user_id,loadout,plan,combineEffects(loadout.items)],
    );
  }
}

// Only the owner sees this projection. Sticks have already been debited per shot.
// Other items settle at the end, including any partially used reserves.
async function breakGear(client: PoolClient, match: DuelMatchRow, rules: DuelRulesSnapshot, p: DuelParticipantRow, plan: WearPlan) {
  const usage = careerUsage(match, rules, p, await careerPeriods(client, match));
  type Slot = PeriodSpend['slot'];
  const { rows } = await client.query<{
    slot: Slot; id: string; remaining: number; capacity: number;
    rarity: LoadoutItemSnapshot['rarity'];
  }>(`select i.item_kind as slot, a.id, i.rarity, a.resource_capacity as capacity,
       (a.charges_available-a.career_debt)::float8 as remaining
     from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
     where a.user_id=$1 and a.id=any($2::uuid[])`, [p.user_id, [
       ...Object.values(plan.selected).filter(Boolean), ...usage.costs.keys(),
       ...(plan.changes ?? []).map(change => change.from),
     ]]);
  const projected = plan.periodGear
    ? await projectPeriodStock(client, p.user_id, plan, usage.costs.values()) : undefined;
  const selected: Partial<Record<Slot, Omit<typeof rows[number], 'slot'>>> = {};
  const balances: Record<string, number> = {};
  for (const {slot, ...item} of rows) {
    const cost = usage.costs.get(item.id);
    const remaining = projected?.balances.get(item.id) ?? Math.max(0, item.remaining - (cost ? cost.amount + cost.goalieMs : 0));
    balances[item.id] = remaining;
    if (slot === 'nutrition' && plan.nutritionFor === 'none') continue;
    if (plan.selected[slot] === item.id) selected[slot] = {...item, remaining};
  }
  return {break_gear:selected, break_balances:balances};
}

async function settleCareerDuel(
  client: PoolClient,
  match: DuelMatchRow,
  rules: DuelRulesSnapshot,
  participants: DuelParticipantRow[],
  now: Date,
) {
  const tournament = match.source === 'tournament' && match.game_core_version >= 151;
  if (!tournament && !participants.some((p) => p.career_plan || p.tournament_keeper)) return;
  const periods = await careerPeriods(client, match);
  for (const p of [...participants].sort((a, b) => a.user_id.localeCompare(b.user_id))) {
    if (match.source === 'tournament' && !tournament) {
      if (p.tournament_keeper) {
        const opposing = periods.filter(period => period.user_id !== p.user_id);
        await spendTournamentKeeper(client, p.user_id, match.id, p.tournament_keeper, opposing, now);
      }
      continue;
    }
    const plan = shotPlan(p);
    if (!tournament && !plan) continue;
    const { playerMs, goalieMs, playerDistance, goalieDistance, nutritionMs, shots, faced, meals, costs } =
      careerUsage(match, rules, p, periods);
    if (!shots && !faced) continue;
    await recordCareerActivity(
      client,
      p.user_id,
      match.id,
      {
        kind: 'duel',
        format: rules.duelKind,
        ...(tournament ? { tournament: true } : {}),
        shots,
        faced,
        activeMs: Math.max(1, playerMs, goalieMs),
      },
      {
        occurredAt: now,
        ...(plan ? { plan } : {}),
        stickPaid: true,
        ...(plan?.history ? { periodSpend: [...costs.values()] } : {}),
        goalieMs: tournament && !faced ? 0 : goalieMs,
        nutritionMs: tournament && !shots ? 0 : nutritionMs,
        ...(tournament ? { meals: [...meals.entries()].sort(([a],[b]) => a-b).map(([, meal]) => meal) } : {}),
        movement: { playerDistance, goalieDistance, playerHz: 0 },
      },
    );
  }
}

async function settleMatchIfReady(
  client: PoolClient,
  match: DuelMatchRow,
  now: Date,
): Promise<ReconciledMatch> {
  if (match.status === 'settled' || match.status === 'expired' || match.status === 'cancelled')
    return { match, changed: false };
  if (match.status === 'invited') {
    if (match.ready_expires_at !== null && now >= match.ready_expires_at) {
      await markExpiredInvitedMatch(client, match, now);
      return { match: await fetchMatchForUpdate(client, match.id), changed: true };
    }
    return { match, changed: false };
  }
  const rules = parseRulesSnapshot(match.rules_snapshot);
  const settlementPolicy = getDuelSettlementPolicy(match.source);
  if (
    match.status === 'ready_check' &&
    match.ready_expires_at !== null &&
    now >= match.ready_expires_at
  ) {
    return { match: await cancelReadyNoShow(client, match, rules, now), changed: true };
  }

  const participants = await fetchParticipants(client, match.id);
  const challenger = participants.find((p) => p.side === 'challenger');
  const opponent = participants.find((p) => p.side === 'opponent');
  if (!challenger || !opponent) {
    throw new AppError('server_error', 'duel match participants missing', 500);
  }

  const windowEnded = now >= match.ends_at;
  if (windowEnded) {
    const shotCount = await client.query<{ total: number }>(
      `select count(*)::int as total from shot_session where mode='amateur_duel' and amateur_duel_match_id = $1`,
      [match.id],
    );
    const noParticipantStarted =
      shotCount.rows[0]?.total === 0 &&
      participants.every(
        (participant) => Number(participant.shots_taken) === 0 && Number(participant.goals) === 0,
      );
    if (noParticipantStarted) {
      const stake = settlementPolicy.settleStake ? Number(match.stake_amount) : 0;
      const entryFee = settlementPolicy.settleStake ? Number(match.entry_fee_amount) : 0;
      for (const participant of participants) {
        if (stake > 0) {
          await applyCurrencyDelta(client, {
            userId: participant.user_id,
            availableDelta: stake,
            reservedDelta: -stake,
            reason: 'duel_stake_refund',
            matchId: match.id,
            metadata: { reason: 'no_play' },
          });
        }
        if (entryFee > 0) {
          await applyCurrencyDelta(client, {
            userId: participant.user_id,
            availableDelta: entryFee,
            reservedDelta: 0,
            reason: 'duel_stake_refund',
            matchId: match.id,
            metadata: { reason: 'no_play_entry_fee_refund' },
          });
        }
        if (match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules)) {
          await releasePendingTournamentPeriodReservation(client, participant);
        } else if (!participant.career_plan) {
          await releaseRemainingDuelInventoryReserve(client, {
            matchId: participant.match_id,
            userId: participant.user_id,
            loadoutSnapshot: participant.loadout_snapshot,
            reservedInventoryCharges: Number(participant.reserved_inventory_charges),
            consumedInventoryCharges: Number(participant.consumed_inventory_charges),
          });
        }
      }
      await client.query(
        `update amateur_duel_match
            set status = 'cancelled',
                settled_reason = 'no_play',
                settled_at = $2,
                updated_at = now()
          where id = $1 and status = 'active'`,
        [match.id, now],
      );
      if (match.source !== 'tournament') {
        await client.query(
          'update amateur_duel_limit_reservation set released_at = $2 where match_id = $1 and released_at is null',
          [match.id, now],
        );
      }
      return { match: await fetchMatchForUpdate(client, match.id), changed: true };
    }
    for (const participant of participants) {
      if (participant.state !== 'completed' && participant.state !== 'forfeit') {
        await client.query(
          `update amateur_duel_participant
              set state = 'forfeit',
                  period_started_at = null,
                  break_started_at = null,
                  updated_at = now()
            where match_id = $1 and user_id = $2`,
          [match.id, participant.user_id],
        );
      }
    }
  }

  const refreshed = windowEnded ? await fetchParticipants(client, match.id) : participants;
  const a = refreshed.find((p) => p.side === 'challenger')!;
  const b = refreshed.find((p) => p.side === 'opponent')!;
  const aDone = a.state === 'completed';
  const bDone = b.state === 'completed';
  const aTerminal = aDone || a.state === 'forfeit';
  const bTerminal = bDone || b.state === 'forfeit';
  if (!windowEnded && !(aTerminal && bTerminal)) return { match, changed: false };
  if (
    match.source === 'tournament' &&
    !(aDone && bDone) &&
    (await hasActiveTournamentAttemptForDuel(client, match.id))
  ) {
    return { match, changed: false };
  }

  let outcome: DuelOutcome;
  let winnerUserId: string | null = null;
  const tournamentAttemptOutcome = await resolveActiveTournamentAttemptOutcome(client, match, a, b);
  if (tournamentAttemptOutcome !== null) {
    outcome = tournamentAttemptOutcome.outcome;
    winnerUserId = tournamentAttemptOutcome.winnerUserId;
  } else if (aDone && bDone && (rules.duelKind === 'sniper' || rules.duelKind === 'marathon' || rules.duelKind === 'rhythm')) {
    const aScore = await scoredParticipantFields(client, match, a, rules, now);
    const bScore = await scoredParticipantFields(client, match, b, rules, now);
    const comparison = rules.duelKind === 'rhythm'
      ? Math.sign((aScore.format_score??0)-(bScore.format_score??0)) || compareRhythmSeries(aScore.rhythm_series??[],bScore.rhythm_series??[])
      : compareScoredDuel({
      kind: rules.duelKind,
      a: { score: aScore.format_score ?? 0, goals: Number(a.goals), shots: Number(a.shots_taken) },
      b: { score: bScore.format_score ?? 0, goals: Number(b.goals), shots: Number(b.shots_taken) },
    });
    outcome = comparison > 0 ? 'challenger_win' : comparison < 0 ? 'opponent_win' : 'draw';
    winnerUserId = comparison > 0 ? a.user_id : comparison < 0 ? b.user_id : null;
  } else if (aDone && bDone) {
    if (a.goals > b.goals) {
      outcome = 'challenger_win';
      winnerUserId = a.user_id;
    } else if (b.goals > a.goals) {
      outcome = 'opponent_win';
      winnerUserId = b.user_id;
    } else {
      const accuracyComparison = usesAccuracyTiebreaker(rules) ? compareAccuracy(a, b) : 0;
      const aSeconds = durationSeconds(a.active_duration_ms);
      const bSeconds = durationSeconds(b.active_duration_ms);
      if (accuracyComparison > 0) {
        outcome = 'challenger_win';
        winnerUserId = a.user_id;
      } else if (accuracyComparison < 0) {
        outcome = 'opponent_win';
        winnerUserId = b.user_id;
      } else if (aSeconds < bSeconds) {
        outcome = 'challenger_win';
        winnerUserId = a.user_id;
      } else if (bSeconds < aSeconds) {
        outcome = 'opponent_win';
        winnerUserId = b.user_id;
      } else {
        outcome = 'draw';
      }
    }
  } else if (aDone && !bDone) {
    outcome = 'challenger_win';
    winnerUserId = a.user_id;
  } else if (bDone && !aDone) {
    outcome = 'opponent_win';
    winnerUserId = b.user_id;
  } else {
    outcome = 'double_loss';
  }

  // Lock both recipients before any currency/token account writes, including stakes.
  // UUID order also serializes shared recipients across different matches.
  if (settlementPolicy.grantTemplateRewards) {
    await client.query('select id from users where id = any($1::uuid[]) order by id for update', [
      [a.user_id, b.user_id],
    ]);
  }

  const stake = settlementPolicy.settleStake ? Number(match.stake_amount) : 0;
  const ordinaryRewardSettings =
    match.ordinary_reward_snapshot === null
      ? null
      : ordinaryRewardSettingsSchema.parse(match.ordinary_reward_snapshot);
  if (settlementPolicy.grantTemplateRewards) {
    // Full rewards are retryable when an account has no room. Never truncate a
    // promised amount or let PostgreSQL overflow after a partial payout.
    for (const [participant, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const participantOutcome =
        outcome === 'draw' ? 'draw' : participant.user_id === winnerUserId ? 'win' : 'loss';
      const reward =
        rules.rewardRules[
          selectDuelRewardCategory(
            rules.rewardRules,
            participantOutcome,
            Number(participant.experience_snapshot),
            Number(other.experience_snapshot),
          )
        ];
      const coins =
        reward.coins +
        (participantOutcome === 'win'
          ? rules.winCurrencyReward + stake * 2
          : participantOutcome === 'draw'
            ? rules.drawCurrencyReward + stake
            : 0);
      const ordinaryReward =
        ordinaryRewardSettings === null
          ? null
          : ordinaryDuelReward(
              ordinaryRewardSettings,
              participantOutcome,
              Number(participant.experience_snapshot),
              Number(other.experience_snapshot),
              participant.state === 'completed',
            );
      const stars =
        ordinaryReward?.stars ??
        reward.stars + (participantOutcome === 'win' ? rules.winStarReward : 0);
      const account = await client.query<{
        xp: number;
        experience: number;
        coins: number;
        tokens: number;
      }>(
        `select u.xp,u.experience,coalesce(c.balance,0) as coins,coalesce(t.balance,0) as tokens from users u
          left join user_currency_account c on c.user_id=u.id
          left join user_reward_token_account t on t.user_id=u.id where u.id=$1`,
        [participant.user_id],
      );
      const current = account.rows[0]!;
      if (
        current.xp + stars > REWARD_AMOUNT_LIMIT ||
        current.experience + (ordinaryReward?.experience ?? 0) > REWARD_AMOUNT_LIMIT ||
        current.coins + coins > REWARD_AMOUNT_LIMIT ||
        current.tokens + reward.tokens > REWARD_AMOUNT_LIMIT
      ) {
        throw new AppError(
          'reward_balance_capacity',
          'Недостаточно места на балансе для награды. Потратьте валюту и повторите получение.',
          409,
        );
      }
    }
  }
  if (stake > 0) {
    if (outcome === 'draw') {
      for (const participant of refreshed) {
        await applyCurrencyDelta(client, {
          userId: participant.user_id,
          availableDelta: stake,
          reservedDelta: -stake,
          reason: 'duel_stake_refund',
          matchId: match.id,
        });
      }
    } else if (outcome === 'double_loss') {
      for (const participant of refreshed) {
        await applyCurrencyDelta(client, {
          userId: participant.user_id,
          availableDelta: 0,
          reservedDelta: -stake,
          reason: 'duel_stake_burn',
          matchId: match.id,
        });
      }
    } else {
      const winner = refreshed.find((p) => p.user_id === winnerUserId)!;
      const loser = refreshed.find((p) => p.user_id !== winnerUserId)!;
      await applyCurrencyDelta(client, {
        userId: winner.user_id,
        availableDelta: stake * 2,
        reservedDelta: -stake,
        reason: 'duel_stake_payout',
        matchId: match.id,
      });
      await applyCurrencyDelta(client, {
        userId: loser.user_id,
        availableDelta: 0,
        reservedDelta: -stake,
        reason: 'duel_stake_burn',
        matchId: match.id,
      });
    }
  }

  for (const participant of refreshed) {
    if (match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules)) {
      await releasePendingTournamentPeriodReservation(client, participant);
    } else if (!participant.career_plan) {
      await releaseRemainingDuelInventoryReserve(client, {
        matchId: participant.match_id,
        userId: participant.user_id,
        loadoutSnapshot: participant.loadout_snapshot,
        reservedInventoryCharges: Number(participant.reserved_inventory_charges),
        consumedInventoryCharges: Number(participant.consumed_inventory_charges),
      });
    }
  }

  await settleCareerDuel(client, match, rules, refreshed, now);

  if (settlementPolicy.grantTemplateRewards) {
    for (const [participant, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const participantOutcome =
        outcome === 'draw' ? 'draw' : participant.user_id === winnerUserId ? 'win' : 'loss';
      const experience = Number(participant.experience_snapshot);
      const opponentExperience = Number(other.experience_snapshot);
      const category = selectDuelRewardCategory(
        rules.rewardRules,
        participantOutcome,
        experience,
        opponentExperience,
      );
      const reward = rules.rewardRules[category];
      // Preserve legacy configured rewards during the matrix compatibility window.
      const coins =
        reward.coins +
        (participantOutcome === 'win'
          ? rules.winCurrencyReward
          : participantOutcome === 'draw'
            ? rules.drawCurrencyReward
            : 0);
      const ordinaryReward =
        ordinaryRewardSettings === null
          ? null
          : ordinaryDuelReward(
              ordinaryRewardSettings,
              participantOutcome,
              experience,
              opponentExperience,
              participant.state === 'completed',
            );
      const stars =
        ordinaryReward?.stars ??
        reward.stars + (participantOutcome === 'win' ? rules.winStarReward : 0);
      if (stars > 0) {
        await client.query('update users set xp = xp + $2 where id = $1', [
          participant.user_id,
          stars,
        ]);
      }
      if (ordinaryReward !== null && ordinaryReward.experience > 0) {
        await client.query('update users set experience = experience + $2 where id = $1', [
          participant.user_id,
          ordinaryReward.experience,
        ]);
      }
      await applyCurrencyDelta(client, {
        userId: participant.user_id,
        availableDelta: coins,
        reservedDelta: 0,
        reason: 'duel_reward',
        matchId: match.id,
        metadata: {
          match_id: match.id,
          reward_category: category,
          winner_experience: experience,
          opponent_experience: opponentExperience,
          tolerance_percent: rules.rewardRules.equalExperienceTolerancePercent,
          coins,
          stars,
          ...(ordinaryReward === null ? {} : { experience: ordinaryReward.experience }),
          tokens: reward.tokens,
        },
      });
      if (reward.tokens > 0) {
        await client.query(
          `insert into user_reward_token_account (user_id, balance) values ($1, $2)
           on conflict (user_id) do update
             set balance = user_reward_token_account.balance + excluded.balance, updated_at = now()`,
          [participant.user_id, reward.tokens],
        );
      }
    }
  }
  if (
    settlementPolicy.grantTemplateRewards &&
    ordinaryRewardSettings === null &&
    winnerUserId !== null &&
    rules.winStarReward > 0
  ) {
    await appendEvent(client, winnerUserId, 'amateur_duel_star_reward', {
      match_id: match.id,
      outcome,
      template_id: rules.templateId,
      stars: rules.winStarReward,
    });
  }

  const aPoints =
    outcome === 'challenger_win' ? rules.winPoints : outcome === 'draw' ? rules.drawPoints : 0;
  const bPoints =
    outcome === 'opponent_win' ? rules.winPoints : outcome === 'draw' ? rules.drawPoints : 0;
  await client.query(
    `update amateur_duel_participant
        set result_points = case
              when user_id = $2 then $3
              when user_id = $4 then $5
              else result_points
            end,
            updated_at = now()
      where match_id = $1`,
    [match.id, a.user_id, aPoints, b.user_id, bPoints],
  );

  if (settlementPolicy.updateRating && match.ranked) {
    const closed = await client.query(
      'select 1 from monthly_duel_rating_season where season_key=$1',
      [match.season_key],
    );
    if (closed.rowCount !== 0)
      throw new AppError('conflict', 'rating season is already closed', 409);
    for (const participant of [
      { mine: a, other: b, points: aPoints },
      { mine: b, other: a, points: bPoints },
    ]) {
      await client.query(
        `insert into amateur_duel_rating_match
           (match_id, user_id, season_key, points, wins, draws, losses,
            goals_for, goals_against, active_duration_seconds)
         values ($1, $2, $3, $4,
                 case when $8::boolean then 1 else 0 end,
                 case when $9::boolean then 1 else 0 end,
                 case when $10::boolean then 1 else 0 end,
                 $5, $6, $7)
         on conflict (match_id, user_id) do nothing`,
        [
          match.id,
          participant.mine.user_id,
          match.season_key,
          participant.points,
          participant.mine.goals,
          participant.other.goals,
          durationSeconds(participant.mine.active_duration_ms),
          outcome !== 'draw' && participant.mine.user_id === winnerUserId,
          outcome === 'draw',
          outcome !== 'draw' && participant.mine.user_id !== winnerUserId,
        ],
      );
    }
  }

  const { rows } = await client.query<DuelMatchRow>(
    `update amateur_duel_match
        set status = 'settled',
            winner_user_id = $2,
            outcome = $3,
            settled_reason = case when $4::boolean then 'window_end' else 'completed' end,
            settled_at = $5,
            updated_at = now()
      where id = $1
      returning *`,
    [match.id, winnerUserId, outcome, windowEnded, now],
  );
  await appendEvent(client, match.challenger_user_id, 'amateur_duel_settled', {
    match_id: match.id,
    outcome,
    winner_user_id: winnerUserId,
  });
  const tournamentSettlement =
    match.source === 'tournament'
      ? await settleTournamentSegmentForDuel(client, {
          duelMatchId: match.id,
          homeScore: Number(a.goals),
          awayScore: Number(b.goals),
          settledAt: now,
        })
      : null;
  if (settlementPolicy.evaluateAchievements) {
    await evaluateDuelSettledAchievements(client, { matchId: match.id, winnerUserId });
  }
  return {
    match: {
      ...rows[0]!,
      ...(match.challenger_name !== undefined ? { challenger_name: match.challenger_name } : {}),
      ...(match.challenger_avatar_url !== undefined
        ? { challenger_avatar_url: match.challenger_avatar_url }
        : {}),
      ...(match.challenger_last_seen_at !== undefined
        ? { challenger_last_seen_at: match.challenger_last_seen_at }
        : {}),
      ...(match.opponent_name !== undefined ? { opponent_name: match.opponent_name } : {}),
      ...(match.opponent_avatar_url !== undefined
        ? { opponent_avatar_url: match.opponent_avatar_url }
        : {}),
      ...(match.opponent_last_seen_at !== undefined
        ? { opponent_last_seen_at: match.opponent_last_seen_at }
        : {}),
    },
    changed: true,
    ...(tournamentSettlement?.settledNow === true &&
    tournamentSettlement.roundStage === 'regular' &&
    tournamentSettlement.tournamentId !== undefined
      ? {
          newlySettledRegularFixture: {
            fixtureId: tournamentSettlement.fixtureId,
            tournamentId: tournamentSettlement.tournamentId,
          },
        }
      : {}),
  };
}

async function fetchMatchmakingTemplates(
  client: PoolClient,
  duelKinds: DuelKind[],
  now: Date,
  matchmakingOnly = true,
): Promise<DuelTemplateRow[]> {
  const { rows } = await client.query<DuelTemplateRow>(
    `with ranked_templates as (
       select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
              matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
              period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
              ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
              ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
              stake_amount, entry_fee_amount, required_inventory_item_id,
              inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
              win_star_reward, reward_rules, created_at, updated_at,
              row_number() over (partition by duel_kind order by starts_at asc, created_at desc, id asc) as template_rank
         from amateur_duel_template
        where deleted_at is null
          and is_active
          and (not $3::boolean or matchmaking_enabled)
          and ends_at > $2
          and duel_kind = any($1::text[])
      )
      select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
             matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
             period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
             ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
             ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
             stake_amount, entry_fee_amount, required_inventory_item_id,
             inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
             win_star_reward, reward_rules, created_at, updated_at
        from ranked_templates
       where template_rank = 1
       order by array_position($1::text[], duel_kind)`,
    [duelKinds, now, matchmakingOnly],
  );
  return rows;
}

function unsupportedRewardConfiguration(): AppError {
  return new AppError(
    'reward_configuration_capacity',
    'Историческая награда превышает допустимый размер баланса. Обратитесь в поддержку; результат и награда сохранены без изменений.',
    409,
  );
}

function matchRewardStorageCompatible(match: DuelMatchRow): boolean {
  const rules = parseRulesSnapshot(match.rules_snapshot);
  const input = {
    ...rules,
    stakeAmount: Number(match.stake_amount),
    entryFeeAmount: Number(match.entry_fee_amount),
  };
  return (
    duelRewardStorageCompatible(input) &&
    duelRewardStorageCompatible({ ...input, rewardRules: parseDuelRewardRules(match.reward_rules) })
  );
}

async function reconcileMatch(
  client: PoolClient,
  match: DuelMatchRow,
  now: Date,
  inspectHistorical = false,
): Promise<ReconciledMatch> {
  const aidChanged = false;
  if (isTerminalMatchStatus(match.status)) return { match, changed: aidChanged };
  if (!matchRewardStorageCompatible(match)) {
    if (inspectHistorical) return { match, changed: false };
    throw unsupportedRewardConfiguration();
  }
  let changed =
    match.source !== 'tournament' && match.status === 'active'
      ? (await reconcileParticipantTimers(client, match, now)) || aidChanged
      : aidChanged;
  const tournamentAttempt = match.source === 'tournament'
    ? await reconcileTournamentAttemptForDuel(client, { duelMatchId: match.id, now })
    : null;
  if (tournamentAttempt?.changed) {
    const reconciledMatch = await fetchMatchForUpdate(client, match.id);
    return {
      match: reconciledMatch,
      changed: true,
      ...(tournamentAttempt.newlySettledRegularFixture === undefined
        ? {}
        : { newlySettledRegularFixture: tournamentAttempt.newlySettledRegularFixture }),
    };
  }
  if (match.status === 'invited' || match.status === 'ready_check') {
    return settleMatchIfReady(client, match, now);
  }

  if (match.source === 'tournament') {
    changed = (await reconcileParticipantTimers(client, match, now)) || changed;
  }
  const refreshed = await fetchMatchForUpdate(client, match.id);
  if (changed && refreshed.source === 'tournament') {
    const tournamentSettlement = await reconcileTournamentAttemptForDuel(client, {
      duelMatchId: refreshed.id,
      now,
    });
    if (tournamentSettlement.changed) {
      return {
        match: await fetchMatchForUpdate(client, refreshed.id),
        changed: true,
        ...(tournamentSettlement.newlySettledRegularFixture === undefined
          ? {}
          : { newlySettledRegularFixture: tournamentSettlement.newlySettledRegularFixture }),
      };
    }
  }
  const settled = await settleMatchIfReady(client, refreshed, now);
  return {
    match: settled.match,
    changed: changed || settled.changed,
    ...(settled.newlySettledRegularFixture === undefined
      ? {}
      : { newlySettledRegularFixture: settled.newlySettledRegularFixture }),
  };
}

/** Materialize elapsed transitions without writing a result or rating ledger. */
async function reconcileParticipantTimers(
  client: PoolClient,
  match: DuelMatchRow,
  now: Date,
): Promise<boolean> {
  const rules = parseRulesSnapshot(match.rules_snapshot);
  const participants = await fetchParticipants(client, match.id);
  let changed = false;
  for (let participant of participants) {
    if (participant.state === 'period_active' && participant.period_started_at !== null && participant.period_paused_at === null) {
      const periodRule = getDuelPeriodRule(rules, participant.current_period);
      const timeoutAt = new Date(participant.period_started_at.getTime() + Number(participant.period_paused_ms ?? 0) + (rules.scoredClockVersion === 2 ? 0 : Number(participant.result_paused_ms ?? 0)) + periodRule.durationMs);
      let closed = false;
      const lateShotGraceMs =
        shotPlan(participant)?.classic || rules.duelKind === 'sniper' || rules.duelKind === 'marathon' || rules.duelKind === 'rhythm'
          ? TAP_TIME_STALE_TOLERANCE_MS
          : 0;
      if (now.getTime() >= timeoutAt.getTime() + lateShotGraceMs && timeoutAt <= match.ends_at) {
        closed = await closeParticipantPeriod(client, participant, rules, timeoutAt, 'timeout');
      } else if (now >= match.ends_at) {
        closed = await closeParticipantPeriod(
          client,
          participant,
          rules,
          match.ends_at,
          'window_end',
        );
      }
      if (closed) {
        changed = true;
        participant = (await fetchParticipants(client, match.id)).find(
          (row) => row.user_id === participant.user_id,
        )!;
      }
    }
    if (participant.state === 'break_active' && participant.break_started_at !== null) {
      const breakEndsAt = new Date(participant.break_started_at.getTime() + rules.breakDurationMs);
      if (now >= breakEndsAt) {
        const updated = await client.query(
          `update amateur_duel_participant
              set state = 'accepted',
                  break_started_at = null,
                  ready_at = $3,
                  updated_at = now()
            where match_id = $1 and user_id = $2 and state = 'break_active'`,
          [match.id, participant.user_id, breakEndsAt],
        );
        changed = (updated.rowCount ?? 0) > 0 || changed;
        participant.state = 'accepted';
        participant.ready_at = breakEndsAt;
      }
    }
    if (
      participant.state === 'accepted' &&
      participant.current_period > 0 &&
      participant.ready_at !== null
    ) {
      const latestPeriod = await client.query<{ ended_at: Date }>(
        `select ended_at
           from amateur_duel_period_log
          where match_id = $1 and user_id = $2 and period_number = $3
          limit 1`,
        [match.id, participant.user_id, participant.current_period],
      );
      const latestEndedAt = latestPeriod.rows[0]?.ended_at ?? null;
      if (latestEndedAt !== null && participant.ready_at >= latestEndedAt) {
        const continueDeadline = new Date(
          participant.ready_at.getTime() + DUEL_INTERMISSION_CONTINUE_GRACE_MS,
        );
        if (now >= continueDeadline) {
          const updated = await client.query(
            `update amateur_duel_participant
                set state = 'forfeit',
                    period_started_at = null,
                    break_started_at = null,
                    completed_at = $3,
                    updated_at = now()
              where match_id = $1 and user_id = $2 and state = 'accepted'`,
            [match.id, participant.user_id, continueDeadline],
          );
          changed = (updated.rowCount ?? 0) > 0 || changed;
        }
      }
    }
  }
  return changed;
}

/** Called under the rating lifecycle gate before freezing a month. */
export async function reconcileRatingSeasonMatches(
  client: PoolClient,
  seasonKey: string,
  now: Date,
): Promise<boolean> {
  const boundary = nextRatingMonthBoundary(seasonKey);
  const matches = await client.query<{ id: string }>(
    `select id from amateur_duel_match where season_key=$1 and ranked and source<>'tournament'
       and status in ('invited','ready_check','active') order by id`,
    [seasonKey],
  );
  for (const row of matches.rows) {
    const match = await fetchMatchForUpdate(client, row.id);
    if (!matchRewardStorageCompatible(match)) throw unsupportedRewardConfiguration();
    if (match.status === 'invited') {
      await client.query('update amateur_duel_match set season_key=$2 where id=$1', [
        row.id,
        seasonKeyMoscow(boundary),
      ]);
      continue;
    }
    const result = await reconcileMatch(client, match, now);
    if (!isTerminalMatchStatus(result.match.status)) {
      return false;
    }
  }
  return true;
}

async function fetchAvailableInventory(
  client: PoolClient,
  userId: string,
): Promise<InventoryAvailabilityItem[]> {
  const { rows } = await client.query<{
    id: string;
    item_id: string;
    instance_id: string | null;
    title: string;
    description: string;
    image_url: string | null;
    item_kind: InventoryKind;
    rarity: 'common' | 'rare' | 'epic' | 'legendary';
    power_score: number;
    duel_period_cost: number;
    resource_unit: DuelInventoryResourceUnit;
    low_stock_threshold: number;
    charges_available: number;
    charges_reserved: number;
  }>(
    `select coalesce(instance.id, i.id) as id,
            i.id as item_id,
            instance.id as instance_id,
            i.title, i.description, i.photo_url as image_url, i.item_kind, i.rarity,
            i.power_score, i.duel_period_cost, i.resource_unit, i.low_stock_threshold,
            case
              when instance.id is not null then instance.charges_available
              else coalesce(legacy.charges_available, 0)
            end::int as charges_available,
            case
              when instance.id is not null then instance.charges_reserved
              else coalesce(legacy.charges_reserved, 0)
            end::int as charges_reserved
       from admin_inventory_items i
       left join user_inventory_instance instance
         on instance.inventory_item_id = i.id and instance.user_id = $1
       left join user_inventory_item legacy
         on legacy.inventory_item_id = i.id and legacy.user_id = $1 and instance.id is null
      where i.deleted_at is null
        and i.item_kind in ('stick', 'skates', 'nutrition')
      order by i.item_kind, i.created_at desc, instance.created_at nulls first, instance.id`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    itemId: row.item_id,
    instanceId: row.instance_id,
    kind: row.item_kind,
    title: row.title,
    description: row.description,
    imageUrl: row.image_url,
    rarity: row.rarity,
    powerScore: Number(row.power_score),
    duelPeriodCost: Number(row.duel_period_cost),
    resourceUnit: row.resource_unit,
    lowStockThreshold: Number(row.low_stock_threshold),
    chargesAvailable: Number(row.charges_available),
    chargesReserved: Number(row.charges_reserved),
  }));
}

function participantDto(
  participant: DuelParticipantRow,
  match: DuelMatchRow,
  rules: DuelRulesSnapshot,
  nowMs: number,
  inventoryAvailable: InventoryAvailabilityItem[] = [],
  liveStats: { shots: number; goals: number } | null = null,
): DuelParticipantDTO {
  const displayName =
    participant.side === 'challenger' ? (match.challenger_name ?? '') : (match.opponent_name ?? '');
  const avatarUrl =
    participant.side === 'challenger'
      ? (match.challenger_avatar_url ?? null)
      : (match.opponent_avatar_url ?? null);
  const lastSeenAt =
    participant.side === 'challenger'
      ? (match.challenger_last_seen_at ?? null)
      : (match.opponent_last_seen_at ?? null);
  const shotsTaken = Number(participant.shots_taken) + (liveStats?.shots ?? 0);
  const goals = Number(participant.goals) + (liveStats?.goals ?? 0);
  const periodEndsAt =
    participant.state === 'period_active' && participant.period_started_at !== null
      ? new Date(
          getEffectivePeriodStart(participant,nowMs)!.getTime() +
            getDuelPeriodRule(rules, participant.current_period).durationMs,
        ).toISOString()
      : null;
  const breakEndsAt =
    participant.state === 'break_active' && participant.break_started_at !== null
      ? new Date(participant.break_started_at.getTime() + rules.breakDurationMs).toISOString()
      : null;
  return {
    ...(participant.career_plan?.team ? {team:participant.career_plan.team} : {}),
    clock: getParticipantClock(participant, getDuelPeriodRule(rules, Math.max(1, participant.current_period)).durationMs, nowMs),
    uniform_sprites: null,
    home_arena_artwork_url: null,
    recovery_until: participant.state === 'period_active' ? participant.recovery_until?.toISOString() ?? null : null,
    fight_aid_until: participant.state === 'period_active' ? participant.fight_aid_until?.toISOString() ?? null : null,
    user_id: participant.user_id,
    display_name: displayName,
    avatar_url: avatarUrl,
    last_seen_at: lastSeenAt?.toISOString() ?? null,
    side: participant.side,
    state: participant.state,
    current_period: participant.current_period,
    shots_taken: shotsTaken,
    goals,
    accuracy: shotsTaken > 0 ? Math.round((goals / shotsTaken) * 100) : 0,
    active_duration_ms: Number(participant.active_duration_ms),
    active_duration_seconds: durationSeconds(Number(participant.active_duration_ms)),
    result_points: Number(participant.result_points),
    current_period_shots: liveStats?.shots ?? 0,
    current_period_goals: liveStats?.goals ?? 0,
    ready_at: participant.ready_at?.toISOString() ?? null,
    period_started_at: getEffectivePeriodStart(participant,nowMs)?.toISOString() ?? null,
    period_ends_at: periodEndsAt,
    break_ends_at: breakEndsAt,
    loadout: loadoutFromUnknown(participant.loadout_snapshot),
    inventory_available: inventoryAvailable,
    inventory_report: inventoryReportFromUnknown(participant.inventory_report),
    tournament_loadout_period: participant.tournament_loadout_period,
    tournament_loadout_version: Number(participant.tournament_loadout_version),
  };
}

async function participantWithTournamentLoadoutPreview(
  client: PoolClient,
  match: DuelMatchRow,
  participant: DuelParticipantRow,
  rules: DuelRulesSnapshot,
): Promise<DuelParticipantRow> {
  if (
    match.source !== 'tournament' &&
    participant.state === 'accepted' &&
    participant.current_period < rules.totalPeriods
  ) {
    const { loadout } = await nextOrdinaryPeriodLoadout(client, participant, rules, {});
    return { ...participant, loadout_snapshot: loadout };
  }
  if (
    match.source !== 'tournament' ||
    !usesTournamentPeriodLoadoutLifecycle(rules) ||
    participant.state !== 'accepted'
  ) {
    return participant;
  }
  const previous = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
  const confirmed = participant.tournament_loadout_period === participant.current_period + 1;
  const loadout = await buildTournamentLoadoutSnapshot(client, {
    careerGear: !!participant.tournament_keeper?.tournamentGear,
    matchId: match.id,
    userId: participant.user_id,
    selection: {},
    rules,
    previousBoundaryLoadout: confirmed ? previous : null,
    previousGameLoadout: participant.current_period > 0 ? previous : null,
  });
  return { ...participant, loadout_snapshot: loadout };
}

const rhythmMovementSamplers = new Map<string, ReturnType<typeof createRhythmMovementSampler>>();

function rhythmMovementForParticipant(match: DuelMatchRow, participant: DuelParticipantRow, rules: DuelRulesSnapshot) {
  const base = rules.periodSpeedPresets[0]!;
  const loadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
  const effects = effectsFromUnknown(participant.inventory_effects_snapshot);
  const speeds = effectivePeriodSpeedPresets(rules, periodSpeedEffectsForLoadout(effects, loadout))[0]!;
  const input = { seed:match.match_seed, userId:participant.user_id, periodNumber:1,
    elapsedMs:0, movementDistancePx:0, baseLaneWidthPx:SHOOTER_AMPLITUDE*2,
    baselineShooterSpeed:base.shooterFrequency,currentShooterSpeed:speeds.shooterFrequency,
    loadout:{...conditionLoadoutFromSnapshot(loadout,inventoryReportFromUnknown(participant.inventory_report),1,rules),stick:null} };
  const key = JSON.stringify(input);
  const cached = rhythmMovementSamplers.get(key);
  if (cached) return cached;
  const sampler = createRhythmMovementSampler(input);
  if (rhythmMovementSamplers.size >= 128) rhythmMovementSamplers.delete(rhythmMovementSamplers.keys().next().value!);
  rhythmMovementSamplers.set(key,sampler);
  return sampler;
}

function marathonFields(projection: MarathonProjection, durationMs: number, start: Date | null) {
  return {
    format_score: projection.score,
    marathon_penalties: projection.penalties,
    average_goal_ms: projection.goals > 0 ? durationMs / projection.goals : null,
    marathon_window_started_at: start ? new Date(start.getTime() + projection.windowStartsMs).toISOString() : null,
    marathon_window_ends_at: start ? new Date(start.getTime() + projection.windowEndsMs).toISOString() : null,
  };
}

async function scoredParticipantFields(
  client: PoolClient, match: DuelMatchRow, participant: DuelParticipantRow,
  rules: DuelRulesSnapshot, now: Date,
): Promise<Partial<DuelParticipantDTO>> {
  const plan = shotPlan(participant);
  if (plan?.classic && rules.duelKind !== 'rhythm') {
    const clock=getParticipantClock(participant,getDuelPeriodRule(rules,Math.max(1,participant.current_period)).durationMs,now.getTime());
    const last=plan.lastShot;
    // Live Sniper points are updated in the same transaction as the unique shot.
    // Read the full technique breakdown only for a completed participant.
    let score: Partial<DuelParticipantDTO> = {};
    if (rules.duelKind === 'sniper') {
      score = participant.state === 'completed'
        ? await computeScoredParticipantFields(client, match, participant, rules, now)
        : { sniper_points: participant.sniper_points, format_score: participant.sniper_points / 10 };
    } else if (rules.duelKind === 'marathon') {
      const durationMs = rules.periodRules[0]!.durationMs;
      const projection = projectMarathon({
        durationMs,
        windowMs: rules.marathonWindowMs ?? 7000,
        resetAfterShotPauseMs: plan.classic.resultMs,
        previous: participant.career_plan?.marathon,
        elapsedMs: clock.totalActiveMs,
        shots: [],
      });
      score = marathonFields(projection, durationMs, getEffectivePeriodStart(participant, now.getTime()));
    }
    return {...score,classic:plan.classic,clock,
      ...(rules.duelKind === 'sniper' ? { last_shot_ends_ms: last ? last.tapTime + last.flightMs : 0 } : {}),
      ...restoreScoredSceneClocks(clock.periodElapsedMs,last,last?.flightMs??0),
      result_pause_starts_at:participant.result_pause_starts_at?.toISOString()??null,
      result_pause_ends_at:participant.result_pause_ends_at?.toISOString()??null};
  }
  const cacheable = rules.duelKind === 'rhythm' && isTerminalMatchStatus(match.status);
  let storeResult = false;
  if (cacheable) {
    const cached = await client.query<{result: Partial<DuelParticipantDTO>}>(
      'select result from amateur_duel_result_snapshot where match_id=$1 and user_id=$2 and version=1',
      [match.id,participant.user_id],
    );
    if (cached.rows[0]) return {...cached.rows[0].result,
      ...(rules.shotResultPauseMs ? {clock:getParticipantClock(participant,rules.periodRules[0]!.durationMs,now.getTime())} : {}),
    };
    // A cold legacy result may be computed concurrently, but only one reader
    // stores it. Never wait for another history viewer while serving a result.
    const gate = await client.query<{locked: boolean}>("select pg_try_advisory_xact_lock(hashtextextended('duel_result_snapshot:' || $1,0)) as locked",[match.id]);
    storeResult = gate.rows[0]?.locked === true;
    const filled=await client.query<{result:Partial<DuelParticipantDTO>}>(
      'select result from amateur_duel_result_snapshot where match_id=$1 and user_id=$2 and version=1',[match.id,participant.user_id]);
    if(filled.rows[0]) return {...filled.rows[0].result,
      ...(rules.shotResultPauseMs ? {clock:getParticipantClock(participant,rules.periodRules[0]!.durationMs,now.getTime())} : {}),
    };
  }
  const result = await computeScoredParticipantFields(client,match,participant,rules,now);
  if(storeResult) await client.query(`insert into amateur_duel_result_snapshot(match_id,user_id,version,result)
    values($1,$2,1,$3) on conflict do nothing`,[match.id,participant.user_id,JSON.stringify(result)]);
  return result;
}

async function computeScoredParticipantFields(
  client: PoolClient,
  match: DuelMatchRow,
  participant: DuelParticipantRow,
  rules: DuelRulesSnapshot,
  now: Date,
): Promise<Partial<DuelParticipantDTO>> {
  if (rules.duelKind !== 'sniper' && rules.duelKind !== 'marathon' && rules.duelKind !== 'rhythm') return {};
  const shots = await client.query<{
    input_payload: { tapTime: number; periodTapTime?: number; resultPauseMs?: number; shooterTapTime?: number; puckSpeedPerMs: number; rhythmTravel?: number; rhythmBoardContacts?:number; rhythmFlightMs?: number; sniperTechnique?:string };
    server_result: DuelShotResult;
    awarded_points: number;
    seed: string;
    shot_index: number;
  }>(
    `select input_payload,server_result,awarded_points,seed,shot_index from shot_session
       where mode='amateur_duel' and amateur_duel_match_id=$1 and user_id=$2
       order by period_number,shot_index`,
    [match.id, participant.user_id],
  );
  const lastInput=shots.rows.at(-1)?.input_payload;
  const flightMs = (input: (typeof shots.rows)[number]['input_payload']) =>
    input.rhythmFlightMs ?? (PUCK_START.y - GOAL_OPENING.y) / input.puckSpeedPerMs;
  const lastShotEndsMs = lastInput ? lastInput.tapTime + flightMs(lastInput) : 0;
  const elapsedMs = participant.period_started_at === null
    ? Number(participant.active_duration_ms)
    : rules.shotResultPauseMs && participant.state !== 'period_active'
      ? Number(participant.active_duration_ms)
      : rules.shotResultPauseMs
      ? getParticipantClock(participant, rules.periodRules[0]!.durationMs, now.getTime()).periodElapsedMs
      : Math.max(0, now.getTime() - participant.period_started_at.getTime());
  const lastFlightMs = lastInput ? flightMs(lastInput) : 0;
  const clockFields = {
    ...restoreScoredSceneClocks(elapsedMs, rules.shotResultPauseMs && rules.scoredClockVersion !== 2 && lastInput ? { ...lastInput, resultPauseMs: 0 } : lastInput, lastFlightMs),
    ...(rules.shotResultPauseMs ? {
      clock: getParticipantClock(participant, rules.periodRules[0]!.durationMs, now.getTime()),
      result_pause_starts_at: participant.result_pause_starts_at?.toISOString() ?? null,
      result_pause_ends_at: participant.result_pause_ends_at?.toISOString() ?? null,
    } : {}),
  };
  if (rules.duelKind === 'rhythm') {
    const history = shots.rows.map(shot => ({
      tapTime: shot.input_payload.tapTime, flightMs: flightMs(shot.input_payload),
      travel: shot.input_payload.rhythmTravel ?? 0, boardContacts: shot.input_payload.rhythmBoardContacts ?? 0,
      goal: shot.server_result === 'goal',
    }));
    const classic = participant.career_plan?.classic;
    let travel: number, boardContacts: number;
    if (classic) {
      ({ travel, boardContacts } = classicRhythmPosition(
        classic, clockFields.shooter_elapsed_ms, getSessionPhaseOffsets(match.match_seed).shooter,
      ));
    } else {
      const sampler = rhythmMovementForParticipant(match, participant, rules);
      if (isTerminalMatchStatus(match.status))
        await warmRhythmHistory(sampler, clockFields.scene_elapsed_ms, history);
      travel = sampler.travelAt(clockFields.scene_elapsed_ms, history);
      boardContacts = sampler.boardContactsAt(clockFields.scene_elapsed_ms, history);
    }
    const projection = projectRhythm({ shots: history, travel, version: rules.rhythmVersion ?? 1, currentBoardContacts: boardContacts });
    return {...clockFields,...(classic ? { classic } : {}),format_score:projection.score,rhythm_series:projection.series,
      rhythm_current_series:projection.currentSeries,rhythm_travel:travel,
      rhythm_last_goal_travel:projection.lastGoalTravel,rhythm_shots:history,last_shot_ends_ms:lastShotEndsMs};
  }
  if (rules.duelKind === 'sniper') {
    const points = shots.rows.reduce((sum, shot) => sum + Number(shot.awarded_points), 0);
    const breakdown = participant.state !== 'completed' ? undefined : sniperBreakdown(shots.rows.filter(shot => shot.server_result === 'goal').map(shot => {
      if (shot.input_payload.sniperTechnique) return {technique:shot.input_payload.sniperTechnique,points:Number(shot.awarded_points)};
      const classification = classifyMarksmanshipShot({
        stickEffects: stickEffectsFromInventory(effectsFromUnknown(participant.inventory_effects_snapshot)),
        shotInput: shot.input_payload as Parameters<typeof classifyMarksmanshipShot>[0]['shotInput'],
        goalie: getGoalie(rules.goalieId), seed: shot.seed, shotIndex: shot.shot_index,
        phaseOffsets: getSessionPhaseOffsets(match.match_seed), earliestTapTime: 0,
        scoring: rules.sniperScoring ?? DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
      });
      return {technique: classification.v6Score?.technique ?? classification.v5Score?.technique ?? classification.v4Score?.technique ?? (classification.category ? `category_${classification.category}` : classification.difficultyCode),points:Number(shot.awarded_points)};
    }));
    return { ...clockFields, format_score: points / 10, sniper_points: points, ...(breakdown ? {sniper_breakdown:breakdown} : {}), last_shot_ends_ms:lastShotEndsMs };
  }
  const durationMs = rules.periodRules[0]!.durationMs;

  const projection = projectMarathon({
    durationMs,
    windowMs: rules.marathonWindowMs ?? 7000,
    ...(rules.scoredClockVersion === 2 ? { resetAfterShotPauseMs: 1000 } : {}),
    elapsedMs,
    shots: shots.rows.map((shot) => ({
      startedMs: Number(shot.input_payload.periodTapTime ?? shot.input_payload.tapTime),
      flightMs: (PUCK_START.y - GOAL_OPENING.y) / Number(shot.input_payload.puckSpeedPerMs),
      goal: shot.server_result === 'goal',
    })),
  });
  return {
    ...clockFields,
    ...marathonFields(projection, durationMs,
      rules.shotResultPauseMs ? getEffectivePeriodStart(participant, now.getTime()) : participant.period_started_at),
  };
}

async function buildMatchDto(
  client: PoolClient,
  match: DuelMatchRow,
  currentUserId: string,
  now: Date,
  inventoryAvailable?: InventoryAvailabilityItem[],
): Promise<DuelMatchDTO> {
  return (await buildMatchView(client, match, currentUserId, now, inventoryAvailable)).dto;
}

// Raw rows stay local to the response builder. Do not spread them into either public DTO.
async function buildMatchView(
  client: PoolClient,
  match: DuelMatchRow,
  currentUserId: string,
  now: Date,
  inventoryAvailable?: InventoryAvailabilityItem[],
) {
  match = await materializeLegacyVenueSnapshot(client, match);
  const participants = await fetchParticipants(client, match.id);
  const me = participants.find((participant) => participant.user_id === currentUserId);
  const opponent = participants.find((participant) => participant.user_id !== currentUserId);
  if (!me || !opponent) throw new AppError('forbidden', 'duel match access denied', 403);
  const uniformSprites = await selectedUniformSprites(client, [me.user_id, opponent.user_id]);
  const homeArenaArtwork = await selectedHomeArenaArtwork(client, [me.user_id, opponent.user_id]);
  const rules = parseRulesSnapshot(match.rules_snapshot);
  const personal = shotPlan(me)?.classic;
  if (personal) rules.shotResultPauseMs = personal.resultMs;
  const earnedReward =
    match.status === 'settled' && match.source !== 'tournament'
      ? await client
          .query<{ metadata: Record<string, unknown> }>(
            `select metadata from currency_ledger
              where duel_match_id = $1 and user_id = $2 and reason = 'duel_reward'
              order by id desc limit 1`,
            [match.id, currentUserId],
          )
          .then(({ rows }) => earnedRewardFromMetadata(rows[0]?.metadata))
      : null;
  const fightRewards = isTerminalMatchStatus(match.status) ? (await client.query<{fight_id:string;won:boolean;stars:number;experience:number}>(
    `select reward.fight_id,reward.won,reward.stars,reward.experience from amateur_duel_fight_reward reward
       join amateur_duel_fight fight on fight.id=reward.fight_id
      where fight.match_id=$1 and reward.user_id=$2 order by fight.offered_at,fight.id`, [match.id,currentUserId],
  )).rows : [];
  const meForDto = await participantWithTournamentLoadoutPreview(client, match, me, rules);
  const periodEndsAt =
    me.state === 'period_active' && me.period_started_at !== null
      ? new Date(
          getEffectivePeriodStart(me,now.getTime())!.getTime() + getDuelPeriodRule(rules, me.current_period).durationMs,
        ).toISOString()
      : null;
  const breakEndsAt =
    me.state === 'break_active' && me.break_started_at !== null
      ? new Date(me.break_started_at.getTime() + rules.breakDurationMs).toISOString()
      : null;
  const meCurrentStats =
    me.state === 'period_active'
      ? await fetchCurrentPeriodStats(client, match.id, currentUserId, me.current_period)
      : null;
  const opponentCurrentStats =
    opponent.state === 'period_active'
      ? await fetchCurrentPeriodStats(client, match.id, opponent.user_id, opponent.current_period)
      : null;
  let duelLock: GameplayLockDTO | null = null;
  if (
    match.source !== 'tournament' &&
    (match.status === 'invited' || match.status === 'ready_check')
  ) {
    const template =
      match.status === 'invited' && match.template_id !== null
        ? ((
            await client.query<DuelTemplateRow>(
              'select * from amateur_duel_template where id = $1',
              [match.template_id],
            )
          ).rows[0] ?? null)
        : null;
    const admissionRules =
      template === null || !matchRewardStorageCompatible(match)
        ? rules
        : makeRulesSnapshot(template, await getGameSettings(client));
    const duration = duelAdmissionDurationMs(admissionRules);
    const locks = await getTournamentGameplayLockStates(client, [currentUserId, opponent.user_id], now);
    const admissionLock = (id: string) =>
      toDuelLockDto(getSafeSegmentStartLockFromState(locks.get(id)!, now, duration));
    duelLock = admissionLock(currentUserId);
    if (duelLock === null) {
      const opponentLock = admissionLock(opponent.user_id);
      if (opponentLock !== null) duelLock = { ...opponentLock, subject: 'opponent' };
    }
  } else if (match.source !== 'tournament' && match.status === 'active') {
    const duration = me.state === 'accepted' && me.current_period < rules.totalPeriods
      ? getDuelPeriodRule(rules, me.current_period + 1).durationMs
      : undefined;
    duelLock = await duelLockDto(client, currentUserId, now, duration);
  }
  if (
    duelLock?.reason === 'scheduled_tournament' &&
    duelLock.tournament_starts_at !== null &&
    now.getTime() < Date.parse(duelLock.tournament_starts_at) &&
    me.state === 'period_active' &&
    me.period_started_at !== null &&
    me.period_started_at.getTime() <
      Date.parse(duelLock.tournament_starts_at) - GAMEPLAY_RECOVERY_MS &&
    !(await getActiveClassicTournamentLock(client, currentUserId)).blocked
  ) {
    duelLock = null;
  }
  const dto: DuelMatchDTO = {
    id: match.id,
    template_id: match.template_id,
    duel_lock: duelLock,
    gameplay_lock: duelLock,
    status: match.status,
    source: match.source,
    ranked: match.ranked,
    season_key: match.season_key,
    duel_kind: match.duel_kind,
    home_user_id: match.home_user_id,
    venue_role: duelVenueRole(
      {
        source: match.source,
        venuePolicy: match.venue_policy,
        homeUserId: match.home_user_id,
      },
      currentUserId,
    ),
    venue_policy: match.venue_policy ?? 'neutral_default',
    arena: arenaDtoFromSnapshot(match.arena_snapshot),
    starts_at: match.starts_at.toISOString(),
    ends_at: match.ends_at.toISOString(),
    ready_expires_at: match.ready_expires_at?.toISOString() ?? null,
    cooldown_user_id: match.cooldown_user_id,
    cooldown_until: match.cooldown_until?.toISOString() ?? null,
    stake_amount: Number(match.stake_amount),
    entry_fee_amount: Number(match.entry_fee_amount),
    bank_amount: Number(match.bank_amount),
    winner_user_id: match.winner_user_id,
    outcome: match.outcome,
    settled_reason: match.settled_reason,
    accepted_at: match.accepted_at?.toISOString() ?? null,
    settled_at: match.settled_at?.toISOString() ?? null,
    earned_reward: earnedReward,
    fight_rewards: fightRewards,
    created_at: match.created_at.toISOString(),
    server_now: now.toISOString(),
    period_started_at: getEffectivePeriodStart(me,now.getTime())?.toISOString() ?? null,
    period_ends_at: periodEndsAt,
    break_ends_at: breakEndsAt,
    rules,
    me: {
      ...(await scoredParticipantFields(client, match, me, rules, now)),
      ...participantDto(
        meForDto,
        match,
        rules,
        now.getTime(),
        inventoryAvailable ?? await fetchAvailableInventory(client, currentUserId),
        meCurrentStats,
      ),
      uniform_sprites: uniformSprites.get(me.user_id) ?? null,
      home_arena_artwork_url: homeArenaArtwork.get(me.user_id) ?? null,
    },
    opponent: {
      ...participantDto(opponent, match, rules, now.getTime(), [], opponentCurrentStats),
      ...(await scoredParticipantFields(client, match, opponent, rules, now)),
      ...(opponent.career_plan || opponent.tournament_keeper?.tournamentGear
        ? {loadout:emptyLoadout(rules.powerCap), inventory_report:[]} : {}),
      uniform_sprites: uniformSprites.get(opponent.user_id) ?? null,
      home_arena_artwork_url: homeArenaArtwork.get(opponent.user_id) ?? null,
    },
  };
  return { dto, me, opponent };
}

function earnedRewardFromMetadata(
  metadata: Record<string, unknown> | undefined,
): { stars: number; experience: number } | null {
  if (metadata === undefined) return null;
  const amount = (key: string) => {
    const value = metadata[key];
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
  };
  return { stars: amount('stars'), experience: amount('experience') };
}

async function buildMatchStateDto(
  client: PoolClient,
  match: DuelMatchRow,
  currentUserId: string,
  now: Date,
): Promise<DuelMatchStateDTO> {
  const { dto, me, opponent } = await buildMatchView(client, match, currentUserId, now);
  const attack = shotPlan(me)?.classic;
  const defense = (me.state === 'period_active' ? opponent.career_plan?.history?.goalie[me.current_period]?.team : null)
    ?? shotPlan(opponent)?.classic;
  if (defense) dto.opponent.classic = defense;
  const myPlan = shotPlan(me);
  if (myPlan) {
    const receipt = match.status === 'settled'
      ? await readCareerReceipt(client, currentUserId, me.career_plan ? 'duel' : 'tournament_keeper', match.id)
      : undefined;
    if (receipt?.units) dto.gainedUnits = receipt.units;
    if (receipt?.levels) dto.gainedLevels = receipt.levels;
    if (me.career_plan?.classic && match.status === 'active' && me.current_period > 0 &&
        (me.state === 'break_active' || me.state === 'accepted')) {
      Object.assign(dto.me, await breakGear(client, match, dto.rules, me, myPlan));
    }
    Object.assign(dto.me, gearUpdates(receipt?.changes ?? myPlan.changes));
  }
  if (match.source !== 'tournament' && (match.status === 'ready_check' || match.status === 'invited')) {
    const mine=await projectTeam(client,me.user_id);
    const theirs=await projectTeam(client,opponent.user_id);
    if (mine && theirs) {
      const field = usesCareerShot(dto.rules) ? 'classic' : 'team';
      dto.me[field]=mine;
      dto.opponent[field]=theirs;
    }
  }
  const { rules } = dto;
  const effects = effectsFromUnknown(me.inventory_effects_snapshot);
  const loadout = loadoutFromUnknown(me.loadout_snapshot, rules.powerCap);
  const periods = await fetchRecentPeriods(client, match.id);
  const periodLog = (id: string) => periods.filter(row => row.user_id === id).map(periodLogDto);
  return {
    ...dto,
    state_revision: Number(
      (
        await client.query<{ state_revision: string }>(
          'select state_revision from amateur_duel_match where id=$1',
          [match.id],
        )
      ).rows[0]!.state_revision,
    ),
    fight: null,
    fight_enabled: false,
    fight_paused_at: null,
    fight_availability: { allowed: false, reason: 'disabled', remainingMs: 0, remainingCalls: 0 },
    ...(match.source !== 'tournament' && (dto.me.classic || dto.me.team) ? {head_to_head:await duelPair(client,currentUserId,opponent.user_id)} : {}),
    server_now: now.toISOString(),
    match_seed:
      match.status === 'invited' || match.status === 'ready_check' || match.status === 'expired'
        ? null
        : match.match_seed,
    current_period_shots: dto.me.current_period_shots,
    current_period_goals: dto.me.current_period_goals,
    period_speed_presets: attack && defense ? rules.periodSpeedPresets.map(({periodNumber})=>({
       periodNumber,goalFrequency:.5,goalieFrequency:defense.keeperHz,shooterFrequency:attack.shooterHz,puckSpeedPerMs:attack.puck,
    })) : effectivePeriodSpeedPresets(
      rules,
      periodSpeedEffectsForLoadout(effects, loadout),
    ),
    stick_effects: { ...stickEffectsFromInventory(effects), ...(attack && defense && match.game_core_version >= 156 ? { adaptiveGap: true } : {}), aim: match.game_core_version >= 155 ? me.aim ?? undefined : undefined },
    recent_periods: periodLog(currentUserId),
    opponent_recent_periods: periodLog(opponent.user_id),
  };
}

async function notifyDuelMessage(
  app: Parameters<FastifyPluginAsync>[0],
  actorUserId: string,
  targetUserId: string,
  content: string,
  metadata?: Record<string, unknown>,
  options: { markReadForTarget?: boolean; silent?: boolean } = {},
): Promise<void> {
  const dm = await findOrCreateDM(app.pg, actorUserId, targetUserId);
  const sendOpts = {
    chatId: dm.chatId,
    senderId: actorUserId,
    content,
    ...(options.markReadForTarget === true ? { markReadForUserIds: [targetUserId] } : {}),
  };
  const dto = await sendMessage(
    app.pg,
    metadata !== undefined ? { ...sendOpts, metadata } : sendOpts,
  );
  await Promise.all([
    invalidateUnreadCache(app.redis, actorUserId),
    invalidateUnreadCache(app.redis, targetUserId),
  ]);
  await publishMessageNew(app.pg, app.realtime, dm.chatId, 'direct', dto, {
    silent: options.silent === true,
  });
}

async function markTournamentReadinessMessagesAsRead(
  app: Parameters<FastifyPluginAsync>[0],
  systemUserId: string,
  userIds: readonly string[],
): Promise<void> {
  await Promise.all(
    userIds.map(async (userId) => {
      const dm = await findOrCreateDM(app.pg, systemUserId, userId);
      await markChatAsRead(app.pg, dm.chatId, userId);
      await invalidateUnreadCache(app.redis, userId);
      await publishChatRead(
        app.pg,
        app.realtime,
        dm.chatId,
        'direct',
        userId,
        new Date().toISOString(),
      );
    }),
  );
}

async function fetchDisplayName(
  client: { query: PoolClient['query'] },
  userId: string,
): Promise<string> {
  const { rows } = await client.query<{ display_name: string }>(
    `select display_name from users where id = $1`,
    [userId],
  );
  return rows[0]?.display_name ?? 'Соперник';
}

async function tournamentReadyNotice(
  client: PoolClient,
  input: { duelMatchId: string; readyUserId: string },
): Promise<{
  tournamentId: string;
  tournamentTitle: string;
  recipientUserId: string;
  readyDisplayName: string;
} | null> {
  const result = await client.query<{
    tournament_id: string;
    tournament_title: string;
    recipient_user_id: string;
    ready_display_name: string;
  }>(
    `select fixture.tournament_id, tournament.title as tournament_title,
            case when home.user_id = $2 then away.user_id else home.user_id end
              as recipient_user_id,
            ready_user.display_name as ready_display_name
       from tournament_fixture_attempt attempt
       join tournament_fixture fixture on fixture.id = attempt.fixture_id
       join tournament tournament on tournament.id = fixture.tournament_id
       join tournament_participant home on home.id = fixture.home_participant_id
       join tournament_participant away on away.id = fixture.away_participant_id
       join users ready_user on ready_user.id = $2
      where attempt.amateur_duel_match_id = $1
        and $2::uuid in (home.user_id, away.user_id)
      limit 1`,
    [input.duelMatchId, input.readyUserId],
  );
  const row = result.rows[0];
  return row === undefined
    ? null
    : {
        tournamentId: row.tournament_id,
        tournamentTitle: row.tournament_title,
        recipientUserId: row.recipient_user_id,
        readyDisplayName: row.ready_display_name,
      };
}

function formatDuelInviteTtl(ms: number): string {
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  if (totalMinutes < 60) return `${totalMinutes} мин`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
}

function duelKindLabel(kind: DuelKind): string {
  if (kind === 'sniper') return 'Снайпер';
  if (kind === 'marathon') return 'Марафон';
  if (kind === 'rhythm') return 'Ритм';
  if (kind === 'express') return 'Экспресс';
  if (kind === 'express_plus') return 'Микс';
  return 'Классика';
}

function normalizeDuelKinds(kinds: DuelKind[]): DuelKind[] {
  const allowedOrder: DuelKind[] = ['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'];
  const selected = new Set(kinds);
  return allowedOrder.filter((kind) => selected.has(kind));
}

function duelKindsFromUnknown(value: unknown, fallback: DuelKind[]): DuelKind[] {
  const parsed = z.array(duelKindSchema).min(1).max(6).safeParse(value);
  return parsed.success ? normalizeDuelKinds(parsed.data) : fallback;
}

function buildDuelInviteMessage(
  matchId: string,
  challengerName: string,
  rules: DuelRulesSnapshot,
  startsAt: Date,
  replyByAt: Date,
): { content: string; metadata: AmateurDuelInviteMessageMetadata } {
  const bankAmount = rules.stakeAmount * 2;
  return {
    content: [
      `${challengerName} вызывает вас на дуэль.`,
      `Формат: ${duelKindLabel(rules.duelKind)}${rules.duelKind === 'marathon' ? ` · ${(rules.marathonWindowMs ?? 7000) / 1000} сек` : ''}, ${rules.totalPeriods} период(а)`,
      `Ответить: в течение ${formatDuelInviteTtl(rules.challengeTtlMs)}`,
    ].join('\n'),
    metadata: {
      type: 'amateur_duel_invite',
      matchId,
      templateTitle: rules.title,
      challengerName,
      startsAt: startsAt.toISOString(),
      endsAt: replyByAt.toISOString(),
      totalPeriods: rules.totalPeriods,
      shotsPerPeriod: rules.shotsPerPeriod,
      periodDurationMs: rules.periodDurationMs,
      breakDurationMs: rules.breakDurationMs,
      stakeAmount: rules.stakeAmount,
      entryFeeAmount: rules.entryFeeAmount,
      bankAmount,
    },
  };
}

function resultTextFor(match: DuelMatchRow, userId: string): string {
  if (match.outcome === 'draw') return 'Ничья.';
  if (match.outcome === 'double_loss') return 'Оба игрока не завершили дуэль.';
  if (match.winner_user_id === userId) return 'Победа в дуэли!';
  return 'Поражение в дуэли. Можно взять реванш.';
}

function seasonKeyMoscow(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

async function assertOpenDuelSlots(client: PoolClient, userIds: string[]): Promise<void> {
  for (const userId of userIds) {
    const { rows } = await client.query<{ total: string }>(
      `select count(*)::text as total
         from amateur_duel_match
        where status in ('invited', 'ready_check', 'active')
          and source is distinct from 'tournament'
          and (challenger_user_id = $1 or opponent_user_id = $1)`,
      [userId],
    );
    if (Number(rows[0]?.total ?? 0) >= MAX_OPEN_DUEL_SLOTS) {
      throw new AppError('conflict', 'open duel slot limit reached', 409);
    }
  }
}

async function openDuelState(
  client: PoolClient,
  userIds: string[],
): Promise<{
  counts: Map<string, number>;
  outgoing: Map<string, number>;
  pairs: Set<string>;
}> {
  const { rows } = await client.query<{
    challenger_user_id: string;
    opponent_user_id: string;
    source: AmateurDuelSource;
    status: MatchStatus;
  }>(
    `select challenger_user_id, opponent_user_id, source, status
       from amateur_duel_match
      where status in ('invited', 'ready_check', 'active')
        and source is distinct from 'tournament'
        and (challenger_user_id = any($1::uuid[]) or opponent_user_id = any($1::uuid[]))`,
    [userIds],
  );
  const counts = new Map<string, number>();
  const outgoing = new Map<string, number>();
  const pairs = new Set<string>();
  for (const row of rows) {
    counts.set(row.challenger_user_id, (counts.get(row.challenger_user_id) ?? 0) + 1);
    counts.set(row.opponent_user_id, (counts.get(row.opponent_user_id) ?? 0) + 1);
    if (row.source === 'challenge' && row.status === 'invited') {
      outgoing.set(row.challenger_user_id, (outgoing.get(row.challenger_user_id) ?? 0) + 1);
    }
    pairs.add([row.challenger_user_id, row.opponent_user_id].sort().join(':'));
  }
  return { counts, outgoing, pairs };
}

async function snapshotOrdinaryReward(
  client: PoolClient,
  matchId: string,
  userIds: [string, string],
  settings: OrdinaryRewardSettings,
): Promise<void> {
  await client.query(
    `update amateur_duel_participant p
        set experience_snapshot = u.experience
       from users u
      where p.match_id = $1 and p.user_id = u.id and p.user_id = any($2::uuid[])`,
    [matchId, userIds],
  );
  await client.query(
    'update amateur_duel_match set ordinary_reward_snapshot = $2::jsonb where id = $1',
    [matchId, JSON.stringify(settings)],
  );
}

async function createOpenMatch(
  client: PoolClient,
  opts: {
    template: DuelTemplateRow;
    challengerUserId: string;
    opponentUserId: string;
    now: Date;
    source: AmateurDuelSource;
    startsAt?: Date;
    endsAt?: Date;
    readyExpiresAt?: Date;
    marathonWindowMs?: MarathonWindowMs;
    venue?: {
      policy: 'home_selected' | 'neutral_default';
      homeUserId: string | null;
      arenaThemeId: string;
      arena: ArenaSnapshot;
    };
  },
): Promise<{ match: DuelMatchRow; rules: DuelRulesSnapshot }> {
  const settings = await getGameSettings(client);
  const baseRules = makeRulesSnapshot(opts.template, settings);
  if (baseRules.duelKind === 'marathon')
    baseRules.marathonWindowMs = opts.marathonWindowMs ?? baseRules.marathonWindowMs ?? 7000;
  const rules: DuelRulesSnapshot =
    opts.source === 'tournament'
      ? {
          ...baseRules,
          tournamentLoadoutLifecycleVersion: TOURNAMENT_PERIOD_LOADOUT_LIFECYCLE_VERSION,
          rankedEnabled: false,
          matchmakingEnabled: false,
          stakeAmount: 0,
          entryFeeAmount: 0,
          winCurrencyReward: 0,
          drawCurrencyReward: 0,
          winStarReward: 0,
        }
      : baseRules;
  if (opts.source !== 'tournament') {
    await lockRatingLifecycle(client);
    await client.query('select id from users where id = any($1::uuid[]) order by id for update', [
      [opts.challengerUserId, opts.opponentUserId],
    ]);
    const duplicate = await client.query<{ id: string }>(
      `select id
         from amateur_duel_match
        where least(challenger_user_id, opponent_user_id) = least($1::uuid, $2::uuid)
          and greatest(challenger_user_id, opponent_user_id) = greatest($1::uuid, $2::uuid)
          and status in ('invited', 'ready_check', 'active')
          and source <> 'tournament'
        limit 1`,
      [opts.challengerUserId, opts.opponentUserId],
    );
    if (duplicate.rows[0]) {
      throw new AppError('conflict', 'open duel already exists for this opponent', 409);
    }
    await assertOpenDuelSlots(client, [opts.challengerUserId, opts.opponentUserId]);
  }
  const inviteExpiresAt =
    opts.readyExpiresAt ??
    (opts.source === 'challenge'
      ? new Date(opts.now.getTime() + rules.challengeTtlMs)
      : new Date(opts.now.getTime() + rules.readyDurationMs));
  const status: MatchStatus = opts.source === 'challenge' ? 'invited' : 'ready_check';
  const challengerState: ParticipantState =
    opts.source === 'challenge' ? 'loadout_pending' : 'loadout_pending';
  const opponentState: ParticipantState =
    opts.source === 'challenge' ? 'invited' : 'loadout_pending';
  const seedBasis = `${opts.challengerUserId}:${opts.opponentUserId}:${opts.template.id}:${opts.now.toISOString()}`;
  const { rows } = await client.query<DuelMatchRow>(
    `insert into amateur_duel_match
      (template_id, challenger_user_id, opponent_user_id, status, source, ranked, season_key,
        duel_kind, rules_snapshot, reward_rules, match_seed, starts_at, ends_at, ready_expires_at, stake_amount,
        entry_fee_amount, bank_amount, game_core_version)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, greatest($12::timestamptz, $13::timestamptz),
             $14, $15, $16, $17, 0, $18)
     returning *`,
    [
      opts.template.id,
      opts.challengerUserId,
      opts.opponentUserId,
      status,
      opts.source,
      opts.source === 'tournament' ? false : rules.rankedEnabled,
      seasonKeyMoscow(opts.now),
      rules.duelKind,
      JSON.stringify(rules),
      JSON.stringify(rules.rewardRules),
      seedBasis,
      opts.startsAt ?? opts.template.starts_at,
      opts.readyExpiresAt === undefined ? opts.now : (opts.startsAt ?? opts.template.starts_at),
      opts.endsAt ?? opts.template.ends_at,
      inviteExpiresAt,
      rules.stakeAmount,
      rules.entryFeeAmount,
      GAME_CORE_VERSION,
    ],
  );
  const createdMatch = rows[0]!;
  const venue = opts.venue ?? await resolveDuelVenue(client, {
    source: opts.source,
    policy: rules.matchmakingVenuePolicy,
    challengerUserId: opts.challengerUserId,
    opponentUserId: opts.opponentUserId,
    randomUnit: randomInt(0, 0x100000000) / 0x100000000,
  });
  const { rows: venueRows } = await client.query<DuelMatchRow>(
    `update amateur_duel_match
        set home_user_id = $2,
            arena_theme_id = $3,
            arena_snapshot = $4::jsonb,
            venue_policy = $5
      where id = $1
      returning *`,
    [
      createdMatch.id,
      venue.homeUserId,
      venue.arenaThemeId,
      JSON.stringify(venue.arena),
      venue.policy,
    ],
  );
  const match = venueRows[0]!;
  await client.query(
    `insert into amateur_duel_participant (match_id, user_id, side, state)
     values ($1, $2, 'challenger', $4), ($1, $3, 'opponent', $5)`,
    [match.id, opts.challengerUserId, opts.opponentUserId, challengerState, opponentState],
  );
  if (opts.source === 'matchmaking') {
    await reserveDuelCapacity(
      client,
      match.id,
      [opts.challengerUserId, opts.opponentUserId],
      rules.duelKind,
      settings.amateur.limits,
      opts.now,
    );
    await snapshotOrdinaryReward(
      client,
      match.id,
      [opts.challengerUserId, opts.opponentUserId],
      settings.amateur.duelRewards,
    );
    const { rows: acceptedRows } = await client.query<DuelMatchRow>(
      `update amateur_duel_match
          set season_key = $2, updated_at = now()
        where id = $1 returning *`,
      [match.id, seasonKeyMoscow(opts.now)],
    );
    return { match: acceptedRows[0]!, rules };
  }
  return { match, rules };
}

export async function createTournamentDuelMatch(
  client: PoolClient,
  input: {
    templateId: string;
    homeUserId: string;
    awayUserId: string;
    startsAt: Date;
    endsAt: Date;
    readyExpiresAt?: Date;
    hardDeadlineAt?: Date;
    autoContinue?: boolean;
    templateSnapshot?: TournamentDuelTemplateSnapshot;
    now: Date;
    venue: {
      mode: 'home_selected' | 'neutral_default';
      homeUserId: string | null;
      arenaThemeId: string;
      arena: ArenaSnapshot;
    };
  },
  duelSeedSecret?: string,
): Promise<{ matchId: string }> {
  const template =
    input.templateSnapshot === undefined
      ? await fetchTemplate(client, input.templateId)
      : tournamentTemplateFromSnapshot({
          templateId: input.templateId,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          now: input.now,
          snapshot: input.templateSnapshot,
        });
  const { match, rules } = await createOpenMatch(client, {
    template,
    challengerUserId: input.homeUserId,
    opponentUserId: input.awayUserId,
    now: input.now,
    source: 'tournament',
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    ...(input.readyExpiresAt !== undefined ? { readyExpiresAt: input.readyExpiresAt } : {}),
    venue: {
      policy: input.venue.mode,
      homeUserId: input.venue.homeUserId,
      arenaThemeId: input.venue.arenaThemeId,
      arena: input.venue.arena,
    },
  });
  if (input.autoContinue === true) {
    if (duelSeedSecret === undefined) {
      throw new AppError('configuration_error', 'duel seed secret is required', 500);
    }
    await client.query(
      `update amateur_duel_participant
          set state = 'ready', ready_at = $2, loadout_snapshot = '{}'::jsonb, updated_at = now()
        where match_id = $1 and state = 'loadout_pending'`,
      [match.id, input.now],
    );
    const activeMatch = await activateReadyMatch(
      client,
      match,
      rules,
      input.now,
      duelSeedSecret,
      true,
    );
    if (activeMatch.status !== 'active') {
      throw new AppError('server_error', 'auto-continue tournament duel did not activate', 500);
    }
  }
  return { matchId: match.id };
}

async function activateReadyMatch(
  client: PoolClient,
  match: DuelMatchRow,
  rules: DuelRulesSnapshot,
  now: Date,
  duelSeedSecret: string,
  preserveEndsAt: boolean,
): Promise<DuelMatchRow> {
  const participants = await fetchParticipants(client, match.id);
  if (participants.some((participant) => participant.state !== 'ready')) return match;
  if (match.source === 'tournament') {
    const keepers = await client.query<{ user_id: string; tournament_keeper: WearPlan }>(
      `update amateur_duel_participant p set tournament_keeper=jsonb_build_object(
        'selected',jsonb_build_object('stick',null,'skates',null,
          'goalie_protection',e.equipped_goalie_protection_instance_id,
          'goalie_skates',e.equipped_goalie_skates_instance_id,
          'nutrition',e.equipped_nutrition_instance_id),
        'nutritionFor',c.nutrition_for,
        'replacementRules',c.replacement_rules) || $2::jsonb
      from amateur_career c left join user_equipment e using(user_id)
      where p.match_id=$1 and c.user_id=p.user_id and c.goalie_id is not null
      returning p.user_id, p.tournament_keeper`,
      [match.id,await equipmentSnapshot(client)],
    );
    if (usesCareerShot(rules)) {
      if (keepers.rows.length === 2) {
        for (const { user_id, tournament_keeper } of keepers.rows) {
          // Freeze athletes and keeper gear once. Skater gear is chosen at each period boundary.
          // Shared food is selected per period, with recipients pinned at readiness.
          tournament_keeper.selected.nutrition = null;
          tournament_keeper.tournamentGear = true;
          const team = await projectTeam(client, user_id, tournament_keeper);
          if (!team) throw new AppError('conflict', 'Вратарь недоступен.', 409);
          await client.query(
            "update amateur_duel_participant set tournament_keeper=$3 where match_id=$1 and user_id=$2",
            [match.id, user_id, { ...tournament_keeper, classic: team }],
          );
        }
        rules = { ...rules, scoredClockVersion: 2, goalieId: 'rookie' };
      } else if (keepers.rows.length) {
        await client.query('update amateur_duel_participant set tournament_keeper=null where match_id=$1', [match.id]);
      }
    }
  }
  if (match.source !== 'tournament' && participants.every(p => p.career_plan)) {
    const key = usesCareerShot(rules) ? 'classic' : 'team';
    // The match and both teams are pinned together at second readiness.
    const equipment = await equipmentSnapshot(client);
    for (const p of participants) {
      Object.assign(p.career_plan!,equipment);
      const team = await projectTeam(client,p.user_id,p.career_plan!);
      if (!team) throw new AppError('conflict','Вратарь недоступен.',409);
      await client.query(`update amateur_duel_participant set career_plan=jsonb_set(career_plan || $5::jsonb,array[$4::text],$3::jsonb)
        where match_id=$1 and user_id=$2`,[match.id,p.user_id,team,key,equipment]);
    }
    if (key === 'classic') rules = {...rules,scoredClockVersion:2,goalieId:'rookie'};
  }
  const acceptedAtIso = now.toISOString();
  const matchSeed = deriveAmateurDuelSeed(
    match.id,
    match.challenger_user_id,
    match.opponent_user_id,
    acceptedAtIso,
    duelSeedSecret,
  );
  const activeEndsAt = preserveEndsAt
    ? match.ends_at
    : new Date(Math.min(match.ends_at.getTime(), now.getTime() + estimateDuelPlayWindowMs(rules)));
  const usesPeriodLoadout =
    match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules);

  for (const participant of participants) {
    const loadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
    const totalReserved = usesPeriodLoadout || participant.career_plan
      ? 0
      : loadout.items.reduce((sum, item) => sum + item.chargesReserved, 0);
    if (rules.entryFeeAmount > 0) {
      await applyCurrencyDelta(client, {
        userId: participant.user_id,
        availableDelta: -rules.entryFeeAmount,
        reservedDelta: 0,
        reason: 'duel_entry_fee',
        matchId: match.id,
      });
    }
    if (rules.stakeAmount > 0) {
      await applyCurrencyDelta(client, {
        userId: participant.user_id,
        availableDelta: -rules.stakeAmount,
        reservedDelta: rules.stakeAmount,
        reason: 'duel_stake_hold',
        matchId: match.id,
      });
    }
    if (!usesPeriodLoadout && !participant.career_plan) {
      await reserveLoadoutInventory(client, participant.user_id, match.id, loadout);
    }
    await client.query(
      `update amateur_duel_participant
          set state = 'accepted',
              stake_reserved = $3,
              entry_fee_paid = $4,
              reserved_inventory_charges = $5,
              inventory_effects_snapshot = $6,
              aim = $8,
              experience_snapshot = case when $7::boolean
                then coalesce((select experience from users where id = $2), 0)
                else experience_snapshot end,
              updated_at = now()
        where match_id = $1 and user_id = $2`,
      [
        match.id,
        participant.user_id,
        rules.stakeAmount,
        rules.entryFeeAmount,
        totalReserved,
        usesPeriodLoadout ? null : JSON.stringify(combineEffects(loadout.items)),
        match.source === 'tournament',
        (await readAim(client, participant.user_id)).aim,
      ],
    );
  }

  const { rows } = await client.query<DuelMatchRow>(
    `update amateur_duel_match
        set status = 'active',
            rules_snapshot = $2,
            match_seed = $3,
            duel_kind = $8,
            stake_amount = $4,
            entry_fee_amount = $5,
            bank_amount = $4 * 2,
            game_core_version = $6,
            accepted_at = $7,
            ends_at = $9,
            ready_expires_at = null,
            updated_at = now()
      where id = $1
      returning *`,
    [
      match.id,
      JSON.stringify(rules),
      matchSeed,
      rules.stakeAmount,
      rules.entryFeeAmount,
      GAME_CORE_VERSION,
      now,
      rules.duelKind,
      activeEndsAt,
    ],
  );
  return {
    ...rows[0]!,
    ...(match.challenger_name !== undefined ? { challenger_name: match.challenger_name } : {}),
    ...(match.challenger_avatar_url !== undefined
      ? { challenger_avatar_url: match.challenger_avatar_url }
      : {}),
    ...(match.challenger_last_seen_at !== undefined
      ? { challenger_last_seen_at: match.challenger_last_seen_at }
      : {}),
    ...(match.opponent_name !== undefined ? { opponent_name: match.opponent_name } : {}),
    ...(match.opponent_avatar_url !== undefined
      ? { opponent_avatar_url: match.opponent_avatar_url }
      : {}),
    ...(match.opponent_last_seen_at !== undefined
      ? { opponent_last_seen_at: match.opponent_last_seen_at }
      : {}),
  };
}

async function notifySettlement(app: Parameters<FastifyPluginAsync>[0], matchId: string) {
  const { rows } = await app.pg.query<DuelMatchRow>(
    `select m.*, cu.display_name as challenger_name, cu.avatar_url as challenger_avatar_url,
            cu.last_seen_at as challenger_last_seen_at,
            ou.display_name as opponent_name, ou.avatar_url as opponent_avatar_url,
            ou.last_seen_at as opponent_last_seen_at
       from amateur_duel_match m
       join users cu on cu.id = m.challenger_user_id
       join users ou on ou.id = m.opponent_user_id
      where m.id = $1 and m.status = 'settled'`,
    [matchId],
  );
  const match = rows[0];
  if (!match) return;
  if (match.source === 'tournament') return;
  for (const userId of [match.challenger_user_id, match.opponent_user_id]) {
    const text = resultTextFor(match, userId);
    void enqueueDuelPush(app.pg, {
      userId,
      eventType: 'duel.result_ready',
      eventKey: `duel:result:${match.id}:${userId}`,
      variables: { resultText: text, matchId: match.id },
      fallback: {
        title: 'Дуэль завершена',
        body: text,
        url: '/?view=amateur',
      },
      tag: `ultimate-hockey-duel-result-${match.id}`,
    }).catch((err) => app.log.warn({ err, matchId: match.id }, 'duel result push failed'));
  }
}

async function publishDuelFixtureProgress(
  app: Parameters<FastifyPluginAsync>[0],
  duelMatchId: string,
): Promise<void> {
  await publishTournamentFixtureProgress(app.pg, app.realtime, app.log, {
    duelMatchId,
    sequence: Date.now(),
  });
}

interface NewlySettledRegularFixture {
  fixtureId: string;
  tournamentId: string;
}

async function reconcileNewlySettledRegularFixture(
  app: Parameters<FastifyPluginAsync>[0],
  fixture: NewlySettledRegularFixture,
): Promise<void> {
  try {
    await app.reconcileTournamentLifecycleBestEffort({ tournamentId: fixture.tournamentId });
  } catch (err) {
    app.log.error({ err, fixture }, 'regular tournament lifecycle reconcile failed');
  }
}

async function reconcileNewlySettledRegularFixtures(
  app: Parameters<FastifyPluginAsync>[0],
  fixtures: Iterable<NewlySettledRegularFixture>,
): Promise<void> {
  const uniqueFixtures = new Map<string, NewlySettledRegularFixture>();
  for (const fixture of fixtures) {
    uniqueFixtures.set(fixture.fixtureId, fixture);
  }
  for (const fixture of uniqueFixtures.values()) {
    await reconcileNewlySettledRegularFixture(app, fixture);
  }
}

async function isSettled(client: PoolClient, matchId: string): Promise<boolean> {
  const { rows } = await client.query<{ status: MatchStatus }>(
    `select status from amateur_duel_match where id = $1`,
    [matchId],
  );
  return rows[0]?.status === 'settled';
}

export const amateurDuelRoutes: FastifyPluginAsync<{
  accessSecret?: string;
  shotProgressWorkerEnabled?: boolean;
  fightWorkerEnabled?: boolean;
  fightRuntimeRecoveryEnabled?: boolean;
  duelSeedSecret: string;
  systemUserId?: string;
}> = async (app, opts) => {
  if (opts.shotProgressWorkerEnabled) {
    let stop: (() => Promise<void>) | undefined;
    app.addHook('onReady', async () => { stop = startDuelShotProgressWorker(app); });
    app.addHook('preClose', async () => { await stop?.(); });
  }
  // Duel fights are suspended: no routes, sockets, runtime or polling workers.
  app.get('/duel/amateur/templates', { preHandler: [app.authenticate] }, async () => {
    const { rows } = await app.pg.query<DuelTemplateRow>(
      `with ranked_templates as (
         select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
                matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
                period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
                ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
                ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
                stake_amount, entry_fee_amount, required_inventory_item_id,
                inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
                win_star_reward, reward_rules, created_at, updated_at,
                row_number() over (partition by duel_kind order by starts_at asc, created_at desc, id asc) as template_rank
           from amateur_duel_template
          where deleted_at is null and is_active
       )
       select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
              matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
              period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
              ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
              ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
              stake_amount, entry_fee_amount, required_inventory_item_id,
              inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
              win_star_reward, reward_rules, created_at, updated_at
         from ranked_templates
        where template_rank = 1
        order by starts_at asc, created_at desc`,
    );
    return {
      templates: rows.map((template) => ({
        id: template.id,
        title: template.title,
        description: template.description,
        difficulty: template.difficulty,
        duel_kind: template.duel_kind,
        duel_variant: template.duel_variant,
        ranked_enabled: template.ranked_enabled,
        matchmaking_enabled: template.matchmaking_enabled,
        matchmaking_venue_policy: template.matchmaking_venue_policy,
        starts_at: template.starts_at.toISOString(),
        ends_at: template.ends_at.toISOString(),
        total_periods: Number(template.total_periods),
        shots_per_period: Number(template.shots_per_period),
        period_duration_ms: Number(template.period_duration_ms),
        break_duration_ms: Number(template.break_duration_ms),
        challenge_ttl_ms: Number(template.challenge_ttl_ms),
        ready_duration_ms: Number(template.ready_duration_ms),
        ready_no_show_cooldown_ms: Number(template.ready_no_show_cooldown_ms),
        matchmaking_timeout_ms: Number(template.matchmaking_timeout_ms),
        ranked_daily_limit: Number(template.ranked_daily_limit),
        ranked_same_opponent_limit: Number(template.ranked_same_opponent_limit),
        power_cap: Number(template.power_cap),
        goalie_id: template.goalie_id,
        period_speed_presets: parsePeriodSpeedPresets(template.period_speed_presets),
        period_rules: parseTemplatePeriodRules(template.period_rules, {
          duelKind: template.duel_kind,
          totalPeriods: Number(template.total_periods),
          shotsPerPeriod: Number(template.shots_per_period),
          periodDurationMs: Number(template.period_duration_ms),
        }),
        stake_amount: Number(template.stake_amount),
        entry_fee_amount: Number(template.entry_fee_amount),
        required_inventory_item_id: template.required_inventory_item_id,
        inventory_charges_per_period: Number(template.inventory_charges_per_period),
        win_points: Number(template.win_points),
        draw_points: Number(template.draw_points),
        win_currency_reward: Number(template.win_currency_reward),
        draw_currency_reward: Number(template.draw_currency_reward),
        win_star_reward: Number(template.win_star_reward),
      })),
    };
  });

  app.get('/duel/amateur/challenge/comparison', { preHandler: [app.authenticate] }, async (req) => {
    const { opponent_user_id: opponent } = z.object({ opponent_user_id: z.string().uuid() }).strict().parse(req.query);
    const me = req.user.id;
    if (me === opponent) throw new AppError('validation_error', 'Выберите другого игрока.', 400);
    return withTransaction(app, async (client) => {
      const ids = [me, opponent];
      const { rows } = await client.query<{ id: string; display_name: string; avatar_url: string | null }>(
        "select id,display_name,avatar_url from users where id=any($1::uuid[]) and account_kind='player'",
        [ids],
      );
      if (rows.length !== 2) return { comparison: null };
      const mine = await projectTeam(client, me);
      const theirs = await projectTeam(client, opponent);
      if (!mine || !theirs) return { comparison: null };
      const uniforms = await selectedUniformSprites(client, ids);
      const arenas = await selectedHomeArenaArtwork(client, ids);
      const side = (id: string, team: typeof mine) => {
        const { display_name, avatar_url } = rows.find(row => row.id === id)!;
        return { display_name, avatar_url, team, uniform_sprites: uniforms.get(id) ?? null,
          home_arena_artwork_url: arenas.get(id) ?? null };
      };
      return { comparison: {
        me: side(me, mine), opponent: side(opponent, theirs),
        head_to_head: await duelPair(client, me, opponent),
      } };
    });
  });

  app.get(
    '/duel/amateur/challenge/availability',
    { preHandler: [app.authenticate] },
    async (req) => {
      const query = z.object({ opponent_user_id: z.string().uuid() }).parse(req.query);
      return withTransaction(app, async (client) => {
        await assertNotPlayoffOpponents(client, req.user.id, query.opponent_user_id);
        const settings = await getGameSettings(client);
        const now = new Date();
        const templates = await fetchMatchmakingTemplates(
          client,
          ['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'],
          now,
          false,
        );
        const durations = new Map(
          templates.map((template) => [
            template.duel_kind,
            duelAdmissionDurationMs(makeRulesSnapshot(template, settings)),
          ]),
        );
        const locks = await getTournamentGameplayLockStates(
          client,
          [req.user.id, query.opponent_user_id],
          now,
        );
        const capacity = await duelCapacities(
          client,
          [req.user.id, query.opponent_user_id],
          settings.amateur.limits,
          now,
        );
        const open = await openDuelState(client, [req.user.id, query.opponent_user_id]);
        const formats = {} as Record<
          DuelKind,
          {
            available: boolean;
            reason: string | null;
            retryAt: string | null;
            player: 'self' | 'opponent' | null;
          }
        >;
        for (const kind of ['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'] as const) {
          const duration = durations.get(kind) ?? 0;
          const selfLock = getSafeSegmentStartLockFromState(locks.get(req.user.id)!, now, duration);
          const opponentLock = getSafeSegmentStartLockFromState(
            locks.get(query.opponent_user_id)!,
            now,
            duration,
          );
          const self = capacity.get(req.user.id)![kind];
          const opponent = capacity.get(query.opponent_user_id)![kind];
          const pair = pairAvailability(
            self,
            opponent,
            open.counts.get(req.user.id) ?? 0,
            open.counts.get(query.opponent_user_id) ?? 0,
            open.outgoing.get(req.user.id) ?? 0,
            MAX_OPEN_DUEL_SLOTS,
            Math.min(settings.amateur.limits.outgoingInvites, self.available),
          );
          const blocked = selfLock.blocked
            ? {
                available: false,
                reason: 'tournament',
                player: 'self' as const,
                retryAt: selfLock.endsAt,
              }
            : opponentLock.blocked
              ? {
                  available: false,
                  reason: 'tournament',
                  player: 'opponent' as const,
                  retryAt: opponentLock.endsAt,
                }
              : pair;
          formats[kind] = {
            available: blocked.available,
            reason: blocked.reason,
            retryAt: blocked?.retryAt?.toISOString() ?? null,
            player: blocked.player,
          };
        }
        return { available: Object.values(formats).some((format) => format.available), formats };
      });
    },
  );

  app.get('/duel/amateur/opponents', { preHandler: [app.authenticate] }, async (req) => {
    const query = z
      .object({
        q: z.string().trim().max(100).default(''),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        kinds: z.string().optional(),
      })
      .parse(req.query);
    const requestedKinds = query.kinds?.split(',') ?? [
      'express',
      'express_plus',
      'classic',
      'sniper',
      'marathon',
  'rhythm',
    ];
    if (
      requestedKinds.length === 0 ||
      requestedKinds.some(
        (kind) => !['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'].includes(kind),
      )
    ) {
      throw new AppError('validation_error', 'invalid duel kinds', 400);
    }
    return withTransaction(app, async (client) => {
      const settings = await getGameSettings(client);
      const now = new Date();
      const selfCapacity = (
        await duelCapacities(client, [req.user.id], settings.amateur.limits, now)
      ).get(req.user.id)!;
      const selfOpen = await openDuelState(client, [req.user.id]);
      if (
        requestedKinds.every((kind) => selfCapacity[kind as DuelKind].reason !== null) ||
        (selfOpen.counts.get(req.user.id) ?? 0) >= MAX_OPEN_DUEL_SLOTS ||
        (selfOpen.outgoing.get(req.user.id) ?? 0) >= settings.amateur.limits.outgoingInvites
      ) {
        return { users: [] };
      }
      type CandidateRow = {
        id: string;
        display_name: string;
        avatar_url: string | null;
        last_seen_at: Date | null;
        lifetime_goals_total: number;
        level: number;
      };
      const templates = await fetchMatchmakingTemplates(
        client,
        ['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'],
        now,
        false,
      );
      const formatDurations = templates.map((template) => ({
        kind: template.duel_kind,
        durationMs: duelAdmissionDurationMs(makeRulesSnapshot(template, settings)),
      }));
      const users: Array<{
        userId: string;
        displayName: string;
        avatarUrl: string | null;
        lastSeenAt: string | null;
        format_locks: Record<string, GameplayLockDTO | null>;
        format_limits: Record<
          string,
          { available: boolean; reason: string | null; retryAt: string | null }
        >;
      }> = [];
      let offset = 0;
      while (users.length < query.limit) {
        const { rows } = await client.query<CandidateRow>(
          `select id, display_name, avatar_url, last_seen_at, lifetime_goals_total, level
           from users
          where id <> $1
            and (level >= 2 or amateur_access_preserved or daily_goals_total >= $4)
            and ($2 = '' or display_name ilike '%' || $2 || '%')
          order by last_seen_at desc nulls last, display_name asc, id asc
          limit 50 offset $3`,
          [req.user.id, query.q, offset, settings.amateur.unlockGoalsRequired],
        );
        if (rows.length === 0) break;
        offset += rows.length;
        const ids = rows.map((row) => row.id);
        const locks = await getTournamentGameplayLockStates(client, ids, now);
        const playoffOpponents = await getBlockedPlayoffOpponentIds(client, req.user.id, ids);
        const available = rows.filter(
          (row) => !locks.get(row.id)!.blocked && !playoffOpponents.has(row.id),
        );
        const capacities = await duelCapacities(
          client,
          available.map((row) => row.id),
          settings.amateur.limits,
          now,
        );
        const open = await openDuelState(client, [req.user.id, ...available.map((row) => row.id)]);
        for (const row of available) {
          if (open.pairs.has([req.user.id, row.id].sort().join(':'))) continue;
          const formatLimits = Object.fromEntries(
            (['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'] as const).map((kind) => {
              const self = selfCapacity[kind];
              const opponent = capacities.get(row.id)![kind];
              const result = pairAvailability(
                self,
                opponent,
                selfOpen.counts.get(req.user.id) ?? 0,
                open.counts.get(row.id) ?? 0,
                selfOpen.outgoing.get(req.user.id) ?? 0,
                MAX_OPEN_DUEL_SLOTS,
                Math.min(settings.amateur.limits.outgoingInvites, self.available),
              );
              return [
                kind,
                {
                  available: result.available,
                  reason: result.reason,
                  retryAt: result.retryAt?.toISOString() ?? null,
                },
              ];
            }),
          );
          const formatLocks = Object.fromEntries(
            formatDurations.map(({ kind, durationMs }) => [
              kind,
              toDuelLockDto(getSafeSegmentStartLockFromState(locks.get(row.id)!, now, durationMs)),
            ]),
          );
          if (
            !requestedKinds.some(
              (kind) => formatLimits[kind]?.available && !formatLocks[kind]?.blocked,
            )
          )
            continue;
          users.push({
            userId: row.id,
            displayName: row.display_name,
            avatarUrl: row.avatar_url,
            lastSeenAt: row.last_seen_at?.toISOString() ?? null,
            format_locks: formatLocks,
            format_limits: formatLimits,
          });
          if (users.length >= query.limit) break;
        }
        if (rows.length < 50) break;
      }
      return { users };
    });
  });

  app.get('/duel/amateur/matches', { preHandler: [app.authenticate] }, async (req) => {
    await withTransaction(app, async (client) => {
      await lockUserGameplay(client, req.user.id);
      if ((await getTournamentGameplayLockState(client, req.user.id, new Date())).blocked) {
        await cancelLockedMatchmakingTicket(client, req.user.id);
      }
    });
    const response = await withTransaction(app, async (client) => {
      const now = new Date();
      const { rows } = await client.query<DuelMatchRow>(
        `select m.*, cu.display_name as challenger_name, cu.avatar_url as challenger_avatar_url,
                cu.last_seen_at as challenger_last_seen_at,
                ou.display_name as opponent_name, ou.avatar_url as opponent_avatar_url,
                ou.last_seen_at as opponent_last_seen_at
           from amateur_duel_match m
           join users cu on cu.id = m.challenger_user_id
           join users ou on ou.id = m.opponent_user_id
	          where (m.challenger_user_id = $1 or m.opponent_user_id = $1)
	            and m.status in ('invited', 'ready_check', 'active', 'settled')
	            and (
	              m.source <> 'tournament'
	              or coalesce((select (value #>> '{}')::boolean from game_settings
	                            where key = 'tournaments.enabled'), false)
	            )
	          order by case when m.status in ('invited', 'ready_check', 'active') then 0 else 1 end,
	                   m.created_at desc
	          limit 50`,
        [req.user.id],
      );
      const visibleMatches: DuelMatchRow[] = [];
      await lockMatchRewardRecipients(
        client,
        rows.filter((row) => !isTerminalMatchStatus(row.status)).map((row) => row.id),
      );
      const changedMatchIds = new Set<string>();
      const newlySettledRegularFixtures = new Map<string, NewlySettledRegularFixture>();
      for (const row of rows) {
        await client.query('savepoint duel_read_item');
        let match: DuelMatchRow;
        try {
          // Settled history cannot award again and does not need recipient write locks.
          const terminal = isTerminalMatchStatus(row.status);
          const visibleMatch = terminal ? row : await fetchVisibleMatchForUpdate(client, row.id);
          if (terminal) await assertTournamentDuelVisible(client, visibleMatch);
          let reconciled: ReconciledMatch;
          if (isTerminalMatchStatus(visibleMatch.status)) {
            reconciled = { match: visibleMatch, changed: false };
          } else {
            await assertTournamentDuelPlayable(client, visibleMatch);
            reconciled = await reconcileMatch(client, visibleMatch, now, true);
          }
          if (reconciled.changed) changedMatchIds.add(reconciled.match.id);
          if (reconciled.newlySettledRegularFixture !== undefined)
            newlySettledRegularFixtures.set(
              reconciled.newlySettledRegularFixture.fixtureId,
              reconciled.newlySettledRegularFixture,
            );
          match = reconciled.match;
          await client.query('release savepoint duel_read_item');
        } catch (err) {
          await client.query('rollback to savepoint duel_read_item');
          await client.query('release savepoint duel_read_item');
          if (!(err instanceof AppError) || err.statusCode !== 409) throw err;
          app.log.warn(
            { matchId: row.id, conflictCode: err.code },
            'duel list kept unreconciled match after read conflict',
          );
          match = await fetchVisibleMatchForUpdate(client, row.id);
        }
        if (
          match.status === 'invited' ||
          match.status === 'ready_check' ||
          match.status === 'active' ||
          match.status === 'settled'
        ) {
          visibleMatches.push(match);
        }
      }
      const inventoryAvailable = await fetchAvailableInventory(client, req.user.id);
      const matches: DuelMatchDTO[] = [];
      const terminalMatches: DuelMatchRow[] = [];
      for (const match of visibleMatches) {
        if (isTerminalMatchStatus(match.status)) terminalMatches.push(match);
        else matches.push(await buildMatchDto(client, match, req.user.id, now, inventoryAvailable));
      }
      const limitSettings = (await getGameSettings(client)).amateur.limits;
      const formatCapacities = (
        await duelCapacities(client, [req.user.id], limitSettings, now)
      ).get(req.user.id)!;
      const limitUsage = await duelLimitUsage(client, req.user.id, limitSettings, now);
      return {
        matches,
        terminalMatches,
        matchOrder: visibleMatches.map(match => match.id),
        inventoryAvailable,
        now,
        duelLock: await duelLockDto(client, req.user.id, new Date()),
        formatLocks: await duelFormatLocks(client, req.user.id, new Date()),
        formatLimits: Object.fromEntries(
          (['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'] as const).map((kind) => {
            const capacity = formatCapacities[kind];
            return [
              kind,
              {
                available: capacity.reason === null,
                reason: capacity.reason,
                retryAt: capacity.retryAt?.toISOString() ?? null,
              },
            ];
          }),
        ),
        limitUsage,
        changedMatchIds: [...changedMatchIds],
        newlySettledRegularFixtures: [...newlySettledRegularFixtures.values()],
      };
    });
    // History rendering can scan old shot details. Release live match/player locks
    // before this work so a background list cannot hold up a shot in another game.
    const history = await withTransaction(app, async client => {
      const matches: DuelMatchDTO[] = [];
      for (const match of response.terminalMatches) {
        matches.push(await buildMatchDto(client, match, req.user.id, response.now, response.inventoryAvailable));
      }
      return matches;
    });
    const matchesById = new Map([...response.matches, ...history].map(match => [match.id, match]));
    for (const matchId of response.changedMatchIds) {
      await publishDuelFixtureProgress(app, matchId);
    }
    await reconcileNewlySettledRegularFixtures(app, response.newlySettledRegularFixtures);
    return {
      matches: response.matchOrder.map(id => matchesById.get(id)!),
      duel_lock: response.duelLock,
      gameplay_lock: response.duelLock,
      format_locks: response.formatLocks,
      format_limits: response.formatLimits,
      duel_limits: response.limitUsage,
      open_duel_slots_limit: MAX_OPEN_DUEL_SLOTS,
      matchmaking_enabled: response.duelLock === null,
    };
  });

  app.get('/duel/amateur/history', { preHandler: [app.authenticate] }, async (req) => {
    const query = duelHistoryQuerySchema.parse(req.query);
    return withTransaction(app, async (client) => {
      const now = new Date();
      const seasonFilterSql = query.season_key ? `and m.season_key = $2` : '';
      const listParams = query.season_key
        ? [req.user.id, query.season_key, query.limit, query.offset]
        : [req.user.id, query.limit, query.offset];
      const limitParam = query.season_key ? '$3' : '$2';
      const offsetParam = query.season_key ? '$4' : '$3';
      const { rows } = await client.query<DuelMatchRow>(
        `select m.*, cu.display_name as challenger_name, cu.avatar_url as challenger_avatar_url,
                    cu.last_seen_at as challenger_last_seen_at,
	                ou.display_name as opponent_name, ou.avatar_url as opponent_avatar_url,
                    ou.last_seen_at as opponent_last_seen_at
	           from amateur_duel_match m
	           join users cu on cu.id = m.challenger_user_id
	           join users ou on ou.id = m.opponent_user_id
	          where (m.challenger_user_id = $1 or m.opponent_user_id = $1)
	            and m.status = 'settled'
	            and m.source <> 'tournament'
	            ${seasonFilterSql}
	          order by coalesce(m.settled_at, m.created_at) desc, m.created_at desc
	          limit ${limitParam}
	         offset ${offsetParam}`,
        listParams,
      );
      const statsParams = query.season_key ? [req.user.id, query.season_key] : [req.user.id];
      const { rows: statsRows } = await client.query<{
        duels: number;
        wins: number;
        points: number;
      }>(
        `select count(*)::int as duels,
	                count(*) filter (where m.winner_user_id = $1)::int as wins,
	                coalesce(sum(p.result_points), 0)::int as points
	           from amateur_duel_match m
	           join amateur_duel_participant p on p.match_id = m.id and p.user_id = $1
	          where m.status = 'settled'
	            and m.source <> 'tournament'
	            ${seasonFilterSql}`,
        statsParams,
      );
      const { rows: seasonRows } = await client.query<{ season_key: string }>(
        `select distinct season_key
	           from (
	             select m.season_key
	               from amateur_duel_match m
	              where (m.challenger_user_id = $1 or m.opponent_user_id = $1)
	                and m.status = 'settled'
	                and m.source <> 'tournament'
	             union
	             select r.season_key
	               from amateur_duel_rating_live r
	              where r.user_id = $1
	           ) seasons
	          order by season_key desc`,
        [req.user.id],
      );
      const ratingPlace = query.season_key
        ? await client
            .query<{ rank: number }>(
              `select ranked.rank::int as rank
	                 from (
	                   select r.user_id,
	                          row_number() over (
	                            order by r.points desc, r.wins desc, r.active_duration_seconds asc,
	                                     u.display_name asc
	                          ) as rank
	                     from amateur_duel_rating_live r
	                     join users u on u.id = r.user_id
	                    where r.season_key = $1
	                 ) ranked
	                where ranked.user_id = $2`,
              [query.season_key, req.user.id],
            )
            .then((result) => result.rows[0]?.rank ?? null)
        : null;
      const matches: DuelMatchDTO[] = [];
      for (const row of rows) {
        matches.push(await buildMatchDto(client, row, req.user.id, now));
      }
      return {
        season_key: query.season_key ?? null,
        seasons: seasonRows.map((row) => row.season_key),
        rating_place: ratingPlace,
        stats: statsRows[0] ?? { duels: 0, wins: 0, points: 0 },
        matches,
      };
    });
  });

  app.get('/duel/amateur/history/calendar', { preHandler: [app.authenticate] }, async (req) => {
    const query = duelHistoryCalendarQuerySchema.parse(req.query);
    const { rows: userRows } = await app.pg.query<{ timezone: string }>(
      `select coalesce(timezone, 'Europe/Moscow') as timezone from users where id = $1`,
      [req.user.id],
    );
    const timezone = userRows[0]?.timezone ?? 'Europe/Moscow';
    const currentMonth = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
    })
      .formatToParts(new Date())
      .reduce<Record<string, string>>((parts, part) => {
        if (part.type === 'year' || part.type === 'month') parts[part.type] = part.value;
        return parts;
      }, {});
    const monthKey =
      query.month_key ?? `${currentMonth.year ?? '1970'}-${currentMonth.month ?? '01'}`;
    const validDuelSql = `
      from amateur_duel_match m
      join amateur_duel_participant me on me.match_id = m.id and me.user_id = $1
      join amateur_duel_participant opponent on opponent.match_id = m.id and opponent.user_id <> $1
      join users opponent_user on opponent_user.id = opponent.user_id
      where (m.challenger_user_id = $1 or m.opponent_user_id = $1)
        and m.status = 'settled'
        and m.source <> 'tournament'
        and m.settled_at is not null`;
    const { rows: monthRows } = await app.pg.query<{
      id: string;
      local_day: number;
      settled_at: Date;
      opponent_user_id: string;
      opponent_display_name: string;
      opponent_avatar_url: string | null;
      duel_kind: DuelKind;
      my_goals: number;
      opponent_goals: number;
      my_score: number;
      opponent_score: number;
      marathon_window_ms: 4000 | 7000 | null;
      winner_user_id: string | null;
      outcome: DuelOutcome;
      source: AmateurDuelSource;
      home_user_id: string | null;
      venue_policy: MatchmakingVenuePolicy | 'direct_challenge' | 'home_selected' | null;
      reward_metadata: Record<string, unknown> | null;
    }>(
      `select m.id,
              extract(day from m.settled_at at time zone $2)::int as local_day,
              m.settled_at,
              opponent.user_id as opponent_user_id,
              opponent_user.display_name as opponent_display_name,
              opponent_user.avatar_url as opponent_avatar_url,
              m.duel_kind,
              me.goals as my_goals,
              opponent.goals as opponent_goals,
              case when m.duel_kind='sniper' then me.sniper_points / 10.0 when m.duel_kind in ('marathon','rhythm') then me.format_score else me.goals end as my_score,
              case when m.duel_kind='sniper' then opponent.sniper_points / 10.0 when m.duel_kind in ('marathon','rhythm') then opponent.format_score else opponent.goals end as opponent_score,
              (m.rules_snapshot->>'marathonWindowMs')::int as marathon_window_ms,
              m.winner_user_id,
              m.outcome,
              m.source,
              m.home_user_id,
              m.venue_policy,
              (select reward.metadata from currency_ledger reward
                where reward.duel_match_id = m.id and reward.user_id = $1
                  and reward.reason = 'duel_reward'
                order by reward.id desc limit 1) as reward_metadata
         ${validDuelSql}
          and to_char(m.settled_at at time zone $2, 'YYYY-MM') = $3
        order by m.settled_at asc`,
      [req.user.id, timezone, monthKey],
    );
    const { rows: summaryRows } = await app.pg.query<{
      played: number;
      wins: number;
      draws: number;
      losses: number;
    }>(
      `select count(*)::int as played,
              count(*) filter (where m.winner_user_id = $1)::int as wins,
              count(*) filter (where m.outcome = 'draw')::int as draws,
              count(*) filter (
                where m.outcome <> 'draw' and m.winner_user_id is distinct from $1
              )::int as losses
         ${validDuelSql}`,
      [req.user.id],
    );
    const { rows: availableRows } = await app.pg.query<{ month_key: string }>(
      `select distinct to_char(m.settled_at at time zone $2, 'YYYY-MM') as month_key
         ${validDuelSql}
        order by month_key desc`,
      [req.user.id, timezone],
    );
    const stats = summaryRows[0] ?? { played: 0, wins: 0, draws: 0, losses: 0 };
    const days = new Map<number, Array<Record<string, unknown>>>();
    for (const row of monthRows) {
      const result =
        row.outcome === 'draw' ? 'draw' : row.winner_user_id === req.user.id ? 'win' : 'loss';
      const matches = days.get(row.local_day) ?? [];
      matches.push({
        id: row.id,
        settled_at: row.settled_at.toISOString(),
        opponent: {
          user_id: row.opponent_user_id,
          display_name: row.opponent_display_name,
          avatar_url: row.opponent_avatar_url,
        },
        duel_kind: row.duel_kind,
        my_goals: Number(row.my_goals),
        opponent_goals: Number(row.opponent_goals),
        my_score: Number(row.my_score),
        opponent_score: Number(row.opponent_score),
        ...(row.duel_kind === 'marathon' ? { marathon_window_ms: row.marathon_window_ms ?? 7000 } : {}),
        venue_role: duelVenueRole(
          {
            source: row.source,
            venuePolicy: row.venue_policy,
            homeUserId: row.home_user_id,
          },
          req.user.id,
        ),
        result,
        earned_reward: earnedRewardFromMetadata(row.reward_metadata ?? undefined),
      });
      days.set(row.local_day, matches);
    }
    const availableMonths = availableRows.map((row) => row.month_key);
    return {
      month_key: monthKey,
      timezone,
      available_months: availableMonths,
      range: {
        from: availableMonths.at(-1) ?? monthKey,
        to: availableMonths[0] ?? monthKey,
      },
      stats: {
        ...stats,
        win_percentage: stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0,
      },
      days: [...days.entries()].map(([day, matches]) => ({ day, matches })),
    };
  });

  app.get('/duel/amateur/events', { preHandler: [app.authenticate] }, async (req) => {
    const response = await withTransaction(app, async (client) => {
      const now = new Date();
      const { rows } = await client.query<DuelMatchRow>(
        `select m.*, cu.display_name as challenger_name, cu.avatar_url as challenger_avatar_url,
                cu.last_seen_at as challenger_last_seen_at,
                ou.display_name as opponent_name, ou.avatar_url as opponent_avatar_url,
                ou.last_seen_at as opponent_last_seen_at
           from amateur_duel_match m
           join users cu on cu.id = m.challenger_user_id
           join users ou on ou.id = m.opponent_user_id
          where (m.challenger_user_id = $1 or m.opponent_user_id = $1)
            and m.status in ('invited', 'ready_check', 'active')
            and (
              m.source <> 'tournament'
              or coalesce((select (value #>> '{}')::boolean from game_settings
                            where key = 'tournaments.enabled'), false)
            )
          order by m.starts_at asc, m.created_at desc
          limit 10`,
        [req.user.id],
      );
      const events: DuelMatchDTO[] = [];
      await lockMatchRewardRecipients(
        client,
        rows.map((row) => row.id),
      );
      const changedMatchIds = new Set<string>();
      const newlySettledRegularFixtures = new Map<string, NewlySettledRegularFixture>();
      for (const row of rows) {
        await client.query('savepoint duel_event_read_item');
        let match: DuelMatchRow;
        try {
          const reconciled = await reconcileMatch(
            client,
            await fetchPlayableMatchForUpdate(client, row.id),
            now,
            true,
          );
          if (reconciled.changed) changedMatchIds.add(reconciled.match.id);
          if (reconciled.newlySettledRegularFixture !== undefined)
            newlySettledRegularFixtures.set(
              reconciled.newlySettledRegularFixture.fixtureId,
              reconciled.newlySettledRegularFixture,
            );
          match = reconciled.match;
          await client.query('release savepoint duel_event_read_item');
        } catch (err) {
          await client.query('rollback to savepoint duel_event_read_item');
          await client.query('release savepoint duel_event_read_item');
          if (!(err instanceof AppError) || err.statusCode !== 409) throw err;
          app.log.warn(
            { matchId: row.id, conflictCode: err.code },
            'duel events kept unreconciled match after read conflict',
          );
          match = await fetchPlayableMatchForUpdate(client, row.id);
        }
        if (
          match.status === 'invited' ||
          match.status === 'ready_check' ||
          match.status === 'active'
        ) {
          events.push(await buildMatchDto(client, match, req.user.id, now));
        }
      }
      return {
        events,
        changedMatchIds: [...changedMatchIds],
        newlySettledRegularFixtures: [...newlySettledRegularFixtures.values()],
      };
    });
    for (const matchId of response.changedMatchIds) {
      await publishDuelFixtureProgress(app, matchId);
    }
    await reconcileNewlySettledRegularFixtures(app, response.newlySettledRegularFixtures);
    return { events: response.events };
  });

  app.post('/duel/amateur/challenge', { preHandler: [app.authenticate] }, async (req) => {
    const body = z
      .object({
        template_id: uuid,
        opponent_user_id: uuid,
        marathon_window_ms: z.union([z.literal(4000), z.literal(7000)]).optional(),
      })
      .safeParse(req.body);
    if (!body.success) throw new AppError('bad_request', 'invalid duel challenge payload', 400);
    const { template_id: templateId, opponent_user_id: opponentUserId } = body.data;
    if (opponentUserId === req.user.id) {
      throw new AppError('bad_request', 'cannot challenge yourself', 400);
    }

    const result = await withTransaction(app, async (client) => {
      await lockDuelPlayers(client, [req.user.id, opponentUserId]);
      const now = new Date();
      await assertFullAmateurAccess(client, req.user.id);
      await assertFullAmateurAccess(client, opponentUserId);
      await assertNotPlayoffOpponents(client, req.user.id, opponentUserId);
      const template = await fetchTemplate(client, templateId);
      if (!template.is_active) throw new AppError('conflict', 'duel template is inactive', 409);
      if (now >= template.ends_at)
        throw new AppError('conflict', 'duel template window is closed', 409);
      const settings = await getGameSettings(client);
      await assertDuelCapacity(
        client,
        [req.user.id, opponentUserId],
        template.duel_kind,
        settings.amateur.limits,
        now,
      );
      await assertOutgoingInviteCapacity(
        client,
        req.user.id,
        template.duel_kind,
        settings.amateur.limits,
        now,
      );
      await assertOrdinaryDuelStart(
        client,
        [req.user.id, opponentUserId],
        makeRulesSnapshot(template, settings),
        now,
      );
      const { match, rules } = await createOpenMatch(client, {
        template,
        challengerUserId: req.user.id,
        opponentUserId,
        now,
        source: 'challenge',
        ...(template.duel_kind === 'marathon'
          ? { marathonWindowMs: body.data.marathon_window_ms ?? 7000 }
          : {}),
      });
      await appendEvent(client, req.user.id, 'amateur_duel_challenge_created', {
        match_id: match.id,
        template_id: template.id,
        opponent_user_id: opponentUserId,
      });
      return {
        matchId: match.id,
        title: rules.title,
        rules,
        startsAt: match.starts_at,
        replyByAt: match.ready_expires_at ?? match.ends_at,
      };
    });

    const challengerName = await fetchDisplayName(app.pg, req.user.id);
    const inviteMessage = buildDuelInviteMessage(
      result.matchId,
      challengerName,
      result.rules,
      result.startsAt,
      result.replyByAt,
    );
    await notifyDuelMessage(
      app,
      req.user.id,
      opponentUserId,
      inviteMessage.content,
      inviteMessage.metadata,
      { markReadForTarget: true, silent: true },
    ).catch((err) => app.log.warn({ err, matchId: result.matchId }, 'duel DM notification failed'));
    void enqueueDuelPush(app.pg, {
      userId: opponentUserId,
      eventType: 'duel.challenge_received',
      eventKey: `duel:challenge:${result.matchId}`,
      variables: { challengerName, matchId: result.matchId },
      fallback: {
        title: 'Вас вызвали на дуэль',
        body: `${challengerName} ждёт ответа в любительской лиге.`,
        url: '/?view=amateur',
      },
      tag: `ultimate-hockey-duel-challenge-${result.matchId}`,
    }).catch((err) => app.log.warn({ err, matchId: result.matchId }, 'duel push failed'));

    const match = await withTransaction(app, async (client) => {
      const row = await fetchMatchForUpdate(client, result.matchId);
      return buildMatchDto(client, row, req.user.id, new Date());
    });
    return { match };
  });

  app.post(
    '/duel/amateur/matches/:matchId/accept',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const accepted = await withTransaction(app, async (client) => {
        await lockRatingLifecycle(client);
        await lockMatchGameplay(client, params.matchId);
        let match = await fetchPlayableMatchForUpdate(client, params.matchId);
        const now = new Date();
        if (match.opponent_user_id !== req.user.id) {
          throw new AppError('forbidden', 'only challenged player can accept duel', 403);
        }
        if (match.status !== 'invited') {
          throw new AppError('conflict', 'duel challenge is not pending', 409);
        }
        await assertFullAmateurAccess(client, match.challenger_user_id);
        await assertFullAmateurAccess(client, match.opponent_user_id);
        if (match.source !== 'tournament') {
          await assertNotPlayoffOpponents(client, match.challenger_user_id, match.opponent_user_id);
        }
        const template = match.template_id ? await fetchTemplate(client, match.template_id) : null;
        if (!template || !template.is_active) {
          throw new AppError('conflict', 'duel template is inactive', 409);
        }
        if (now >= template.ends_at) throw new AppError('conflict', 'duel window is closed', 409);
        const settings = await getGameSettings(client);
        const rules =
          match.duel_kind === 'sniper' || match.duel_kind === 'marathon' || match.duel_kind === 'rhythm'
            ? parseRulesSnapshot(match.rules_snapshot)
            : makeRulesSnapshot(template, settings, match.reward_rules);
        await reserveDuelCapacity(
          client,
          match.id,
          [match.challenger_user_id, match.opponent_user_id],
          rules.duelKind,
          settings.amateur.limits,
          now,
        );
        await snapshotOrdinaryReward(
          client,
          match.id,
          [match.challenger_user_id, match.opponent_user_id],
          settings.amateur.duelRewards,
        );
        if (match.source !== 'tournament')
          await assertOrdinaryDuelStart(
            client,
            [match.challenger_user_id, match.opponent_user_id],
            rules,
            now,
          );
        const readyExpiresAt = new Date(now.getTime() + rules.readyDurationMs);
        const { rows } = await client.query<DuelMatchRow>(
          `update amateur_duel_match
            set status = 'ready_check',
                rules_snapshot = $2,
                duel_kind = $10,
                starts_at = greatest($3::timestamptz, $4::timestamptz),
                ends_at = $5,
                ready_expires_at = $6,
                stake_amount = $7,
                entry_fee_amount = $8,
                game_core_version = $9,
                season_key = $11,
                updated_at = now()
          where id = $1
          returning *`,
          [
            match.id,
            JSON.stringify(rules),
            template.starts_at,
            now,
            template.ends_at,
            readyExpiresAt,
            rules.stakeAmount,
            rules.entryFeeAmount,
            GAME_CORE_VERSION,
            rules.duelKind,
            seasonKeyMoscow(now),
          ],
        );
        match = rows[0]!;
        await client.query(
          `update amateur_duel_participant
              set state = 'loadout_pending',
                  updated_at = now()
            where match_id = $1`,
          [match.id],
        );
        return {
          matchId: match.id,
          challengerUserId: match.challenger_user_id,
          title: rules.title,
        };
      });
      await publishDuelFixtureProgress(app, accepted.matchId);

      const opponentName = await fetchDisplayName(app.pg, req.user.id);
      await notifyDuelMessage(
        app,
        req.user.id,
        accepted.challengerUserId,
        `${opponentName} принял дуэль «${accepted.title}».`,
        undefined,
        { markReadForTarget: true, silent: true },
      ).catch((err) =>
        app.log.warn({ err, matchId: accepted.matchId }, 'duel accept DM notification failed'),
      );

      return withTransaction(app, async (client) => {
        const match = await fetchMatchForUpdate(client, accepted.matchId);
        return { match: await buildMatchStateDto(client, match, req.user.id, new Date()) };
      });
    },
  );

  app.post(
    '/duel/amateur/matches/:matchId/decline',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const declined = await withTransaction(app, async (client) => {
        const now = new Date();
        let match = await fetchPlayableMatchForUpdate(client, params.matchId);
        if (match.opponent_user_id !== req.user.id) {
          throw new AppError('forbidden', 'only challenged player can decline duel', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        match = (await reconcileMatch(client, match, now)).match;
        if (match.status !== 'invited') {
          throw new AppError('conflict', 'duel challenge is not pending', 409);
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        await client.query(
          `update amateur_duel_match
            set status = 'cancelled',
                settled_reason = 'declined',
                settled_at = $2,
                updated_at = now()
          where id = $1 and status = 'invited'`,
          [match.id, now],
        );
        await client.query(
          `update amateur_duel_participant
            set state = case when user_id = $2 then 'forfeit' else state end,
                updated_at = now()
          where match_id = $1`,
          [match.id, req.user.id],
        );
        await appendEvent(client, req.user.id, 'amateur_duel_challenge_declined', {
          match_id: match.id,
          challenger_user_id: match.challenger_user_id,
        });
        const updated = await fetchMatchForUpdate(client, match.id);
        return {
          matchId: match.id,
          challengerUserId: match.challenger_user_id,
          title: rules.title,
          match: await buildMatchStateDto(client, updated, req.user.id, now),
        };
      });

      const opponentName = await fetchDisplayName(app.pg, req.user.id);
      await notifyDuelMessage(
        app,
        req.user.id,
        declined.challengerUserId,
        `${opponentName} отклонил приглашение на дуэль «${declined.title}».`,
      ).catch((err) =>
        app.log.warn({ err, matchId: declined.matchId }, 'duel decline DM notification failed'),
      );

      return { match: declined.match };
    },
  );

  app.post(
    '/duel/amateur/matches/:matchId/cancel',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const cancelled = await withTransaction(app, async (client) => {
        await lockMatchGameplay(client, params.matchId);
        const now = new Date();
        let match = await fetchPlayableMatchForUpdate(client, params.matchId);
        if (
          match.challenger_user_id !== req.user.id &&
          (match.status === 'invited' || match.opponent_user_id !== req.user.id)
        ) {
          throw new AppError('forbidden', 'duel cannot be cancelled by this player', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        match = (await reconcileMatch(client, match, now)).match;
        if (
          match.status !== 'invited' &&
          match.status !== 'ready_check' &&
          match.status !== 'active'
        ) {
          throw new AppError('conflict', 'duel has already started', 409);
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        if (match.status === 'active') {
          const shots = await client.query<{ total: number }>(
            "select count(*)::int as total from shot_session where mode='amateur_duel' and amateur_duel_match_id = $1",
            [match.id],
          );
          if (shots.rows[0]?.total !== 0) {
            throw new AppError('conflict', 'duel has already started', 409);
          }
          await client.query('update amateur_duel_match set ends_at = $2 where id = $1', [
            match.id,
            now,
          ]);
          match = (
            await settleMatchIfReady(client, await fetchMatchForUpdate(client, match.id), now)
          ).match;
          return {
            matchId: match.id,
            opponentUserId:
              match.opponent_user_id === req.user.id
                ? match.challenger_user_id
                : match.opponent_user_id,
            title: rules.title,
            match: await buildMatchStateDto(client, match, req.user.id, now),
          };
        }
        await client.query(
          `update amateur_duel_match
              set status = 'cancelled',
                  settled_reason = 'cancelled_by_challenger',
                  settled_at = $2,
                  updated_at = now()
            where id = $1 and status in ('invited', 'ready_check')`,
          [match.id, now],
        );
        if (match.source !== 'tournament') {
          await client.query(
            'update amateur_duel_limit_reservation set released_at = $2 where match_id = $1 and released_at is null',
            [match.id, now],
          );
        }
        match = await fetchMatchForUpdate(client, match.id);
        await appendEvent(client, req.user.id, 'amateur_duel_challenge_cancelled', {
          match_id: match.id,
          opponent_user_id: match.opponent_user_id,
        });
        return {
          matchId: match.id,
          opponentUserId: match.opponent_user_id,
          title: rules.title,
          match: await buildMatchStateDto(client, match, req.user.id, now),
        };
      });

      const challengerName = await fetchDisplayName(app.pg, req.user.id);
      await notifyDuelMessage(
        app,
        req.user.id,
        cancelled.opponentUserId,
        `${challengerName} отменил дуэль «${cancelled.title}».`,
      ).catch((err) =>
        app.log.warn({ err, matchId: cancelled.matchId }, 'duel cancel DM notification failed'),
      );
      return { match: cancelled.match };
    },
  );

  app.post(
    '/duel/amateur/matches/:matchId/ready',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const parsed = readyBodySchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('bad_request', 'invalid duel ready payload', 400);
      const response = await withTransaction(app, async (client) => {
        await lockMatchGameplay(client, params.matchId);
        const lockedMatch = await fetchPlayableMatchForUpdate(client, params.matchId);
        const now = new Date();
        if (
          lockedMatch.challenger_user_id !== req.user.id &&
          lockedMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        const reconciled = await reconcileMatch(client, lockedMatch, now);
        let match = reconciled.match;
        if (match.status !== 'ready_check') {
          if (match.status === 'active' && match.source === 'tournament') {
            return {
              kind: 'already_ready' as const,
              match: await buildMatchStateDto(client, match, req.user.id, now),
            };
          }
          return {
            kind: 'terminal_conflict' as const,
            matchId: match.id,
            status: match.status,
            changed: reconciled.changed,
            ...(reconciled.newlySettledRegularFixture === undefined
              ? {}
              : { newlySettledRegularFixture: reconciled.newlySettledRegularFixture }),
          };
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        if (match.source !== 'tournament')
          await assertOrdinaryDuelStart(
            client,
            [match.challenger_user_id, match.opponent_user_id],
            rules,
            now,
          );
        const loadout =
          match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules)
            ? emptyLoadout(rules.powerCap)
            : await buildLoadoutSnapshot(client, req.user.id, parsed.data.loadout, rules);
        if (match.source !== 'tournament') {
          loadout.profileSelection = await profileEquipmentSelection(client, req.user.id);
          loadout.reservationStartPeriod = 1;
        }
        const plan = match.source === 'tournament' ? null :
          await matchPlan(client, req.user.id, parsed.data.loadout.preferences, loadout.items);
        await client.query(
          `update amateur_duel_participant
              set state = 'ready',
                  career_plan = $5,
                  ready_at = $3,
                  loadout_snapshot = $4,
                  updated_at = now()
            where match_id = $1
              and user_id = $2
              and state in ('loadout_pending', 'ready')`,
          [match.id, req.user.id, now, JSON.stringify(loadout), plan],
        );
        const tournamentAttemptReady = match.source === 'tournament' && await mirrorTournamentAttemptReady(client, {
          duelMatchId: match.id,
          userId: req.user.id,
          readyAt: now,
        });
        // The match and reward recipients stay locked until this transaction commits.
        // Readiness only updated the participant and the linked attempt so far.
        match = await activateReadyMatch(
          client,
          match,
          rules,
          now,
          opts.duelSeedSecret,
          tournamentAttemptReady,
        );
        if (tournamentAttemptReady && match.status === 'active') {
          await markTournamentAttemptActive(client, match.id);
          // Activation adjusts ends_at. Refresh it without reacquiring the same locks.
          match = await fetchMatchSnapshot(client, match.id);
        }
        const readyNotice =
          tournamentAttemptReady && opts.systemUserId !== undefined
            ? await tournamentReadyNotice(client, {
                duelMatchId: match.id,
                readyUserId: req.user.id,
              })
            : null;
        return {
          kind: 'ready' as const,
          match: await buildMatchStateDto(client, match, req.user.id, now),
          readyNotice,
          bothReady: tournamentAttemptReady && match.status === 'active',
          participantUserIds: [match.challenger_user_id, match.opponent_user_id] as const,
        };
      });
      if (response.kind === 'terminal_conflict') {
        if (response.changed) await publishDuelFixtureProgress(app, response.matchId);
        if (response.newlySettledRegularFixture !== undefined) {
          await reconcileNewlySettledRegularFixture(app, response.newlySettledRegularFixture);
        }
        throw new AppError('conflict', `cannot ready in duel status '${response.status}'`, 409);
      }
      if (response.kind === 'already_ready') {
        return { match: response.match };
      }
      await publishDuelFixtureProgress(app, response.match.id);
      if (response.readyNotice !== null && opts.systemUserId !== undefined) {
        const notice = response.readyNotice;
        await notifyDuelMessage(
          app,
          opts.systemUserId,
          notice.recipientUserId,
          `«${notice.tournamentTitle}»: ${notice.readyDisplayName} подтвердил готовность к игре.`,
          {
            type: 'tournament_announcement',
            title: 'Соперник готов',
            tournamentId: notice.tournamentId,
            action: {
              type: 'tournament',
              label: 'Перейти в турнир',
              url: `/?view=amateur&section=tournaments&tournament=${encodeURIComponent(notice.tournamentId)}&tab=playoff&from=sections`,
            },
          },
        ).catch((err) =>
          app.log.warn(
            { err, matchId: response.match.id },
            'tournament readiness DM notification failed',
          ),
        );
      }
      if (response.bothReady && opts.systemUserId !== undefined) {
        await markTournamentReadinessMessagesAsRead(
          app,
          opts.systemUserId,
          response.participantUserIds,
        );
      }
      return { match: response.match };
    },
  );

  app.post(
    '/duel/amateur/matches/:matchId/tournament-loadout',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const parsed = readyBodySchema.safeParse(req.body ?? {});
      if (!parsed.success)
        throw new AppError('bad_request', 'invalid tournament loadout payload', 400);
      const response = await withTransaction(app, async (client) => {
        const now = new Date();
        const lockedMatch = await fetchPlayableMatchForUpdate(client, params.matchId);
        if (
          lockedMatch.challenger_user_id !== req.user.id &&
          lockedMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        let match = (await reconcileMatch(client, lockedMatch, now)).match;
        if (
          match.source !== 'tournament' ||
          match.status !== 'active' ||
          !usesTournamentPeriodLoadoutLifecycle(match.rules_snapshot)
        ) {
          throw new AppError('conflict', 'tournament loadout is not available', 409);
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        const participant = (await fetchParticipants(client, match.id)).find(
          (candidate) => candidate.user_id === req.user.id,
        );
        if (!participant || participant.state !== 'accepted') {
          throw new AppError(
            'conflict',
            'tournament loadout can only be confirmed before a period',
            409,
          );
        }
        const boundaryPeriod = participant.current_period + 1;
        const previousBoundaryLoadout =
          participant.tournament_loadout_period === boundaryPeriod
            ? loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap)
            : null;
        const loadout = await buildTournamentLoadoutSnapshot(client, {
          careerGear: !!participant.tournament_keeper?.tournamentGear,
          matchId: match.id,
          userId: req.user.id,
          selection: parsed.data.loadout,
          rules,
          previousBoundaryLoadout,
          previousGameLoadout:
            participant.current_period > 0
              ? loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap)
              : null,
        });
        if (
          previousBoundaryLoadout === null ||
          !sameLoadoutSelection(previousBoundaryLoadout, loadout)
        ) {
          const reservationDelta = await adjustTournamentPeriodReservation(client, {
            userId: req.user.id,
            matchId: match.id,
            previous: previousBoundaryLoadout?.items ?? [],
            next: loadout.items,
          });
          await client.query(
            `update amateur_duel_participant
                set loadout_snapshot = $3,
                    reserved_inventory_charges = reserved_inventory_charges + $4,
                    inventory_effects_snapshot = $5,
                    tournament_loadout_period = $6,
                    tournament_loadout_version = tournament_loadout_version + 1,
                    tournament_loadout_confirmed_at = $7,
                    updated_at = now()
              where match_id = $1 and user_id = $2`,
            [
              match.id,
              req.user.id,
              JSON.stringify(loadout),
              reservationDelta,
              JSON.stringify(combineEffects(loadout.items)),
              boundaryPeriod,
              now,
            ],
          );
        }
        match = await fetchMatchForUpdate(client, match.id);
        return { match: await buildMatchStateDto(client, match, req.user.id, now) };
      });
      await publishDuelFixtureProgress(app, response.match.id);
      return response;
    },
  );

  app.post('/duel/amateur/matchmaking/join', { preHandler: [app.authenticate] }, async (req) => {
    const body = matchmakingJoinSchema.safeParse(req.body);
    if (!body.success) throw new AppError('bad_request', 'invalid matchmaking payload', 400);
    const result = await withTransaction(app, async (client) => {
      await lockDuelPlayers(client, [req.user.id]);
      await assertFullAmateurAccess(client, req.user.id);
      let now = new Date();
      const lock = await duelLockDto(client, req.user.id, now);
      if (lock !== null) {
        await cancelLockedMatchmakingTicket(client, req.user.id);
        return {
          lockError: new AppError('conflict', 'gameplay is locked', 409, { gameplayLock: lock }),
        };
      }
      const templateFromLegacyPayload = body.data.template_id
        ? await fetchTemplate(client, body.data.template_id)
        : null;
      const requestedWindows = body.data.marathon_windows_ms ?? [7000];
      const requestedKinds = normalizeDuelKinds(
        body.data.duel_kinds ??
          (templateFromLegacyPayload ? [templateFromLegacyPayload.duel_kind] : []),
      );
      if (requestedKinds.length === 0) {
        throw new AppError('bad_request', 'matchmaking duel kinds are required', 400);
      }
      let templates = await fetchMatchmakingTemplates(client, requestedKinds, now);
      if (templates.length === 0) {
        throw new AppError('conflict', 'matchmaking is unavailable for selected duels', 409);
      }
      const settings = await getGameSettings(client);
      const safeTemplates: DuelTemplateRow[] = [];
      let firstUnsafeLock: GameplayLockDTO | null = null;
      for (const template of templates) {
        const startLock = await duelLockDto(
          client,
          req.user.id,
          now,
          duelAdmissionDurationMs(makeRulesSnapshot(template, settings)),
        );
        if (startLock === null) safeTemplates.push(template);
        else firstUnsafeLock ??= startLock;
      }
      if (safeTemplates.length === 0) {
        await cancelLockedMatchmakingTicket(client, req.user.id);
        return {
          lockError: new AppError('conflict', 'gameplay is locked', 409, {
            gameplayLock: firstUnsafeLock,
          }),
        };
      }
      templates = safeTemplates;
      const eligibleKinds: DuelKind[] = [];
      for (const kind of requestedKinds) {
        if (!templates.some((template) => template.duel_kind === kind)) continue;
        if (!(await duelCapacity(client, req.user.id, kind, settings.amateur.limits, now)).reason) {
          eligibleKinds.push(kind);
        }
      }
      if (eligibleKinds.length === 0) {
        throw new AppError('conflict', 'duel limit reached', 409);
      }
      await assertOpenDuelSlots(client, [req.user.id]);
      const templatesByKind = new Map(templates.map((template) => [template.duel_kind, template]));
      await client.query(
        `update amateur_duel_matchmaking_ticket
            set status = 'expired', updated_at = now()
          where status = 'queued' and expires_at <= $1`,
        [now],
      );
      const existing = await client.query<{
        id: string;
        expires_at: Date;
        duel_kinds: unknown;
        marathon_windows_ms: number[];
      }>(
        `select id, expires_at, duel_kinds, marathon_windows_ms
           from amateur_duel_matchmaking_ticket
          where user_id = $1 and status = 'queued'
          limit 1`,
        [req.user.id],
      );
      if (existing.rows[0]) {
        const existingKinds = duelKindsFromUnknown(
          existing.rows[0].duel_kinds,
          eligibleKinds,
        ).filter((kind) => eligibleKinds.includes(kind));
        if (
          existingKinds.length > 0 &&
          JSON.stringify(existing.rows[0].marathon_windows_ms) === JSON.stringify(requestedWindows)
        )
          return {
            ticket: {
              id: existing.rows[0].id,
              status: 'queued',
              expires_at: existing.rows[0].expires_at.toISOString(),
              duel_kinds: existingKinds,
              marathon_windows_ms: requestedWindows,
            },
          };
        await cancelLockedMatchmakingTicket(client, req.user.id);
      }
      const opponent = await client.query<{
        id: string;
        user_id: string;
        duel_kinds: unknown;
        marathon_windows_ms: number[];
      }>(
        `select id, user_id, duel_kinds, marathon_windows_ms
           from amateur_duel_matchmaking_ticket
          where user_id <> $1
            and status = 'queued'
            and expires_at > $2
          order by created_at asc
          limit 20
          for update skip locked`,
        [req.user.id, now],
      );
      const playoffOpponents = await getBlockedPlayoffOpponentIds(
        client,
        req.user.id,
        opponent.rows.map((ticket) => ticket.user_id),
      );
      let opponentTicket: (typeof opponent.rows)[number] | undefined;
      let matchedKind: DuelKind | undefined;
      let matchedWindow: MarathonWindowMs = 7000;
      for (const ticket of opponent.rows) {
        if (playoffOpponents.has(ticket.user_id)) continue;
        const opponentKinds = duelKindsFromUnknown(ticket.duel_kinds, []);
        if (
          !eligibleKinds.some((kind) => opponentKinds.includes(kind) && templatesByKind.has(kind))
        )
          continue;
        // Never wait for another player's lock while holding our own in matchmaking.
        const acquired = await client.query<{ locked: boolean }>(
          "select pg_try_advisory_xact_lock(hashtext('gameplay:' || $1)) as locked",
          [ticket.user_id],
        );
        if (!acquired.rows[0]?.locked) continue;
        now = new Date();
        if ((await getTournamentGameplayLockState(client, ticket.user_id, now)).blocked) {
          await cancelLockedMatchmakingTicket(client, ticket.user_id);
          continue;
        }
        for (const kind of eligibleKinds) {
          if (!opponentKinds.includes(kind)) continue;
          if (kind === 'marathon') {
            const common = requestedWindows.find((window) =>
              (ticket.marathon_windows_ms ?? [7000]).includes(window),
            );
            if (common === undefined) continue;
            matchedWindow = common;
          }
          if (
            (await duelCapacity(client, ticket.user_id, kind, settings.amateur.limits, now)).reason
          )
            continue;
          const template = templatesByKind.get(kind)!;
          const duration = duelAdmissionDurationMs(makeRulesSnapshot(template, settings));
          if (await duelLockDto(client, req.user.id, now, duration)) continue;
          if (await duelLockDto(client, ticket.user_id, now, duration)) continue;
          opponentTicket = ticket;
          matchedKind = kind;
          break;
        }
        if (opponentTicket) break;
      }
      if (!opponentTicket) {
        now = new Date();
        const stillSafeKinds: DuelKind[] = [];
        for (const kind of eligibleKinds) {
          const duration = duelAdmissionDurationMs(
            makeRulesSnapshot(templatesByKind.get(kind)!, settings),
          );
          const startLock = await duelLockDto(client, req.user.id, now, duration);
          if (startLock === null) stillSafeKinds.push(kind);
          else firstUnsafeLock ??= startLock;
        }
        if (stillSafeKinds.length === 0) {
          await cancelLockedMatchmakingTicket(client, req.user.id);
          return {
            lockError: new AppError('conflict', 'gameplay is locked', 409, {
              gameplayLock: firstUnsafeLock,
            }),
          };
        }
        const expiresAt = new Date(now.getTime() + MATCHMAKING_TIMEOUT_MS);
        const primaryTemplate = templatesByKind.get(stillSafeKinds[0]!)!;
        const { rows } = await client.query<{
          id: string;
          status: string;
          expires_at: Date;
          duel_kinds: unknown;
        }>(
          `insert into amateur_duel_matchmaking_ticket (template_id, user_id, expires_at, duel_kinds, marathon_windows_ms)
           values ($1, $2, $3, $4, $5)
           returning id, status, expires_at, duel_kinds`,
          [
            primaryTemplate.id,
            req.user.id,
            expiresAt,
            JSON.stringify(stillSafeKinds),
            JSON.stringify(requestedWindows),
          ],
        );
        return {
          ticket: {
            id: rows[0]!.id,
            status: rows[0]!.status,
            expires_at: rows[0]!.expires_at.toISOString(),
            duel_kinds: duelKindsFromUnknown(rows[0]!.duel_kinds, stillSafeKinds),
            marathon_windows_ms: requestedWindows,
          },
        };
      }
      if (!matchedKind) throw new AppError('conflict', 'matchmaking opponent is unavailable', 409);
      const template = templatesByKind.get(matchedKind)!;
      await assertFullAmateurAccess(client, opponentTicket.user_id);
      const { match } = await createOpenMatch(client, {
        template,
        challengerUserId: opponentTicket.user_id,
        opponentUserId: req.user.id,
        now,
        source: 'matchmaking',
        ...(matchedKind === 'marathon' ? { marathonWindowMs: matchedWindow } : {}),
      });
      await client.query(
        `update amateur_duel_matchmaking_ticket
            set status = 'matched', matched_match_id = $2, updated_at = now()
          where id = $1`,
        [opponentTicket.id, match.id],
      );
      return { match: await buildMatchDto(client, match, req.user.id, now) };
    });
    if ('lockError' in result) throw result.lockError;
    return result;
  });

  app.post('/duel/amateur/matchmaking/leave', { preHandler: [app.authenticate] }, async (req) => {
    const body = matchmakingLeaveSchema.safeParse(req.body ?? {});
    if (!body.success) throw new AppError('bad_request', 'invalid matchmaking payload', 400);
    const templateId = body.data?.template_id;
    await withTransaction(app, async (client) => {
      await assertFullAmateurAccess(client, req.user.id);
      await client.query(
        `update amateur_duel_matchmaking_ticket
            set status = 'cancelled', updated_at = now()
          where user_id = $1 and status = 'queued'
            and ($2::uuid is null or template_id = $2)`,
        [req.user.id, templateId ?? null],
      );
    });
    return { ok: true };
  });

  app.get('/duel/amateur/matches/:matchId', { preHandler: [app.authenticate] }, async (req) => {
    const params = z.object({ matchId: uuid }).parse(req.params);
    const response = await withTransaction(app, async (client) => {
      const now = new Date();
      const snapshot = await fetchMatchSnapshot(client, params.matchId);
      await assertTournamentDuelVisible(client, snapshot);
      // Finished matches are immutable. Reading their history must not lock
      // players who may already be playing another match.
      const reconciled: ReconciledMatch = isTerminalMatchStatus(snapshot.status)
        ? {match: snapshot, changed: false}
        : await reconcileMatch(client, await fetchMatchForUpdate(client, params.matchId), now, true);
      const match = reconciled.match;
      if (match.challenger_user_id !== req.user.id && match.opponent_user_id !== req.user.id) {
        throw new AppError('forbidden', 'duel match access denied', 403);
      }
      return {
        match: await buildMatchStateDto(client, match, req.user.id, now),
        changed: reconciled.changed,
        ...(reconciled.newlySettledRegularFixture === undefined
          ? {}
          : { newlySettledRegularFixture: reconciled.newlySettledRegularFixture }),
      };
    });
    if (response.changed) await publishDuelFixtureProgress(app, response.match.id);
    if (response.newlySettledRegularFixture !== undefined) {
      await reconcileNewlySettledRegularFixture(app, response.newlySettledRegularFixture);
    }
    return { match: response.match };
  });

  app.patch(
    '/duel/amateur/matches/:matchId/loadout',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const parsed = activeLoadoutBodySchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('bad_request', 'invalid duel loadout payload', 400);
      const response = await withTransaction(app, async (client) => {
        const now = new Date();
        const lockedMatch = await fetchPlayableMatchForUpdate(client, params.matchId);
        if (
          lockedMatch.challenger_user_id !== req.user.id &&
          lockedMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        const reconciled = await reconcileMatch(client, lockedMatch, now);
        let match = reconciled.match;
        if (match.status !== 'active') {
          throw new AppError(
            'conflict',
            `cannot update loadout in duel status '${match.status}'`,
            409,
          );
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        const participants = await fetchParticipants(client, match.id);
        const participant = participants.find((p) => p.user_id === req.user.id);
        if (!participant) throw new AppError('forbidden', 'duel match access denied', 403);
        const change = parsed.data.loadout;
        if ('slot' in change) {
          const rival = participants.find(p => p.user_id !== req.user.id);
          const plan = participant.career_plan;
          const team = plan?.classic;
          if (!rival || !plan || !team || match.source === 'tournament' ||
              !['break_active','accepted'].includes(participant.state) ||
              participant.current_period !== change.period || change.period >= rules.totalPeriods)
            throw new AppError('conflict', 'Перерыв уже закончился.', 409);
          const {slot,id} = change;
          const keeper = slot.startsWith('goalie_');
          if (keeper && (rival.current_period !== change.opponentPeriod ||
              rival.current_period >= rules.totalPeriods || ['completed','forfeit'].includes(rival.state)))
            throw new AppError('conflict', 'Соперник уже начал период. Проверь состав.', 409);
          if (plan.selected[slot] !== id || (slot === 'nutrition' && id && plan.nutritionFor === 'none')) {
            // Pin every started period before changing the next kit. Each role
            // follows its own clock, even when the other side is still playing.
            pinStartedPeriods(plan, team, participant.current_period, rival.current_period);
            plan.selected[slot] = id;
            if (slot === 'nutrition' && id && plan.nutritionFor === 'none') plan.nutritionFor = 'player';
            const kit = await projectKit(client, req.user.id, plan);
            const gear = await breakGear(client,match,rules,participant,plan);
            if (id && !gear.break_gear[slot]?.remaining) throw new AppError('conflict','Ресурс предмета закончился.',409);
            const loadout = await buildLoadoutSnapshot(client, req.user.id, {
              stick:plan.selected.stick ?? null, skates:plan.selected.skates ?? null, nutrition:plan.selected.nutrition ?? null,
            }, rules, {reservationPeriods:0,requirePositiveResource:true});
            plan.classic = {...team,...classicTeam(team.player,team.goalie,kit,team.protection === undefined)};
            await client.query(
              `update amateur_duel_participant set loadout_snapshot=$3, career_plan=$4,
                 inventory_effects_snapshot=$5, updated_at=now() where match_id=$1 and user_id=$2`,
              [match.id,req.user.id,loadout,plan,combineEffects(loadout.items)],
            );
          }
          return {match:await buildMatchStateDto(client,match,req.user.id,now),changed:reconciled.changed};
        }
        if (participant.state !== 'period_active') {
          throw new AppError(
            'conflict',
            `cannot update loadout in state '${participant.state}'`,
            409,
          );
        }
        const currentLoadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
        if (shotPlan(participant)?.classic || participant.career_plan?.team)
          throw new AppError('conflict', 'Состав уже подтверждён.', 409);
        const stickOnly = await buildLoadoutSnapshot(
          client,
          req.user.id,
          { stick: change.stick },
          rules,
        );
        const nextLoadout = loadoutWithActiveShotStick(currentLoadout, stickOnly, rules);
        await client.query(
          `update amateur_duel_participant
              set loadout_snapshot = $3,
                  updated_at = now()
            where match_id = $1 and user_id = $2`,
          [match.id, req.user.id, JSON.stringify(nextLoadout)],
        );
        match = await fetchMatchForUpdate(client, match.id);
        return {
          match: await buildMatchStateDto(client, match, req.user.id, now),
          changed: reconciled.changed,
        };
      });
      if (response.changed) await publishDuelFixtureProgress(app, response.match.id);
      return { match: response.match };
    },
  );

  app.post(
    '/duel/amateur/matches/:matchId/period/start',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const parsed = startPeriodBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) throw new AppError('bad_request', 'invalid duel period payload', 400);
      const response = await withTransaction(app, async (client) => {
        await lockMatchGameplay(client, params.matchId);
        const lockedMatch = await fetchPlayableMatchForUpdate(client, params.matchId);
        const now = new Date();
        if (
          lockedMatch.challenger_user_id !== req.user.id &&
          lockedMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        let match = (await reconcileMatch(client, lockedMatch, now)).match;
        if (match.status !== 'active') {
          throw new AppError(
            'conflict',
            `cannot start period in duel status '${match.status}'`,
            409,
          );
        }
        if (now < match.starts_at || now >= match.ends_at) {
          throw new AppError('conflict', 'duel is outside its play window', 409);
        }
        const rules = parseRulesSnapshot(match.rules_snapshot);
        const participants = await fetchParticipants(client, match.id);
        const participant = participants.find((p) => p.user_id === req.user.id);
        if (!participant) throw new AppError('forbidden', 'duel match access denied', 403);
        assertShotVersion(match.game_core_version, participants.some(p => !!p.career_plan || !!p.tournament_keeper));
        if (match.source === 'tournament' && participant.state === 'period_active') {
          return { match: await buildMatchStateDto(client, match, req.user.id, now) };
        }
        if (participant.state !== 'accepted') {
          throw new AppError(
            'conflict',
            `cannot start period in state '${participant.state}'`,
            409,
          );
        }
        if (participant.current_period >= rules.totalPeriods) {
          throw new AppError('conflict', 'all duel periods completed', 409);
        }
        if (match.source !== 'tournament') {
          await assertTournamentGameplayAllowed(client, req.user.id, now);
          await assertSafeSegmentStart(client, {
            userId: req.user.id,
            now,
            maxSegmentDurationMs: getDuelPeriodRule(rules, participant.current_period + 1)
              .durationMs,
          });
        }
        if (
          match.source === 'tournament' &&
          usesTournamentPeriodLoadoutLifecycle(rules) &&
          participant.tournament_loadout_period !== participant.current_period + 1
        ) {
          throw new AppError(
            'conflict',
            'tournament loadout must be confirmed before a period',
            409,
          );
        }
        if (match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules)) {
          const previous = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
          const loadout = await buildTournamentLoadoutSnapshot(client, {
            careerGear: !!participant.tournament_keeper?.tournamentGear,
            matchId: match.id,
            userId: req.user.id,
            selection: {},
            rules,
            previousBoundaryLoadout: previous,
          });
          if (!sameLoadoutSelection(previous, loadout)) {
            const delta = await adjustTournamentPeriodReservation(client, {
              userId: req.user.id,
              matchId: match.id,
              previous: previous.items,
              next: loadout.items,
            });
            participant.loadout_snapshot = loadout;
            await client.query(
              `update amateur_duel_participant
                  set loadout_snapshot = $3,
                      reserved_inventory_charges = reserved_inventory_charges + $4,
                      inventory_effects_snapshot = $5,
                      tournament_loadout_version = tournament_loadout_version + 1,
                      updated_at = now()
                where match_id = $1 and user_id = $2`,
              [
                match.id,
                req.user.id,
                JSON.stringify(loadout),
                delta,
                JSON.stringify(combineEffects(loadout.items)),
              ],
            );
          }
        }
        if (parsed.data.loadout !== undefined) {
          if (match.source === 'tournament' && usesTournamentPeriodLoadoutLifecycle(rules)) {
            throw new AppError(
              'conflict',
              'confirm tournament loadout before starting a period',
              409,
            );
          }
        }
        if (match.source !== 'tournament') {
          const { loadout, previous, changed } = await nextOrdinaryPeriodLoadout(
            client,
            participant,
            rules,
            parsed.data.loadout ?? {},
          );
          const reservationDelta = changed
            ? await adjustTournamentPeriodReservation(client, {
                userId: req.user.id,
                matchId: match.id,
                previous,
                next: loadout.items,
              })
            : 0;
          participant.loadout_snapshot = loadout;
          await client.query(
            `update amateur_duel_participant
                set loadout_snapshot = $3,
                    reserved_inventory_charges = reserved_inventory_charges + $4,
                    inventory_effects_snapshot = $5,
                    updated_at = now()
              where match_id = $1 and user_id = $2`,
            [
              match.id,
              req.user.id,
              JSON.stringify(loadout),
              reservationDelta,
              JSON.stringify(combineEffects(loadout.items)),
            ],
          );
        }
        const keeper = participant.tournament_keeper;
        if (keeper?.classic) {
          const { items } = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
          const skater = classicSkater(keeper.classic.player, {
            stick: equipmentTier(items.find(item => item.kind === 'stick')?.rarity),
            skates: equipmentTier(items.find(item => item.kind === 'skates')?.rarity),
            ...(keeper.bonuses ? { bonuses: keeper.bonuses } : {}),
          });
          if (keeper.tournamentGear) {
            (keeper.periodFood ??= {})[participant.current_period + 1] =
              items.find(item => item.kind === 'nutrition')?.instanceId ?? null;
          }
          Object.assign(keeper.classic, skater);
        }
        if (!participant.career_plan) await consumeInventoryForPeriod(client, participant, rules);
        await client.query(
          `update amateur_duel_participant
              set state = 'period_active',
                  current_period = current_period + 1,
                  period_started_at = $3,
                  period_paused_ms = 0,
                  career_plan = career_plan - 'lastShot',
                  tournament_keeper = coalesce($4::jsonb, tournament_keeper) - 'lastShot',
                  result_paused_ms = 0,
                  result_pause_starts_at = null,
                  result_pause_ends_at = null,
                  period_paused_at = null,
                  recovery_until = null,
                  fight_aid_until = null,
                  break_started_at = null,
                  ready_at = null,
                  updated_at = now()
            where match_id = $1 and user_id = $2`,
          [match.id, req.user.id, now, keeper?.classic ? keeper : null],
        );
        match = await fetchMatchForUpdate(client, match.id);
        return { match: await buildMatchStateDto(client, match, req.user.id, now) };
      });
      await publishDuelFixtureProgress(app, response.match.id);
      return response;
    },
  );

  const shotTiming = createGameplayRequestTiming('amateur_duel_shot');
  app.post(
    '/duel/amateur/matches/:matchId/shot',
    { preHandler: [app.authenticate], onRequest: shotTiming.onRequest, onResponse: shotTiming.onResponse },
    async (req) => {
      const timing = shotTiming.forRequest(req);
      timing.phase('validation');
      const params = z.object({ matchId: uuid }).parse(req.params);
      const parsed = shotBodySchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('bad_request', 'invalid duel shot payload', 400);
      const body = parsed.data;
      timing.identify({ matchId: params.matchId, userId: req.user.id, shotIndex: body.shot_index });

      const response = await withTransaction(app, async (client) => {
        timing.phase('gameplay_lock');
        await lockMatchGameplay(client, params.matchId);
        timing.phase('match_lock');
        const lockedMatch = await fetchPlayableMatchForUpdate(client, params.matchId);
        timing.phase('access_and_retry_check');
        const now = new Date();
        if (
          lockedMatch.challenger_user_id !== req.user.id &&
          lockedMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        if (lockedMatch.duel_kind === 'sniper' || lockedMatch.duel_kind === 'marathon' || lockedMatch.duel_kind === 'rhythm') {
          const prior = await client.query<{ server_result: DuelShotResult; awarded_points: number }>(
            `select server_result, awarded_points from shot_session where amateur_duel_match_id=$1 and user_id=$2
               and mode='amateur_duel' and period_number=1 and shot_index=$3`,
            [lockedMatch.id, req.user.id, body.shot_index],
          );
          if (prior.rows[0]) {
            timing.phase('retry_response');
            const dto = await buildMatchStateDto(client, lockedMatch, req.user.id, now);
            const confirmedStats=await fetchCurrentPeriodStats(client,lockedMatch.id,req.user.id,1);
            const response: SubmitAmateurDuelShotResponse = {
              state_revision: dto.state_revision ?? 0,
              match_id: lockedMatch.id,
              server_result: prior.rows[0].server_result,
              updated_loadout: dto.me.loadout,
              awarded_points: Number(prior.rows[0].awarded_points),
              confirmed_shot_index: confirmedStats.shots,
              server_now: dto.server_now,
              period_started_at: dto.period_started_at,
              period_ends_at: dto.period_ends_at,
              participant: {
                ...await scoredParticipantFields(client,lockedMatch,(await fetchParticipants(client,lockedMatch.id)).find(player=>player.user_id===req.user.id)!,parseRulesSnapshot(lockedMatch.rules_snapshot),now),
                ...(dto.me.gear_changes ? { gear_changes: dto.me.gear_changes } : {}),
                state:dto.me.state,current_period:dto.me.current_period,
                current_period_shots:confirmedStats.shots,current_period_goals:confirmedStats.goals,
                shots_taken:dto.me.shots_taken,goals:dto.me.goals,
              },
              current_period_inventory: dto.me.inventory_report.find(
                (entry) => entry.periodNumber === 1,
              ) ?? { periodNumber: 1, consumed: [] },
              settled: lockedMatch.status === 'settled',
            };
            return { matchId: lockedMatch.id, settled: false, response };
          }
        }
        timing.phase('reconcile_before_shot');
        let match = (await reconcileMatch(client, lockedMatch, now)).match;
        if (match.status !== 'active') {
          throw new AppError(
            'conflict',
            `cannot submit shot in duel status '${match.status}'`,
            409,
          );
        }
        timing.phase('shot_validation');
        const rules = parseRulesSnapshot(match.rules_snapshot);
        const participants = await fetchParticipants(client, match.id);
        const participant = participants.find((p) => p.user_id === req.user.id);
        if (!participant) throw new AppError('forbidden', 'duel match access denied', 403);
        if (participant.state !== 'period_active' || participant.period_started_at === null) {
          throw new AppError('conflict', `cannot submit shot in state '${participant.state}'`, 409);
        }
        if (match.source !== 'tournament') {
          const lock = await getTournamentGameplayLockState(client, req.user.id, now);
          const acceptedBeforePrelock =
            lock.reason === 'scheduled_tournament' &&
            lock.tournamentStartsAt != null &&
            now.getTime() < lock.tournamentStartsAt.getTime() &&
            participant.period_started_at.getTime() <
              lock.tournamentStartsAt.getTime() - GAMEPLAY_RECOVERY_MS &&
            !(await getActiveClassicTournamentLock(client, req.user.id)).blocked;
          if (!acceptedBeforePrelock)
            await assertTournamentGameplayAllowed(client, req.user.id, now);
        }
        const cur = await fetchCurrentPeriodStats(
          client,
          match.id,
          req.user.id,
          participant.current_period,
        );
        const periodRule = getDuelPeriodRule(rules, participant.current_period);
        assertShotVersion(match.game_core_version, participants.some(p => !!p.career_plan || !!p.tournament_keeper));
        const plan = shotPlan(participant);
        const attack = plan?.classic;
        const rival = participants.find(p => p.user_id !== req.user.id);
        const defense = rival && (rival.career_plan?.history?.goalie[participant.current_period]?.team ?? shotPlan(rival)?.classic);
        if (attack) {
          if (!defense) throw new AppError('conflict','Версия матча недоступна.',409);
          rules.shotResultPauseMs=attack.resultMs;
          if(participant.period_paused_at)throw new AppError('conflict','Матч на паузе.',409);
          const wall=body.input.periodTapTime ?? body.input.tapTime + participant.result_paused_ms;
          assertDuelTapTimeFresh(participant,0,wall,now);
          const last=plan.lastShot;
          const previousFlight=last ? last.tapTime-last.shooterTapTime+last.flightMs : 0;
          const scene=body.input.tapTime;
          if (wall>=periodRule.durationMs || Math.abs(wall-scene-participant.result_paused_ms)>100 ||
              scene+1<(last?last.tapTime+last.flightMs:0) ||
              (body.input.resultPauseMs!==undefined && body.input.resultPauseMs!==attack.resultMs))
            throw new AppError('conflict','Время броска не совпадает с часами матча.',409);
          const shooter=body.input.shooterTapTime??Math.max(0,scene-previousFlight);
          if(shooter<0||Math.abs(shooter-scene+previousFlight)>100)
            throw new AppError('conflict','Время движения хоккеиста не совпадает.',409);
          // The client clock is a consistency check. It cannot postpone a board contact.
          body.input.shooterTapTime = rules.duelKind === 'rhythm' ? Math.max(0, scene - previousFlight) : shooter;
          body.input.periodTapTime=scene+participant.result_paused_ms;
        }
        if (!attack && rules.duelKind === 'rhythm') {
          const periodTap = body.input.periodTapTime ?? body.input.tapTime;
          const sceneTap = Math.max(0, periodTap - Number(participant.result_paused_ms ?? 0));
          if (Math.abs(body.input.tapTime - sceneTap) > 50)
            throw new AppError('conflict', 'rhythm scene clock does not match confirmed pauses', 409);
          // Derive movement time from the continuous clock and server-reserved pauses.
          body.input.tapTime = sceneTap;
          body.input.periodTapTime = periodTap;
        }
        const expectedShotIndex = cur.shots + 1;
        if (body.shot_index !== expectedShotIndex) {
          throw new AppError(
            'conflict',
            `shot_index mismatch: expected ${expectedShotIndex}, got ${body.shot_index}`,
            409,
          );
        }
        if (
          periodRule.mode === 'quota' &&
          periodRule.shotsLimit !== null &&
          cur.shots >= periodRule.shotsLimit
        ) {
          throw new AppError('conflict', 'shot quota for this duel period exhausted', 409);
        }
        assertDuelTapTimeFresh(
          participant,
          cur.shots,
          body.input.tapTime,
          now,
        );
        const isScoredDuel = rules.duelKind === 'sniper' || rules.duelKind === 'marathon' || rules.duelKind === 'rhythm';
        const periodTapTime = body.input.periodTapTime ?? body.input.tapTime;
        if (rules.shotResultPauseMs && participant.result_pause_ends_at && now < participant.result_pause_ends_at) {
          throw new AppError('conflict', 'previous duel shot result is still showing', 409);
        }
        if (isScoredDuel) {
          assertDuelTapTimeFresh(participant, 0, periodTapTime, now);
          if (body.input.tapTime > periodTapTime + TAP_TIME_FUTURE_TOLERANCE_MS)
            throw new AppError('conflict', 'scene clock is ahead of period clock', 409);
        }
        if (
          isScoredDuel &&
          periodTapTime > periodRule.durationMs
        )
          throw new AppError('conflict', 'duel shot started after the final siren', 409);

        let earliestTapTime=0;
        // Career shots already validated the exact contact time, including earlier saves.
        if (!attack && isScoredDuel && cur.shots > 0) {
          const previous = await client.query<{
            input_payload: { tapTime: number; periodTapTime?: number; resultPauseMs?: number; shooterTapTime?: number; puckSpeedPerMs: number };
          }>(
            `select input_payload from shot_session where mode='amateur_duel' and amateur_duel_match_id=$1 and user_id=$2
               and period_number=$3 order by shot_index desc limit 1`,
            [match.id, req.user.id, participant.current_period],
          );
          const input = previous.rows[0]!.input_payload;
          earliestTapTime=input.tapTime+(PUCK_START.y-GOAL_OPENING.y)/input.puckSpeedPerMs;
          if (body.input.periodTapTime !== undefined && input.periodTapTime !== undefined &&
              periodTapTime < input.periodTapTime + (PUCK_START.y - GOAL_OPENING.y) / input.puckSpeedPerMs)
            throw new AppError('conflict', 'duel shots overlap on the period clock', 409);
          if (
            body.input.tapTime <
            input.tapTime + (PUCK_START.y - GOAL_OPENING.y) / input.puckSpeedPerMs
          )
            throw new AppError('conflict', 'duel shots overlap or rewind the clock', 409);
        }
        timing.phase('simulation_setup');
        const loadout = loadoutFromUnknown(participant.loadout_snapshot, rules.powerCap);
        const inventoryReport = inventoryReportFromUnknown(participant.inventory_report);
        const effects = effectsFromUnknown(participant.inventory_effects_snapshot);
        const basePeriodSpeeds = rules.periodSpeedPresets.find(
          (preset) => preset.periodNumber === participant.current_period,
        );
        if (!basePeriodSpeeds)
          throw new AppError('server_error', 'missing base period speeds', 500);
        const periodSpeeds = effectivePeriodSpeedPresets(
          rules,
          periodSpeedEffectsForLoadout(effects, loadout),
        ).find((preset) => preset.periodNumber === participant.current_period);
        if (!periodSpeeds)
          throw new AppError('server_error', 'missing effective period speeds', 500);
        const elapsedMs = Math.max(0, body.input.tapTime);
        const condition = attack ? classicCondition(attack,body.input.shooterTapTime!) : getTimedDuelPlayerCondition({
          seed: match.match_seed,
          userId: participant.user_id,
          periodNumber: participant.current_period,
          elapsedMs,
          movementDistancePx: movementDistancePxForElapsed(
            elapsedMs,
            periodSpeeds.shooterFrequency,
          ),
          baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
          baselineShooterSpeed: basePeriodSpeeds.shooterFrequency,
          currentShooterSpeed: periodSpeeds.shooterFrequency,
          loadout: conditionLoadoutFromSnapshot(
            loadout,
            inventoryReport,
            participant.current_period,
            rules,
          ),
        }, rules.marathonSpeedStages, periodTapTime);
        if (!condition.canShoot) {
          throw new AppError(
            'conflict',
            `player cannot shoot during duel inventory status '${condition.status}'`,
            409,
          );
        }
        const careerRhythm = attack && rules.duelKind === 'rhythm'
          ? classicRhythmPosition(attack, body.input.shooterTapTime!, getSessionPhaseOffsets(match.match_seed).shooter)
          : null;
        const rhythmSampler = !attack && rules.duelKind === 'rhythm' ? rhythmMovementForParticipant(match, participant, rules) : null;
        timing.phase('history_read');
        const rhythmHistory = rhythmSampler ? (await client.query<{input_payload:{tapTime:number;puckSpeedPerMs:number}}>(
          "select input_payload from shot_session where mode='amateur_duel' and amateur_duel_match_id=$1 and user_id=$2 order by period_number,shot_index",
          [match.id,req.user.id])).rows.map(row=>({tapTime:row.input_payload.tapTime,flightMs:(PUCK_START.y-GOAL_OPENING.y)/row.input_payload.puckSpeedPerMs})) : [];
        timing.phase('simulation');
        if (rhythmSampler && !rhythmSampler.conditionAt(body.input.tapTime,rhythmHistory).canShoot)
          throw new AppError('conflict','player is still recovering from a stumble',409);
        const effectiveShooterFrequency = clampSpeed(
          periodSpeeds.shooterFrequency * condition.shooterSpeedMultiplier,
          0.1,
          3,
        );
        const shotInput = {
          tapTime: body.input.tapTime,
          ...(careerRhythm ? { rhythmTravel: careerRhythm.travel, rhythmBoardContacts: careerRhythm.boardContacts } : {}),
          ...(rhythmSampler ? {rhythmTravel:rhythmSampler.travelAt(body.input.tapTime,rhythmHistory),rhythmBoardContacts:rhythmSampler.boardContactsAt(body.input.tapTime,rhythmHistory),
            shooterMotionTime:rhythmSampler.motionAt(body.input.tapTime,rhythmHistory)} : {}),
          ...((attack || isScoredDuel) && body.input.periodTapTime !== undefined ? { periodTapTime, resultPauseMs: rules.shotResultPauseMs ?? body.input.resultPauseMs ?? 1000 } : {}),
          ...(body.input.shooterTapTime !== undefined
            ? { shooterTapTime: body.input.shooterTapTime }
            : {}),
          puckSpeedPerMs: clampSpeed(
            periodSpeeds.puckSpeedPerMs + condition.puckSpeedDelta,
            0.2,
            5,
          ),
          shooterFrequency: rhythmSampler ? periodSpeeds.shooterFrequency : effectiveShooterFrequency,
          goalieFrequency: periodSpeeds.goalieFrequency,
          goalFrequency: periodSpeeds.goalFrequency,
          ...(attack && defense ? {goalFrequency:.5,goalieFrequency:defense.keeperHz,
            shooterFrequency:attack.shooterHz,puckSpeedPerMs:attack.puck,
            shooterMotionTime:classicMotion(attack,body.input.shooterTapTime!).motion} : {}),
        };
        const shotSeed = deriveShotSeed(
          match.match_seed,
          participant.current_period,
          body.shot_index,
        );
        const aim = match.game_core_version >= 155 ? participant.aim ?? undefined : undefined;
        const shotEffects = { ...stickEffectsFromInventory(effects), aim, adaptiveGap: match.game_core_version >= 156 };
        const careerShot = attack && defense ? classicShot({attack,defense,aim,adaptiveGap:shotEffects.adaptiveGap,sniper:rules.duelKind === 'sniper',
          sceneMs:shotInput.tapTime,shooterMs:body.input.shooterTapTime!,
          seed:shotSeed,index:body.shot_index,offsets:getSessionPhaseOffsets(match.match_seed)}) : null;
        const result = careerShot?.result ?? resolvePerspectiveCourtShot(
          shotInput,
          getGoalie(rules.goalieId),
          shotSeed,
          body.shot_index,
          shotEffects,
          getSessionPhaseOffsets(match.match_seed),
        );
        const classification =
          !careerShot && rules.duelKind === 'sniper'
            ? classifyMarksmanshipShot({
                shotInput,
                goalie: getGoalie(rules.goalieId),
                seed: shotSeed,
                shotIndex: body.shot_index,
                phaseOffsets: getSessionPhaseOffsets(match.match_seed),
                earliestTapTime,
                scoring: rules.sniperScoring ?? DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
                stickEffects: shotEffects,
              })
            : null;
        const awardedPoints = careerShot?.v6Score?.points ?? classification?.awardedPoints ?? 0;
        const serverResult: DuelShotResult = classification?.result.type ?? result.type;

        timing.phase('shot_write');
        await client.query(
          `insert into shot_session
           (user_id, mode, amateur_duel_match_id, period_number, shot_index, seed,
            input_payload, server_result, game_core_version, created_at, awarded_points)
         values ($1, 'amateur_duel', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            req.user.id,
            match.id,
            participant.current_period,
            body.shot_index,
            shotSeed,
            JSON.stringify({...shotInput,
              official: officialShot({
                input: shotInput, goalie: getGoalie(rules.goalieId), seed: shotSeed,
                index: body.shot_index, offsets: getSessionPhaseOffsets(match.match_seed),
                goal: serverResult === 'goal', effects: shotEffects,
                ...(attack && defense && careerShot ? { teams: { attack, defense }, flightMs: careerShot.flightMs } : {}),
                ...(careerShot?.v6Score || classification?.v6Score ? { scoredV6: awardedPoints } : {}),
                ...(rhythmSampler ? { motionAt: (t) => rhythmSampler.motionAt(t, rhythmHistory) } : {}),
              }),
              ...(careerShot && careerRhythm ? { rhythmFlightMs: careerShot.flightMs } : {}),
              ...(careerShot && rules.duelKind === 'marathon' ? { marathonFlightMs: careerShot.flightMs } : {}),
              ...(careerShot?.v6Score ? {sniperTechnique:careerShot.v6Score.technique} : {}),
              ...(classification ? {sniperTechnique:classification.v6Score?.technique ?? classification.v5Score?.technique ?? classification.v4Score?.technique ?? (classification.category ? `category_${classification.category}` : classification.difficultyCode)} : {})}),
            serverResult,
            match.game_core_version,
            now,
            awardedPoints,
          ],
        );
        if (rules.shotResultPauseMs) {
          // Reserve the participant's pause atomically with the unique accepted shot.
          const pauseStartsAt = new Date(participant.period_started_at!.getTime() +
            Number(participant.period_paused_ms ?? 0) + (rules.scoredClockVersion === 2 ? 0 : Number(participant.result_paused_ms ?? 0)) +
            periodTapTime + (careerShot?.flightMs ?? (PUCK_START.y - GOAL_OPENING.y) / shotInput.puckSpeedPerMs));
          if (careerShot && plan) {
            plan.lastShot={tapTime:shotInput.tapTime,shooterTapTime:body.input.shooterTapTime!,periodTapTime,resultPauseMs:rules.shotResultPauseMs,flightMs:careerShot.flightMs};
            if (rules.duelKind === 'marathon' && participant.career_plan) {
              participant.career_plan.marathon = projectMarathon({
                durationMs: periodRule.durationMs,
                windowMs: rules.marathonWindowMs ?? 7000,
                resetAfterShotPauseMs: rules.shotResultPauseMs,
                previous: participant.career_plan.marathon,
                elapsedMs: periodTapTime,
                shots: [{ startedMs: periodTapTime, flightMs: careerShot.flightMs, goal: serverResult === 'goal' }],
              });
            }
          }
          await client.query(
            `update amateur_duel_participant set result_paused_ms=result_paused_ms+$3,
               result_pause_starts_at=$4, result_pause_ends_at=$5, career_plan=coalesce($6::jsonb,career_plan),
               tournament_keeper=coalesce($7::jsonb,tournament_keeper),
               sniper_points=sniper_points+$8 where match_id=$1 and user_id=$2`,
            [match.id, req.user.id, rules.shotResultPauseMs, pauseStartsAt,
             new Date(pauseStartsAt.getTime() + rules.shotResultPauseMs),
             careerShot ? participant.career_plan : null, careerShot ? participant.tournament_keeper : null,
             careerShot?.v6Score?.points ?? 0],
          );
        }
        if (match.source === 'challenge') {
          const firstShot = await client.query<{ total: number }>(
            `select count(*)::int as total from shot_session
              where mode = 'amateur_duel' and amateur_duel_match_id = $1`,
            [match.id],
          );
          if (firstShot.rows[0]?.total === 1) {
            await appendEvent(client, req.user.id, 'amateur_duel_challenge_accepted', {
              match_id: match.id,
              challenger_user_id: match.challenger_user_id,
            });
          }
        }

        timing.phase('user_progress');
        const updatedUser = await client.query<{
          lifetime_shots_total: number;
          lifetime_goals_total: number;
          level: number;
        }>(
          `update users
              set lifetime_shots_total = lifetime_shots_total + 1,
                  lifetime_goals_total = lifetime_goals_total + $2
            where id = $1
          returning lifetime_shots_total, lifetime_goals_total, level`,
          [req.user.id, serverResult === 'goal' ? 1 : 0],
        );
        const user = updatedUser.rows[0]!;
        await enqueueDuelShotProgress(client, {
          eventKey: `amateur-duel:${match.id}:${req.user.id}:${participant.current_period}:${body.shot_index}`,
          matchId: match.id, userId: req.user.id, occurredAt: now,
          progress: { lifetimeShots: Number(user.lifetime_shots_total), lifetimeGoals: Number(user.lifetime_goals_total), level: Number(user.level), goal: serverResult === 'goal' },
        });

        if (body.claimed_result !== serverResult) {
          await appendEvent(client, req.user.id, 'shot_mismatch', {
            mode: 'amateur_duel',
            amateur_duel_match_id: match.id,
            period_number: participant.current_period,
            shot_index: body.shot_index,
            claimed_result: body.claimed_result,
            server_result: serverResult,
          });
        }

        timing.phase('inventory');
        await consumeInventoryForShot(client, participant, loadout, inventoryReport, {
          skatesConsumed: condition.skatesConsumed,
          nutritionConsumed: condition.nutritionConsumed,
        });

        const stick = loadout.items.find((item) => item.kind === 'stick');
        // Legacy tournament stick charges were already paid by consumeInventoryForShot.
        // Keep this shot's effect, then revert to the club stick until the next selection.
        const keeper = participant.tournament_keeper;
        const tournamentPlan = keeper?.tournamentGear && stick?.instanceId && stick.resourceUnit === 'shot' ? keeper : null;
        const spentTournamentStick = !tournamentPlan && keeper?.classic && stick?.resourceUnit === 'shot' &&
          consumedForPeriodItem(inventoryReport, participant.current_period, stick.id) + 1 >= stick.resourceAvailable;
        if (spentTournamentStick && keeper?.classic) {
          const updated = loadoutWithActiveShotStick(loadout, emptyLoadout(rules.powerCap), rules);
          Object.assign(keeper.classic, classicStick(keeper.classic.player));
          await client.query(
            `update amateur_duel_participant set loadout_snapshot=$3, tournament_keeper=$4,
              inventory_effects_snapshot=$5 where match_id=$1 and user_id=$2`,
            [match.id, req.user.id, updated, keeper, combineEffects(updated.items)],
          );
        }
        const debitPlan = participant.career_plan ?? tournamentPlan;
        const replacement = debitPlan && stick
          ? await spendMatchStick(client, req.user.id, debitPlan, stick.instanceId ?? stick.id)
          : undefined;
        if (replacement && debitPlan) {
          const next = await buildLoadoutSnapshot(
            client,
            req.user.id,
            { stick: replacement.to },
            rules,
          );
          const updated = loadoutWithActiveShotStick(loadout, next, rules);
          const plan = debitPlan;
          plan.changes = [...(plan.changes ?? []), replacement];
          plan.selected.stick = replacement.to;
          const team = plan.classic ?? plan.team;
          if (team) Object.assign(team, classicStick(team.player, equipmentTier(next.items[0]?.rarity),plan.bonuses));
          await client.query(
            `update amateur_duel_participant set loadout_snapshot=$3,
            career_plan=case when $6 then career_plan else $4::jsonb end,
            tournament_keeper=case when $6 then $4::jsonb else tournament_keeper end,
            inventory_effects_snapshot=$5 where match_id=$1 and user_id=$2`,
            [match.id, req.user.id, updated, plan, combineEffects(updated.items), !!tournamentPlan],
          );
        }

        timing.phase('settlement');
        if (
          periodRule.mode === 'quota' &&
          periodRule.shotsLimit !== null &&
          body.shot_index >= periodRule.shotsLimit
        ) {
          const participantAfterShot = (await fetchParticipants(client, match.id)).find(
            (candidate) => candidate.user_id === req.user.id,
          );
          if (!participantAfterShot) {
            throw new AppError('server_error', 'duel participant disappeared after shot', 500);
          }
          await closeParticipantPeriod(client, participantAfterShot, rules, now, 'quota');
        }
        const settledReconciliation = await reconcileMatch(
          client,
          await fetchMatchForUpdate(client, match.id),
          now,
        );
        match = settledReconciliation.match;
        timing.phase('response_build');
        const refreshedParticipant = (await fetchParticipants(client, match.id)).find(
          (candidate) => candidate.user_id === req.user.id,
        );
        if (!refreshedParticipant) {
          throw new AppError('server_error', 'duel participant disappeared after shot', 500);
        }
        const confirmedPeriod = participant.current_period;
        const confirmedStats = await fetchCurrentPeriodStats(
          client,
          match.id,
          req.user.id,
          confirmedPeriod,
        );
        const compactReport = inventoryReportFromUnknown(refreshedParticipant.inventory_report);
        const currentPeriodInventory = compactReport.find(
          (entry) => entry.periodNumber === confirmedPeriod,
        ) ?? { periodNumber: confirmedPeriod, consumed: [] };
        const participantTotalsIncludeCurrentPeriod =
          refreshedParticipant.state !== 'period_active';
        const response: SubmitAmateurDuelShotResponse = {
          state_revision:Number((await client.query<{state_revision:string}>('select state_revision from amateur_duel_match where id=$1',[match.id])).rows[0]!.state_revision),
          match_id: match.id,
          server_result: serverResult,
          awarded_points: awardedPoints,
          confirmed_shot_index: confirmedStats.shots,
          ...(rules.shotResultPauseMs ? {
            server_now: now.toISOString(),
            period_started_at: getEffectivePeriodStart(refreshedParticipant, now.getTime())?.toISOString() ?? null,
            period_ends_at: refreshedParticipant.period_started_at
              ? new Date(getEffectivePeriodStart(refreshedParticipant, now.getTime())!.getTime() + periodRule.durationMs).toISOString()
              : null,
          } : {}),
          participant: {
            ...(await scoredParticipantFields(client, match, refreshedParticipant, rules, now)),
            ...gearUpdates(shotPlan(refreshedParticipant)?.changes),
            state: refreshedParticipant.state,
            current_period: refreshedParticipant.current_period,
            current_period_shots: confirmedStats.shots,
            current_period_goals: confirmedStats.goals,
            shots_taken:
              Number(refreshedParticipant.shots_taken) +
              (participantTotalsIncludeCurrentPeriod ? 0 : confirmedStats.shots),
            goals:
              Number(refreshedParticipant.goals) +
              (participantTotalsIncludeCurrentPeriod ? 0 : confirmedStats.goals),
          },
          current_period_inventory: currentPeriodInventory,
          ...(replacement || spentTournamentStick
            ? { updated_loadout: loadoutFromUnknown(refreshedParticipant.loadout_snapshot) }
            : {}),
          settled: match.status === 'settled',
        };
        return {
          matchId: match.id,
          settled: match.status === 'settled',
          ...(settledReconciliation.newlySettledRegularFixture === undefined
            ? {}
            : {
                newlySettledRegularFixture: settledReconciliation.newlySettledRegularFixture,
              }),
          response,
        };
      }, timing);
      timing.phase('publish');
      await publishDuelFixtureProgress(app, response.matchId);
      timing.phase('tournament_completion');
      if (response.newlySettledRegularFixture !== undefined) {
        await reconcileNewlySettledRegularFixture(app, response.newlySettledRegularFixture);
      }
      if (response.settled) void notifySettlement(app, response.matchId);
      timing.phase('response');
      return response.response;
    },
  );

  // The client calls this only after its final in-flight request and result are complete.
  // Background reconciliation keeps its grace for requests still travelling over the network.
  app.post('/duel/amateur/matches/:matchId/period/finish', { preHandler: [app.authenticate] }, async (req) => {
    const { matchId } = z.object({ matchId: uuid }).parse(req.params);
    const result = await withTransaction(app, async (client) => {
      await lockMatchGameplay(client, matchId);
      let match = await fetchPlayableMatchForUpdate(client, matchId);
      if (match.challenger_user_id !== req.user.id && match.opponent_user_id !== req.user.id)
        throw new AppError('forbidden', 'duel match access denied', 403);
      await assertFullAmateurAccess(client, req.user.id);
      const rules = parseRulesSnapshot(match.rules_snapshot);
      const now = new Date();
      const participant = (await fetchParticipants(client, matchId)).find(p => p.user_id === req.user.id)!;
      if (rules.scoredClockVersion !== 2)
        throw new AppError('conflict', 'explicit finish is unavailable for this duel', 409);
      if (participant.state === 'period_active' && participant.period_started_at) {
        if (participant.period_paused_at) throw new AppError('conflict', 'duel period is paused', 409);
        const deadline = new Date(getEffectivePeriodStart(participant, now.getTime())!.getTime() + getDuelPeriodRule(rules,participant.current_period).durationMs);
        if (now < deadline) throw new AppError('conflict', 'duel period has not ended', 409);
        await closeParticipantPeriod(client, participant, rules, deadline, 'timeout');
      }
      const reconciled = await reconcileMatch(client, match, now);
      match = reconciled.match;
      return { match: await buildMatchStateDto(client, match, req.user.id, now), settled: match.status === 'settled',
        newlySettledRegularFixture: reconciled.newlySettledRegularFixture };
    });
    if (result.newlySettledRegularFixture !== undefined)
      await reconcileNewlySettledRegularFixture(app, result.newlySettledRegularFixture);
    await publishDuelFixtureProgress(app, matchId);
    if (result.settled) void notifySettlement(app, matchId);
    return { match: result.match };
  });

  app.post(
    '/duel/amateur/matches/:matchId/settle',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = z.object({ matchId: uuid }).parse(req.params);
      const response = await withTransaction(app, async (client) => {
        const now = new Date();
        const visibleMatch = await fetchVisibleMatchForUpdate(client, params.matchId);
        if (
          visibleMatch.challenger_user_id !== req.user.id &&
          visibleMatch.opponent_user_id !== req.user.id
        ) {
          throw new AppError('forbidden', 'duel match access denied', 403);
        }
        await assertFullAmateurAccess(client, req.user.id);
        if (!isTerminalMatchStatus(visibleMatch.status)) {
          await assertTournamentDuelPlayable(client, visibleMatch);
        }
        const reconciled = await reconcileMatch(client, visibleMatch, now);
        const match = reconciled.match;
        return {
          settled: await isSettled(client, match.id),
          matchId: match.id,
          ...(reconciled.newlySettledRegularFixture === undefined
            ? {}
            : { newlySettledRegularFixture: reconciled.newlySettledRegularFixture }),
          match: await buildMatchStateDto(client, match, req.user.id, now),
        };
      });
      await publishDuelFixtureProgress(app, response.matchId);
      if (response.newlySettledRegularFixture !== undefined) {
        await reconcileNewlySettledRegularFixture(app, response.newlySettledRegularFixture);
      }
      if (response.settled) void notifySettlement(app, response.matchId);
      return { match: response.match };
    },
  );

  app.get(
    '/duel/amateur/rating/congratulations/pending',
    { preHandler: [app.authenticate] },
    async (req) => {
      return {
        congratulations: await getPendingMonthlyRatingCongratulations(app.pg, req.user.id),
      };
    },
  );

  app.post(
    '/duel/amateur/rating/congratulations/:id/read',
    { preHandler: [app.authenticate] },
    async (req) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      await acknowledgeMonthlyRatingCongratulations(app.pg, req.user.id, id);
      return { ok: true };
    },
  );

  app.get('/duel/amateur/rating', { preHandler: [app.authenticate] }, async (req) => {
    const query = duelRatingQuerySchema.parse(req.query);
    const seasonKey = query.season_key ?? seasonKeyMoscow(new Date());
    const settings = await getGameSettings(app.pg);
    const snapshot = await app.pg.query<{ settings_snapshot: unknown }>(
      'select settings_snapshot from monthly_duel_rating_season where season_key = $1',
      [seasonKey],
    );
    const fund=await announcedFunds(app.pg,seasonKey);
    const closed=snapshot.rows.length>0;
    const tables=fund?await previewTables(app.pg,seasonKey,closed):undefined;
    const closedSettings = snapshot.rows[0]?.settings_snapshot as
      | typeof settings.amateur.monthlyRating
      | undefined;
    const { rows } = tables?{rows:tables.get(query.scope)!}:await app.pg.query<RatingRow>(
      `with entries as (
         select entry.* from amateur_duel_rating_match entry
           join amateur_duel_match match on match.id = entry.match_id
          where entry.season_key = $1 and match.status = 'settled' and match.ranked
            and match.source <> 'tournament'
            and ($2::text = 'overall' or match.duel_kind = $2)
       ), live as (
         select user_id, sum(points)::int as points, sum(wins)::int as wins,
                sum(draws)::int as draws, sum(losses)::int as losses,
                sum(goals_for)::int as goals_for, sum(goals_against)::int as goals_against,
                count(*)::int as matches_played,
                sum(active_duration_seconds)::int as active_duration_seconds
           from entries group by user_id
       ), ranked as (
         select live.*,
                coalesce(sum(case when opponent_live.points = live.points
                  then own_entry.points else 0 end), 0)::int as head_to_head_points
           from live
           left join entries own_entry on own_entry.user_id = live.user_id
           left join entries opponent_entry on opponent_entry.match_id = own_entry.match_id
             and opponent_entry.user_id <> live.user_id
           left join live opponent_live on opponent_live.user_id = opponent_entry.user_id
          group by live.user_id, live.points, live.wins, live.draws, live.losses,
                   live.goals_for, live.goals_against, live.matches_played,
                   live.active_duration_seconds
       )
       select ranked.*, u.display_name, u.avatar_url
         from ranked join users u on u.id = ranked.user_id
        order by ranked.points desc, ranked.head_to_head_points desc,
                 ranked.matches_played desc, ranked.wins desc, u.display_name asc,
                 ranked.user_id asc`,
      [seasonKey, query.scope],
    );
    const rating = rows.map((row, index) => ({ ...row, place: index + 1 }));
    const { rows: seasonRows } = await app.pg.query<{ season_key: string }>(
      `select distinct season_key
         from (
           select season_key from amateur_duel_rating_live
           union
           select season_key from monthly_duel_rating_placement
           union select season_key from duel_fund_month
         ) seasons
        order by season_key desc`,
    );
    return {
      season_key: seasonKey,
      scope: query.scope,
      ...(tables && fund?{fund:forecast(tables,fund.rules,query.scope,req.user.id,closed)}:{}),
      reward_rules: fund?undefined:closedSettings?.[query.scope]?.first
        ? closedSettings[query.scope]
        : settings.amateur.monthlyRating[query.scope],
      rating_visible: settings.amateur.ratingVisibility === 'enabled',
      available_seasons: seasonRows.map((row) => row.season_key),
      rating,
      me_rank: rating.find((row) => row.user_id === req.user.id)?.place ?? null,
    };
  });

  app.get(
    '/admin/duels/history',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async (req) => {
      const query = adminDuelHistoryQuerySchema.parse(req.query);
      const { rows } = await app.pg.query<{
        id: string;
        template_id: string | null;
        template_title: string | null;
        status: MatchStatus;
        source: AmateurDuelSource;
        ranked: boolean;
        duel_kind: DuelKind;
        outcome: DuelOutcome | null;
        winner_user_id: string | null;
        settled_reason: string | null;
        challenger_user_id: string;
        challenger_name: string;
        challenger_avatar_url: string | null;
        opponent_user_id: string;
        opponent_name: string;
        opponent_avatar_url: string | null;
        challenger_goals: number;
        challenger_shots: number;
        challenger_state: ParticipantState;
        challenger_result_points: number;
        opponent_goals: number;
        opponent_shots: number;
        opponent_state: ParticipantState;
        opponent_result_points: number;
        created_at: Date;
        accepted_at: Date | null;
        settled_at: Date | null;
        starts_at: Date;
        ends_at: Date;
        total_count: number;
      }>(
        `with filtered as (
           select m.*
             from amateur_duel_match m
             join users cu on cu.id = m.challenger_user_id
             join users ou on ou.id = m.opponent_user_id
            where ($1::text = 'all' or m.status = $1)
              and ($2::timestamptz is null or m.created_at >= $2::timestamptz)
              and ($3::timestamptz is null or m.created_at <= $3::timestamptz)
              and (
                $4::text = ''
                or cu.display_name ilike '%' || $4 || '%'
                or ou.display_name ilike '%' || $4 || '%'
              )
         )
         select f.id,
                f.template_id,
                coalesce(t.title, f.rules_snapshot->>'title') as template_title,
                f.status,
                f.source,
                f.ranked,
                f.duel_kind,
                f.outcome,
                f.winner_user_id,
                f.settled_reason,
                f.challenger_user_id,
                cu.display_name as challenger_name,
                cu.avatar_url as challenger_avatar_url,
                f.opponent_user_id,
                ou.display_name as opponent_name,
                ou.avatar_url as opponent_avatar_url,
                cp.goals as challenger_goals,
                cp.shots_taken as challenger_shots,
                cp.state as challenger_state,
                cp.result_points as challenger_result_points,
                op.goals as opponent_goals,
                op.shots_taken as opponent_shots,
                op.state as opponent_state,
                op.result_points as opponent_result_points,
                f.created_at,
                f.accepted_at,
                f.settled_at,
                f.starts_at,
                f.ends_at,
                count(*) over()::int as total_count
           from filtered f
           left join amateur_duel_template t on t.id = f.template_id
           join users cu on cu.id = f.challenger_user_id
           join users ou on ou.id = f.opponent_user_id
           left join amateur_duel_participant cp
             on cp.match_id = f.id and cp.side = 'challenger'
           left join amateur_duel_participant op
             on op.match_id = f.id and op.side = 'opponent'
          order by f.created_at desc
          limit $5 offset $6`,
        [query.status, query.from ?? null, query.to ?? null, query.q, query.limit, query.offset],
      );
      return {
        duels: rows.map((row) => ({
          id: row.id,
          templateId: row.template_id,
          templateTitle: row.template_title ?? 'Без шаблона',
          status: row.status,
          source: row.source,
          ranked: row.ranked,
          duelKind: row.duel_kind,
          outcome: row.outcome,
          winnerUserId: row.winner_user_id,
          settledReason: row.settled_reason,
          challenger: {
            userId: row.challenger_user_id,
            displayName: row.challenger_name,
            avatarUrl: row.challenger_avatar_url,
            goals: Number(row.challenger_goals ?? 0),
            shots: Number(row.challenger_shots ?? 0),
            state: row.challenger_state,
            resultPoints: Number(row.challenger_result_points ?? 0),
          },
          opponent: {
            userId: row.opponent_user_id,
            displayName: row.opponent_name,
            avatarUrl: row.opponent_avatar_url,
            goals: Number(row.opponent_goals ?? 0),
            shots: Number(row.opponent_shots ?? 0),
            state: row.opponent_state,
            resultPoints: Number(row.opponent_result_points ?? 0),
          },
          createdAt: row.created_at.toISOString(),
          acceptedAt: row.accepted_at?.toISOString() ?? null,
          settledAt: row.settled_at?.toISOString() ?? null,
          startsAt: row.starts_at.toISOString(),
          endsAt: row.ends_at.toISOString(),
        })),
        total: rows.length > 0 ? Number(rows[0]!.total_count) : 0,
        limit: query.limit,
        offset: query.offset,
      };
    },
  );

  app.get(
    '/admin/duel-templates',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async () => {
      const { rows } = await app.pg.query<DuelTemplateRow>(
        `select id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
              matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
              period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
              ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
              ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
              stake_amount, entry_fee_amount, required_inventory_item_id,
              inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
              win_star_reward, reward_rules, created_at, updated_at
         from amateur_duel_template
        where deleted_at is null
        order by created_at desc`,
      );
      return { templates: rows.map(mapAdminTemplate), rewardAmountLimit: REWARD_AMOUNT_LIMIT };
    },
  );

  app.post(
    '/admin/duel-templates',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async (req) => {
      const body = createTemplateSchema.safeParse(req.body);
      if (!body.success) throw new AppError('bad_request', 'invalid duel template', 400);
      const data = body.data;
      let rows: DuelTemplateRow[];
      try {
        ({ rows } = await app.pg.query<DuelTemplateRow>(
          `insert into amateur_duel_template
           (title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
            matchmaking_enabled, starts_at, ends_at, total_periods, shots_per_period,
            period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
            ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
            ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules,
            stake_amount, entry_fee_amount, required_inventory_item_id, inventory_charges_per_period,
            win_points, draw_points, win_currency_reward, draw_currency_reward, win_star_reward,
            matchmaking_venue_policy, reward_rules, marathon_window_ms, sniper_scoring_rules)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                 $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27,
                 $28, $29, $30, $31, $32, $33, $34, $35, $36, $37)
         returning id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
                   matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
                   period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
                   ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
                   ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
                   stake_amount, entry_fee_amount, required_inventory_item_id,
                   inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
                   win_star_reward, reward_rules, created_at, updated_at`,
          [
            data.title,
            data.description,
            data.isActive,
            data.difficulty,
            data.duelKind,
            data.duelVariant,
            data.rankedEnabled,
            data.matchmakingEnabled,
            data.startsAt,
            data.endsAt,
            data.totalPeriods,
            data.shotsPerPeriod,
            data.periodDurationMs,
            data.breakDurationMs,
            data.challengeTtlMs,
            data.readyDurationMs,
            data.readyNoShowCooldownMs,
            data.matchmakingTimeoutMs,
            data.rankedDailyLimit,
            data.rankedSameOpponentLimit,
            data.powerCap,
            data.goalieId,
            JSON.stringify(data.periodSpeedPresets),
            data.periodRules ? JSON.stringify(data.periodRules) : null,
            data.stakeAmount,
            data.entryFeeAmount,
            data.requiredInventoryItemId,
            data.inventoryChargesPerPeriod,
            data.winPoints,
            data.drawPoints,
            data.winCurrencyReward,
            data.drawCurrencyReward,
            data.winStarReward,
            data.matchmakingVenuePolicy,
            JSON.stringify(data.rewardRules),
            data.marathonWindowMs ?? 7000,
            data.sniperScoring === undefined
              ? null
              : JSON.stringify(parseMarksmanshipScoringRules(data.sniperScoring)),
          ],
        ));
      } catch (err) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'constraint' in err &&
          String(err.constraint).includes('reward_storage')
        ) {
          throw new AppError(
            'bad_request',
            'Сумма наград и прежних настроек превышает допустимый баланс.',
            400,
          );
        }
        if (isActiveDuelTemplateKindConflict(err)) {
          throw new AppError('conflict', 'active duel template for kind already exists', 409);
        }
        throw err;
      }
      await appendEvent(app.pg, req.user.id, 'admin_duel_template_created', {
        template_id: rows[0]!.id,
      });
      return { template: mapAdminTemplate(rows[0]!) };
    },
  );

  app.patch(
    '/admin/duel-templates/:templateId',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async (req) => {
      const params = z.object({ templateId: uuid }).parse(req.params);
      const body = updateTemplateSchema.safeParse(req.body);
      if (!body.success) throw new AppError('bad_request', 'invalid duel template patch', 400);
      const assignments: string[] = [];
      const values: unknown[] = [];
      addPatch(assignments, values, 'title', body.data.title);
      addPatch(assignments, values, 'description', body.data.description);
      addPatch(assignments, values, 'is_active', body.data.isActive);
      addPatch(assignments, values, 'difficulty', body.data.difficulty);
      addPatch(assignments, values, 'duel_kind', body.data.duelKind);
      addPatch(assignments, values, 'duel_variant', body.data.duelVariant);
      addPatch(assignments, values, 'ranked_enabled', body.data.rankedEnabled);
      addPatch(assignments, values, 'matchmaking_enabled', body.data.matchmakingEnabled);
      addPatch(assignments, values, 'matchmaking_venue_policy', body.data.matchmakingVenuePolicy);
      addPatch(assignments, values, 'starts_at', body.data.startsAt);
      addPatch(assignments, values, 'ends_at', body.data.endsAt);
      addPatch(assignments, values, 'total_periods', body.data.totalPeriods);
      addPatch(assignments, values, 'shots_per_period', body.data.shotsPerPeriod);
      addPatch(assignments, values, 'period_duration_ms', body.data.periodDurationMs);
      addPatch(assignments, values, 'break_duration_ms', body.data.breakDurationMs);
      addPatch(assignments, values, 'challenge_ttl_ms', body.data.challengeTtlMs);
      addPatch(assignments, values, 'ready_duration_ms', body.data.readyDurationMs);
      addPatch(assignments, values, 'ready_no_show_cooldown_ms', body.data.readyNoShowCooldownMs);
      addPatch(assignments, values, 'matchmaking_timeout_ms', body.data.matchmakingTimeoutMs);
      addPatch(assignments, values, 'ranked_daily_limit', body.data.rankedDailyLimit);
      addPatch(
        assignments,
        values,
        'ranked_same_opponent_limit',
        body.data.rankedSameOpponentLimit,
      );
      addPatch(assignments, values, 'power_cap', body.data.powerCap);
      addPatch(assignments, values, 'goalie_id', body.data.goalieId);
      addPatch(
        assignments,
        values,
        'period_speed_presets',
        body.data.periodSpeedPresets ? JSON.stringify(body.data.periodSpeedPresets) : undefined,
      );
      addPatch(
        assignments,
        values,
        'period_rules',
        body.data.periodRules !== undefined
          ? body.data.periodRules === null
            ? null
            : JSON.stringify(body.data.periodRules)
          : undefined,
      );
      addPatch(assignments, values, 'stake_amount', body.data.stakeAmount);
      addPatch(assignments, values, 'entry_fee_amount', body.data.entryFeeAmount);
      addPatch(
        assignments,
        values,
        'required_inventory_item_id',
        body.data.requiredInventoryItemId,
      );
      addPatch(
        assignments,
        values,
        'inventory_charges_per_period',
        body.data.inventoryChargesPerPeriod,
      );
      addPatch(assignments, values, 'win_points', body.data.winPoints);
      addPatch(assignments, values, 'draw_points', body.data.drawPoints);
      addPatch(assignments, values, 'win_currency_reward', body.data.winCurrencyReward);
      addPatch(assignments, values, 'draw_currency_reward', body.data.drawCurrencyReward);
      addPatch(assignments, values, 'win_star_reward', body.data.winStarReward);
      addPatch(
        assignments,
        values,
        'reward_rules',
        body.data.rewardRules === undefined ? undefined : JSON.stringify(body.data.rewardRules),
      );
      addPatch(assignments, values, 'marathon_window_ms', body.data.marathonWindowMs);
      addPatch(
        assignments,
        values,
        'sniper_scoring_rules',
        body.data.sniperScoring === undefined
          ? undefined
          : JSON.stringify(parseMarksmanshipScoringRules(body.data.sniperScoring)),
      );
      values.push(params.templateId);
      let rows: DuelTemplateRow[];
      try {
        ({ rows } = await app.pg.query<DuelTemplateRow>(
          `update amateur_duel_template
              set ${assignments.join(', ')},
                  updated_at = now()
            where id = $${values.length} and deleted_at is null
            returning id, title, description, is_active, difficulty, duel_kind, duel_variant, ranked_enabled,
                      matchmaking_enabled, matchmaking_venue_policy, starts_at, ends_at, total_periods, shots_per_period,
                      period_duration_ms, break_duration_ms, challenge_ttl_ms, ready_duration_ms,
                      ready_no_show_cooldown_ms, matchmaking_timeout_ms, ranked_daily_limit,
                      ranked_same_opponent_limit, power_cap, goalie_id, period_speed_presets, period_rules, marathon_window_ms, sniper_scoring_rules, marathon_speed_stages,
                      stake_amount, entry_fee_amount, required_inventory_item_id,
                      inventory_charges_per_period, win_points, draw_points, win_currency_reward, draw_currency_reward,
                      win_star_reward, reward_rules, created_at, updated_at`,
          values,
        ));
      } catch (err) {
        if (
          typeof err === 'object' &&
          err !== null &&
          'constraint' in err &&
          String(err.constraint).includes('reward_storage')
        ) {
          throw new AppError(
            'bad_request',
            'Сумма наград и прежних настроек превышает допустимый баланс.',
            400,
          );
        }
        if (isActiveDuelTemplateKindConflict(err)) {
          throw new AppError('conflict', 'active duel template for kind already exists', 409);
        }
        throw err;
      }
      if (!rows[0]) throw new AppError('not_found', 'duel template not found', 404);
      await appendEvent(app.pg, req.user.id, 'admin_duel_template_updated', {
        template_id: params.templateId,
        fields: Object.keys(body.data),
      });
      return { template: mapAdminTemplate(rows[0]!) };
    },
  );

  app.delete(
    '/admin/duel-templates/:templateId',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async (req) => {
      const params = z.object({ templateId: uuid }).parse(req.params);
      const { rowCount } = await app.pg.query(
        `update amateur_duel_template
            set deleted_at = now(),
                updated_at = now()
          where id = $1 and deleted_at is null`,
        [params.templateId],
      );
      if (rowCount === 0) throw new AppError('not_found', 'duel template not found', 404);
      await appendEvent(app.pg, req.user.id, 'admin_duel_template_deleted', {
        template_id: params.templateId,
      });
      return { ok: true };
    },
  );

  app.patch(
    '/admin/inventory/:itemId/gameplay',
    { preHandler: [app.authenticate, requireAdmin(app)] },
    async (req) => {
      const params = z.object({ itemId: uuid }).parse(req.params);
      const body = inventoryItemPatchSchema.safeParse(req.body);
      if (!body.success) throw new AppError('bad_request', 'invalid inventory gameplay patch', 400);
      const assignments: string[] = [];
      const values: unknown[] = [];
      addPatch(assignments, values, 'item_kind', body.data.itemKind);
      addPatch(assignments, values, 'rarity', body.data.rarity);
      addPatch(assignments, values, 'currency_price', body.data.currencyPrice);
      addPatch(assignments, values, 'charges_per_purchase', body.data.chargesPerPurchase);
      addPatch(assignments, values, 'low_stock_threshold', body.data.lowStockThreshold);
      addPatch(assignments, values, 'duel_period_cost', body.data.duelPeriodCost);
      addPatch(assignments, values, 'power_score', body.data.powerScore);
      addPatch(assignments, values, 'resource_unit', body.data.resourceUnit);
      addPatch(assignments, values, 'effect_puck_speed_points', body.data.effectPuckSpeedPoints);
      addPatch(assignments, values, 'effect_puck_speed_delta', body.data.effectPuckSpeedDelta);
      addPatch(
        assignments,
        values,
        'effect_shooter_frequency_delta',
        body.data.effectShooterFrequencyDelta,
      );
      addPatch(
        assignments,
        values,
        'effect_goalie_frequency_delta',
        body.data.effectGoalieFrequencyDelta,
      );
      addPatch(
        assignments,
        values,
        'effect_goal_frequency_delta',
        body.data.effectGoalFrequencyDelta,
      );
      addPatch(
        assignments,
        values,
        'effect_shot_zone_multiplier',
        body.data.effectShotZoneMultiplier,
      );
      addPatch(assignments, values, 'effect_recovery_delay_ms', body.data.effectRecoveryDelayMs);
      addPatch(assignments, values, 'effect_stumble_chance', body.data.effectStumbleChance);
      addPatch(assignments, values, 'effect_stumble_ms', body.data.effectStumbleMs);
      addPatch(
        assignments,
        values,
        'effect_stumble_blocks_per_period',
        body.data.effectStumbleBlocksPerPeriod,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_interval_min_rolls',
        body.data.effectStumbleIntervalMinRolls,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_interval_max_rolls',
        body.data.effectStumbleIntervalMaxRolls,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_interval_min_ms',
        body.data.effectStumbleIntervalMinMs,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_interval_max_ms',
        body.data.effectStumbleIntervalMaxMs,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_duration_min_ms',
        body.data.effectStumbleDurationMinMs,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_duration_max_ms',
        body.data.effectStumbleDurationMaxMs,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_offset_min_px',
        body.data.effectStumbleOffsetMinPx,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_offset_max_px',
        body.data.effectStumbleOffsetMaxPx,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_recovery_min_ms',
        body.data.effectStumbleRecoveryMinMs,
      );
      addPatch(
        assignments,
        values,
        'effect_stumble_recovery_max_ms',
        body.data.effectStumbleRecoveryMaxMs,
      );
      addPatch(
        assignments,
        values,
        'effect_energy_baseline_speed',
        body.data.effectEnergyBaselineSpeed,
      );
      addPatch(
        assignments,
        values,
        'effect_nutrition_slowdown_ms',
        body.data.effectNutritionSlowdownMs,
      );
      addPatch(assignments, values, 'effect_nutrition_stop_ms', body.data.effectNutritionStopMs);
      addPatch(assignments, values, 'effect_fatigue_delay_ms', body.data.effectFatigueDelayMs);
      addPatch(
        assignments,
        values,
        'effect_fatigue_speed_multiplier',
        body.data.effectFatigueSpeedMultiplier,
      );
      addPatch(assignments, values, 'effect_fatigue_grace_ms', body.data.effectFatigueGraceMs);
      addPatch(
        assignments,
        values,
        'effect_fatigue_slowdown_start_ms',
        body.data.effectFatigueSlowdownStartMs,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_heavy_slowdown_start_ms',
        body.data.effectFatigueHeavySlowdownStartMs,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_stop_start_ms',
        body.data.effectFatigueStopStartMs,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_stop_duration_ms',
        body.data.effectFatigueStopDurationMs,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_after_rest_ms',
        body.data.effectFatigueAfterRestMs,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_slow_multiplier',
        body.data.effectFatigueSlowMultiplier,
      );
      addPatch(
        assignments,
        values,
        'effect_fatigue_heavy_multiplier',
        body.data.effectFatigueHeavyMultiplier,
      );
      addPatch(assignments, values, 'effect_recovery_minutes', body.data.effectRecoveryMinutes);
      values.push(params.itemId);
      const { rowCount } = await app.pg.query(
        `update admin_inventory_items
            set ${assignments.join(', ')},
                updated_at = now()
          where id = $${values.length} and deleted_at is null`,
        values,
      );
      if (rowCount === 0) throw new AppError('not_found', 'inventory item not found', 404);
      await appendEvent(app.pg, req.user.id, 'admin_inventory_item_updated', {
        item_id: params.itemId,
        fields: Object.keys(body.data),
      });
      return { ok: true };
    },
  );
};

function assertDuelTapTimeFresh(
  participant: DuelParticipantRow,
  previousShots: number,
  tapTime: number,
  now: Date,
): void {
  if (!Number.isFinite(tapTime) || tapTime < 0) {
    throw new AppError('bad_request', 'invalid duel shot tapTime', 400);
  }
  if (participant.period_started_at === null) {
    throw new AppError('conflict', 'active duel period has no start timestamp', 409);
  }
  const elapsedMs = getParticipantClock(participant, Number.MAX_SAFE_INTEGER, now.getTime()).periodElapsedMs;
  const futureLimit = elapsedMs + TAP_TIME_FUTURE_TOLERANCE_MS;
  const staleLimit = Math.max(
    0,
    elapsedMs - TAP_TIME_STALE_TOLERANCE_MS - previousShots * TAP_TIME_PAUSE_ALLOWANCE_PER_SHOT_MS,
  );
  if (tapTime > futureLimit || tapTime < staleLimit) {
    throw new AppError('conflict', 'duel shot tapTime is stale', 409);
  }
}

function requireAdmin(app: Parameters<FastifyPluginAsync>[0]) {
  return async (req: FastifyRequest): Promise<void> => {
    await assertAdminUser(app.pg, req.user.id);
  };
}

function addPatch(assignments: string[], values: unknown[], column: string, value: unknown): void {
  if (value === undefined) return;
  values.push(value);
  assignments.push(`${column} = $${values.length}`);
}

function isActiveDuelTemplateKindConflict(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    'constraint' in err &&
    err.code === '23505' &&
    err.constraint === 'amateur_duel_template_one_active_kind_idx'
  );
}

function mapAdminTemplate(template: DuelTemplateRow) {
  return {
    id: template.id,
    title: template.title,
    description: template.description,
    isActive: template.is_active,
    difficulty: template.difficulty,
    duelKind: template.duel_kind,
    marathonWindowMs: template.marathon_window_ms ?? 7000,
    sniperScoring: template.sniper_scoring_rules,
    duelVariant: template.duel_variant,
    rankedEnabled: template.ranked_enabled,
    matchmakingEnabled: template.matchmaking_enabled,
    matchmakingVenuePolicy: template.matchmaking_venue_policy,
    startsAt: template.starts_at.toISOString(),
    endsAt: template.ends_at.toISOString(),
    totalPeriods: Number(template.total_periods),
    shotsPerPeriod: Number(template.shots_per_period),
    periodDurationMs: Number(template.period_duration_ms),
    breakDurationMs: Number(template.break_duration_ms),
    challengeTtlMs: Number(template.challenge_ttl_ms),
    readyDurationMs: Number(template.ready_duration_ms),
    readyNoShowCooldownMs: Number(template.ready_no_show_cooldown_ms),
    matchmakingTimeoutMs: Number(template.matchmaking_timeout_ms),
    rankedDailyLimit: Number(template.ranked_daily_limit),
    rankedSameOpponentLimit: Number(template.ranked_same_opponent_limit),
    powerCap: Number(template.power_cap),
    goalieId: template.goalie_id,
    periodSpeedPresets: parsePeriodSpeedPresets(template.period_speed_presets),
    periodRules: parseTemplatePeriodRules(template.period_rules, {
      duelKind: template.duel_kind,
      totalPeriods: Number(template.total_periods),
      shotsPerPeriod: Number(template.shots_per_period),
      periodDurationMs: Number(template.period_duration_ms),
    }),
    stakeAmount: Number(template.stake_amount),
    entryFeeAmount: Number(template.entry_fee_amount),
    requiredInventoryItemId: template.required_inventory_item_id,
    inventoryChargesPerPeriod: Number(template.inventory_charges_per_period),
    winPoints: Number(template.win_points),
    drawPoints: Number(template.draw_points),
    winCurrencyReward: Number(template.win_currency_reward),
    drawCurrencyReward: Number(template.draw_currency_reward),
    winStarReward: Number(template.win_star_reward),
    rewardRules: parseDuelRewardRules(template.reward_rules),
    createdAt: template.created_at.toISOString(),
    updatedAt: template.updated_at.toISOString(),
  };
}
