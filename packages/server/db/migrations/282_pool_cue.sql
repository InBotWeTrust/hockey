create table bar_pool_cue_accounts (
  user_id uuid primary key references users(id) on delete cascade,
  selected text not null default 'standard' check (selected in ('standard','carbon')),
  remaining_shots integer not null default 0 check (remaining_shots >= 0),
  check (selected = 'standard' or remaining_shots > 0)
);

-- Catalog activation runs in the new HTTP server, after the old server stops.
-- This avoids exposing an unknown product kind during rolling deployment.
