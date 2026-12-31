-- Private selection, deliberately separate from the public duel loadout.
alter table amateur_duel_participant add column career_plan jsonb;
