-- Only award months from launch onward. Older results remain available for viewing.
create table bar_rating_calendar (
  singleton boolean primary key default true check(singleton),
  next_month date not null
);
insert into bar_rating_calendar(next_month)
values (date_trunc('month',now() at time zone 'Europe/Moscow')::date);

create table bar_rating_results (
  season date not null,
  scope text not null,
  user_id uuid not null references users(id) on delete cascade,
  place integer not null,
  matches_played integer not null,
  wins integer not null,
  losses integer not null,
  draws integer not null,
  points integer not null,
  stars integer not null,
  experience integer not null,
  primary key(season,scope,user_id),
  unique(season,scope,place)
);
create view bar_rating_entries as
with games as (
  select kind as scope, id, ended_at, player_a, player_b, data#>>'{runtime,game,winner}' as winner
  from bar_game_matches
  where ended_at is not null and player_b is not null and character is null
    and data#>>'{ready,cancelled}' is distinct from 'true'
    and data#>>'{runtime,reason}' is distinct from 'technical'
  union all
  select 'cards', id, ended_at, player_a, player_b, state->>'result'
  from bar_card_matches
  where ended_at is not null and state#>>'{readiness,cancelled}' is distinct from 'true'
)
select scope, id::text as match_key, ended_at, p.user_id,
  case when winner='draw' then 1 when winner=p.seat then 3 else 0 end as points
from games cross join lateral (values(player_a,'0'),(player_b,'1')) p(user_id,seat)
where winner in ('0','1','draw')
union all
select 'cards', 'room:'||id, ended_at, seat::uuid,
  case when not exists (select from jsonb_array_elements_text(data#>'{game,status}') s where s<>'won') then 1
       when data#>>array['game','status',(pos-1)::text]='won' then 3 else 0 end
from bar_card_rooms cross join lateral jsonb_array_elements_text(data->'seats') with ordinality as players(seat,pos)
where ended_at is not null and data#>>'{game,phase}'='ended'
  and jsonb_array_length(data->'seats') >= 2
  and not exists (select from jsonb_array_elements_text(data->'seats') s where s like 'bot:%');
