import {
  createRng,
  getBonusChallengeCondition,
  simulateShooter,
  simulateGoal,
  simulateGoalie,
  STICK_NEUTRAL,
  RINK,
  PUCK_START,
  GOAL_OPENING,
  GOAL,
  getPerspectiveCourtGoalieHitbox,
  getPerspectiveCourtGoalOpening,
  PERSPECTIVE_COURT_GOAL_VISUAL_OFFSET_X_SCALE as gateScale,
  PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE as goalieScale,
  PERSPECTIVE_COURT_PUCK_BLADE_OFFSET_X as bladeX,
  PERSPECTIVE_COURT_PUCK_BLADE_OFFSET_Y as bladeY,
  PERSPECTIVE_COURT_VISUAL_Y_OFFSET as offset,
  PERSPECTIVE_COURT_VISUAL_Y_SCALE as scaleY,
  PERSPECTIVE_COURT_PUCK_FLIGHT_VISUAL_Y_OFFSET as flightOffset,
} from './index.js';
import type { GoalieConfig } from './index.js';
type Point = { x: number; y: number };
type Shot = Point & {
  slope: number;
  offset: number;
  touched: number[];
  rebound?: { dx: number; dy: number; speed: number; behind: boolean; drag?: number };
  wrappedAt?: number;
  scarf?: Piece;
  roll?: Point & { dx: number; dy: number };
  axis: number;
  start: number;
  drift: number;
  path: Point[];
  at: number;
};
type Game = ReturnType<typeof createGame>;
export const scale = 606 / RINK.width;
export const iceY = (y: number, progress = 0) =>
  245.5 + (y * scaleY + offset + flightOffset * progress) * scale;
// Match PlayView.startEntranceAnimation in the canvas court coordinates.
export function entranceFrame(ms: number) {
  const t = Math.min(1, ms / 1400);
  const remaining = (1 - t) ** 3;
  const from = (start: number, end: number) => start * remaining + end * (1 - remaining);
  return {
    done: t === 1,
    x: from((RINK.width + 50) * scale, 303),
    keeperY: from(iceY(320), 368),
    playerY: from(iceY(380), iceY(PUCK_START.y)),
    goalOffset: t === 1 ? 0 : -140 * scale * remaining,
    remaining,
  };
}
const velocity = 1.25,
  shooterFrequency = 0.75;
export const freezeDuration = 6;
export const snowmanRecovery = 6;
export const cupRulesVersion = 6;
export const scatteredDuration = 10;
const gatherDuration = 0.65;
const legacyLayout = [
  ['base', -53, 38, 21, 0],
  ['middle', 64, -36, 16, 0.52],
  ['head', -125, -42, 14, 0.24],
  ['bucket', 130, 48, 14, 0.94],
  ['carrot', 14, 64, 7, 0],
] as const;
export const gloveRadius = 7;
const layout = [
  legacyLayout[0],
  legacyLayout[1],
  legacyLayout[2],
  ['helmet', 130, 48, 14, 0.94],
  legacyLayout[4],
  ['leftGlove', -104, 12, gloveRadius, 0.42],
  ['rightGlove', 99, -4, gloveRadius, 0.42],
  ['scarf', -8, -16, 6, 0],
] as const;
const scarfRollDuration = 0.55;
type Piece = Point & {
  kind: (typeof layout)[number][0] | 'bucket';
  radius: number;
  bend: number;
  to: Point;
  at: number;
  angle: number;
  spin: number;
  scarfState?: 'caught' | 'torn';
};
type Scatter = { at: number; parts: Piece[] };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function scatter(x: number, y: number, at: number, i: number, version: number): Scatter {
  const centre = clamp(x, 205, 401);
  return {
    at,
    parts: (version >= 4 ? layout : legacyLayout).map(([kind, dx, dy, radius, bend]) => ({
      kind,
      radius,
      bend,
      x,
      y: y + 27,
      at,
      angle: 0,
      spin: dx / 42,
      to: { x: centre + (i ? -dx : dx), y: y + dy },
    })),
  };
}
const partSlideSeconds = 0.76;
function position(part: Piece, now: number, group: Scatter, x: number, y: number, carried = false) {
  const u = 1 - (1 - clamp((now - part.at) / partSlideSeconds, 0, 1)) ** 3;
  const gather = clamp((now - group.at - scatteredDuration) / gatherDuration, 0, 1) ** 2;
  return {
    carried,
    split:
      part.scarfState === 'torn'
        ? (1 - (1 - clamp((now - part.at) / 0.32, 0, 1)) ** 3) * (1 - gather)
        : undefined,
    kind: part.kind,
    radius: part.radius,
    x: (part.x + (part.to.x - part.x) * u) * (1 - gather) + x * gather,
    y: (part.y + (part.to.y - part.y) * u) * (1 - gather) + (y + 27) * gather,
    angle: (part.angle + part.spin * u) * (1 - gather),
  };
}
export const target = 27,
  duration = 180,
  flight = (PUCK_START.y - GOAL_OPENING.y) / velocity / 1000;
