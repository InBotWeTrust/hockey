import type { CareerPreferences } from './inventory.js';
import type { ClassicTeam, DuelTotals, FightState } from '@hockey/game-core';
import type {
  DailyPeriodSpeedPreset,
  DuelInventoryResourceUnit,
  DuelInventoryTiming,
  StickEffects,
  MarksmanshipScoringRules,
} from '@hockey/game-core';
import { apiFetch } from './apiFetch.js';
import type { GameplayLockDTO } from './gameplayLock.js';
export type { GameplayLockDTO } from './gameplayLock.js';
import type { GameRequestOptions } from './requestTimeout.js';
import type { ShotInputPayload, ShotResultType } from './duel.js';
import { showAmateurLevelRequiredError } from '../amateur/amateurAccess.js';

export type AmateurDuelMatchStatus =
  | 'invited'
  | 'ready_check'
  | 'active'
  | 'settled'
  | 'cancelled'
  | 'expired';
export type AmateurDuelParticipantState =
  | 'invited'
  | 'loadout_pending'
  | 'ready'
  | 'accepted'
  | 'period_active'
  | 'break_active'
  | 'completed'
  | 'forfeit';
export type AmateurDuelOutcome = 'challenger_win' | 'opponent_win' | 'draw' | 'double_loss';
export type AmateurDuelKind = 'express' | 'express_plus' | 'classic' | 'sniper' | 'marathon' | 'rhythm';
export type AmateurDuelPeriodMode = 'quota' | 'time_attack';
export type AmateurDuelVenuePolicy =
  | 'direct_challenge'
  | 'neutral_default'
  | 'home_selected'
  | 'random_participant_home'
  | 'random_unselected';

export interface AmateurDuelArena {
  id: string;
  slug: string;
  title: string;
  artwork_url: string;
  thumbnail_url: string;
}

export interface AmateurDuelMatchmakingTicket {
  id: string;
  status: string;
  expires_at: string;
  duel_kinds?: AmateurDuelKind[];
  marathon_windows_ms?: Array<4000 | 7000>;
}

export interface AmateurDuelPeriodRule {
  periodNumber: number;
  mode: AmateurDuelPeriodMode;
  durationMs: number;
  shotsLimit: number | null;
}

export interface AmateurDuelTemplate {
  id: string;
  title: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard';
  duel_kind: AmateurDuelKind;
  duel_variant: 'classic' | 'time_attack';
  ranked_enabled: boolean;
  matchmaking_enabled: boolean;
  starts_at: string;
  ends_at: string;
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
  period_speed_presets: DailyPeriodSpeedPreset[];
  period_rules: AmateurDuelPeriodRule[];
  stake_amount: number;
  entry_fee_amount: number;
  required_inventory_item_id: string | null;
  inventory_charges_per_period: number;
  win_points: number;
  draw_points: number;
  win_currency_reward: number;
  draw_currency_reward: number;
  win_star_reward: number;
}

export interface AmateurDuelRules {
  templateId: string;
  title: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard';
  duelKind: AmateurDuelKind;
  rhythmVersion?: 1 | 2 | 3 | 4;
  rhythmWindowTraversals?: 2;
  rhythmBoardContactLimit?:3;
  rhythmMinimumSeries?:4;
  scoredClockVersion?: 2;
  shotResultPauseMs?: number;
  marathonWindowMs?: 4000 | 7000;
  marathonSpeedStages?: Array<{ startsAtMs: number; shooterSpeedDelta: number }>;
  sniperScoring?: MarksmanshipScoringRules;
  duelVariant: 'classic' | 'time_attack';
  rankedEnabled: boolean;
  matchmakingEnabled: boolean;
  totalPeriods: number;
  shotsPerPeriod: number;
  periodDurationMs: number;
  breakDurationMs: number;
  periodRules: AmateurDuelPeriodRule[];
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
  tournamentLoadoutLifecycleVersion?: 1;
}

export interface DuelGearChange {
  slot: 'stick' | 'skates' | 'nutrition' | 'goalie_skates' | 'goalie_protection';
  from: string;
  tier: 1 | 2 | 3 | null;
}

