// All positions use the motion canvas's 3000 x 1000 map coordinates.
const tau = Math.PI * 2;
const colors = ['#ff415f', '#54edff', '#ffd058', '#c28aff', '#54ffbc'];
const duration = { gifts: 10, snow: 5.5, rocket: 3.5, flight: 4, ice: 6, salute: 3.7 };
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const center = (car) => (car.x + car.width / 2) * 30;
const direction = (car) => (car.mirror ? -1 : 1);

function star(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      d = i % 2 ? r * 0.28 : r;
    c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  c.closePath();
  c.fill();
}
function line(c, x, y, u, v, width, color) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.stroke();
}
function burst(c, x, y, t, r, color) {
  if (t < 0 || t > 1.65) return;
  c.save();
  c.globalAlpha = clamp((1.65 - t) * 1.5);
  const scale = r * (1 - Math.exp(-t * 3));
  for (let i = 0; i < 72; i++) {
    const a = i * 2.4,
      d = scale * (0.44 + (i % 7) * 0.09);
    const u = Math.cos(a) * d,
      v = Math.sin(a) * d;
    const py = y + 42 * t * t;
    line(c, x + u * 0.88, py + v * 0.88, x + u, py + v, 2.4, i % 3 ? color : '#ffdc81');
    star(c, x + u, py + v, 2.5 + 2 * Math.cos(i + t * 13), '#fffce5');
  }
  star(c, x, y, 36 * clamp(1 - t * 3), 'white');
  c.restore();
}
function box(c, x, y, color, t) {
  c.save();
  c.translate(x, y);
  c.scale(0.64, 0.64);
  c.shadowColor = '#17234288';
  c.shadowBlur = 5;
  c.shadowOffsetY = 3;
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(-18, -12, 36, 29, 4);
  c.fill();
  c.shadowColor = 'transparent';
  const shade = c.createLinearGradient(-18, 0, 18, 0);
  shade.addColorStop(0, '#ffffff3d');
  shade.addColorStop(0.55, '#ffffff00');
  shade.addColorStop(1, '#26052870');
  c.fillStyle = shade;
  c.fill();
  c.fillStyle = '#280d353d';
  c.fillRect(-18, -9, 36, 5);
  c.fillStyle = color;
  c.fillRect(-20, -14, 40, 9);
  c.fillStyle = '#fff5';
  c.fillRect(-20, -14, 40, 2);
  c.fillRect(-17, -4, 3, 18);
  c.fillStyle = '#ffce48';
  c.fillRect(-4, -14, 8, 31);
  c.strokeStyle = '#ffdf68';
  c.lineWidth = 3.5;
  for (const d of [-1, 1]) {
    c.beginPath();
    c.ellipse(d * 6, -18, 8, 4, d * -0.55, 0, tau);
    c.stroke();
  }
  star(c, 14, -12, 5 + Math.sin(t * 6) * 3, '#fffada');
  c.restore();
}
function snowfall(c, left, right, t) {
  c.save();
  c.globalAlpha = clamp(Math.min(t * 2, 5.5 - t));
  c.fillStyle = 'white';
  for (let i = 0; i < Math.min(500, (right - left) * 0.42); i++) {
    const x = left + ((i * 177.37 + t * 94 + Math.sin(t * 2 + i) * 36 + 80) % (right - left));
    const y = ((i * 93.4 + t * (112 + (i % 8) * 26)) % 1020) - 10;
    if (i % 11 === 0) {
      for (let k = 0; k < 3; k++) {
        const dx = 7 * Math.cos((k * Math.PI) / 3 + t),
          dy = 7 * Math.sin((k * Math.PI) / 3 + t);
        line(c, x - dx, y - dy, x + dx, y + dy, 1.8, '#efffff');
      }
    } else {
      c.beginPath();
      c.arc(x, y, 1 + (i % 4) * 0.7, 0, tau);
      c.fill();
    }
  }
  c.restore();
}

