import { openDiscipline } from '@hockey/game-core';
import type { Pool, PoolClient } from 'pg';
import type { BonusQualificationRules } from '../bonusGames/qualification.js';

export function reachedHalf(
  rules: BonusQualificationRules,
  goals: number,
  points: number,
  activeMs: number,
) {
  if (rules.type === 'survive_goal_windows') return activeMs * 2 >= rules.activeTimeMs;
  if ('targetPoints' in rules) return points * 2 >= rules.targetPoints;
  return goals * 2 >= rules.targetGoals;
}

type Day = {
  periods: number;
  shots: number;
  matches: number;
  bonus: number;
  keeper: number;
  barbell: number;
  run: number;
};

export function dayCredit(d: Partial<Day>) {
  const daily = (d.periods ?? 0) >= 3 ? 1 : (d.periods ?? 0) >= 2 ? 0.5 : 0;
  const threshold = (fraction = 0) => (fraction >= 1 ? 1 : fraction >= 0.5 ? 0.5 : 0);
  return Math.min(
    3,
    daily +
      openDiscipline(d.shots ?? 0) +
      threshold(d.keeper) +
      threshold(d.run) +
      threshold(d.barbell) +
      (d.matches ?? 0) +
      (d.bonus ?? 0),
  );
}

export function disciplineWindow(calendar: Partial<Day>[]) {
  const recent = calendar.slice(-28).map(dayCredit);
  const points = recent.reduce((a, b) => a + b, 0);
  const target = (48 * recent.length) / 28;
  return {
    days: recent.length,
    activeDays: recent.filter((n) => n > 0).length,
    today: recent.at(-1) ?? 0,
    points,
    target,
    value: target ? Math.min(100, (100 * points) / target) : 0,
  };
}

// Aggregate only the current local window. Missing calendar days count as zero.
// A tournament reusing the daily game must not produce another credit.
export async function readDiscipline(db: Pool | PoolClient, userId: string) {
  const { rows } = await db.query<Day>(
    `
 with bounds as (
   select u.timezone,(now() at time zone u.timezone)::date as today,
          (g.granted_at at time zone u.timezone)::date as joined
   from users u join amateur_onboarding_starter_grant g on g.user_id=u.id
   join amateur_career c on c.user_id=u.id
   where u.id=$1 and c.goalie_id is not null and g.granted_at is not null
 ), calendar as (
   select b.today-n as day from bounds b,
    lateral generate_series(0,least(27,b.today-b.joined)) n
 ), daily as (
   select d.day_date as day,count(*)::int as periods from day_pool d
   join period_log p on p.day_pool_id=d.id and p.shots_taken>0
   join calendar cal on cal.day=d.day_date where d.user_id=$1 group by d.day_date
 ), events as (
   select (e.occurred_at at time zone b.timezone)::date as day,
    max((activity->>'shots')::int+coalesce((activity->>'priorShots')::int,0)) filter(where source='open') as shots,
    count(*) filter(where source in ('duel','tournament_keeper'))::int as matches,
    max(case when activity->>'outcome'='abandoned' then 0
       when activity->>'outcome'='failed' then case when result->>'halfway'='true' then 0.5 else 0 end
       else 1 end) filter(where source='bonus')::float8 as bonus,
    max(coalesce((result->'workout'->>'volume')::float8/nullif((result->'workout'->>'targetVolume')::float8,0),
         (activity->>'quality')::float8)) filter(where source='goalie') as keeper,
    max(case when result->'workout'->>'completed'='true' then 1
        when (result->'workout'->>'volume')::float8*2 >= (result->'workout'->>'targetVolume')::float8 then 0.5 else 0 end)
      filter(where source='gym' and activity->>'exercise'='barbell')::float8 as barbell,
    max(case when result->'workout'->>'completed'='true' then 1
        when (result->'workout'->>'volume')::float8*2 >= (result->'workout'->>'targetVolume')::float8 then 0.5 else 0 end)
      filter(where source='gym' and activity->>'exercise'='run')::float8 as run
   from amateur_career_event e cross join bounds b
   where e.user_id=$1 and e.occurred_at >= (greatest(b.today-27,b.joined)::timestamp at time zone b.timezone)
    and e.occurred_at<=now() group by 1
 ), classic as (
   select r.player_local_date as day,count(*)::int as matches
   from tournament_daily_result r join tournament_participant p on p.id=r.participant_id
   join calendar cal on cal.day=r.player_local_date
   where p.user_id=$1 and r.completed and r.shots>0 and r.source_snapshot->>'source'='tournament_classic'
   group by 1
 )
 select coalesce(d.periods,0) as periods,coalesce(e.shots,0) as shots,
    coalesce(e.matches,0)+coalesce(t.matches,0) as matches,coalesce(e.bonus,0) as bonus,
    coalesce(e.keeper,0) as keeper,coalesce(e.barbell,0) as barbell,coalesce(e.run,0) as run
 from calendar cal left join daily d using(day) left join events e using(day)
 left join classic t using(day) order by cal.day`,
    [userId],
  );
  return rows.length ? disciplineWindow(rows) : null;
}