export type BreakGearChange = {
  slot: DuelGearChange['slot'];
  id: string | null;
  period: number;
  opponentPeriod: number;
};
export type BreakGear = Partial<Record<BreakGearChange['slot'], {
  id: string; remaining: number; capacity: number; rarity: AmateurDuelLoadoutItem['rarity'];
}>>;
export interface AmateurDuelParticipant {
  break_gear?: BreakGear;
  break_balances?: Record<string,number>;
  gear_changes?: DuelGearChange[];
  classic?: ClassicTeam;
  team?: ClassicTeam;
  uniform_sprites?: Record<string, string> | null;
  home_arena_artwork_url?: string | null;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  last_seen_at?: string | null;
  side: 'challenger' | 'opponent';
  state: AmateurDuelParticipantState;
  current_period: number;
  shots_taken: number;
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
  sniper_breakdown?: Array<{category:string;count:number;points:number}>;
  marathon_penalties?: number;
  average_goal_ms?: number | null;
  result_pause_starts_at?: string | null;
  result_pause_ends_at?: string | null;
  marathon_window_started_at?: string | null;
  marathon_window_ends_at?: string | null;
  goals: number;
  accuracy: number;
  active_duration_ms: number;
  active_duration_seconds: number;
  result_points: number;
  current_period_shots: number;
  current_period_goals: number;
  ready_at: string | null;
  clock?: {periodElapsedMs:number;totalActiveMs:number;remainingMs:number;running:boolean};
  recovery_until?:string|null;
  fight_aid_until?:string|null;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  loadout: AmateurDuelLoadout;
  inventory_available?: AmateurDuelInventoryAvailabilityItem[];
  inventory_report: AmateurDuelInventoryPeriodReport[];
  tournament_loadout_period?: number | null;
  tournament_loadout_version?: number;
}

export interface AmateurDuelLoadoutItem {
  id: string;
  itemId?: string;
  instanceId?: string | null;
  kind: 'stick' | 'skates' | 'nutrition';
  title: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  powerScore: number;
  duelPeriodCost: number;
  chargesReserved: number;
  resourceUnit?: DuelInventoryResourceUnit;
  resourceAvailable?: number;
  lowStockThreshold?: number;
  effectPuckSpeedPoints?: number;
  timing?: DuelInventoryTiming;
}

export interface AmateurDuelLoadout {
  items: AmateurDuelLoadoutItem[];
  powerScore: number;
  powerCap: number;
}

export interface AmateurDuelInventoryAvailabilityItem {
  id: string;
  itemId?: string;
  instanceId?: string | null;
  kind: 'stick' | 'skates' | 'nutrition';
  title: string;
  description: string;
  imageUrl: string | null;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  powerScore: number;
  duelPeriodCost: number;
  resourceUnit?: DuelInventoryResourceUnit;
  lowStockThreshold?: number;
  chargesAvailable: number;
  chargesReserved: number;
}

export interface AmateurDuelInventoryPeriodReport {
  periodNumber: number;
  consumed: Array<{
    id: string;
    itemId?: string;
    instanceId?: string | null;
    kind: 'stick' | 'skates' | 'nutrition';
    title: string;
    charges: number;
    remainingReserved: number;
  }>;
}

export interface AmateurDuelPeriodLog {
  period_number: number;
  shots_taken: number;
  goals: number;
  duration_ms: number;
  closed_reason: 'quota' | 'timeout' | 'window_end';
  ended_at: string;
}

