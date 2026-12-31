import { it, expect } from 'vitest';
import {
  command,
  createMatch,
  advance,
  DART_FLIGHT_MS,
  barCheckers,
  CHECKERS_STEP_MS,
} from '@hockey/game-core';
import { tableCues } from './table';

it('times impacts, misses, bull and turn rotation to the visible darts', () => {
  let m = createMatch('darts', 0, 0, true, 74);
  expect(tableCues(m)).toEqual([]);
  for (const [i, y] of [0, -1.1, 0.5].entries()) {
    const at = m.animationUntil + 1;
    m = command(
      m,
      0,
      { type: 'dart', gesture: { dx: 0, dy: ((y - 1.6) * 400) / 720, durationMs: 400 } },
      at,
    );
    const cues = tableCues(m);
    expect(cues.map((c) => c.key)).toEqual(
      [
        ['dart', 'sisal', 'bull'],
        ['dart', 'dartMiss'],
        ['dart', 'sisal', 'spin'],
      ][i],
    );
    expect(cues[1]?.time).toBe(at + DART_FLIGHT_MS);
  }
  m = advance(m, m.animationUntil);
  expect(tableCues(m).map((c) => c.key)).toEqual(['dart', 'sisal']);
});
it('times a checker landing and a capture on promotion', () => {
  let m = createMatch('checkers', 0, 0, true, 71);
  if (m.game.kind !== 'checkers') throw Error();
  m = command(m, 0, { type: 'checkers', path: barCheckers.moves(m.game)[0]! }, 1);
  expect(tableCues(m).map((c) => [c.key, c.time])).toEqual([['checker', CHECKERS_STEP_MS + 1]]);
  const board = Array(64).fill(0);
  board[17] = 1;
  board[10] = -1;
  expect(
    tableCues({ ...m, checkersMove: { board, path: [17, 3], actor: 0, durationMs: 300 } }).map(
      (c) => c.key,
    ),
  ).toEqual(['king', 'take']);
});
