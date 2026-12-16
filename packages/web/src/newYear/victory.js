import { maidenSize } from '@hockey/game-core/newYear';
import { SHOT_RESULT_PAUSE_MS } from '../game/shotTiming';

const afterGoal = SHOT_RESULT_PAUSE_MS / 1000;
export const victoryDuration = afterGoal + 2.7;
const unit = (t) => Math.max(0, Math.min(1, t));
function smooth(t) {
  const u = unit(t);
  return u * u * (3 - 2 * u);
}

// Continue from the current skating position, even in the middle of a spell.
export function celebration(maiden, fromRight, end) {
  const right = maiden?.right ?? fromRight;
  const side = right ? 1 : -1;
  const start = maiden?.x ?? (right ? 666 : -60);
  const u = unit((end - 0.64) / 1.07);
  const glide = 1 - (1 - u) ** 2;
  const hop = unit((end - 1.6) / 0.49);
  return {
    x: start + (303 + side * 102 - start) * glide,
    y: 438 - 82 * glide + 17 * Math.sin(Math.PI * u) - 14 * 4 * hop * (1 - hop),
    right,
    pose: hop > 0 ? 'win' : 'idle',
    size: maidenSize - 17 * glide,
  };
}

function puddle(c, x, y, width, growth, time) {
  if (growth <= 0) return;
  c.save();
  c.translate(x, y);
  const scale = (width / 60) * Math.sqrt(growth);
  c.scale(scale, scale);
  const water = c.createLinearGradient(0, -14, 0, 15);
  water.addColorStop(0, '#2d649cc9');
  water.addColorStop(0.58, '#51b5e5e6');
  water.addColorStop(1, '#b3f4ff');
  c.beginPath();
  c.moveTo(-54, 5);
  c.bezierCurveTo(-72, -4, -42, -6, -34, -10);
  c.bezierCurveTo(-21, -18, -9, -9, 4, -13);
  c.bezierCurveTo(25, -19, 30, -6, 45, -6);
  c.bezierCurveTo(66, -6, 65, 6, 40, 8);
  c.bezierCurveTo(20, 10, 26, 18, 0, 14);
  c.bezierCurveTo(-19, 10, -32, 19, -39, 11);
  c.closePath();
  c.fillStyle = water;
  c.fill();
  c.strokeStyle = '#30659d';
  c.lineWidth = 1.6;
  c.stroke();
  c.lineCap = 'round';
  c.strokeStyle = '#e2fbff';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(-48, 5);
  c.quadraticCurveTo(-36, 13, -19, 10);
  c.moveTo(32, 5);
  c.quadraticCurveTo(46, 5, 50, 2);
  c.stroke();
  const ripple = (time * 1.6) % 1;
  c.globalAlpha = 1 - ripple;
  c.beginPath();
  c.ellipse(4, 0, 4 + 20 * ripple, 1 + 6 * ripple, 0, 0, 2 * Math.PI);
  c.stroke();
  c.restore();
}

function helmet(c) {
  const red = c.createLinearGradient(0, -14, 0, 9);
  red.addColorStop(0, '#ff7460');
  red.addColorStop(0.4, '#ce1725');
  red.addColorStop(1, '#6b1022');
  c.strokeStyle = '#46142a';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(-15, 8);
  c.bezierCurveTo(-20, -19, 18, -22, 16, 6);
  c.lineTo(13, 11);
  c.lineTo(9, 10);
  c.lineTo(8, 3);
  c.lineTo(-8, 3);
  c.lineTo(-10, 10);
  c.closePath();
  c.fillStyle = red;
  c.fill();
  c.stroke();
  c.beginPath();
  c.ellipse(0, 5, 13, 3, 0, 0, Math.PI * 2);
  c.fillStyle = '#271930';
  c.fill();
  c.strokeStyle = '#ff9986';
  c.lineWidth = 1;
  for (const y of [0, 3]) {
    c.beginPath();
    c.moveTo(-15, y);
    c.quadraticCurveTo(0, y - 3, 15, y);
    c.stroke();
  }
  c.strokeStyle = '#ffe0a2';
  c.translate(0, -7);
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(4, 0);
    c.stroke();
    c.rotate(Math.PI / 3);
  }
}

