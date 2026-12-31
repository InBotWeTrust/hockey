import { it, expect } from 'vitest';
import { performanceStats, shootingRate } from '../../src/profile/shotStatistics.js';
const period = { mode: 'daily', kind: null, shots: 30, goals: 22, ms: 30000, first: 12, at: 1 };
it('scales goals per active minute only when there is measured play', () => {
  expect(shootingRate(0, 0)).toEqual({ perMinute: null, rate: null });
  expect(shootingRate(0, 12000)).toEqual({ perMinute: 0, rate: 0 });
  expect(shootingRate(22, 30000)).toEqual({ perMinute: 44, rate: 80 });
  expect(shootingRate(60, 60000)).toEqual({ perMinute: 60, rate: 100 });
});
it('compares the halves of uninterrupted intervals and keeps the best outside the last ten', () => {
  const games = Array.from({ length: 10 }, (_, i) => ({
    ...period,
    ms: 240000,
    at: i + 2,
    goals: 93,
    first: 51,
  }));
  const stats = performanceStats(
    [
      { ...period, goals: 5, ms: 179999, at: 15 },
      { ...period, ms: 240000, goals: 96, first: 48 },
    ],
    games,
  );
  expect(stats.indexGames).toBe(10);
  expect(stats.index).toBeCloseTo(341.296, 1);
  expect(stats.bestIndex).toBe(384);
  expect(
    performanceStats(
      [],
      [
        { ...period, ms: 180000, goals: 0, first: 0 },
        { ...period, ms: 180000, goals: 6, first: 0 },
      ],
    ),
  ).toMatchObject({ index: 1, indexGames: 2 });
});
