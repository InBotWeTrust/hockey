import type {CyberpunkPanelEvent} from '@hockey/game-core';
import { apiFetch } from './apiFetch.js';
import type { ShotInputPayload, ShotResultType } from './duel.js';
import { showAmateurLevelRequiredError } from '../amateur/amateurAccess.js';
import type {
  ClassicSkater,
  MarksmanshipDifficultyCode,
  MarksmanshipGeometry,
  MarksmanshipScoringRules,
  MarksmanshipV4Measurements,
  MarksmanshipV4Technique,
  MarksmanshipV5Measurements,
  MarksmanshipV5Technique,
  MarksmanshipV6Measurements,
  MarksmanshipV6Technique,
  MarksmanshipSeriesClassification,
  MarksmanshipV3Reason,
  BeachCleanupEvent,
  BonusChallengeEnvironmentRules,
} from '@hockey/game-core';

export type BonusGameCardState =
  | 'level_locked'
  | 'sequence_locked'
  | 'purchase_required'
  | 'available'
  | 'in_progress'
  | 'completed'
  | 'archived';

export type BonusAttemptStatus = 'active' | 'completed' | 'failed' | 'abandoned';
export type BonusAttemptState = 'idle' | 'period_active' | 'break_active' | 'closed';
export type BonusGoaliePattern = 'linear' | 'sine' | 'dash';
export type BonusSkillCode = 'speed' | 'accuracy' | 'marksmanship' | 'endurance' | 'rhythm' | 'challenge';
export type EnduranceQualificationRules = {
  type: 'survive_goal_windows';
  activeTimeMs: number;
  goalWindowMs: number;
};
export type BonusQualificationRules =
  | {type: 'rhythm_in_time'; breakOnMiss?: boolean; boardContactLimit?:3; targetPoints: number; minimumSeries: number; activeTimeMs: number}
  | {
      type: 'goals_from_shots';
      targetGoals: number;
      shotsLimit: number;
      requiredGoalStreak?: number;
    }
  | {
      type: 'goals_in_time';
      targetGoals: number;
      activeTimeMs: number;
      requiredGoalStreak?: number;
    }
  | {
      type: 'points_in_time';
      targetPoints: number;
      activeTimeMs: number;
      scoring: MarksmanshipScoringRules;
    }
  | EnduranceQualificationRules;

export interface BonusPeriodRule {
  period_number: number;
  duration_ms: number;
  shots_limit: number | null;
  goal_frequency: number;
  goalie_frequency: number;
  shooter_frequency: number;
  puck_speed_per_ms: number;
  goalie_pattern: BonusGoaliePattern;
  goalie_amplitude: number;
  goal_amplitude: number;
}

export interface BonusArena {
  id: string;
  slug: string;
  title: string;
  artwork_url: string;
  thumbnail_url: string;
}

export interface BonusReward {
  coins: number;
  stars: number;
  experience: number;
}

export interface BonusPeriodLoadoutSelection {
  stick?: string | null;
  skates?: string | null;
  nutrition?: string | null;
}

export interface BonusPeriodLoadout {
  items: Array<{
    id: string;
    itemId: string;
    instanceId: string | null;
    kind: 'stick' | 'skates' | 'nutrition';
    title: string;
    imageUrl: string | null;
    chargesConsumed: number;
    effects: {
      puckSpeedDelta: number;
      shooterFrequencyDelta: number;
      goalieFrequencyDelta: number;
      goalFrequencyDelta: number;
      shotZoneMultiplier: number;
      recoveryDelayMs: number;
    };
  }>;
}

export interface BonusGameCardAttempt {
  id: string;
  game_id: string;
  state: BonusAttemptState;
  current_period: number;
  period_started_at: string | null;
  break_started_at: string | null;
  goal_window_started_at: string | null;
  goal_window_ends_at: string | null;
  shots_taken: number;
  goals: number;
  total_points: number;
}

export interface BonusGameCard {
  levels?: { preview_story?: string; preview_artwork_url?: string; level: 1 | 2 | 3; is_unlocked: boolean; is_completed: boolean; reward: BonusReward }[] | null;
  id: string;
  slug: string;
  title: string;
  skill_code: BonusSkillCode;
  description: string;
  sort_order: number;
  access_type: 'free' | 'paid';
  unlock_price_stars: number;
  target_goals: number;
  qualification_rules: BonusQualificationRules;
  total_periods: number;
  break_duration_ms: number;
  use_inventory: boolean;
  preview_title: string;
  preview_story: string;
  preview_artwork_url: string;
  preview_revision: number;
  period_rules: BonusPeriodRule[];
  challenge_environment?: BonusChallengeEnvironmentRules | null;
  reward: BonusReward;
  goalkeeper_ready_url: string;
  goalkeeper_save_url: string;
  arena: BonusArena;
  prerequisite: { game_id: string; title: string } | null;
  is_unlocked: boolean;
  is_completed: boolean;
  state: BonusGameCardState;
  active_attempt: BonusGameCardAttempt | null;
}

