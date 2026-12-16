create table new_year_cup_attempt (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  level smallint not null check (level between 1 and 3),
  play_day date not null,
  started_at timestamptz not null default now(),
  won_at timestamptz,
  first_clear boolean not null default false,
  shots integer[],
  unique(user_id,request_id),
  check (not first_clear or won_at is not null)
);
create index new_year_cup_daily on new_year_cup_attempt(user_id,play_day);
create unique index new_year_cup_first on new_year_cup_attempt(user_id,level) where first_clear;

insert into arena_theme(slug,title,artwork_url,thumbnail_url)
values ('ustyug-2027','Великий Устюг','/new-year/arena-v3.webp','/new-year/arena-v3.webp');

alter table user_arena_unlock
  drop constraint user_arena_unlock_source_type_check,
  alter column source_bonus_game_id drop not null,
  alter column source_completion_id drop not null,
  add constraint user_arena_unlock_source_type_check check (
    (source_type in ('shop','bonus_game') and source_bonus_game_id is not null and source_completion_id is not null)
    or (source_type='new_year_2027' and source_bonus_game_id is null and source_completion_id is null)
  );
