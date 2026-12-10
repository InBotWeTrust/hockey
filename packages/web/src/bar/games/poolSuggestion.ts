import { barPool } from '@hockey/game-core';

type Point = { x: number; y: number };
function clearPath(game: barPool.Game, from: Point, to: Point, target: number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, length = dx * dx + dy * dy;
  return game.balls.every(ball => {
    if (ball.id === 0 || ball.id === target || ball.pocketed) return true;
    const t = Math.max(0, Math.min(1, ((ball.x - from.x) * dx + (ball.y - from.y) * dy) / (length || 1)));
    return Math.hypot(ball.x - from.x - t * dx, ball.y - from.y - t * dy) > 2 * barPool.R + .002;
  });
}
function scratchRisk(point: Point, dx: number, dy: number): boolean {
  const speed = Math.hypot(dx, dy);
  if (speed < .05) return false;
  dx /= speed; dy /= speed;
  const distance = Math.min(
    dx > 0 ? (1 - barPool.R - point.x) / dx : dx < 0 ? (barPool.R - point.x) / dx : Infinity,
    dy > 0 ? (2 - barPool.R - point.y) / dy : dy < 0 ? (barPool.R - point.y) / dy : Infinity,
  );
  const hit = { x: point.x + dx * distance, y: point.y + dy * distance };
  return distance < .8 && barPool.POCKETS.some(pocket => Math.hypot(hit.x - pocket.x, hit.y - pocket.y) < .075);
}

/** A bounded geometric hint for a direct pot, never a simulation or a guarantee. */
export function recommendedPoolBall(game: barPool.Game): number | null {
  if (game.break || game.ballInHand || game.winner !== null) return null;
  const cue = game.balls.find(ball => ball.id === 0 && !ball.pocketed);
  if (!cue) return null;
  const own = game.groups[game.turn];
  const ownBalls = game.balls.filter(ball => !ball.pocketed && ball.id > 0 && ball.id !== 8 &&
    (own === null || (ball.id < 8 ? 'solids' : 'stripes') === own));
  const targets = own !== null && ownBalls.length === 0
    ? game.balls.filter(ball => ball.id === 8 && !ball.pocketed) : ownBalls;
  let best: number | null = null, cost = Infinity;
  for (const ball of targets) {
    for (const pocket of barPool.POCKETS) {
      const potDistance = Math.hypot(pocket.x - ball.x, pocket.y - ball.y);
      if (potDistance < 1e-6 || potDistance > 1.25 || !clearPath(game, ball, pocket, ball.id)) continue;
      const nx = (pocket.x - ball.x) / potDistance, ny = (pocket.y - ball.y) / potDistance;
      const ghost = { x: ball.x - nx * 2 * barPool.R, y: ball.y - ny * 2 * barPool.R };
      const travel = Math.hypot(ghost.x - cue.x, ghost.y - cue.y);
      if (travel < 1e-6 || travel > 1.5 || ghost.x < barPool.R || ghost.x > 1 - barPool.R ||
        ghost.y < barPool.R || ghost.y > 2 - barPool.R || !clearPath(game, cue, ghost, ball.id)) continue;
      const dx = (ghost.x - cue.x) / travel, dy = (ghost.y - cue.y) / travel;
      const alignment = dx * nx + dy * ny;
      if (alignment < .5 || scratchRisk(ghost, dx - alignment * nx, dy - alignment * ny)) continue;
      const score = travel + potDistance + (1 - alignment) * 2;
      if (score < cost) { cost = score; best = ball.id; }
    }
  }
  return best;
}