export interface BonusCatalogResponse {
  games: BonusGameCard[];
  active_attempt: BonusGameCardAttempt | null;
  attempt_allowances?: Record<BonusSkillCode, BonusAttemptAllowance>;
}

export interface BonusAttemptAllowance {
  skill_code: BonusSkillCode;
  daily_limit: number;
  used: number;
  remaining: number;
  resets_at: string;
}

export interface BonusAttemptRules {
  game_id: string;
  slug: string;
  title: string;
  skill_code: BonusSkillCode;
  revision: number;
  target_goals: number;
  qualification_rules: BonusQualificationRules;
  total_periods: number;
  break_duration_ms: number;
  use_inventory: boolean;
  preview_title: string;
  preview_story: string;
  preview_artwork_url: string;
  preview_revision: number;
  periods: BonusPeriodRule[];
  challenge_environment?: BonusChallengeEnvironmentRules | null;
}

export interface BonusRecordMetrics { bestSeries?: number; elapsedMs: number; shots: number; goals: number; points: number }
export interface BonusRecordResult extends BonusRecordMetrics { personalImproved: boolean; globalImproved: boolean; personalBest: BonusRecordMetrics; place: number; stars: number; experience: number }
export interface BonusRecordPlayer extends BonusRecordMetrics { place: number; userId: string; displayName: string; avatarUrl: string | null }
export interface BonusPreviousRecord extends BonusRecordMetrics {
  achievedAt: string; }
export interface BonusRecordPage { rows: BonusRecordPlayer[]; currentUser: BonusRecordPlayer | null;
  previousRecords?: BonusPreviousRecord[]; skillCode: BonusSkillCode; nextOffset: number | null; }
export const fetchBonusRecords = (gameId: string, offset = 0): Promise<BonusRecordPage> => apiFetch(`/bonus-games/${gameId}/records?offset=${offset}`);

export interface BonusGameAttempt {
  career?: { player: { fatigue: number }; skater?: ClassicSkater; lastTapMs?: number | null; gainedUnits?: number[]; gainedLevels?: number[] };
  record?: BonusRecordResult | null;
  challenge_level?: 1 | 2 | 3 | null;
  id: string;
  game_id: string;
  game_slug: string;
  game_title: string;
  status: BonusAttemptStatus;
  state: BonusAttemptState;
  current_period: number;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_started_at: string | null;
  break_ends_at: string | null;
  goal_window_started_at: string | null;
  goal_window_ends_at: string | null;
  closed_at: string | null;
  shots_taken: number;
  current_period_shots_taken: number;
  goals: number;
  total_points: number;
  rhythm_shots?: Array<{travel:number;boardContacts?:number;goal:boolean}>;
  current_goal_streak: number;
  best_goal_streak: number;
  preview_required: boolean;
  current_loadout: BonusPeriodLoadout | null;
  reward_granted: boolean;
  attempt_seed: string;
  game_core_version: number;
  current_period_panel_events?: CyberpunkPanelEvent[];
  current_period_cleanup_events?: BeachCleanupEvent[];
  current_period_shot_pauses?: { tapTime: number; flightMs: number }[];
  definition_revision: number;
  server_now: string;
  rules: BonusAttemptRules;
  reward: BonusReward;
  arena: BonusArena;
  goalkeeper_ready_url: string;
  goalkeeper_save_url: string;
}

export interface BonusAttemptResponse {
  attempt: BonusGameAttempt;
}

export interface BonusCurrentAttemptResponse {
  attempt: BonusGameAttempt | null;
}

export interface BonusUnlockResponse {
  unlocked: boolean;
  star_balance: number;
}

export interface BonusShotRequest {
  claimed_shot_index: number;
  input: ShotInputPayload;
  claimed_result: ShotResultType;
}

