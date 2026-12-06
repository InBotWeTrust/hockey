-- Locker-room covers lead each uniform gallery; original ice layouts stay second.
update cosmetic_product
   set data = jsonb_set(
     jsonb_set(data, '{cover}', to_jsonb(replace(data->>'cover', '/cover.webp', '/locker.webp'))),
     '{images}',
     jsonb_build_array(
       jsonb_build_object('src', replace(data->>'cover', '/cover.webp', '/locker.webp'), 'label', 'В раздевалке'),
       jsonb_build_object('src', data->'images'->0->>'src', 'label', 'Раскладка на льду')
     ) || ((data->'images') - 0)
   )
 where kind = 'uniform' and data->>'cover' like '%/cover.webp';
