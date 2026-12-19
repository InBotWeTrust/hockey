import { expect, it } from 'vitest';
import {
  advance,
  advanceToTick,
  replayCup,
  createGame,
  flight,
  iceY,
  playerFrozen,
  shoot,
} from '../src/newYear.js';

function aimed(x: number, version?: number) {
  const g = createGame(1, 'bank', version);
  g.cfg.goalAmplitude = 0;
  g.freeze = 5;
  g.movement = 0.4;
  shoot(g);
  g.shot!.start = g.shot!.axis = g.shot!.x = x;
  return g;
}

it('keeps a wide shot live until the board rebound stops, preserving v4', () => {
  const g = aimed(460, 5);
  advance(g, flight + 0.03);
  expect(g.shot).not.toBeNull();
  expect(g.result).toBe('');
  expect(shoot(g)).toBe(false);
  advance(g, 1);
  expect(g.result).toBe('miss');
  expect(g.contact!.y).toBeGreaterThan(500);
  const old = aimed(460, 4);
  advance(old, flight);
  expect(old.result).toBe('miss');
  expect(old.shot).toBeNull();
});

it.each([
  [5, 1],
  [6, 0],
] as const)('moves the glove after a post hit without extending the v%i return', (version, goals) => {
  const g = aimed(351, version);
  const glove = {
    kind: 'rightGlove' as const,
    radius: 7,
    bend: 0.42,
    x: 293,
    y: 470,
    to: { x: 293, y: 470 },
    at: -1,
    spin: 0,
    angle: 0,
  };
  g.groups[0] = { at: 0, parts: [glove] };
  advance(g, 1.5);
  expect(glove.at).toBeGreaterThan(flight);
  expect(glove.to.y).toBeGreaterThan(470);
  expect(g.goals).toBe(goals);
  if (version === 6) expect(g.result).toBe('miss');
  expect(g.shots).toBe(1);
});

// Recorded v5 attempts must retain their original outcomes.
it.each([
  [[120], 'snow'],
  [[108, 157], 'scatter'],
  [[108, 147, 212], 'scarf'],
  [[108, 147, 241], 'block'],
  [[108, 147, 244], 'save'],
  [[108, 147, 953], 'goal'],
] as const)('replays a live rebound from taps %j as %s', (taps, outcome) => {
  const g = createGame(1, undefined, 5);
  for (const tick of taps) {
    advanceToTick(g, tick);
    expect(shoot(g)).toBe(true);
  }
  advanceToTick(g, taps[taps.length - 1]! + 50);
  expect(g.shot?.rebound).toBeDefined();
  expect(g.result).toBe('');
  advanceToTick(g, taps[taps.length - 1]! + 240);
  expect(g.result).toBe(outcome);
  expect(g.goals).toBe(outcome === 'goal' ? 1 : 0);
  const replay = replayCup(1, g.seed, [...taps], 5)!;
  expect(replay.result).toBe(g.result);
  expect(replay.goals).toBe(g.goals);
  expect(replay.flash).toBe(g.flash);
});

it('stops at the side of a moving net instead of travelling through its back', () => {
  const g = createGame(1);
  advanceToTick(g, 79);
  shoot(g);
  advanceToTick(g, 129);
  expect(g.shot?.rebound?.behind).toBe(true);
  advanceToTick(g, 136);
  expect(g.result).toBe('miss');
  expect(g.goals).toBe(0);
});

it.each([
  [460, 18 + 95],
  [351, 60 + 125],
] as const)('limits the return from x=%i to the usual bonus distance', (x, y) => {
  const g = aimed(x);
  g.groups[0] = { at: 0, parts: [] };
  advance(g, 1.5);
  expect(g.result).toBe('miss');
  expect(g.contact!.y).toBeCloseTo(iceY(y, 1), 0);
  expect(g.flash - flight).toBeLessThan(0.3);
});

it('breaks a nearby snowman on the short post return', () => {
  const g = aimed(351);
  g.tracks[0] = Math.asin((351 - 303 - 59) / 194) / 1.3125;
  advance(g, 1);
  expect(g.result).toBe('snow');
  expect(g.flash - flight).toBeLessThan(0.3);
});

it('freezes the player when a glove deflects the puck into the edge of the maiden', () => {
  const g = createGame(2);
  g.t = 2.5;
  g.maidenSides[0] = false;
  const glove = {
    kind: 'leftGlove' as const,
    radius: 7,
    bend: 0.42,
    x: 193,
    y: 529,
    to: { x: 193, y: 529 },
    at: 0,
    spin: 0,
    angle: 0,
  };
  g.groups[0] = { at: 0, parts: [glove] };
  shoot(g);
  g.shot!.start = g.shot!.axis = g.shot!.x = 193;
  advance(g, 1.5);
  expect(glove.at).toBeGreaterThan(2.5);
  expect(g.result).toBe('counter');
  expect(playerFrozen(g)).toBe(true);
});

it.each([
  [1, [606], 'snow'],
  [2, [663], 'counter'],
  [2, [220, 268, 427], 'counter'],
] as const)(
  'replays short returns and chained hits at level %i with taps %j',
  (level, taps, result) => {
    const g = createGame(level);
    for (const tap of taps) {
      advanceToTick(g, tap);
      expect(shoot(g)).toBe(true);
    }
    advanceToTick(g, taps[taps.length - 1]! + 180);
    expect(g.result).toBe(result);
    if (taps.length === 1) expect(g.contact?.rebound).toBeDefined();
    else expect(g.contact?.touched).toEqual([5, 2]);
    if (result === 'counter') expect(playerFrozen(g)).toBe(true);
    const replay = replayCup(level, g.seed, [...taps]);
    expect(replay?.result).toBe(result);
    expect(replay?.flash).toBe(g.flash);
  },
);