export interface AmateurDuelMatch {
  duel_lock?: GameplayLockDTO | null;
  gameplay_lock?: GameplayLockDTO | null;
  id: string;
  template_id: string | null;
  status: AmateurDuelMatchStatus;
  source: 'challenge' | 'matchmaking' | 'tournament';
  ranked: boolean;
  season_key: string;
  duel_kind: AmateurDuelKind;
  home_user_id: string | null;
  venue_role: 'home' | 'away' | 'neutral';
  venue_policy: AmateurDuelVenuePolicy;
  arena: AmateurDuelArena;
  starts_at: string;
  ends_at: string;
  ready_expires_at: string | null;
  cooldown_user_id: string | null;
  cooldown_until: string | null;
  stake_amount: number;
  entry_fee_amount: number;
  bank_amount: number;
  winner_user_id: string | null;
  outcome: AmateurDuelOutcome | null;
  settled_reason: string | null;
  accepted_at: string | null;
  settled_at: string | null;
  gainedUnits?: number[];
  gainedLevels?: number[];
  earned_reward?: { stars: number; experience: number } | null;
  fight_rewards?: Array<{ fight_id: string; won: boolean; stars: number; experience: number }>;
  created_at: string;
  server_now: string;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  received_at_performance_ms?: number;
  rules: AmateurDuelRules;
  me: AmateurDuelParticipant;
  opponent: AmateurDuelParticipant;
}

type ComparisonSide = Pick<AmateurDuelParticipant,
  'display_name' | 'avatar_url' | 'uniform_sprites' | 'home_arena_artwork_url' | 'classic' | 'team'>;

export interface DuelComparison {
  me: ComparisonSide;
  opponent: ComparisonSide;
  head_to_head?: { me: DuelTotals; opponent: DuelTotals };
}

export function previewDuelComparison(opponentId: string, signal: AbortSignal) {
  const query = new URLSearchParams({ opponent_user_id: opponentId });
  return apiFetch<{ comparison: DuelComparison | null }>(
    '/duel/amateur/challenge/comparison?' + query, { signal },
  );
}

export interface AmateurDuelFight {
  reason?: string | null;
  revision?:number|string;
  forced?:boolean;
  id:string; initiator_user_id:string; status:string; response_deadline_at:string;
  starts_at:string|null; resolved_at:string|null; winner_user_id:string|null; engine_state:FightState|null;
}
export interface AmateurDuelMatchState extends AmateurDuelMatch {
  head_to_head?: { me: DuelTotals; opponent: DuelTotals };
  state_revision?:number;
  fight_enabled?:boolean;
  fight_paused_at?:string|null;
  fight_availability?:{allowed:boolean;reason:string;remainingMs:number;remainingCalls?:number};
  fight?:AmateurDuelFight|null;
  match_seed: string | null;
  current_period_shots: number;
  current_period_goals: number;
  period_speed_presets: DailyPeriodSpeedPreset[];
  stick_effects: StickEffects;
  recent_periods: AmateurDuelPeriodLog[];
  opponent_recent_periods: AmateurDuelPeriodLog[];
}

export interface AmateurOpponent {
  format_locks?: Partial<Record<AmateurDuelKind, GameplayLockDTO | null>>;
  format_limits?: AmateurDuelOverview['format_limits'];
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  lastSeenAt: string | null;
}

export interface AmateurRatingRow {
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
  place?: number | null;
}

export interface AmateurDuelHistoryStats {
  duels: number;
  wins: number;
  points: number;
}

export interface AmateurDuelHistoryResponse {
  season_key: string | null;
  seasons: string[];
  rating_place: number | null;
  stats: AmateurDuelHistoryStats;
  matches: AmateurDuelMatch[];
}

export type FundReward = { coins:number;stars:number;tokens:number;experience:number };
export interface AmateurDuelRatingResponse {
  fund?: {
    enabled:boolean;closed:boolean;matches:number;target:number;total:FundReward;
    personal:{scope:string;place:number;value:FundReward}[];
    awards:{place:number;current:FundReward}[];maxima:FundReward[];
  };
  season_key: string;
  scope?: 'overall' | AmateurDuelKind;
  reward_rules?: {
    enabled: boolean;
    first: { coins: number; stars: number; experience: number; tokens: number };
    second?: { coins: number; stars: number; experience: number; tokens: number };
    third?: { coins: number; stars: number; experience: number; tokens: number };
    fourToTen?: { coins: number; stars: number; experience: number; tokens: number };
    elevenToFifty?: { coins: number; stars: number; experience: number; tokens: number };
  };
  rating_visible: boolean;
  available_seasons: string[];
  rating: AmateurRatingRow[];
  me_rank: number | null;
}

