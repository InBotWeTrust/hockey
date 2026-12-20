import { expect, it } from 'vitest';
import { createMatch, command } from '../../src/barGames/runtime.js';
import { poolGuide, POOL_CUE_RULES } from '../../src/barGames/poolCue.js';
import * as pool from '../../src/barGames/pool.js';

it('caps new standard cues at 80% without changing legacy matches', () => {
  const match = createMatch('billiards', 0, 1000, false, 1);
  expect(() => command(match, 0, { type: 'shot', angle: 0, power: 1 }, 1000)).toThrow();
  expect(command(match, 0, { type: 'shot', angle: 0, power: 0.8 }, 1000).poolShot?.power).toBe(0.8);
  expect(() =>
    command(
      createMatch('billiards', 0, 1000, false, 1, 25),
      0,
      { type: 'shot', angle: 0, power: 1 },
      1000,
    ),
  ).not.toThrow();
});
it('switches only on the current turn and records the cue used for the stroke', () => {
  const match = createMatch('billiards', 0, 1000, false, 1);
  expect(() => command(match, 1, { type: 'pool-cue', cue: 'carbon' }, 1000)).toThrow();
  const equipped = command(match, 0, { type: 'pool-cue', cue: 'carbon' }, 1000);
  expect(equipped.poolCues).toEqual(['carbon', 'standard']);
  const shot = command(equipped, 0, { type: 'shot', angle: 0, power: 1 }, 1000);
  expect(shot.poolShot?.cueKind).toBe('carbon');
  expect(() =>
    command(shot, shot.game.turn, { type: 'pool-cue', cue: 'standard' }, 1001),
  ).toThrow();
});
it('rejects excessive shared aim and resets an overpowered aim on downgrade', () => {
  const match = createMatch('billiards', 0, 1000, false, 1);
  expect(() => command(match, 0, { type: 'aim', angle: 0, power: 0.9 }, 1000)).toThrow();
  const equipped = command(match, 0, { type: 'pool-cue', cue: 'carbon' }, 1000);
  const aim = command(
    equipped,
    0,
    { type: 'aim', angle: 0.2, power: 1, spin: { x: 0.5, y: 0 } },
    1000,
  );
  expect(command(aim, 0, { type: 'pool-cue', cue: 'standard' }, 1000).poolAim).toBeNull();
  expect(command(aim, 0, { type: 'pool-cue', cue: 'carbon' }, 1000).poolAim).toEqual(aim.poolAim);
});
it('keeps the basic aiming reach and shows four dashes after the target ball', () => {
  expect(POOL_CUE_RULES.standard.aimLength).toBeCloseTo(0.714);
  const game = {
    ...pool.create(0),
    balls: [
      { id: 0, x: 0.3, y: 1.5, pocketed: false },
      { id: 1, x: 0.7, y: 1.5, pocketed: false },
    ],
  };
  const guide = poolGuide(game, game.balls, 0, 0.8, { x: 0, y: 0 }, 'standard');
  expect(guide.extension?.kind).toBe('ball');
  expect(Math.hypot(guide.extension!.from.x-.7,guide.extension!.from.y-1.5)).toBeCloseTo(pool.R);
  expect(
    Math.hypot(
      guide.extension!.to.x - guide.extension!.from.x,
      guide.extension!.to.y - guide.extension!.from.y,
    ),
  ).toBeCloseTo(0.128);
});
it('shows only a carbon rail preview, with real spin and sufficient power', () => {
  const game = { ...pool.create(0), balls: [{ id: 0, x: 0.65, y: 0.6, pocketed: false }] };
  expect(poolGuide(game, game.balls, 0, 0.8, { x: 0, y: 0 }, 'standard').extension).toBeNull();
  const straight = poolGuide(game, game.balls, 0, 0.8, { x: 0, y: 0 }, 'carbon').extension!;
  const spun = poolGuide(game, game.balls, 0, 0.8, { x: 1, y: 0 }, 'carbon').extension!;
  expect(straight.kind).toBe('rail');
  expect(straight.to.y).toBeCloseTo(straight.from.y);
  expect(Math.abs(spun.to.y - spun.from.y)).toBeGreaterThan(0.001);
  expect(poolGuide(game, game.balls, 0, 0.03, { x: 1, y: 0 }, 'carbon').extension).toBeNull();
});
it('never simulates a guide while the cue ball must be placed after a scratch', () => {
  const game = {
    ...pool.create(0),
    ballInHand: true,
    balls: [{ id: 0, x: 0.65, y: 0.6, pocketed: true }],
  };
  expect(poolGuide(game, game.balls, 0, 1, { x: 1, y: 0 }, 'carbon').extension).toBeNull();
});

