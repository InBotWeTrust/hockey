import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import type { InventoryState, InventoryItem } from '../api/inventory.js';
import { equipmentTier, artworkForInventoryItem, placeholderArtworkForKind } from './inventoryArtwork.js';

export const slots = {
  stick: { title: 'Клюшка', base: 'Клубная клюшка', key: 'stickItemId' },
  skates: { title: 'Коньки', base: 'Клубные коньки', key: 'skatesItemId' },
  nutrition: { title: 'Питание', base: 'Без питания', key: 'nutritionItemId' },
  goalie_skates: { title: 'Коньки вратаря', base: 'Клубные коньки', key: 'goalieSkatesItemId' },
  goalie_protection: {
    title: 'Защита вратаря',
    base: 'Клубная защита',
    key: 'goalieProtectionItemId',
  },
} as const;
export type Slot = keyof typeof slots;
export type GoalieItem = NonNullable<InventoryState['goalieItems']>[number];
export type LockerItem = InventoryItem | GoalieItem;

export function available(state: InventoryState, slot: Slot): LockerItem[] {
  const items =
    slot === 'goalie_protection' || slot === 'goalie_skates'
      ? (state.goalieItems?.filter((item) => item.kind === slot) ?? [])
      : state.items[slot];
  return items.filter((item) => item.chargesAvailable > 0);
}

export function equipped(state: InventoryState, slot: Slot) {
  const id = state.equipped[slots[slot].key];
  return id ? available(state, slot).find((item) => item.id === id) : undefined;
}

export function remaining(item: LockerItem | undefined, slot: Slot): string {
  if (!item) return slot === 'nutrition' ? '—' : '∞';
  const capacity =
    item.resourceCapacity ?? ('chargesPerPurchase' in item ? item.chargesPerPurchase : 0);
  if (!capacity) return '—';
  const value = (100 * item.chargesAvailable) / capacity;
  return value < 1 ? '<1%' : Math.min(100, Math.floor(value)) + '%';
}

export function goalieEquipmentArtwork(
  slot: 'goalie_skates' | 'goalie_protection',
  item?: Pick<LockerItem, 'rarity'>,
) {
  const tier = equipmentTier(item) ?? 'club';
  if (slot === 'goalie_protection') {
    return cosmeticArtworkUrl(`/locker-room/career/gear/protection/${tier}.webp`);
  }
  return '/locker-room/career/goalie-skates' + (tier === 'club' ? '' : tier) + '.webp';
}

export function slotArtwork(slot: Slot, item?: Pick<LockerItem, 'rarity'> & {imageUrl?: string | null}) {
  if (slot === 'goalie_skates' || slot === 'goalie_protection') return goalieEquipmentArtwork(slot, item);
  return item
    ? artworkForInventoryItem({ ...item, kind: slot })
    : placeholderArtworkForKind(slot);
}
