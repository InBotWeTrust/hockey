-- A fresh rink entry keeps the daily quota and prior progress.
alter table training_session add column career_plan jsonb;
