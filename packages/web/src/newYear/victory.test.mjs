import { expect, it, vi } from 'vitest';
import { createGame, advance, shoot } from '@hockey/game-core/newYear';
import { renderer } from './scene.js';

function renderFinish(g, elapsed) {
  const calls = [];
  const ctx = new Proxy(
    {
      drawImage: (name) => calls.push(name),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
    },
    { get: (obj, key) => obj[key] ?? (() => {}) },
  );
  const images = new Proxy({}, { get: (_, key) => key });
  const draw = renderer({ getContext: () => ctx }, images, { bulbCenters: [] });
  const before = structuredClone(g);
  draw.round(10 + elapsed, g, 10, new Set(), false, null);
  expect(g).toEqual(before);
  return calls;
}

it.each([1, 2, 3])(
  'brings the maiden to the goalie and melts all defenders on level %i',
  (level) => {
    const g = createGame(level);
    g.status = 'won';
    const moving = renderFinish(g, 1.15);
    expect(moving).toContain('snegurochka-idle');
    const done = renderFinish(g, 2.77);
    expect(done).toContain('ded-moroz-win');
    expect(done).toContain('snegurochka-win');
    expect(done.some((name) => name.startsWith('snowman-'))).toBe(false);
  },
);
it('keeps one maiden on the ice during an active cast and retires her snowflake', () => {
  const g = createGame(2);
  advance(g, 4.1);
  g.status = 'won';
  const calls = renderFinish(g, 2.77);
  expect(calls.filter((n) => n.startsWith('snegurochka-'))).toEqual(['snegurochka-win']);
  expect(calls).not.toContain('snowflake');
});
it('does not reassemble scattered pieces before melting them', () => {
  const g = createGame(1);
  advance(g, 0.9);
  shoot(g);
  advance(g, 0.36);
  shoot(g);
  advance(g, 0.45);
  expect(g.result).toBe('scatter');
  g.status = 'won';
  expect(renderFinish(g, 2.77)).toContain('snegurochka-win');
});
it('keeps the normal scene when time runs out', () => {
  const g = createGame(1);
  g.status = 'lost';
  const calls = renderFinish(g, 0.2);
  expect(calls).toContain('snowman-right');
  expect(calls).not.toContain('snegurochka-win');
});

it('draws the wrapped scarf at the moving puck', () => {
  const g = createGame(1);
  for (const tick of [108, 147, 329]) {
    advance(g, tick / 120 - g.t);
    shoot(g);
  }
  advance(g, 382 / 120 - g.t);
  expect(g.shot?.scarf).toBeDefined();
  const translate = vi.fn();
  const ctx = new Proxy(
    {
      translate,
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (obj, key) => obj[key] ?? (() => {}) },
  );
  renderer({ getContext: () => ctx }, {}, { bulbCenters: [] }).round(
    g.t,
    g,
    0,
    new Set(),
    false,
    null,
  );
  expect(translate).toHaveBeenCalledWith(g.shot.x, g.shot.y);
});
