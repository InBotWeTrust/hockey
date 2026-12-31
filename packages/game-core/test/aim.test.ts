import { expect, it } from 'vitest';
import {
  aimRules,
  openShotEffects,
  deriveShotSeed,
  keeperDimensions,
  keeperProtectionBonus,
  aimCrossing,
  aimCredit,
  aimRating,
  classicShot,
  classicTeam,
  getSessionPhaseOffsets,
  STICK_NEUTRAL,
  resolvePerspectiveCourtShot,
  getGoalie,
  officialShot,
} from '../src/index.js';

it('matches the calibrated shot weights, with no practice contribution', () => {
  expect([0, 10, 12, 13, 14, 16, 17, 18, 20].map((x) => aimCredit('daily', x))).toEqual([
    0, 0, 0, 0, 1, 1, 1, 2, 2,
  ]);
  expect(aimCredit('express', 20)).toBeCloseTo(1.0262522613388352, 12);
  expect(aimCredit('classic', 14)).toBeCloseTo(1.137265627639523, 12);
  expect(aimCredit('tournament_classic', 14)).toBe(1);
  for (const mode of ['training', 'bonus', 'goalie', 'gym']) expect(aimCredit(mode, 20)).toBeNull();
});
it('ramps the capped percentage, discounts by shots and never by days', () => {
  const batch = (n: number, v: number) => Array<number>(n).fill(v);
  expect(aimRating([])).toBe(0);
  expect(aimRating([2])).toBeCloseTo(0.1);
  expect(aimRating(batch(500, 0.1))).toBeCloseTo(50);
  expect(aimRating(batch(999, 1))).toBeCloseTo(99.9);
  expect(aimRating(batch(1000, 0.0822))).toBeCloseTo(82.2);
  expect(aimRating([...batch(1000, 0.1), ...batch(1000, 0)])).toBeCloseTo(100 / 3);
  expect(aimRating([...batch(1000, 0), ...batch(1000, 0.1)])).toBeCloseTo(200 / 3);
});
it('restores simulator post and pad boundaries', () => {
  for (const [m, gap] of [
    [0, 0],
    [39.9, 0],
    [40, 1],
    [60, 2],
    [80, 3],
    [99.9, 3],
    [100, 4],
  ] as const)
    expect(aimRules(m).gap).toBe(gap);
  expect(aimRules(82.2).post).toBeCloseTo(5.89);
  for (const [m, x, k] of [
    [0, 105, 'post'],
    [0, 106, 'goal'],
    [100, 101, 'goal'],
    [100, 100, 'post'],
    [100, 93, 'miss'],
    [100, 179, 'goal'],
    [100, 180, 'post'],
    [0, 140, 'save'],
    [100, 142, 'gap'],
    [100, 142.1, 'save'],
  ] as const)
    expect(aimCrossing(x, { xMin: 120, xMax: 160, centerX: 140 }, 140, m)).toBe(k);
  expect(aimCrossing(140, { xMin: 120, xMax: 160, centerX: 140 }, 190, 100)).toBe('miss');
});
it('allows pad goals against both keepers without awarding a second aim bonus', () => {
  const athlete = { levels: [20, 20, 20], forms: [80, 80, 80], fatigue: 0 };
  const attack = classicTeam(athlete, athlete, {});
  const offsets = getSessionPhaseOffsets('aim'),
    goalie = getGoalie('rookie');
  let personal = 0,
    standard = 0;
  for (let t = 0; t < 60000; t += 5) {
    const params = {
      attack,
      defense: attack,
      sceneMs: t,
      shooterMs: t,
      index: 1,
      seed: 'aim',
      offsets,
      sniper: true,
    };
    const a = classicShot(params),
      b = classicShot({ ...params, aim: 100 });
    if (a.result.type === 'save' && b.result.type === 'goal') {
      personal++;
      expect(b.v6Score?.points).toBe(10);
    }
    const input = { tapTime: t, puckSpeedPerMs: 1.2 };
    const effects = { ...STICK_NEUTRAL, aim: 100 };
    if (
      resolvePerspectiveCourtShot(input, goalie, 'aim', 1, STICK_NEUTRAL, offsets).type ===
        'save' &&
      resolvePerspectiveCourtShot(input, goalie, 'aim', 1, effects, offsets).type === 'goal'
    ) {
      standard++;
      expect(
        officialShot({ input, goalie, seed: 'aim', index: 1, offsets, goal: true, effects }).points,
      ).toBe(10);
    }
  }
  expect(personal).toBeGreaterThan(0);
  expect(standard).toBeGreaterThan(0);
});

it('applies only the pad opening in new open practice, preserving template and personal saves below 40', () => {
  const athlete = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
  const team = classicTeam(athlete, athlete, {});
  for (const own of [true, false]) {
    const session = own ? 'pads-3' : 'pads-0';
    const seed = deriveShotSeed(session, 1, 1);
    const offsets = getSessionPhaseOffsets(session);
    const t = own ? 613 : 352;
    const run = (version: number, aim?: number) => {
      const effects = openShotEffects(version, team, aim, own ? team : null);
      expect(effects.aim).toBeUndefined();
      return own
        ? classicShot({
            attack: team,
            defense: team,
            sceneMs: t,
            shooterMs: t,
            index: 1,
            seed,
            offsets,
            practiceGap: effects.practiceGap,
          }).result.type
        : resolvePerspectiveCourtShot(
            {
              tapTime: t,
              shooterFrequency: team.shooterHz,
              puckSpeedPerMs: team.puck,
              goalieFrequency: 0.6,
              goalFrequency: 0.5,
            },
            getGoalie('rookie'),
            seed,
            1,
            effects,
            offsets,
          ).type;
    };
    expect(run(156, 100)).toBe('save');
    expect(run(157)).toBe('save');
    expect(run(157, 39.99)).toBe('save');
    expect(run(157, 40)).toBe('goal');
    expect(run(157, 100)).toBe('goal');
    expect(run(157, 100)).toBe(run(157, 100));
    expect(openShotEffects(157, team, 100, own ? team : null).practiceGap).toBe(own ? 6 : 4);
  }
  const trained = classicTeam(athlete, { ...athlete, levels: [0, 100, 0] }, {});
  expect(openShotEffects(157, team, 100, trained).practiceGap).toBeCloseTo(2.8);
});

it('projects personal keeper geometry across the armor thresholds with the selected equipment', () => {
  const athlete = { levels: [0, 98, 0], forms: [80, 80, 80], fatigue: 78 };
  for (const kit of [{}, { goalie_protection: 1 }, { goalie_protection: 3 }]) {
    const summary = keeperDimensions(78.4, 78, keeperProtectionBonus(kit));
    expect(summary.width).toBe(classicTeam(athlete, athlete, kit).width);
    expect(summary.maxGap).toBeCloseTo(2.864 * (1 - 0.03 * (kit.goalie_protection ?? 0)));
  }
  expect(keeperDimensions(0.5, 0)).toEqual({ width: 64.13, maxGap: 5.98 });
  expect(keeperDimensions(2.5, 0)).toEqual({ width: 64.65, maxGap: 5.9 });
});
