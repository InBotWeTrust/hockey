import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AmateurDuelMatchState } from '../api/amateurDuel.js';
import {
  fetchAmateurMatch,
  updateAmateurDuelLoadout,
  readyAmateurDuel,
  startAmateurDuelPeriod,
  submitAmateurDuelShot,
} from '../api/amateurDuel.js';
import type { DailyStateResponse } from '../api/duel.js';
import { fetchDailyState, startDailyPeriod, submitDailyShot } from '../api/duel.js';
import type { TrainingStateResponse } from '../api/training.js';
import { fetchTrainingState, startTraining, submitTrainingShot } from '../api/training.js';
import { useAmateurDuelStore } from './amateurDuelStore.js';
import { useDailyStore } from './dailyStore.js';
import { useTrainingSessionStore } from './trainingSessionStore.js';
import { ApiError } from '../api/apiFetch.js';

vi.mock('../api/duel.js', () => ({
  fetchDailyState: vi.fn(),
  startDailyPeriod: vi.fn(),
  submitDailyShot: vi.fn(),
}));

vi.mock('../api/training.js', () => ({
  fetchTrainingState: vi.fn(),
  startTraining: vi.fn(),
  submitTrainingShot: vi.fn(),
}));

vi.mock('../api/amateurDuel.js', () => ({
  fetchAmateurMatch: vi.fn(),
  readyAmateurDuel: vi.fn(),
  startAmateurDuelPeriod: vi.fn(),
  submitAmateurDuelShot: vi.fn(),
  updateAmateurDuelLoadout: vi.fn(),
}));

const dailyState = {
  state: 'period_active',
  current_period: 1,
} as unknown as DailyStateResponse;

const trainingState = {
  state: 'active',
  selected_period: 1,
} as unknown as TrainingStateResponse;

const amateurDuelState = {
  id: 'match-1',
  status: 'active',
} as unknown as AmateurDuelMatchState;

