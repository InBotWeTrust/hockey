import { renderHook } from '@testing-library/react';
import type { Runtime } from '@hockey/game-core';
import { expect, it, vi } from 'vitest';
import { useTableAudio } from './bar';
import { sound } from './world';

vi.mock('./world', () => ({ sound: vi.fn(), useScene: vi.fn() }));

it('plays a table impact only when a hand is pinned', () => {
  for (const reason of ['time', 'inactivity', 'pin']) {
    vi.mocked(sound).mockClear();
    const snapshot = (end: boolean) =>
      ({
        game: {
          kind: 'armwrestling',
          inputs: [],
          progress: 0,
          winner: end ? 0 : null,
          reason: end ? reason : null,
        },
      }) as unknown as Runtime;
    const hook = renderHook(
      (end: boolean) => useTableAudio(snapshot(end), end ? 200 : 100, false),
      { initialProps: false },
    );
    hook.rerender(true);
    expect(vi.mocked(sound).mock.calls.map(([key]) => key)).toEqual(
      reason === 'pin' ? ['slam'] : [],
    );
    hook.unmount();
  }
});
