import { bench } from '@hockey/game-core';
const { zone, stuck } = bench;
const bar = new Image();
bar.src = '/gym/parts.png';
// Source atlas rectangles and game dimensions, keyed by kilograms.
export const pieces: Record<number, [number, number, number, number, number, number]> = {
  25: [88, 264, 190, 593, 26, 106],
  20: [433, 268, 180, 582, 23, 104],
  15: [769, 290, 132, 540, 18, 98],
  10: [1051, 300, 133, 524, 16, 94],
  5: [1330, 321, 108, 477, 12, 76],
  2.5: [1581, 337, 94, 443, 11, 64],
};
export function plates(weight: number) {
  if (weight < 40 || weight > 120 || weight % 5) throw RangeError('weight');
  let left = (weight - 20) / 2;
  const result = [];
  for (const kg of [25, 20, 15, 10, 5, 2.5])
    while (left >= kg) {
      result.push(kg);
      left -= kg;
    }
  return result;
}
export function assemble(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, weight: number) {
  if (!atlas.naturalWidth) return;
  ctx.drawImage(atlas, 7, 44, 1760, 102, -192, -11, 384, 22);
  for (const side of [1, -1]) {
    ctx.save();
    ctx.scale(side, 1);
    let edge = -124;
    for (const kg of plates(weight)) {
      const [x, y, w, h, d, b] = pieces[kg]!;
      ctx.drawImage(atlas, x, y, w, h, edge - d, -b / 2, d, b);
      edge -= d - 3.8;
    }
    ctx.restore();
  }
}

export function drawPreview(el: HTMLCanvasElement, weight: number) {
  const ctx = el.getContext('2d')!;
  function refresh() {
    ctx.setTransform(2, 0, 0, 2, 400, 112);
    ctx.clearRect(-200, -56, 400, 112);
    assemble(ctx, bar, weight);
  }
  refresh();
  bar.addEventListener('load', refresh);
  return () => bar.removeEventListener('load', refresh);
}
export function createPress(ctx: CanvasRenderingContext2D) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = 0;
  return function draw(g: bench.PressState, delta: number) {
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 400, 600);
    const age = g.age - g.impactAt;
    const hard = g.impact > 2.42;
    const duration = hard ? 0.3 : 0.18;
    if (
      !motion.matches &&
      (g.phase === 'lower' || g.phase === 'fall') &&
      age >= 0 &&
      age < duration
    ) {
      const amount =
        Math.min(6.7, g.impact * (hard ? 1.18 : 0.9) * Math.sqrt(g.weight / 70)) *
        (1 - age / duration);
      ctx.translate(amount * Math.sin(age * 125), amount * Math.cos(age * 90));
    }
    visible =
      g.phase === 'lift' && !motion.matches
        ? visible + (g.height - visible) * (1 - Math.exp(-delta * 32))
        : g.height;
    const y = 430 - 205 * visible;
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    ctx.ellipse(200, 485, 164 - 40 * visible, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    if (g.phase === 'lift' || g.phase === 'ready') {
      const top = 430 - 205 * zone.high,
        bottom = 430 - 205 * zone.low;
      ctx.fillStyle = stuck(g) ? '#ff841f99' : '#ff841f33';
      ctx.fillRect(20, top, 360, bottom - top);
      ctx.strokeStyle = stuck(g) ? '#ffce72' : '#ffa946';
      ctx.lineWidth = stuck(g) ? 3 : 1.6;
      ctx.beginPath();
      for (const yy of [top, bottom]) {
        ctx.moveTo(20, yy);
        ctx.lineTo(380, yy);
      }
      ctx.stroke();
      if (g.phase === 'ready') {
        ctx.fillStyle = '#ffdc9e';
        ctx.textAlign = 'center';
        ctx.font = 'bold 14px system-ui';
        ctx.fillText('МЁРТВАЯ ТОЧКА', 200, (top + bottom) / 2 + 5);
      }
    }
    const color = g.phase === 'lower' ? '#65ffab' : g.phase === 'fall' ? '#ff8c77' : 'white';
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.save();
    ctx.shadowColor = '#142231';
    ctx.shadowBlur = 6;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.moveTo(20, 225);
    ctx.lineTo(380, 225);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#0b162bd9';
    ctx.beginPath();
    ctx.roundRect(146, 143, 108, 38, 19);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = 'bold 21px system-ui';
    ctx.fillStyle = color;
    ctx.fillText(g.weight + ' кг', 200, 169);
    ctx.save();
    ctx.translate(200, y);
    if (g.phase === 'lift' && !motion.matches)
      ctx.rotate(Math.sin(52 * g.age) * Math.min(0.022, g.reps * 0.0018) * visible);
    assemble(ctx, bar, g.weight);
    ctx.restore();
  };
}
