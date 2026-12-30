import { createBlizzard, createDrift } from '@hockey/game-core';
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useCaretakerAudio } from './caretaker';

const loop = vi.hoisted(() => vi.fn());
vi.mock('./world', () => ({ useScene: () => loop }));

it.each([['yard', 'blizzard'], ['stadium', 'ventilation']] as const)(
  'follows movement and real wind phases in the %s',
  (place, wind) => {
    const { result } = renderHook(() => useCaretakerAudio(place, true, 'shovel'));
    const state = createBlizzard('audio');
    result.current(state);
    expect(loop).toHaveBeenLastCalledWith(wind, 0.12, false);
    state.ticks = 120;
    state.vx = 100;
    result.current(state);
    expect(loop).toHaveBeenCalledWith('scrape', 0.08, true);
    expect(loop).toHaveBeenLastCalledWith(wind, 0.12, true);
    state.ticks = 810;
    state.vx = 0;
    result.current(state);
    expect(loop).toHaveBeenCalledWith('scrape', 0.08, false);
    expect(loop).toHaveBeenLastCalledWith(wind, 0.12, false);
  },
);
it('stops water during a machine crash', () => {
  const { result } = renderHook(() => useCaretakerAudio('stadium', true, 'machine'));
  const state = createDrift('audio');
  result.current({ ...state, vx: 80 });
  expect(loop).toHaveBeenLastCalledWith('water', 0.09, true);
  result.current({ ...state, vx: 80, fallTicks: 10 });
  expect(loop).toHaveBeenLastCalledWith('water', 0.09, false);
});
