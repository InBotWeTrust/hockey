-- Skating excludes both the result pause and the shooter's puck flight.
alter table amateur_duel_period_log add column career_skating_ms double precision
  check (career_skating_ms >= 0);

-- One row per perspective. A null opponent denotes the public profile.
create table amateur_duel_comparison (
  user_id uuid not null references users(id) on delete cascade,
  opponent_id uuid references users(id) on delete cascade,
  played integer not null,
  wins integer not null,
  draws integer not null,
  goals bigint not null,
  shots bigint not null,
  saves bigint not null,
  active_ms bigint not null,
  recent text[] not null,
  unique nulls not distinct (user_id, opponent_id)
);

create view amateur_duel_results as
select m.id, m.settled_at, m.created_at, p.user_id,
       case when m.challenger_user_id=p.user_id then m.opponent_user_id else m.challenger_user_id end as opponent_id,
       case when m.outcome='draw' then 'draw' when m.winner_user_id=p.user_id then 'win' else 'loss' end as result,
       p.goals, p.shots_taken, p.active_duration_ms,
       (select count(*) from shot_session s
         where s.mode='amateur_duel' and s.amateur_duel_match_id=m.id
           and s.user_id<>p.user_id and s.server_result='save') as saves
  from amateur_duel_match m join amateur_duel_participant p on p.match_id=m.id
 where m.status='settled' and m.source<>'tournament';

create function record_amateur_duel_result() returns trigger language plpgsql as $$
begin
  insert into amateur_duel_comparison as c
  select r.user_id, pair.opponent_id, 1, (result='win')::int, (result='draw')::int,
         goals, shots_taken, saves, active_duration_ms, array[result]
    from amateur_duel_results r
    cross join lateral (values (null::uuid), (r.opponent_id)) pair(opponent_id)
   where r.id=new.id
   order by r.user_id, pair.opponent_id
  on conflict (user_id, opponent_id) do update set
    played=c.played+1, wins=c.wins+excluded.wins, draws=c.draws+excluded.draws,
    goals=c.goals+excluded.goals, shots=c.shots+excluded.shots, saves=c.saves+excluded.saves,
    active_ms=c.active_ms+excluded.active_ms, recent=(excluded.recent || c.recent)[1:10];
  return new;
end $$;

create trigger amateur_duel_comparison_settled after update of status on amateur_duel_match
  for each row when (new.status='settled' and old.status<>'settled' and new.source<>'tournament')
  execute function record_amateur_duel_result();

insert into amateur_duel_comparison
select user_id, opponent_id, count(*), count(*) filter (where result='win'), count(*) filter (where result='draw'),
       sum(goals), sum(shots_taken), sum(saves), sum(active_duration_ms),
       (array_agg(result order by settled_at desc, created_at desc, id desc))[1:10]
  from amateur_duel_results
 group by grouping sets ((user_id,opponent_id),(user_id));
