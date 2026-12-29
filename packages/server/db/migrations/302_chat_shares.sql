create table chat_share_receipts (
  sender_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  request jsonb not null,
  sent integer not null,
  created_at timestamptz not null default now(),
  primary key(sender_id,request_id)
);
