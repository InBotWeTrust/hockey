import type { Pool, PoolClient } from 'pg';
import type { MonthlyRatingReward as Reward, RatingScope } from './monthlyRatingSettings.js';

export const scopes = [
  'overall',
  'express',
  'express_plus',
  'classic',
  'sniper',
  'marathon',
  'rhythm',
] as const;
type Scale = { enabled: boolean; target: number; awards: Reward[] };
export type Funds = Record<RatingScope, Scale>;
const empty = (): Reward => ({ coins: 0, stars: 0, tokens: 0, experience: 0 });

export function defaultFunds(): Funds {
  const format = () => ({
    enabled: true,
    target: 50,
    awards: [30, 15, 5].map((stars, i) => ({ ...empty(), stars, experience: i === 0 ? 10 : 0 })),
  });
  const awards = Array.from({ length: 50 }, (_, i) => ({
    coins: [177000, 98000, 54000][i] ?? 0,
    stars: [260, 130, 65, 55, 50, 45, 40, 35, 30, 25][i] ?? 25 - 5 * Math.floor(i / 10),
    tokens: [10, 7, 5, 4, 4, 3, 3, 3, 3, 3][i] ?? (i < 20 ? 2 : 1),
    experience: 0,
  }));
  return {
    overall: { enabled: true, target: 400, awards },
    express: format(),
    express_plus: format(),
    classic: format(),
    sniper: format(),
    marathon: format(),
    rhythm: format(),
  };
}

export function awardAt(scale: Scale, place: number, matches: number): Reward {
  const max = scale.awards[place - 1];
  if (!max || !scale.enabled || matches <= 0) return empty();
  const count = Math.min(matches, scale.target);
  const round = (value: number, unit = 1) =>
    Math.round((value * count) / (scale.target * unit)) * unit;
  return {
    coins: round(max.coins, 100),
    stars: round(max.stars),
    tokens: max.tokens,
    experience: round(max.experience),
  };
}

export async function announcedFunds(db: Pool | PoolClient, month: string) {
  const read = async () =>
    (
      await db.query<{ version: number; rules: Funds }>(
        'select version,rules from duel_fund_month where season_key=$1',
        [month],
      )
    ).rows[0];
  const existing = await read();
  if (existing) return existing;
  // A future month must not be pinned by an early client request.
  const result = await db.query<{ version: number; rules: Funds }>(
    `
    insert into duel_fund_month(season_key,version,rules)
    select $1,version,rules from duel_fund_version
    where effective_month <= $1 and $1 <= to_char(now() at time zone 'Europe/Moscow','YYYY-MM')
    and not exists(select 1 from monthly_duel_rating_season where season_key=$1)
    order by effective_month desc,version desc limit 1
    on conflict do nothing returning version,rules`,
    [month],
  );
  return result.rows[0] ?? (await read());
}

interface Row extends Reward {
  scope: RatingScope;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  place: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  matches_played: number;
  active_duration_seconds: number;
}

