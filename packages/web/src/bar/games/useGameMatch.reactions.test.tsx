import { renderHook, waitFor, act } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import {
  createMatch,
  emptyPoolReactions,
  addPoolReaction,
  type BarGameSnapshot,
} from '@hockey/game-core';
import { useGameMatch, mergeGameSnapshot } from './useGameMatch.js';
import { gameApi } from './api.js';
afterEach(() => { vi.restoreAllMocks(); });
const view = (): BarGameSnapshot => ({
  id: 'reactions',
  kind: 'billiards',
  character: null,
  player: 0,
  participants: [],
  runtime: createMatch('billiards', 0, Date.now(), false, 1),
  ready: null,
  serverNow: Date.now(),
  poolReactions: { ...emptyPoolReactions(), serverNow: Date.now() },
});
it('keeps new reactions when an older poll with the same gameplay revision arrives', () => {
  const previous = view();
  const next = {
    ...previous,
    poolReactions: {
      ...addPoolReaction(previous.poolReactions!, 0, '👍', 'r', Date.now()),
      serverNow: Date.now(),
    },
  };
  expect(mergeGameSnapshot(next, previous)).toBe(next);
  expect(mergeGameSnapshot(previous, next)).toBe(next);
});
it('sends outside the stroke queue without locking aim and reuses an uncertain reaction request', async () => {
  const initial = view();
  vi.spyOn(gameApi, 'read').mockResolvedValue(initial);
  const reaction = vi
    .spyOn(gameApi, 'reaction')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({
      ...initial,
      poolReactions: {
        ...addPoolReaction(initial.poolReactions!, 0, '🔥', 'r', Date.now()),
        serverNow: Date.now(),
      },
    });
  const { result } = renderHook(() => useGameMatch(initial.id));
  await waitFor(() => expect(result.current.view).not.toBeNull());
  await act(async () => {
    await expect(result.current.react('🔥')).rejects.toThrow('offline');
  });
  expect(result.current.busy).toBe(false);
  await act(async () => result.current.react('🔥'));
  expect(reaction.mock.calls[0]![1]).toBe(reaction.mock.calls[1]![1]);
  expect(result.current.view?.poolReactions?.used[0]).toBe(1);
  expect(result.current.view?.runtime.revision).toBe(initial.runtime.revision);
});
