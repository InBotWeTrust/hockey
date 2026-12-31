import type { BonusRecordResult } from './records.js';
import type {CyberpunkPanelEvent} from '@hockey/game-core';
import type {
  ClassicSkater,
  BeachCleanupEvent,
  BonusChallengeEnvironmentRules,
  GoalieConfig,
  GoaliePatternId,
} from '@hockey/game-core';
import { z } from 'zod';
import type { BonusQualificationRules } from './qualification.js';
import type { EquipmentSnapshot } from '../progression/wear.js';
import type { PeriodLoadoutSnapshot } from '../inventory/periodLoadout.js';

export type BonusGameStatus = 'draft' | 'active' | 'archived';
export type BonusSkillCode = 'speed' | 'accuracy' | 'marksmanship' | 'endurance' | 'rhythm' | 'challenge';
export type BonusGameAccessType = 'free' | 'paid';
export type BonusGameAttemptStatus = 'active' | 'completed' | 'failed' | 'abandoned';
export type BonusGameAttemptState = 'idle' | 'period_active' | 'break_active' | 'closed';
export type BonusPeriodClosedReason =
  | 'quota'
  | 'timeout'
  | 'target_reached'
  | 'attempt_abandoned'
  | 'goal_window_timeout';
export type BonusGameEconomyEventKind = 'unlock_purchase' | 'unlock_refund' | 'first_clear_reward';
export type BonusGoaliePattern = Extract<GoaliePatternId, 'linear' | 'sine' | 'dash'>;

export interface BonusAttemptAllowanceDTO {
  skillCode: BonusSkillCode;
  dailyLimit: number;
  used: number;
  remaining: number;
  resetsAt: string;
}

export interface BonusPeriodRule {
  periodNumber: number;
  durationMs: number;
  shotsLimit: number | null;
  goalFrequency: number;
  goalieFrequency: number;
  shooterFrequency: number;
  puckSpeedPerMs: number;
  goaliePattern: BonusGoaliePattern;
  goalieAmplitude: number;
  goalAmplitude: number;
}

export interface BonusArenaSnapshot {
  id: string;
  slug: string;
  title: string;
  artworkUrl: string;
  thumbnailUrl: string;
}

export interface BonusRewardSnapshot {
  coins: number;
  stars: number;
  experience: number;
}

export interface BonusRulesSnapshot {
  challengeLevel?: 1 | 2 | 3;
  gameId: string;
  slug: string;
  title: string;
  skillCode: BonusSkillCode;
  revision: number;
  targetGoals: number;
  qualificationRules: BonusQualificationRules;
  totalPeriods: number;
  breakDurationMs: number;
  useInventory: boolean;
  previewTitle: string;
  previewStory: string;
  previewArtworkUrl: string;
  previewRevision: number;
  periods: BonusPeriodRule[];
  challengeEnvironment: BonusChallengeEnvironmentRules | null;
  goalkeeperReadyUrl: string;
  goalkeeperSaveUrl: string;
  arena: BonusArenaSnapshot;
}

const challengeFatigueSchema = z.object({
  slowdownStartMs: z.number().int().min(0).max(86_400_000),
  heavyStartMs: z.number().int().min(0).max(86_400_000),
  stopStartMs: z.number().int().min(0).max(86_400_000),
  stopDurationMs: z.number().int().min(1).max(60_000),
  recoveryDurationMs: z.number().int().min(0).max(60_000),
  slowMultiplier: z.number().min(0.1).max(1),
  heavyMultiplier: z.number().min(0.1).max(1),
}).strict().superRefine((value, context) => {
  if (value.slowdownStartMs > value.heavyStartMs || value.heavyStartMs > value.stopStartMs) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'fatigue thresholds must be ordered' });
  }
  if (value.heavyMultiplier > value.slowMultiplier) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'heavy fatigue must not be faster' });
  }
});

