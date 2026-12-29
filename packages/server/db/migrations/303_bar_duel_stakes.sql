alter table bar_game_invites add column if not exists stars integer not null default 0 check(stars >= 0);
alter table bar_card_invites add column if not exists stars integer not null default 0 check(stars >= 0);
alter table bar_game_invites add column if not exists counter_to uuid unique;
alter table bar_card_invites add column if not exists counter_to uuid unique;

create table if not exists bar_duel_stakes (
  match_id uuid primary key,
  kind text not null,
  player_a uuid not null references users(id),
  player_b uuid not null references users(id),
  amount integer not null check(amount > 0),
  funded_at timestamptz not null,
  settled_at timestamptz,
  winner uuid references users(id),
  check (player_a <> player_b),
  check (winner is null or (winner in (player_a,player_b) and settled_at is not null))
);
create index if not exists bar_duel_history on bar_duel_stakes(player_a,player_b,kind) where settled_at is not null;

alter table currency_ledger
  drop constraint if exists currency_ledger_reason_check,
  add constraint currency_ledger_reason_check
    check (reason in (
      'admin_adjustment', 'purchase', 'duel_stake_hold', 'duel_entry_fee',
      'duel_stake_refund', 'duel_stake_payout', 'duel_stake_burn', 'duel_reward',
      'inventory_purchase', 'weekly_challenge_reward', 'bonus_game_reward',
      'tournament_entry_fee', 'tournament_entry_refund', 'tournament_reward',
      'achievement_reward', 'recovery_kit_use', 'monthly_duel_rating_reward',
      'referral_reward', 'duel_fight_reward',
      'bar_ochko_stake', 'bar_ochko_payout', 'bar_ochko_refund', 'bar_purchase',
      'daily_completion_reward', 'training_completion_reward',
      'bar_duel_stake', 'bar_duel_payout', 'bar_duel_refund'
    ));