function neverSettles<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe('game session stores', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useDailyStore.setState({
      data: null,
      deferredState: null,
      loading: false,
      error: null,
      inFlight: false,
      needsReconcile: false,
    });
    useTrainingSessionStore.setState({
      data: null,
      loading: false,
      error: null,
      inFlight: false,
    });
    useAmateurDuelStore.setState({
      match: null,
      loading: false,
      error: null,
      inFlight: false,
    });
  });

  it('clears a stale daily error when applying fresh state', () => {
    useDailyStore.setState({ data: null, deferredState: null, error: 'internal error' });

    useDailyStore.getState().applyState(dailyState);

    expect(useDailyStore.getState().error).toBeNull();
  });

  it('clears a stale training error when applying fresh state', () => {
    useTrainingSessionStore.setState({ data: null, error: 'internal error' });

    useTrainingSessionStore.getState().applyState(trainingState);

    expect(useTrainingSessionStore.getState().error).toBeNull();
  });

  it('applies an authoritative gameplay lock after a failed training start', async () => {
    const locked = {
      ...trainingState,
      gameplay_lock: {
        blocked: true,
        reason: 'active_classic' as const,
        ends_at: null,
        tournament_starts_at: null,
      },
    };
    useTrainingSessionStore.setState({ data: { ...trainingState, gameplay_lock: null } });
    vi.mocked(startTraining).mockRejectedValueOnce(new ApiError(409, 'conflict', 'Game locked'));
    vi.mocked(fetchTrainingState).mockResolvedValueOnce(locked);
    expect(await useTrainingSessionStore.getState().start(1)).toBeNull();
    expect(useTrainingSessionStore.getState()).toMatchObject({
      data: locked,
      inFlight: false,
      error: null,
    });
  });

  it('keeps the original training start error when the recovery read also fails', async () => {
    useTrainingSessionStore.setState({ data: trainingState });
    vi.mocked(startTraining).mockRejectedValueOnce(new Error('Start unavailable'));
    vi.mocked(fetchTrainingState).mockRejectedValueOnce(new Error('Recovery unavailable'));
    expect(await useTrainingSessionStore.getState().start(1)).toBeNull();
    expect(useTrainingSessionStore.getState()).toMatchObject({
      data: trainingState,
      inFlight: false,
      error: 'Start unavailable',
    });
  });

  it.each([
    new TypeError('Network unavailable'),
    new ApiError(503, 'service_unavailable', 'Start unavailable'),
  ])(
    'retains the original start error after a successful unlocked idle read: %s',
    async (error) => {
      const idle = {
        ...trainingState,
        state: 'idle' as const,
        selected_period: null,
        gameplay_lock: null,
      };
      useTrainingSessionStore.setState({ data: idle });
      vi.mocked(startTraining).mockRejectedValueOnce(error);
      vi.mocked(fetchTrainingState).mockResolvedValueOnce(idle);

      expect(await useTrainingSessionStore.getState().start(1)).toBeNull();
      expect(useTrainingSessionStore.getState()).toMatchObject({
        data: idle,
        inFlight: false,
        error: error.message,
      });
    },
  );

  it('clears a failed start error when the read confirms the requested training period is active', async () => {
    const active = { ...trainingState, gameplay_lock: null };
    vi.mocked(startTraining).mockRejectedValueOnce(new TypeError('Response lost'));
    vi.mocked(fetchTrainingState).mockResolvedValueOnce(active);
    await useTrainingSessionStore.getState().start(1);
    expect(useTrainingSessionStore.getState()).toMatchObject({
      data: active,
      inFlight: false,
      error: null,
    });
  });

  it('clears a stale amateur duel error when applying fresh state', () => {
    useAmateurDuelStore.setState({ match: null, error: 'internal error' });

    useAmateurDuelStore.getState().applyState(amateurDuelState);

    expect(useAmateurDuelStore.getState().error).toBeNull();
  });

  it.each([true,false])('releases the break gear lock after leaving the duel (success=%s)', async ok => {
    useAmateurDuelStore.setState({match:amateurDuelState});
    const other = {...amateurDuelState,id:'match-2'};
    vi.mocked(updateAmateurDuelLoadout).mockImplementationOnce(async () => {
      if (!ok) throw new Error('expired');
      return {match:amateurDuelState};
    });
    const pending = useAmateurDuelStore.getState().updateLoadout({
      slot:'goalie_protection',id:null,period:1,opponentPeriod:1,
    });
    useAmateurDuelStore.setState({match:other});
    await pending;
    expect(useAmateurDuelStore.getState()).toMatchObject({match:other,inFlight:false,error:null});
  });

  it('does not replace a newer duel state with a late polling response', async () => {
    const playing = {
      ...amateurDuelState,
      me: { state: 'period_active' },
    } as AmateurDuelMatchState;
    const completed = {
      ...playing,
      status: 'settled' as const,
      me: { ...playing.me, state: 'completed' as const },
    } as AmateurDuelMatchState;
    let resolveRefresh: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(fetchAmateurMatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    useAmateurDuelStore.setState({ match: playing });

    const refresh = useAmateurDuelStore.getState().refresh();
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));
    useAmateurDuelStore.getState().applyState(completed);
    resolveRefresh?.({ match: playing });
    await refresh;

    expect(useAmateurDuelStore.getState().match).toBe(completed);
  });

  it('applies live opponent progress from a late poll without rolling back my newer shot', async () => {
    const playing = {
      ...amateurDuelState,
      me: {
        state: 'period_active' as const,
        current_period_shots: 4,
        shots_taken: 4,
        goals: 2,
      },
      opponent: {
        state: 'period_active' as const,
        current_period_shots: 3,
        shots_taken: 3,
        goals: 1,
        period_ends_at: '2026-09-15T12:10:00.000Z',
      },
    } as AmateurDuelMatchState;
    const afterMyShot = {
      ...playing,
      current_period_shots: 5,
      me: {
        ...playing.me,
        current_period_shots: 5,
        shots_taken: 5,
        goals: 3,
      },
    } as AmateurDuelMatchState;
    const polled = {
      ...playing,
      opponent: {
        ...playing.opponent,
        current_period_shots: 7,
        shots_taken: 7,
        goals: 4,
        period_ends_at: '2026-09-15T12:12:00.000Z',
      },
    } as AmateurDuelMatchState;
    let resolveRefresh: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(fetchAmateurMatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    useAmateurDuelStore.setState({ match: playing });

    const refresh = useAmateurDuelStore.getState().refresh();
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));
    useAmateurDuelStore.getState().applyState(afterMyShot);
    resolveRefresh?.({ match: polled });
    await refresh;

    expect(useAmateurDuelStore.getState()).toMatchObject({
      loading: false,
      match: {
        current_period_shots: 5,
        me: { current_period_shots: 5, shots_taken: 5, goals: 3 },
        opponent: {
          current_period_shots: 7,
          shots_taken: 7,
          goals: 4,
          period_ends_at: '2026-09-15T12:12:00.000Z',
        },
      },
    });
  });

  it('does not roll back newer opponent progress with an older overlapping poll', async () => {
    const playing = {
      ...amateurDuelState,
      me: { state: 'period_active' as const, current_period_shots: 4, shots_taken: 4 },
      opponent: {
        state: 'period_active' as const,
        current_period: 1,
        current_period_shots: 6,
        shots_taken: 6,
      },
    } as AmateurDuelMatchState;
    const newerOpponent = {
      ...playing,
      opponent: {
        ...playing.opponent,
        current_period_shots: 8,
        shots_taken: 8,
      },
    } as AmateurDuelMatchState;
    const olderPoll = {
      ...playing,
      opponent: {
        ...playing.opponent,
        current_period_shots: 7,
        shots_taken: 7,
      },
    } as AmateurDuelMatchState;
    let resolveRefresh: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(fetchAmateurMatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    useAmateurDuelStore.setState({ match: playing });

    const refresh = useAmateurDuelStore.getState().refresh();
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));
    useAmateurDuelStore.getState().applyState(newerOpponent);
    resolveRefresh?.({ match: olderPoll });
    await refresh;

    expect(useAmateurDuelStore.getState().match?.opponent).toMatchObject({
      current_period_shots: 8,
      shots_taken: 8,
    });
  });

  it('keeps live opponent progress when duel polls finish out of order during local shots', async () => {
    const initial = {
      ...amateurDuelState,
      current_period_shots: 0,
      current_period_goals: 0,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 0,
        current_period_goals: 0,
        shots_taken: 0,
        goals: 0,
      },
      opponent: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 2,
        current_period_goals: 0,
        shots_taken: 2,
        goals: 0,
      },
      opponent_recent_periods: [],
    } as unknown as AmateurDuelMatchState;
    const olderOpponentProgress = {
      ...initial,
      opponent: {
        ...initial.opponent,
        current_period_shots: 3,
        current_period_goals: 1,
        shots_taken: 3,
        goals: 1,
      },
    };
    const newerOpponentProgress = {
      ...initial,
      opponent: {
        ...initial.opponent,
        current_period_shots: 7,
        current_period_goals: 4,
        shots_taken: 7,
        goals: 4,
      },
    };
    const pendingPolls: Array<(value: { match: AmateurDuelMatchState }) => void> = [];
    vi.mocked(fetchAmateurMatch).mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingPolls.push(resolve);
        }),
    );
    useAmateurDuelStore.setState({ match: initial });

    // Explicit loads can still race; periodic refreshes are now coalesced.
    const olderPoll = useAmateurDuelStore.getState().load(initial.id, { reconcilePolling: true });
    const newerPoll = useAmateurDuelStore.getState().load(initial.id, { reconcilePolling: true });
    useAmateurDuelStore.getState().optimisticAddShot('goal');
    pendingPolls[1]?.({ match: newerOpponentProgress });
    await newerPoll;

    expect(useAmateurDuelStore.getState().match).toMatchObject({
      current_period_shots: 1,
      current_period_goals: 1,
      opponent: { current_period_shots: 7, current_period_goals: 4, goals: 4 },
    });

    pendingPolls[0]?.({ match: olderOpponentProgress });
    await olderPoll;
    expect(useAmateurDuelStore.getState().match).toMatchObject({
      current_period_shots: 1,
      current_period_goals: 1,
      opponent: { current_period_shots: 7, current_period_goals: 4, goals: 4 },
    });
  });

  it('does not roll the active duel back to the previous shot from a stale poll', async () => {
    const optimistic = {
      ...amateurDuelState,
      current_period_shots: 3,
      current_period_goals: 2,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 3,
        current_period_goals: 2,
        shots_taken: 3,
        goals: 2,
      },
      opponent: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 2,
        current_period_goals: 0,
        shots_taken: 2,
        goals: 0,
      },
      opponent_recent_periods: [],
    } as unknown as AmateurDuelMatchState;
    const staleOwnShot = {
      ...optimistic,
      current_period_shots: 2,
      current_period_goals: 1,
      me: {
        ...optimistic.me,
        current_period_shots: 2,
        current_period_goals: 1,
        shots_taken: 2,
        goals: 1,
      },
      opponent: {
        ...optimistic.opponent,
        current_period_shots: 5,
        current_period_goals: 2,
        shots_taken: 5,
        goals: 2,
      },
    };
    vi.mocked(fetchAmateurMatch).mockResolvedValueOnce({ match: staleOwnShot });
    useAmateurDuelStore.setState({ match: optimistic });

    await useAmateurDuelStore.getState().refresh();

    expect(useAmateurDuelStore.getState().match).toMatchObject({
      current_period_shots: 3,
      current_period_goals: 2,
      me: { shots_taken: 3, goals: 2 },
      opponent: { current_period_shots: 5, current_period_goals: 2, goals: 2 },
    });
  });

  it('applies an authoritative post-break state after a delayed local snapshot changed identity', async () => {
    const breakState = {
      ...amateurDuelState,
      status: 'active',
      break_ends_at: '2026-09-19T12:00:00.000Z',
      me: {
        state: 'break_active',
        current_period: 1,
        current_period_shots: 30,
        current_period_goals: 14,
        shots_taken: 30,
        goals: 14,
      },
      opponent: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 20,
        current_period_goals: 8,
        shots_taken: 20,
        goals: 8,
      },
      opponent_recent_periods: [],
    } as unknown as AmateurDuelMatchState;
    const delayedBreakSnapshot = {
      ...breakState,
      server_now: '2026-09-19T12:00:00.100Z',
    };
    const postBreakState = {
      ...breakState,
      server_now: '2026-09-19T12:00:01.000Z',
      break_ends_at: null,
      me: { ...breakState.me, state: 'accepted' as const },
    };
    let resolveRefresh: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(fetchAmateurMatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    useAmateurDuelStore.setState({ match: breakState });

    const refresh = useAmateurDuelStore.getState().refresh();
    useAmateurDuelStore.getState().applyState(delayedBreakSnapshot);
    resolveRefresh?.({ match: postBreakState });
    await refresh;

    expect(useAmateurDuelStore.getState().match).toMatchObject({
      break_ends_at: null,
      me: { state: 'accepted', current_period: 1 },
    });
  });

  it('does not start a second daily period request while one is already in flight', async () => {
    useDailyStore.setState({ inFlight: true });

    const result = await useDailyStore.getState().startPeriod();

    expect(result).toBeNull();
    expect(startDailyPeriod).not.toHaveBeenCalled();
  });

  it('refreshes daily state when starting a period fails because the client is stale', async () => {
    const staleIdleState = {
      state: 'idle',
      current_period: 0,
    } as unknown as DailyStateResponse;
    const activeState = {
      state: 'period_active',
      current_period: 1,
    } as unknown as DailyStateResponse;
    vi.mocked(startDailyPeriod).mockRejectedValueOnce(new Error('already active'));
    vi.mocked(fetchDailyState).mockResolvedValueOnce(activeState);
    useDailyStore.setState({ data: staleIdleState, error: null });

    const result = await useDailyStore.getState().startPeriod();

    expect(result).toBe(activeState);
    expect(fetchDailyState).toHaveBeenCalledTimes(1);
    expect(useDailyStore.getState().data).toBe(activeState);
    expect(useDailyStore.getState().error).toBeNull();
    expect(useDailyStore.getState().inFlight).toBe(false);
  });

  it('recovers a daily period that starts while the start response is stalled', async () => {
    vi.useFakeTimers();
    const idleState = {
      state: 'idle',
      current_period: 0,
    } as unknown as DailyStateResponse;
    const activeState = {
      state: 'period_active',
      current_period: 1,
    } as unknown as DailyStateResponse;
    vi.mocked(startDailyPeriod).mockImplementation(() => neverSettles());
    vi.mocked(fetchDailyState).mockResolvedValueOnce(activeState);
    useDailyStore.setState({ data: idleState, error: null });

    let result: DailyStateResponse | null | undefined;
    void useDailyStore
      .getState()
      .startPeriod()
      .then((value) => {
        result = value;
      });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(fetchDailyState).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
    expect(result).toBe(activeState);
    expect(useDailyStore.getState().data).toBe(activeState);
    expect(useDailyStore.getState().inFlight).toBe(false);
  });

  it('releases the daily start lock when a concurrent refresh wins', async () => {
    const idle = { state: 'idle', current_period: 0 } as DailyStateResponse;
    const refreshed = { state: 'period_active', current_period: 1 } as DailyStateResponse;
    let resolveStart: ((value: DailyStateResponse) => void) | undefined;
    vi.mocked(startDailyPeriod).mockImplementation(
      () => new Promise((resolve) => (resolveStart = resolve)),
    );
    useDailyStore.setState({ data: idle });

    const start = useDailyStore.getState().startPeriod();
    useDailyStore.setState({ data: refreshed });
    resolveStart?.(refreshed);
    await start;

    expect(useDailyStore.getState().data).toBe(refreshed);
    expect(useDailyStore.getState().inFlight).toBe(false);
  });

  it('rolls back an optimistic final daily shot to the latest server state after submit fails', async () => {
    const staleActiveState = {
      state: 'period_active',
      current_period: 1,
      current_period_shots: 29,
      current_period_goals: 10,
      daily_total_shots: 29,
      daily_total_goals: 10,
      shots_per_period: 30,
      total_periods: 3,
      day_date: '2026-04-25',
    } as DailyStateResponse;
    const optimisticFinalState = {
      ...staleActiveState,
      current_period_shots: 30,
      current_period_goals: 11,
      daily_total_shots: 30,
      daily_total_goals: 11,
    };
    vi.mocked(submitDailyShot).mockRejectedValueOnce(
      new ApiError(409, 'daily_shot_index_mismatch', 'internal error'),
    );
    vi.mocked(fetchDailyState).mockResolvedValueOnce(staleActiveState);
    useDailyStore.setState({ data: optimisticFinalState, error: null });

    const result = await useDailyStore.getState().submitShot({
      shotIndex: 30,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });

    expect(result).toBeNull();
    expect(useDailyStore.getState().data?.current_period_shots).toBe(29);
    expect(useDailyStore.getState().data?.daily_total_shots).toBe(29);
    expect(useDailyStore.getState().error).toBe('internal error');
  });

  it('recovers the authoritative daily state when the final-shot request stalls', async () => {
    vi.useFakeTimers();
    const optimisticFinalState = {
      state: 'period_active',
      current_period: 3,
      current_period_shots: 30,
      current_period_goals: 18,
      daily_total_shots: 90,
      daily_total_goals: 54,
      shots_per_period: 30,
      total_periods: 3,
      day_date: '2026-04-25',
    } as DailyStateResponse;
    const completedState = {
      ...optimisticFinalState,
      state: 'closed' as const,
      current_period_shots: 0,
      current_period_goals: 0,
    };
    vi.mocked(submitDailyShot).mockImplementation(
      (_body, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason));
        }),
    );
    vi.mocked(fetchDailyState).mockResolvedValueOnce(completedState);
    useDailyStore.setState({ data: optimisticFinalState, error: null });

    let settled = false;
    const submit = useDailyStore
      .getState()
      .submitShot({
        shotIndex: 30,
        input: { tapTime: 3000 },
        claimedResult: 'goal',
      })
      .finally(() => {
        settled = true;
      });

    await vi.advanceTimersByTimeAsync(12_000);
    const result = await submit;

    expect(settled).toBe(true);
    expect(fetchDailyState).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
    });
    expect(result?.state).toEqual(completedState);
    if (result) useDailyStore.getState().applyState(result.state);
    expect(useDailyStore.getState().data).toEqual(completedState);
    expect(useDailyStore.getState().error).toBeNull();
  });

  it('refreshes the active daily period lock after a stale shot conflict', async () => {
    const locked: DailyStateResponse = {
      ...dailyState,
      gameplay_lock: {
        blocked: true,
        reason: 'active_classic',
        ends_at: null,
        tournament_starts_at: null,
      },
    };
    useDailyStore.setState({ data: { ...dailyState, gameplay_lock: null } });
    vi.mocked(submitDailyShot).mockRejectedValueOnce(
      new ApiError(409, 'conflict', 'gameplay is locked'),
    );
    vi.mocked(fetchDailyState).mockResolvedValueOnce(locked);

    expect(
      await useDailyStore
        .getState()
        .submitShot({ shotIndex: 1, input: { tapTime: 0 }, claimedResult: 'miss' }),
    ).toBeNull();
    expect(useDailyStore.getState()).toMatchObject({ data: locked, needsReconcile: false });
  });

  it('keeps a daily shot locked until an ambiguous final-shot request is reconciled', async () => {
    vi.useFakeTimers();
    const optimistic = {
      state: 'period_active',
      current_period: 1,
      current_period_shots: 100,
      current_period_goals: 51,
      daily_total_shots: 100,
      daily_total_goals: 51,
      shots_per_period: 100,
      total_periods: 1,
    } as DailyStateResponse;
    vi.mocked(submitDailyShot).mockImplementation(() => neverSettles());
    vi.mocked(fetchDailyState).mockImplementation(() => neverSettles());
    useDailyStore.setState({ data: optimistic });

    const submit = useDailyStore.getState().submitShot({
      shotIndex: 100,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.advanceTimersByTimeAsync(12_000);
    await submit;

    expect(useDailyStore.getState().data).toMatchObject({
      current_period_shots: 100,
      current_period_goals: 51,
      daily_total_shots: 100,
      daily_total_goals: 51,
    });
    expect(useDailyStore.getState().needsReconcile).toBe(true);

    await useDailyStore.getState().submitShot({
      shotIndex: 100,
      input: { tapTime: 3001 },
      claimedResult: 'save',
    });
    expect(submitDailyShot).toHaveBeenCalledTimes(1);

    const authoritative = {
      ...optimistic,
      state: 'closed' as const,
      current_period_shots: 0,
      current_period_goals: 0,
    };
    vi.mocked(fetchDailyState).mockResolvedValueOnce(authoritative);
    await useDailyStore.getState().refresh();

    expect(useDailyStore.getState().data).toEqual(authoritative);
    expect(useDailyStore.getState().needsReconcile).toBe(false);
  });

  it('does not start a second training request while one is already in flight', async () => {
    useTrainingSessionStore.setState({ inFlight: true });

    const result = await useTrainingSessionStore.getState().start(1);

    expect(result).toBeNull();
    expect(startTraining).not.toHaveBeenCalled();
  });

  it('recovers training state when a shot request stalls', async () => {
    vi.useFakeTimers();
    const active = {
      ...trainingState,
      state: 'active' as const,
      shots_taken: 50,
      shots_limit: 50,
    };
    const closed = { ...active, state: 'closed' as const };
    vi.mocked(submitTrainingShot).mockImplementation(
      (_body, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason));
        }),
    );
    vi.mocked(fetchTrainingState).mockResolvedValueOnce(closed);
    useTrainingSessionStore.setState({ data: active });

    const submit = useTrainingSessionStore.getState().submitShot({
      shotIndex: 50,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.advanceTimersByTimeAsync(12_000);
    const result = await submit;

    expect(fetchTrainingState).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
    expect(result?.state).toEqual(closed);
    if (result) useTrainingSessionStore.getState().applyState(result.state);
    expect(useTrainingSessionStore.getState().data).toEqual(closed);
    expect(useTrainingSessionStore.getState().error).toBeNull();
  });

  it('unlocks a training retry when both final-shot requests stall', async () => {
    vi.useFakeTimers();
    const optimistic = {
      ...trainingState,
      state: 'active' as const,
      shots_taken: 100,
      goals: 51,
      shots_limit: 100,
    };
    vi.mocked(submitTrainingShot).mockImplementation(() => neverSettles());
    vi.mocked(fetchTrainingState).mockImplementation(() => neverSettles());
    useTrainingSessionStore.setState({ data: optimistic });

    const submit = useTrainingSessionStore.getState().submitShot({
      shotIndex: 100,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.advanceTimersByTimeAsync(12_000);
    await submit;

    expect(useTrainingSessionStore.getState().data).toMatchObject({
      shots_taken: 99,
      goals: 50,
    });
  });

  it('does not send duplicate amateur duel ready or start requests while one is in flight', async () => {
    useAmateurDuelStore.setState({ match: amateurDuelState, inFlight: true });

    const readyResult = await useAmateurDuelStore.getState().ready({});
    const startResult = await useAmateurDuelStore.getState().startPeriod({});

    expect(readyResult).toBeNull();
    expect(startResult).toBeNull();
    expect(readyAmateurDuel).not.toHaveBeenCalled();
    expect(startAmateurDuelPeriod).not.toHaveBeenCalled();
  });

  it('recovers a duel period that starts while the start response is stalled', async () => {
    vi.useFakeTimers();
    const accepted = {
      ...amateurDuelState,
      me: { state: 'accepted', current_period: 0 },
    } as AmateurDuelMatchState;
    const active = {
      ...accepted,
      me: { state: 'period_active', current_period: 1 },
    } as AmateurDuelMatchState;
    vi.mocked(startAmateurDuelPeriod).mockImplementation(() => neverSettles());
    vi.mocked(fetchAmateurMatch).mockResolvedValueOnce({ match: active });
    useAmateurDuelStore.setState({ match: accepted });

    let result: AmateurDuelMatchState | null | undefined;
    void useAmateurDuelStore
      .getState()
      .startPeriod({})
      .then((value) => {
        result = value;
      });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(fetchAmateurMatch).toHaveBeenCalledWith(accepted.id, {
      signal: expect.any(AbortSignal),
    });
    expect(result).toBe(active);
    expect(useAmateurDuelStore.getState().match).toBe(active);
    expect(useAmateurDuelStore.getState().inFlight).toBe(false);
  });

  it('releases the duel start lock when polling refresh wins', async () => {
    const accepted = {
      ...amateurDuelState,
      me: { state: 'accepted', current_period: 0 },
    } as AmateurDuelMatchState;
    const refreshed = {
      ...accepted,
      me: { state: 'period_active', current_period: 1 },
    } as AmateurDuelMatchState;
    let resolveStart: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(startAmateurDuelPeriod).mockImplementation(
      () => new Promise((resolve) => (resolveStart = resolve)),
    );
    useAmateurDuelStore.setState({ match: accepted });

    const start = useAmateurDuelStore.getState().startPeriod({});
    useAmateurDuelStore.setState({ match: refreshed });
    resolveStart?.({ match: refreshed });
    await start;

    expect(useAmateurDuelStore.getState().match).toBe(refreshed);
    expect(useAmateurDuelStore.getState().inFlight).toBe(false);
  });

  it('applies a compact duel shot acknowledgement without fetching the full match', async () => {
    const active = {
      ...amateurDuelState,
      current_period_shots: 1,
      current_period_goals: 1,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 1,
        current_period_goals: 1,
        shots_taken: 1,
        goals: 1,
        inventory_report: [],
      },
      opponent: { user_id: 'opponent', shots_taken: 7, goals: 3 },
    } as unknown as AmateurDuelMatchState;
    useAmateurDuelStore.setState({ match: active });
    vi.mocked(submitAmateurDuelShot).mockResolvedValueOnce({
      match_id: active.id,
      server_result: 'save',
      confirmed_shot_index: 2,
      participant: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 2,
        current_period_goals: 1,
        shots_taken: 2,
        goals: 1,
      },
      current_period_inventory: {
        periodNumber: 1,
        consumed: [
          {
            id: 'stick',
            kind: 'stick',
            title: 'Stick',
            charges: 2,
            remainingReserved: 8,
          },
        ],
      },
      settled: false,
    });

    const result = await useAmateurDuelStore.getState().submitShot({
      shotIndex: 2,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });

    expect(fetchAmateurMatch).not.toHaveBeenCalled();
    expect(result?.serverResult).toBe('save');
    expect(result?.state).toMatchObject({
      current_period_shots: 2,
      current_period_goals: 1,
      me: {
        state: 'period_active',
        shots_taken: 2,
        goals: 1,
        inventory_report: [
          {
            periodNumber: 1,
            consumed: [{ id: 'stick', charges: 2, remainingReserved: 8 }],
          },
        ],
      },
      opponent: { user_id: 'opponent', shots_taken: 7, goals: 3 },
    });
  });

  it('keeps a successful duel shot response when polling updates the same match first', async () => {
    const optimistic = {
      ...amateurDuelState,
      current_period_shots: 16,
      current_period_goals: 13,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 16,
        current_period_goals: 13,
        shots_taken: 16,
        goals: 13,
        inventory_report: [],
      },
      opponent: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 14,
        current_period_goals: 10,
        shots_taken: 14,
        goals: 10,
      },
    } as unknown as AmateurDuelMatchState;
    const polled = {
      ...optimistic,
      server_now: '2026-09-21T12:29:05.190Z',
      opponent: {
        ...optimistic.opponent,
        current_period_shots: 15,
        current_period_goals: 11,
        shots_taken: 15,
        goals: 11,
      },
    } as AmateurDuelMatchState;
    let resolveShot:
      | ((value: Awaited<ReturnType<typeof submitAmateurDuelShot>>) => void)
      | undefined;
    vi.mocked(submitAmateurDuelShot).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveShot = resolve;
        }),
    );
    vi.mocked(fetchAmateurMatch).mockResolvedValueOnce({ match: polled });
    useAmateurDuelStore.setState({ match: optimistic });

    const submit = useAmateurDuelStore.getState().submitShot({
      shotIndex: 16,
      input: { tapTime: 34_800 },
      claimedResult: 'miss',
    });
    await useAmateurDuelStore.getState().refresh();
    resolveShot?.({
      match_id: optimistic.id,
      server_result: 'miss',
      confirmed_shot_index: 16,
      participant: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 16,
        current_period_goals: 13,
        shots_taken: 16,
        goals: 13,
      },
      current_period_inventory: { periodNumber: 1, consumed: [] },
      settled: false,
    });
    const result = await submit;

    expect(result).not.toBeNull();
    expect(result?.state).toMatchObject({
      current_period_shots: 16,
      current_period_goals: 13,
      me: { current_period_shots: 16, shots_taken: 16, goals: 13 },
      opponent: { current_period_shots: 15, shots_taken: 15, goals: 11 },
    });
    expect(result?.isCurrent()).toBe(true);
  });

  it('fetches the full duel once when a compact acknowledgement closes the period', async () => {
    const active = {
      ...amateurDuelState,
      current_period_shots: 30,
      current_period_goals: 16,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 30,
        current_period_goals: 16,
        shots_taken: 30,
        goals: 16,
        inventory_report: [],
      },
    } as unknown as AmateurDuelMatchState;
    const breakState = {
      ...active,
      current_period_shots: 0,
      current_period_goals: 0,
      me: { ...active.me, state: 'break_active' as const },
    };
    useAmateurDuelStore.setState({ match: active });
    vi.mocked(submitAmateurDuelShot).mockResolvedValueOnce({
      match_id: active.id,
      server_result: 'goal',
      confirmed_shot_index: 30,
      participant: {
        state: 'break_active',
        current_period: 1,
        current_period_shots: 30,
        current_period_goals: 16,
        shots_taken: 30,
        goals: 16,
      },
      current_period_inventory: { periodNumber: 1, consumed: [] },
      settled: false,
    });
    vi.mocked(fetchAmateurMatch).mockResolvedValueOnce({ match: breakState });

    const result = await useAmateurDuelStore.getState().submitShot({
      shotIndex: 30,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });

    expect(fetchAmateurMatch).toHaveBeenCalledTimes(1);
    expect(fetchAmateurMatch).toHaveBeenCalledWith(active.id);
    expect(result?.state).toBe(breakState);
  });

  it('does not roll back an accepted final shot when the transition refresh fails', async () => {
    const active = {
      ...amateurDuelState,
      current_period_shots: 30,
      current_period_goals: 16,
      me: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 30,
        current_period_goals: 16,
        shots_taken: 30,
        goals: 16,
        inventory_report: [],
      },
    } as unknown as AmateurDuelMatchState;
    useAmateurDuelStore.setState({ match: active });
    vi.mocked(submitAmateurDuelShot).mockResolvedValueOnce({
      match_id: active.id,
      server_result: 'goal',
      confirmed_shot_index: 30,
      participant: {
        state: 'break_active',
        current_period: 1,
        current_period_shots: 30,
        current_period_goals: 16,
        shots_taken: 30,
        goals: 16,
      },
      current_period_inventory: { periodNumber: 1, consumed: [] },
      settled: false,
    });
    vi.mocked(fetchAmateurMatch).mockRejectedValueOnce(new TypeError('Network unavailable'));

    const result = await useAmateurDuelStore.getState().submitShot({
      shotIndex: 30,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });

    expect(result?.state).toMatchObject({
      current_period_shots: 30,
      current_period_goals: 16,
      me: { state: 'break_active', shots_taken: 30, goals: 16 },
    });
  });

  it('recovers duel state when a shot request stalls', async () => {
    vi.useFakeTimers();
    const active = {
      ...amateurDuelState,
      id: 'match-final-shot',
      me: { state: 'period_active' },
    } as AmateurDuelMatchState;
    const settled = {
      ...active,
      status: 'settled' as const,
      me: { ...active.me, state: 'completed' as const },
    };
    vi.mocked(submitAmateurDuelShot).mockImplementation(
      (_matchId, _body, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason));
        }),
    );
    vi.mocked(fetchAmateurMatch).mockResolvedValueOnce({ match: settled });
    useAmateurDuelStore.setState({ match: active });

    const submit = useAmateurDuelStore.getState().submitShot({
      shotIndex: 30,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.advanceTimersByTimeAsync(12_000);
    const result = await submit;

    expect(fetchAmateurMatch).toHaveBeenCalledWith(active.id, {
      signal: expect.any(AbortSignal),
    });
    expect(result?.state).toEqual(settled);
    if (result) useAmateurDuelStore.getState().applyState(result.state);
    expect(useAmateurDuelStore.getState().match).toEqual(settled);
    expect(useAmateurDuelStore.getState().error).toBeNull();
  });

  it('unlocks a duel retry when both final-shot requests stall', async () => {
    vi.useFakeTimers();
    const optimistic = {
      ...amateurDuelState,
      id: 'match-final-shot',
      current_period_shots: 30,
      current_period_goals: 16,
      me: { state: 'period_active', shots_taken: 30, goals: 16 },
    } as AmateurDuelMatchState;
    vi.mocked(submitAmateurDuelShot).mockImplementation(() => neverSettles());
    vi.mocked(fetchAmateurMatch).mockImplementation(() => neverSettles());
    useAmateurDuelStore.setState({ match: optimistic });

    const submit = useAmateurDuelStore.getState().submitShot({
      shotIndex: 30,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.advanceTimersByTimeAsync(12_000);
    await submit;

    expect(useAmateurDuelStore.getState().match).toMatchObject({
      current_period_shots: 29,
      current_period_goals: 15,
      me: { shots_taken: 29, goals: 15 },
    });
  });

  it('does not replace a newly opened duel with late reconciliation from the previous duel', async () => {
    const previous = {
      ...amateurDuelState,
      id: 'match-a',
      me: { state: 'period_active' },
    } as AmateurDuelMatchState;
    const next = { ...previous, id: 'match-b' };
    let resolveReconciliation: ((value: { match: AmateurDuelMatchState }) => void) | undefined;
    vi.mocked(submitAmateurDuelShot).mockRejectedValueOnce(
      new ApiError(409, 'duel_shot_index_mismatch', 'request failed'),
    );
    vi.mocked(fetchAmateurMatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReconciliation = resolve;
        }),
    );
    useAmateurDuelStore.setState({ match: previous });

    const submit = useAmateurDuelStore.getState().submitShot({
      shotIndex: 1,
      input: { tapTime: 3000 },
      claimedResult: 'goal',
    });
    await vi.waitFor(() => {
      expect(resolveReconciliation).toBeTypeOf('function');
    });
    useAmateurDuelStore.setState({ match: next });
    resolveReconciliation?.({ match: previous });
    await submit;

    expect(useAmateurDuelStore.getState().match).toBe(next);
  });
});
