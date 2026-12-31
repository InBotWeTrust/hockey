import type { InventoryEquipmentKind, InventoryItem } from '../api/inventory.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';

export type EquipmentTier = 'bronze' | 'silver' | 'gold';
type InventoryArtworkItem = Pick<InventoryItem, 'kind'> & {
  rarity?: InventoryItem['rarity'];
  imageUrl?: string | null;
};

export function equipmentTier(item?: { rarity?: InventoryItem['rarity']; imageUrl?: string | null } | null): EquipmentTier | undefined {
  if (item?.rarity) return item.rarity === 'common' ? 'bronze' : item.rarity === 'rare' ? 'silver' : 'gold';
  // Classic tournaments only send the catalog image, without rarity.
  return item?.imageUrl?.match(/-(bronze|silver|gold)\.webp(?:\?|$)/)?.[1] as EquipmentTier | undefined;
}

export function protectionParts(tier?: EquipmentTier) {
  const palette = tier ? { bronze: 'amber', silver: 'polar', gold: 'white-gold' }[tier] : 'club';
  const base = '/locker-room/career/gear/' + palette;
  return {
    stick: cosmeticArtworkUrl(base + '/stick.webp'),
    glove: cosmeticArtworkUrl(base + '/glove.webp'),
  };
}

function sprite(name: string) {
  return cosmeticArtworkUrl('/locker-room/v1/' + name + '.webp');
}

export const recoveryArtwork = sprite('recovery');

export function placeholderArtworkForKind(kind: InventoryEquipmentKind): string {
  return sprite(kind === 'nutrition' ? 'nutrition-empty' : kind);
}

export function artworkForInventoryItem(item: InventoryArtworkItem): string {
  const url = item.imageUrl;
  if (item.kind === 'recovery' && (!url || /^\/inventory\/recovery(-\d+)?\.webp/.test(url))) return recoveryArtwork;
  if (url && !/^\/inventory\/(sticks?|skates|nutrition)(-(bronze|silver|gold|base|none))?\.webp(?:\?|$)/.test(url)) {
    return url.startsWith('/inventory/') && !url.includes('?') ? url + '?v=20260911-locker-equipment-v2' : url;
  }
  if (item.kind === 'recovery') return recoveryArtwork;
  if (item.kind === 'nutrition') return sprite('nutrition');
  const tier = equipmentTier(item) ?? (url === '/inventory/sticks.webp' || url === '/inventory/skates.webp' ? 'bronze' : undefined);
  return tier ? sprite((item.kind === 'stick' ? 'sticks/' : 'skates/') + tier) : sprite(item.kind);
}
