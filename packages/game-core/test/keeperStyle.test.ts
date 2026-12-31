import { expect, it } from 'vitest';
import { trainKeeper, zoneFor, type KeeperStyle } from '../src/keeperStyle.js';
import {
  classicTeam,
  keeperSummary,
  classicShot,
  openShotEffects,
  keeperDimensions,
} from '../src/amateurClassic.js';
import { getSessionPhaseOffsets } from '../src/session.js';
import { build, defaults } from '../src/practice/drills.js';
import { defense, middle, goalLimit, feedbackMs } from '../src/practice/motion.js';
import { practiceReplay, type PracticeMove } from '../src/practice/replay.js';

it('develops each side gradually, reverses and restores symmetric reach', () => {
  let style: KeeperStyle | undefined;
  for (let i = 0; i < 7; i++) style = trainKeeper(style, 'stick', 3900);
  expect(zoneFor(90, 3, style)).toMatchObject({ left: 60, right: 30, focus: 'stick' });
  for (let i = 0; i < 7; i++) style = trainKeeper(style, 'balanced', 3900);
  expect(zoneFor(90, 3, style)).toEqual(zoneFor(90, 3));
  for (let i = 0; i < 14; i++) style = trainKeeper(style, 'glove', 3900);
  expect(zoneFor(90, 3, style)).toMatchObject({ left: 30, right: 60, focus: 'glove' });
  for (let i = 0; i < 7; i++) style = trainKeeper(style, 'pads', 3900);
  expect(zoneFor(90, 3, style)).toMatchObject({ left: 45, right: 45, maxGap: 1, focus: 'pads' });
  expect(trainKeeper(style, 'balanced', 0)).toEqual(style);
});
const athlete = { levels: [100, 100, 100], forms: [100, 100, 100], fatigue: 0 };
const team = (bias = 0, pads = 0) => ({
  ...classicTeam(athlete, athlete, {}),
  goalie: { ...athlete, style: { bias, pads } },
});
it('changes actual shots on both edges while preserving the original center', () => {
  const results = new Set<string>();
  for (let t = 0; t < 10000; t += 10) {
    const shot = (bias: number) =>
      classicShot({
        attack: team(),
        defense: team(bias),
        sceneMs: t,
        shooterMs: t,
        index: 1,
        seed: 'reach',
        offsets: getSessionPhaseOffsets('reach'),
        aim: 100,
        adaptiveGap: true,
      }).result.type;
    results.add(shot(-1) + '/' + shot(1));
  }
  expect(results.has('save/goal')).toBe(true);
  expect(results.has('goal/save')).toBe(true);
  expect(keeperSummary(team(0, 1)).maxGap).toBeCloseTo(keeperSummary(team()).maxGap / 3);
});
it.each(['stick', 'glove', 'pads'] as const)('replays targeted %s contacts', (focus) => {
  const fresh = build('defense', { ...defaults, focus, shots: 30 }, 0, 0, 0, 0, team());
  expect(fresh.focus).toBe('balanced');
  const plan = { ...fresh, focus };
  const frame = defense(plan, 'training');
  let f = frame(0);
  const moves: PracticeMove[] = [];
  while (!f.done) {
    const t = f.impact - 800;
    const keeper = f.aim + (focus === 'stick' ? 16 : focus === 'glove' ? -16 : 0);
    const x = Math.max(0, Math.min(1, (keeper - middle) / (2 * goalLimit) + 0.5));
    frame(t, x);
    moves.push([t, x, 0]);
    f = frame(f.impact + feedbackMs);
  }
  const score = practiceReplay(plan, 'training', f.impact + feedbackMs, moves);
  expect(score.focusSaves).toBeGreaterThan(15);
  expect(score.focusSaves).toBe(f.score.focusSaves);
  expect(score.focusSaves).toBeLessThanOrEqual(score.saves);
});

it('ignores saved specializations for new games and preserves the athlete', () => {
  const old = team(1, 1).goalie;
  const fresh = classicTeam(athlete, old, {});
  expect(fresh.goalie.style).toBeUndefined();
  expect(old.style.bias).toBe(1);
  expect(keeperSummary(fresh).maxGap).toBe(2);
});
it.each([1, 2, 3])('uses kit tier %i for the gap in the locker and on ice', (tier) => {
  const side = classicTeam(athlete, athlete, { goalie_protection: tier });
  const expected = 2 * (1 - tier * 0.03);
  expect(keeperSummary(side).maxGap).toBeCloseTo(expected);
  expect(keeperDimensions(100, 0, (tier - 1) / 2).maxGap).toBeCloseTo(expected);
  expect(openShotEffects(164, side, 100, side).practiceGap).toBeCloseTo(expected);
  expect(openShotEffects(164, side, 60, side).practiceGap).toBeCloseTo(expected / 2);
  expect(openShotEffects(164, side, 39, side).practiceGap).toBe(0);
  expect(openShotEffects(163, side, 100, side).practiceGap).toBe(2);
});
