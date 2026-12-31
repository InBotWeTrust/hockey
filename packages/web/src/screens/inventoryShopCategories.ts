import type { InventoryKind } from '../api/inventory.js';
import cosmeticCategoryArtwork from '../app/cosmetic-category-artwork.json';

export type ShopCategory = InventoryKind | 'goalie' | 'bar' | 'uniform' | 'arena';

export const SHOP_CATEGORY_ORDER: ShopCategory[] = [
  'stick',
  'skates',
  'nutrition',
  'recovery',
  'bar',
  'uniform',
  'arena',
  'goalie',
];

export const SHOP_CATEGORY_META = {
  goalie: {title:'Вратарь',artworkUrl:'/locker-room/career/goalie-pads.webp',backgroundUrl:'/shop/backgrounds/skates.webp',className:'shop-zone--goalie'},
  uniform: {title:'Форма',artworkUrl:cosmeticCategoryArtwork.uniform,backgroundUrl:'/shop/backgrounds/sticks.webp',className:'shop-zone--uniform'},
  arena: {title:'Домашние площадки',artworkUrl:cosmeticCategoryArtwork.arena,backgroundUrl:'/shop/backgrounds/skates.webp',className:'shop-zone--arena'},
  bar: {
    title: 'Бар',
    artworkUrl: '/shop/categories/bar-v1.webp',
    backgroundUrl: '/shop/backgrounds/bar-v1.webp',
    className: 'shop-zone--bar',
  },
  stick: {
    title: 'Клюшки',
    artworkUrl: '/shop/categories/sticks.webp',
    backgroundUrl: '/shop/backgrounds/sticks.webp',
    className: 'shop-zone--sticks',
  },
  skates: {
    title: 'Коньки',
    artworkUrl: '/shop/categories/skates.webp',
    backgroundUrl: '/shop/backgrounds/skates.webp',
    className: 'shop-zone--skates',
  },
  nutrition: {
    title: 'Питание',
    artworkUrl: '/shop/categories/nutrition.webp',
    backgroundUrl: '/shop/backgrounds/nutrition.webp',
    className: 'shop-zone--nutrition',
  },
  recovery: {
    title: 'Восстановление',
    artworkUrl: '/shop/categories/recovery.webp',
    backgroundUrl: '/shop/backgrounds/recovery.webp',
    className: 'shop-zone--recovery',
  },
} satisfies Record<
  ShopCategory,
  {
    title: string;
    artworkUrl: string;
    backgroundUrl: string;
    className: string;
  }
>;

export function parseShopCategory(value: string | null): ShopCategory | null {
  return value !== null && SHOP_CATEGORY_ORDER.includes(value as ShopCategory)
    ? (value as ShopCategory)
    : null;
}
