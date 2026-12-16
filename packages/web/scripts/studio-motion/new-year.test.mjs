import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCityMotion } from '../../public/maps/studio-20261110/motion-8ab20a1e5e35.mjs';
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
