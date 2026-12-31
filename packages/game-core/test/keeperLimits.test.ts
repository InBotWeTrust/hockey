import { expect, it } from 'vitest';
import { getSessionPhaseOffsets, deriveShotSeed } from '../src/session.js';
import { classicShot, classicTeam, classicKeeperSlowdown, classicKeeperTime } from '../src/amateurClassic.js';
import {
  build,
  defaults,
  initial,
  attempt,
  nextAttemptMs,
  type Settings,
  type Skill,
} from '../src/practice/drills.js';
import { practiceLimit, practiceReplay, type PracticeMove } from '../src/practice/replay.js';
import { course, slalom } from '../src/practice/slalom.js';
import { defense, middle, goalLimit, feedbackMs } from '../src/practice/motion.js';
import { amateurActivity } from '../src/amateurActivity.js';
import { drillEffort, fullReward, reward } from '../src/practice/rewards.js';

function setup(skill: Skill, options: Partial<Settings>, level: number, fatigue = 0, form = 100) {
  const a = { levels: [level, level, level], forms: [form, form, form], fatigue };
  return build(
    skill,
    { ...defaults, ...options },
    level,
    level,
    level,
    fatigue,
    classicTeam(a, a, {}),
  );
}
const hard = {
  seconds: 120,
  series: 3,
  intensity: 2,
  shots: 30,
  shooters: 5,
  puck: 2,
  exercise: 1,
  laps: 3,
  gap: 2,
  route: 2,
};
const medium = {
  seconds: 60,
  series: 2,
  intensity: 1,
  shots: 20,
  shooters: 3,
  puck: 1,
  exercise: 1,
  laps: 2,
  gap: 1,
  route: 1,
};

it('fatigue changes the slowdown clock as well as manual skating', () => {
  const fresh = setup('speed', {}, 50);
  const tired = setup('speed', {}, 50, 80);
  expect(tired.team.goalieFirst).toBeLessThan(fresh.team.goalieFirst);
  expect(tired.load!.speed).toBeLessThan(fresh.load!.speed);
});
it.each([15, 30, 45])(
  'uses an absolute cone scale and reproduces perfect skating in %i seconds',
  (seconds) => {
    const runAt = (level: number, fatigue = 0) => {
      const p = setup('speed', { seconds, cones: 100 }, level, fatigue);
      const r = slalom(p, [], 'ideal');
      const moves: PracticeMove[] = [];
      while (!r.score.done) {
        const x = r.target!.x - r.position.x,
          y = r.target!.y - r.position.y;
        const len = Math.hypot(x, y);
        moves.push([moves.length, x / len, y / len]);
        r.step({ x: x / len, y: y / len, held: true });
      }
      expect(practiceReplay(p, 'ideal', r.ms, moves).passed).toBe(p.load!.capacity);
      return p.load!;
    };
    const low = runAt(1),
      mid = runAt(50),
      high = runAt(100);
    expect(low.capacity).toBeLessThan(low.max / 2);
    expect(runAt(20).capacity).toBeLessThanOrEqual(Math.ceil(low.max / 2));
    expect(mid.capacity).toBeLessThan(mid.max * 0.75);
    expect(runAt(0, 100).capacity).toBeLessThan(low.capacity);
    expect(high.capacity).toBeGreaterThanOrEqual(high.max);
    expect(runAt(50, 80).max).toBe(high.max);
    expect(low.max).toBe(high.max);
  },
);
it.each(['speed'] as const)(
  'limits %s before settlement, preserving partial credit',
  (skill) => {
    const low = setup(skill, medium, 1);
    const mid = setup(skill, hard, 50);
    const high = setup(skill, hard, 100);
    expect(low.limit!.capacity).toBeLessThan(low.target);
    expect(mid.limit!.capacity).toBeLessThan(mid.target);
    expect(high.limit!.capacity).toBe(high.target);
    expect(setup(skill, hard, 100, 80).limit!.capacity).toBeLessThan(high.target);
    expect(setup(skill, hard, 100, 0, 75).limit!.capacity).toBeLessThan(high.target);
    expect(reward(mid, 0)).toBeLessThan(reward(high, 0));
    expect(reward(mid, 0, { ...initial(), points: 1, passed: 1, saves: 1 })).toBeGreaterThan(0);
    expect(setup(skill, hard, high.limit!.required).limit!.capacity).toBe(high.target);
    expect(setup(skill, hard, high.limit!.required - 1).limit!.capacity).toBeLessThan(high.target);
  },
);
it('plays all 22 attempts irrespective of skill and rewards later saves', () => {
  const plan = setup('defense', {shots:22, shooters:3, puck:2}, 20);
  expect(practiceReplay(plan, 'full', 90000, [])).toMatchObject({shots:22,done:true});
  let score = initial();
  for(let i=0;i<22;i++) {
    score = attempt(plan,score,i*2200,i!==0);
    expect(score.done).toBe(i===21);
  }
  expect(score.saves).toBe(21);
  expect(reward(plan,0,score)).toBeGreaterThan(reward(plan,0,{...score,saves:12}));
  expect(reward(plan,0,score)).toBeLessThan(reward(plan,0));
});

