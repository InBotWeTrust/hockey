-- Applying the schema never pays a user or changes the live bar catalogue.
alter table user_achievements add column reward_snapshot jsonb;

create function achievement_amounts(coins integer, stars integer, experience integer, tokens integer)
returns jsonb language sql immutable strict as $$
 select jsonb_build_object('currency',coins,'stars',stars,'experience',experience,'tokens',tokens)
$$;

-- No earlier price history exists for pending rows. Freeze the last published values.
update user_achievements u set reward_snapshot =
  achievement_amounts(a.reward_currency,a.reward_stars,a.reward_experience,a.reward_tokens)
from achievements a where a.id=u.achievement_id and u.claimed_at is null;

update user_achievement_stages u set reward_snapshot =
  achievement_amounts(s.reward_currency,s.reward_stars,s.reward_experience,s.reward_tokens)
from achievement_stages s where (s.achievement_id,s.stage_number)=(u.achievement_id,u.stage_number)
  and u.completed_at is not null and u.claimed_at is null and u.reward_snapshot is null;

-- Includes completions written by game triggers and cumulative stage advancement.
create function freeze_achievement_amounts() returns trigger language plpgsql as $$
begin
  if tg_table_name='user_achievements' and new.achievement_id='amateur-ticket'
     and new.claimed_at is not null and new.completion_context->>'source'='amateur_onboarding' then
    new.reward_snapshot := achievement_amounts(0,0,0,0);
  elsif new.completed_at is null then
    new.reward_snapshot := null;
  elsif tg_op='UPDATE' and old.completed_at is not null then
    new.reward_snapshot := old.reward_snapshot;
  elsif new.claimed_at is null then
    if tg_table_name='user_achievement_stages' then
      select achievement_amounts(reward_currency,reward_stars,reward_experience,reward_tokens)
        into strict new.reward_snapshot from achievement_stages
        where achievement_id=new.achievement_id and stage_number=new.stage_number;
    else
      select achievement_amounts(reward_currency,reward_stars,reward_experience,reward_tokens)
        into strict new.reward_snapshot from achievements where id=new.achievement_id;
    end if;
  end if;
  return new;
end $$;

create trigger freeze_single_reward before insert or update of completed_at, claimed_at on user_achievements
  for each row execute function freeze_achievement_amounts();
create trigger freeze_stage_reward before insert or update of completed_at on user_achievement_stages
  for each row execute function freeze_achievement_amounts();

-- The existing deferred feed writer already uses snapshots for tiered tasks.
create function single_reward_activity() returns trigger language plpgsql as $$
declare amount jsonb;
begin
  select reward_snapshot into amount from user_achievements
    where user_id=split_part(new.source_key,':',2)::uuid
      and achievement_id=new.data#>>'{achievement,id}';
  if amount is not null then
    new.data := jsonb_set(new.data,'{achievement}',(new.data->'achievement') || jsonb_build_object(
      'rewardCurrency',amount->'currency','rewardStars',amount->'stars',
      'rewardExperience',amount->'experience','rewardTokens',amount->'tokens'));
  end if;
  return new;
end $$;
create trigger single_reward_activity before insert on social_activity for each row
  when (new.kind='achievement' and new.source_key like 'achievement:%:single')
  execute function single_reward_activity();

-- A single committed receipt makes catalogue activation safe to retry.
create table career_achievement_transition (
  version smallint primary key check (version=1),
  activated_at timestamptz not null default now(),
  report jsonb not null
);