it('plans bot strokes within the equipped standard cue limit', () => {
  expect(
    pool.bot(pool.create(1), true, undefined, undefined, false, 0.8).shot.power,
  ).toBeLessThanOrEqual(0.8);
});
it('previews the carbon cushion rebound before power is selected without changing shot power', () => {
  const game = { ...pool.create(0), balls: [{ id: 0, x: 0.65, y: 0.6, pocketed: false }] };
  const idle = poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'carbon');
  const spun = poolGuide(game, game.balls, 0, 0, { x: 1, y: 0 }, 'carbon');
  expect(idle.extension?.kind).toBe('rail');
  expect(idle.extension).toEqual(poolGuide(game, game.balls, 0, 1, { x: 0, y: 0 }, 'carbon').extension);
  expect(spun.extension?.to.y).not.toBeCloseTo(idle.extension!.to.y, 3);
  expect(poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'standard').extension).toBeNull();
});

it('adds two dashes to the carbon target-ball continuation without extending a direct bank guide', () => {
  const game = { ...pool.create(0), balls: [
    { id: 0, x: 0.2, y: 1.4, pocketed: false },
    { id: 1, x: 0.5, y: 1.4, pocketed: false },
  ] };
  const extension = poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'carbon').extension!;
  expect(extension.kind).toBe('ball');
  expect(extension.to.x - extension.from.x).toBeCloseTo(0.18 - pool.R + 2 * 0.032);
  expect(extension.via).toBeUndefined();
  const railGame = { ...game, balls: [{ ...game.balls[0]!, x: 0.8 }] };
  const bank = poolGuide(railGame, railGame.balls, 0, 0, { x: 0, y: 0 }, 'carbon').extension!;
  expect(Math.hypot(bank.to.x - bank.from.x, bank.to.y - bank.from.y)).toBeCloseTo(0.18);
});

it('continues a carbon target-ball guide through a cushion bounce using the remaining length', () => {
  for (const x of [0.9, 1 - pool.R]) {
    const game = { ...pool.create(0), balls: [
      { id: 0, x: 0.5, y: 1.4, pocketed: false },
      { id: 1, x, y: 1.4, pocketed: false },
    ] };
    const extension = poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'carbon').extension!;
    expect(extension.via).toEqual({ x: 1 - pool.R, y: 1.4 });
    expect(extension.to.x).toBeCloseTo(1 - pool.R - (0.244 - (1 - pool.R - x)));
    expect(extension.to.y).toBeCloseTo(1.4);
    expect(poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'standard').extension?.via).toBeUndefined();
  }
});

it('does not reflect the carbon target-ball guide out of a pocket', () => {
  const game = { ...pool.create(0), balls: [
    { id: 0, x: 0.5, y: 0.04, pocketed: false },
    { id: 1, x: 0.9, y: 0.04, pocketed: false },
  ] };
  const extension = poolGuide(game, game.balls, 0, 0, { x: 0, y: 0 }, 'carbon').extension!;
  expect(extension.to.x).toBeLessThanOrEqual(1 - pool.R);
  expect(extension.via).toBeUndefined();
});

