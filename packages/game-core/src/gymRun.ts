export const routines = [
  {
    name: 'Смешанная тренировка',
    description: 'Ровные участки, прыжки и короткие подъёмы.',
    run: [0, 0, 0, 0, 0, 0],
    target: 128,
  },
  {
    name: 'Холмы',
    description: 'Два подъёма на 5% и 7% с передышкой между ними.',
    run: [0, 5, 0, 7, 3, 0],
    target: 119,
  },
  {
    name: 'Затяжной подъём',
    description: 'Уклон растёт с 2% до 8%. На финише дорожка ровная.',
    run: [0, 2, 4, 6, 8, 0],
    target: 116,
  },
];
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
function trainingPlan(seed: number, seconds: number): { kind: string; at: number }[] {
  if (seconds === 15) {
    const pair = seed % 2 ? ['jump', 'hill'] : ['hill', 'jump'];
    return ['offer', ...pair, 'finish'].map((kind, i) => ({ kind, at: [2, 6, 9, 12.5][i]! }));
  }
  if (seconds > 30) {
    const first = trainingPlan(seed, 30).slice(0, -1);
    return [
      ...first,
      { kind: 'rest', at: 27 },
      ...trainingPlan(seed + 1, seconds - 30).map((e) => ({ ...e, at: e.at + 30 })),
    ];
  }
  let x = seed >>> 0;
  const rand = () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
  const specials = seed % 2 ? ['jump', 'hill'] : ['hill', 'jump'];
  return ['offer', ...specials, 'rest', 'offer', rand() < 0.5 ? 'hill' : 'jump', 'finish'].map(
    (kind, i) => ({
      kind,
      at: [3, 8.5, 11.4, 14.4, 17.7, 23.2, 26][i]! + rand() * 0.45,
    }),
  );
}
// Linear speed decay lets the preview integrate each stage at its midpoint.
// Unscheduled climbs and mistakes can only reduce the reachable distance.
function speedLimit(fitness: number, readiness: number, elapsed: number, slope: number) {
  const peak = 16 + 15.5 * fitness;
  const decay = ((6 - 2 * fitness) * elapsed) / 60;
  return ((peak - decay) * (1 - 0.017 * slope) * readiness) / 3.6;
}

