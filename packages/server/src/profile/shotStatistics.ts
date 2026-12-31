import type { Pool } from 'pg';
import { GOAL_OPENING, PUCK_START } from '@hockey/game-core';
import { readAim } from './aim.js';
import { readDiscipline } from '../progression/discipline.js';
import { bonusPeriodActivity } from '../bonusGames/career.js';
import type { BonusGameAttemptRow } from '../bonusGames/types.js';

interface Interval {
  at: number;
  ms: number;
  goals: number;
  first: number;
}
export function shootingRate(rateGoals: number, rateMs: number) {
  const perMinute = rateMs > 0 ? (60000 * rateGoals) / rateMs : null;
  return { perMinute, rate: perMinute === null ? null : Math.min(100, (perMinute * 100) / 55) };
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted[mid]! + sorted[Math.ceil(sorted.length / 2) - 1]!) / 2;
}

export function performanceStats(periods: Interval[], bonus: Interval[]) {
  const scores = [...periods, ...bonus]
    .filter((p) => p.ms >= 180000)
    .sort((a, b) => b.at - a.at)
    .map(({ ms, goals, first }) => {
      const pace = first ? Math.min(1, (goals - first) / first) : 1;
      return ((10000 * goals ** 2) / ms) * (0.7 + 0.3 * pace);
    });
  return {
    index: median(scores.slice(0, 10)),
    indexGames: Math.min(scores.length, 10),
    bestIndex: scores.length ? scores.reduce((a, b) => Math.max(a, b)) : null,
  };
}

async function enduranceBonuses(db: Pool, userId: string) {
  const { rows } = await db.query<{
    at: number;
    period: number;
    ms: number;
    shots: number;
    rules_snapshot: BonusGameAttemptRow['rules_snapshot'];
    times: { goal: boolean; tap: number | null; speed: number | null }[];
  }>(
    `select extract(epoch from a.closed_at)::float8 as at,l.period_number as period,l.duration_ms as ms,l.shots_taken as shots,
   a.rules_snapshot, json_agg(json_build_object('goal',s.server_result='goal','tap',(s.input_payload->>'tapTime')::float8,
    'speed',(s.input_payload->>'puckSpeedPerMs')::float8) order by s.shot_index) as times
 from bonus_game_attempt a join bonus_game_period_log l on l.attempt_id=a.id
 join shot_session s on s.mode='bonus' and s.user_id=a.user_id and s.bonus_game_attempt_id=a.id and s.period_number=l.period_number
 where a.user_id=$1 and a.status='completed' and a.rules_snapshot->>'skillCode'='endurance' and l.duration_ms>=180000
 group by a.id,l.period_number,l.duration_ms,l.shots_taken order by a.closed_at desc,a.id,l.period_number desc`,
    [userId],
  );
  const games: Interval[] = [];
  for (const row of rows) {
    if (
      row.times.length !== row.shots ||
      row.times.some((t) => t.tap === null || !(Number(t.speed) > 0))
    )
      continue;
    const { ms } = bonusPeriodActivity(
      { rules_snapshot: row.rules_snapshot } as BonusGameAttemptRow,
      row.period,
      Number(row.ms),
      row.shots,
      row.times.at(-1)!.tap,
    );
    const goals = row.times.filter((t) => t.goal);
    games.push({
      ms,
      at: row.at,
      goals: goals.length,
      first: goals.filter((t) => t.tap! + (PUCK_START.y - GOAL_OPENING.y) / t.speed! <= ms / 2)
        .length,
    });
  }
  return games;
}

interface Summary {
  shots: number;
  goals: number;
  edge: number;
  precise: number;
  best: number;
  rhythm: number;
  recentGoals: number;
  recentShots: number;
  rhythmPercent: number | null;
  intervals: Interval[];
  rateShots: number;
  rateGoals: number;
  rateMs: number;
}

