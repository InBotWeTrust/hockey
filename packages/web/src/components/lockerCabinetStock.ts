import type { CosmeticState } from '../api/cosmetics.js';
import type { InventoryItem, InventoryState } from '../api/inventory.js';

const remaining = (item: InventoryItem) => Math.max(0, item.chargesAvailable) + Math.max(0, item.chargesReserved);

/** Each current inventory row is one purchased instance; legacy rows aggregate purchases. */
function itemCount(items: InventoryItem[]): number {
  return items.reduce((total, item) => {
    const stock = remaining(item);
    if (!stock) return total;
    return total + (item.instanceId || item.chargesPerPurchase <= 0
      ? 1 : Math.ceil(stock / item.chargesPerPurchase));
  }, 0);
}

export function lockerCabinetStock(cosmetics: CosmeticState | null | undefined, inventory: InventoryState | undefined) {
  return {
    uniform: cosmetics ? 1 + cosmetics.products.filter(item => item.kind === 'uniform' && item.owned).length : null,
    arena: cosmetics ? 1 + cosmetics.products.filter(item => item.kind === 'arena' && item.owned).length : null,
    stick: inventory ? 1 + itemCount(inventory.items.stick) : null,
    skates: inventory ? 1 + itemCount(inventory.items.skates) : null,
    nutrition: inventory ? itemCount(inventory.items.nutrition) : null,
    recovery: inventory ? inventory.items.recovery.reduce((total, item) => total + remaining(item), 0) : null,
  };
}
