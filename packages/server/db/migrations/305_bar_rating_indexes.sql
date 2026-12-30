-- hockey:migration-mode non-transactional
create index concurrently if not exists bar_rating_games_end on bar_game_matches(kind,ended_at) where player_b is not null and ended_at is not null;
-- hockey:migration-statement
create index concurrently if not exists bar_rating_cards_end on bar_card_matches(ended_at) where ended_at is not null;
-- hockey:migration-statement
create index concurrently if not exists bar_rating_rooms_end on bar_card_rooms(ended_at) where ended_at is not null;
