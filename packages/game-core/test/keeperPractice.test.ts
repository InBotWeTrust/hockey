import { expect, it } from 'vitest';
import { getGoalie } from '../src/balance/goalies.js';
import { createGoalieSimulator } from '../src/goalie/simulate.js';
import { classicTeam } from '../src/amateurClassic.js';
import { build, defaults, initial } from '../src/practice/drills.js';
import { defense, goalLimit, middle } from '../src/practice/motion.js';
import { course, slalom } from '../src/practice/slalom.js';
import { reward, startingUnits } from '../src/practice/rewards.js';
import { practiceReplay, practiceReplayWithDistance, type PracticeMove } from '../src/practice/replay.js';

function team(speed: number, form = 100, skates = false) {
  const athlete = { levels: [speed, 50, 50], forms: [form, 100, 100], fatigue: 0 };
  return classicTeam(athlete, athlete, { goalie_skates: skates ? 1 : 0 });
}
const track = { ...defaults, exercise: 1, laps: 3, route: 2, gap: 2 };
const drill = (level: number, form = 100, settings = track) =>
  build('speed', settings, 0, 0, 0, 0, team(level, form));

it('uses effective speed for slalom pace and full or partial credit on hard courses', () => {
  const pace = (level: number, form = 100) => {
    const plan = drill(level, form);
    const run = slalom(plan, course(plan, 'course'));
    for (let i = 0; i < 15; i++) run.step({ held: true, x: 1, y: 0 });
    return run.velocity.x;
  };
  expect(pace(0)).toBeLessThan(pace(50));
  expect(pace(50)).toBeLessThan(pace(100));
  expect(pace(100, 75)).toBe(pace(75));
  expect(pace(100, 75)).toBeLessThan(pace(100));
  const plan = drill(50);
  expect(reward(drill(0), 0)).toBeLessThan(reward(plan, 0));
  expect(reward(plan, 0)).toBeLessThan(reward(drill(100), 0));
  expect(reward(drill(100), 0)).toBe(3900);
  const half = reward(plan, 0, { ...initial(), passed: 5 });
  expect(Math.abs(half - 3900 * 5 / 18)).toBeLessThanOrEqual(0.5);
});

it('allows a trained keeper to earn the full daily budget before the skill itself is maxed', () => {
  const balance = startingUnits(92);
  const score = { ...initial(), passed: 18, done: true };
  expect(reward(drill(92), balance, score)).toBe(3900);
  const reduced = drill(92, 80);
  expect(reward(reduced, balance)).toBeLessThan(3900);
  expect(reward(reduced, balance, score)).toBe(3900);
  expect(reward(drill(100), startingUnits(100), score)).toBe(0);
});

it('continues at gate 16 until timeout and preserves the old cutoff on saved plans', () => {
  const plan = drill(80);
  const seed = 'check05-0';
  const gates = course(plan, seed);
  const run = slalom(plan, gates, seed);
  const moves: PracticeMove[] = [];
  for (let tick=0; tick<900 && !run.score.done; tick++) {
    const gate = gates[run.score.passed % 6]!;
    const x = gate.x-run.position.x, y = gate.y-run.position.y;
    const length = Math.hypot(x,y) || 1;
    moves.push([tick,x/length,y/length]);
    run.step({held:true,x:x/length,y:y/length});
    if (run.score.passed === 16 && run.ms < 15000) expect(run.score.done).toBe(false);
  }
  expect(run.ms).toBe(15000);
  expect(run.score.passed).toBe(16);
  expect(practiceReplay(plan,seed,run.ms,moves)).toEqual(run.score);
  const legacy = structuredClone(plan);
  Reflect.deleteProperty(legacy.limit,'slalomPace');
  const old = slalom(legacy, gates, seed);
  for (let tick=0; tick<900 && !old.score.done; tick++) {
    const gate = gates[old.score.passed % 6]!;
    const x = gate.x-old.position.x, y = gate.y-old.position.y;
    const length = Math.hypot(x,y) || 1;
    old.step({held:true,x:x/length,y:y/length});
  }
  expect(old.score.passed).toBe(16);
  expect(old.ms).toBeLessThan(15000);
  const score = {...initial(), passed:17, done:true};
  expect(reward(plan,0,score)).toBe(Math.round(3900*17/18));
  expect(reward(legacy,0,score)).toBe(Math.round(3900*16/18));
});

it('credits a clean run beyond the estimate on a favourable route', () => {
  const plan = drill(91);
  expect(plan.limit.capacity).toBe(17);
  const gates = course(plan,'check05-0');
  const run = slalom(plan,gates,'check05-0');
  const moves: PracticeMove[] = [];
  while (!run.score.done && moves.length < 900) {
    const gate = gates[run.score.passed % 6]!;
    const x = gate.x-run.position.x, y = gate.y-run.position.y;
    const length = Math.hypot(x,y) || 1;
    moves.push([moves.length,x/length,y/length]);
    run.step({held:true,x:x/length,y:y/length});
  }
  const score = practiceReplay(plan,'check05-0',run.ms,moves);
  expect(score.passed).toBe(18);
  expect(reward(plan,0,score)).toBe(3900);
});

