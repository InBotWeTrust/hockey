create table keeper_practice (
 id uuid primary key,
 user_id uuid not null references users(id) on delete cascade,
 day_date date not null,
 request_id uuid not null,
 seed text not null,
 version integer not null,
 plan jsonb not null,
 wear jsonb not null,
 started_at timestamptz not null,
 ended_at timestamptz,
 receipt jsonb,
 unique(user_id,request_id),
 check ((ended_at is null)=(receipt is null))
);
create index keeper_practice_history on keeper_practice(user_id,ended_at desc);
create unique index keeper_practice_current on keeper_practice(user_id) where ended_at is null;
