import { describe, it, expect } from 'vitest';
import { drillScore, drillClock } from '../../src/progression/goalieDrill.js';
describe('goalie drill', () => {
  it('excludes the result pause but counts the flight', () => {
    expect([1300, 1500, 2400, 2600].map((t) => drillClock(t, 1, 1400))).toEqual([
      1300, 1400, 1400, 1600,
    ]);
    expect(drillClock(4400, 2, 3000)).toBe(3000);
  });
  it('keeps endurance targets independent and requires all 90 shots', () => {
    expect(drillScore({ skill: 'endurance', shots: 89, saves: [14, 13, 12] }, 0).done).toBe(false);
    expect(drillScore({ skill: 'endurance', shots: 90, saves: [21, 3, 12] }, 0)).toMatchObject({
      earned: 27,
      quality: 0.75,
      done: true,
    });
  });
  it('finishes at the target, timeout or shot cap', () => {
    expect(drillScore({ skill: 'speed', shots: 19, saves: [18] }, 39000).done).toBe(true);
    expect(drillScore({ skill: 'speed', shots: 8, saves: [6] }, 40000).done).toBe(true);
    expect(drillScore({ skill: 'speed', shots: 40, saves: [3] }, 38000).done).toBe(true);
    expect(drillScore({ skill: 'defense', shots: 29, saves: [14] }, 99999).done).toBe(false);
    expect(drillScore({ skill: 'defense', shots: 30, saves: [14] }, 99999).done).toBe(true);
  });
});