export function createGame(level: number, seed = 'ustyug', rulesVersion: number = cupRulesVersion) {
  const random = createRng(seed + ':maiden');
  const cfg: GoalieConfig = {
    id: 'new-year',
    name: 'Дед Мороз',
    hp: 0,
    speed: 0,
    baseReward: 0,
    firstClearBonus: 0,
    pattern: 'linear',
    goalAmplitude: 220,
    goalFrequency: [0, 0.4, 0.46, 0.5][level]!,
    amplitude: 1,
    frequency: [0, 0.55, 0.65, 0.72][level]!,
  };
  return {
    seed,
    rulesVersion,
    groups: [null, null] as (Scatter | null)[],
    impact: null as (Point & { at: number; helmet: boolean }) | null,
    maidenSides: Array.from(
      { length: Math.ceil(duration / stormCycle) },
      () => random.next() < 0.5,
    ),
    cfg,
    // Quarter and three-quarter periods cross centre in opposite directions.
    phase: {
      goal: 250 / cfg.goalFrequency,
      goalie: 750 / cfg.frequency,
      shooter: 750 / shooterFrequency,
    },
    scene: 0,
    level,
    t: 0,
    movement: 0,
    tracks: [0, 0],
    shots: 0,
    skating: 0,
    goals: 0,
    shot: null as Shot | null,
    contact: null as Shot | null,
    release: -1,
    next: 0,
    freeze: 0,
    snowfallX: 0,
    broken: [-10, -10],
    result: '',
    flash: 0,
    used: -1,
    status: 'playing',
  };
}
// Same fatigue cycle as challenge-cyberpunk-yard level 3.
const finalLevelRules = {
  fatigue: {
    slowdownStartMs: 12000,
    heavyStartMs: 24000,
    stopStartMs: 36000,
    stopDurationMs: 4000,
    recoveryDurationMs: 6000,
    slowMultiplier: 0.85,
    heavyMultiplier: 0.65,
  },
};
export function fatigue(g: Game) {
  return getBonusChallengeCondition(g.level === 3 ? finalLevelRules : null, g.t * 1000);
}
export const stormCycle = 17;
const gustStart = (level: number) => (level === 3 ? 7 : 8);
export function storm(g: Game) {
  const turn = Math.floor(g.t / stormCycle);
  if (g.level === 1 || turn === g.used) return 0;
  const phase = g.t % stormCycle;
  const strength = Math.max(0, Math.min(1, phase - gustStart(g.level), stormCycle - 1 - phase));
  return strength && turn % 2 ? -strength : strength;
}
export const counterFlight = 0.8;
export const playerFreezeDuration = 4;
export const maidenSize = 152;
export function playerFrozen(g: Game) {
  return g.result === 'counter' && g.t >= g.flash + counterFlight && g.t < g.next;
}
export const flakeX = (turn: number) => 303 + 109 * Math.sin(turn * 2.2 + 0.65);
function maidenAt(g: Game, turn: number, phase: number) {
  if (g.level === 1 || phase < 1) return null;
  const leave =
    g.used === turn ? g.freeze - freezeDuration - turn * stormCycle : gustStart(g.level);
  if (phase >= leave + 1) return null;
  const right = g.maidenSides[turn];
  const u = Math.min(1, (phase - 1) / 1.4, leave + 1 - phase);
  const glide = u * u * (3 - 2 * u);
  const x = -60 + 185 * glide;
  return { x: right ? 606 - x : x, y: 453, right, active: phase < leave };
}
export function actors(g: Game) {
  const phase = g.t % stormCycle,
    turn = Math.floor(g.t / stormCycle);
  const x = simulateShooter(g.skating * 1000 + g.phase.shooter, shooterFrequency).x * scale;
  const gate = simulateGoal(g.cfg, g.scene * 1000, g.phase.goal);
  const keeper = simulateGoalie(g.cfg, g.seed, g.shots, g.movement * 1000, g.phase.goalie);
  const goal = 303 + gate.offsetX * gateScale * scale;
  const goalie = 303 + (keeper.position.x - RINK.width / 2) * goalieScale * scale;
  const defenders = g.broken.slice(0, g.level === 3 ? 2 : 1).map((at, i) => {
    const angle = g.tracks[i]! * ([0, 1.3125, 1.6875, 2.025][g.level]! + i * 0.3) + i * Math.PI;
    const x = 303 + 194 * Math.sin(angle),
      y = 502 + i * 100;
    const group = g.groups[i];
    return {
      x,
      y,
      pieces: group?.parts.map((p) => position(p, g.t, group, x, y, p === g.shot?.scarf)) ?? [],
      right: Math.cos(angle) > 0,
      age: g.t - at,
    };
  });
  const magic = g.level > 1 && turn !== g.used;
  const flake =
    magic && phase >= 4 && phase < gustStart(g.level)
      ? { x: flakeX(turn), y: 713, turn, left: Math.ceil(gustStart(g.level) - phase) }
      : null;
  return {
    x,
    gate,
    keeper,
    goal,
    goalie,
    defenders,
    maiden: maidenAt(g, turn, phase),
    flake,
    casting: magic && phase >= 3 && phase < 4.4,
  };
}
export function shoot(g: Game) {
  if (g.status !== 'playing' || g.shot || g.t < g.next || !fatigue(g).canShoot) return false;
  const { x } = actors(g);
  g.shots++;
  g.release = g.t;
  if (g.rulesVersion >= 5) g.result = '';
  g.shot = {
    start: x + bladeX * scale,
    x: x + bladeX * scale,
    y: iceY(PUCK_START.y + bladeY),
    axis: x,
    drift: 0,
    slope: 0,
    offset: 0,
    touched: [],
    path: [],
    at: g.t,
  };
  return true;
}
function finish(g: Game, result: string) {
  g.result = result;
  g.flash = g.t;
  g.next =
    g.t +
    (['snow', 'scatter', 'block', 'scarf'].includes(result)
      ? 0
      : result === 'counter'
        ? counterFlight + playerFreezeDuration
        : 1);
  const shot = g.shot;
  if (shot?.scarf) {
    const part = shot.scarf;
    part.scarfState = 'caught';
    part.x = shot.x;
    part.y = shot.y;
    part.to = { x: shot.x, y: shot.y };
    part.at = g.t;
    part.angle = 0;
    part.spin = 0;
  }
  g.contact = g.shot;
  g.shot = null;
  if (result === 'goal' && ++g.goals === target) g.status = 'won';
}
// Project the whole tick onto the pile ellipse, expanded by the puck radius.
// The settled 94px sprite has an 86 x 43px footprint below the standing centre.
function crossesPile(oldX: number, oldY: number, shot: Point, defender: Point) {
  const x = (oldX - defender.x) / 48;
  const y = (oldY - defender.y - 24) / 25;
  const dx = (shot.x - oldX) / 48;
  const dy = (shot.y - oldY) / 25;
  const lengthSquared = dx * dx + dy * dy;
  const u = lengthSquared ? clamp(-(x * dx + y * dy) / lengthSquared, 0, 1) : 0;
  return (x + dx * u) ** 2 + (y + dy * u) ** 2 <= 1;
}