const beachPuddleSchema = z.object({
  id: z.string().trim().min(1).max(64),
  x: z.number().finite().min(0).max(572),
  y: z.number().finite().min(60).max(580),
  radiusX: z.number().finite().gt(0).max(286),
  radiusY: z.number().finite().gt(0).max(260),
  deepRatio: z.number().finite().min(0).max(1),
  speedMultiplier: z.number().finite().min(0.1).max(1),
  warningMs: z.number().int().min(0).max(86_400_000),
  activeMs: z.number().int().min(0).max(86_400_000),
  fullMs: z.number().int().min(0).max(86_400_000),
  initialScale: z.number().finite().gt(0).max(1),
}).strict().superRefine((value, context) => {
  if (value.warningMs > value.activeMs || value.activeMs > value.fullMs) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'puddle growth times must be ordered' });
  }
});
const beachEnvironmentSchema = z.object({
  version: z.literal(1),
  interactive: z.object({ version: z.literal(1), wind: z.array(z.object({
    startMs: z.number().int().min(0).max(86400000), target: z.enum(['player', 'goalie', 'goal']),
  }).strict()).max(10) }).strict().optional(),
  meltDurationMs: z.number().int().min(1000).max(86_400_000),
  finalSpeedMultiplier: z.number().finite().min(0.1).max(1),
  puddles: z.array(beachPuddleSchema).max(10),
}).strict().superRefine((value, context) => {
  if (new Set(value.puddles.map(puddle => puddle.id)).size !== value.puddles.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'puddle IDs must be unique' });
  }
});

const challengeEnvironmentSchema = z.object({
  cyberpunk: z.object({version:z.literal(1),seed:z.string().max(256),durationMs:z.number().int().min(1000).max(86400000),outagesEnabled:z.boolean().optional(),fatigueEnabled:z.boolean().optional()}).strict().optional(),
  ski: z.object({version:z.literal(1),seed:z.string().max(256),durationMs:z.number().int().min(1000).max(86400000),slipsEnabled:z.boolean().optional(),fatigueEnabled:z.boolean().optional()}).strict().optional(),
  beach: beachEnvironmentSchema.optional(),
  baseModifiers: z.object({
    goalMultiplier: z.number().min(0.1).max(3),
    goalieMultiplier: z.number().min(0.1).max(3),
    shooterMultiplier: z.number().min(0.1).max(3),
    puckSpeedMultiplier: z.number().min(0.1).max(3),
    label: z.string().trim().min(1).max(120),
  }).strict().optional(),
  fatigue: challengeFatigueSchema.optional(),
  stumbleWindows: z.array(z.object({
    startMs: z.number().int().min(0).max(86_400_000),
    durationMs: z.number().int().min(1).max(10_000),
  }).strict()).max(20).optional(),
  speedPhases: z.array(z.object({
    durationMs: z.number().int().min(1_000).max(86_400_000),
    shooterMultiplier: z.number().min(0.1).max(3),
    puckSpeedMultiplier: z.number().min(0.1).max(3),
  }).strict()).min(1).max(20).optional(),
}).strict();

export function parseBonusChallengeEnvironmentRules(
  value: unknown,
): BonusChallengeEnvironmentRules | null {
  if (value === null || value === undefined) return null;
  const parsed = challengeEnvironmentSchema.safeParse(value);
  if (!parsed.success) throw new Error('invalid bonus challenge environment rules');
  return {
    ...(parsed.data.cyberpunk === undefined ? {} : {cyberpunk:parsed.data.cyberpunk}),
    ...(parsed.data.ski === undefined ? {} : {ski:parsed.data.ski}),
    ...(parsed.data.beach === undefined ? {} : { beach: parsed.data.beach }),
    ...(parsed.data.baseModifiers === undefined
      ? {}
      : { baseModifiers: parsed.data.baseModifiers }),
    ...(parsed.data.fatigue === undefined ? {} : { fatigue: parsed.data.fatigue }),
    ...(parsed.data.stumbleWindows === undefined
      ? {}
      : { stumbleWindows: parsed.data.stumbleWindows }),
    ...(parsed.data.speedPhases === undefined ? {} : { speedPhases: parsed.data.speedPhases }),
  };
}

export interface ArenaThemeRow {
  id: string;
  slug: string;
  title: string;
  artwork_url: string;
  thumbnail_url: string;
  status: 'active' | 'archived';
  is_selectable: boolean;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
}

