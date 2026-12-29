import { maxDuelStake, type BarGameId, type DuelView } from '@hockey/game-core';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';

export const stakeSchema = z.number().int().min(0).max(429496729);
export const answerSchema = z
  .object({
    action: z.enum(['accept', 'cancel', 'decline']),
    stars: stakeSchema.optional(),
  })
  .strict();
export type DuelKind = BarGameId | 'cards';
export type Duel = {
  stars: number;
  cancelled?: boolean;
  seen?: [number, number];
  paused?: number;
  elapsed?: number;
  disconnected?: boolean;
};
type Pair = { id: string; player_a: string; player_b: string };
type Winner = 0 | 1 | 'draw';

export async function stakeBalance(c: Pool | PoolClient, user: string) {
  const {
    rows: [r],
  } = await c.query<{ balance: number; allowed: boolean }>(
    "select xp as balance, (amateur_onboarding_completed or amateur_access_preserved) as allowed from users where id=$1 and account_kind='player' and blocked_at is null",
    [user],
  );
  if (!r) throw new AppError('not_found', 'Игрок недоступен.', 404);
  return { ...r, limit: r.allowed ? maxDuelStake(r.balance) : 0 };
}
export function changed(): never {
  throw new AppError(
    'stake_changed',
    'Условия изменились. Проверь актуальное приглашение в чате.',
    409,
  );
}
export async function checkOffer(c: PoolClient, user: string, stars: number) {
  stakeSchema.parse(stars);
  if (!stars) return;
  const balance = await stakeBalance(c, user);
  if (!balance.allowed)
    throw new AppError('stake_access', 'Игра на звёзды доступна со статуса «Любитель».', 403);
  if (stars > balance.limit || balance.balance + stars > 2147483647)
    throw new AppError('stake_limit', 'Сумма превышает доступный лимит. Измени ставку.', 409);
}
export async function confirmOffer(
  c: PoolClient,
  offer: { stars: number; sender_id: string; receiver_id: string },
  expected: number,
) {
  if ((offer.stars ?? 0) !== expected) changed();
  if (!expected) return;
  await checkOffer(c, offer.receiver_id, expected);
  const sender = await stakeBalance(c, offer.sender_id);
  if (sender.limit < expected || sender.balance + expected > 2147483647) changed();
}

async function transfer(
  c: PoolClient,
  id: string,
  user: string,
  kind: DuelKind,
  stars: number,
  opponent: string,
  reason: 'stake' | 'refund' | 'payout',
  now: number,
) {
  const result = await c.query(
    'update users set xp=xp+$2 where id=$1 and xp::bigint+$2::bigint>=0',
    [user, stars],
  );
  if (result.rowCount !== 1) changed();
  await c.query(
    `insert into currency_ledger(user_id,reason,available_delta,reserved_delta,balance_after,reserved_after,metadata,created_at)
 values($1,$2,0,0,coalesce((select balance from user_currency_account where user_id=$1),0),
 coalesce((select reserved_balance from user_currency_account where user_id=$1),0),$3::jsonb||jsonb_build_object('opponent',(select display_name from users where id=$5)),$4)`,
    [
      user,
      'bar_duel_' + reason,
      JSON.stringify({ bar_game_match_id: id, game: kind, stars }),
      new Date(now),
      opponent,
    ],
  );
}