// Work in the moving part's frame. Settled pieces need no extra position evaluation.
function pieceSide(
  oldX: number,
  oldY: number,
  shot: Shot,
  p: Point,
  before: Point,
  radius: number,
) {
  const x = oldX - before.x,
    y = oldY - before.y;
  const endX = shot.x - p.x,
    endY = shot.y - p.y;
  if ((y > radius && endY > radius) || (y < -radius && endY < -radius)) return 0;
  const dx = endX - x,
    dy = endY - y;
  const lengthSquared = dx * dx + dy * dy;
  const u = lengthSquared ? clamp(-(x * dx + y * dy) / lengthSquared, 0, 1) : 0;
  const hitX = x + dx * u,
    hitY = y + dy * u;
  if (hitX * hitX + hitY * hitY > radius * radius) return 0;
  return hitX < 0 ? -1 : 1;
}

// Cover the curved strip with overlapping discs, including both moving ends.
function scarfSide(
  x: number,
  y: number,
  shot: Shot,
  p: ReturnType<typeof position>,
  before: ReturnType<typeof position>,
) {
  // Skip the more expensive oriented checks outside the scarf's reach.
  if (
    (y > before.y + 30 && shot.y > p.y + 30) ||
    (y < before.y - 30 && shot.y < p.y - 30) ||
    (x > before.x + 30 && shot.x > p.x + 30) ||
    (x < before.x - 30 && shot.x < p.x - 30)
  )
    return 0;
  const end = (point: typeof p, offset: number) => ({
    x: point.x + offset * Math.cos(point.angle),
    y: point.y + offset * Math.sin(point.angle),
  });
  for (let offset = -16; offset <= 20; offset += 9) {
    const side = pieceSide(x, y, shot, end(p, offset), end(before, offset), p.radius + 4);
    if (side) return side;
  }
  return 0;
}

