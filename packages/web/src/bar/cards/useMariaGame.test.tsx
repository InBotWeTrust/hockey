import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DurakScreen } from './DurakScreen.js';
import { act, cleanup, render, screen, renderHook, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { useMariaGame } from './useMariaGame.js';
import type { mariaViewToGame} from './mariaApi.js';
import { mariaApi, type MariaMatchView } from './mariaApi.js';
vi.mock('./mariaApi.js', async (original) => ({
  ...(await original<{ mariaApi: typeof mariaApi; mariaViewToGame: typeof mariaViewToGame }>()),
  mariaApi: { start: vi.fn(), read: vi.fn(), move: vi.fn() },
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const view = (revision: number): MariaMatchView => ({
  id: 'match',
  hand: [{ id: 'clubs-6', rank: 6, suit: 'clubs' }],
  opponentCount: 6,
  deckCount: 24,
  attacker: 0,
  table: [],
  limit: 6,
  trump: 'clubs',
  trumpCard: { id: 'clubs-14', rank: 14, suit: 'clubs' },
  phase: 'attack',
  revision,
  result: null,
  deadline: Date.now() + 30000,
  serverNow: Date.now(),
  opponent: { displayName: 'Мария', avatarUrl: null },
});
it('sends one authoritative command for two immediate taps and keeps the returned revision', async () => {
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  let finish: (v: MariaMatchView) => void = () => {};
  vi.mocked(mariaApi.move).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(() => useMariaGame());
  await waitFor(() => expect(result.current.controller).not.toBeNull());
  act(() => {
    result.current.controller!.dispatch({ type: 'play', cardId: 'clubs-6' });
    result.current.controller!.dispatch({ type: 'play', cardId: 'clubs-6' });
  });
  expect(mariaApi.move).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(view(1));
  });
  expect(result.current.controller!.game.revision).toBe(1);
});

it('keeps one poll in flight while a slow server response is pending', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  let finishRead: (next: MariaMatchView) => void = () => {};
  vi.mocked(mariaApi.read).mockImplementationOnce(
    () => new Promise((resolve) => { finishRead = resolve; }),
  ).mockResolvedValue(view(2));

  renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(1);
  await act(async () => { finishRead(view(1)); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(2);
});

it('aborts a hung poll and backs off after a disconnected request', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  let firstSignal: AbortSignal | undefined;
  vi.mocked(mariaApi.read).mockImplementationOnce((_id, signal) => new Promise((_resolve, reject) => {
    firstSignal = signal;
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  })).mockRejectedValue(new Error('offline'));

  renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
  expect(firstSignal?.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(2);
});

it('allows a stable 18 second response after the first timed out poll', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  let firstSignal: AbortSignal | undefined;
  vi.mocked(mariaApi.read)
    .mockImplementationOnce((_id, signal) => new Promise((_resolve, reject) => {
      firstSignal = signal;
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }))
    .mockImplementationOnce((_id, signal) => new Promise((resolve, reject) => {
      const finish = window.setTimeout(() => resolve(view(2)), 18_000);
      signal?.addEventListener('abort', () => {
        window.clearTimeout(finish);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }))
    .mockImplementationOnce((_id, signal) => new Promise((resolve, reject) => {
      const finish = window.setTimeout(() => resolve(view(3)), 18_000);
      signal?.addEventListener('abort', () => {
        window.clearTimeout(finish);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));

  const { result } = renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
  expect(firstSignal?.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(18_000); });
  expect(result.current.controller?.game.revision).toBe(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mariaApi.read).toHaveBeenCalledTimes(3);
  await act(async () => { await vi.advanceTimersByTimeAsync(18_000); });
  expect(result.current.controller?.game.revision).toBe(3);
});

it('pauses polling while hidden and refreshes immediately when the app returns', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  vi.mocked(mariaApi.read).mockResolvedValue(view(1));
  let visibility = 'hidden';
  const hidden = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => visibility === 'hidden');

  renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
  expect(mariaApi.read).not.toHaveBeenCalled();
  visibility = 'visible';
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(mariaApi.read).toHaveBeenCalledTimes(1);
  hidden.mockRestore();
});

it('does not report a connection error when hiding aborts an active poll', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  vi.mocked(mariaApi.read).mockImplementationOnce((_id, signal) => new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
  let visibility = 'visible';
  const hidden = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => visibility === 'hidden');

  const { result } = renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  visibility = 'hidden';
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(result.current.error).toBeNull();
  hidden.mockRestore();
});

it('waits while offline and immediately refreshes after the connection returns', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  vi.mocked(mariaApi.read).mockResolvedValue(view(1));
  let online = false;
  const onlineState = vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);

  const { result } = renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { window.dispatchEvent(new Event('offline')); });
  expect(result.current.error).toBe('Связь потеряна. Обновляем стол…');
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
  expect(mariaApi.read).not.toHaveBeenCalled();
  online = true;
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(mariaApi.read).toHaveBeenCalledTimes(1);
  onlineState.mockRestore();
});

