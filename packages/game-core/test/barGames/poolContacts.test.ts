import { expect, it } from 'vitest';
import * as pool from '../../src/barGames/pool.js';

it('traces contacts in order without changing any frame, rule or result', () => {
  for (const pace of ['classic', 'responsive'] as const) {
    const game = pool.create(0);
    const shot = { angle: -Math.PI / 2, power: 1, spin: { x: 0.3, y: -0.5 } };
    const { contacts, ...result } = pool.shootWithContacts(game, shot, pace);
    expect(result).toEqual(pool.shoot(game, shot, pace));
    expect(game).toEqual(pool.create(0));
    expect(contacts[0]?.kind).toBe('balls');
    expect(contacts.some((c) => c.kind === 'cushion')).toBe(true);
    expect(contacts.filter((c) => c.kind === 'pocket')).toHaveLength(result.pocketed.length);
    expect(
      contacts.every(
        (c, i) => c.ms >= (contacts[i - 1]?.ms ?? 0) && c.ms <= result.durationMs && c.speed >= 0,
      ),
    ).toBe(true);
  }
});
it('reports a scratch once, with no phantom cushion or ball impacts', () => {
  const game = pool.create(0);
  game.balls = [{ id: 0, x: 0.25, y: 1, pocketed: false }];
  const sim = pool.shootWithContacts(game, { angle: Math.PI, power: 0.5 });
  expect(sim.contacts).toEqual([expect.objectContaining({ kind: 'pocket' })]);
  expect(sim.contacts[0]!.x).toBeLessThan(0.06);
  expect(sim.scratch).toBe(true);
});
