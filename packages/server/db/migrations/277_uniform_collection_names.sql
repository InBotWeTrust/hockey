-- Approved display names; product IDs preserve purchases and selections.
update cosmetic_product as product
   set data = jsonb_set(product.data, '{title}', to_jsonb(names.title))
  from (values
    ('uniform-start', 'Кобальт'),
    ('uniform-red-line', 'Кармин'),
    ('uniform-forest', 'Малахит'),
    ('uniform-graphite', 'Карбон'),
    ('uniform-amber', 'Охра'),
    ('uniform-polar', 'Фарфор'),
    ('uniform-retro-1960', 'Легенда 70-х'),
    ('uniform-tide', 'Аквамарин'),
    ('uniform-flame', 'Раскалённая медь'),
    ('uniform-diagonal', 'Косая лента'),
    ('uniform-retro-1980', 'Классика 80-х'),
    ('uniform-impulse', 'Сапфир и золото'),
    ('uniform-aurora', 'Морозный узор'),
    ('uniform-white-gold', 'Слоновая кость'),
    ('uniform-obsidian', 'Чёрный гранат')
  ) as names(id, title)
 where product.id = names.id and product.kind = 'uniform';
