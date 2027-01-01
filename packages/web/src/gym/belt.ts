import { treadmill } from '@hockey/game-core';
const { targets, incline } = treadmill;
type Run = ReturnType<typeof treadmill.startRun>;
type Print = { x: number; y: number; r: number; foot: number; gold?: boolean };
export function createBelt(ctx: CanvasRenderingContext2D) {
  const treadmillImage = new Image();
  treadmillImage.src = '/gym/belt.webp';
  const sole = new Path2D(
    'M-7 11Q-6 7 -10 -3C-15 -17 -7 -28 3 -24C12 -20 11 -10 8 -4L7 3L-6 5ZM-6 10L7 8Q10 22 1 23Q-6 23 -6 10',
  );

  function shoe(x: number, y: number, size: number, side: number, lit: boolean) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale((side ? -1 : 1) * size, size);
    ctx.rotate(-0.04);
    ctx.fillStyle = lit ? '#94ffbc' : '#f1f8ff';
    ctx.fill(sole);
    ctx.clip(sole);
    ctx.strokeStyle = '#112335';
    ctx.lineWidth = 1.8;
    for (let j = -15; j <= -5; j += 5) {
      ctx.beginPath();
      ctx.moveTo(-12, j);
      ctx.lineTo(12, j - 3);
      ctx.stroke();
    }
    ctx.restore();
  }
  function belt(g: Run) {
    ctx.setTransform(2.5, 0, 0, 2.5, 0, 0);
    ctx.clearRect(0, 0, 400, 600);
    const s = g.stages[g.stage]!;
    const green = '#82ffbe',
      color = g.breathless ? '#ff756b' : (g.adaptive ? g.recovering : g.pulse >= 165) ? '#ffcf68' : green;
    if (treadmillImage.naturalWidth) ctx.drawImage(treadmillImage, 0, 0, 400, 600);
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = 'bold 24px system-ui';
    ctx.fillText(Math.floor(g.distance) + ' м', 200, 40);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui';
    ctx.fillText('из ' + g.target + ' м', 200, 61);
    ctx.fillStyle = '#081525ef';
    ctx.beginPath();
    ctx.roundRect(86, 117, 228, 86, 20);
    ctx.fill();
    ctx.fillStyle = '#afc7df';
    ctx.font = '600 15px system-ui';
    ctx.fillText('км/ч', 150, 184);
    ctx.fillText('наклон', 250, 184);
    ctx.fillStyle = 'white';
    ctx.font = '800 32px system-ui';
    ctx.fillText((g.speed * 3.6).toFixed(1).replace('.', ','), 150, 157);
    ctx.fillText(incline(g) + '%', 250, 157);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i < g.stage ? green : '#435366';
      ctx.fillRect(110 + i * 31, 192, 26, 4);
      if (i === g.stage) {
        ctx.fillStyle = green;
        ctx.fillRect(110 + i * 31, 192, (26 * (g.time - s.start)) / (s.end - s.start), 4);
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(122, 250);
    ctx.lineTo(278, 250);
    ctx.lineTo(346, 544);
    ctx.lineTo(54, 544);
    ctx.closePath();
    ctx.clip();
    for (let y = 245 + (g.travel % 32); y < 550; y += 32) {
      ctx.fillStyle = '#ffffff12';
      ctx.fillRect(50, y, 300, 2);
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#e3f2ff58';
        ctx.fillRect(198 + side * (64 + (y - 250) * 0.23), y, 5, 14);
      }
    }
    ctx.restore();
    const captions: Record<string, string> = {
      offer: 'Золотой для рывка',
      burst: 'Рывок  ' + (6 - g.remaining) + ' / 6',
      hill: 'Тяни вниз',
      jump: 'Оба сразу',
      rest: 'Восстановление',
      finish: 'Финиш',
    };
    if (captions[g.drill]) {
      ctx.fillStyle = '#07121feb';
      ctx.beginPath();
      ctx.roundRect(86, 211, 228, 37, 16);
      ctx.fill();
      ctx.fillStyle = ['burst', 'offer'].includes(g.drill) ? '#ffdc66' : '#effaff';
      ctx.font = 'bold 20px system-ui';
      ctx.fillText(captions[g.drill]!, 200, 237);
    }
    const visible = targets(g);
    if (g.drill === 'jump') {
      ctx.fillStyle = '#c9aaff';
      ctx.fillRect(visible[0]!.x, visible[0]!.y - 4, visible[1]!.x - visible[0]!.x, 8);
    }
    function drawPrint({ x, y, r, foot, gold }: Print, hit: boolean) {
      hit = hit || g.contact?.foot === foot;
      const swipe = g.drill === 'hill' && !hit;
      if (swipe) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = '#125d87ef';
        ctx.beginPath();
        ctx.roundRect(-r, 0, 2 * r, 86, r * 0.8);
        ctx.fill();
        ctx.strokeStyle = '#c2faff';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-14, 52);
        ctx.lineTo(0, 68);
        ctx.lineTo(14, 52);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = hit
        ? '#068451'
        : gold
          ? '#bf6d02'
          : g.drill === 'jump'
            ? '#57318d'
            : swipe
              ? '#13557d'
              : '#102b44ef';
      if (gold) {
        ctx.shadowColor = '#ffca41';
        ctx.shadowBlur = 22;
      }
      ctx.fill();
      ctx.lineWidth = gold ? 5 : 3;
      ctx.strokeStyle = hit
        ? '#92ffb6'
        : gold
          ? '#ffe87a'
          : g.drill === 'jump'
            ? '#dfcaff'
            : '#a0e3ff';
      ctx.stroke();
      if (!hit && !gold && g.recovering && g.drill !== 'rest') {
        const progress = Math.min(1, (g.time - g.lastStep) / treadmill.recoveryBeat);
        ctx.beginPath();
        ctx.arc(x, y, r + 3 + 16 * (1 - progress), 0, Math.PI * 2);
        ctx.lineWidth = progress === 1 ? 6 : 3;
        ctx.strokeStyle = progress === 1 ? '#82ffbe' : '#ffcf68';
        ctx.stroke();
      }
      shoe(x, y, r / 31, foot, hit);
      ctx.restore();
    }
    if (g.flash && g.time - g.flash.time < 0.21) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (0.21 - g.time + g.flash.time) / 0.11);
      drawPrint(g.flash, true);
      ctx.restore();
    }
    for (const p of visible) drawPrint(p, false);
  }
  return belt;
}
