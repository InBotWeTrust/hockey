import { throughPads } from '../aim.js';
import { zoneFor } from '../keeperStyle.js';
import { classicKeeperTime } from '../amateurClassic.js';
import { keeperLaneWidth } from '../goalie/patterns.js';
import { createRng } from '../rng.js';
import { getGoalie } from '../balance/goalies.js';
import { simulateGoal } from '../goal/simulate.js';
import { RINK, GOAL_OPENING } from '../rink.js';
import { GOALIE_Y } from '../goalie/types.js';
import {
  PERSPECTIVE_COURT_VISUAL_Y_SCALE as scale,
  PERSPECTIVE_COURT_GOAL_VISUAL_Y_OFFSET,
  PERSPECTIVE_COURT_GOALIE_VISUAL_Y_OFFSET,
} from '../court/perspective.js';
import { attempt, initial, type Plan } from './drills.js';

export const goalLine = GOAL_OPENING.y * scale + PERSPECTIVE_COURT_GOAL_VISUAL_Y_OFFSET;
export const contactY =
  GOALIE_Y * scale + PERSPECTIVE_COURT_GOALIE_VISUAL_Y_OFFSET + 69 * 1.134 * 1.22 * 0.235;
export const postX = (GOAL_OPENING.xMax - GOAL_OPENING.xMin) / 2;
export const middle = RINK.width / 2;
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const amplitude = 116;
export const goalLimit = amplitude + postX;
export const steer = (ratio: number) => middle + (clamp(ratio, 0, 1) * 2 - 1) * goalLimit;
const netY = goalLine - 12;
export const feedbackMs = 700;

// Coordinates are the contact points on the blades, not the sprite centres.
export function formation(count: number) {
  const spot = (x: number, y: number, scale: number, kit: number) => ({
    x,
    y,
    scale,
    kit,
    hand: kit === 1 || kit === 3 ? ('left' as const) : ('right' as const),
  });
  const lineup = [spot(110, 345, 0.82, 0), spot(462, 345, 0.82, 1)];
  if (count >= 4) lineup.push(spot(211, 449, 0.93, 2), spot(361, 449, 0.93, 3));
  if (count % 2) lineup.push(spot(337, count === 3 ? 507 : 553, 1.04, 4));
  return lineup;
}

// A pass fits between shots and never uses an extra attempt.
export function shotTiming(plan: Plan, index: number, jitter = 0) {
  const setup = plan.limit?.series && plan.flight === 550 ? 260 : 0;
  const delay = index === 0 ? 2100 : 1275 - (plan.shooters - 2) * 65 + setup + jitter;
  return { delay, flight: plan.flight };
}

// The target shown during the approach uses the same dimensions as the save at impact.
export function contactZone(plan: Plan, impact: number) {
  const width = plan.team.width - (impact >= plan.team.goalieFirst ? plan.team.slowLoss : 0);
  const { left, right } = zoneFor(width * 0.7, 0, plan.team.goalie.style);
  return { left, right, pad: width * 0.1 };
}

