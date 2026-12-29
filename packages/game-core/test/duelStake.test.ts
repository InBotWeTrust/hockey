import { it, expect } from 'vitest';
import { maxDuelStake } from '../src/barGames/duelStake.js';
it('allows exactly one star for small positive balances and never rounds a fifth up', () => {
  expect([0, 1, 2, 3, 4, 5, 9, 10, 99, 100, 101].map(maxDuelStake)).toEqual([
    0, 1, 1, 1, 1, 1, 1, 2, 19, 20, 20,
  ]);
  for (let n = 5; n <= 10000; n++) {
    const max = maxDuelStake(n);
    if (max * 5 > n || (max + 1) * 5 <= n || !Number.isInteger(max)) throw new Error(String(n));
  }
});
