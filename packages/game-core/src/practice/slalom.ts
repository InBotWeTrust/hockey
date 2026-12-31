import { start, type Gate, type Point } from './course.js';
export { course, start, type Point, type Gate } from './course.js';
import { classicKeeperSlowdown } from '../amateurClassic.js';
import { keeperLaneWidth } from '../goalie/patterns.js';
import { createRng } from '../rng.js';
import { DRIFT_DT as dt, DRIFT_FALL_TICKS, type DriftControl } from '../caretaker/drift.js';
import { accelerationTime, boostPercent, contact, readiness, skatingPace, spacing, sprintLimit } from './coneSpeed.js';
import { initial, type Plan } from './drills.js';

export const coneLifetime = 1450;
const legacySpeed = 284;
export function slalomSpeed(plan: Plan) {
  if (plan.limit?.slalomPace !== undefined) return plan.limit.slalomPace;
  return plan.manualSpeed === undefined ? legacySpeed : skatingPace(plan.manualSpeed) * (plan.limit ? readiness(plan.team) : 1);
}
export type Strike = { point: Point; at: number; dx: number; dy: number };
export const released: DriftControl = { x: 0, y: 0, held: false };

export const stickRadius = 42;
const deadZone = 4;

// Floating stick, in screen pixels like DriftGame. Follow a long swipe so turns fit on a phone.
export function steer(origin: Point, p: Point) {
  const x = p.x - origin.x,
    y = p.y - origin.y;
  const length = Math.hypot(x, y);
  if (length <= deadZone) return { origin, control: released };
  const fraction = Math.min(1, (length - deadZone) / (stickRadius - deadZone));
  const control = { x: (x / length) * fraction, y: (y / length) * fraction, held: true };
  return {
    origin:
      length > stickRadius
        ? { x: p.x - stickRadius * control.x, y: p.y - stickRadius * control.y }
        : origin,
    control,
  };
}

export function crossed(g: Gate, from: Point, to: Point) {
  const axis = g.vertical ? 'x' : 'y',
    along = g.vertical ? 'y' : 'x';
  const a = from[axis] - g[axis],
    b = to[axis] - g[axis];
  if (a === 0 || a * b > 0) return false;
  const at = from[along] + ((to[along] - from[along]) * a) / (a - b);
  return at > g.a[along] && at < g.b[along];
}

export { boostPercent };
const radius = 30;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// Keep targets away from the boards, from the skates and from the previous marker.
function pickTarget(random: ReturnType<typeof createRng>, origin: Point, previous?: Point) {
  const phase = random.next() * Math.PI * 2;
  let fallback: Point | undefined;
  for (let i = 0; i < 48; i++) {
    const angle = phase + i * 2.39996323;
    const x = origin.x + Math.cos(angle) * spacing,
      y = origin.y + Math.sin(angle) * spacing;
    if (x < 88 || x > 484 || y < 193 || y > 588) continue;
    if (!previous || Math.hypot(x - previous.x, y - previous.y) >= 150) return { x, y };
    fallback = { x, y };
  }
  return fallback!;
}

