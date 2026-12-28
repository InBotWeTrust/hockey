import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyPoolReactions } from '@hockey/game-core';
import { apiFetch } from '../../api/apiFetch.js';
import { useCardReactions } from './useCardReactions.js';

vi.mock('../../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));

const match = { kind: 'maria' as const, id: '00000000-0000-4000-8000-000000000001' };
const response = (sequence = 0) => ({
  player: 0,
  state: { ...emptyPoolReactions(), sequence, serverNow: Date.now() },
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  await act(async () => {});
}

it('reads the final reaction once more, then stops polling after a finished card game', async () => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockResolvedValue(response());

  renderHook(() => useCardReactions(match, 0, true));
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(apiFetch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(apiFetch).toHaveBeenCalledTimes(2);
});

it('does not spend a final read when visibility or connectivity fires before it is due', async () => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockResolvedValue(response());

  renderHook(() => useCardReactions(match, 0, true));
  await flush();
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(apiFetch).toHaveBeenCalledTimes(2);
});

it('stops final polling after a failed final read', async () => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(response());

  renderHook(() => useCardReactions(match, 0, true));
  await flush();
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(apiFetch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(apiFetch).toHaveBeenCalledTimes(2);
});

it('allows one delayed final Maria read after her reaction cooldown', async () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.mocked(apiFetch).mockResolvedValue({
    ...response(),
    state: { ...emptyPoolReactions(), lastAt: [null, now], serverNow: now },
  });

  renderHook(() => useCardReactions(match, 0, true));
  await flush();
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(apiFetch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(3_000));
  expect(apiFetch).toHaveBeenCalledTimes(3);
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(apiFetch).toHaveBeenCalledTimes(3);
});

it('starts polling again when a pregame table becomes active', async () => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockResolvedValue(response());

  const hook = renderHook(({ ended }) => useCardReactions(match, 0, ended), {
    initialProps: { ended: true },
  });
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  hook.rerender({ ended: false });
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(apiFetch).toHaveBeenCalledTimes(4);
});

it('does not request reactions while offline and resumes after reconnect', async () => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockResolvedValue(response());
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

  renderHook(() => useCardReactions(match, 0, false));
  await act(async () => vi.advanceTimersByTimeAsync(2_000));
  expect(apiFetch).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('ignores a late response from a previous match', async () => {
  let resolveFirst!: (value: ReturnType<typeof response>) => void;
  vi.mocked(apiFetch)
    .mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    )
    .mockResolvedValueOnce(response(2));

  const hook = renderHook(({ id }) => useCardReactions({ ...match, id }, 0, false), {
    initialProps: { id: match.id },
  });
  hook.rerender({ id: '00000000-0000-4000-8000-000000000002' });
  await flush();
  expect(apiFetch).toHaveBeenCalledTimes(2);
  await act(async () => resolveFirst(response(9)));
  expect(hook.result.current.state.sequence).toBe(2);
});
