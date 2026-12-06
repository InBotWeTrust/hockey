import type { PoolClient } from 'pg';
import { AppError } from '../plugins/errors.js';
import { resolveAmateurAccess, assertFullAmateurAccess } from '../profile/amateurAccess.js';
import { getGameSettings } from '../duel/gameSettings.js';
import { resolveEffectiveArena, selectHomeArena } from '../arenas/service.js';
import type { Queryable } from '../arenas/types.js';

export type CosmeticKind = 'uniform' | 'arena';
interface ProductData {
  id: string;
  kind: CosmeticKind;
  title: string;
  description: string;
  coins: number;
  cover: string;
  images: Array<{ src: string; label: string }>;
  sprites: Record<string, string>;
}
interface ProductRow {
  id: string;
  kind: CosmeticKind;
  data: ProductData;
  bonus_game_id: string | null;
  arena_theme_id: string | null;
  owned: boolean;
  completion_id: string | null;
}
export async function listCosmetics(db: Queryable, userId: string) {
  const products = await db.query<ProductRow>(
    `select p.*, (o.product_id is not null) as owned,c.id as completion_id
   from cosmetic_product p left join user_cosmetic_ownership o on o.product_id=p.id and o.user_id=$1
   left join user_bonus_game_completion c on c.bonus_game_id=p.bonus_game_id and c.user_id=$1
   order by (p.data->>'coins')::int,p.id`,
    [userId],
  );
  const access = await resolveAmateurAccess(db, userId);
  const settings = await getGameSettings(db);
  const user = await db.query<{ uniform_product_id: string | null; xp: number }>(
    `select uniform_product_id,xp from users where id=$1`,
    [userId],
  );
  const arena = await resolveEffectiveArena(db, userId);
  const account = await db.query<{ balance: number }>(
    `select balance from user_currency_account where user_id=$1`,
    [userId],
  );
  return {
    products: products.rows.map((p) => ({
      ...p.data,
      starPrice: Math.ceil(p.data.coins / settings.amateur.starInventoryPriceDivisor),
      owned: p.owned,
      available: access.hasFullAccess && (p.kind === 'uniform' || p.completion_id !== null),
      lockedReason: !access.hasFullAccess
        ? 'amateur_required'
        : p.kind === 'arena' && p.completion_id === null
          ? 'city_required'
          : null,
    })),
    selectedUniformId: user.rows[0]?.uniform_product_id ?? null,
    selectedArenaId: products.rows.find((p) => p.arena_theme_id === arena.id)?.id ?? null,
    balances: {
      coins: Number(account.rows[0]?.balance ?? 0),
      stars: Number(user.rows[0]?.xp ?? 0),
    },
    amateur: access.hasFullAccess,
  };
}
export async function purchaseCosmetic(
  client: PoolClient,
  userId: string,
  input: {
    product_id: string;
    currency: 'coins' | 'stars';
    expected_price: number;
    request_key: string;
  },
) {
  await client.query('select id from users where id=$1 for update', [userId]);
  await assertFullAmateurAccess(client, userId);
  const prior = await client.query<{ product_id: string; currency: string }>(
    'select product_id,currency from cosmetic_purchase_request where user_id=$1 and request_key=$2',
    [userId, input.request_key],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].product_id !== input.product_id || prior.rows[0].currency !== input.currency)
      throw new AppError('conflict', 'Запрос покупки уже использован для другого товара.', 409);
    return listCosmetics(client, userId);
  }
  const result = await client.query<ProductRow>(
    `select p.*, (o.product_id is not null) as owned,c.id as completion_id from cosmetic_product p
 left join user_cosmetic_ownership o on o.product_id=p.id and o.user_id=$1
 left join user_bonus_game_completion c on c.bonus_game_id=p.bonus_game_id and c.user_id=$1 where p.id=$2`,
    [userId, input.product_id],
  );
  const product = result.rows[0];
  if (!product) throw new AppError('not_found', 'Товар не найден.', 404);
  if (product.owned) return listCosmetics(client, userId);
  if (product.kind === 'arena' && product.completion_id === null)
    throw new AppError('city_required', 'Сначала пройдите этот город в бонусной игре.', 403);
  const settings = await getGameSettings(client);
  const price =
    input.currency === 'coins'
      ? product.data.coins
      : Math.ceil(product.data.coins / settings.amateur.starInventoryPriceDivisor);
  if (input.expected_price !== price)
    throw new AppError('cosmetic_price_changed', 'Цена изменилась. Обновите магазин.', 409);
  await client.query(
    'insert into user_currency_account(user_id) values($1) on conflict(user_id) do nothing',
    [userId],
  );
  if (input.currency === 'coins') {
    const debit = await client.query(
      'update user_currency_account set balance=balance-$2,updated_at=now() where user_id=$1 and balance>=$2 returning balance',
      [userId, price],
    );
    if (debit.rowCount === 0)
      throw new AppError('cosmetic_insufficient_coins', 'Недостаточно монет.', 409);
  } else {
    const debit = await client.query(
      'update users set xp=xp-$2 where id=$1 and xp>=$2 returning xp',
      [userId, price],
    );
    if (debit.rowCount === 0)
      throw new AppError('cosmetic_insufficient_stars', 'Недостаточно звёзд.', 409);
  }
  await client.query('insert into user_cosmetic_ownership(user_id,product_id) values($1,$2)', [
    userId,
    product.id,
  ]);
  if (product.kind === 'arena')
    await client.query(
      `insert into user_arena_unlock(user_id,arena_theme_id,source_type,source_bonus_game_id,source_completion_id) values($1,$2,'shop',$3,$4) on conflict(user_id,arena_theme_id) do nothing`,
      [userId, product.arena_theme_id, product.bonus_game_id, product.completion_id],
    );
  const account = await client.query<{ balance: number; reserved_balance: number }>(
    'select balance,reserved_balance from user_currency_account where user_id=$1',
    [userId],
  );
  await client.query(
    `insert into currency_ledger(user_id,reason,available_delta,reserved_delta,balance_after,reserved_after,metadata) values($1,'inventory_purchase',$2,0,$3,$4,$5)`,
    [
      userId,
      input.currency === 'coins' ? -price : 0,
      account.rows[0]!.balance,
      account.rows[0]!.reserved_balance,
      JSON.stringify({
        title: product.data.title,
        item_kind: product.kind,
        cosmetic_product_id: product.id,
        payment_currency: input.currency,
        ...(input.currency === 'stars' ? { stars: -price } : {}),
      }),
    ],
  );
  await client.query(
    'insert into cosmetic_purchase_request(user_id,request_key,product_id,currency) values($1,$2,$3,$4)',
    [userId, input.request_key, product.id, input.currency],
  );
  return listCosmetics(client, userId);
}
export async function selectCosmetic(
  client: PoolClient,
  userId: string,
  input: { kind: CosmeticKind; product_id: string | null },
) {
  await client.query('select id from users where id=$1 for update', [userId]);
  if (input.product_id === null) {
    if (input.kind === 'uniform')
      await client.query('update users set uniform_product_id=null where id=$1', [userId]);
    else await selectHomeArena(client, userId, null);
  } else {
    await assertFullAmateurAccess(client, userId);
    const owned = await client.query<{ kind: CosmeticKind; arena_theme_id: string | null }>(
      `select p.kind,p.arena_theme_id from user_cosmetic_ownership o join cosmetic_product p on p.id=o.product_id where o.user_id=$1 and o.product_id=$2`,
      [userId, input.product_id],
    );
    const product = owned.rows[0];
    if (!product || product.kind !== input.kind)
      throw new AppError('cosmetic_not_owned', 'Сначала купите этот товар.', 403);
    if (input.kind === 'uniform')
      await client.query('update users set uniform_product_id=$2 where id=$1', [
        userId,
        input.product_id,
      ]);
    else await selectHomeArena(client, userId, product.arena_theme_id);
  }
  return listCosmetics(client, userId);
}
