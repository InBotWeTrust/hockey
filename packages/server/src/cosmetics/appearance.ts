import type { Queryable } from '../arenas/types.js';

/** Public selected appearance only; never expose another participant's inventory. */
export async function selectedUniformSprites(
  db: Queryable,
  userIds: string[],
): Promise<Map<string, Record<string, string>>> {
  const { rows } = await db.query<{ user_id: string; sprites: Record<string, string> }>(
    `select u.id as user_id, p.data->'sprites' as sprites
       from users u
       join user_cosmetic_ownership o
         on o.user_id = u.id and o.product_id = u.uniform_product_id
       join cosmetic_product p on p.id = o.product_id and p.kind = 'uniform'
      where u.id = any($1::uuid[])`,
    [userIds],
  );
  return new Map(rows.map(row => [row.user_id, row.sprites ?? {}]));
}
