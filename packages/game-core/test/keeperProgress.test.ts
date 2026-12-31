import { amateurActivity, amateurSkillLevel, practiceRewards } from '../src/index.js';
import { it, expect } from 'vitest';
import {
  aimRules,
  aimCrossing,
  classicTeam,
  keeperSummary,
  classicShot,
  getSessionPhaseOffsets,
  practiceDrills as d,
  practiceReplay,
  practiceSlalom,
  practiceDefense,
} from '../src/index.js';

it('scales the full central lane by effective defense, preserving guest geometry and edges', () => {
  for (const [level, gap] of [
    [0, 6],
    [25, 5],
    [50, 4],
    [75, 3],
    [100, 2],
  ] as const) {
    expect(aimRules(100, 0, level).gap).toBe(gap);
    expect(aimRules(39.99, 0, level).gap).toBe(0);
    expect(aimRules(82.2, 0, level).gap).toBe(gap * 0.75);
    const k = { xMin: 100, centerX: 140, xMax: 180 };
    expect(aimCrossing(140 + gap / 2, k, 140, 100, 0, level)).toBe('gap');
    expect(aimCrossing(140 + gap / 2 + 0.001, k, 140, 100, 0, level)).toBe('save');
  }
  expect(aimRules(100)).toEqual(aimRules(100, 0, 50));
  const a = { levels: [30, 100, 30], forms: [100, 75, 100], fatigue: 0 };
  const team = classicTeam(a, a, {});
  expect(keeperSummary(team)).toEqual({ width: 83.5, maxGap: 3 });
  const equipped = classicTeam(a, a, { goalie_protection: 2 });
  expect(keeperSummary(equipped).maxGap).toBeCloseTo(2.82);
  expect(keeperSummary(equipped).width).toBeGreaterThan(83.5);
  expect(keeperSummary(classicTeam(a, { ...a, fatigue: 90 }, {})).width).toBeLessThan(83.5);
  let changed = 0;
  const legacy = classicTeam(a,a,{goalie_protection:2},true);
  expect(keeperSummary(legacy).maxGap).toBe(3);
  // Same width and trajectory, the puck clips the inside edge of the upgraded pads.
  const inside = {
    attack: team, aim: 100, adaptiveGap: true, sceneMs: 14488, shooterMs: 14488,
    index: 1, seed: 'a', offsets: getSessionPhaseOffsets('test'),
  };
  expect(classicShot({ ...inside, defense: legacy }).result.type).toBe('goal');
  expect(classicShot({ ...inside, defense: equipped }).result.type).toBe('save');
  for (let ms = 0; ms < 120000; ms += 3) {
    const args = {
      attack: team,
      defense: team,
      aim: 100,
      sceneMs: ms,
      shooterMs: ms,
      index: 1,
      seed: 'a',
      offsets: getSessionPhaseOffsets('test'),
    };
    const old = classicShot(args);
    const next = classicShot({ ...args, adaptiveGap: true });
    if (old.result.type !== next.result.type) {
      changed++;
      expect(next.result.type).toBe('save');
    }
  }
  expect(changed).toBeGreaterThan(0);
});

it('weights only the keeper share, preserves fatigue and keeps legacy receipts intact', () => {
  let units = 0;
  for (let i = 0; i < 100; i++) {
    const a = { kind: 'open', ownGoalie: true, shots: 1, activeMs: 3000, priorShots: i } as const;
    const before = amateurActivity(a);
    const after = amateurActivity({ ...a, outcome: i < 40 ? 'save' : i < 80 ? 'goal' : 'miss' });
    expect(before.skills[3].units).toBe(12);
    expect(after.goalie).toEqual(before.goalie);
    expect(after.skills.slice(0, 3)).toEqual(before.skills.slice(0, 3));
    expect(after.skills.slice(3).map((x) => x.units)).toEqual(
      Array(3).fill(i < 40 ? 12 : i < 80 ? 6 : 0),
    );
    units += after.skills[3].units;
  }
  expect(amateurSkillLevel(73440 + units)).toBeCloseTo(30.13, 2);
});
it.each([0, 1])('replays moves for speed exercise %i in simulation ticks', (exercise) => {
  const plan = d.build('speed', { ...d.defaults, exercise });
  const seed = 'check';
  const run = practiceSlalom.slalom(plan, practiceSlalom.course(plan, seed), seed);
  const moves: [number, number, number][] = [];
  for (let tick = 0; tick < 600 && !run.score.done; tick++) {
    const target = run.target ?? practiceSlalom.course(plan, seed)[run.score.passed % 6]!;
    const x = target.x - run.position.x,
      y = target.y - run.position.y;
    const len = Math.hypot(x, y) || 1;
    moves.push([tick, x / len, y / len]);
    run.step({ held: true, x: x / len, y: y / len });
  }
  const result = practiceReplay(plan, seed, run.ms, moves);
  expect(result.passed).toBe(run.score.passed);
  expect(result.collisions).toBe(run.score.collisions);
  if (!exercise) expect(result.passed).toBeGreaterThan(0);
  expect(() => practiceReplay(plan, seed, 1000, [[0, 1, 1]])).toThrow();
});
it('verifies pass timings, stops, effort and score for defense', () => {
  const plan = d.build('defense', { ...d.defaults, shooters: 5, shots: 17 });
  const frame = practiceDefense.defense(plan, 'a');
  const moves: [number, number, number][] = [];
  let f = frame(0);
  while (!f.done) {
    const t = f.impact - 600;
    const ratio = (f.aim - practiceDefense.middle) / (2 * practiceDefense.goalLimit) + 0.5;
    moves.push([t, ratio, 0]);
    frame(t, ratio);
    f = frame(f.impact + 700);
  }
  expect(f.score.saves).toBeGreaterThan(0);
  const score = practiceReplay(plan, 'a', f.impact + 700, moves);
  expect(score.saves).toBe(f.score.saves);
  const partial = practiceReplay(plan, 'a', 4000, moves.slice(0, 1));
  expect(partial.shots).toBe(1);
  expect(practiceRewards.reward(plan, 0, partial)).toBeGreaterThan(0);
  expect(practiceRewards.reward(plan, 0, partial)).toBeLessThan(
    practiceRewards.reward(plan, 0, score),
  );
});
it('replays timed coach shots and rejects clocks from the future and overlapping shots', () => {
  const plan = d.build('endurance', d.defaults);
  expect(practiceReplay(plan, 'test', 24000, [[22000, 22000, 0]]).shots).toBe(1);
  expect(() => practiceReplay(plan, 'test', 2000, [[2200, 2200, 0]])).toThrow();
  expect(() =>
    practiceReplay(plan, 'test', 2000, [
      [100, 100, 0],
      [101, 101, 0],
    ]),
  ).toThrow();
});
