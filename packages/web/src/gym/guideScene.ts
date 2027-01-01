import { guideIce as sizes } from './guideGeometry';
import { bench, treadmill, type ShotResult } from '@hockey/game-core';
import { createBelt } from './belt';
import { createPress } from './press';
import type { GuideId } from './ExerciseGuide';

export const guideResultMs = 780;
export const guideHand =
  'M-6 28V0a6 6 0 0 1 12 0v15q7-5 12 2q8-3 12 5q10-2 10 10v12q0 10-7 19H4L-19 34q-3-10 6-8l7 6Z';
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => (1 - Math.cos(Math.PI * clamp(x))) / 2;
const athlete = { strength: 10, endurance: 20, fatigue: 0, local: 0, attempts: 0 };

// A separate display clock and scratch canvas keep demonstrations out of live input and replay.
export function drawGuide(
  canvas: HTMLCanvasElement,
  control: HTMLSpanElement | null,
  id: GuideId,
  step: number,
  clock: { paused: boolean; elapsed: number },
  onResult: (result: ShotResult | null) => void,
) {
  let showingResult = false;
  const ctx = canvas.getContext('2d')!;
  const scratch = document.createElement('canvas');
  scratch.width = 1000;
  scratch.height = 1500;
  const gym = id === 'run' || id === 'barbell';
  const belt = id === 'run' ? createBelt(scratch.getContext('2d')!) : null;
  const press = id === 'barbell' ? createPress(scratch.getContext('2d')!) : null;
  const runner = treadmill.startRun(
    { exercise: 'run', program: 0, seconds: 60, pace: 12 },
    athlete,
    1,
  );
  const bar = bench.startPress({ exercise: 'barbell', weight: 40, goal: 1 }, athlete);
  const images = new Map<string, HTMLImageElement>();
  function sprite(name: string, x: number, y: number, width: number, height: number) {
    let image = images.get(name);
    if (!image) {
      image = new Image();
      image.src = '/sprites/' + name + '.webp';
      images.set(name, image);
    }
    if (!image.naturalWidth) return;
    const k = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * k,
      h = image.naturalHeight * k;
    ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
  }
  const hand = new Path2D(guideHand);
  function action(text: string, down: boolean, show: boolean) {
    if (!control) return;
    if (control.textContent !== text) control.textContent = text;
    control.dataset.gesture = show ? (down ? 'tap' : 'ready') : 'done';
  }
  function finger(x: number, y: number, down: boolean) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.25);
    ctx.scale(down ? 0.84 : 1, down ? 0.84 : 1);
    ctx.strokeStyle = '#123251';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#071d4499';
    ctx.shadowBlur = 10;
    if (down) {
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, 2 * Math.PI);
      ctx.strokeStyle = '#15e3ff';
      ctx.stroke();
      ctx.strokeStyle = '#123251';
    }
    ctx.fill(hand);
    ctx.stroke(hand);
    ctx.restore();
  }
  function badge(text: string, y: number, bg = '#102941', color = '#fff') {
    ctx.font = 'bold 19px system-ui';
    const w = ctx.measureText(text).width + 46;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(200 - w / 2, y - 21, w, 42, 21);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(text, 200, y + 7);
  }
  function running(t: number) {
    const beats = [0, 0.38, 0.76, 1.14, 1.52, 1.9, 2.55, 3.2, 3.85, 4.5, 5.15, 5.8];
    const index = step ? Math.floor(t / 0.85) : beats.filter((b) => t >= b).length - 1;
    const phase = step
      ? (t % 0.85) / 0.85
      : (t - beats[index]!) / (beats[index + 1]! - beats[index]!);
    const slow = !step && index >= 5 && t < 5.65;
    runner.started = true;
    runner.time = t;
    runner.lastStep = t - phase * (slow ? 0.65 : 0.38);
    runner.recovering = slow;
    runner.pulse = index >= 5 && !step ? 164 - (16 * (t - 1.9)) / 3.9 : 132 + 12 * t;
    runner.speed = slow ? 2.45 : 3.4;
    runner.travel = index * 130 + phase * 130;
    runner.nextFoot = step === 1 && index ? (index - 1) % 2 : index % 2;
    runner.offset = Math.min(1, phase * 1.12) * 120;
    runner.drill = ['run', index ? 'burst' : 'offer', 'hill', 'jump'][step]!;
    runner.remaining = 7 - index;
    belt!(runner);
    ctx.drawImage(scratch, 0, 500, 1000, 1000, 0, 20, 400, 400);
    if (!step)
      badge(
        '♥ ' + Math.round(runner.pulse) + ' уд/мин',
        34,
        '#07182c',
        slow ? '#ffcd57' : '#84ffc1',
      );
    const visible = treadmill.targets(runner);
    for (const p of visible) {
      if (step === 1 && !('gold' in p && p.gold)) continue;
      const swipe = step === 2 ? smooth((phase - 0.48) / 0.34) * 64 : 0;
      const x =
        step === 3 || (step === 1 && !index)
          ? p.x
          : p.x + (p.foot ? -1 : 1) * 90 * (1 - smooth(phase * 1.7));
      finger(x, p.y - 180 + swipe, phase > (step === 2 ? 0.48 : slow ? 0.925 : 0.82));
    }
  }
  function lifting(t: number) {
    const hits = [0.45, 0.78, 1.11, 1.31, 1.51, 1.71, 2.04, 2.37];
    const count = hits.filter((at) => at <= t).length;
    bar.phase = count === 8 ? 'lower' : count ? 'lift' : 'ready';
    bar.height = (count / 8) * (1 - smooth((t - 2.85) / 0.6));
    press!(bar, 0.03);
    ctx.drawImage(scratch, 0, 350, 1000, 825, 0, 0, 400, 330);
    const down = hits.some((at) => t >= at && t - at < 0.12);
    action(count === 8 ? 'Жим засчитан' : 'ЖАТЬ', down, count !== 8);
  }
  function keeperSlider(position: number) {
    // Match the training slider's 17% inset, 66% width and thumb travel.
    const x = 200 + position * 111;
    const y = 353;
    ctx.save();
    const track = ctx.createLinearGradient(0, y - 6, 0, y + 6);
    track.addColorStop(0, '#52709499');
    track.addColorStop(1, '#8393a949');
    ctx.fillStyle = track;
    ctx.beginPath();
    ctx.roundRect(68, y - 6, 264, 12, 6);
    ctx.fill();
    const thumb = ctx.createLinearGradient(x - 21, y - 18, x + 21, y + 18);
    thumb.addColorStop(0, '#435874');
    thumb.addColorStop(1, '#152039');
    ctx.fillStyle = thumb;
    ctx.shadowColor = '#132a4945';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 21, y - 18, 42, 36, 18);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    finger(x, y, true);
  }
  function ice(t: number) {
    const grad = ctx.createLinearGradient(0, 0, 0, 420);
    grad.addColorStop(0, '#aae0fa');
    grad.addColorStop(0.6, '#effaff');
    grad.addColorStop(1, '#bbdff4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 400, 420);
    ctx.strokeStyle = '#3678b82b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(200, 218, 87, 0, 2 * Math.PI);
    ctx.moveTo(0, 218);
    ctx.lineTo(400, 218);
    ctx.stroke();
    if (id === 'cones' || id === 'slalom') {
      const u = clamp(t / 4);
      const path = (p: number) => [200 + 93 * Math.sin(p * 3 * Math.PI), 327 - p * 270] as const;
      ctx.strokeStyle = '#2771ac';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) ctx.lineTo(...path(i / 100));
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of [1 / 6, 0.5, 5 / 6]) {
        const [cx, cy] = path(p);
        for (const dx of id === 'cones' ? [0] : [-52, 52]) {
          ctx.save();
          ctx.translate(cx + dx, cy);
          if (p < u && id === 'cones') ctx.rotate(1.35);
          ctx.fillStyle = '#ff5a14';
          ctx.fillRect(-15, -4, 30, 7);
          ctx.beginPath();
          ctx.moveTo(-11, 0);
          ctx.lineTo(-3, -29);
          ctx.lineTo(3, -29);
          ctx.lineTo(11, 0);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.fillRect(-7, -16, 14, 5);
          ctx.restore();
        }
      }
      const [x, y] = path(u);
      sprite('training-goalie-amateur', x, y - 18, 76, 68);
      finger(x + 22, y + 22, true);
      return;
    }
    const defense = id === 'defense',
      open = id === 'open';
    const side = t < 3.2 ? 1 : -1;
    const a = t % 3.2;
    const lane = 200 + side * 29;
    const direction = side * smooth((a - 0.35) / 1.22) * (1 - smooth((a - 2.55) / 0.65));
    const keeper = 200 + (open ? -42 : 29) * direction;
    const fired = a > 1.5,
      save = !open && a >= 2.02;
    const size = save ? sizes.save : sizes.keeper;
    sprite('test-goal-clean', 200, 57, sizes.gate, sizes.gateHeight);
    sprite(
      save ? 'training-goalie-amateur-save' : 'training-goalie-amateur',
      keeper,
      104 + (save ? sizes.saveShift : 0),
      size,
      size,
    );
    const playerY = 245;
    // The street player's blade is on the right, above skate level.
    const bladeX = sizes.player * 0.43;
    const bladeY = playerY + sizes.playerHeight * 0.25;
    const shooting = fired && a < 1.98;
    const launchX = defense ? 200 + side * 62 : lane;
    if (defense) {
      for (const flank of [-1, 1]) {
        const hand = flank < 0 ? 'right' : 'left';
        const pose = flank === side && shooting ? '-shoot' : '';
        sprite(
          'street-player-' + hand + pose,
          200 + flank * (62 + bladeX),
          playerY,
          sizes.player,
          sizes.playerHeight,
        );
      }
    } else {
      sprite(
        'street-player-right' + (shooting ? '-shoot' : ''),
        lane - bladeX,
        playerY,
        sizes.player,
        sizes.playerHeight,
      );
    }
    const flight = clamp((a - 1.5) / 0.52);
    const radius = 5.4 - 1.6 * flight;
    ctx.fillStyle = '#122235';
    ctx.beginPath();
    ctx.ellipse(
      launchX + (lane - launchX) * flight,
      bladeY + (open ? 67 - bladeY : 132 - bladeY) * flight,
      radius,
      radius * 0.68,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    if (defense) keeperSlider(direction);
    else {
      action(!open && save ? 'ОТДЫХ' : 'БРОСОК', fired && a < 1.72, !save);
    }
    const visible = flight === 1 && a < 2.02 + guideResultMs / 1000;
    if (visible !== showingResult) {
      showingResult = visible;
      onResult(!visible ? null : open
        ? { type: 'goal', hitPoint: { x: lane, y: 67 } }
        : { type: 'save', goalieContact: { x: lane, y: 132 } });
    }
  }
  let frame = 0,
    last = -100;
  let previous = performance.now();
  const start = previous;
  function paint(now: number) {
    frame = requestAnimationFrame(paint);
    if (!clock.paused) clock.elapsed += Math.min(100, now - previous) / 1000;
    previous = now;
    if (now - last < 30 || (clock.paused && now - start > 2000)) return;
    last = now;
    const duration =
      id === 'run'
        ? step === 1
          ? 5.95
          : step
            ? 3.4
            : 5.8
        : press
          ? 3.8
          : id === 'cones' || id === 'slalom'
            ? 4.45
            : 6.4;
    const t = clock.elapsed % duration;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = gym ? '#102239' : '#eaf6ff';
    ctx.fillRect(0, 0, 400, 420);
    if (belt) running(t);
    else if (press) lifting(t);
    else ice(t);
  }
  frame = requestAnimationFrame(paint);
  return () => cancelAnimationFrame(frame);
}
