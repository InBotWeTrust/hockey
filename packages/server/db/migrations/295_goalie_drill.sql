create table goalie_drill (
  user_id uuid not null references amateur_career(user_id) on delete cascade,
  day_date date not null,
  started_at timestamptz not null,
  run jsonb not null,
  primary key(user_id, day_date)
);
