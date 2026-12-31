-- Only the versioned career shop exposes goalie products.
insert into admin_inventory_items(title,description,item_kind,rarity,charges_per_purchase,resource_unit,currency_price)
values
 ('Коньки вратаря Плюс','Улучшенные коньки вратаря','goalie_skates','rare',9000,'distance',5290),
 ('Коньки вратаря Макс','Элитные коньки вратаря','goalie_skates','legendary',12000,'distance',11990),
 ('Защита вратаря Плюс','Улучшенная защита вратаря','goalie_protection','rare',2700,'shot',7350),
 ('Защита вратаря Макс','Элитная защита вратаря','goalie_protection','legendary',3200,'shot',15500);
