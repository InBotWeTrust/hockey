\set ON_ERROR_STOP on
begin read only;
select 'stage_summary', a.category, coalesce(s.completion_context->>'source','event'),
 count(*), count(*) filter(where s.claimed_at is not null),
 count(*) filter(where s.stage_number>1 and s.completed_at=s.opened_at)
from user_achievement_stages s join achievements a on a.id=s.achievement_id
where s.completed_at is not null group by 2,3 order by 2,3;
select 'completed_stages',a.id,a.category,s.stage_number,count(*),
 count(*) filter(where s.claimed_at is not null),
 count(*) filter(where s.completed_at=s.opened_at),
 coalesce(sum((s.reward_snapshot->>'stars')::bigint) filter(where s.claimed_at is not null),0),
 coalesce(sum((s.reward_snapshot->>'experience')::bigint) filter(where s.claimed_at is not null),0)
from user_achievement_stages s join achievements a on a.id=s.achievement_id
where s.completed_at is not null group by 2,3,4 order by 2,4;
select 'schema',table_name,column_name,data_type from information_schema.columns
where table_schema='public' and table_name in ('achievement_stage_events','currency_ledger',
 'achievement_token_ledger','duel_format_achievement_events','bar_achievement_events',
 'user_achievement_stages','bar_game_matches','bar_game_commands','duel_format_achievement_totals')
order by table_name,ordinal_position;
select 'observed_events',count(*) from achievement_stage_events;

-- Output is limited to achievement IDs, stage numbers and aggregated counts.
-- Player IDs and source match IDs appear only in predicates, never in output columns.
select 'bar_source_evidence', s.achievement_id, s.stage_number,
 count(*) as stages,
 count(*) filter(where s.completed_at=s.opened_at) as instant,
 count(*) filter(where exists(select 1 from bar_achievement_events e
   where e.user_id=s.user_id and e.occurred_at=s.completed_at and e.event_key like 'feat:%')) as fresh_events,
 count(*) filter(where exists(select 1 from bar_achievement_events current_event
   join bar_achievement_events previous_event on previous_event.user_id=current_event.user_id
   and substring(previous_event.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})')=
       substring(current_event.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})')
   join user_achievement_stages previous_stage on previous_stage.user_id=s.user_id
     and previous_stage.achievement_id=s.achievement_id and previous_stage.stage_number=s.stage_number-1
     and previous_stage.completed_at=previous_event.occurred_at
   where current_event.user_id=s.user_id and current_event.occurred_at=s.completed_at
     and current_event.event_key like 'feat:%' and previous_event.event_key like 'feat:%')) as same_game_as_previous
from user_achievement_stages s
where s.achievement_id in ('bar-11-character','bar-23-character','bar-33-character','bar-56-character','bar-40-character')
 and s.completed_at is not null
group by s.achievement_id,s.stage_number order by s.achievement_id,s.stage_number;
select 'snapshot_ledger_disagreement',count(*) from user_achievement_stages s
where s.claimed_at is not null and s.achievement_id in ('duel-sniper-arsenal','duel-marathon-4-tempo',
 'duel-rhythm-wave','duel-rhythm-recovery','bar-11-character','bar-23-character','bar-33-character','bar-56-character','bar-40-character')
and not exists(select 1 from currency_ledger l where l.user_id=s.user_id and l.reason='achievement_reward'
 and l.metadata->>'achievement_id'=s.achievement_id and (l.metadata->>'stage_number')::int=s.stage_number
 and l.available_delta=coalesce((s.reward_snapshot->>'currency')::int,0)
 and coalesce((l.metadata->>'stars')::int,0)=coalesce((s.reward_snapshot->>'stars')::int,0)
 and coalesce((l.metadata->>'experience')::int,0)=coalesce((s.reward_snapshot->>'experience')::int,0));

-- Counts by game only: never emit player IDs or match IDs.
with affected as (
 select distinct user_id,achievement_id from user_achievement_stages
 where stage_number>1 and completed_at=opened_at
   and achievement_id ~ '^bar-(3|9|11|56|15|17|23|33|38|40)-'
), first_stage as (
 select a.*,s.claimed_at,s.completed_at from affected a join user_achievement_stages s
 on s.user_id=a.user_id and s.achievement_id=a.achievement_id and s.stage_number=1
), later as (
 select s.achievement_id,coalesce(m.kind,case when maria.id is not null then 'durak' else 'unknown' end) as game,
 substring(e.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})') as source,
 coalesce(m.ended_at,maria.ended_at) is not null as finished
 from first_stage s join bar_achievement_events e on e.user_id=s.user_id and e.occurred_at>s.claimed_at
 left join bar_game_matches m on m.id::text=substring(e.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})')
 left join bar_maria_matches maria on maria.id::text=substring(e.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})')
 where (e.event_key like 'feat:%' or e.event_key like 'result:%')
 and not exists(select 1 from bar_achievement_events original where original.user_id=s.user_id
   and original.occurred_at=s.completed_at
   and substring(original.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})')=
     substring(e.event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})'))
) select 'later_bar_games',achievement_id,game,finished,count(distinct source)
 from later group by achievement_id,game,finished order by achievement_id,game,finished;
commit;
