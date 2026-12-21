-- Opt in by publishing a version for the next Moscow month. No retroactive changes.
create table duel_fund_version(
  version serial primary key,
  effective_month text not null check(effective_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  rules jsonb not null check(jsonb_typeof(rules)='object'),
  created_at timestamptz not null default now()
);
create table duel_fund_month(
  season_key text primary key check(season_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  version integer not null references duel_fund_version,
  rules jsonb not null
);
