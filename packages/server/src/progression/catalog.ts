import { keeperGapReduction } from '@hockey/game-core';
import type { PoolClient } from 'pg';

import { prices } from './prices.js';
import { activeGear, initialEconomy } from './economy.js';
type Kind = keyof typeof prices;
interface Product {
  id: string;
  kind: Kind;
  title: string;
  rarity: 'common' | 'rare' | 'legendary';
  resourceUnit: 'period' | 'shot' | 'distance' | 'energy_ms';
  imageUrl: string | null;
}
const defaults = initialEconomy().gear;

function describe(kind: Kind, tier: number, bonus: number) {
  const percent = bonus.toLocaleString('ru-RU') + '%';
  switch (kind) {
    case 'stick':
      return (
        (bonus ? 'Шайба летит на ' + percent + ' быстрее. ' : '') +
        (tier === 2
          ? 'Проще попасть вплотную к штанге. '
          : tier === 1
            ? 'Чуть проще попасть у штанги. '
            : '') +
        'Каждый бросок в матче расходует одну единицу запаса.'
      );
    case 'skates':
      return (
        'Хоккеист быстрее перемещается от борта до борта. ' +
        (bonus === 0
          ? 'Чаще открывается позиция для броска.'
          : bonus < 1
            ? 'Чуть легче провести шайбу рядом с вратарём.'
            : 'Можно забить, даже если шайба почти задевает вратаря.') +
        ' Ресурс расходуется при движении.'
      );
    case 'goalie_skates':
      return (
        'Вратарь быстрее перемещается между штангами. ' +
        (bonus === 0
          ? 'Когда устаёт, сохраняет всю зону сейва.'
          : bonus === 1
            ? 'Когда устаёт, прикрывает чуть меньше ворот.'
            : 'При усталости зона сейва сокращается на ' +
              ((1 - bonus) * 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) +
              '% меньше, чем в клубных коньках.') +
        ' Ресурс расходуется при движении.'
      );
    case 'goalie_protection':
      return (
        (bonus === 0
          ? 'Вратарь перекрывает больше ворот.'
          : bonus < 4
            ? 'Вратарь перекрывает более широкую зону и чаще достаёт шайбы у края защиты.'
            : 'Вратарь закрывает самую широкую зону и достаёт больше бросков по углам.') +
        ' Просвет между щитками уменьшается на ' + keeperGapReduction(bonus / 4).toLocaleString('ru-RU') + '%.' +
        ' У щитков, ловушки и клюшки общий запас. Каждый бросок соперника в матче расходует одну единицу.'
      );
    case 'nutrition':
      return (
        (bonus
          ? 'Усталость растёт на ' + percent + ' медленнее. '
          : 'Сейчас питание не снижает нагрузку. ') +
        'В раздевалке выбери, кого кормить. Если едят оба спортсмена, минуты списываются за каждого из общего запаса.'
      );
    case 'recovery':
      return 'Снимает до 20 пунктов усталости за одно применение. В раздевалке выбери хоккеиста или вратаря.';
  }
}

export async function careerCatalog(db: Pick<PoolClient, 'query'>) {
  return catalogForRevision(db, await activeGear(db));
}

export async function catalogForRevision(
  db: Pick<PoolClient, 'query'>,
  current: Awaited<ReturnType<typeof activeGear>>,
) {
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
      const bonus = row.kind === 'recovery' ? 0 : (item ?? defaults[row.kind][index]!).bonus;
      const description = describe(row.kind, index, bonus);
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