export function defense(plan: Plan, seed: string) {
  const rng = createRng(seed);
  const lineup = formation(plan.shooters);
  const net = {
    ...getGoalie('rookie'),
    goalFrequency: 0.21 + (plan.shooters - 2) * 0.022,
    goalAmplitude: amplitude,
  };
  const phase = (rng.next() < 0.5 ? 250 : 750) / net.goalFrequency;
  // Stop the net on contact during feedback. A new play resumes at the same spot.
  let netClock = 0;
  const goalAt = (ms: number) => middle + simulateGoal(net, ms - netClock, phase).offsetX;
  const queue: number[] = [];
  let score: ReturnType<typeof attempt> = initial();
  let last = 0;
  const pace =
    plan.manualSpeed === undefined ? 0.45 : (2 * plan.team.keeperHz * keeperLaneWidth) / 1000;
  let path = 0;
  let keeper = middle;
  let wanted = middle;
  let committed = middle;
  const series = plan.limit?.series;
  let reaction = plan.limit?.reactionMs ?? 0;
  let recovery = 0;
  let start = 0;
  let shooter = 0,
    source = 0;
  let passSlot = 0,
    passAt = 0,
    release = 0,
    impact = 0;
  let side = 0,
    streak = 0;
  let resolved = false,
    block = false;
  let aim = middle,
    netX = middle,
    impactGoalX = middle;
  function prepare(now: number) {
    netClock = score.shots * feedbackMs;
    start = now;
    recovery = block && series ? series.recoveryMs : 0;
    resolved = false;
    // Shuffle in groups so every skater actually gets a turn, even in a short set.
    if (!queue.length) queue.push(...lineup.map((_, i) => i));
    shooter = queue.splice(rng.range(0, queue.length), 1)[0]!;
    if (score.shots % 3 === 0) passSlot = rng.range(1, 3);
    const pass = score.shots % 3 === passSlot;
    const to = lineup[shooter]!;
    // Facing blades on the same or adjacent rows have a clear passing lane.
    const options = lineup.filter((p) => p.hand !== to.hand && Math.abs(p.y - to.y) < 180);
    const from = pass ? options[rng.range(0, options.length)]! : to;
    source = lineup.indexOf(from);
    const timing = shotTiming(plan, score.shots, rng.range(-150, 151));
    release = now + timing.delay;
    passAt = release - (pass ? 110 + Math.hypot(to.x - from.x, to.y - from.y) * 0.7 : 0);
    impact = release + timing.flight;
    if (series) reaction = (plan.limit?.reactionMs ?? 0) +
      (release - netClock >= plan.team.goalieFirst ? 45 : 0);

    // Either corner is available from every spot. Never force a fixed left/right loop.
    const flank = plan.focus === 'stick' ? -1 : plan.focus === 'glove' ? 1 : 0;
    const next = flank ? (rng.next() < 0.75 ? flank : -flank)
      : streak >= 2 ? -side : rng.next() < 0.5 ? -1 : 1;
    streak = next === side ? streak + 1 : 1;
    side = next;
    impactGoalX = goalAt(impact);
    const lineX = impactGoalX + side * (plan.focus === 'pads' && rng.next() < 0.75 ? rng.range(0, 9) : rng.range(postX - 8, postX - 2));
    const slope = (to.x - lineX) / (to.y - goalLine);
    aim = lineX + slope * (contactY - goalLine);
    netX = clamp(
      lineX + slope * (netY - goalLine),
      impactGoalX - postX + 4,
      impactGoalX + postX - 4,
    );
  }
  prepare(0);
  // Integrate acceleration out of a save on the active clock. Feedback is stationary.
  function travelTime(ms: number) {
    if (!series) return classicKeeperTime(plan.team, ms);
    const active = Math.max(start, ms) - netClock;
    const dt = classicKeeperTime(plan.team, active) - classicKeeperTime(plan.team, start - netClock);
    if (!recovery) return dt;
    return dt < recovery ? dt * dt / (2 * recovery) : dt - recovery / 2;
  }
  function moveTo(ms: number, destination: number) {
    const travel = (travelTime(ms) - travelTime(last)) * pace;
    const dx = clamp(destination - keeper, -travel, travel);
    keeper += dx;
    path += Math.abs(dx);
    last = ms;
  }
  function advance(ms: number) {
    // At release the keeper continues the existing move until they can react.
    // Split at exact times so sparse input and animation frames agree.
    if (reaction && last < release && ms >= release) {
      moveTo(release, wanted);
      committed = wanted;
    }
    if (reaction && last >= release && last < release + reaction) {
      moveTo(Math.min(ms, release + reaction), committed);
    }
    if (ms > last) moveTo(ms, wanted);
  }
  return function frame(ms: number, ratio?: number) {
    ms = Math.max(ms, last);
    while (!score.done) {
      if (!resolved && ms >= impact) {
        advance(impact);
        // Manual drill: keep the game's fatigue and defense modifiers, with a tighter pad span.
        const zone = contactZone(plan, series ? impact - netClock : impact);
        const delta = aim - keeper;
        // One-timers can slip through the pads. Straight shots use the full pad surface.
        const gap = series && source !== shooter ? series.gap : 0;
        block = delta >= -zone.left && delta <= zone.right && !throughPads(aim, keeper, gap);
        score = attempt(plan, score, impact, block);
        const part = Math.abs(delta) <= zone.pad ? 'pads' : delta < 0 ? 'stick' : 'glove';
        if (block && plan.focus && (plan.focus === 'balanced' || plan.focus === part))
          score = { ...score, focusSaves: (score.focusSaves ?? 0) + 1 };
        resolved = true;
        wanted = keeper;
      }
      if (!resolved || ms < impact + feedbackMs || score.done) break;
      prepare(impact + feedbackMs);
    }
    advance(ms);
    if (ratio !== undefined && !resolved) wanted = steer(ratio);

    const from = lineup[source]!,
      to = lineup[shooter]!;
    const feeding = ms < release && source !== shooter;
    const flight = clamp((ms - release) / (impact - release), 0, 1);
    const pass = feeding ? clamp((ms - passAt) / (release - passAt), 0, 1) : 0;
    const bounce = clamp((ms - impact) / (block ? feedbackMs : 130), 0, 1);
    const rebound = block ? 1 - (1 - bounce) ** 2 : bounce;
    const puckX = resolved
      ? mix(aim, block ? aim + side * 32 : netX, rebound)
      : feeding
        ? mix(from.x, to.x, pass)
        : mix(to.x, aim, flight);
    const puckY = resolved
      ? mix(contactY, block ? 256 : netY, rebound)
      : feeding
        ? mix(from.y, to.y, pass)
        : mix(to.y, contactY, flight);
    return {
      score,
      keeper,
      goalieDistance: path / keeperLaneWidth,
      goalX: resolved ? impactGoalX : goalAt(ms),
      impactGoalX,
      lineup,
      source,
      shooter,
      passAt,
      release,
      impact,
      aim,
      puckX,
      puckY,
      result: resolved ? (block ? 'save' : 'goal') : null,
      done: score.done && ms >= impact + feedbackMs,
    };
  };
}
