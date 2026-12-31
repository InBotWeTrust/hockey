import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';

export const barRatingQuery = z.object({
  scope: z.enum(['cards', 'darts', 'billiards', 'checkers', 'ochko', 'armwrestling', 'battleship']),
  season_key: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
});

// Both live tables and settlement use the same ordering. A multi-seat game
// counts only once even if several opponents are tied on points.
const ranking = `
  with entries as (
    select * from bar_rating_entries where scope=$2
      and ended_at >= ($1::date::timestamp at time zone 'Europe/Moscow')
      and ended_at < (($1::date + interval '1 month') at time zone 'Europe/Moscow')
  ), scores as (
    select user_id, sum(points)::int points,
      count(*)::int matches_played, count(*) filter(where points=3)::int wins,
      count(*) filter(where points=1)::int draws, count(*) filter(where points=0)::int losses
    from entries group by user_id
  ), tied as (
    select distinct a.user_id,a.match_key,a.points from entries a
      join entries b on b.match_key=a.match_key and b.user_id<>a.user_id
      join scores x on x.user_id=a.user_id join scores y on y.user_id=b.user_id and x.points=y.points
  )
  select s.*,row_number() over(order by s.points desc, coalesce(t.total,0) desc,
    s.matches_played desc,s.wins desc,u.display_name,s.user_id)::int place
  from scores s join users u on u.id=s.user_id
  left join (select user_id,sum(points) total from tied group by user_id) t on t.user_id=s.user_id`;

export async function barRating(pool: Pool, { scope, season_key }: z.infer<typeof barRatingQuery>) {
  const params = [season_key + '-01', scope];
  const { rows: rating } = await pool.query(
    `
    with live as (${ranking}), standings as (
      select * from live where not exists(select from bar_rating_results where season=$1 and scope=$2)
      union all
      select user_id,points,matches_played,wins,draws,losses,place from bar_rating_results where season=$1 and scope=$2
    )
    select s.*,u.display_name,u.avatar_url from standings s join users u on u.id=s.user_id order by place`,
    params,
  );
  const { rows } = await pool.query<{ month: string }>(
    `
    select distinct to_char(ended_at at time zone 'Europe/Moscow','YYYY-MM') as month
    from bar_rating_entries where scope=$1
    union select to_char(now() at time zone 'Europe/Moscow','YYYY-MM')
    union select to_char(season,'YYYY-MM') from bar_rating_results where scope=$1`,
    [scope],
  );
  return { rating, available_seasons: rows.map((r) => r.month) };
}

async function settle(client: PoolClient, month: string, scope: string) {
  await client.query(
    `
    with placed as (${ranking}), paid as (
      insert into bar_rating_results(season,scope,user_id,place,matches_played,wins,draws,losses,points,stars,experience)
      select $1,$2,user_id,place,matches_played,wins,draws,losses,points,
        case when place=1 then 30 else 0 end, case when place=1 then 30 else 0 end from placed
      on conflict do nothing returning user_id,stars,experience,place
    )
    update users u set xp=u.xp+p.stars,experience=u.experience+p.experience
    from paid p where p.place=1 and u.id=p.user_id`,
    [month, scope],
  );
}

export async function closeBarMonth(pool: Pool, now: Date) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<{ month: string }>(
      `
      select to_char(next_month,'YYYY-MM-DD') as month from bar_rating_calendar
      where next_month + interval '1 month 5 minutes' <= ($1::timestamptz at time zone 'Europe/Moscow')
      for update skip locked`,
      [now],
    );
    if (rows[0]) {
      for (const scope of barRatingQuery.shape.scope.options)
        await settle(client, rows[0].month, scope);
      await client.query(
        "update bar_rating_calendar set next_month=next_month + interval '1 month'",
      );
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