export interface MonthlyRatingCongratulation {
  id: string;
  season_key: string;
  place: number;
  points?: number;
  matches_played: number;
  eligible_count: number;
  rewarded_count: number;
  coins: number;
  stars: number;
  experience?: number;
  tokens: number;
  created_at: string;
  awards?: Array<{
    scope: 'overall' | 'express' | 'express_plus' | 'classic' | 'sniper' | 'marathon' | 'rhythm';
    place: number;
    points?: number;
    coins: number;
    stars: number;
    experience: number;
    tokens: number;
  }>;
}

export interface PendingMonthlyRatingCongratulationsResponse {
  congratulations: MonthlyRatingCongratulation[];
}

export interface AmateurDuelHistoryCalendarMatch {
  id: string;
  settled_at: string;
  opponent: {
    user_id: string;
    display_name: string;
    avatar_url: string | null;
  };
  duel_kind: AmateurDuelKind;
  my_goals: number;
  opponent_goals: number;
  my_score?: number;
  opponent_score?: number;
  marathon_window_ms?: 4000 | 7000;
  venue_role: 'home' | 'away' | 'neutral';
  result: 'win' | 'draw' | 'loss';
  earned_reward?: { stars: number; experience: number } | null;
}

export interface AmateurDuelHistoryCalendarResponse {
  month_key: string;
  timezone: string;
  available_months: string[];
  range: { from: string; to: string };
  stats: {
    played: number;
    wins: number;
    draws: number;
    losses: number;
    win_percentage: number;
  };
  days: Array<{ day: number; matches: AmateurDuelHistoryCalendarMatch[] }>;
}

export interface SubmitAmateurDuelShotRequest {
  shot_index: number;
  input: ShotInputPayload;
  claimed_result: ShotResultType;
}

export interface SubmitAmateurDuelShotResponse {
  server_now?: string;
  period_started_at?: string | null;
  period_ends_at?: string | null;
  state_revision?:number;
  match_id: string;
  server_result: ShotResultType;
  awarded_points?: number;
  confirmed_shot_index: number;
  participant: Partial<AmateurDuelParticipant> & {
    state: AmateurDuelParticipantState;
    current_period: number;
    current_period_shots: number;
    current_period_goals: number;
    shots_taken: number;
    goals: number;
  };
  current_period_inventory: AmateurDuelInventoryPeriodReport;
  updated_loadout?: AmateurDuelLoadout;
  settled: boolean;
}

export interface AmateurDuelLoadoutSelection {
  preferences?: Partial<CareerPreferences> & {
    goalie_skates?: string | null;
    goalie_protection?: string | null;
  };
  stick?: string | null;
  skates?: string | null;
  nutrition?: string | null;
}

function stampMatch<T extends AmateurDuelMatch>(match: T): T {
  return {
    ...match,
    // Retain the old consumer field for one release, derived from the authoritative DTO.
    ...(match.gameplay_lock === undefined ? {} : { duel_lock: match.gameplay_lock }),
    received_at_performance_ms: performance.now(),
  } as T;
}

function amateurMutation<T>(request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    showAmateurLevelRequiredError(error);
    throw error;
  });
}

export function fetchAmateurTemplates(): Promise<{ templates: AmateurDuelTemplate[] }> {
  return apiFetch<{ templates: AmateurDuelTemplate[] }>('/duel/amateur/templates');
}

export function searchAmateurOpponents(
  q = '', limit = 20, kinds: AmateurDuelKind[] = ['express', 'express_plus', 'classic'],
): Promise<{ users: AmateurOpponent[] }> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  params.set('kinds', kinds.join(','));
  return apiFetch<{ users: AmateurOpponent[] }>(`/duel/amateur/opponents?${params.toString()}`);
}

export interface AmateurDuelOverview {
  open_duel_slots_limit?: number;
  duel_limits?: {
    daily: { used: number; limit: number; reset_at: string; by_format: Record<AmateurDuelKind, number> };
    weekly: { used: number; limit: number; reset_at: string; by_format: Record<AmateurDuelKind, number> };
    monthly: { used: number; limit: number; reset_at: string; format_limit: number; by_format: Record<AmateurDuelKind, number> };
  };
  format_locks?: Partial<Record<AmateurDuelKind, GameplayLockDTO | null>>;
  format_limits?: Partial<Record<AmateurDuelKind, {
    available: boolean;
    reason: 'daily' | 'weekly' | 'monthly' | 'format' | null;
    retryAt: string | null;
  }>>;
  matches: AmateurDuelMatch[];
  duel_lock?: GameplayLockDTO | null;
  gameplay_lock?: GameplayLockDTO | null;
  matchmaking_enabled?: boolean;
}