// Called only when the second player confirms readiness, in the match transaction.
export async function fund(c: PoolClient, pair: Pair, kind: DuelKind, d: Duel, now: number) {
  if (!d.stars) return true;
  const players = [pair.player_a, pair.player_b].sort();
  const { rows } = await c.query<{ id: string; xp: number }>(
    `select id,xp from users where id=any($1::uuid[]) and
  account_kind='player' and blocked_at is null and (amateur_onboarding_completed or amateur_access_preserved)
  order by id for update`,
    [players],
  );
  if (
    rows.length !== 2 ||
    rows.some((p) => maxDuelStake(p.xp) < d.stars || p.xp + d.stars > 2147483647)
  ) {
    d.cancelled = true;
    return false;
  }
  await c.query(
    `insert into bar_duel_stakes(match_id,kind,player_a,player_b,amount,funded_at)
 values($1,$2,$3,$4,$5,$6)`,
    [pair.id, kind, pair.player_a, pair.player_b, d.stars, new Date(now)],
  );
  for (const user of players)
    await transfer(
      c,
      pair.id,
      user,
      kind,
      -d.stars,
      user === pair.player_a ? pair.player_b : pair.player_a,
      'stake',
      now,
    );
  return true;
}
export async function settle(c: PoolClient, id: string, winner: Winner, now: number) {
  const {
    rows: [pot],
  } = await c.query<{
    kind: DuelKind;
    player_a: string;
    player_b: string;
    winner: string | null;
    amount: number;
  }>(
    `update bar_duel_stakes set settled_at=$2,winner=case $3::text when '0' then player_a when '1' then player_b end
 where match_id=$1 and settled_at is null returning *`,
    [id, new Date(now), String(winner)],
  );
  if (!pot) return false;
  if (pot.winner)
    await transfer(
      c,
      id,
      pot.winner,
      pot.kind,
      2 * pot.amount,
      pot.winner === pot.player_a ? pot.player_b : pot.player_a,
      'payout',
      now,
    );
  else
    for (const user of [pot.player_a, pot.player_b].sort())
      await transfer(
        c,
        id,
        user,
        pot.kind,
        pot.amount,
        user === pot.player_a ? pot.player_b : pot.player_a,
        'refund',
        now,
      );
  return true;
}
export async function stakeStats(pool: Pool, user: string, opponent: string, kind: string) {
  const {
    rows: [r],
  } = await pool.query(
    `select count(*)::int as played,
 coalesce(sum(amount) filter(where winner=$1),0)::float8 as won,
 coalesce(sum(amount) filter(where winner=$2),0)::float8 as lost
 from bar_duel_stakes where settled_at is not null and kind=$3 and
 ((player_a=$1 and player_b=$2) or (player_a=$2 and player_b=$1))
 ${kind === 'cards' ? '' : `and not exists (
   select 1 from bar_game_matches m where m.id=bar_duel_stakes.match_id
   and m.data#>>'{runtime,reason}'='technical' and m.data#>>'{runtime,game,winner}'='draw'
   and m.data#>>'{duel,disconnected}' is distinct from 'true'
 )`}`,
    [user, opponent, kind],
  );
  return r?.played ? { stakes: r } : {};
}

// Only match reads/actions count as presence. Lobby polls and jobs must never renew a seat.
export function presence(d: Duel, now: number, player?: 0 | 1): Winner | null {
  const seen = d.seen;
  if (!seen) return null;
  const expired = seen.map((t) => now - t >= 60000);
  // Recover the pause even if the first request after a gap is the returning player's.
  if (seen.some((t) => now - t >= 5000)) d.paused ??= Math.min(...seen) + 5000;
  if (player !== undefined && !expired[player] && now - seen[player] >= 1000) seen[player] = now;
  const missing = seen.map((t) => now - t >= 5000);
  if (expired[0] && expired[1]) return 'draw';
  if (expired[0] && !missing[1]) return 1;
  if (expired[1] && !missing[0]) return 0;
  if (!missing.some(Boolean) && d.paused !== undefined) {
    d.elapsed = (d.elapsed ?? 0) + now - d.paused;
    delete d.paused;
  }
  return null;
}
export function duelView(d: Duel, now: number): DuelView {
  return {
    stars: d.stars,
    ...(d.cancelled ? { cancelled: true } : {}),
    ...(d.disconnected
      ? { disconnected: true }
      : d.paused !== undefined && d.seen
        ? { reconnectMs: Math.max(0, 60000 - now + Math.min(...d.seen)) }
        : {}),
  };
}
