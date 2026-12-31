-- pg_restore loads rows with an empty search_path. CHECK functions call
-- other validators in public, even when invoked via a qualified table name.
alter function public.duel_reward_rules_valid(jsonb)
  set search_path = pg_catalog, public, pg_temp;
alter function public.duel_reward_storage_valid(jsonb, numeric, numeric, numeric, numeric, numeric)
  set search_path = pg_catalog, public, pg_temp;