export async function readShotStatistics(db: Pool, userId: string) {
  const { rows } = await db.query<Summary>(
    `with eligible as (
 select s.id,s.mode,coalesce(s.day_pool_id,s.amateur_duel_match_id,s.tournament_classic_session_id) as game,
 s.period_number,s.shot_index,s.created_at,s.server_result='goal' as goal,
 (s.input_payload#>>'{official,points}')::int as points,
 (s.input_payload#>>'{official,contacts}')::int as contacts,
 (s.input_payload#>>'{official,elapsedMs}')::float8 as elapsed,
 coalesce((s.input_payload#>>'{official,elapsedMs}')::float8,
  (s.input_payload->>'tapTime')::float8+coalesce(
   (s.input_payload->>'rhythmFlightMs')::float8,(s.input_payload->>'marathonFlightMs')::float8,
   $2::float8/nullif((s.input_payload->>'puckSpeedPerMs')::float8,0))) as contact,
 row_number() over(order by s.created_at desc,s.shot_index desc,s.id desc)<=1000 as recent
 from shot_session s left join amateur_duel_match m on m.id=s.amateur_duel_match_id
 where s.user_id=$1 and (
 (s.mode='daily' and exists(select 1 from period_log l where l.day_pool_id=s.day_pool_id and l.period_number=s.period_number))
 or (s.mode='amateur_duel' and m.status='settled' and exists(select 1 from amateur_duel_period_log l where l.match_id=m.id and l.user_id=s.user_id and l.period_number=s.period_number))
 or (s.mode='tournament_classic' and exists(select 1 from tournament_classic_session t where t.id=s.tournament_classic_session_id and t.state='closed')))
 ), timed as (
 -- Scene clocks already exclude result pauses. Never use wall-clock timestamps for duration.
 select id,mode,game,period_number,shot_index,created_at,goal,contact from eligible
 union all
 select s.id,s.mode,s.bonus_game_attempt_id,s.period_number,s.shot_index,s.created_at,s.server_result='goal',
    (s.input_payload->>'tapTime')::float8+$2::float8/nullif((s.input_payload->>'puckSpeedPerMs')::float8,0)
 from shot_session s join bonus_game_attempt a on a.id=s.bonus_game_attempt_id and a.user_id=s.user_id
 join bonus_game_period_log l on l.attempt_id=a.id and l.period_number=s.period_number
 where s.user_id=$1 and s.mode='bonus' and a.rules_snapshot->>'skillCode' in ('speed','endurance','rhythm')
 ), durations as (
 -- Compute each interval before cutting the window, including the preceding contact at its boundary.
 select *,case when shot_index=1 then contact
   when shot_index=lag(shot_index) over w + 1 and lag(contact) over w>0 then contact-lag(contact) over w end as duration
 from timed window w as(partition by mode,game,period_number order by shot_index)
 ), rate_window as (
 select goal,duration from durations where duration>0 and duration<'Infinity'::float8
 order by created_at desc,shot_index desc,id desc limit 1000
 ), gaps as (
 select *, contacts-lag(contacts) over w as delta,shot_index-lag(shot_index) over w as distance,
 max(elapsed) over(partition by mode,game,period_number) as ms
 from eligible window w as(partition by mode,game,period_number order by shot_index)
 ), runs as (
 select *,count(*) filter(where not goal or distance<>1) over w as streak,
 count(*) filter(where not goal or distance<>1 or delta is null or delta not between 0 and 2) over w as fast
 from gaps window w as(partition by mode,game,period_number order by shot_index)
 ), series as (
 select count(*)::int as total,count(*) filter(where recent)::int as n,grouping(fast) as normal
 from runs where goal group by grouping sets ((mode,game,period_number,streak),(mode,game,period_number,fast))
 ), periods as (
 select extract(epoch from max(created_at))::float8 as at,max(ms) as ms,
 count(*) filter(where goal) as goals,count(*) filter(where goal and elapsed<=ms/2) as first
 from gaps group by mode,game,period_number having count(elapsed)=count(*) and min(shot_index)=1 and max(shot_index)=count(*)
 and max(ms)>=180000
 )
 select (select count(*)::int from rate_window) as "rateShots",
 (select count(*)::int from rate_window where goal) as "rateGoals",
 (select coalesce(sum(duration),0) from rate_window) as "rateMs",
 count(points)::int as shots, count(points) filter(where goal)::int as goals,
 count(*) filter(where goal and points=18)::int as edge,count(*) filter(where goal and points=20)::int as precise,
 count(*) filter(where recent)::int as "recentShots",count(*) filter(where recent and goal)::int as "recentGoals",
 coalesce((select max(total) from series where normal=1),0) as best,
 coalesce((select max(total) from series where normal=0 and total>=4),0) as rhythm,
 50.0::float8 * (select coalesce(sum(n),0) from series where n>=4)/nullif(count(*) filter(where recent and goal),0) as "rhythmPercent",
 coalesce((select json_agg(periods) from periods),'[]') as intervals from eligible`,
    [userId, PUCK_START.y - GOAL_OPENING.y],
  );
  const { intervals, ...summary } = rows[0]!;
  const discipline = await readDiscipline(db, userId);
  return {
    ...summary,
    ...shootingRate(summary.rateGoals, summary.rateMs),
    ...performanceStats(intervals, await enduranceBonuses(db, userId)),
    ...(await readAim(db, userId)),
    discipline: discipline?.value ?? null,
    disciplineDetails: discipline,
  };
}
