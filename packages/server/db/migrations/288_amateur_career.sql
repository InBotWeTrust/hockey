-- New registrations only. Enabling the cohort is a separate release decision.
create table amateur_career_rules (
  version smallint primary key check (version = 1),
  enabled boolean not null default false,
  starter_items jsonb not null check (jsonb_typeof(starter_items) = 'object')
);

insert into amateur_career_rules(version, starter_items) values
  (1, '{"stick":1800,"skates":7200,"nutrition":7200000,"goalie_skates":6000,"goalie_protection":2400}');

create table amateur_career (
  user_id uuid primary key references users(id) on delete cascade,
  version smallint not null references amateur_career_rules(version),
  player jsonb,
  goalie_id uuid unique,
  goalie jsonb,
  replacement_rules jsonb not null default '{}',
  nutrition_for text not null default 'both' check (nutrition_for in ('none','player','goalie','both')),
  check ((goalie_id is null) = (goalie is null)),
  check (jsonb_typeof(replacement_rules) = 'object')
);

create function enroll_amateur_career() returns trigger language plpgsql as $$
begin
  insert into amateur_career(user_id, version)
    select new.id, version from amateur_career_rules
    where enabled and version=1;
  return new;
end $$;

create trigger enroll_amateur_career after insert on users
  for each row execute function enroll_amateur_career();

-- One receipt covers both participants on this user's side of the session.
create table amateur_career_event (
  user_id uuid not null references amateur_career(user_id) on delete cascade,
  source text not null,
  attempt_id text not null check (length(attempt_id) between 1 and 128),
  version smallint not null references amateur_career_rules(version),
  occurred_at timestamptz not null,
  activity jsonb not null,
  result jsonb not null,
  primary key(user_id, source, attempt_id)
);

alter table admin_inventory_items drop constraint admin_inventory_items_item_kind_check;
alter table admin_inventory_items add constraint admin_inventory_items_item_kind_check
  check (item_kind in ('bundle','stick','skates','nutrition','consumable','recovery','goalie_skates','goalie_protection'));

-- The current shop only sells skater equipment. These slots are gift-only for now.
insert into admin_inventory_items(title,description,item_kind,rarity,charges_per_purchase,resource_unit,currency_price)
values
  ('Коньки вратаря','Обычные коньки вратаря','goalie_skates','common',6000,'distance',3490),
  ('Защита вратаря','Щитки, ловушка и клюшка с общим ресурсом','goalie_protection','common',2400,'shot',6000);
