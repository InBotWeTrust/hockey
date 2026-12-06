import type { CosmeticState } from '../api/cosmetics.js';
import type { InventoryEquipmentKind, InventoryItem, InventoryState } from '../api/inventory.js';

const inStock = (item: InventoryItem) => item.chargesAvailable + item.chargesReserved > 0;
function equipment(state: InventoryState | undefined, kind: InventoryEquipmentKind): string {
  const id = kind === 'stick' ? state?.equipped.stickItemId : state?.equipped.skatesItemId;
  const item = state?.items[kind].find(entry => (entry.id === id || entry.instanceId === id) && inStock(entry));
  if (!item) return kind;
  const tier = item.imageUrl?.match(/(?:stick|skates)-(bronze|silver|gold)\./)?.[1]
    ?? (item.rarity === 'legendary' || item.rarity === 'epic' ? 'gold' : item.rarity === 'rare' ? 'silver' : 'bronze');
  return `${kind === 'stick' ? 'sticks' : 'skates'}/${tier}`;
}
export function lockerCabinetAppearance(
  level: 'beginner' | 'amateur' | 'professional',
  cosmetics: CosmeticState | null | undefined,
  inventory: InventoryState | undefined,
) {
  const uniform = cosmetics?.products.find(item => item.id === cosmetics.selectedUniformId && item.kind === 'uniform' && item.owned);
  const arena = cosmetics?.products.find(item => item.id === cosmetics.selectedArenaId && item.kind === 'arena' && item.owned);
  return {
    uniform: level === 'beginner' ? 'uniforms/yard' : `uniforms/${uniform?.id.replace(/^uniform-/, '') ?? 'default'}`,
    stick: equipment(inventory, 'stick'),
    skates: level === 'beginner' ? 'skates' : equipment(inventory, 'skates'),
    nutrition: inventory?.items.nutrition.some(inStock) ? 'nutrition' : 'nutrition-empty',
    recovery: inventory?.items.recovery.some(inStock) ? 'recovery' : 'recovery-empty',
    arenaCover: arena?.cover ?? null,
  };
}
