import {stakeStats} from './duelStakes.js';
import type { Pool } from 'pg';
import { AppError } from '../plugins/errors.js';
import { bot, characterOf } from './durakParty.js';

export async function roomHistory(pool: Pool, user: string, id: string, opponent: string) {
  const room = await pool.query(
    `select 1 from bar_card_rooms where id=$1 and data->'seats' ?& array[$2,$3]::text[]
     and data->>'status' in ('playing','ended')`,
    [id, user, opponent],
  );
  if (!room.rowCount || user === opponent)
    throw new AppError('not_found', 'Соперник не найден.', 404);
  return pairHistory(pool, user, opponent);
}

// Both legacy matches and new rooms live on the server. Maria's legacy results
// already include bar_maria_matches, so read the history only once.
export async function pairHistory(pool: Pool, user: string, opponent: string) {
  const legacy = bot(opponent)
    ? `select result,ended_at from bar_computer_card_history where user_id=$1 and character_id=$3`
    : `select case when state->>'result'='draw' then 'draw'
      when (state->>'result'='0')=(player_a=$1::uuid) then 'win' else 'loss' end result,ended_at
    from bar_card_matches where ((player_a=$1 and player_b=$2::text::uuid) or (player_a=$2::text::uuid and player_b=$1))
      and ended_at is not null and state->>'result' in ('0','1','draw')
      and state#>>'{readiness,cancelled}' is distinct from 'true'`;
  const result = await pool.query<{
    wins: number;
    losses: number;
    draws: number;
    recent: string[];
  }>(
    `with meetings as (
       ${legacy}
       union all
       select case when data#>'{game,status}'='["won","won"]'::jsonb then 'draw'
         when data#>>array['game','status',case when data#>>'{seats,0}'=$1::uuid::text then '0' else '1' end]='won' then 'win'
         else 'loss' end,ended_at
       from bar_card_rooms where ended_at is not null and data#>>'{game,phase}'='ended'
         and jsonb_array_length(data->'seats')=2 and (data->'seats') ?& array[$1::uuid::text,$2::text]
     )
     select count(*) filter(where result='win')::int as wins, count(*) filter(where result='loss')::int as losses,
       count(*) filter(where result='draw')::int as draws,
       coalesce((array_agg(result order by ended_at desc))[1:10],'{}') as recent from meetings`,
    bot(opponent) ? [user, opponent, characterOf(opponent)] : [user, opponent],
  );
  return {...result.rows[0]!,...(bot(opponent)?{}:await stakeStats(pool,user,opponent,'cards'))};
}

export async function matchHistory(pool: Pool, user: string, id: string, maria: boolean) {
  if (maria) {
    const row = await pool.query('select 1 from bar_maria_matches where id=$1 and user_id=$2', [
      id,
      user,
    ]);
    if (row.rowCount) return pairHistory(pool, user, 'bot:maria');
  } else {
    const row = await pool.query<{ opponent: string }>(
      'select case when player_a=$2 then player_b else player_a end as opponent from bar_card_matches where id=$1 and (player_a=$2 or player_b=$2)',
      [id, user],
    );
    if (row.rows[0]) return pairHistory(pool, user, row.rows[0].opponent);
  }
  throw new AppError('not_found', 'Партия не найдена.', 404);
}