it('replays the complete series with actual movement and credits saves only', () => {
  for (const level of [0, 50, 100]) {
    const plan = setup('defense', hard, level);
    const frame = defense(plan, 'ideal');
    let f = frame(0);
    const moves: PracticeMove[] = [];
    while (!f.done) {
      const t = f.impact - 800;
      const x = (f.aim + (f.aim > middle ? -6 : 6) - middle) / (2 * goalLimit) + 0.5;
      moves.push([t, x, 0]);
      frame(t, x);
      f = frame(f.impact + feedbackMs);
    }
    const result = practiceReplay(plan, 'ideal', f.impact + feedbackMs, moves);
    expect(result.shots).toBe(30);
    expect(result.saves).toBe(f.score.saves);
    if (level === 100) expect(result.saves).toBe(30);
    else expect(result.saves).toBeLessThan(30);
  }
  const plan = setup('endurance', hard, 0);
  // Frozen 165 session.
  Reflect.deleteProperty(plan.team, 'enduranceRampMs');
  plan.limit.capacity = 12;
  let score = initial();
  for (let i = 0; i < 200; i++) score = attempt(plan, score, 85000 + i * 100, true);
  expect(score.points).toBe(plan.limit!.capacity);
  expect(score.done).toBe(true);
  Reflect.deleteProperty(plan, 'limit');
  expect(attempt(plan, { ...score, done: false }, 111000, true).points).toBe(score.points + 2);
  const timed = setup('speed', hard, 100);
  expect(practiceLimit(timed)).toBeLessThan(60000);
  const limit = practiceLimit(timed);
  expect(practiceReplay(timed, 'idle', limit, [[0, 2, 0]])).toMatchObject({
    done: true,
    passed: 0,
  });
  expect(() => practiceReplay(timed, 'idle', limit + 100, [[0, 2, 0]])).toThrow();
  Reflect.deleteProperty(timed, 'limit');
  expect(practiceLimit(timed)).toBe(600000);
});

it('replays every save until the timer ends at any level', () => {
  const seed = 'workload';
  for (const level of [1, 20, 50, 92, 100]) {
    const plan = setup('endurance', {...hard,seconds:360,series:1}, level);
    const moves: PracticeMove[] = [];
    const offsets = getSessionPhaseOffsets(seed);
    let flight = 0,
      ready = 0,
      score = initial();
    for (let tap = 200; tap < practiceLimit(plan) && !score.done; tap += 20) {
      if (tap < ready) continue;
      const index = moves.length + 1;
      const shooter = tap - flight;
      const shot = classicShot({
        attack: plan.team,
        defense: plan.team,
        sceneMs: tap,
        shooterMs: shooter,
        offsets,
        index,
        seed: deriveShotSeed(seed, 1, index),
      });
      if (shot.result.type !== 'save') continue;
      moves.push([tap, shooter, 0]);
      flight += shot.flightMs;
      ready = Math.max(nextAttemptMs(plan, tap, shot.flightMs), tap + shot.flightMs + 180);
      score = attempt(plan, score, tap, true);
    }
    const result = practiceReplay(plan, seed, practiceLimit(plan), moves);
    expect(result.points).toBe(score.points);
    expect(result.done).toBe(true);
    expect(result.ms).toBe(360000);
    if (level < 92) expect(result.saves).toBeLessThan(plan.target);
    else expect(result.saves).toBeGreaterThanOrEqual(plan.target);
    expect(result.saves).toBe(moves.length);
    expect(result.points).toBe(result.saves);
    expect(score.done).toBe(false);
    expect(() => practiceReplay(plan,seed,360001,moves)).toThrow();
  }
});

