import type { CompletionComparisonData } from '../components/CompletionComparison.js';
import { apiFetch } from './apiFetch.js';
import type { GameplayLockDTO } from './gameplayLock.js';
import type { GameRequestOptions } from './requestTimeout.js';
import type { EquipmentPatch } from './inventory.js';
import type { ClassicSkater, DailyPeriodSpeedPreset } from '@hockey/game-core';

export type DailyState = 'idle' | 'period_active' | 'break_active' | 'closed';

export type ShotResultType = 'goal' | 'save' | 'miss';

export type PeriodClosedReason = 'quota' | 'timeout' | 'day_end';

export interface PeriodLogEntry {
  period_number: number;
  shots_taken: number;
  goals: number;
  closed_reason: PeriodClosedReason;
  duration_ms: number;
  ended_at: string;
}

export interface DailyGameStats {
  day_date: string;
  total_shots: number;
  total_goals: number;
  total_duration_ms: number;
  periods: PeriodLogEntry[];
}

export interface DailyHistorySummary {
  possible_games: number;
  played_games: number;
  completed_games: number;
  total_shots: number;
  total_goals: number;
}

export interface DailyHistoryResponse {
  games: DailyGameStats[];
  hasMore: boolean;
  nextOffset: number | null;
  summary: DailyHistorySummary;
}

export interface DailyStateResponse {
  aim?: number;
  career?: ClassicSkater & { gearVersion?:number; flightRemainingMs?:number; amateur: boolean; sceneMs:number; skaterMs:number; pauseStart?:string; pauseEnd?:string; gainedUnits?: number[]; gainedLevels?: number[]; stick?: {remaining:number; capacity:number} | null };
  completion_comparison?: CompletionComparisonData | null;
  completion_reward?: { stars: number; experience: number } | null;
  state: DailyState;
  current_period: number; // 0..3
  current_period_shots: number;
  current_period_goals: number;
  daily_total_shots: number;
  daily_total_goals: number;
  lifetime_total_shots: number;
  lifetime_total_goals: number;
  amateur_unlock_goals_required?: number;
  amateur_qualifying_goals?: number;
  period_started_at: string | null;
  period_ends_at: string | null; // ISO ts
  break_ends_at: string | null;
  day_date: string | null; // YYYY-MM-DD
  next_day_starts_at: string;
  server_now: string;
  received_at_performance_ms?: number;
  daily_seed: string | null;
  goalie_id: string;
  shots_per_period: number;
  total_periods: number;
  period_speed_presets: DailyPeriodSpeedPreset[];
  recent_periods: PeriodLogEntry[];
  previous_game: DailyGameStats | null;
  training_cooldown_ends_at: string | null;
  gameplay_lock?: GameplayLockDTO | null;
}

export interface ShotInputPayload {
  tapTime: number;
  /** Continuous period time; tapTime remains the paused scene time. */
  periodTapTime?: number;
  resultPauseMs?: number;
  shooterTapTime?: number;
  puckSpeedPerMs?: number;
  shooterFrequency?: number;
  goalieFrequency?: number;
  goalFrequency?: number;
}

export interface SubmitShotRequest {
  shot_index: number;
  input: ShotInputPayload;
  claimed_result: ShotResultType;
}

export interface SubmitShotResponse {
  server_result: ShotResultType;
  state: DailyStateResponse;
}

function stampDailyState(state: DailyStateResponse): DailyStateResponse {
  return {
    ...state,
    received_at_performance_ms: performance.now(),
  };
}

export function fetchDailyState(options?: GameRequestOptions): Promise<DailyStateResponse> {
  return apiFetch<DailyStateResponse>('/duel/daily/state', {
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then(stampDailyState);
}

export function fetchDailyHistory(limit = 20, offset = 0): Promise<DailyHistoryResponse> {
  return apiFetch<DailyHistoryResponse>(`/duel/daily/history?limit=${limit}&offset=${offset}`);
}

export function startDailyPeriod(options?: GameRequestOptions & {gear?: EquipmentPatch}): Promise<DailyStateResponse> {
  return apiFetch<DailyStateResponse>('/duel/daily/period/start', {
    method: 'POST',
    ...(options?.gear ? {body:JSON.stringify({gear:options.gear})} : {}),
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then(stampDailyState);
}

export function submitDailyShot(
  body: SubmitShotRequest,
  options?: GameRequestOptions,
): Promise<SubmitShotResponse> {
  return apiFetch<SubmitShotResponse>('/duel/daily/shot', {
    method: 'POST',
    body: JSON.stringify(body),
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then((res) => ({ ...res, state: stampDailyState(res.state) }));
}
