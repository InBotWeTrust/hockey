-- Tournament skater gear is confirmed separately each period.
alter table amateur_duel_participant add column tournament_keeper jsonb;
