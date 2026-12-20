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
  expect(actors(scattered).defenders[0]!.pieces).toHaveLength(8);
  advance(scattered, 1.3);
  expect(actors(scattered).defenders[0]!.pieces).toHaveLength(0);
});

it('keeps the two snowmen independent', () => {
  const g = split(3);
  expect(actors(g).defenders.map((d) => d.pieces.length)).toEqual([0, 8]);
  advance(g, 4 / 3);
  shoot(g);
  advance(g, 0.35);
  expect(g.shot?.scarf?.kind).toBe('scarf');
  advance(g, 0.65);
  expect(g.result).toBe('scarf');
  expect(g.broken[0]).toBeLessThan(0);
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
  ['helmet', 0.94],
  ['leftGlove', 0.42],
  ['rightGlove', 0.42],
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
    const shot = g.shot!;
    advance(g, 0.4);
    expect(Math.abs(shot.slope)).toBe(bend);
    expect(g.result === 'block').toBe(kind === 'base');
    expect(part.to.x).not.toBe(x);
    expect(g.impact?.helmet).toBe(kind === 'helmet');
    if (kind === 'leftGlove') expect(shot.slope).toBeLessThan(0);
    if (kind === 'rightGlove') expect(shot.slope).toBeGreaterThan(0);
    advance(g, 2);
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

it('retains the original five parts in v3 replays', () => {
  const g = createGame(1, 'ustyug', 3);
  for (const tick of [108, 147]) {
    advanceToTick(g, tick);
    shoot(g);
  }
  advanceToTick(g, 198);
  expect(g.groups[0]!.parts.map((p) => p.kind)).toEqual([
    'base',
    'middle',
    'head',
    'bucket',
    'carrot',
  ]);
});

it('rolls briefly with the scarf, keeps the clock running and leaves it on the ice', () => {
  const g = split();
  advance(g, 1);
  const group = g.groups[0]!;
  const scarf = group.parts.find((p) => p.kind === 'scarf')!;
  expect(scarf).toBeDefined();
  group.parts = [scarf];
  shoot(g);
  const shot = g.shot!;
  shot.x = shot.axis = shot.start = scarf.to.x;
  while (g.shot && !shot.wrappedAt) advance(g, 1 / 120);
  expect(g.shot).toBe(shot);
  const y = shot.y,
    scene = g.scene;

  advance(g, 1 / 120);
  expect(shot.y).toBeLessThan(y);
  expect(g.scene - scene).toBeCloseTo(1 / 120);
  expect(shoot(g)).toBe(false);
  advance(g, 0.26);
  expect(g.shot).toBe(shot);
  const mid = shot.y;
  advance(g, 0.3);
  expect(g.result).toBe('scarf');
  expect(g.shot).toBeNull();
  expect(mid - shot.y).toBeLessThan(y - mid);
  expect(shot.y).toBeGreaterThan(390);
  expect(shoot(g)).toBe(true);
  expect(scarf.to.x).toBeCloseTo(shot.x);
  expect(scarf.to.y).toBeCloseTo(shot.y);
  advance(g, 10);
  expect(g.groups[0]).toBeNull();
});

it.each([
  [2, 814, 1191, 1248],
  [2, 814, 1191, 1568],
  [2, 814, 1191, 1537],
  [3, 878, 993, 1621],
  [3, 878, 993, 1195],
  [3, 878, 993, 1272],
] as const)(
  'replays the wind and scarf on level %i at %i, %i, %i',
  (level, first, second, third) => {
    const ticks = [first, second, third];
    const game = createGame(level);
    for (const tick of ticks) {
      advanceToTick(game, tick);
      expect(shoot(game)).toBe(true);
    }
    advanceToTick(game, third + 120);
    expect(game.result).toBe('scarf');
    expect(game.goals).toBe(0);
    expect(game.contact!.y).toBeGreaterThan(390);
    expect(game.contact?.wrappedAt).toBeDefined();
    expect(Math.abs(game.contact!.drift)).toBeGreaterThan(0);
    const replay = replayCup(level, game.seed, ticks);
    expect(replay?.result).toBe('scarf');
    expect(replay?.flash).toBe(game.flash);
    expect(replay?.goals).toBe(game.goals);
  },
);

it.each(['leftGlove', 'rightGlove'] as const)(
  'limits %s contact to the smaller glove plus puck',
  (kind) => {
    for (const distance of [10, 12]) {
      const g = split();
      advance(g, 1);
      const group = g.groups[0]!;
      const glove = group.parts.find((part) => part.kind === kind)!;
      group.parts = [glove];
      shoot(g);
      const shot = g.shot!;
      shot.x = shot.axis = shot.start = glove.to.x + distance;
      advance(g, 0.4);
      expect(shot.touched.length).toBe(distance === 10 ? 1 : 0);
    }
  },
);

it('stops short even when the scarf is close to the goal', () => {
  const g = split();
  advance(g, 1);
  const group = g.groups[0]!;
  const scarf = group.parts.find((p) => p.kind === 'scarf')!;
  group.parts = [scarf];
  scarf.to.y = 406;
  shoot(g);
  const shot = g.shot!;
  shot.x = shot.axis = shot.start = scarf.to.x;
  advance(g, 1.1);
  expect(g.result).toBe('scarf');
  expect(shot.y).toBeGreaterThan(390);
  expect(shot.y).toBeLessThan(416);
});

it.each([
  [1, 108, 147, 329, 452],
  [2, 814, 1191, 1248, 1483],
  [3, 878, 993, 1195, 1377],
])('tears the same scarf on a second hit on level %i', (level, a, b, c, d) => {
  const g = createGame(level!);
  for (const t of [a!, b!, c!]) {
    advanceToTick(g, t);
    expect(shoot(g)).toBe(true);
  }
  advanceToTick(g, d!);
  expect(g.result).toBe('scarf');
  const scarf = g.contact!.scarf!;
  const clear = structuredClone(g);
  for (const group of clear.groups)
    if (group) group.parts = group.parts.filter((p) => p.kind !== 'scarf');
  for (const game of [g, clear]) {
    expect(shoot(game)).toBe(true);
    advanceToTick(game, d! + 180);
  }
  expect(g.shot).toBeNull();
  expect(scarf.scarfState).toBe('torn');
  expect(g.contact!.path).toEqual(clear.contact!.path);
  expect(g.result).toEqual(clear.result);
  const replay = replayCup(level!, g.seed, [a!, b!, c!, d!]);
  expect(replay?.result).toBe(g.result);
  expect(replay?.flash).toBe(g.flash);
});

it('ignores torn ends until the snowman reassembles', () => {
  const g = split();
  advance(g, 1);
  const group = g.groups[0]!;
  const scarf = group.parts.find((p) => p.kind === 'scarf')!;
  group.parts = [scarf];
  for (let i = 0; i < 3; i++) {
    expect(shoot(g)).toBe(true);
    const shot = g.shot!;
    shot.x = shot.axis = shot.start = scarf.to.x;
    advance(g, 1);
    expect(shot.touched.length).toBe(i === 2 ? 0 : 1);
    expect(g.result === 'scarf').toBe(i === 0);
    advance(g, 0.6);
  }
  advance(g, 6);
  expect(g.groups[0]).toBeNull();
});