function scarf(c) {
  c.lineCap = 'round';
  for (const [color, w] of [
    ['#76132e', 10],
    ['#cf1731', 8],
    ['#ff6262', 2],
  ]) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(-19, 4);
    c.bezierCurveTo(1, -10, 14, 9, 24, -3);
    c.stroke();
  }
  c.strokeStyle = '#ffe2a5';
  c.lineWidth = 2;
  for (const x of [-15, -11, 15, 19]) {
    c.beginPath();
    c.moveTo(x - 1, -3);
    c.lineTo(x + 2, 4);
    c.stroke();
  }
}

// The cap and buttons tumble separately while the snow sinks below the waterline.
function dropped(c, draw, x, y, dx, height, t, spin) {
  const u = unit(t);
  if (!u) return;
  const bounce = unit((t - 1) / 0.34);
  c.save();
  c.globalAlpha = Math.min(1, 8 * u);
  c.translate(x + dx * (1 - (1 - u) ** 2), y - height * (1 - u * u) - 24 * bounce * (1 - bounce));
  c.rotate(spin * u);
  draw(c);
  c.restore();
}

export function melt(c, d, pose, end, piece, sprite, dot) {
  const time = end - afterGoal;
  const pile = pose.startsWith('break-');
  const y = d.y + 42;
  const u = smooth(time / 1.26);
  if (d.pieces.length) {
    for (const p of d.pieces) {
      if (p.kind === 'bucket' || p.kind === 'carrot') continue;
      puddle(c, p.x, p.y + p.radius * 0.7, p.radius * 1.6, u, time);
      if (u < 1) piece({ ...p, radius: p.radius * (1 - u), y: p.y + p.radius * 0.7 * u });
      if (p.kind === 'middle' || p.kind === 'head') {
        for (const side of [-1, 1])
          dot(p.x + side * (4 + 9 * u), p.y + p.radius * 0.7, 2.4 * u, '#203349');
      }
    }
    for (const p of d.pieces) if (p.kind === 'bucket' || p.kind === 'carrot') piece(p);
    return;
  }
  puddle(c, d.x, y, 61, u, time);
  if (u < 1) {
    // Expose the underlying snow before the clothes fall, so nothing is drawn twice.
    const bare = smooth(time / 0.36);
    c.save();
    c.globalAlpha = bare;
    const radius = (pile ? 22 : 25) * (1 - u);
    for (const [offset, height, size] of pile
      ? [
          [-18, 0, 0.7],
          [9, 0, 1],
          [29, 0, 0.62],
        ]
      : [
          [0, 0, 1],
          [3, 1.36, 0.77],
          [7, 2.52, 0.62],
        ]) {
      piece({
        kind: 'base',
        x: d.x + offset * (1 - u),
        y: y - radius * (size + height),
        radius: radius * size,
        angle: 0,
      });
    }
    c.restore();
    c.save();
    c.globalAlpha = 1 - bare;
    c.beginPath();
    c.rect(d.x - 50, d.y - 50, 100, 95);
    c.clip();
    sprite('snowman-' + pose, d.x, d.y + u * 50, 94);
    c.restore();
  }
  if (!u) return;
  // A scalloped, foamy rim hides the descending sprite edge.
  for (let i = -6; i <= 6; i++) {
    const r = (3 + 2 * Math.cos(i * 3)) * Math.sin(Math.PI * u);
    dot(d.x + i * 5, y + Math.sin(i * 4) * 2, r, '#e1faff');
    dot(
      d.x + i * 7 * u,
      y - 18 * Math.sin(Math.PI * u) * (1 + 0.45 * Math.sin(i * 7)),
      r * 0.5,
      '#c6f5ff',
    );
  }
  const side = d.right ? 1 : -1;
  const h = pile ? 15 : 68;
  dropped(c, scarf, d.x, y + 6, -side * 30, h * 0.69, (time - 0.21) / 0.65, -side * 0.22);
  dropped(c, helmet, d.x, y - 3, side * 39, h, (time - 0.24) / 0.78, side * 0.62);
  dropped(
    c,
    () => piece({ kind: 'carrot', x: 0, y: 0, angle: 0 }),
    d.x,
    y + 15,
    side * 14,
    h * 0.78,
    (time - 0.47) / 0.59,
    -side * 0.36,
  );
  for (let i = 0; i < 3; i++) {
    dropped(
      c,
      () => {
        dot(0, 0, 3, '#18273e');
        dot(-0.8, -1, 1, '#bed1f5');
      },
      d.x,
      y - 5 + i * 4,
      side * (12 - i * 13),
      h * 0.48,
      (time - 0.44 - i * 0.09) / 0.54,
      i * 2,
    );
  }
}