export type MarksmanshipScoreDetails =
  | {
      version: 1;
      windowDurationMs: number | null;
      difficultyCode: MarksmanshipDifficultyCode | null;
      counterDirection: boolean;
    }
  | {
      version: 2;
      windowDurationMs: number | null;
      difficultyCode: MarksmanshipDifficultyCode | null;
      counterDirection: boolean;
      opportunity: 'scored' | 'human_error' | 'closed';
      timingErrorMs: number | null;
      geometry: MarksmanshipGeometry;
      series: MarksmanshipSeriesClassification;
      situationBonus: number;
      seriesBonus: number;
    }
  | {
      version: 3;
      windowDurationMs: number | null;
      difficultyCode: MarksmanshipDifficultyCode | null;
      counterDirection: boolean;
      opportunity: 'scored' | 'human_error' | 'closed';
      timingErrorMs: number | null;
      geometry: MarksmanshipGeometry;
      category: 1 | 2 | 3 | 4 | null;
      reason: MarksmanshipV3Reason | null;
    }
  | {
      version: 4;
      windowDurationMs: number | null;
      difficultyCode: null;
      counterDirection: boolean;
      opportunity: 'scored' | 'human_error' | 'too_short' | 'closed';
      timingErrorMs: number | null;
      geometry: MarksmanshipGeometry;
      measurements: MarksmanshipV4Measurements | null;
      technique: MarksmanshipV4Technique | null;
      availableTechniques: readonly MarksmanshipV4Technique[];
      pointsTenths: number;
      result: 'goal' | 'save' | 'miss';
    }
  | {
      version: 5;
      windowDurationMs: number | null;
      difficultyCode: null;
      counterDirection: boolean;
      opportunity: 'scored' | 'human_error' | 'too_short' | 'closed';
      timingErrorMs: number | null;
      geometry: MarksmanshipGeometry;
      measurements: MarksmanshipV5Measurements | null;
      technique: MarksmanshipV5Technique | null;
      availableTechniques: readonly MarksmanshipV5Technique[];
      pointsTenths: number;
      result: 'goal' | 'save' | 'miss';
    }
  | {
      version: 6;
      windowDurationMs: number | null;
      difficultyCode: null;
      counterDirection: boolean;
      opportunity: 'scored' | 'human_error' | 'too_short' | 'closed';
      timingErrorMs: number | null;
      geometry: MarksmanshipGeometry;
      measurements: MarksmanshipV6Measurements | null;
      technique: MarksmanshipV6Technique | null;
      availableTechniques: readonly MarksmanshipV6Technique[];
      pointsTenths: number;
      result: 'goal' | 'save' | 'miss';
    };

export interface BonusShotResponse {
  server_result: ShotResultType;
  awarded_points: number;
  total_points: number;
  difficulty_code: MarksmanshipDifficultyCode | null;
  counter_direction: boolean;
  score_details?: MarksmanshipScoreDetails | null;
  attempt: BonusGameAttempt;
  reward_granted: boolean;
  balances: BonusReward;
}

interface BonusRequestOptions {
  signal?: AbortSignal;
}

function bonusMutation<T>(request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    showAmateurLevelRequiredError(error);
    throw error;
  });
}

function legacyQualificationRules(input: {
  target_goals: number;
  periods?: BonusPeriodRule[];
  period_rules?: BonusPeriodRule[];
}): BonusQualificationRules {
  const periods = input.periods ?? input.period_rules ?? [];
  return {
    type: 'goals_from_shots',
    targetGoals: input.target_goals,
    shotsLimit: periods.reduce((total, period) => total + (period.shots_limit ?? 0), 0),
  };
}

function normalizeBonusAttempt(attempt: BonusGameAttempt): BonusGameAttempt {
  const legacyAttempt = attempt as BonusGameAttempt & {
    total_points?: number;
    current_goal_streak?: number;
    best_goal_streak?: number;
    preview_required?: boolean;
    current_loadout?: BonusPeriodLoadout | null;
  };
  const legacyRules = attempt.rules as BonusAttemptRules & {
    qualification_rules?: BonusQualificationRules;
    use_inventory?: boolean;
    preview_title?: string;
    preview_story?: string;
    preview_artwork_url?: string;
    preview_revision?: number;
  };
  return {
    ...attempt,
    total_points: legacyAttempt.total_points ?? 0,
    current_goal_streak: legacyAttempt.current_goal_streak ?? 0,
    best_goal_streak: legacyAttempt.best_goal_streak ?? 0,
    preview_required: legacyAttempt.preview_required ?? false,
    current_loadout: legacyAttempt.current_loadout ?? null,
    rules: {
      ...attempt.rules,
      skill_code: legacyRules.skill_code ?? 'accuracy',
      qualification_rules:
        legacyRules.qualification_rules ?? legacyQualificationRules(attempt.rules),
      use_inventory: legacyRules.use_inventory ?? false,
      preview_title: legacyRules.preview_title ?? attempt.game_title,
      preview_story: legacyRules.preview_story ?? '',
      preview_artwork_url: legacyRules.preview_artwork_url ?? attempt.arena.artwork_url,
      preview_revision: legacyRules.preview_revision ?? 1,
    },
  };
}

function normalizeAttemptResponse(response: BonusAttemptResponse): BonusAttemptResponse {
  return { attempt: normalizeBonusAttempt(response.attempt) };
}

