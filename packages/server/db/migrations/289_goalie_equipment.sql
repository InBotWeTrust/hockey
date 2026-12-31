alter table user_equipment
  add column equipped_goalie_skates_instance_id uuid references user_inventory_instance(id) on delete set null,
  add column equipped_goalie_protection_instance_id uuid references user_inventory_instance(id) on delete set null;

-- A gifted instance may contain more than a standard purchase of the same SKU.
alter table user_inventory_instance
  add column resource_capacity integer check (resource_capacity > 0);

update user_inventory_instance i
   set resource_capacity = g.charges
  from amateur_onboarding_starter_grant receipt
  join amateur_career c using (user_id)
  cross join lateral jsonb_to_recordset(receipt.items) as g("instanceId" uuid, charges integer)
 where i.user_id = receipt.user_id and i.id = g."instanceId" and g.charges > 0;
