import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createSleighMagic } from '../../public/maps/studio-20261110/sleigh-magic-150cc5644537.mjs';

function fixture(random = () => 0, layers = [], inks = [], strokes = []) {
  const targets = new Set();
  const world = {
    append(el) {
      targets.add(el);
    },
    ownerDocument: {
      createElement() {
        return {
          style: {},
          setAttribute() {},
          remove() {
            targets.delete(this);
          },
        };
      },
    },
  };
  const ctx = new Proxy(
    {},
    {
      set: (_, key, value) => {
        if (key === 'strokeStyle') strokes.push(value);
        if (key === 'fillStyle' || key === 'strokeStyle') inks.push(value);
        return true;
      },
      get: (_, key) =>
        key === 'roundRect' ? () => layers.push('gift') : () => ({ addColorStop() {} }),
    },
  );
  const magic = createSleighMagic(world, ctx, random);
  const sled = { id: 'traffic-sleigh', key: 4, x: 40, width: 4.7, baseline: 91.5, mirror: false };
  const draw = (t, actors = [sled]) => {
    magic.frame(t, actors, 1100, 1500);
    magic.road();
    layers.push('traffic');
    magic.paint();
  };
  draw(0);
  const tap = () => [...targets][0].onclick();
  return { magic, draw, tap, targets, sled };
}
test('five random reactions per round, no interrupting a reaction and no stale targets', () => {
  const { magic, draw, tap, targets } = fixture();
  for (let i = 0; i < 5; i++) {
    tap();
    tap();
    assert.equal(magic.effect, ['gifts', 'snow', 'rocket', 'flight', 'ice'][i]);
    draw(i * 15 + 14);
    assert.equal(magic.effect, null);
  }
  draw(80, []);
  assert.equal(targets.size, 0);
  magic.clear();
});
test('gifts stay in view, one tap per gift, full collection triggers fireworks', () => {
  const { draw, tap, targets, magic } = fixture();
  tap();
  draw(1.5);
  const gifts = [...targets].slice(1);
  assert.equal(gifts.length, 3);
  for (const gift of gifts) {
    assert.ok(parseFloat(gift.style.left) * 30 >= 1120 && parseFloat(gift.style.left) * 30 <= 1480);
    gift.onclick();
    gift.onclick();
  }
  assert.equal(magic.effect, 'salute');
  draw(6);
  assert.equal(targets.size, 1);
  magic.clear();
  assert.equal(targets.size, 0);
});
test('flight and skids affect rendering only and stay tied to the correct vehicle', () => {
  const { magic, draw, tap, sled } = fixture(() => 0.7);
  tap();
  draw(2);
  assert.ok(magic.lift(sled) > 200);
  assert.equal(magic.lift({ ...sled, key: 3 }), 0);
  draw(6);
  assert.equal(magic.lift(sled), 0);
  const ice = fixture(() => 0.99);
  ice.tap();
  ice.draw(1);
  const follower = { id: 'traffic-taxi', baseline: 91.5, x: 34, width: 4.5 };
  assert.notEqual(ice.magic.skid(follower), 0);
  assert.equal(ice.magic.skid({ ...follower, baseline: 86 }), 0);
  assert.equal(follower.x, 34);
  ice.magic.clear();
  assert.equal(ice.magic.skid(follower), 0);
});

test('traffic occludes landed gifts while airborne gifts fly above it', () => {
  const layers = [];
  const { draw, tap } = fixture(() => 0, layers);
  tap();
  layers.length = 0;
  draw(0.75);
  assert.deepEqual(layers, ['gift', 'traffic', 'gift', 'gift']);
  layers.length = 0;
  draw(2);
  assert.deepEqual(layers, ['gift', 'gift', 'gift', 'traffic']);
});

test('ice follows the road without a solid rounded panel', () => {
  const layers = [];
  const ice = fixture(() => 0.99, layers);
  ice.tap();
  ice.draw(1);
  assert.ok(!layers.includes('gift'));
});
test('rocket launch keeps white stars off the sleigh', () => {
  const inks = [];
  const rocket = fixture(() => 0.45, [], inks);
  rocket.tap();
  rocket.draw(0.15);
  rocket.draw(0.35);
  assert.ok(inks.length > 0);
  assert.ok(!inks.includes('white'));
});

test('snow and rocket have no drawn staff over the driver', () => {
  for (const roll of [0.25, 0.45]) {
    const strokes = [];
    const scene = fixture(() => roll, [], [], strokes);
    scene.tap();
    scene.draw(0.12);
    assert.ok(strokes.every((color) => color === '#efffff'));
  }
});
