create table career_economy_revision(
  id serial primary key,
  author uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  config jsonb not null,
  checked_at timestamptz,
  checked_by uuid references users(id) on delete set null,
  report jsonb,
  published_at timestamptz,
  published_by uuid references users(id) on delete set null,
  effective_month text,
  fund_version integer unique references duel_fund_version,
  check(published_at is null or (checked_at is not null and effective_month is not null and fund_version is not null))
);
create table tournament_cost_approval(
  revision integer primary key references career_economy_revision,
  approved_at timestamptz not null default now(),
  approved_by uuid references users(id) on delete set null,
  snapshot jsonb not null
);
