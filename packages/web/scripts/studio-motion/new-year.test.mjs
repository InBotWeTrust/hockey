import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCityMotion } from '../../public/maps/studio-20261110/motion-e450269c753e.mjs';
test('seasonal traffic has distinct sizes and keeps its distance at lights', () => {
  let tick;
  const canvas = {
    style: {},
    dataset: {},
    setAttribute() {},
    getContext() {
      return new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
    },
    remove() {},
  };
  globalThis.document = { createElement: () => canvas, hidden: false };
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = (fn) => {
    tick = fn;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {};
  const targets = new Set();
  const world = {
    ownerDocument: {
      createElement: () => ({
        style: {},
        setAttribute() {},
        remove() {
          targets.delete(this);
        },
      }),
    },
    append(el) {
      if (el !== canvas) targets.add(el);
    },
    getBoundingClientRect: () => ({ width: 3000, height: 1000 }),
    parentElement: {
      clientWidth: 400,
      scrollLeft: 0,
      addEventListener() {},
      removeEventListener() {},
    },
  };
  const motion = mountCityMotion({
    world,
    getState: () => ({ assets: [], items: [], environment: { time: 'day' } }),
    image: () => new Promise(() => {}),
  });
  const actors = () => JSON.parse(canvas.dataset.actors);
  motion.update({ newYear: true });
  assert.equal(actors().find((a) => a.id === 'traffic-truck').width, 19);
  assert.equal(actors().find((a) => a.id === 'traffic-sleigh').width, 4.7);
  for (let i = 1; i <= 1800; i++) {
    tick(i * 100);
    const cars = actors().sort((a, b) => a.x - b.x);
    for (const [j, car] of cars.entries()) {
      const lead = cars.slice(j + 1).find((a) => a.baseline === car.baseline);
      if (lead) assert.ok(lead.x - car.x >= car.width + 1.19);
    }
  }
  motion.update({ newYear: false });
  assert.equal(targets.size, 0);
  assert.ok(!actors().some((a) => ['traffic-truck', 'traffic-sleigh'].includes(a.id)));
  motion.dispose();
});

test('holiday vehicles retain enough source pixels for a zoomed retina map', async () => {
  const { default: sharp } = await import('sharp');
  const { readFile } = await import('node:fs/promises');
  const manifest = await readFile(new URL('../../src/city/studioMapManifest.ts', import.meta.url), 'utf8');
  const entry = manifest.match(/"motionUrl":\s*"([^"]+)"/)[1];
  const publicDir = new URL('../../public/', import.meta.url);
  const motion = await readFile(new URL(entry.slice(1), publicDir), 'utf8');
  for (const [model, width] of [['truck', 19], ['sleigh', 4.7]]) {
    const [, src, w, h] = motion.match(new RegExp(`extra-traffic-${model}',src:'/(.*?)',bbox:\\[0,0,(\\d+),(\\d+)\\]`));
    const data = await readFile(new URL(src, publicDir));
    const meta = await sharp(data).metadata();
    assert.deepEqual([meta.width, meta.height], [Number(w), Number(h)]);
    assert.ok(meta.width >= width * 30 * 2.5, model);
    assert.ok(meta.hasAlpha && meta.format === 'webp' && data.length < 160000);
  }
});
