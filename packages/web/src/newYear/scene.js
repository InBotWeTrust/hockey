import {
  playerFrozen,
  counterFlight,
  maidenSize,
  flakeX,
  fatigue,
  actors,
  snowmanRecovery,
  storm,
  stormCycle,
  iceY,
  scale,
} from '@hockey/game-core/newYear';
import { puckOutcomeMotion, puckReboundObstacles } from '../game/puckOutcomeMotion';
import {
  PERSPECTIVE_PLAYER_OPTIONS as player,
  PERSPECTIVE_PUCK_OPTIONS as puck,
  PERSPECTIVE_GOAL_OPTIONS as gate,
} from '../game/perspectiveActors';
import { celebration, melt } from './victory.js';
import { PUCK_START, GOAL_OPENING } from '@hockey/game-core';
export function renderer(canvas, images, lights) {
  const c = canvas.getContext('2d');
  c.setTransform(2, 0, 0, 2, 0, 0);
  function sprite(name, x, y, w, h = w) {
    c.drawImage(images[name], x - w / 2, y - h / 2, w, h);
  }
  function dot(x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function piece(p) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.angle);
    c.lineWidth = 1.2;
    c.lineJoin = 'round';
    const r = p.radius;
    if (p.kind === 'bucket') {
      const metal = c.createLinearGradient(-12, 0, 12, 0);
      metal.addColorStop(0, '#881320');
      metal.addColorStop(0.28, '#ff7461');
      metal.addColorStop(0.53, '#e51f31');
      metal.addColorStop(1, '#75071b');
      c.strokeStyle = '#4b3546';
      c.beginPath();
      c.arc(0, 0, 11, 0, Math.PI);
      c.stroke();
      c.fillStyle = metal;
      c.beginPath();
      c.moveTo(-9, -12);
      c.lineTo(9, -12);
      c.lineTo(13, 8);
      c.lineTo(-13, 8);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.ellipse(0, 8, 13, 3, 0, 0, Math.PI * 2);
      c.fillStyle = '#45172b';
      c.fill();
      c.strokeStyle = '#ff9986';
      c.stroke();
      c.strokeStyle = '#fff5cf';
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(-5, -2);
        c.lineTo(5, -2);
        c.stroke();
        c.translate(0, -2);
        c.rotate(Math.PI / 3);
        c.translate(0, 2);
      }
    } else if (p.kind === 'carrot') {
      c.fillStyle = '#ff8728';
      c.strokeStyle = '#aa4611';
      c.beginPath();
      c.moveTo(-8, -4);
      c.lineTo(10, 0);
      c.lineTo(-8, 4);
      c.closePath();
      c.fill();
      c.stroke();
    } else {
      const snow = c.createRadialGradient(-r * 0.34, -r * 0.45, 1, 0, 0, r);
      snow.addColorStop(0, '#fff');
      snow.addColorStop(0.54, '#f4fcff');
      snow.addColorStop(1, '#91adcf');
      dot(0, 0, r, snow);
      c.strokeStyle = '#566c95';
      c.stroke();
      for (let i = 0; i < 22; i++) {
        const d = r * (0.25 + (0.67 * (i % 7)) / 7);
        dot(Math.cos(i * 2.4) * d, Math.sin(i * 2.4) * d, 0.85, i % 2 ? '#ffffffb0' : '#658dc033');
      }
      if (p.kind === 'head') {
        for (const x of [-5, 5]) {
          dot(x, -4, 2.1, '#191a32');
          dot(x - 0.5, -4.6, 0.65, 'white');
        }
        for (let i = -2; i <= 2; i++) dot(i * 3, 7 - i * i * 0.7, 1.15, '#252742');
        dot(0, 0, 1.5, '#995632');
      } else if (p.kind === 'middle') {
        for (const y of [-6, 5]) dot(0, y, 2.6, '#303448');
      }
    }
    c.restore();
  }
  function impact(g) {
    if (!g.impact) return;
    const { x, y, at, bucket } = g.impact;
    const age = g.t - at;
    if (age >= 0.36) return;
    const u = age / 0.36;
    c.save();
    c.globalAlpha = 1 - u;
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4,
        d = (12 + 42 * u) * (1 - 0.13 * (i % 4));
      dot(
        x + d * Math.cos(a),
        y + d * Math.sin(a) + u * u * 14,
        1 + (i % 3),
        bucket ? '#ffe695' : i % 2 ? '#b2dcff' : 'white',
      );
    }
    c.restore();
  }
  function drawPuck(g, a) {
    let x = a.x + puck.bladeOffsetX * scale,
      y = iceY(PUCK_START.y + puck.bladeOffsetY);
    if (g.result === 'counter' && g.t < g.next) {
      const age = g.t - g.flash;
      if (playerFrozen(g)) {
        dot(x, y, 4, '#10223c');
        return;
      }
      const passing = age < 0.28;
      const u = passing ? age / 0.28 : Math.min(1, (age - 0.28) / (counterFlight - 0.28));
      const ox = passing ? g.contact.x : a.goalie;
      const oy = passing ? g.contact.y : 390;
      const dx = (passing ? a.goalie : a.x - 10) - ox;
      const dy = (passing ? 390 : iceY(PUCK_START.y)) - oy;
      const cx = ox + dx * u,
        cy = oy + dy * u;
      c.save();
      c.shadowColor = '#009dff';
      c.shadowBlur = 16;
      if (u < 1) {
        const tail = Math.max(0, u - 0.32);
        const tx = ox + dx * tail,
          ty = oy + dy * tail;
        const beam = c.createLinearGradient(tx, ty, cx, cy);
        beam.addColorStop(0, '#56ccff00');
        beam.addColorStop(1, '#e7ffff');
        c.strokeStyle = beam;
        c.lineWidth = passing ? 4 : 9;
        c.beginPath();
        c.moveTo(tx, ty);
        c.lineTo(cx, cy);
        c.stroke();
      }
      dot(cx, cy, passing ? 6 : 10, '#77dfff');
      dot(cx, cy, 4, '#10223c');
      c.restore();
      return;
    }
    const shot = g.shot ?? g.contact;
    const age = g.shot ? 0 : g.t - g.flash;
    const bent = shot && (shot.slope || Math.abs(shot.drift) > 1);
    if (bent && age < 0.5) {
      c.save();
      c.globalAlpha = 0.4 * (1 - age / 0.5);
      c.lineCap = c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(shot.start, iceY(PUCK_START.y + puck.bladeOffsetY));
      for (const point of shot.path) c.lineTo(point.x, point.y);
      c.strokeStyle = '#28659d80';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = '#ecfcffea';
      c.lineWidth = 2.4;
      c.stroke();
      c.restore();
    }
    if (g.shot) {
      x = g.shot.x;
      y = g.shot.y;
      const startY = iceY(PUCK_START.y + puck.bladeOffsetY);
      const fraction = Math.min(1, 154 / Math.max(1, startY - y));
      const xx = x + (g.shot.start - x) * fraction,
        yy = y + (startY - y) * fraction;
      if (!bent && yy > y + 1) {
        const trail = c.createLinearGradient(x, y, xx, yy);
        trail.addColorStop(0, '#b6c2d2b0');
        trail.addColorStop(1, '#d6dde800');
        c.strokeStyle = trail;
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(xx, yy);
        c.lineTo(x, y);
        c.stroke();
      }
    } else if (g.t < g.next) {
      x = g.contact.x;
      y = g.contact.y;
      if (g.result === 'miss' || g.result === 'save') {
        let from = {
          x: x / scale,
          y: g.result === 'save' ? 92 : GOAL_OPENING.y,
        };
        const motion = puckOutcomeMotion(
          g.result,
          from,
          false,
          1.25,
          puckReboundObstacles(a.gate.offsetX, a.keeper),
        );
        let to = motion.end,
          u = Math.min(1, ((g.t - g.flash) * 1000) / motion.durationMs);
        const wp = motion.waypoint;
        if (wp && u < wp.progress) {
          to = wp.position;
          u /= wp.progress;
        } else {
          if (wp) {
            from = wp.position;
            u = (u - wp.progress) / (1 - wp.progress);
          }
          u = 1 - (1 - u) ** 2;
        }
        x = scale * (from.x + (to.x - from.x) * u);
        y = iceY(from.y + (to.y - from.y) * u, 1);
      }
    }
    const r = 3.3 * scale;
    c.beginPath();
    c.ellipse(x + 0.8, y + 1.8, r * 1.75, r * 0.7, 0, 0, Math.PI * 2);
    c.fillStyle = '#0f172a20';
    c.fill();
    c.beginPath();
    c.ellipse(x, y, r * puck.radiusScaleX, r * puck.radiusScaleY, 0, 0, Math.PI * 2);
    c.fillStyle = '#111';
    c.fill();
  }
  let lastShake;
  function round(t, g, ending, cleared, idle, entrance) {
    if (g.impact?.bucket && g.t - g.impact.at < 0.135 && lastShake !== g.impact) {
      lastShake = g.impact;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        canvas.animate?.(
          [
            { transform: 'translateX(0)' },
            { transform: 'translateX(-1.6px)' },
            { transform: 'translateX(1.2px)' },
            { transform: 'translateX(-0.7px)' },
            { transform: 'translateX(0)' },
          ],
          135,
        );
    }
    const a = actors(g),
      frozen = g.t < g.freeze,
      won = g.status === 'won',
      wind = won ? 0 : storm(g),
      end = won ? t - ending : 0;
    sprite('arena-v3', 303, 500, 606, 1000);
    sprite('wire', 303, 307, 544, 51);
    lights.bulbCenters.forEach(([x, y], i) => {
      const on = i < g.goals,
        bx = 31 + (x * 544) / 1312,
        by = 281.5 + (y * 51) / 124;
      if (on) dot(bx, by + 3, 11 + Math.sin(t * 5 + i) * 2, '#ffb01860');
      sprite(on ? 'bulb-on' : 'bulb-off', bx, by, 24);
    });
    const saving =
      (g.result === 'save' && g.t < g.next) || (g.result === 'counter' && g.t - g.flash < 0.55);
    const w = gate.gateWidth * scale,
      h = w / gate.gateAspect;
    if (idle) return;
    sprite('test-goal-clean', a.goal, 390 - h / 2 + (entrance?.goalOffset ?? 0), w, h);
    const gx = entrance?.x ?? (won ? 303 : a.goalie);
    const gy = entrance?.keeperY ?? (saving ? 378 : 368);
    sprite(
      'ded-moroz-' + (won ? 'win' : frozen ? 'frozen' : saving ? 'save' : 'ready'),
      gx,
      gy,
      101,
    );
    const m = won
      ? celebration(a.maiden, g.maidenSides[Math.floor(g.t / stormCycle)], end)
      : a.maiden;
    const phase = g.t % stormCycle;
    if (m) {
      const pose = won ? m.pose : !a.casting ? 'idle' : phase < 3.65 ? 'raise' : 'cast';
      c.save();
      c.translate(m.x, won ? m.y : m.y - 15);
      if (!m.right) c.scale(-1, 1);
      sprite('snegurochka-' + pose, 0, 0, won ? m.size : maidenSize);
      c.restore();
    }
    for (const d of a.defenders) {
      if (d.pieces.length && !won) {
        d.pieces.forEach(piece);
        continue;
      }
      let pose = d.right ? 'right' : 'left';
      if (d.age < snowmanRecovery) {
        const step = Math.min(d.age, snowmanRecovery - d.age);
        pose = step < 0.1 ? 'hit' : 'break-' + Math.min(4, Math.floor(step * 9) + 1);
      } else if (frozen) pose = 'frozen';
      if (won) {
        melt(c, d, pose, end, piece, sprite, dot);
        continue;
      }
      const x = entrance ? (d.right ? 606 - entrance.x : entrance.x) : d.x;
      const y = d.y + (iceY(350) - d.y) * (entrance?.remaining ?? 0);
      sprite('snowman-' + pose, x, y, 94);
    }
    if (!won) impact(g);
    if (!won && a.flake) {
      c.save();
      c.translate(a.flake.x, a.flake.y);
      c.rotate(t * 1.6);
      c.shadowBlur = 24;
      c.shadowColor = '#0af';
      sprite('snowflake', 0, 0, 57 + 4 * Math.sin(t * 6));
      c.restore();
    }
    if (!won && m && phase >= 3.65 && phase < 4) {
      const u = (phase - 3.65) / 0.35;
      const origin = m.x + (m.right ? -56 : 56);
      sprite(
        'snowflake',
        origin + (flakeX(Math.floor(g.t / stormCycle)) - origin) * u,
        m.y + 17 + (696 - m.y) * u,
        20 + 34 * u,
      );
    }

    const px = entrance?.x ?? a.x;
    const py = entrance?.playerY ?? iceY(PUCK_START.y);
    const firing = g.t - g.release < player.shotDurationMs / 1000;
    const iced = playerFrozen(g);
    const resting = !iced && !fatigue(g).canShoot && !g.shot;
    const width = (resting ? player.restSpriteWidth : player.spriteWidth) * scale;
    sprite(
      iced
        ? 'player-frozen'
        : resting
          ? 'player-rest'
          : firing
            ? 'ultimate-player-right-shoot'
            : 'ultimate-player-right',
      px,
      py,
      width,
      width / (resting ? player.restSpriteAspect : player.spriteAspect),
    );
    if (!won && (!entrance || entrance.done)) drawPuck(g, a);
    const flakes = 40 + Math.floor(Math.abs(wind) * 355);
    for (let i = 0; i < flakes; i++) {
      const y = (i * 173 + t * (40 + (i % 11) * 8)) % 1000;
      const x =
        (((i * 347 + g.snowfallX * (0.8 + (i % 5) * 0.1) + 10 * Math.sin(i + t)) % 606) + 606) %
        606;
      if (wind && i % 4 === 0) {
        c.beginPath();
        c.moveTo(x - wind * 22, y - 4);
        c.lineTo(x, y);
        c.strokeStyle = '#ffffff70';
        c.lineWidth = 1.5;
        c.stroke();
      }
      dot(x, y, 1 + (i % 3) * 0.65, '#ffffffaa');
    }
    if (won) {
      for (let i = 0; i < 5; i++) {
        const u = (end + i * 0.21) % 1;
        for (let j = 0; j < 24; j++) {
          const angle = (j * Math.PI) / 12;
          dot(
            80 + i * 110 + Math.cos(angle) * 90 * u,
            145 + (i % 2) * 135 + Math.sin(angle) * 90 * u + u * u * 35,
            4 * (1 - u),
            ['#ffde82', '#fff', '#76e5ff'][j % 3],
          );
        }
      }
      if (cleared.size === 3 && end > 2.45)
        sprite(end > 2.9 ? 'sack-open' : 'sack-closed', 303, 740, 152);
    }
  }
  return { round };
}
