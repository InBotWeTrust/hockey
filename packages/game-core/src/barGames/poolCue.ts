import * as pool from './pool.js';
import type { Point } from './darts.js';

export type PoolCueKind = 'standard' | 'carbon';
export interface PoolCueInventory {
  selected: PoolCueKind;
  remainingShots: number;
}
export const POOL_CUE_SHOTS = 500;
export const POOL_CUE_RULES = {
  standard: { maxPower: 0.8, aimLength: 0.65 + 2 * 0.032, continuation: 2 * 0.032 },
  carbon: { maxPower: 1, aimLength: 0.65 + 4 * 0.032, continuation: 0.18, targetContinuation: 0.18 + 2 * 0.032 },
} as const;
export interface PoolGuide {
  from: Point;
  to: Point;
  distance: number;
  extension: { kind: 'ball' | 'rail'; from: Point; to: Point; via?: Point } | null;
  targetExtension?: { from: Point; to: Point };
}
function collision(balls: pool.Ball[], origin: Point, dx: number, dy: number, skip: number[]) {
  let distance = Math.min(
    dx > 0 ? (1 - pool.R - origin.x) / dx : dx < 0 ? (pool.R - origin.x) / dx : Infinity,
    dy > 0 ? (2 - pool.R - origin.y) / dy : dy < 0 ? (pool.R - origin.y) / dy : Infinity,
  );
  let hit: pool.Ball | undefined;
  for (const ball of balls) {
    if (ball.pocketed || skip.includes(ball.id)) continue;
    const x = ball.x - origin.x,
      y = ball.y - origin.y,
      projection = x * dx + y * dy,
      perp = x * x + y * y - projection * projection;
    if (projection <= 0 || perp >= 4 * pool.R ** 2) continue;
    const at = projection - Math.sqrt(Math.max(0, 4 * pool.R ** 2 - perp));
    if (at >= 0 && at < distance) {
      distance = at;
      hit = ball;
    }
  }
  return { distance: Math.max(0, distance), hit };
}
function carbonTargetGuide(
  balls: pool.Ball[], ball: pool.Ball, contact: Point, reflect: boolean,
): NonNullable<PoolGuide['extension']> {
  const n = Math.hypot(ball.x - contact.x, ball.y - contact.y);
  const ux = (ball.x - contact.x) / n, uy = (ball.y - contact.y) / n;
  const budget = POOL_CUE_RULES.carbon.targetContinuation;
  const obstacle = collision(balls, ball, ux, uy, [0, ball.id]);
  const before = Math.min(budget, obstacle.distance);
  // A ball touching a cushion has no visible incoming segment outside its silhouette.
  const start = Math.min(pool.R, before);
  const from = { x: ball.x + ux * start, y: ball.y + uy * start };
  const cushion = { x: ball.x + ux * before, y: ball.y + uy * before };
  let extension: NonNullable<PoolGuide['extension']> = { kind: 'ball', from, to: cushion };
  if (!reflect || obstacle.hit || obstacle.distance >= budget ||
    pool.POCKETS.some((p) => Math.hypot(cushion.x - p.x, cushion.y - p.y) < 0.059))
    return extension;
  // Object balls have no side spin in pool.shoot; only the normal velocity loses 15%.
  const vertical = Math.abs(cushion.x - pool.R) < 1e-8 ||
    Math.abs(cushion.x - (1 - pool.R)) < 1e-8;
  const horizontal = Math.abs(cushion.y - pool.R) < 1e-8 ||
    Math.abs(cushion.y - (2 - pool.R)) < 1e-8;
  const rx = ux * (vertical ? -0.85 : 1), ry = uy * (horizontal ? -0.85 : 1);
  const norm = Math.hypot(rx, ry);
  const next = collision(balls, cushion, rx / norm, ry / norm, [0, ball.id]);
  const remaining = Math.min(budget - before, next.distance);
  extension = {
    kind: 'ball', from, via: cushion,
    to: { x: cushion.x + rx / norm * remaining, y: cushion.y + ry / norm * remaining },
  };
  return extension;
}
/** Carbon previews one cushion bounce, including after a target-ball contact. */
export function poolGuide(
  game: pool.Game,
  balls: pool.Ball[],
  angle: number,
  power: number,
  spin: Point,
  kind: PoolCueKind,
): PoolGuide {
  const cue = balls.find((b) => b.id === 0)!;
  const dx = Math.cos(angle),
    dy = Math.sin(angle),
    rules = POOL_CUE_RULES[kind];
  const contact = collision(balls, cue, dx, dy, [0]);
  const distance = Math.min(contact.distance, rules.aimLength);
  const to = { x: cue.x + dx * distance, y: cue.y + dy * distance };
  const result: PoolGuide = { from: cue, to, distance, extension: null };
  if (cue.pocketed || game.ballInHand || contact.distance > rules.aimLength) return result;
  if (contact.hit) {
    const ball = contact.hit,
      n = Math.hypot(ball.x - to.x, ball.y - to.y);
    const ux=(ball.x-to.x)/n, uy=(ball.y-to.y)/n;
    if (kind === 'carbon') {
      result.extension = carbonTargetGuide(balls, ball, to, true);
      return result;
    }
    const from={x:ball.x+ux*pool.R,y:ball.y+uy*pool.R};
    const visibleLength=rules.continuation;
    result.extension = {
      kind: 'ball',
      from,
      to: {
        x: from.x + ux * visibleLength,
        y: from.y + uy * visibleLength,
      },
    };
    return result;
  }
  // Before pullback, preview a full-power path without changing the selected shot power.
  const previewPower = power === 0 ? 1 : power;
  if (
    kind !== 'carbon' ||
    previewPower < 0.03 ||
    pool.POCKETS.some((p) => Math.hypot(to.x - p.x, to.y - p.y) < 0.059)
  )
    return result;
  // Isolate the cue before its first contact; other balls have no effect before this rail.
  const simulation = pool.shoot(
    { ...game, balls: [{ ...cue }], ballInHand: false },
    { angle, power: Math.min(1, previewPower), spin },
  );
  const vertical = Math.abs(to.x - pool.R) < 1e-8 || Math.abs(to.x - (1 - pool.R)) < 1e-8;
  for (let i = 1; i < simulation.frames.length - 1; i++) {
    const previous = simulation.frames[i - 1]![0]!,
      current = simulation.frames[i]![0]!,
      next = simulation.frames[i + 1]![0]!;
    if (current.pocketed) break;
    if ((vertical ? (current.x - previous.x) * dx : (current.y - previous.y) * dy) >= -1e-8)
      continue;
    const x = next.x - current.x,
      y = next.y - current.y,
      n = Math.hypot(x, y);
    if (n < 1e-8 || next.pocketed) break;
    const limit = collision(balls, to, x / n, y / n, [0]);
    const length = Math.min(rules.continuation, limit.distance);
    result.extension = {
      kind: 'rail',
      from: to,
      to: { x: to.x + (x / n) * length, y: to.y + (y / n) * length },
    };
    if (limit.hit && limit.distance <= rules.continuation) {
      // The first cushion is already shown: continue the struck ball up to its next obstacle.
      result.targetExtension = carbonTargetGuide(balls, limit.hit, result.extension.to, false);
    }
    break;
  }
  return result;
}