it('does not show an old start failure after a new session begins', async () => {
  let rejectFirst: (reason?: unknown) => void = () => {};
  vi.mocked(mariaApi.start)
    .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }))
    .mockResolvedValueOnce(view(0));

  const first = renderHook(() => useMariaGame());
  await act(async () => {});
  first.unmount();
  const second = renderHook(() => useMariaGame());
  await act(async () => { rejectFirst(new Error('offline')); });
  expect(second.result.current.controller).not.toBeNull();
  expect(second.result.current.error).toBeNull();
});

it('does not restore an older poll after a move starts', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  let finishRead: (next: MariaMatchView) => void = () => {};
  vi.mocked(mariaApi.read).mockImplementationOnce(
    () => new Promise((resolve) => { finishRead = resolve; }),
  );
  vi.mocked(mariaApi.move).mockResolvedValue(view(2));

  const { result } = renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  await act(async () => { result.current.controller!.dispatch({ type: 'play', cardId: 'clubs-6' }); });
  await act(async () => { finishRead(view(1)); });
  expect(result.current.controller!.game.revision).toBe(2);
});

it('does not restore an older poll after replay starts', async () => {
  vi.useFakeTimers();
  vi.mocked(mariaApi.start).mockResolvedValueOnce(view(0)).mockResolvedValueOnce({ ...view(0), id: 'replay' });
  let finishRead: (next: MariaMatchView) => void = () => {};
  vi.mocked(mariaApi.read).mockImplementationOnce(
    () => new Promise((resolve) => { finishRead = resolve; }),
  );

  const { result } = renderHook(() => useMariaGame());
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  await act(async () => { result.current.controller!.restart(); });
  await act(async () => { finishRead(view(1)); });
  expect(result.current.controller?.reactionMatch?.id).toBe('replay');
});

it('shows the head-to-head control in a server-backed game against Maria', async () => {
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  render(
    <MemoryRouter initialEntries={['/bar/cards/computer/maria']}>
      <Routes>
        <Route path="/bar/cards/computer/:opponentId" element={<DurakScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByRole('button', { name: 'Личные встречи · Мария' })).toBeEnabled();
});

it('uses the confirmed Maria revision to resume a paused table', async () => {
  vi.mocked(mariaApi.start).mockResolvedValue(view(0));
  vi.mocked(mariaApi.move)
    .mockResolvedValueOnce({...view(1),statsPaused:true,deadline:null})
    .mockResolvedValueOnce(view(2));
  const {result}=renderHook(()=>useMariaGame());
  await waitFor(()=>expect(result.current.controller).not.toBeNull());
  await act(async()=>result.current.controller!.statsPause!.change(true));
  expect(result.current.controller?.statsPause?.paused).toBe(true);
  await act(async()=>result.current.controller!.statsPause!.change(false));
  expect(result.current.controller?.statsPause?.paused).toBe(false);
  expect(vi.mocked(mariaApi.move).mock.calls.map(call=>call.slice(0,3))).toEqual([
    ['match',0,'stats-pause'],['match',1,'stats-resume'],
  ]);
});
