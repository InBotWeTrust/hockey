import type { PoolClient } from 'pg';

const prices = {
  stick: [
    [1800, 8, 6490],
    [2700, 70, 9990],
    [3600, 265, 18050],
  ],
  skates: [
    [7200, 9, 6490],
    [10800, 80, 9990],
    [14400, 289, 17990],
  ],
  nutrition: [
    [7200000, 9, 7490],
    [16800000, 48, 8490],
    [24000000, 135, 11990],
  ],
  goalie_skates: [
    [6000, 4, 3490],
    [9000, 40, 5290],
    [12000, 160, 11990],
  ],
  goalie_protection: [
    [2400, 8, 6000],
    [2700, 57, 7350],
    [3200, 200, 15500],
  ],
  recovery: [[1, 40, 4990]],
} as const;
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
      const [chargesPerPurchase, starPrice, currencyPrice] = quote;
      return [
        {
          ...row,
          catalogVersion: 1,
          chargesPerPurchase,
          starPrice,
          currencyPrice,
          description: descriptions[row.kind][index]!,
        },
      ];
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.starPrice - b.starPrice);
}
