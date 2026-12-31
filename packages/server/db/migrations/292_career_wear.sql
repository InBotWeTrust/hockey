alter table user_inventory_instance add column career_debt numeric(9,8) not null default 0
  check (career_debt >= 0 and career_debt < 1);
alter table amateur_career add column last_wear jsonb;
alter table training_session add column career_resumed_at timestamptz;
alter table day_pool add column career_plan jsonb;
alter table amateur_duel_period_log add column career_movement_ms integer check (career_movement_ms >= 0);
