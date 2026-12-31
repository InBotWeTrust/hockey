import type { EquipmentPatch } from './inventory.js';
import type { CompletionComparisonData } from '../components/CompletionComparison.js';
import { apiFetch } from './apiFetch.js';
import type { GameplayLockDTO } from './gameplayLock.js';
import type { GameRequestOptions } from './requestTimeout.js';
import type { ShotInputPayload, ShotResultType } from './duel.js';
import type { ClassicTeam,ClassicSkater,DailyPeriodSpeedPreset } from '@hockey/game-core';

export type TrainingState = 'idle' | 'active' | 'closed';

export interface TrainingStateResponse {
  preparation?: { player: number; goalie: number | null; playerRewards?: number[]; goalieRewards?: number[]; skillUnits?: number[] };
  career?:{gearVersion?:number;aim?:number;amateur:boolean;skater:ClassicSkater;team:ClassicTeam|null;ownGoalie:boolean;activeMs:number;gainedUnits?:number[];gainedLevels?:number[]};
  completion_comparison?: CompletionComparisonData | null;
  completion_reward?: { stars: number; experience: number } | null;
  state: TrainingState;
  selected_period: number | null;
  shots_taken: number;
  goals: number;
  shots_limit: number;
  day_date: string;
  next_day_starts_at: string;
  training_seed: string | null;
  started_at: string | null;
  server_now: string;
  received_at_performance_ms?: number;
  goalie_id: string;
  period_speed_presets: DailyPeriodSpeedPreset[];
  tournament_day_locked: boolean;
  gameplay_lock?: GameplayLockDTO | null;
  tournament_day_starts_at: string | null;
}

export interface StartTrainingRequest {
  gear?: EquipmentPatch;
  goalie?:'own'|'guest';
  period_number: number;
}

export interface SubmitTrainingShotRequest {
  training_seed?: string;
  shot_index: number;
  input: ShotInputPayload;
  claimed_result: ShotResultType;
}

export interface SubmitTrainingShotResponse {
  server_result: ShotResultType;
  state: TrainingStateResponse;
}

export interface TrainingHistorySession {
  day_date: string;
  selected_period: number;
  shots_limit: number;
  total_shots: number;
  total_goals: number;
  completed: boolean;
}

export interface TrainingHistorySummary {
  played_trainings: number;
  completed_trainings: number;
  total_shots: number;
  total_goals: number;
}

export interface TrainingHistoryResponse {
  sessions: TrainingHistorySession[];
  hasMore: boolean;
  nextOffset: number | null;
  summary: TrainingHistorySummary;
}

export type GoalieHistorySession = Omit<TrainingHistorySession, 'selected_period' | 'total_goals'> & {
  skill: 'speed' | 'defense' | 'endurance';
  total_saves: number;
};

export interface GoalieHistoryResponse {
  sessions: GoalieHistorySession[];
  hasMore: boolean;
  nextOffset: number | null;
  summary: Omit<TrainingHistorySummary, 'total_goals'> & { total_saves: number };
}

export function fetchGoalieHistory(limit = 20, offset = 0): Promise<GoalieHistoryResponse> {
  return apiFetch<GoalieHistoryResponse>(
    `/duel/training/history?athlete=goalie&limit=${limit}&offset=${offset}`,
  );
}

function stampTrainingState(state: TrainingStateResponse): TrainingStateResponse {
  return {
    ...state,
    received_at_performance_ms: performance.now(),
  };
}

export function fetchTrainingState(options?: GameRequestOptions): Promise<TrainingStateResponse> {
  return apiFetch<TrainingStateResponse>('/duel/training/state', {
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then(stampTrainingState);
}

export function fetchTrainingHistory(limit = 20, offset = 0): Promise<TrainingHistoryResponse> {
  return apiFetch<TrainingHistoryResponse>(
    `/duel/training/history?limit=${limit}&offset=${offset}`,
  );
}

export function startTraining(body: StartTrainingRequest): Promise<TrainingStateResponse> {
  return apiFetch<TrainingStateResponse>('/duel/training/start', {
    method: 'POST',
    body: JSON.stringify(body),
  }).then(stampTrainingState);
}

export function updateTrainingPresence(seed: string, active: boolean) {
  return apiFetch('/duel/training/presence', {
    method: 'POST',
    body: JSON.stringify({ training_seed: seed, active }),
  });
}

export function submitTrainingShot(
  body: SubmitTrainingShotRequest,
  options?: GameRequestOptions,
): Promise<SubmitTrainingShotResponse> {
  return apiFetch<SubmitTrainingShotResponse>('/duel/training/shot', {
    method: 'POST',
    body: JSON.stringify(body),
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  }).then((res) => ({ ...res, state: stampTrainingState(res.state) }));
}
