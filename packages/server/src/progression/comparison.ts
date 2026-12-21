import type { Pool, PoolClient } from 'pg';
import type { DuelTotals } from '@hockey/game-core';

function totals(row?: DuelTotals): DuelTotals {
  return row
    ? { ...row, recent: [...row.recent].reverse() }
    : { played: 0, wins: 0, draws: 0, goals: 0, shots: 0, saves: 0, activeMs: 0, recent: [] };
}

const fields =
  'played,wins,draws,goals::float8,shots::float8,saves::float8,active_ms::float8 as "activeMs",recent';

export async function duelTotals(db: Pool, userId: string) {
  const { rows } = await db.query<DuelTotals>(
    `select ${fields} from amateur_duel_comparison where user_id=$1 and opponent_id is null`,
    [userId],
  );
  return totals(rows[0]);
}

export async function duelPair(db: PoolClient, me: string, opponent: string) {
  const { rows } = await db.query<DuelTotals & { mine: boolean }>(
    `select user_id=$1 as mine,${fields} from amateur_duel_comparison
    where (user_id=$1 and opponent_id=$2) or (user_id=$2 and opponent_id=$1)`,
    [me, opponent],
  );
  const side = (mine: boolean) => {
    const row = rows.find((r) => r.mine === mine);
    if (!row) return totals();
    const { played, wins, draws, goals, shots, saves, activeMs, recent } = row;
    return totals({ played, wins, draws, goals, shots, saves, activeMs, recent });
  };
  return { me: side(true), opponent: side(false) };
}