// One source for the live forecast and final settlement. Both ledger rows must exist.
// The unique (match_id,user_id) keys ensure exactly two contributions per game per scope.
export async function fundStandings(db: Pool | PoolClient, month: string, closed: boolean) {
  const live = `with entries as (
    select e.match_id,e.user_id,s.scope,e.points,e.wins,e.draws,e.losses,
      e.goals_for,e.goals_against,e.active_duration_seconds,
      sum(e.points) over(partition by s.scope,e.user_id) as season_points
    from amateur_duel_match m
    join amateur_duel_participant a on a.match_id=m.id and a.user_id=m.challenger_user_id
    join amateur_duel_participant b on b.match_id=m.id and b.user_id=m.opponent_user_id
    join amateur_duel_rating_match e on e.match_id=m.id and e.user_id in (a.user_id,b.user_id)
    join amateur_duel_rating_match other on other.match_id=m.id and other.user_id=case when e.user_id=a.user_id then b.user_id else a.user_id end
    cross join lateral (values ('overall'),(m.duel_kind)) s(scope)
    where m.season_key=$1 and e.season_key=$1 and other.season_key=$1 and m.status='settled'
      and m.ranked and m.source<>'tournament' and a.state='completed' and b.state='completed'
      and a.shots_taken>0 and b.shots_taken>0
  ), meetings as (
    -- Compare the two players' totals within each match without self-joining the monthly ledger.
    select entries.*, min(season_points) over duel = max(season_points) over duel as tied
    from entries window duel as (partition by scope,match_id)
  ), totals as (
    select scope,user_id,sum(points)::int points,sum(wins)::int wins,sum(draws)::int draws,
      sum(losses)::int losses,sum(goals_for)::int goals_for,sum(goals_against)::int goals_against,
      count(*)::int matches_played,sum(active_duration_seconds)::int active_duration_seconds,
      sum(points) filter(where tied) h2h
    from meetings group by scope,user_id
  )
  select t.scope,t.user_id,t.points,t.wins,t.draws,t.losses,t.goals_for,t.goals_against,
    t.matches_played,t.active_duration_seconds,u.display_name,u.avatar_url,
    (row_number() over(partition by t.scope order by t.points desc,coalesce(t.h2h,0) desc,
    t.matches_played desc,t.wins desc,u.display_name,t.user_id))::int place
  from totals t join users u on u.id=t.user_id order by scope,place`;
  const final = `select p.*,u.display_name,u.avatar_url from (
    select 'overall' scope,user_id,place,points,wins,draws,losses,goals_for,goals_against,matches_played,active_duration_seconds,coins,stars,tokens,experience
    from monthly_duel_rating_placement where season_key=$1 union all
    select scope,user_id,place,points,wins,draws,losses,goals_for,goals_against,matches_played,active_duration_seconds,coins,stars,tokens,experience
    from monthly_duel_format_placement where season_key=$1
  ) p join users u on u.id=p.user_id order by scope,place`;
  const tables = new Map<RatingScope, Row[]>(scopes.map((scope) => [scope, []]));
  for (const row of (await db.query<Row>(closed ? final : live, [month])).rows)
    tables.get(row.scope)!.push(row);
  return tables;
}

// The same seven tables serve every viewer. Never reuse live data for settlement.
// Bound the cache to one open month per pool. Refresh names even in a quiet league.
type Tables = ReturnType<typeof fundStandings>;
const recent = new WeakMap<
  Pool,
  { month: string; stamp: string; expires: number; tables: Tables }
>();
export async function previewTables(pool: Pool, month: string, closed: boolean) {
  if (closed) return fundStandings(pool, month, true);
  const { rows } = await pool.query<{ stamp: string }>(
    `
 select count(*)::text || '/' || coalesce(max(updated_at)::text,'') as stamp
 from amateur_duel_match where season_key=$1 and ranked and source<>'tournament' and status='settled'`,
    [month],
  );
  const stamp = rows[0]!.stamp;
  const prior = recent.get(pool);
  if (prior?.month === month && prior.stamp === stamp && prior.expires > Date.now())
    return prior.tables;
  const tables = fundStandings(pool, month, false);
  recent.set(pool, { month, stamp, expires: Date.now() + 15000, tables });
  try {
    return await tables;
  } catch (error) {
    if (recent.get(pool)?.tables === tables) recent.delete(pool);
    throw error;
  }
}

export const places = (scope: RatingScope, n: number) =>
  scope === 'overall' ? Math.min(n, 50, Math.max(3, Math.floor(n / 5))) : Math.min(n, 3);
export const matchesPlayed = (rows: { matches_played: number }[]) =>
  rows.reduce((n, r) => n + r.matches_played, 0) / 2;

export function forecast(
  tables: Awaited<ReturnType<typeof fundStandings>>,
  rules: Funds,
  scope: RatingScope,
  user: string,
  closed: boolean,
) {
  const total = empty();
  const personal: { scope: RatingScope; place: number; value: Reward }[] = [];
  const award = (key: RatingScope, row: Row, count: number) => {
    if (!closed) return awardAt(rules[key], row.place, count);
    const { coins, stars, tokens, experience } = row;
    return { coins, stars, tokens, experience };
  };
  for (const [key, table] of tables) {
    const row = table.find((r) => r.user_id === user);
    if (!row || row.place > places(key, table.length)) continue;
    const value = award(key, row, matchesPlayed(table));
    if (Object.values(value).some((v) => v > 0))
      personal.push({ scope: key, place: row.place, value });
    for (const currency of Object.keys(total) as (keyof Reward)[])
      total[currency] += value[currency];
  }
  const rows = tables.get(scope)!;
  const matches = matchesPlayed(rows);
  const { target, enabled } = rules[scope];
  const awards = rows.slice(0, places(scope, rows.length)).map((row) => ({
    place: row.place,
    current: award(scope, row, matches),
  }));
  return { matches, target, enabled, closed, awards, total, personal, maxima: rules[scope].awards };
}
