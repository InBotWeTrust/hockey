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

  for (let i = 0; i < 2; i++) {
    const x = part.to.x;
    expect(shoot(g)).toBe(true);
    g.shot!.axis = x;
    g.shot!.start = x;
    g.shot!.x = x;
    advance(g, 0.45);
    expect(Math.abs(g.contact!.slope)).toBe(bend);
    expect(g.result === 'block').toBe(kind === 'base');
    expect(part.to.x).not.toBe(x);
    expect(g.impact?.bucket).toBe(kind === 'bucket');
    advance(g, 1.1);
  }
});

it.each([
  [2, 814, 1191, 'miss'],
  [2, 2886, 3146, 'save'],
  [3, 878, 993, 'goal'],
  [3, 2862, 3137, 'miss'],
] as const)(
  'checks the pile edge in a storm on level %i at ticks %i, %i',
  (level, first, second, oldResult) => {
    const ticks = [first, second];
    expect(replayCup(level, 'ustyug', ticks, 2)?.result).toBe(oldResult);
    const g = createGame(level);
    for (const tick of ticks) {
      advanceToTick(g, tick);
      expect(shoot(g)).toBe(true);
      advanceToTick(g, tick + 55);
    }
    expect(g.result).toBe('scatter');
    expect(replayCup(level, 'ustyug', ticks)?.result).toBe(g.result);
  },
);

it.each([
  [2, 814, 1191, 1246, 'base'],
  [3, 878, 993, 1057, 'head'],
  [3, 2862, 3137, 3415, 'middle'],
] as const)(
  'tracks a wind-blown puck against moving or settled parts on level %i (%i, %i, %i)',
  (level, first, second, third, kind) => {
    const g = createGame(level);
    for (const tick of [first, second, third]) {
      advanceToTick(g, tick);
      expect(shoot(g)).toBe(true);
      advanceToTick(g, tick + 55);
    }
    const part = g.groups.flatMap((group) => group?.parts ?? []).find((p) => p.kind === kind);
    expect(part!.at).toBeGreaterThan(third / 120);
    expect(g.result === 'block').toBe(kind === 'base');
  },
);
