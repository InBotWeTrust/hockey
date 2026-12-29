-- hockey:migration-mode non-transactional
-- Keep match writes available while indexing completed pairs.
create index concurrently if not exists bar_game_finished_pair
  on bar_game_matches(player_a, kind, player_b, character) where ended_at is not null;
-- hockey:migration-statement
create index concurrently if not exists bar_card_finished_pair
  on bar_card_matches(player_a, player_b) where ended_at is not null;
-- hockey:migration-statement
create index concurrently if not exists bar_room_finished_seats
  on bar_card_rooms using gin ((data->'seats')) where ended_at is not null;