export type AthleteInput = {
  strength: number;
  endurance: number;
  fatigue: number;
  local: number;
  attempts: number;
};
export type RunConfig = { exercise: 'run'; program: number; seconds: number; pace: number };
export function ready(daily: number, local: number) {
  return (1 - 0.0025 * daily) * (1 - 0.004 * local);
}
export function startRun(config: RunConfig, player: AthleteInput, runSeed: number, adaptive = true) {
  const { program, seconds, pace } = config;
  const { fatigue, local: runFatigue } = player;
  const end = 20 + 0.8 * player.endurance;
  const pulse = [70, 74, 79, 85, 92, 100],
    i = Math.min(4, Math.floor(fatigue / 20));
  const initialPulse = pulse[i]! + (pulse[i + 1]! - pulse[i]!) * (fatigue / 20 - i);
  const fitness = clamp((end - 20) / 80, 0, 1);
  const factors = [1, 1, 1, 1, 1, 0.95, 0.9, 0.82, 0.75, 0.67, 0.6];
  const f = clamp(fatigue, 0, 100) / 10,
    k = Math.floor(f);
  const reserve = factors[k]! + (f - k) * ((factors[k + 1] ?? 0.6) - factors[k]!);
  const { run } = routines[program]!;
  const target = Math.round((seconds * pace) / 3.6);
  const available = ready(fatigue, runFatigue);
  const stages = run.map((slope, i) => ({
    slope,
    start: (i * seconds) / 6,
    end: ((i + 1) * seconds) / 6,
  }));
  const maxDistance = stages.reduce(
    (total, stage) =>
      total +
      (stage.end - stage.start) *
        speedLimit(fitness, available, (stage.start + stage.end) / 2, stage.slope),
    0,
  );
  return {
    duration: seconds,
    time: 0,
    stage: 0,
    used: -1,
    speedLimit: 0,
    success: 0,
    misses: 0,
    offTrack: 0,
    feedback: '',
    until: 0,

    pace,
    beltFactor: 0.72 + (0.28 * pace) / 15,
    plan: trainingPlan(runSeed, seconds),
    event: 0,
    restUntil: 0,
    drill: 'run',
    remaining: 0,
    bursts: 0,
    jumps: 0,
    slides: 0,
    contact: null as null | { foot: number; time: number },
    serial: 0,
    fitness,
    readiness: available,
    maxDistance,
    distanceLimit: 0,
    reserve,
    target,
    stages,
    started: false,
    offset: 0,
    nextFoot: 0,
    flash: null as null | (ReturnType<typeof footprint> & { time: number }),
    restPulse: initialPulse,
    pulseRise: (5.5 + fitness) * (1 - 0.003 * runFatigue),
    pulseRecovery: 5.5 - 2.6 * fitness,
    burstHeat: 0,
    adaptive,
    recovering: false,
    relaxedStep: false,
    pulse: initialPulse,
    peak: initialPulse,
    breathless: false,
    breathlessTime: 0,
    distance: 0,
    speed: 0,
    topSpeed: 0,
    cadence: 0,
    stride: 1,
    effort: 0,
    travel: 0,
    lastFoot: -1,
    lastStep: -5,
    stumbles: 0,
  };
}
export type RunState = ReturnType<typeof startRun>;
function footprint(foot: number, offset: number) {
  const x = 200 + (foot ? 1 : -1) * (45 + offset * 0.12);
  return { x, y: 297 + offset, foot, r: 36 + offset * 0.042 };
}
export function targets(g: RunState) {
  if (!g.started) return [footprint(0, 104), footprint(1, 104)];
  if (g.drill === 'jump') return [footprint(0, g.offset), footprint(1, g.offset)];
  if (g.drill === 'rest' && g.time < g.restUntil) return [];
  const normal = footprint(g.nextFoot, g.offset);
  if (g.drill === 'offer') return [normal, { ...footprint(1 - g.nextFoot, g.offset), gold: true }];
  return [{ ...normal, gold: g.drill === 'burst' }];
}
export function hitFoot(g: RunState, x: number, y: number) {
  const hit = targets(g).find((p) => Math.hypot(p.x - x, p.y - y) <= p.r + 12);
  return hit?.foot ?? null;
}
export function canvasPoint(
  rect: { width: number; height: number; left: number; top: number },
  x: number,
  y: number,
) {
  const k = Math.min(rect.width / 400, rect.height / 600);
  return {
    x: 200 + (x - rect.left - rect.width / 2) / k,
    y: 300 + (y - rect.top - rect.height / 2) / k,
  };
}
function enter(g: RunState, kind: string) {
  g.drill = kind;
  g.remaining = kind === 'hill' ? 3 : kind === 'burst' ? 6 : 0;
  g.offset = 0;
  g.serial++;
  g.contact = null;
  g.restUntil = 0;
  g.flash = null;
}
export function incline(g: RunState) {
  return g.drill === 'hill' ? Math.max(6, g.stages[g.stage]!.slope) : g.stages[g.stage]!.slope;
}
function heat(g: RunState, amount: number) {
  g.burstHeat += (amount * (1.15 - 0.3 * g.fitness)) / g.reserve;
}
function mark(g: RunState, points: number, reason: string) {
  if (points) g.success++;
  else g.misses++;
  g.feedback = reason;
  g.until = g.time + 0.28;
}
export const recoveryBeat = 0.6;
export function runTick(g: RunState, seconds: number) {
  const prev = g.time;
  g.time = clamp(seconds, prev, g.duration);

  let t = prev;
  while (t < g.time) {
    const s = g.stages[Math.min(5, Math.floor(t / (g.duration / 6)))]!;
    const until = Math.min(g.time, s.end, t + 1 / 120),
      dt = until - t;
    if (g.started && (g.plan[g.event]?.at ?? Infinity) <= until) enter(g, g.plan[g.event++]!.kind);
    if (g.contact && until - g.contact.time > 0.21) g.contact = null;
    const age = (t + until) / 2 - g.lastStep;
    const grace = clamp(1.16 / Math.max(0.1, g.cadence), 0.34, 0.9);
    const rhythm = g.cadence * Math.exp(-Math.max(0, age - grace) * 6);
    // Effort trails changes in cadence. Keep the cost of sprinting even when winded.
    g.effort += (rhythm - g.effort) * (1 - Math.exp(-dt / 0.85));
    const slope = g.drill === 'hill' ? Math.max(6, s.slope) : s.slope;
    // Warm up quickly, then follow sustained effort. A fading cadence delays recovery.
    const moving = Math.min(1, g.effort);
    const baseline = g.restPulse + moving * Math.max(0, 92 - g.restPulse);
    const work =
      g.drill === 'rest'
        ? 0
        : ((11 + 0.8 * slope) * (1.23 - 0.46 * g.fitness) * g.effort ** 2) / g.reserve;
    const demand = baseline + work;
    const warmup = clamp((92 - g.pulse) / 22, 0, 1);
    const tau = demand > g.pulse ? g.pulseRise * (1 - 0.78 * warmup) : g.pulseRecovery;
    const heatReleased = g.burstHeat * (1 - Math.exp(-dt / 0.25));
    g.burstHeat -= heatReleased;
    g.pulse = clamp(
      g.pulse + (demand - g.pulse) * (1 - Math.exp(-dt / tau)) + heatReleased,
      g.restPulse,
      200,
    );
    g.peak = Math.max(g.peak, g.pulse);
    g.breathless = g.pulse >= (g.breathless ? 150 : 180);
    if (g.adaptive) {
      g.recovering = g.pulse >= (g.recovering ? 150 : 155);
      if (g.recovering) g.relaxedStep = true;
    }
    if (g.breathless) g.breathlessTime += dt;
    const boost = g.drill === 'burst' ? 1.32 : g.drill === 'finish' ? 1.15 : 1;
    // Integrate the maximum distance independently of input, including bonus moves.
    const terrain = 1 - 0.017 * slope;
    const elapsed = (t + until) / 2;
    const ceiling = speedLimit(g.fitness, g.readiness, elapsed, slope);
    g.speedLimit = ceiling;
    g.distanceLimit += ceiling * dt;
    const target =
      rhythm *
      g.stride *
      1.72 *
      (1 + 0.76 * g.fitness ** 2) *
      terrain *
      (g.breathless ? 0.39 : boost);
    const old = g.speed;
    g.speed = Math.min(ceiling, old + (target - old) * (1 - Math.exp(-dt / 0.38)));
    g.topSpeed = Math.max(g.speed, g.topSpeed);
    g.distance = Math.min(g.distanceLimit, g.distance + (old + g.speed) * 0.5 * dt);
    if (g.started) {
      const pace: Record<string, number> = {
        offer: 135,
        jump: 135,
        hill: 163,
        rest: 185,
        burst: 370,
      };
      const velocity = g.beltFactor * (pace[g.drill] ?? 180 + g.speed * 25);
      // Keep the current print slow until it is consumed, even if pulse drops mid-step.
      const relaxed = g.relaxedStep && g.drill !== 'burst';
      const movement = dt * (relaxed ? Math.min(velocity, 210 / 0.8) : velocity);
      g.travel += movement;
      if (until >= g.restUntil) g.offset += movement;
      if (g.offset >= 210) {
        g.relaxedStep = g.recovering;
        g.serial++;
        if (g.drill === 'offer') {
          enter(g, 'run');
          t = until;
          continue;
        }
        if (['jump', 'burst', 'hill'].includes(g.drill)) enter(g, 'run');
        else g.offset -= 210;
        g.nextFoot = 1 - g.nextFoot;
        g.speed *= 0.65;
        g.cadence *= 0.65;
        mark(g, 0, 'Пропуск');
      }
    }
    t = until;
  }

  g.stage = Math.min(5, Math.floor(g.time / (g.duration / 6)));
}
export function runPress(g: RunState, foot: number, dy = 0) {
  const kind = g.drill;
  if (g.time < g.restUntil) return;
  if (kind === 'hill' && (!(dy >= 40) || foot !== g.nextFoot)) return;
  if (kind === 'jump') {
    if (!g.contact || g.contact.foot === foot) {
      g.contact = { foot, time: g.time };
      return;
    }
    g.contact = null;
  }
  const take = kind === 'offer' && foot !== g.nextFoot;

  const gap = g.time - g.used;
  g.used = g.time;
  if (gap < 0.14 || (g.started && foot !== g.nextFoot && !take && kind !== 'jump')) {
    g.stumbles++;
    g.cadence *= 0.68;
    mark(g, 0, gap < 0.14 ? 'Слишком часто' : 'Смени ногу');
    return;
  }
  const interval = g.time - g.lastStep;
  const cadence = interval > 1.2 ? 1 : Math.min(3.65, 1 / interval);
  g.cadence = interval > 1.2 ? 1 : g.cadence * 0.28 + cadence * 0.72;
  g.stride = clamp(1 - (0.265 - interval) * 5, 0.35, 1);
  const hitOffset = g.offset;
  g.serial++;
  if (take) {
    enter(g, 'burst');
    heat(g, 5);
  } else if (kind === 'offer') enter(g, 'run');
  else if (kind === 'burst') {
    heat(g, 3.8);
    if (--g.remaining === 0) {
      g.bursts++;
      if (!g.breathless) g.distance = Math.min(g.distanceLimit, g.distance + 3);
      enter(g, 'run');
    }
  } else if (kind === 'hill') {
    g.slides++;
    if (--g.remaining === 0) enter(g, 'run');
  } else if (kind === 'jump') {
    g.jumps++;
    g.distance = Math.min(g.distanceLimit, g.distance + 1.2);
    enter(g, 'run');
  } else if (kind === 'rest') g.restUntil = g.time + 0.68;
  g.flash = { ...footprint(foot, g.started ? hitOffset : 104), time: g.time };
  g.offset = 0;
  g.nextFoot = 1 - foot;
  g.started = true;
  g.lastFoot = foot;
  g.relaxedStep = g.recovering;
  g.lastStep = g.time;

  mark(
    g,
    1,
    kind === 'burst' && g.drill === 'run' ? 'Серия!' : kind === 'jump' ? 'Прыжок!' : 'Шаг',
  );
}