export function createSleighMagic(world, c, random = Math.random) {
  let now = 0,
    left = 0,
    right = 3000,
    active = null,
    bag = [],
    gifts = [],
    pops = [];
  const buttons = new Map();
  function target(label, width) {
    const el = world.ownerDocument.createElement('button');
    el.type = 'button';
    el.setAttribute('aria-label', label);
    el.style.cssText =
      'position:absolute;transform:translate(-50%,-50%);border:0;padding:0;background:transparent;cursor:pointer;z-index:4;min-height:44px;min-width:44px;height:5%;width:' +
      width +
      '%;';
    world.append(el);
    return el;
  }
  function position(el, x, y) {
    el.style.left = x / 30 + '%';
    el.style.top = y / 10 + '%';
  }
  function reset() {
    for (const gift of gifts) gift.button.remove();
    gifts = [];
    pops = [];
    active = null;
  }
  function clear() {
    if (!active && !buttons.size) return;
    reset();
    for (const el of buttons.values()) el.remove();
    buttons.clear();
  }
  function collect(gift) {
    if (gift.taken || active?.kind !== 'gifts') return;
    gift.taken = true;
    gift.button.remove();
    pops.push({ x: gift.x, y: gift.y, start: now });
    if (gifts.every((g) => g.taken)) {
      active = { kind: 'salute', start: now, x: (gifts[0].x + gifts.at(-1).x) / 2 };
    }
  }
  function start(car) {
    if (active) return;
    if (!bag.length) bag = ['gifts', 'snow', 'rocket', 'flight', 'ice'];
    const kind = bag.splice(Math.floor(random() * bag.length), 1)[0];
    const dir = direction(car),
      x = center(car) - dir * 42,
      y = car.baseline * 10 - 32;
    active = { kind, start: now, key: car.key, x, y, dir, baseline: car.baseline, car, edge: x };
    if (kind === 'gifts') {
      const n = 3 + Math.floor(random() * 3),
        step = Math.min(75, (right - left - 70) / (n - 1));
      const first = clamp(x - (step * (n - 1)) / 2, left + 35, right - 35 - step * (n - 1));
      for (let i = 0; i < n; i++) {
        const button = target('Собрать подарок', 1.8);
        button.style.visibility = 'hidden';
        const gift = { button, x: first + step * i, y: 742 - (i % 2) * 14, index: i, taken: false };
        button.onclick = () => collect(gift);
        position(button, x, y);
        gifts.push(gift);
      }
    }
  }
  function lift(car) {
    if (active?.kind !== 'flight' || car.id !== 'traffic-sleigh' || active.key !== car.key)
      return 0;
    return 345 * Math.sin((Math.PI * (now - active.start)) / duration.flight) ** 2;
  }
  function frame(time, actors, min, max) {
    now = time;
    left = min;
    right = max;
    if (active && now - active.start >= duration[active.kind]) reset();
    const live = new Set();
    for (const car of actors) {
      if (car.id !== 'traffic-sleigh') continue;
      if (active && car.key === active.key) {
        active.car = car;
        if (Math.abs(center(car) - active.edge) < 250) active.edge = center(car) - active.dir * 42;
      }
      if (center(car) < left - 75 || center(car) > right + 75) continue;
      live.add(car.key);
      let el = buttons.get(car.key);
      if (!el) {
        el = target('Дед Мороз на санях', car.width);
        buttons.set(car.key, el);
      }
      el.onclick = () => start(car);
      position(el, center(car), car.baseline * 10 - 21 - lift(car));
    }
    for (const [key, el] of buttons)
      if (!live.has(key)) {
        el.remove();
        buttons.delete(key);
      }
  }
  function skid(car) {
    if (active?.kind !== 'ice' || car.baseline !== active.baseline || car.key === active.key)
      return 0;
    const distance = (active.edge - center(car)) * active.dir;
    if (distance < 0 || distance > Math.abs(active.edge - active.x) + 310) return 0;
    const t = now - active.start;
    return 0.068 * Math.sin(t * 6 + car.x * 0.16) * clamp(t * 3) * clamp(6 - t);
  }
  // The sleigh launches boxes above traffic. Each one joins the far sidewalk on landing.
  function paintGifts(landed) {
    const { x, y, dir, start } = active;
    const t = now - start;
    for (const g of gifts) {
      if (g.taken) continue;
      const a = clamp((t - g.index * 0.09) / 0.72);
      if ((a === 1) !== landed) continue;
      const px = x + (g.x - x) * a,
        py = y + (g.y - y) * a - 130 * Math.sin(a * Math.PI);
      position(g.button, px, py);
      g.button.style.visibility = a === 1 ? 'visible' : 'hidden';
      c.save();
      c.globalAlpha = clamp(10 - t);
      c.translate(px, py);
      c.rotate((1 - a) * dir * 4);
      box(c, 0, 0, ['#e92648', '#0c94e8', '#13af83', '#a74bea', '#ff6252'][g.index], t + g.index);
      c.restore();
    }
  }
  function road() {
    if (active?.kind === 'gifts') return paintGifts(true);
    if (active?.kind !== 'ice') return;
    const { edge, x, baseline, dir, start } = active,
      t = now - start;
    // Fix the texture to the asphalt as the runners expose more of the frozen track.
    const travelled = (edge - x) * dir;
    const tail = -310 * clamp(t * 2);
    const fade = clamp(t * 3) * clamp(6 - t);
    c.save();
    c.translate(x, baseline * 10 - 3);
    c.scale(dir, 1);
    const gradient = c.createLinearGradient(0, -16, 0, 16);
    gradient.addColorStop(0, '#c9e6ff00');
    gradient.addColorStop(0.24, '#cce8ff55');
    gradient.addColorStop(0.5, '#91bbdb40');
    gradient.addColorStop(0.8, '#d9f1ff66');
    gradient.addColorStop(1, '#c9e6ff00');
    c.fillStyle = gradient;
    c.globalAlpha = fade * 0.78;
    c.beginPath();
    for (const side of [-1, 1]) {
      const first = side < 0 ? tail : travelled;
      const last = side < 0 ? travelled : tail;
      for (let i = first; (i - last) * side > 0; i -= side * 4) {
        const taper = clamp((i - tail) / 88) * clamp((travelled - i) / 32);
        const edgeWidth = 15 + 2 * Math.sin(i * 0.12) + 1.4 * Math.cos(i * 0.38 + side);
        c.lineTo(i, side * edgeWidth * taper);
      }
    }
    c.closePath();
    c.fill();
    // Two fine runner marks and broken reflections.
    for (let i = Math.floor(tail / 5) * 5; i < travelled; i += 5) {
      const taper = clamp((i - tail) / 72) * clamp((travelled - i) / 32);
      const noise = Math.sin(i * 1.351) * Math.cos(i * 0.32);
      const offset = 2 * Math.sin(i * 0.07) + noise * 2;
      c.globalAlpha = fade * taper * (0.78 + 0.22 * noise);

      if (i % 15 === 0) {
        for (const side of [-1, 1]) {
          const y = side * 6 + Math.sin(i * 0.033) * 0.6;
          line(c, i, y, i + 14, y + 0.25, 1, '#ebf8ff80');
        }
      }
      const y = offset + noise * 11;
      line(c, i, y, i + 5 + noise * 5, y - 0.6, 0.85, '#d7f0ff95');
      c.fillStyle = '#e6f4ff99';
      c.fillRect(i + 2, offset + 11 * Math.sin(i * 6.2), 1.6, 0.9);
    }
    c.restore();
  }
  function paint() {
    if (!active) return;
    const { kind, start, x, dir, car } = active,
      t = now - start;
    c.save();
    c.lineCap = 'round';
    for (const pop of pops) {
      const age = now - pop.start;
      if (age > 1) continue;
      c.save();
      c.globalAlpha = 1 - age;
      for (let i = 0; i < 32; i++) {
        const a = i * 2.4,
          r = age * (45 + (i % 7) * 11);
        const px = pop.x + Math.cos(a) * r,
          py = pop.y + Math.sin(a) * r - 100 * age + 110 * age * age;
        if (i % 4 === 0) star(c, px, py, 8, '#ffdb54');
        else line(c, px, py, px + 5 * Math.sin(i + age * 10), py + 6, 3, colors[i % 5]);
      }
      c.restore();
    }
    if (kind === 'gifts') paintGifts(false);
    if (kind === 'salute') {
      for (let i = 0; i < 5; i++)
        burst(c, x + Math.sin(i * 4) * 122, 220 + (i % 3) * 74, t - i * 0.44, 125, colors[i]);
    }
    if (kind === 'snow') snowfall(c, left, right, t);
    if (kind === 'rocket' && t >= 0.22) {
      // Launch from the luggage behind the driver, without drawing over his figure.
      active.launchX ??= center(car) - dir * 55;
      const origin = active.launchX;
      const end = clamp(origin + dir * 55, left + 95, right - 95);
      const progress = (t - 0.22) / 1.03;
      if (progress < 1) {
        const height = car.baseline * 10 - 31 - 252;
        const vx = (end - origin) * progress;
        const rise = progress * (1.55 - 0.55 * progress);
        const px = origin + vx,
          py = 252 + height * (1 - rise);
        const brightness = clamp(0.24 + progress * 2.7);
        c.save();
        c.globalAlpha = brightness;
        const glow = c.createRadialGradient(px, py, 0, px, py, 14);
        glow.addColorStop(0, '#ffdb98aa');
        glow.addColorStop(1, '#fd904000');
        c.fillStyle = glow;
        c.fillRect(px - 14, py - 14, 28, 28);
        for (let i = 0; i < 20; i++) {
          const age = i * 0.005;
          if (age > progress) break;
          const a = progress - age;
          const u = origin + (end - origin) * a + Math.sin(i * 7 + t * 16) * i * 0.17;
          const v = 252 + height * (1 - a * (1.55 - 0.55 * a));
          c.globalAlpha = brightness * (1 - i / 20) ** 2;
          line(c, u, v, u, v + 3, 1.8 - i * 0.06, i < 3 ? '#ffe6ad' : '#efa258');
        }
        c.restore();
      }
      burst(c, end, 252, t - 1.25, 172, '#f59673');
      burst(c, end, 252, t - 1.43, 112, '#8dc6dd');
      burst(c, end, 252, t - 1.64, 64, '#ffd181');
    }
    if (kind === 'flight') {
      const altitude = lift(car);
      c.globalAlpha = clamp(altitude / 40);
      for (let i = 0; i < 68; i++) {
        const a = t - i * 0.009;
        if (a < 0) break;
        const px = center(car) - dir * (57 + i * 2.1);
        const py = car.baseline * 10 - 10 - 345 * Math.sin((Math.PI * a) / 4) ** 2;
        star(
          c,
          px,
          py + Math.sin(i * 2 + t * 9) * i * 0.25,
          (1 - i / 70) * (5 + Math.cos(i + t * 13) * 3),
          i % 3 ? '#ffc137' : '#fff7b1',
        );
      }
    }
    c.restore();
  }
  return {
    frame,
    road,
    paint,
    lift,
    skid,
    clear,
    get effect() {
      return active?.kind ?? null;
    },
  };
}
