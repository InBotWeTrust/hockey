import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { barRating, closeBarMonth } from '../../src/bar/rating.js';

describe.skipIf(!hasIntegrationEnv)('bar monthly standings', () => {
  let db: Pool;
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  const at = '2026-12-31T20:59:59Z';
  beforeAll(async () => {
    db = createTestPool();
    await resetDatabase(db);
    await applyMigrations(db, fileURLToPath(new URL('../../db/migrations/', import.meta.url)));
    await db.query("update bar_rating_calendar set next_month='2026-12-01'");
    await db.query(
      "insert into users(id,display_name,timezone) values ($1,'A','Europe/Moscow'),($2,'B','Europe/Moscow'),($3,'C','Europe/Moscow')",
      [a, b, c],
    );
    for (const kind of ['darts', 'billiards', 'checkers', 'ochko', 'armwrestling', 'battleship']) {
      await db.query(
        'insert into bar_game_matches(id,kind,player_a,player_b,data,ended_at) values ($1,$2,$3,$4,$5,$6)',
        [randomUUID(), kind, a, b, { runtime: { game: { winner: 0 } } }, at],
      );
    }
    for (const [winner, end] of [
      ['draw', at],
      [1, '2026-12-31T21:00:00Z'],
      [null, at],
      [1, null],
    ]) {
      await db.query(
        "insert into bar_game_matches(id,kind,player_a,player_b,data,ended_at) values ($1,'darts',$2,$3,$4,$5)",
        [randomUUID(), a, b, { runtime: { game: { winner } } }, end],
      );
    }
    await db.query(
      "insert into bar_game_matches(id,kind,player_a,character,data,ended_at) values ($1,'darts',$2,'daria',$3,$4)",
      [randomUUID(), c, { runtime: { game: { winner: 0 } } }, at],
    );
    for (const seats of [
      [a, b, c],
      [a, b, 'bot:maria'],
    ]) {
      await db.query('insert into bar_card_rooms(id,data,ended_at) values ($1,$2,$3)', [
        randomUUID(),
        { seats, game: { phase: 'ended', status: ['won', 'won', 'lost'] } },
        at,
      ]);
    }
    await db.query(
      'insert into bar_card_matches(id,player_a,player_b,state,ended_at) values ($1,$2,$3,$4,$5)',
      [randomUUID(), a, b, { result: 0 }, at],
    );
  }, 60000);
  afterAll(async () => {
    await db?.end();
  });
  it('counts completed human games only and splits at Moscow midnight', async () => {
    const december = await barRating(db, { scope: 'darts', season_key: '2026-12' });
    expect(december.rating).toMatchObject([
      { user_id: a, points: 4, matches_played: 2 },
      { user_id: b, points: 1 },
    ]);
    expect((await barRating(db, { scope: 'darts', season_key: '2027-01' })).rating[0].user_id).toBe(
      b,
    );
    expect((await barRating(db, { scope: 'cards', season_key: '2026-12' })).rating).toMatchObject([
      { user_id: a, points: 6 },
      { user_id: b, points: 3 },
      { user_id: c, points: 0 },
    ]);
  });
  it('settles seven first places once even on concurrent retries', async () => {
    const now = new Date('2026-12-31T21:06:00Z');
    await Promise.all([closeBarMonth(db, now), closeBarMonth(db, now)]);
    await closeBarMonth(db, now);
    expect(
      (await db.query('select xp,experience from users where id=$1', [a])).rows[0],
    ).toMatchObject({ xp: 210, experience: 210 });
    expect(
      (await db.query('select count(*)::int n from bar_rating_results where stars>0')).rows[0].n,
    ).toBe(7);
    expect((await barRating(db, { scope: 'darts', season_key: '2026-12' })).rating[0].points).toBe(
      4,
    );
  });
});
