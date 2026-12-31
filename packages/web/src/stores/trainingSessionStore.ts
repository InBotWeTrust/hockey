import type { EquipmentPatch } from '../api/inventory.js';
import { create } from 'zustand';
import {
  fetchTrainingState,
  startTraining,
  submitTrainingShot,
  type TrainingStateResponse,
} from '../api/training.js';
import {
  isDefinitiveGameRequestError,
  withGameRequestReconciliation,
} from '../api/requestTimeout.js';
import type { ShotInputPayload, ShotResultType } from '../api/duel.js';

interface TrainingSessionStoreState {
  data: TrainingStateResponse | null;
  loading: boolean;
  error: string | null;
  inFlight: boolean;
  refresh: () => Promise<void>;
  start: (periodNumber: number,goalie?:'own'|'guest',gear?:EquipmentPatch) => Promise<TrainingStateResponse | null>;
  applyState: (next: TrainingStateResponse) => void;
  optimisticAddShot: (claimed: ShotResultType) => void;
  submitShot: (args: {
    shotIndex: number;
    input: ShotInputPayload;
    claimedResult: ShotResultType;
  }) => Promise<{
    serverResult: ShotResultType;
    state: TrainingStateResponse;
    isCurrent: () => boolean;
  } | null>;
}

// Background reads cannot replace the snapshot that owns a pending shot.
const pendingShots = new WeakSet<TrainingStateResponse>();
let refreshVersion = 0;

export const useTrainingSessionStore = create<TrainingSessionStoreState>()((set, get) => ({
  data: null,
  loading: false,
  error: null,
  inFlight: false,

  refresh: async () => {
    const before = get().data;
    if (get().inFlight || (before !== null && pendingShots.has(before))) return;
    const version = ++refreshVersion;
    set({ loading: true, error: null });
    const requestedState = get().data;
    try {
      const data = await fetchTrainingState();
      if (version !== refreshVersion) return;
      if (
        get().data !== requestedState ||
        get().inFlight ||
        (requestedState !== null && pendingShots.has(requestedState))
      ) {
        set({ loading: false });
        return;
      }
      set({ data, loading: false, error: null });
    } catch (err) {
      if (version !== refreshVersion) return;
      if (
        get().data !== requestedState ||
        get().inFlight ||
        (requestedState !== null && pendingShots.has(requestedState))
      ) {
        set({ loading: false });
        return;
      }
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'failed to load training',
      });
    }
  },

  start: async (periodNumber,goalie,gear) => {
    if (get().inFlight) return null;
    set({ inFlight: true, error: null });
    try {
      const data = await startTraining({ period_number: periodNumber,...(goalie?{goalie}:{}),...(gear?{gear}:{}) });
      set({ data, inFlight: false, error: null });
      return data;
    } catch (err) {
      const startError = err instanceof Error ? err.message : 'failed to start training';
      try {
        const data = await fetchTrainingState();
        const resolved =
          data.gameplay_lock?.blocked === true ||
          (!goalie && data.state === 'active' && data.selected_period === periodNumber);
        set({ data, inFlight: false, error: resolved ? null : startError });
      } catch {
        set({
          inFlight: false,
          error: startError,
        });
      }
      return null;
    }
  },

  applyState: (next) => set({ data: next, error: null }),

  optimisticAddShot: (claimed) => {
    const cur = get().data;
    if (!cur || cur.state !== 'active') return;
    set({
      data: {
        ...cur,
        shots_taken: cur.shots_taken + 1,
        goals: cur.goals + (claimed === 'goal' ? 1 : 0),
      },
    });
  },

  submitShot: async ({ shotIndex, input, claimedResult }) => {
    const submittedState = get().data;
    if (submittedState !== null && pendingShots.has(submittedState)) return null;
    if (submittedState !== null) pendingShots.add(submittedState);
    try {
      const outcome = await withGameRequestReconciliation({
        request: (signal) =>
          submitTrainingShot(
            {
              ...(submittedState?.career && submittedState.training_seed
                ? { training_seed: submittedState.training_seed } : {}),
              shot_index: shotIndex,
              input,
              claimed_result: claimedResult,
            },
            { signal },
          ),
        reconcile: (signal) => fetchTrainingState({ signal }),
        isReconciled: (state) => state.state !== 'active' || state.shots_taken >= shotIndex,
        isRequestErrorDefinitive: isDefinitiveGameRequestError,
      });
      if (outcome.kind === 'unreconciled') {
        if (get().data === submittedState) {
          set({
            data: outcome.value,
            error: outcome.error instanceof Error ? outcome.error.message : 'training shot failed',
          });
        }
        return null;
      }
      const res =
        outcome.kind === 'request'
          ? outcome.value
          : { server_result: claimedResult, state: outcome.value };
      if (get().data !== submittedState) return null;
      set({ error: null });
      return {
        serverResult: res.server_result,
        state: res.state,
        isCurrent: () => get().data === submittedState,
      };
    } catch (err) {
      if (
        submittedState &&
        get().data === submittedState &&
        submittedState.state === 'active' &&
        submittedState.shots_taken === shotIndex
      ) {
        set({
          data: {
            ...submittedState,
            shots_taken: Math.max(0, submittedState.shots_taken - 1),
            goals: Math.max(0, submittedState.goals - (claimedResult === 'goal' ? 1 : 0)),
          },
          error: err instanceof Error ? err.message : 'training shot failed',
        });
      } else if (get().data === submittedState) {
        set({ error: err instanceof Error ? err.message : 'training shot failed' });
      }
      return null;
    } finally {
      if (submittedState !== null) pendingShots.delete(submittedState);
    }
  },
}));