export interface BonusGameRow {
  id: string;
  slug: string;
  title: string;
  skill_code: BonusSkillCode;
  description: string;
  sort_order: number;
  status: BonusGameStatus;
  access_type: BonusGameAccessType;
  unlock_price_stars: number;
  target_goals: number;
  qualification_rules: BonusQualificationRules | null;
  total_periods: number;
  break_duration_ms: number;
  use_inventory: boolean;
  preview_title: string;
  preview_story: string;
  preview_artwork_url: string;
  preview_revision: number;
  period_rules: BonusPeriodRule[];
  challenge_environment: unknown | null;
  reward_coins: number;
  reward_stars: number;
  reward_experience: number;
  arena_theme_id: string;
  goalkeeper_ready_url: string;
  goalkeeper_save_url: string;
  revision: number;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
}

export interface BonusGameAttemptRow {
  id: string;
  user_id: string;
  bonus_game_id: string;
  status: BonusGameAttemptStatus;
  state: BonusGameAttemptState;
  current_period: number;
  period_started_at: Date | null;
  goal_window_started_at: Date | null;
  goal_window_ends_at: Date | null;
  break_started_at: Date | null;
  closed_at: Date | null;
  shots_taken: number;
  goals: number;
  total_points: number;
  rhythm_shots: Array<{travel:number;boardContacts?:number;goal:boolean}>;
  current_goal_streak: number;
  best_goal_streak: number;
  preview_acknowledged_at: Date | null;
  attempt_seed: string;
  game_core_version: number;
  definition_revision: number;
  rules_snapshot: BonusRulesSnapshot & { careerGear?: EquipmentSnapshot; careerSkaters?: Record<number, ClassicSkater> };
  reward_snapshot: BonusRewardSnapshot;
  arena_theme_id_snapshot: string;
  arena_snapshot: BonusArenaSnapshot;
  goalkeeper_ready_url: string;
  goalkeeper_save_url: string;
  created_at: Date;
  updated_at: Date;
}

export interface BonusGamePeriodLogRow {
  id: string;
  attempt_id: string;
  period_number: number;
  started_at: Date;
  ended_at: Date;
  shots_taken: number;
  goals: number;
  total_points: number;
  duration_ms: number;
  closed_reason: BonusPeriodClosedReason;
  created_at: Date;
}

export interface BonusGameEconomyEventRow {
  id: string;
  user_id: string;
  bonus_game_id: string;
  attempt_id: string | null;
  kind: BonusGameEconomyEventKind;
  coins_delta: number;
  stars_delta: number;
  experience_delta: number;
  coins_after: number;
  stars_after: number;
  experience_after: number;
  snapshot: BonusRewardSnapshot;
  created_at: Date;
}

export interface UserBonusGameUnlockRow {
  id: string;
  user_id: string;
  bonus_game_id: string;
  paid_price_stars: number;
  economy_event_id: string;
  unlocked_at: Date;
}

export interface UserBonusGameCompletionRow {
  id: string;
  user_id: string;
  bonus_game_id: string;
  attempt_id: string;
  reward_snapshot: BonusRewardSnapshot;
  completed_at: Date;
}

export interface UserArenaUnlockRow {
  id: string;
  user_id: string;
  arena_theme_id: string;
  source_type: 'bonus_game';
  source_bonus_game_id: string;
  source_completion_id: string;
  unlocked_at: Date;
}

export interface BonusArenaDTO extends BonusArenaSnapshot {}

export interface BonusGameDTO {
  id: string;
  slug: string;
  title: string;
  skillCode: BonusSkillCode;
  description: string;
  accessType: BonusGameAccessType;
  unlockPriceStars: number;
  targetGoals: number;
  qualificationRules: BonusQualificationRules;
  totalPeriods: number;
  breakDurationMs: number;
  useInventory: boolean;
  previewTitle: string;
  previewStory: string;
  previewArtworkUrl: string;
  previewRevision: number;
  periods: BonusPeriodRule[];
  challengeEnvironment: BonusChallengeEnvironmentRules | null;
  reward: BonusRewardSnapshot;
  goalkeeperReadyUrl: string;
  goalkeeperSaveUrl: string;
  arena: BonusArenaDTO;
  isUnlocked: boolean;
  isCompleted: boolean;
}

