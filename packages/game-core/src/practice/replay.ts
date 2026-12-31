import { classicShot } from '../amateurClassic.js';
import { deriveShotSeed, getSessionPhaseOffsets } from '../session.js';
import { DRIFT_DT } from '../caretaker/drift.js';
import { nextAttemptMs, attempt, initial, type Plan, type Score } from './drills.js';
import { defense, feedbackMs } from './motion.js';
import { slalom, course, released } from './slalom.js';

// Speed: [tick, dx, dy]. Defense: [scene ms, slider, 0]. Endurance: [tap ms, shooter ms, 0].
export type PracticeMove = [number, number, number];
export const practiceLimit = (plan: Plan) =>
  plan.skill === 'endurance'
    ? plan.duration * plan.series
    : plan.chase
      ? plan.duration
      : plan.skill === 'defense'
        ? 100000
        : (plan.limit?.slalomMs ?? 600000);
function verify(condition: boolean) {
  if (!condition) throw new RangeError('Invalid practice trace');
}
export function practiceReplay(
  plan: Plan,
  seed: string,
  elapsed: number,
  moves: PracticeMove[],
): Score {
  return practiceReplayWithDistance(plan, seed, elapsed, moves).score;
}

// Manual travel is measured in full traversals, prior to the training wear discount.
export function practiceReplayWithDistance(
  plan: Plan,
  seed: string,
  elapsed: number,
  moves: PracticeMove[],
): { score: Score; goalieDistance: number | null } {
  verify(Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= practiceLimit(plan) + 0.01);
  let prev = -1;
  for (const [t, x, y] of moves) {
    verify(Number.isFinite(t) && Number.isFinite(x) && Number.isFinite(y) && t >= 0 && t > prev);
    prev = t;
  }
  if (plan.skill === 'speed') {
    const run = slalom(plan, course(plan, seed), seed);
    const ticks = Math.round(elapsed / (DRIFT_DT * 1000));
    let index = 0,
      control = released;
    for (let i = 0; i < ticks; i++) {
      verify(!run.score.done);
      const next = moves[index];
      if (next && next[0] === i) {
        const [, x, y] = next;
        // Holding the stick centered brakes differently from releasing it.
        const braking = x === 2 && y === 0;
        verify(braking || Math.hypot(x, y) <= 1.000001);
        control = { x: braking ? 0 : x, y, held: x !== 0 || y !== 0 };
        index++;
      }
      run.step(control);
    }
    verify(index === moves.length && Math.abs(run.ms - elapsed) < 1);
    return { score: { ...run.score, ms: run.ms }, goalieDistance: run.goalieDistance };
  }
  if (plan.skill === 'defense') {
    const frame = defense(plan, seed);
    for (const [t, x, y] of moves) {
      verify(t <= elapsed && x >= 0 && x <= 1 && y === 0);
      frame(t, x);
    }
    const f = frame(elapsed);
    return {
      score: { ...f.score, ms: Math.min(elapsed, f.impact + feedbackMs) },
      goalieDistance: f.goalieDistance,
    };
  }
  let score = initial(),
    flight = 0,
    last = 0;
  const offsets = getSessionPhaseOffsets(seed);
  for (const [tap, shooter, y] of moves) {
    verify(
      !score.done && tap < practiceLimit(plan) &&
        tap <= elapsed &&
        tap >= last - (plan.limit?.intervalMs ? 0 : 1) &&
        shooter >= 0 &&
        Math.abs(tap - flight - shooter) < 80 &&
        y === 0,
    );
    const index = score.shots + 1;
    const shot = classicShot({
      attack: plan.team,
      defense: plan.team,
      sceneMs: tap,
      shooterMs: shooter,
      offsets,
      index,
      seed: deriveShotSeed(seed, 1, index),
    });
    score = attempt(plan, score, tap, shot.result.type === 'save');
    last = nextAttemptMs(plan, tap, shot.flightMs);
    flight += shot.flightMs;
  }
  return {
    score: {
      ...score,
      ms: score.done ? Math.min(elapsed, last) : elapsed,
      done: score.done || elapsed >= practiceLimit(plan),
    },
    goalieDistance: null,
  };
}
