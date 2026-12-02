-- Immutable evidence and one receipt per explicitly reviewed correction operation.
create table achievement_stage_reconciliation (
  run_id text primary key,
  manifest_hash text not null,
  backup_marker text not null,
  backup jsonb not null,
  report jsonb not null,
  applied_at timestamptz not null default now()
);
