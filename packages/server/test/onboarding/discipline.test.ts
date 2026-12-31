import { describe, it, expect } from 'vitest';
import { dayCredit, disciplineWindow, reachedHalf } from '../../src/progression/discipline.js';

describe('amateur discipline', () => {
  it('counts completed calendar days, including gaps and partial first windows', () => {
    const plan = (days: number, shots: number) =>
      Array.from({ length: 28 }, (_, n) => (n % 7 < days ? { periods: 3, matches: 1, shots } : {}));
    expect(disciplineWindow(plan(4, 100))).toMatchObject({
      points: 48,
      target: 48,
      activeDays: 16,
      value: 100,
    });
    expect(disciplineWindow(plan(4, 99)).points).toBe(40);
    expect(disciplineWindow(plan(5, 50))).toMatchObject({
      points: 50,
      target: 48,
      activeDays: 20,
      value: 100,
    });
    expect(disciplineWindow([{ matches: 5 }, ...Array(6).fill({})])).toMatchObject({
      points: 3,
      target: 12,
      value: 25,
    });
    expect(disciplineWindow([{ matches: 5 }, ...Array(28).fill({})]).points).toBe(0);
  });
  it('caps daily credit without stacking half credit on completion', () => {
    for (const key of ['keeper', 'run', 'barbell']) {
      expect([0, 49, 50, 99, 100].map((n) => dayCredit({ [key]: n / 100 }))).toEqual([
        0, 0, 0.5, 0.5, 1,
      ]);
    }
    expect([0, 49, 50, 99, 100, 150].map((shots) => dayCredit({ shots }))).toEqual([
      0, 0, 0.5, 0.5, 1, 1,
    ]);
    expect([0, 1, 2, 3].map((periods) => dayCredit({ periods }))).toEqual([0, 0, 0.5, 1]);
    expect(dayCredit({ matches: 2, bonus: 1, shots: 100, run: 1 })).toBe(3);
    expect(dayCredit({ periods: 3, bonus: 1, shots: 100 })).toBe(3);
  });
  it('uses the goal, point or survival target of the bonus challenge', () => {
    expect(
      reachedHalf({ type: 'goals_from_shots', targetGoals: 10, shotsLimit: 12 }, 4, 100, 9000),
    ).toBe(false);
    expect(
      reachedHalf(
        { type: 'rhythm_in_time', targetPoints: 90, minimumSeries: 2, activeTimeMs: 5000 },
        1,
        45,
        2000,
      ),
    ).toBe(true);
    expect(
      reachedHalf(
        { type: 'survive_goal_windows', activeTimeMs: 180000, goalWindowMs: 7000 },
        1,
        0,
        90000,
      ),
    ).toBe(true);
  });
});
