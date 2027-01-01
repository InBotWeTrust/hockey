import { amateurActivity } from '../src/amateurActivity.js';
import { it, expect } from 'vitest';
import {
  gymSession,
  gymIntensity,
  gymPlan,
  replayGym,
  treadmill,
  type GymAttempt,
  type GymTouch,
} from '../src/gym.js';
const athlete = { strength: 0, endurance: 0, fatigue: 0, local: 0, attempts: 0 };
const attempt = {
  athlete,
  seed: 9,
  config: { exercise: 'run', program: 0, pace: 12, seconds: 15 },
} satisfies GymAttempt;
it('uses the rookie baseline, fitness, daily load and treadmill-only repeats', () => {
  const g = gymSession(attempt).run!;
  expect(g.fitness).toBe(0);
  expect(g.pulse).toBe(70);
  const repeat = { ...attempt, athlete: { ...athlete, local: 60, attempts: 5, fatigue: 60 } };
  expect(gymPlan(repeat).quality).toBeLessThan(gymPlan(attempt).quality);
  expect(gymPlan(repeat).capacity).toBeLessThan(gymPlan(attempt).capacity);
  expect(replayGym(attempt, [])).toBeNull();
});
it.each([15, 30, 45, 60])(
  'replays the original moving targets and gestures for %i seconds',
  (seconds) => {
    for (const program of [0, 1, 2]) {
      const a = { ...attempt, config: { ...attempt.config, seconds, program } };
      const g = gymSession(a),
        log: GymTouch[] = [];
      for (let at = 0; !g.advance(at); at += 390) {
        const run = g.run!;
        for (const { x, y } of treadmill.targets(run).slice(0, run.drill === 'jump' ? 2 : 1)) {
          const t = { at, x, y };
          log.push(t);
          g.touch(t);
          if (run.drill === 'hill') {
            const swipe = { ...t, y: y + 60, swipe: true };
            log.push(swipe);
            g.touch(swipe);
          }
        }
      }
      const result = g.result()!;
      expect(result.quality).toBeGreaterThan(0);
      expect(result.quality).toBeLessThanOrEqual(1);
      expect(g.run!.jumps + g.run!.slides).toBeGreaterThan(0);
      expect(replayGym(a, log)).toEqual(result);
      expect(() => replayGym(a, log.reverse())).toThrow();
    }
  },
);
it('limits a single set by actual strength and load, including the final rebound', () => {
  const attempt = {
    athlete,
    config: { exercise: 'barbell', weight: 40, goal: 8 },
    seed: 3,
  } satisfies GymAttempt;
  expect(gymPlan(attempt).capacity).toBe(5);
  const g = gymSession(attempt),
    log: GymTouch[] = [];
  let bounce = false;
  for (let at = 0; at < 60000 && !g.advance(at); at += 100) {
    const p = g.press!;
    if (p.phase === 'lower' && p.age > p.impactAt && p.height > 0) bounce = true;
    if (p.phase === 'ready' || p.phase === 'lift') {
      const t = { at, x: 0, y: 0 };
      log.push(t);
      g.touch(t);
    }
  }
  expect(bounce).toBe(true);
  expect(g.result()).toMatchObject({ volume: 5, completed: false });
  expect(replayGym(attempt, log)).toEqual(g.result());
  expect(replayGym(attempt, log.slice(0, 1))).toBeNull();
  expect(gymPlan({ ...attempt, athlete: { ...athlete, local: 85 } }).capacity).toBe(0);
  expect(gymPlan({ ...attempt, athlete: { ...athlete, strength: 50 } }).capacity).toBe(8);
});
it('limits partial running credit by metres covered and a physically possible preview', () => {
  const a = { ...attempt, config: { ...attempt.config, pace: 24 } };
  const plan = gymPlan(a);
  const score = replayGym(a, [
    { at: 0, x: 143, y: 401 },
    { at: 400, x: 250, y: 369 },
  ])!;
  const base = treadmill.runPlan(a.config, athlete).quality;
  expect(score.quality).toBeLessThanOrEqual((base * score.volume) / score.targetVolume);
  expect(plan.quality).toBeLessThanOrEqual(
    (base * gymSession(a).run!.maxDistance) / score.targetVolume,
  );
});

it.each([
  { exercise: 'barbell', goal: 12, weight: 120 },
  { exercise: 'run', program: 2, seconds: 60, pace: 24 },
] as const)('adds at most a quarter to general fatigue without crediting unearned work for $exercise', (config) => {
  const event = { kind: 'gym', exercise: config.exercise, quality: 0.3 } as const;
  const base = amateurActivity(event);
  const hard = amateurActivity({ ...event, intensity: gymIntensity(config) });
  expect(base.player).toEqual({ total: 6, floor: 2 });
  expect(hard.player).toEqual({ total: 7.5, floor: 2.5 });
  expect(hard.skills).toEqual(base.skills);
  expect(gymPlan({ ...attempt, config }, true).quality).toBeGreaterThan(gymPlan({ ...attempt, config }).quality);
});

it('allows a slower step at high pulse without changing legacy attempts or awarding free distance', () => {
  function sample(version: number) {
    const s = gymSession({ ...attempt, version, config: { ...attempt.config, pace: 24 } });
    s.touch({ at: 0, x: 143, y: 401 });
    const g = s.run!;
    Object.assign(g, { pulse: 172, cadence: 3, effort: 3, speed: 4 });
    s.advance(760);
    return g;
  }
  expect(sample(169).misses).toBe(1);
  expect(sample(171).misses).toBe(0);
  expect(sample(171).distance).toBeLessThan(3.5);
});

it('warns at 155, keeps the recovery cue until below 150, and replays adaptive runs', () => {
  const input = { ...attempt, version: 171 };
  const game = gymSession(input);
  const g = game.run!;
  const touches: GymTouch[] = [];
  let next = 0;
  let warned = false;
  let recovered = false;
  for (let at = 0; !game.advance(at); at += 10) {
    if (!warned && g.recovering) {
      expect(g.pulse).toBeGreaterThanOrEqual(155);
      expect(g.pulse).toBeLessThan(156);
      warned = true;
    }
    if (warned && !g.recovering && !recovered) {
      expect(g.pulse).toBeLessThan(150);
      recovered = true;
    }
    if (at < next) continue;
    const target = treadmill.targets(g)[0];
    if (!target) continue;
    const touch = { at, x: target.x, y: target.y };
    game.touch(touch);
    touches.push(touch);
    next = at + (g.recovering ? 600 : 280);
  }
  expect(warned && recovered).toBe(true);
  expect(replayGym(input, touches)).toEqual(game.result());
});