export function runQuality(g: RunState) {
  const possible = g.plan.reduce(
    (sum, e) => sum + (e.kind === 'hill' ? 3 : e.kind === 'jump' ? 1 : 0),
    0,
  );
  const distance = Math.min(1, g.distance / g.target);
  const accuracy = g.success / Math.max(1, g.success + g.misses + (g.offTrack || 0));
  const drills = possible ? Math.min(1, (g.slides + g.jumps) / possible) : accuracy;
  const breathing = g.success ? Math.max(0, 1 - g.breathlessTime / (g.duration ?? 30)) : 0;
  const coverage = Math.min(1, distance * 2);
  const score = coverage * (distance * 60 + accuracy * 20 + drills * 10 + breathing * 10);
  const efficiency = g.success ? Math.min(distance < 1 ? 99 : 100, Math.round(score)) : 0;
  return { distance, accuracy, drills, breathing, coverage, efficiency };
}

export function runPlan(config: RunConfig, p: AthleteInput) {
  const terrain = [1, 1.22, 1.4][config.program]!;
  const relative = config.pace / ((105 + 0.4 * p.endurance) * 0.12);
  const volume = config.seconds / 30;
  const work = volume ** 0.9 * terrain * Math.min(relative, 1.22) ** 1.35;
  const local = Math.min(60, 2 + 10 * volume * terrain * relative ** 1.45);
  const rewards = [13, 11, 9, 6, 3, 1, 0],
    pos = Math.min(6, p.local / 15),
    i = Math.min(5, Math.floor(pos));
  const repeat = Math.min(
    (rewards[i]! + (pos - i) * (rewards[i + 1]! - rewards[i]!)) / 13,
    [1, 1, 1, 0.65, 0.35, 0.15, 0.04][p.attempts] ?? 0,
  );
  return { quality: Math.min(1, (10 * work) / 13) * repeat, local };
}
