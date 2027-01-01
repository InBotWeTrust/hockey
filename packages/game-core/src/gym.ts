import {
  startPress,
  pressTap,
  pressTick,
  pressPlan,
  possibleReps,
  type PressConfig,
} from './gymPress.js';
export * as bench from './gymPress.js';
export type { PressConfig };
import {
  startRun,
  runTick,
  runPlan,
  runQuality,
  runPress,
  hitFoot,
  type RunConfig,
  type AthleteInput,
} from './gymRun.js';
export * as treadmill from './gymRun.js';
export type { AthleteInput, RunConfig };
export type GymConfig = RunConfig | PressConfig;
export type GymAttempt = { version?: number; config: GymConfig; athlete: AthleteInput; seed: number };
export type GymTouch = { at: number; x: number; y: number; swipe?: boolean | undefined };
export type GymResult = {
  quality: number;
  volume: number;
  targetVolume: number;
  completed: boolean;
  activeMs: number;
  local: number;
};
export function gymIntensity(config: GymConfig) {
  return config.exercise === 'barbell'
    ? (config.weight / 120) * (config.goal / 12)
    : (config.pace / 24) * (config.seconds / 60) * (0.6 + config.program * 0.2);
}

export function gymPlan({ config, athlete, seed }: GymAttempt, fullTarget = false) {
  if (config.exercise === 'barbell') {
    const p = startPress(config, athlete);
    const capacity = possibleReps(p);
    return { ...pressPlan(p, fullTarget ? p.goal : capacity), target: p.goal, capacity };
  }
  const g = startRun(config, athlete, seed);
  const plan = runPlan(config, athlete);
  return {
    ...plan,
    quality: fullTarget ? plan.quality : plan.quality * Math.min(1, g.maxDistance / g.target),
    target: g.target,
    capacity: Math.floor(g.maxDistance),
  };
}
function pressSession(config: PressConfig, athlete: AthleteInput) {
  const press = startPress(config, athlete);
  let time = 0,
    last = -100;
  function advance(ms: number) {
    const end = Math.min(Math.floor(ms / 10) * 10, 60000);
    while (time < end && press.phase !== 'done') {
      time += 10;
      pressTick(press, 0.01);
    }
    return press.phase === 'done';
  }
  function touch(t: GymTouch) {
    if (t.swipe || t.at - last < 50 || advance(t.at)) return;
    last = t.at;
    pressTap(press);
  }
  function result(): GymResult | null {
    if (press.phase === 'ready' || !advance(60000) || !press.reps) return null;
    const plan = pressPlan(press, press.reps);
    return {
      quality: plan.quality * Math.min(1, press.quality / press.reps),
      volume: press.reps,
      targetVolume: press.goal,
      completed: press.reps === press.goal,
      activeMs: time,
      local: plan.local,
    };
  }
  return { press, run: undefined, advance, touch, result };
}
export function gymSession({ config, athlete, seed, version = 171 }: GymAttempt) {
  if (config.exercise === 'barbell') return pressSession(config, athlete);
  let time = 0;
  const run = startRun(config, athlete, seed, version >= 171);
  const reward = runPlan(config, athlete);
  let drag: { x: number; y: number; foot: number; serial: number } | undefined;
  // Exactly the same integration boundaries on displays at 60/120 Hz and in replay.
  function advance(ms: number) {
    const end = Math.min(Math.floor(ms / 10) * 10, run.duration * 1000);
    while (time < end) {
      time += 10;
      runTick(run, time / 1000);
    }
    return time >= run.duration * 1000;
  }
  function touch(t: GymTouch) {
    if (advance(t.at)) return;
    const { x, y } = t;
    if (t.swipe) {
      if (drag && drag.serial === run.serial && y - drag.y >= 40 && Math.abs(x - drag.x) < 75)
        runPress(run, drag.foot, y - drag.y);
      drag = undefined;
      return;
    }
    const foot = hitFoot(run, x, y);
    if (foot === null) return;
    if (run.drill === 'hill') drag = { x, y, foot, serial: run.serial };
    else runPress(run, foot);
  }
  function result(): GymResult | null {
    if (!advance(61000) || !run.distance) return null;
    const performance = runQuality(run);
    return {
      quality: reward.quality * Math.min(performance.distance, performance.efficiency / 100),
      volume: run.distance,
      targetVolume: run.target,
      completed: run.distance >= run.target,
      activeMs: time,
      local: reward.local,
    };
  }
  return { run, press: undefined, advance, touch, result };
}
export function replayGym(attempt: GymAttempt, touches: GymTouch[]) {
  const game = gymSession(attempt);
  if (touches.length && touches[0]!.at !== 0) throw new RangeError('Missing first touch');
  let previous = -1;
  for (const t of touches) {
    if (t.at < previous || game.advance(t.at)) throw new RangeError('Invalid gym timeline');
    game.touch(t);
    previous = t.at;
  }
  return game.result();
}