export function fetchAmateurMatches(): Promise<AmateurDuelOverview> {
  return apiFetch<AmateurDuelOverview>('/duel/amateur/matches').then((res) => ({
    ...res,
    ...(res.gameplay_lock === undefined ? {} : { duel_lock: res.gameplay_lock }),
    matches: res.matches.map(stampMatch),
  }));
}

export function fetchAmateurHistory(seasonKey?: string): Promise<AmateurDuelHistoryResponse> {
  const params = new URLSearchParams();
  if (seasonKey) params.set('season_key', seasonKey);
  const query = params.toString();
  return apiFetch<AmateurDuelHistoryResponse>(
    `/duel/amateur/history${query ? `?${query}` : ''}`,
  ).then((res) => ({ ...res, matches: res.matches.map(stampMatch) }));
}

export function fetchAmateurEvents(): Promise<{ events: AmateurDuelMatch[] }> {
  return apiFetch<{ events: AmateurDuelMatch[] }>('/duel/amateur/events').then((res) => ({
    events: res.events.map(stampMatch),
  }));
}

export function fetchAmateurMatch(
  matchId: string,
  options?: GameRequestOptions,
): Promise<{ match: AmateurDuelMatchState }> {
  return apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}`, {
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then((res) => ({ match: stampMatch(res.match) }));
}

export function challengeAmateurDuel(body: {
  template_id: string;
  opponent_user_id: string;
  marathon_window_ms?: 4000 | 7000;
}): Promise<{ match: AmateurDuelMatch }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatch }>('/duel/amateur/challenge', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
}

export function checkAmateurDuelChallengeAvailability(
  opponentUserId: string,
): Promise<{available: boolean; formats?: Partial<Record<AmateurDuelKind, {
  available: boolean;
  reason: 'daily'|'weekly'|'monthly'|'format'|'open_slots'|'outgoing'|'tournament'|null;
  retryAt: string|null;
  player: 'self'|'opponent'|null;
}>>}> {
  const query = new URLSearchParams({ opponent_user_id: opponentUserId });
  return apiFetch(`/duel/amateur/challenge/availability?${query.toString()}`);
}

export function acceptAmateurDuel(matchId: string): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/accept`, {
      method: 'POST',
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function cancelAmateurDuel(matchId: string): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/cancel`, {
      method: 'POST',
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function declineAmateurDuel(matchId: string): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/decline`, {
      method: 'POST',
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function readyAmateurDuel(
  matchId: string,
  loadout: AmateurDuelLoadoutSelection,
): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/ready`, {
      method: 'POST',
      body: JSON.stringify({ loadout }),
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function confirmTournamentDuelLoadout(
  matchId: string,
  loadout: AmateurDuelLoadoutSelection,
): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(
      `/duel/amateur/matches/${matchId}/tournament-loadout`,
      { method: 'POST', body: JSON.stringify({ loadout }) },
    ).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function joinAmateurMatchmaking(
  duelKinds: AmateurDuelKind[],
  marathonWindows: Array<4000 | 7000> = [7000],
): Promise<{ ticket?: AmateurDuelMatchmakingTicket; match?: AmateurDuelMatch }> {
  return amateurMutation(
    apiFetch<{ ticket?: AmateurDuelMatchmakingTicket; match?: AmateurDuelMatch }>(
      '/duel/amateur/matchmaking/join',
      {
        method: 'POST',
        body: JSON.stringify({ duel_kinds: duelKinds, ...(duelKinds.includes('marathon') ? {marathon_windows_ms:marathonWindows} : {}) }),
      },
    ).then((res) => (res.match ? { ...res, match: stampMatch(res.match) } : res)),
  );
}

export function leaveAmateurMatchmaking(templateId?: string): Promise<{ ok: true }> {
  return amateurMutation(
    apiFetch<{ ok: true }>('/duel/amateur/matchmaking/leave', {
      method: 'POST',
      body: JSON.stringify(templateId ? { template_id: templateId } : {}),
    }),
  );
}

export function startAmateurDuelPeriod(
  matchId: string,
  loadout?: AmateurDuelLoadoutSelection,
  options?: GameRequestOptions,
): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/period/start`, {
      method: 'POST',
      ...(loadout ? { body: JSON.stringify({ loadout }) } : {}),
      ...(options?.signal === undefined ? {} : { signal: options.signal }),
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function updateAmateurDuelLoadout(
  matchId: string,
  loadout: Pick<AmateurDuelLoadoutSelection, 'stick'> | BreakGearChange,
): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/loadout`, {
      method: 'PATCH',
      body: JSON.stringify({ loadout }),
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function submitAmateurDuelShot(
  matchId: string,
  body: SubmitAmateurDuelShotRequest,
  options?: GameRequestOptions,
): Promise<SubmitAmateurDuelShotResponse> {
  return amateurMutation(
    apiFetch<SubmitAmateurDuelShotResponse>(`/duel/amateur/matches/${matchId}/shot`, {
      method: 'POST',
      body: JSON.stringify(body),
      ...(options?.signal === undefined ? {} : { signal: options.signal }),
    }),
  );
}

export function finishAmateurDuelPeriod(matchId: string): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/period/finish`, { method: 'POST' }).then((res) => ({ match: stampMatch(res.match) })));
}