export interface BonusGameAttemptDTO {
  career?: { player: { fatigue: number }; skater?: ClassicSkater; lastTapMs?: number | null; gainedUnits?: number[]; gainedLevels?: number[] };
  rhythmShots?: Array<{travel:number;boardContacts?:number;goal:boolean}>;
  record?: BonusRecordResult | null;
  id: string;
  gameId: string;
  status: BonusGameAttemptStatus;
  state: BonusGameAttemptState;
  currentPeriod: number;
  periodStartedAt: string | null;
  goalWindowStartedAt: string | null;
  goalWindowEndsAt: string | null;
  breakStartedAt: string | null;
  closedAt: string | null;
  shotsTaken: number;
  currentPeriodShotsTaken: number;
  currentPeriodPanelEvents?: CyberpunkPanelEvent[];
  currentPeriodCleanupEvents?: BeachCleanupEvent[];
  currentPeriodShotPauses?: { tapTime: number; flightMs: number }[];
  goals: number;
  totalPoints: number;
  currentGoalStreak: number;
  bestGoalStreak: number;
  previewRequired: boolean;
  currentLoadout: PeriodLoadoutSnapshot | null;
  rewardGranted: boolean;
  attemptSeed: string;
  gameCoreVersion: number;
  rules: BonusRulesSnapshot;
  reward: BonusRewardSnapshot;
}

const bonusPeriodRuleSchema = z
  .object({
    periodNumber: z.number().int().min(1).max(9),
    durationMs: z.number().int().min(1_000).max(10_800_000),
    shotsLimit: z.number().int().min(1).max(100).nullable(),
    goalFrequency: z.number().min(0.1).max(3),
    goalieFrequency: z.number().min(0.1).max(3),
    shooterFrequency: z.number().min(0.1).max(3),
    puckSpeedPerMs: z
      .number()
      .min(0.2)
      .max(5)
      .transform((value) => Number(value.toFixed(4))),
    goaliePattern: z.enum(['linear', 'sine', 'dash']),
    goalieAmplitude: z.number().min(0).max(1),
    goalAmplitude: z.number().min(0).max(220),
  })
  .strict();

function assertTotalPeriods(totalPeriods: number): void {
  if (!Number.isInteger(totalPeriods) || totalPeriods < 1 || totalPeriods > 9) {
    throw new Error('total periods must be between 1 and 9');
  }
}

export function parseBonusPeriodRules(
  value: unknown,
  totalPeriods: number,
  targetGoals?: number,
): BonusPeriodRule[] {
  assertTotalPeriods(totalPeriods);

  const parsed = z.array(bonusPeriodRuleSchema).safeParse(value);
  if (!parsed.success) {
    throw new Error('invalid bonus period rules');
  }

  if (parsed.data.length !== totalPeriods) {
    throw new Error('bonus periods must be contiguous');
  }

  for (let index = 0; index < parsed.data.length; index += 1) {
    const rule = parsed.data[index];
    if (!rule || rule.periodNumber !== index + 1) {
      throw new Error('bonus periods must be contiguous');
    }
  }

  if (targetGoals !== undefined) {
    if (!Number.isInteger(targetGoals) || targetGoals < 1) {
      throw new Error('target goals must be a positive integer');
    }

    const totalShotsLimit = parsed.data.reduce((sum, rule) => sum + (rule.shotsLimit ?? 0), 0);
    if (totalShotsLimit > 0 && targetGoals > totalShotsLimit) {
      throw new Error('target goals cannot exceed total shots limit');
    }
  }

  return parsed.data;
}

export function buildBonusGoalieConfig(
  slug: string,
  title: string,
  rule: BonusPeriodRule,
): GoalieConfig {
  return {
    id: `bonus:${slug}:p${rule.periodNumber}`,
    name: title,
    pattern: rule.goaliePattern,
    hp: 0,
    baseReward: 0,
    firstClearBonus: 0,
    speed: 0,
    amplitude: rule.goalieAmplitude,
    frequency: rule.goalieFrequency,
    goalAmplitude: rule.goalAmplitude,
    goalFrequency: rule.goalFrequency,
  };
}