it('uses the object-ball cushion response for an angled carbon continuation', () => {
  const game = { ...pool.create(0), balls: [
    { id: 0, x: 0.5, y: 1.4, pocketed: false },
    { id: 1, x: 0.9, y: 1.42, pocketed: false },
  ] };
  const extension = poolGuide(game, game.balls, 0, 0, { x: 1, y: 0 }, 'carbon').extension!;
  const via = extension.via!;
  expect(via.x).toBeCloseTo(1 - pool.R);
  const incomingSlope = (via.y - 1.42) / (via.x - 0.9);
  const reflectedSlope = (extension.to.y - via.y) / (via.x - extension.to.x);
  expect(reflectedSlope).toBeCloseTo(incomingSlope / 0.85);
  expect(Math.hypot(via.x - 0.9, via.y - 1.42) +
    Math.hypot(extension.to.x - via.x, extension.to.y - via.y)).toBeCloseTo(0.244);
});

it.each([
  { cue: { x: 0.5, y: 1.4 }, target: { x: 0.1, y: 1.4 }, angle: Math.PI, rail: { x: pool.R, y: 1.4 } },
  { cue: { x: 0.4, y: 0.5 }, target: { x: 0.4, y: 0.1 }, angle: -Math.PI / 2, rail: { x: 0.4, y: pool.R } },
  { cue: { x: 0.4, y: 1.5 }, target: { x: 0.4, y: 1.9 }, angle: Math.PI / 2, rail: { x: 0.4, y: 2 - pool.R } },
])('reflects the target-ball guide at the other cushions: $angle', ({ cue, target, angle, rail }) => {
  const game = { ...pool.create(0), balls: [
    { id: 0, ...cue, pocketed: false }, { id: 1, ...target, pocketed: false },
  ] };
  const extension = poolGuide(game, game.balls, angle, 0, { x: 0, y: 0 }, 'carbon').extension!;
  expect(extension.via?.x).toBeCloseTo(rail.x);
  expect(extension.via?.y).toBeCloseTo(rail.y);
  expect(extension.to.x).toBeGreaterThanOrEqual(pool.R);
  expect(extension.to.x).toBeLessThanOrEqual(1 - pool.R);
  expect(extension.to.y).toBeGreaterThanOrEqual(pool.R);
  expect(extension.to.y).toBeLessThanOrEqual(2 - pool.R);
});

it.each([0, 0.8])('continues from an object ball reached after a carbon bank with side spin %s', spinX => {
  const game = { ...pool.create(0), balls: [{ id: 0, x: 0.8, y: 0.6, pocketed: false }] };
  const spin = { x: spinX, y: 0 };
  const bank = poolGuide(game, game.balls, Math.PI / 4, 0, spin, 'carbon').extension!;
  const length = Math.hypot(bank.to.x - bank.from.x, bank.to.y - bank.from.y);
  const ux = (bank.to.x - bank.from.x) / length, uy = (bank.to.y - bank.from.y) / length;
  // An off-centre contact after the cushion must use the ball contact normal.
  const target = { id: 1, x: bank.from.x + ux * 0.13 - uy * 0.014,
    y: bank.from.y + uy * 0.13 + ux * 0.014, pocketed: false };
  const balls = [...game.balls, target];
  const guide = poolGuide({ ...game, balls }, balls, Math.PI / 4, 0, spin, 'carbon');
  expect(guide.extension?.kind).toBe('rail');
  const continuation = guide.targetExtension!;
  expect(continuation).toBeDefined();
  const nx = target.x - guide.extension!.to.x, ny = target.y - guide.extension!.to.y;
  const norm = Math.hypot(nx, ny);
  expect(continuation.from.x).toBeCloseTo(target.x + nx / norm * pool.R);
  expect(continuation.from.y).toBeCloseTo(target.y + ny / norm * pool.R);
  expect(continuation.to.x).toBeCloseTo(target.x + nx / norm * POOL_CUE_RULES.carbon.targetContinuation);
  expect(continuation.to.y).toBeCloseTo(target.y + ny / norm * POOL_CUE_RULES.carbon.targetContinuation);
  expect(poolGuide(game, game.balls, Math.PI / 4, 0, spin, 'carbon').targetExtension).toBeUndefined();
  expect(poolGuide({ ...game, balls }, balls, Math.PI / 4, 0, spin, 'standard').targetExtension).toBeUndefined();
});