function arrival(s: Shot) {
  return s.wrappedAt === undefined ? s.at + flight : s.wrappedAt + scarfRollDuration;
}

const goalLine = iceY(GOAL_OPENING.y, 1);
const endBoard = iceY(18, 1);
const postWidth = GOAL.leftPost.width * scale;

// Work in the same projected ice coordinates as the piece hitboxes.
// Only one return per shot. Friction limits travel and replay cost even after a deflection.
function startRebound(
  s: Shot,
  oldX: number,
  prev: number,
  net: { xMin: number; xMax: number },
  version: number,
) {
  const edge = (s.x < net.xMin * scale ? net.xMin : net.xMax) * scale;
  const distance = Math.abs(s.x - edge);
  const post = distance <= postWidth;
  const incoming = clamp((s.x - oldX) / Math.max(0.001, prev - s.y), -1.2, 1.2);
  const rawSlope = post
    ? Math.sign(edge - s.x) * (1.1 - distance / postWidth) + incoming * 0.25
    : incoming;
  // Match the projected bonus-game post travel (78 across, 125 down).
  const maxSlope = 78 / (125 * scaleY);
  const slope = version >= 6 && post ? clamp(rawSlope, -maxSlope, maxSlope) : rawSlope;
  const dy = 1 / Math.hypot(1, slope);
  s.rebound = { dx: slope * dy, dy: post ? dy : -dy, speed: 880, behind: !post };
  if (version >= 6) {
    // Match the bonus animation's ease-out. Only the trip to the end board is linear.
    const distance = post ? (125 * scaleY * scale) / dy : 95 * scaleY * scale;
    const seconds = post ? 0.28 : 0.22;
    s.rebound.speed = (2 * distance) / seconds;
    s.rebound.drag = s.rebound.speed / seconds;
  }
  s.touched = [];
}

