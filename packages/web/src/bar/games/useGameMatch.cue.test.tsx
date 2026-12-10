import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createMatch, type BarGameSnapshot } from '@hockey/game-core';
import { gameApi } from './api.js';
import { useGameMatch } from './useGameMatch.js';

it('blocks strokes immediately when a cue change is queued behind shared aim', async () => {
  const snapshot: BarGameSnapshot = {
    id: 'cue-match',
    kind: 'billiards',
    character: null,
    player: 0,
    participants: [],
    runtime: createMatch('billiards', 0, Date.now(), false, 1),
    ready: null,
    serverNow: Date.now(),
    poolCue: { selected: 'standard', remainingShots: 500 },
  };
  vi.spyOn(gameApi, 'read').mockResolvedValue(snapshot);
  let finishAim!: (snapshot: BarGameSnapshot) => void;
  const command = vi.spyOn(gameApi, 'command').mockImplementation(async (_id, input) =>
    input.action.type === 'aim'
      ? new Promise<BarGameSnapshot>((resolve) => {
          finishAim = resolve;
        })
      : {
          ...snapshot,
          runtime: { ...snapshot.runtime, revision: 2, poolCues: ['carbon', 'standard'] },
          poolCue: { selected: 'carbon', remainingShots: 500 },
        },
  );
  const { result, unmount } = renderHook(() => useGameMatch('cue-match'));
  await waitFor(() => expect(result.current.view).not.toBeNull());
  act(() => result.current.send({ type: 'aim', angle: 0, power: 0.5 }));
  act(() => result.current.send({ type: 'pool-cue', cue: 'carbon' }));
  expect(result.current.busy).toBe(true);
  expect(result.current.cuePending).toBe(true);
  await act(async () => finishAim({ ...snapshot, runtime: { ...snapshot.runtime, revision: 1 } }));
  await waitFor(() => expect(command).toHaveBeenCalledTimes(2));
  expect(command.mock.calls[1]![1].action).toEqual({ type: 'pool-cue', cue: 'carbon' });
  unmount();
  vi.restoreAllMocks();
});