export function settleAmateurDuel(matchId: string): Promise<{ match: AmateurDuelMatchState }> {
  return amateurMutation(
    apiFetch<{ match: AmateurDuelMatchState }>(`/duel/amateur/matches/${matchId}/settle`, {
      method: 'POST',
    }).then((res) => ({ match: stampMatch(res.match) })),
  );
}

export function fetchAmateurRating(
  seasonKey?: string,
  scope?: 'overall' | AmateurDuelKind,
): Promise<AmateurDuelRatingResponse> {
  const params = new URLSearchParams();
  if (seasonKey) params.set('season_key', seasonKey);
  if (scope) params.set('scope', scope);
  const query = params.toString();
  return apiFetch<AmateurDuelRatingResponse>(`/duel/amateur/rating${query ? `?${query}` : ''}`);
}

export function fetchPendingMonthlyRatingCongratulations(options?: {
  signal?: AbortSignal;
}): Promise<PendingMonthlyRatingCongratulationsResponse> {
  return apiFetch<PendingMonthlyRatingCongratulationsResponse>(
    '/duel/amateur/rating/congratulations/pending',
    options?.signal === undefined ? undefined : { signal: options.signal },
  );
}

export function acknowledgeMonthlyRatingCongratulation(id: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/duel/amateur/rating/congratulations/${id}/read`, {
    method: 'POST',
  });
}

export function fetchAmateurHistoryCalendar(
  monthKey?: string,
): Promise<AmateurDuelHistoryCalendarResponse> {
  const params = new URLSearchParams();
  if (monthKey) params.set('month_key', monthKey);
  const query = params.toString();
  return apiFetch<AmateurDuelHistoryCalendarResponse>(
    `/duel/amateur/history/calendar${query ? `?${query}` : ''}`,
  );
}

export async function challengeAmateurFight(matchId:string,requestId:string):Promise<{match:AmateurDuelMatchState}> {
 const response=await apiFetch<{match:AmateurDuelMatchState}>(`/duel/amateur/matches/${matchId}/fight/challenge`,{method:'POST',body:JSON.stringify({requestId})});
 return {match:stampMatch(response.match)};
}
export async function respondAmateurFight(matchId:string,fightId:string,decision:'accept'|'decline',requestId:string):Promise<{match:AmateurDuelMatchState}> {
 const response=await apiFetch<{match:AmateurDuelMatchState}>(`/duel/amateur/matches/${matchId}/fight/respond`,{method:'POST',body:JSON.stringify({fightId,decision,requestId})});
 return {match:stampMatch(response.match)};
}
