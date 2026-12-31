import { describe, expect, it } from 'vitest';
import { puckOutcomeMotion } from './puckOutcomeMotion';
import type { Graphics } from 'pixi.js';
import { drawSpray, postShift, shakeMs, sprayMs } from './renderer/IceContact';

describe('inside post', () => {
  it.each([-1, 1])('deflects an edge goal briefly toward a moving net at %i', (side) => {
    const x = 420 + side * 39;
    expect(puckOutcomeMotion('goal', { x, y: 60 }, false, 1, [], 420)).toEqual({
      start: { x, y: 74 },
      end: { x: 420 + side * 13, y: 66 },
      durationMs: 165,
    });
  });
  it('leaves ordinary goals and reduced motion alone', () => {
    for (const x of [420, 454, 465])
      expect(puckOutcomeMotion('goal', { x, y: 60 }, false, 1, [], 420)).toBeNull();
    expect(puckOutcomeMotion('goal', { x: 459, y: 60 }, true, 1, [], 420)).toBeNull();
  });
  it('preserves the original post miss even when the goal moves', () => {
    expect(puckOutcomeMotion('post', { x: 380, y: 60 }, false, 1, [], 420)).toEqual({
      end: { x: 302, y: 185 },
      durationMs: 280,
    });
  });
});

it('kicks up chips on both edges and clears the spray', () => {
  const points: number[][] = [];
  const g = {
    clear() {
      points.length = 0;
    },
    ellipse(x: number, y: number) {
      points.push([x, y]);
      return this;
    },
    fill() {},
  };
  const draw = (age: number) => drawSpray(g as unknown as Graphics, age, 100, 200, 100);
  draw(75);
  expect(points.some(([x]) => x! < 64)).toBe(true);
  expect(points.some(([x]) => x! > 136)).toBe(true);
  expect(points.every(([, y]) => y! < 202 && y! > 180)).toBe(true);
  draw(sprayMs);
  expect(points).toHaveLength(0);
});

it('keeps post shake below two pixels and returns to rest', () => {
  const offsets = Array.from({ length: shakeMs + 2 }, (_, i) => postShift(i));
  expect(Math.max(...offsets)).toBeLessThan(2);
  expect(Math.max(...offsets)).toBeGreaterThan(1);
  expect(Math.min(...offsets)).toBeLessThan(0);
  expect(postShift(shakeMs)).toBe(0);
});
