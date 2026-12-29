import {stakeStats} from '../duelStakes.js';
import type { Pool } from 'pg';
import { visitorCharacters } from '@hockey/game-core';
import { matchHistory, roomHistory } from '../durakHistory.js';
import { z } from 'zod';
import { AppError } from '../../plugins/errors.js';

export const statsQuery = z.union([
  z.object({ source: z.enum(['game', 'online', 'maria']) }).strict(),
  z.object({ source: z.literal('room'), opponentId: z.union([
    z.string().uuid(),
    z.string().refine((id) => visitorCharacters.some((character) => id === 'bot:' + character)),
  ]) }).strict(),
]);

type Stats = {
  played: number;
  wins: number;
  opponentWins: number;
  draws: number;
  multi: number;
  recent: ('win' | 'loss' | 'draw')[];
};

// Only fixed internal SQL fragments enter this query. Keep the payload independent of account size.
async function summarize(pool: Pool, history: string, params: string[]) {
  const { rows } = await pool.query<Stats>(
    `
    with history as (${history}),
    ranked as (
      select *, row_number() over(order by ended_at desc, id desc) as n from history
    )
    select count(*)::int as played, count(*) filter(where won)::int as wins,
      count(*) filter(where opponent_won)::int as "opponentWins",
      count(*) filter(where draw)::int as draws, count(*) filter(where multi)::int as multi,
      coalesce(array_agg(case when won then 'win' when draw then 'draw' else 'loss' end
        order by n desc) filter(where n <= 10), '{}') as recent
    from ranked`,
    params,
  );
  return rows[0]!;
}

const pair = '((player_a=$1 and player_b=$2) or (player_a=$2 and player_b=$1))';
const headToHead = `
  select id, ended_at, winner=side as won, winner<>'draw' and winner<>side as opponent_won,
         winner='draw' as draw, false as multi`;

// Derive the opponent and game from an authorized match, never from a requested player profile.
export async function readOpponentStats(
  pool: Pool,
  user: string,
  id: string,
  query: z.infer<typeof statsQuery>,
) {
  const missing = () => new AppError('not_found', 'Партия не найдена.', 404);
  if (query.source === 'game') {
    const {
      rows: [match],
    } = await pool.query<{ kind: string; character: string | null; opponent: string | null }>(
      `select kind, character, case when player_a=$1 then player_b else player_a end as opponent
       from bar_game_matches where id=$2 and (player_a=$1 or player_b=$1)`,
      [user, id],
    );
    if (!match) throw missing();
    const filter = match.character ? 'player_a=$1 and player_b is null and character=$2' : pair;
    const totals = await summarize(
      pool,
      `${headToHead} from (
      select id,ended_at,data#>>'{runtime,game,winner}' as winner,
             case when player_a=$1 then '0' else '1' end as side
      from bar_game_matches where ended_at is not null and ${filter} and kind=$3
        and data#>>'{ready,cancelled}' is distinct from 'true'
        and (data#>>'{runtime,reason}' is distinct from 'technical'
          or ((data#>>'{duel,stars}')::int > 0 and
            (data#>>'{runtime,game,winner}' in ('0','1') or data#>>'{duel,disconnected}'='true')))
    ) games where winner in ('0','1','draw')`,
      [user, match.character ?? match.opponent!, match.kind],
    );
    return match.opponent ? {...totals,...await stakeStats(pool,user,match.opponent,match.kind)} : totals;
  }

  const history = query.source === 'room'
    ? await roomHistory(pool, user, id, query.opponentId)
    : await matchHistory(pool, user, id, query.source === 'maria');
  return {
    ...('stakes' in history?{stakes:history.stakes}:{}),
    played: history.wins + history.losses + history.draws,
    wins: history.wins,
    opponentWins: history.losses,
    draws: history.draws,
    multi: 0,
    recent: history.recent.slice().reverse(),
  };
}
