import { describe, it, expect } from 'vitest';
import { drillScore, drillClock, drillRules } from '../../src/progression/goalieDrill.js';
describe('goalie drill', () => {
  it.each([
    [0, 14, 15, 12],
    [624, 16, 17, 14],
    [1747.2, 18, 18, 15],
    [2080, 18, 18, 15],
  ])('scales goalie drill targets at %i career points', (points, speed, defense, endurance) => {
    const rules = drillRules({ skills: Array(3).fill({ units: Math.round(points * 300) }) });
    expect(rules.speed).toMatchObject({ goal: speed, shots: 40, limit: 40000 });
    expect(rules.defense).toMatchObject({ goal: defense, shots: 30 });
    expect(rules.endurance).toMatchObject({ goal: endurance, shots: 30, rounds: 3 });
    expect(rules.speed.rewardUnits).toBe(points === 2080 ? 0 : 3900);
  });

  it('applies each goalie drill target independently and caps the displayed gain', () => {
    const rules = drillRules({ skills: [0, 624, 2078].map(points => ({ units: points * 300 })) });
    expect(rules.endurance.skillUnits).toBe(2078 * 300);
    expect(rules.endurance.rewardUnits).toBe(600);
    expect(drillScore({ rules, skill: 'speed', shots: 14, saves: [14] }, 35000))
      .toMatchObject({ done: true, quality: 1, target: 14 });
    expect(drillScore({ rules, skill: 'defense', shots: 15, saves: [15] }, 0))
      .toMatchObject({ done: false, target: 17 });
    expect(drillScore({ rules, skill: 'endurance', shots: 90, saves: [24, 10, 5] }, 0))
      .toMatchObject({ done: true, target: 45, earned: 30, quality: 2 / 3 });
    expect(drillScore({ skill: 'speed', shots: 14, saves: [14] }, 35000))
      .toMatchObject({ done: false, target: 18 });
  });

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