function reflectBoard(s: Shot, r: NonNullable<Shot['rebound']>) {
  // The rounded corners send wide shots back towards the middle.
  const inset = Math.min(s.x, 606 - s.x);
  const slope = r.dx / -r.dy + Math.sign(303 - s.x) * clamp((100 - inset) / 75, 0, 1);
  r.dy = 1 / Math.hypot(1, slope);
  r.dx = slope * r.dy;
}

function moveRebound(s: Shot, r: NonNullable<Shot['rebound']>, dt: number) {
  if (r.drag && r.behind && r.dy < 0) {
    const approach = (goalLine - endBoard) / 0.045;
    const elapsed = Math.min(dt, (s.y - endBoard) / approach);
    s.y -= approach * elapsed;
    s.x = clamp(s.x - (r.dx / r.dy) * approach * elapsed, 7, 599);
    dt -= elapsed;
    if (s.y > endBoard) return;
    s.y = endBoard;
    reflectBoard(s, r);
  }
  const speed = Math.max(0, r.speed - (r.drag ?? 1000) * dt);
  const travelTime = r.drag ? Math.min(dt, r.speed / r.drag) : dt;
  const step = ((speed + r.speed) * travelTime) / 2;
  r.speed = speed;
  s.x += r.dx * step;
  s.y += r.dy * step;
  if (s.x < 7 || s.x > 599) {
    s.x = clamp(s.x, 7, 599);
    r.dx *= -1;
    r.speed *= 0.85;
  }
  if (!r.drag && r.behind && s.y <= endBoard) {
    s.y = 2 * endBoard - s.y;
    reflectBoard(s, r);
  }
  if (r.behind && s.y >= goalLine && r.dy > 0) r.behind = false;
  if (!r.behind && r.dy < 0 && s.y < goalLine) {
    s.x = clamp(s.x + ((goalLine - s.y) * r.dx) / r.dy, 7, 599);
    s.y = goalLine;
  }
}