it('uses the same 12 seconds on a medium figure eight for beginners and regulars', () => {
  for (const level of [20,50]) {
    const plan = drill(level,100,{...track,route:1,gap:1,laps:2});
    expect(plan.limit.slalomMs).toBe(12000);
    const gates = course(plan,'eight');
    const run = slalom(plan,gates,'eight');
    while (!run.score.done) {
      const gate = gates[run.score.passed % 6]!;
      const dx = gate.x-run.position.x, dy = gate.y-run.position.y;
      const len = Math.hypot(dx,dy) || 1;
      run.step({held:true,x:dx/len,y:dy/len});
    }
    if (level === 20) {
      expect(run.score.passed).toBeLessThan(12);
      expect(run.ms).toBe(12000);
    } else expect(run.score.passed).toBe(12);
  }
});

it('gives longer random courses more time and keeps the expert clock fixed', () => {
  const times = new Set<number>();
  for (let i=0; i<40; i++) {
    const seed = 'check05-'+i;
    const plan = build('speed',{...track,gap:1,laps:2},0,0,0,0,team(50),seed);
    times.add(plan.limit.slalomMs);
    expect(build('speed',track,0,0,0,0,team(100),seed).limit.slalomMs).toBe(15000);
  }
  expect(times.size).toBeGreaterThan(1);
});

it('replays the finish or timeout across all 27 courses', () => {
  for (const route of [0, 1, 2]) for (const gap of [0, 1, 2]) for (const laps of [1, 2, 3]) {
    for (const level of [0, 50, 100]) {
      const plan = build('speed', { ...track, route, gap, laps }, 0, 0, 0, 0, team(level), 'course');
      const gates = course(plan, 'course');
      const run = slalom(plan, gates, 'course');
      const moves: PracticeMove[] = [];
      for (let i = 0; i < 3600 && !run.score.done; i++) {
        const to = gates[run.score.passed % gates.length]!;
        const dx = to.x - run.position.x, dy = to.y - run.position.y;
        const length = Math.hypot(dx, dy) || 1;
        moves.push([i, dx / length, dy / length]);
        run.step({ held: true, x: dx / length, y: dy / length });
      }
      expect(run.score.done).toBe(true);
      if (run.score.passed < plan.target) expect(run.ms).toBe(plan.limit.slalomMs);
      else expect(run.ms).toBeLessThan(plan.limit.slalomMs);
      if (level === 100) expect(run.score.passed).toBe(plan.target);
      expect(practiceReplay(plan, 'course', run.ms, moves)).toEqual(run.score);
    }
  }
});

it('uses match frequency, form, skates and slowdown for lateral movement', () => {
  for (const snapshot of [team(0), team(50), team(100, 75), team(100, 100, true)]) {
    const plan = build('defense', defaults, 0, 0, 0, 0, snapshot);
    plan.team.goalieFirst = 100;
    const frame = defense(plan, 'seed');
    frame(0, 1);
    const match = createGoalieSimulator({ ...getGoalie('rookie'), frequency: snapshot.keeperHz }, 'seed', 1);
    expect(frame(200).keeper - middle).toBeCloseTo(match(185).position.x - match(0).position.x, 8);
  }
});

it.each([0, 1])('charges actual path including turns and rebounds, never idle ticks (%s)', exercise => {
  const plan = drill(50, 100, { ...track, exercise });
  const replay = (ms: number, moves: PracticeMove[]) => practiceReplayWithDistance(plan, 'path', ms, moves);
  expect(replay(1000, [[0, 2, 0]]).goalieDistance).toBe(0);
  const moves: PracticeMove[] = [[0, 0, 1], [60, 0, -1], [90, 2, 0]];
  const run = slalom(plan, course(plan, 'path'), 'path');
  let path = 0;
  for (let i = 0; i < 180; i++) {
    const { x, y } = run.position;
    run.step({ held: true, x: 0, y: i < 60 ? 1 : i < 90 ? -1 : 0 });
    path += Math.hypot(x - run.position.x, y - run.position.y);
  }
  expect(run.score.collisions).toBeGreaterThan(0);
  expect(path).toBeGreaterThan(0);
  expect(replay(3000, moves).goalieDistance).toBeCloseTo(path / 472, 9);
  expect(replay(5000, moves).goalieDistance).toBeCloseTo(path / 472, 9);
});

it('counts travel to the requested point and back, including only motion before contact', () => {
  const plan = build('defense', defaults);
  const replay = (ms: number, moves: PracticeMove[]) => practiceReplayWithDistance(plan, 'path', ms, moves);
  expect(replay(10000, []).goalieDistance).toBe(0);
  expect(replay(1000, [[0, 0.75, 0], [400, 0.5, 0]]).goalieDistance).toBeCloseTo(goalLimit / 472, 8);
  const { impact } = defense(plan, 'path')(0);
  expect(replay(impact + 500, [[impact - 100, 1, 0], [impact + 1, 0, 0]]).goalieDistance)
    .toBeCloseTo(0.2 * plan.team.keeperHz, 8);
});

it('keeps the original pace and credit for previously saved plans', () => {
  const plan = drill(0);
  const guard = build('defense', defaults);
  Reflect.deleteProperty(plan, 'limit');
  Reflect.deleteProperty(guard, 'limit');
  Reflect.deleteProperty(plan, 'manualSpeed');
  Reflect.deleteProperty(guard, 'manualSpeed');
  const frame = defense(guard, 'legacy');
  frame(0, 0);
  expect(frame(200).keeper).toBe(middle - 90);
  const run = slalom(plan, course(plan, 'legacy'));
  for (let i = 0; i < 15; i++) run.step({ held: true, x: 1, y: 0 });
  expect(run.velocity.x).toBe(284);
  expect(reward(plan, 0)).toBe(3900);
});
