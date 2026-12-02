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
commit;
