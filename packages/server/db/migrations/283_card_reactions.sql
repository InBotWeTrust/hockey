-- Shared, bounded reaction state for all Durak table formats. Game state/revisions are independent.
create table bar_card_reactions (
  kind text not null check (kind in ('online','maria','room')),
  match_id uuid not null,
  state jsonb not null,
  primary key (kind,match_id)
);
create table bar_card_reaction_receipts (
  kind text not null,
  match_id uuid not null,
  request_id uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  emoji text not null,
  primary key (kind,match_id,request_id),
  foreign key (kind,match_id) references bar_card_reactions(kind,match_id) on delete cascade
);