it('enforces recovery only on new endurance plans, including fatigue and form', () => {
  const plan = setup('endurance', {seconds:360, intensity:2}, 50);
  const first = classicShot({attack:plan.team, defense:plan.team, sceneMs:200, shooterMs:200,
    offsets:getSessionPhaseOffsets('rest'), seed:deriveShotSeed('rest',1,1), index:1});
  const t = 201 + first.flightMs;
  const moves: PracticeMove[] = [[200,200,0],[t,201,0]];
  expect(() => practiceReplay(plan,'rest',t,moves)).toThrow();
  expect(setup('endurance',{seconds:360,intensity:2},100,80).limit.intervalMs).toBeGreaterThan(1905);
  expect(setup('endurance',{seconds:360,intensity:2},100,0,75).limit.intervalMs).toBeGreaterThan(1905);
  expect(setup('endurance',{seconds:180,intensity:1},20).limit.intervalMs).toBeGreaterThan(3333);
  Reflect.deleteProperty(plan.limit, 'intervalMs');
  expect(practiceReplay(plan,'rest',t,moves).shots).toBe(2);
});

it('requires earlier positioning against a fast shot with weak defense', () => {
  const displacement = (level: number, tired = 0) => {
    const plan = setup('defense', hard, level, tired);
    const guard = defense(plan, 'reaction');
    const { release } = guard(0);
    guard(release, 1);
    return guard(release + 100).keeper - middle;
  };
  expect(displacement(0)).toBeLessThan(20);
  expect(displacement(100)).toBeGreaterThan(50);
  expect(displacement(100, 80)).toBeLessThan(displacement(100));
});
it('keeps the hardest course tight at 92 and forgives four short releases at 100', () => {
  for (let i = 0; i < 100; i++) {
    const seed = 'test' + i;
    for (const level of [92, 100]) {
      const plan = setup('speed', hard, level);
      const gates = course(plan, seed);
      const run = slalom(plan, gates, seed);
      let passed = 0, release = 0;
      while (!run.score.done) {
        if (run.score.passed !== passed && run.score.passed % 4 === 0 && level === 100)
          release = 12;
        passed = run.score.passed;
        const gate = gates[passed % 6]!;
        const x = gate.x - run.position.x, y = gate.y - run.position.y;
        const length = Math.hypot(x, y) || 1;
        run.step(release-- > 0 ? { held: false, x: 0, y: 0 } : { held: true, x: x / length, y: y / length });
      }
      expect(run.score.passed, seed).toBe(18);
      const reserve = plan.limit.slalomMs - run.ms;
      if (level === 92) expect(reserve).toBeLessThan(2100);
      else expect(reserve).toBeGreaterThan(200);
    }
  }
});

it('retains the original cutoff for a frozen version 164 series', () => {
  const plan = setup('defense', { shots: 22 }, 20);
  Reflect.deleteProperty(plan.limit, 'series');
  plan.limit.capacity = 12;
  expect(practiceReplay(plan, 'old', 90000, [])).toMatchObject({shots:12,done:true});
});

