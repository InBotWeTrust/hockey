-- Null pins a legacy session to its original shot resolver. Zero is a real rating.
alter table day_pool add column aim double precision check (aim between 0 and 100);
alter table amateur_duel_participant add column aim double precision check (aim between 0 and 100);
-- Standalone classic tournaments already persist their own immutable rules_snapshot.
