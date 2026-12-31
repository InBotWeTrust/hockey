import { describe, expect, it } from 'vitest';
import {
  addAmateurSkillUnits,
  amateurSkillLevel,
  closeAmateurFormDay,
  effectiveAmateurSkill,
  initialAmateurForm,
  amateurDuelSpeed,
  type AmateurForm,
} from '../src/amateurProgression.js';

describe('amateur development', () => {
  it.each([
    [0, 0], [10, 5], [20, 7.5], [30, 10], [150, 25], [624, 50], [1248, 75], [2080, 100],
  ])('maps %i skill points to level %f', (points, expected) => {
    expect(amateurSkillLevel(points * 300)).toBe(expected);
  });

  it('keeps thirds and hundredths and caps only lifetime credit', () => {
    let units = 0;
    for (let i = 0; i < 3; i++) units = addAmateurSkillUnits(units, 2 / 3);
    expect(units).toBe(600);
    expect(addAmateurSkillUnits(units, 11.7)).toBe(4110);
    expect(addAmateurSkillUnits(623999, 13)).toBe(624000);
    expect(addAmateurSkillUnits(624000, 13)).toBe(624000);
    expect(effectiveAmateurSkill(amateurSkillLevel(624000), 90)).toBe(90);
  });

  it('rejects invalid units, loads, levels and form', () => {
    expect(() => amateurSkillLevel(0.5)).toThrow(RangeError);
    expect(() => addAmateurSkillUnits(0, -1)).toThrow(RangeError);
    expect(() => closeAmateurFormDay(initialAmateurForm(), NaN, 0)).toThrow(RangeError);
    expect(() => amateurDuelSpeed(Infinity, 90)).toThrow(RangeError);
    expect(() => amateurDuelSpeed(101, 90)).toThrow(RangeError);
    expect(() => amateurDuelSpeed(0, 74)).toThrow(RangeError);
  });
});

describe('one skill per calendar day', () => {
  const rest = (state: AmateurForm) => closeAmateurFormDay(state, 0, 0);

  it('keeps earned points separate from match form and workout support', () => {
    const start = initialAmateurForm();
    const day = closeAmateurFormDay(start, 2, 0);
    expect(start.percent).toBe(80);
    expect(start.recentSupport).toEqual([]);
    expect(day.percent).toBe(80.5);
    const match = closeAmateurFormDay(day, 50, 0);
    expect(match.percent).toBe(90);
    const first = closeAmateurFormDay(match, 11.7, 0.9);
    expect(first.percent).toBe(94.5);
    const second = closeAmateurFormDay(first, 11.7, 0.9);
    expect(second.percent).toBe(99);
    expect(closeAmateurFormDay(second, 13, 1).percent).toBe(100);
    expect(closeAmateurFormDay(match, 26, 2).percent).toBe(100);
  });

  it('ages support during seven protected days, then decays to the floor', () => {
    let state = closeAmateurFormDay({ ...initialAmateurForm(), percent: 90 }, 26, 2);
    for (let i = 1; i <= 7; i++) {
      state = rest(state);
      expect(state.percent).toBe(100);
      expect(state.idleDays).toBe(i);
    }
    expect(state.recentSupport).toEqual(Array(7).fill(0));
    const returned = closeAmateurFormDay(state, 4, 0);
    expect(returned.percent).toBe(99.5);
    expect(returned.idleDays).toBe(0);
    expect(rest(returned).percent).toBe(99.5);
    state = rest(state);
    expect(state.percent).toBe(99.5);
    for (let i = 0; i < 60; i++) state = rest(state);
    expect(state.percent).toBe(75);
  });
});

describe('amateur duel speed', () => {
  it.each([
    [0, 1000], [25, 950], [50, 900], [75, 850], [76, 844], [80, 820], [90, 760], [100, 700],
  ])('shows the shot result at level %i for %i ms', (speed, ms) => {
    expect(amateurDuelSpeed(speed, 100).resultMs).toBe(ms);
  });

  it('matches the simulator at a five-decimal skate speed boundary', () => {
    expect(amateurDuelSpeed(77, 95)).toEqual({ clubHz: 0.5963, equippedHz: 0.69695, resultMs: 854 });
  });

  it('uses the unrounded effective skill before skate bonuses', () => {
    expect(amateurDuelSpeed(100, 90)).toEqual(amateurDuelSpeed(90, 100));
    expect(amateurDuelSpeed(100, 75.1).resultMs).toBe(849);
    expect(amateurDuelSpeed(100, 100).clubHz).toBeCloseTo(0.65);
    expect(amateurDuelSpeed(100, 100).equippedHz).toBeCloseTo(0.85);
    expect(amateurDuelSpeed(60, 100).equippedHz).toBeCloseTo(0.622);
    let last = amateurDuelSpeed(0, 100);
    for (let i = 1; i <= 1000; i++) {
      const current = amateurDuelSpeed(i / 10, 100);
      expect(current.resultMs).toBeLessThanOrEqual(last.resultMs);
      expect(current.equippedHz).toBeGreaterThan(last.equippedHz);
      expect(current.equippedHz).toBeLessThanOrEqual(0.85);
      last = current;
    }
  });
});
