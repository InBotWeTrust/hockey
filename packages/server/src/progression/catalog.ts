import type { PoolClient } from 'pg';

import { prices } from './prices.js';
import { activeGear } from './economy.js';
type Kind = keyof typeof prices;
interface Product {
  id: string;
  kind: Kind;
  title: string;
  rarity: 'common' | 'rare' | 'legendary';
  resourceUnit: 'period' | 'shot' | 'distance' | 'energy_ms';
  imageUrl: string | null;
}
const descriptions: Record<Kind, string[]> = {
  stick: [16, 24, 28].map(
    (p) =>
      'Шайба летит на ' + p + '% быстрее. На каждый бросок в матче уходит одна единица ресурса.',
  ),
  skates: [
    'Ускоряют хоккеиста.',
    'Ускоряют хоккеиста и дают небольшой допуск у края защиты.',
    'Ускоряют хоккеиста и дают максимальный допуск у края защиты.',
  ],
  goalie_skates: [
    'Вратарь двигается быстрее. После замедления зона защиты немного сужается.',
    'Вратарь двигается быстрее. После замедления теряет вдвое меньше ширины защиты.',
    'Вратарь двигается быстрее и сохраняет ширину защиты после замедления.',
  ],
  goalie_protection: ['Расширяет', 'Сильнее расширяет', 'Максимально расширяет'].map(
    (t) =>
      t + ' зону сейва. Щитки, ловушка и клюшка расходуют общий запас по одному броску за раз.',
  ),
  nutrition: [3, 6, 9].map(
    (p) =>
      'Усталость растёт на ' + p + '% медленнее. Запас общий. Выбери получателей в раздевалке.',
  ),
  recovery: ['Снимает до 20 пунктов усталости у одного спортсмена на выбор.'],
};

export async function careerCatalog(db: Pick<PoolClient, 'query'>) {
  return catalogForRevision(db, await activeGear(db));
}

export async function catalogForRevision(db: Pick<PoolClient, 'query'>, current: Awaited<ReturnType<typeof activeGear>>) {
  const { rows } = await db.query<Product>(
    `select distinct on (item_kind,rarity)
 id,item_kind as kind,title,rarity,resource_unit as "resourceUnit",photo_url as "imageUrl"
 from admin_inventory_items where deleted_at is null and item_kind=any($1::text[])
 and rarity in ('common','rare','legendary')
 order by item_kind,rarity,created_at,id`,
    [Object.keys(prices)],
  );

  return rows
    .flatMap((row) => {
      const index = ({ common: 0, rare: 1, legendary: 2 } as const)[row.rarity];
      const quote = prices[row.kind][index];
      if (!quote) return [];
      const item = row.kind === 'recovery' ? undefined : current?.gear[row.kind][index];
      if (item && !item.available) return [];
      const chargesPerPurchase = item
        ? item.resource * (row.kind === 'nutrition' ? 60000 : 1)
        : quote[0];
      const starPrice = item?.stars ?? quote[1],
        currencyPrice = item?.coins ?? quote[2];
      const description = !item
        ? descriptions[row.kind][index]!
        : row.kind === 'stick'
          ? 'Скорость шайбы увеличивается на ' +
            item.bonus +
            '%. Один бросок расходует единицу ресурса.'
          : row.kind === 'nutrition'
            ? 'Усталость растёт на ' + item.bonus + '% медленнее. Запас общий.'
            : row.kind === 'skates'
              ? 'Ускоряют хоккеиста. Допуск у края защиты — ' + item.bonus + '.'
              : row.kind === 'goalie_skates'
                ? 'Ускоряют вратаря. Потеря ширины при замедлении — ' + item.bonus + '.'
                : 'Расширяет зону сейва. Дополнительная ширина до ' + item.bonus + '.';
      return [
        {
          ...row,
          catalogVersion: current?.version ?? 1,
          chargesPerPurchase,
          starPrice,
          currencyPrice,
          description,
        },
      ];
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.starPrice - b.starPrice);
}
