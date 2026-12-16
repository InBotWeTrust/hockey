import { expect, it } from 'vitest';
import { actors, advance, advanceToTick, createGame, replayCup, shoot } from '../src/newYear.js';

function split(level = 1) {
  const g = createGame(level);
  g.freeze = 6;
  for (let i = 0; i < 2; i++) {
    expect(shoot(g)).toBe(true);
    while (g.shot) advance(g, 1 / 120);
    expect(g.result).toBe(i ? 'scatter' : 'snow');
  }
  return g;
}

it('keeps the pile for six seconds unless hit again', () => {
  const g = createGame(1);
  g.freeze = 6;
  shoot(g);
  advance(g, 0.4);
  expect(actors(g).defenders[0]!.age).toBeLessThan(6);
  advance(g, 6);
  expect(actors(g).defenders[0]!.age).toBeGreaterThanOrEqual(6);
  const scattered = split();
  advance(scattered, 9.5);
  expect(actors(scattered).defenders[0]!.pieces).toHaveLength(5);
  advance(scattered, 1.3);
  expect(actors(scattered).defenders[0]!.pieces).toHaveLength(0);
});

it('keeps the two snowmen independent', () => {
  const g = split(3);
  expect(actors(g).defenders.map((d) => d.pieces.length)).toEqual([0, 5]);
  advance(g, 4 / 3);
  shoot(g);
  advance(g, 0.35);
  expect(g.broken[0]).toBeGreaterThan(0);
});

it('replays the same taps under the rules chosen at start', () => {
  const g = createGame(1);
  advanceToTick(g, 108);
  shoot(g);
  advanceToTick(g, 147);
  expect(g.result).toBe('snow');
  shoot(g);
  advanceToTick(g, 198);
  expect(g.result).toBe('scatter');
  const replay = replayCup(1, g.seed, [108, 147]);
  expect(replay?.result).toBe('scatter');
  expect(replayCup(1, g.seed, [108, 147], 1)?.result).not.toBe('scatter');
});

it.each([
  ['base', 0],
  ['middle', 0.52],
  ['head', 0.24],
  ['bucket', 0.94],
  ['carrot', 0],
] as const)('handles %s contact and displacement', (kind, bend) => {
  const g = split();
  advance(g, 1);
  const part = g.groups[0]!.parts.find((p) => p.kind === kind)!;
  g.groups[0]!.parts = [part];
  const initial = { ...part.to };
  for (let i = 0; i < 2; i++) {
    const x = part.to.x;
    expect(shoot(g)).toBe(true);
    g.shot!.axis = x;
    g.shot!.start = x;
    g.shot!.x = x;
    advance(g, 0.45);
    expect(Math.abs(g.contact!.slope)).toBe(bend);
    expect(g.result === 'block').toBe(kind === 'base');
    if (kind === 'carrot') expect(part.to).toEqual(initial);
    else {
      expect(part.to.x).not.toBe(x);
      expect(g.impact?.bucket).toBe(kind === 'bucket');
    }
    advance(g, 1.1);
  }
});
