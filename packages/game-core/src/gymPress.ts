import { ready, type AthleteInput } from './gymRun.js';
export const zone = { low: 0.38, high: 0.64 };
export const stuck = (g: PressState) =>
  g.phase === 'lift' && g.height >= zone.low && g.height < zone.high;
// Integrate across both boundaries, even when a tap or frame straddles one.
function move(h: number, distance: number, factor: number) {
  const { low, high } = zone;
  const x = h + (factor - 1) * Math.max(0, Math.min(h, high) - low) + distance;
  const end = low + (high - low) * factor;
  return x < low ? Math.max(0, x) : x > end ? high + x - end : low + (x - low) / factor;
}
const gravity = 10.8;
function drop(g: PressState, success: boolean) {
  g.drop = g.height;
  g.impact = Math.sqrt(2 * gravity * g.drop);
  g.impactAt = (success ? 0.04 : 0) + g.impact / gravity;
  change(g, success ? 'lower' : 'fall');
}
function fallingHeight(g: PressState) {
  let t = g.age - g.impactAt;
  if (t < 0)
    return g.drop - 0.5 * gravity * Math.max(0, g.age - (g.phase === 'lower' ? 0.04 : 0)) ** 2;
  for (let v = g.impact * 0.35; v >= 0.26; v *= 0.27) {
    const flight = (2 * v) / gravity;
    if (t < flight) return t * (v - 0.5 * gravity * t);
    t -= flight;
  }
  return 0;
}
export const limit = 2.5;

export const maximum = (p: { strength: number }) => 50 + 1.1 * p.strength;
// A rested single and a fatigued repeat have different load limits.
export function liftCapacity(g: PressState) {
  const cost = 0.03 + (100 - g.end) * 0.0003125;
  return (maximum(g) * ready(g.fatigue, g.barFatigue)) / (1 + g.reps * cost);
}
export function possibleReps(p: PressState) {
  let reps = 0;
  while (reps < p.goal && p.weight <= liftCapacity({ ...p, reps })) reps++;
  return reps;
}
export const ratio = (p: PressState) => p.weight / maximum(p);
export type PressConfig = { exercise: 'barbell'; goal: number; weight: number };
export type PressState = ReturnType<typeof startPress>;
type Phase = 'ready' | 'lift' | 'lower' | 'fall' | 'done';
export function startPress(p: PressConfig, player: AthleteInput) {
  return {
    ...p,
    phase: 'ready' as Phase,
    strength: player.strength,
    end: 20 + 0.8 * player.endurance,
    barFatigue: player.local,
    fatigue: player.fatigue,
    exhausted: false,
    impact: 0,
    impactAt: 0,
    drop: 0,

    reps: 0,
    quality: 0,
    height: 0,
    age: 0,
    lost: 0,
  };
}
export function demand(g: PressState) {
  const r = ratio(g);
  const strain = g.reps * (1.55 - 0.009 * g.end);
  return {
    taps: 2 + 6 * r * r + 0.43 * strain + Math.max(0, g.fatigue - 40) * 0.037,
    drag: 0.035 + 0.048 * r + 0.004 * strain,
  };
}
function change(g: PressState, phase: Phase) {
  g.phase = phase;
  g.age = 0;
}
export function pressTap(g: PressState) {
  if (g.phase === 'ready') change(g, 'lift');
  if (g.phase !== 'lift') return;
  g.height = move(g.height, 1 / demand(g).taps, 1.85 + Math.min(0.32, 0.024 * g.reps));
  const capacity = liftCapacity(g);
  if (g.weight > capacity && g.height >= (0.85 * capacity) / g.weight) {
    g.height = (0.85 * capacity) / g.weight;
    g.exhausted = true;
    drop(g, false);
    return;
  }
  if (g.height >= 1 - 1e-9) {
    g.height = 1;
    g.reps++;
    g.quality += 1 / (1 + g.lost);
    drop(g, true);
  }
}
const durations = { ready: 0, done: 0, lift: limit, lower: 0.9, fall: 0.86 };
export function pressTick(g: PressState, dt: number) {
  while (dt > 0 && durations[g.phase]) {
    const span = durations[g.phase],
      step = Math.min(dt, span - g.age);
    g.age += step;
    dt -= step;
    if (g.phase === 'lift') {
      // Count only height actually lost, excluding time at the bottom.
      const next = move(g.height, -demand(g).drag * step, 1 / 1.7);
      g.lost += g.height - next;
      g.height = next;
    } else if (g.phase === 'lower' || g.phase === 'fall') {
      g.height = fallingHeight(g);
    }
    if (g.age < span) break;
    if (g.phase === 'lift') {
      drop(g, false);
    } else {
      g.height = g.lost = 0;
      change(g, g.phase === 'fall' || g.reps >= g.goal ? 'done' : 'lift');
    }
  }
}

export function pressPlan(g: PressState, reps = g.goal) {
  const r = ratio(g),
    effort = r ** 1.55 * reps * (1 + (60 - g.end) / 240);
  const strain = effort + Math.max(0, reps - 5) * r * 0.35;
  const quality =
    Math.min(1, (4 * r ** 1.65 * reps) / 13) * Math.max(0, 1 - (g.barFatigue / 90) ** 1.25);
  return { quality, local: reps ? 3 + 4.1 * strain : 0 };
}
