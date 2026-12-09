import type { Pool, PoolClient } from 'pg';
import type { PoolCueKind, PoolCueInventory } from '@hockey/game-core';
import { cardTransaction } from './durakService.js';
import { AppError } from '../plugins/errors.js';

export async function readPoolCue(
  db: Pick<Pool, 'query'> | PoolClient,
  user: string,
  lock = false,
): Promise<PoolCueInventory> {
  if (lock)
    await db.query('insert into bar_pool_cue_accounts(user_id) values($1) on conflict do nothing', [
      user,
    ]);
  const row = (
    await db.query<{ selected: PoolCueKind; remaining_shots: number }>(
      `select selected,remaining_shots from bar_pool_cue_accounts where user_id=$1${lock ? ' for update' : ''}`,
      [user],
    )
  ).rows[0];
  return row
    ? {
        selected: row.remaining_shots > 0 ? row.selected : 'standard',
        remainingShots: row.remaining_shots,
      }
    : { selected: 'standard', remainingShots: 0 };
}
export async function equipPoolCue(db: PoolClient, user: string, cue: PoolCueKind) {
  const account = await readPoolCue(db, user, true);
  if (cue === 'carbon' && account.remainingShots < 1)
    throw new AppError('cue_empty', 'У карбонового кия закончились удары.', 409);
  await db.query('update bar_pool_cue_accounts set selected=$2 where user_id=$1', [user, cue]);
}
export const selectPoolCue = (pool: Pool, user: string, cue: PoolCueKind) =>
  cardTransaction(pool, async (db) => {
    const active = await db.query(
      "select id from bar_game_matches where kind='billiards' and ended_at is null and (player_a=$1 or player_b=$1) limit 1",
      [user],
    );
    if (active.rows.length)
      throw new AppError('cue_match_active', 'Сменить кий можно на столе перед своим ударом.', 409);
    await equipPoolCue(db, user, cue);
    return readPoolCue(db, user);
  });
