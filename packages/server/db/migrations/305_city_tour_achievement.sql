insert into achievements (id, photo_url, title, description, requirement, category, availability,
                          reward_currency, reward_stars, reward_experience, reward_tokens, sort_order)
values ('city-tour', '/achievements/city-tour.webp?v=20261231', 'Знакомство с городом',
        'От дворового катка до Арены Ультимейт. Теперь ты знаешь весь город!',
        'Посмотри подсказки у всех 13 мест на карте. Нажми «Знакомство», чтобы подсветить оставшиеся.',
        'career', 'active', 0, 1, 0, 0, (select max(sort_order)+10 from achievements));

-- Complete with the last distinct view, including concurrent views from older clients.
create function complete_city_tour() returns trigger language plpgsql as $$
begin
  if new.viewed @> array['yard','locker','shop','tasks','chat','bank','stadium','gym','bar','fame','bonus','pro','profile'] then
    new.completed_at := coalesce(new.completed_at, new.updated_at);
    insert into user_achievements(user_id,achievement_id,completed_at,completion_context)
    values (new.user_id,'city-tour',new.completed_at,'{"source":"city_tour"}')
    on conflict (user_id,achievement_id) do nothing;
  end if;
  return new;
end;
$$;
create trigger complete_city_tour before insert or update of viewed on user_city_tour
for each row execute function complete_city_tour();

-- Replay existing full tours without claiming the reward or resetting any visits.
update user_city_tour set viewed=viewed where cardinality(viewed)>=13;
