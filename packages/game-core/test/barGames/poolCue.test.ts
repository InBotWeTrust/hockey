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
  expect(command(aim, 0, { type: 'pool-cue', cue: 'standard' }, 1000).poolAim).toMatchObject({
    angle: 0.2,
    power: 0.8,
    spin: { x: 0.5, y: 0 },
  });
});
it('uses two shorter basic dashes and two extra target dashes', () => {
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
  ).toBeCloseTo(0.064);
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