function normalizeCatalog(response: BonusCatalogResponse): BonusCatalogResponse {
  const normalizeCardAttempt = (
    attempt: BonusGameCardAttempt | null,
  ): BonusGameCardAttempt | null =>
    attempt === null ? null : { ...attempt, total_points: attempt.total_points ?? 0 };
  return {
    ...response,
    active_attempt: normalizeCardAttempt(response.active_attempt),
    games: response.games.map((game) => ({
      ...game,
      active_attempt: normalizeCardAttempt(game.active_attempt),
      skill_code: game.skill_code ?? 'accuracy',
      qualification_rules:
        game.qualification_rules ??
        legacyQualificationRules({
          target_goals: game.target_goals,
          period_rules: game.period_rules,
        }),
      use_inventory: game.use_inventory ?? false,
      preview_title: game.preview_title ?? game.title,
      preview_story: game.preview_story ?? '',
      preview_artwork_url: game.preview_artwork_url ?? game.arena.artwork_url,
      preview_revision: game.preview_revision ?? 1,
    })),
  };
}

export const fetchBonusGames = (): Promise<BonusCatalogResponse> =>
  apiFetch<BonusCatalogResponse>('/bonus-games').then(normalizeCatalog);

export const fetchCurrentBonusAttempt = (): Promise<BonusCurrentAttemptResponse> =>
  apiFetch<BonusCurrentAttemptResponse>('/bonus-games/attempts/current').then((response) => ({
    attempt: response.attempt === null ? null : normalizeBonusAttempt(response.attempt),
  }));

export const fetchBonusAttempt = (
  attemptId: string,
  options?: BonusRequestOptions,
): Promise<BonusAttemptResponse> =>
  apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}`, {
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then(normalizeAttemptResponse);

export const purchaseBonusGame = ({
  gameId,
  expectedPriceStars,
}: {
  gameId: string;
  expectedPriceStars: number;
}): Promise<BonusUnlockResponse> =>
  bonusMutation(
    apiFetch<BonusUnlockResponse>(`/bonus-games/${gameId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ expected_price_stars: expectedPriceStars }),
    }),
  );

export const startBonusAttempt = (gameId: string, level?: 1 | 2 | 3): Promise<BonusAttemptResponse> =>
  bonusMutation(
    apiFetch<BonusAttemptResponse>(`/bonus-games/${gameId}/attempts`, { method: 'POST', ...(level === undefined ? {} : { body: JSON.stringify({ level }) }) }),
  );

export const startBonusPeriod = (
  attemptId: string,
  loadout?: BonusPeriodLoadoutSelection,
  options?: BonusRequestOptions,
): Promise<BonusAttemptResponse> =>
  bonusMutation(
    apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}/period/start`, {
      ...(options?.signal ? { signal: options.signal } : {}),
      method: 'POST',
      body: JSON.stringify(loadout === undefined ? {} : { loadout }),
    }).then(normalizeAttemptResponse),
  );

export const acknowledgeBonusPreview = (
  attemptId: string,
  dismissFuture: boolean,
): Promise<BonusAttemptResponse> =>
  bonusMutation(
    apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}/preview/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({ dismiss_future: dismissFuture }),
    }).then(normalizeAttemptResponse),
  );

export const submitBonusShot = (
  attemptId: string,
  body: BonusShotRequest,
  options?: BonusRequestOptions,
): Promise<BonusShotResponse> =>
  bonusMutation(
    apiFetch<BonusShotResponse>(`/bonus-games/attempts/${attemptId}/shot`, {
      method: 'POST',
      body: JSON.stringify(body),
      ...(options?.signal === undefined ? {} : { signal: options.signal }),
    }).then((response) => ({ ...response, attempt: normalizeBonusAttempt(response.attempt) })),
  );

export const abandonBonusAttempt = (attemptId: string): Promise<BonusAttemptResponse> =>
  bonusMutation(
    apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}/abandon`, {
      method: 'POST',
    }).then(normalizeAttemptResponse),
  );

export interface BeachCleanupRequest {
  eventId: string; period: number; puddleId: string; tapTime: number; expectedShots: number; expectedCleanups: number;
}
export const cleanupBonusBeachPuddle = (attemptId: string, body: BeachCleanupRequest, options?: BonusRequestOptions): Promise<BonusAttemptResponse> =>
  bonusMutation(apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}/beach/cleanup`, {
    method: 'POST', body: JSON.stringify(body), ...(options?.signal ? {signal: options.signal} : {}),
  }).then(normalizeAttemptResponse));

export interface CyberpunkPanelRequest {eventId:string;stripEventId:string;period:number;tapTime:number;expectedShots:number;expectedPanels:number}
export const tapBonusCyberpunkPanel=(attemptId:string,body:CyberpunkPanelRequest,options?:BonusRequestOptions):Promise<BonusAttemptResponse>=>bonusMutation(apiFetch<BonusAttemptResponse>(`/bonus-games/attempts/${attemptId}/cyberpunk/panel`,{method:'POST',body:JSON.stringify(body),...(options?.signal?{signal:options.signal}:{})}));
