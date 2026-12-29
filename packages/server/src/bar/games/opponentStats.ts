import type { Pool } from 'pg';
import { z } from 'zod';
import { AppError } from '../../plugins/errors.js';

export const statsQuery = z.union([
  z.object({ source: z.enum(['game', 'online', 'maria']) }).strict(),
  z.object({ source: z.literal('room'), opponentId: z.string().uuid() }).strict(),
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
    return summarize(
      pool,
      `${headToHead} from (
      select id,ended_at,data#>>'{runtime,game,winner}' as winner,
             case when player_a=$1 then '0' else '1' end as side
      from bar_game_matches where ended_at is not null and ${filter} and kind=$3
        and data#>>'{ready,cancelled}' is distinct from 'true'
        and data#>>'{runtime,reason}' is distinct from 'technical'
    ) games where winner in ('0','1','draw')`,
      [user, match.character ?? match.opponent!, match.kind],
    );
  }

  if (query.source === 'maria') {
    const match = await pool.query('select 1 from bar_maria_matches where id=$1 and user_id=$2', [
      id,
      user,
    ]);
    if (!match.rowCount) throw missing();
    // The server also writes Maria's finished matches to this history. Count them only once.
    return summarize(
      pool,
      `
      select id,ended_at,result='win' as won,result='loss' as opponent_won,result='draw' as draw,false as multi
      from bar_computer_card_history where user_id=$1 and character_id='maria'`,
      [user],
    );
  }

  let opponent: string;
  if (query.source === 'room') {
    opponent = query.opponentId;
    if (user === opponent) throw missing();
    const room = await pool.query(
      `select 1 from bar_card_rooms where id=$1 and (data->'seats') ?& array[$2,$3]::text[]
         and data->>'status' in ('confirming','countdown','playing','ended')`,
      [id, user, opponent],
    );
    if (!room.rowCount) throw missing();
  } else {
    const {
      rows: [match],
    } = await pool.query<{ opponent: string }>(
      `select case when player_a=$1 then player_b else player_a end as opponent
       from bar_card_matches where id=$2 and (player_a=$1 or player_b=$1)`,
      [user, id],
    );
    if (!match) throw missing();
    opponent = match.opponent;
  }

  // At a shared table both people can win. Read their own final statuses independently.
  return summarize(
    pool,
    `${headToHead} from (
      select id,ended_at,state->>'result' as winner,case when player_a=$1 then '0' else '1' end as side
      from bar_card_matches where ended_at is not null and ${pair}
        and state#>>'{readiness,cancelled}' is distinct from 'true'
    ) cards where winner in ('0','1','draw')
    union all
    select id,ended_at,mine='won',theirs='won',false,multi or (mine='won' and theirs='won') from (
      select id,ended_at,jsonb_array_length(data->'seats')>2 as multi,
             data#>'{game,status}' ->> (array_position(seats,$1::uuid::text)-1) as mine,
             data#>'{game,status}' ->> (array_position(seats,$2::uuid::text)-1) as theirs
      from bar_card_rooms
      cross join lateral (select array(select jsonb_array_elements_text(data->'seats')) as seats) s
      where ended_at is not null and data#>>'{game,phase}'='ended'
        and (data->'seats') ?& array[$1::uuid::text,$2::uuid::text]
    ) rooms where mine in ('won','lost','left') and theirs in ('won','lost','left')`,
    [user, opponent],
  );
}
