import { expect, it } from 'vitest';
import { advance, advanceToTick, replayCup, createGame, flight, shoot } from '../src/newYear.js';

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
  const g = aimed(460);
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

it('can score via right post and right glove in a single shot', () => {
  const g = aimed(351);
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
  expect(g.goals).toBe(1);
  expect(g.shots).toBe(1);
});

it.each([
  [[120], 'snow'],
  [[108, 157], 'scatter'],
  [[108, 147, 212], 'scarf'],
  [[108, 147, 241], 'block'],
  [[108, 147, 244], 'save'],
  [[108, 147, 953], 'goal'],
] as const)('replays a live rebound from taps %j as %s', (taps, outcome) => {
  const g = createGame(1);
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
  const replay = replayCup(1, g.seed, [...taps])!;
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