it('applies the pad gap on a one-timer and lets a small shift stop the puck', () => {
  const plan = setup('defense', hard, 100);
  const play = (offset: number) => {
    const guard = defense(plan,'pass');
    let f = guard(0);
    while(f.source === f.shooter && !f.done) f = guard(f.impact + feedbackMs);
    expect(f.source).not.toBe(f.shooter);
    guard(f.release - 400, 0.5 + (f.aim + offset - middle) / (2 * goalLimit));
    return guard(f.impact).result;
  };
  expect(play(0)).toBe('goal');
  expect(play(5)).toBe('save');
  expect(setup('defense',hard,20).limit.series!.gap).toBeGreaterThan(plan.limit.series!.gap);
});

it('slows a fatigued goalie after a save, while a rested fast goalie can reposition', () => {
  function distance(level: number, fatigue: number) {
    const plan = setup('defense',hard,level,fatigue);
    const guard = defense(plan,'transition');
    const f = guard(0);
    const start = f.impact + feedbackMs;
    guard(0,0.5+(f.aim-middle)/(2*goalLimit));
    const hit = guard(f.impact);
    expect(hit.result).toBe('save');
    guard(start,hit.keeper>middle?0:1);
    return Math.abs(guard(start+500).keeper-hit.keeper);
  }
  expect(distance(50,80)).toBeLessThan(distance(50,0));
  expect(distance(50,0)).toBeLessThan(distance(100,0));
});

it('does not double late saves or stop a weak keeper at the previous score limit', () => {
  const plan = setup('endurance',{seconds:90,intensity:2},1);
  let score = initial();
  for(let i=0;i<60;i++) score=attempt(plan,score,i*1500,true);
  expect(score).toMatchObject({saves:60,points:60,done:false});
  expect(attempt(plan,score,90000,true)).toBe(score);
  expect(reward(plan,0,{...score,saves:0})).toBe(0);
  expect(reward(plan,0,{...score,saves:2})).toBeGreaterThan(reward(plan,0,{...score,saves:1}));
});

it('ramps down skating smoothly only for new endurance plans', () => {
  const {team}=setup('endurance',{},50);
  const start=team.goalieFirst, ramp=team.enduranceRampMs!;
  expect(classicKeeperSlowdown(team,start)).toBe(0);
  expect(classicKeeperSlowdown(team,start+ramp/2)).toBeCloseTo(0.075);
  expect(classicKeeperSlowdown(team,start+ramp)).toBeCloseTo(0.15);
  expect(classicKeeperTime(team,start+ramp)).toBeCloseTo(start+ramp*0.925);
  expect(setup('endurance',{},100).team.enduranceRampMs).toBeGreaterThan(ramp);
  expect(setup('defense',{},50).team.enduranceRampMs).toBeUndefined();
});

it('separates the full target quote from earned credits beyond the physical limit', () => {
  const high = setup('speed', {cones: 49}, 20);
  const low = setup('speed', {cones: 30}, 20);
  expect(fullReward(high, 0)).toBeGreaterThan(fullReward(low, 0));
  const score = {...initial(), passed: 12};
  expect(reward(high, 0, score)).toBe(reward(low, 0, score));
  expect(reward(high, 0, {...score, passed: 49})).toBeLessThan(fullReward(high, 0));
  expect(fullReward(high, 623999)).toBe(1);
});

it.each([
  ['speed', { cones: 49 }],
  ['speed', { exercise: 1, route: 2, gap: 2, laps: 3 }],
  ['defense', { shooters: 5, shots: 30, puck: 2 }],
  ['endurance', { intensity: 2, seconds: 360 }],
] as const)('charges intensity on active time, even without successful actions in %s', (skill, options) => {
  const plan = setup(skill, options, 20);
  const event = { kind: 'goalie', skill, shots: 0, quality: 0, activeMs: 30000 } as const;
  const legacy = amateurActivity(event);
  const hard = amateurActivity({...event, ...drillEffort(plan)});
  expect(legacy.goalie.total).toBeCloseTo(0.2);
  expect(hard.goalie.total).toBeGreaterThan(legacy.goalie.total);
  expect(hard.skills).toEqual(legacy.skills);
  expect(amateurActivity({...event, ...drillEffort(plan), activeMs: 15000}).goalie.total)
    .toBeCloseTo(hard.goalie.total / 2);
});
