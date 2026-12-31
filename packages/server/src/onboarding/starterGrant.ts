import type { PoolClient } from 'pg';
import { createCareerGoalie } from '../progression/career.js';
import { AppError } from '../plugins/errors.js';

const slots = ['stick', 'skates', 'nutrition', 'goalie_skates', 'goalie_protection'] as const;
type Slot = (typeof slots)[number];
export type StarterItems = Record<Slot, number>;

export function starterSet(items: StarterItems, pending: boolean) {
  return { pending, items: slots.map((kind) => ({ kind, charges: items[kind] })) };
}

/** Called inside the completion transaction while the user's row is locked. */
export async function grantAmateurStarterSet(
  client: PoolClient,
  userId: string,
  runId: string,
): Promise<void> {
  const receipt = await client.query(
    `insert into amateur_onboarding_starter_grant (user_id, run_id, granted_at)
     values ($1, $2, now()) on conflict (user_id) do nothing returning user_id`,
    [userId, runId],
  );
  if (receipt.rowCount === 0) return;

  const rules = (
    await client.query<{ starter_items: StarterItems; goals: number }>(
      `select r.starter_items,u.daily_goals_total as goals from amateur_career c
     join amateur_career_rules r using(version) join users u on u.id=c.user_id
     where c.user_id=$1 for update of c`,
      [userId],
    )
  ).rows[0];
  if (rules && rules.goals < 100)
    throw new AppError('amateur_level_required', 'Нужно забить 100 голов в ежедневной игре', 403);
  const kinds = rules ? slots : slots.slice(0, 3);
  const items = await client.query<{
    id: string;
    item_kind: Slot;
    charges_per_purchase: number;
    resource_unit: string;
  }>(
    `select id, item_kind, charges_per_purchase, resource_unit from admin_inventory_items
      where deleted_at is null and rarity = $1 and item_kind = any($2::text[])
      order by item_kind for share`,
    [rules ? 'common' : 'rare', kinds],
  );
  const units: Record<Slot, string> = {
    stick: 'shot',
    skates: 'distance',
    nutrition: 'energy_ms',
    goalie_skates: 'distance',
    goalie_protection: 'shot',
  };
  if (
    items.rows.length !== kinds.length ||
    new Set(items.rows.map((item) => item.item_kind)).size !== kinds.length ||
    items.rows.some(
      (item) =>
        item.charges_per_purchase <= 0 ||
        (rules &&
          (units[item.item_kind] !== item.resource_unit ||
            !Number.isSafeInteger(rules.starter_items[item.item_kind]) ||
            rules.starter_items[item.item_kind] <= 0)),
    )
  ) {
    throw new AppError(
      'starter_set_unavailable',
      'Стартовый набор пока недоступен. Попробуйте позже.',
      409,
    );
  }
  if (rules) {
    await createCareerGoalie(client, userId);
    await client.query(
      `insert into user_achievements(user_id,achievement_id,completed_at,claimed_at,completion_context)
      values($1,'amateur-ticket',now(),now(),$2)
      on conflict (user_id,achievement_id) do update set claimed_at=coalesce(user_achievements.claimed_at,now()),
        completion_context=excluded.completion_context`,
      [userId, { source: 'amateur_onboarding', runId, items: rules.starter_items }],
    );
  }

  const grants: Array<{ itemId: string; instanceId: string; charges: number }> = [];
  for (const item of items.rows) {
    const charges = rules ? rules.starter_items[item.item_kind] : item.charges_per_purchase;
    const instance = await client.query<{ id: string }>(
      `insert into user_inventory_instance (user_id, inventory_item_id, charges_available, resource_capacity)
       values ($1, $2, $3, $3) returning id`,
      [userId, item.id, charges],
    );
    await client.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available, charges_reserved)
       select $1, $2, coalesce(sum(charges_available), 0), coalesce(sum(charges_reserved), 0)
         from user_inventory_instance where user_id = $1 and inventory_item_id = $2
       on conflict (user_id, inventory_item_id) do update
         set charges_available = excluded.charges_available,
             charges_reserved = excluded.charges_reserved, updated_at = now()`,
      [userId, item.id],
    );
    grants.push({ itemId: item.id, instanceId: instance.rows[0]!.id, charges });
  }
  await client.query(
    'update amateur_onboarding_starter_grant set items = $2::jsonb where user_id = $1',
    [userId, JSON.stringify(grants)],
  );
}
