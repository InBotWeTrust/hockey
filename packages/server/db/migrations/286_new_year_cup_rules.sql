-- Existing attempts must keep the original pass-through snow pile.
alter table new_year_cup_attempt
  add column rules_version smallint not null default 1;