function tick(g: Game, dt: number) {
  const speed = g.level === 3 ? fatigue(g).shooterSpeedMultiplier : 1;
  g.t += dt;
  for (const [i, group] of g.groups.entries()) {
    if (group && g.t >= group.at + scatteredDuration + gatherDuration) {
      g.groups[i] = null;
      g.broken[i] = g.t - snowmanRecovery + 0.32;
    }
  }
  const wind = storm(g);
  g.snowfallX += wind * dt * 340;
  if (g.t < g.next && !playerFrozen(g)) return;
  g.scene += dt;
  if (!g.shot && g.t >= g.next) g.skating += dt * speed;
  if (g.t >= g.freeze) {
    g.movement += dt;
    for (let i = 0; i < 2; i++)
      if (!g.groups[i] && g.t - g.broken[i]! >= snowmanRecovery) g.tracks[i]! += dt;
  }
  const s = g.shot;
  if (!s) return;
  // The scarf traps the puck. Coast along the incoming line without further hits.
  if (s.roll && s.wrappedAt !== undefined) {
    const t = Math.min(1, (g.t - s.wrappedAt) / scarfRollDuration);
    const progress = t * (2 - t);
    s.x = clamp(s.roll.x + s.roll.dx * progress, 7, 599);
    s.y = s.roll.y - s.roll.dy * progress;
    s.path.push({ x: s.x, y: s.y });
    if (t >= 1 - 1e-8) finish(g, 'scarf');
    return;
  }
  const prev = s.y;
  const u = Math.min(1, (g.t - s.at) / flight);
  const oldX = s.x;
  const rebound = s.rebound;
  if (rebound) {
    moveRebound(s, rebound, dt);
  } else {
    s.drift += wind * dt * (g.level === 3 ? 270 : 220);
    // Build up deflection during flight, keeping the full drift at the net.
    s.y = iceY((PUCK_START.y + bladeY) * (1 - u) + GOAL_OPENING.y * u, u);
    s.offset += s.slope * (prev - s.y);
    s.x = clamp(s.start + (s.axis - s.start) * u + s.drift * u * u + s.offset, 7, 599);
  }
  s.path.push({ x: s.x, y: s.y });
  if (rebound?.behind) {
    const gate = simulateGoal(g.cfg, g.scene * 1000, g.phase.goal);
    const center = 303 + gate.offsetX * gateScale * scale;
    if (Math.abs(s.x - center) <= (GOAL.width * scale) / 2 || rebound.speed === 0)
      finish(g, 'miss');
    return;
  }
  const { defenders, flake, maiden } = actors(g);
  const hit = (p: Point, r: number) => prev > p.y && s.y <= p.y && Math.abs(p.x - s.x) <= r;
  if (!rebound && flake && hit(flake, 28)) {
    g.freeze = g.t + freezeDuration;
    g.used = flake.turn;
    return finish(g, 'frost');
  }
  for (const [i, d] of defenders.entries()) {
    const group = g.groups[i];
    if (group) {
      if (g.t - group.at >= scatteredDuration) continue;
      for (const [j, p] of d.pieces.entries()) {
        const key = i * (g.rulesVersion >= 4 ? layout.length : legacyLayout.length) + j;
        if (s.touched.includes(key)) continue;
        const part = group.parts[j]!;
        if (part.scarfState === 'torn') continue;
        let side: number;
        if (g.rulesVersion >= 3) {
          const before =
            g.t - dt - part.at >= partSlideSeconds ? p : position(part, g.t - dt, group, d.x, d.y);
          side =
            p.kind === 'scarf'
              ? scarfSide(oldX, prev, s, p, before)
              : pieceSide(oldX, prev, s, p, before, p.radius + 4);
          if (!side) continue;
        } else {
          if (p.kind === 'carrot' || prev <= p.y || s.y > p.y) continue;
          const x = oldX + ((s.x - oldX) * (prev - p.y)) / (prev - s.y);
          if (Math.abs(x - p.x) > p.radius + 4) continue;
          side = x < p.x ? -1 : 1;
        }
        s.touched.push(key);
        if (p.kind === 'scarf') {
          if (part.scarfState === 'caught') {
            part.scarfState = 'torn';
            part.at = g.t;
            g.impact = { x: s.x, y: s.y, at: g.t, helmet: false };
            continue;
          }
          const dy = rebound && rebound.dy > 0 ? -52 : clamp(s.y - 400, 0, 52);
          const slope = (s.x - oldX) / (prev - s.y);
          s.roll = { x: s.x, y: s.y, dx: clamp(slope, -1, 1) * dy, dy };
          s.wrappedAt = g.t;
          s.scarf = part;
          group.at = Math.max(group.at, arrival(s) - scatteredDuration);
          return;
        }
        const dx = (s.x - oldX) / Math.abs(prev - s.y);
        const push = clamp(dx * 45 - side * 32, -85, 85);
        const tx = p.x + push,
          ty = p.y + (rebound && rebound.dy > 0 ? 68 : -68);
        part.x = p.x;
        part.y = p.y;
        part.at = g.t;
        part.angle = p.angle;
        part.spin = -side * 2.7;
        part.to = {
          x: tx < 65 ? p.x + 45 : tx > 541 ? p.x - 45 : tx,
          y: ty < 415 ? p.y + 46 : ty > 700 ? p.y - 46 : ty,
        };
        g.impact = { x: p.x, y: p.y, at: g.t, helmet: p.kind === 'helmet' || p.kind === 'bucket' };
        if (p.kind === 'base') return finish(g, 'block');
        if (p.kind === 'leftGlove') s.slope = -part.bend;
        else if (p.kind === 'rightGlove') s.slope = part.bend;
        else if (p.kind !== 'carrot') s.slope = side * part.bend;
        if (rebound && p.kind !== 'carrot') {
          rebound.dy = -1 / Math.hypot(1, s.slope);
          rebound.dx = -s.slope * rebound.dy;
          rebound.speed *= 0.9;
        }
      }
      continue;
    }
    if (
      d.age < snowmanRecovery &&
      (g.rulesVersion >= 3
        ? crossesPile(oldX, prev, s, d)
        : g.rulesVersion === 2 && hit({ x: d.x, y: d.y + 27 }, 44))
    ) {
      g.groups[i] = scatter(d.x, d.y, g.t, i, g.rulesVersion);
      g.impact = { x: d.x, y: d.y + 27, at: g.t, helmet: false };
      return finish(g, 'scatter');
    }
    if (
      d.age >= snowmanRecovery &&
      (rebound ? pieceSide(oldX, prev, s, d, d, g.rulesVersion >= 6 ? 36 : 32) : hit(d, 32))
    ) {
      g.broken[i] = g.t;
      g.impact = { x: d.x, y: d.y, at: g.t, helmet: false };
      return finish(g, 'snow');
    }
  }
  if (maiden?.active) {
    const radius = maidenSize * 0.2;
    const deflected = rebound || s.touched.length > 0;
    if (
      g.rulesVersion >= 6 && deflected
        ? pieceSide(oldX, prev, s, maiden, maiden, radius + 4)
        : hit(maiden, radius)
    )
      return finish(g, 'counter');
  }
  if (rebound && rebound.speed === 0 && s.y > goalLine) return finish(g, 'miss');
  if (rebound ? prev > goalLine && s.y <= goalLine : u >= 1 - 1e-8) {
    const input = { tapTime: g.scene * 1000, puckSpeedPerMs: velocity };
    const keeper = getPerspectiveCourtGoalieHitbox(
      input,
      g.cfg,
      g.seed,
      g.shots,
      STICK_NEUTRAL,
      g.phase,
      g.movement * 1000,
    );
    const net = getPerspectiveCourtGoalOpening(input, g.cfg, g.phase, g.scene * 1000);
    const inside = (box: { xMin: number; xMax: number }) =>
      s.x / scale >= box.xMin && s.x / scale <= box.xMax;
    const saved = inside(keeper);
    if (!saved && !inside(net) && !rebound && g.rulesVersion >= 5) {
      startRebound(s, oldX, prev, net, g.rulesVersion);
      return;
    }
    if (saved) s.y = iceY(92, 1);
    finish(g, saved ? 'save' : inside(net) ? 'goal' : 'miss');
  }
}
export function advance(g: Game, dt: number) {
  if (g.status !== 'playing' || dt <= 0) return;
  const end = Math.min(duration, g.t + dt);
  while (g.t < end && g.status === 'playing') {
    let step = Math.min(end - g.t, 1 / 120);
    if (g.shot && arrival(g.shot) > g.t + 1e-8) step = Math.min(step, arrival(g.shot) - g.t);
    tick(g, step);
  }
  if (g.t >= duration && g.status === 'playing') g.status = 'lost';
}

// Both clients and the verifier step at 120 Hz, independent of display refresh rate.
export const ticksPerSecond = 120;
export function advanceToTick(g: Game, tick: number) {
  while (Math.round(g.t * ticksPerSecond) < tick && g.status === 'playing') {
    advance(g, 1 / ticksPerSecond);
  }
}
export function replayCup(
  level: number,
  seed: string,
  taps: number[],
  rulesVersion: number = cupRulesVersion,
) {
  const g = createGame(level, seed, rulesVersion);
  for (const tap of taps) {
    if (
      !Number.isInteger(tap) ||
      tap < 0 ||
      tap > duration * ticksPerSecond ||
      tap < Math.round(g.t * ticksPerSecond)
    )
      return null;
    advanceToTick(g, tap);
    if (!shoot(g)) return null;
  }
  advanceToTick(g, duration * ticksPerSecond);
  return g;
}
