-- Keep one pending replay per athlete. Completed sessions live in the career ledger.
create table career_gym_attempt (
 user_id uuid primary key references amateur_career(user_id) on delete cascade,
 id uuid not null,
 started_at timestamptz not null,
 attempt jsonb not null
);
create index career_gym_history on amateur_career_event(user_id, occurred_at desc) where source='gym';