export function slalom(plan: Plan, gates: Gate[], seed = '') {
  let score = initial();
  const position = start(plan),
    velocity = { x: 0, y: 0 };
  const pace = slalomSpeed(plan);
  // Preserve the turning radius (v²/a) when the top speed increases.
  const grip = plan.load
    ? Math.max(1480, plan.load.speed / (plan.limit ? 0.06 : accelerationTime))
    : 1480 * Math.max(1, pace / legacySpeed) ** 2;
  let path = 0;
  let ticks = 0;
  let lastHit = -Infinity;
  const cones = gates.flatMap((g) => [g.a, g.b]);
  let reboundTicks = 0,
    fallTicks = 0;
  let boardArmed = true,
    hitOnce = false;
  let boardHit: { at: number; point: Point; nx: number; ny: number } | undefined;
  const fallen = new Map<
    Point,
    { at: number; direction: number; riseAt: number; dx: number; dy: number }
  >();
  let clean = true;
  const random = createRng(seed);
  let target = plan.chase ? pickTarget(random, position) : undefined;
  let lastContact = 0;
  let windowMs = plan.windowMs,
    until = windowMs;
  const strikes: Strike[] = [];
  function chase(point: Point, ms: number) {
    const hit = ms <= until && Math.hypot(point.x - position.x, point.y - position.y) < contact;
    if (!hit && ms < until) return;
    if (hit) lastContact = ticks;
    const streak = hit ? score.streak + 1 : 0;
    if (hit) {
      const speed = Math.hypot(velocity.x, velocity.y) || 1;
      strikes.push({ point, at: ms, dx: velocity.x / speed, dy: velocity.y / speed });
    }
    score = {
      ...score,
      streak,
      longest: Math.max(streak, score.longest),
      passed: score.passed + Number(hit),
      missed: score.missed + Number(!hit),
    };
    target = pickTarget(random, position, point);
    windowMs = plan.windowMs - Math.min(5, streak) * 50;
    until = ms + windowMs;
  }

  // Separate the skates from solid obstacles and reflect only the incoming component.
  function collide(nx: number, ny: number, depth: number, cone: Point | null, ms: number) {
    position.x += nx * depth;
    position.y += ny * depth;
    const incoming = -(velocity.x * nx + velocity.y * ny);
    if (incoming <= 0) return;
    velocity.x += nx * incoming;
    velocity.y += ny * incoming;
    if (cone) {
      const kick = Math.max(32, incoming * 0.19);
      velocity.x = velocity.x * 0.84 + nx * kick;
      velocity.y = velocity.y * 0.84 + ny * kick;
      fallen.set(cone, { at: ms, direction: nx > 0 ? -1 : 1, riseAt: Infinity, dx: -nx, dy: -ny });
    } else {
      // Use the caretaker rebound, but only a second distinct impact can cause a fall.
      if (!boardArmed || reboundTicks > 0 || incoming < 35) return;
      boardArmed = false;
      boardHit = { at: ms, point: { x: position.x - nx * 37, y: position.y - ny * 34 }, nx, ny };
      if (hitOnce) {
        fallTicks = DRIFT_FALL_TICKS;
        velocity.x = velocity.y = 0;
      } else {
        reboundTicks = 18;
        velocity.x += nx * incoming * 0.72;
        velocity.y += ny * incoming * 0.72;
      }
      hitOnce = !hitOnce;
    }
    lastHit = ms;
    clean = false;
    score = { ...score, streak: 0, collisions: score.collisions + 1 };
  }
  function coneAngle(cone: Point) {
    const fall = fallen.get(cone);
    if (!fall) return 0;
    const age = ticks * dt * 1000 - fall.at;
    const rise = clamp((ticks * dt * 1000 - fall.riseAt) / 260, 0, 1);
    const t = Math.min(1, age / 145);
    const bounce = clamp((age - 145) / 225, 0, 1);
    return (
      fall.direction *
      (90 * t * (2 - t) - 21 * Math.sin(Math.PI * bounce) * (1 - bounce)) *
      (1 - rise * rise)
    );
  }

  function step(control: DriftControl) {
    if (score.done || (!ticks && !control.held)) return;
    const ms = ++ticks * dt * 1000;
    const deadline = plan.chase ? plan.duration : (plan.limit?.slalomMs ?? 600000);
    if (ms >= deadline) {
      score = { ...score, ms: deadline, done: true };
      return;
    }
    while (strikes.length && ms - strikes[0]!.at >= coneLifetime) strikes.shift();
    if (fallTicks > 0) {
      fallTicks--;
      if (target && ms >= until) chase(target, ms);
      return;
    }
    const bouncing = reboundTicks > 0;
    if (bouncing) reboundTicks--;
    const limit = plan.load
      ? sprintLimit(plan.team, plan.load.speed, ticks, lastContact, score.streak, !!plan.limit)
      : pace *
        (1 + boostPercent(score.streak) / 100) *
        (1 - classicKeeperSlowdown(plan.team, ms));
    // The change of edge after contact lets the keeper start the next turn.
    if (plan.load && ticks === lastContact + 1 && lastContact > 0) {
      velocity.x = control.held ? limit * control.x : velocity.x * 0.08;
      velocity.y = control.held ? limit * control.y : velocity.y * 0.08;
    }
    if (control.held && !bouncing && ms - lastHit > 100) {
      // Limited edge grip: tighter turns at low speed, a wider arc at full speed.
      const dx = limit * control.x - velocity.x,
        dy = limit * control.y - velocity.y;
      const amount = Math.min(1, (grip * dt) / Math.hypot(dx, dy));
      velocity.x += amount * dx;
      velocity.y += amount * dy;
    } else {
      const drag = Math.exp(-(bouncing ? 0.5 : 2.85) * dt);
      velocity.x *= drag;
      velocity.y *= drag;
      if (Math.hypot(velocity.x, velocity.y) < 3) velocity.x = velocity.y = 0;
    }
    const speed = Math.hypot(velocity.x, velocity.y);
    if (plan.load && speed > limit) {
      velocity.x *= limit / speed;
      velocity.y *= limit / speed;
    }
    const prev = { ...position };
    position.x += velocity.x * dt;
    position.y += velocity.y * dt;
    for (const cone of cones) {
      const dx = position.x - cone.x,
        dy = position.y - cone.y;
      const distance = Math.hypot(dx, dy);
      const fall = fallen.get(cone);
      if (fall) {
        if (distance < radius + 15) fall.riseAt = Infinity;
        else if (ms - fall.at >= 1350 && fall.riseAt === Infinity) fall.riseAt = ms;
        if (ms - fall.riseAt < 260) continue;
        fallen.delete(cone);
      }
      if (distance < radius) collide(dx / distance, dy / distance, radius - distance, cone, ms);
    }
    // Rounded boards: nearest point on the inner rectangle plus the corner radius.
    const inset = 68;
    const dx = clamp(position.x, 49 + inset, 523 - inset) - position.x;
    const dy = clamp(position.y, 151 + inset, 648 - inset) - position.y;
    const distance = Math.hypot(dx, dy);
    if (distance < inset - 4) boardArmed = true;
    if (distance > inset) collide(dx / distance, dy / distance, distance - inset, null, ms);
    path += Math.hypot(position.x - prev.x, position.y - prev.y);
    if (target) {
      chase(target, ms);
      return;
    }
    if (crossed(gates[score.passed % gates.length]!, prev, position)) {
      const passed = score.passed + 1;
      const streak = clean ? score.streak + 1 : 0;
      clean = true;
      score = {
        ...score,
        passed,
        ms,
        streak,
        longest: Math.max(score.longest, streak),
        done: passed >= (plan.limit?.slalomPace === undefined ? plan.limit?.capacity ?? plan.target : plan.target),
      };
    }
  }
  return {
    step,
    position,
    velocity,
    get goalieDistance() {
      return path / keeperLaneWidth;
    },
    get score() {
      return score;
    },
    get ms() {
      return ticks * dt * 1000;
    },
    coneShift(cone: Point) {
      const fall = fallen.get(cone);
      if (!fall) return { x: 0, y: 0 };
      const ms = ticks * dt * 1000;
      const shift =
        16 *
        (1 - Math.pow(1 - clamp((ms - fall.at) / 205, 0, 1), 3)) *
        (1 - clamp((ms - fall.riseAt) / 260, 0, 1));
      return { x: fall.dx * shift, y: fall.dy * shift };
    },
    coneAngle,
    get target() {
      return target;
    },
    strikes,
    get boardHit() {
      return boardHit;
    },
    get fallTicks() {
      return fallTicks;
    },
    get remaining() {
      return clamp((until - ticks * dt * 1000) / windowMs, 0, 1);
    },
    get lastHit() {
      return lastHit;
    },
  };
}
