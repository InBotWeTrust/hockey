import type { AmateurReplacement, AmateurNutritionFor, VisitorState } from '@hockey/game-core';
import { apiFetch } from './apiFetch.js';
import { showAmateurLevelRequiredError } from '../amateur/amateurAccess.js';
import type { DuelInventoryResourceUnit, DuelInventoryTiming } from '@hockey/game-core';
import type { GameplayLockDTO } from './gameplayLock.js';

export type InventoryEquipmentKind = 'stick' | 'skates' | 'nutrition';
export type InventoryKind = InventoryEquipmentKind | 'recovery';

export interface InventoryItem {
  id: string;
  itemId?: string;
  instanceId?: string | null;
  kind: InventoryKind;
  title: string;
  description: string;
  imageUrl: string | null;
  currencyPrice: number;
  starPrice?: number;
  chargesPerPurchase: number;
  resourceCapacity?: number;
  lowStockThreshold?: number;
  resourceUnit?: DuelInventoryResourceUnit;
  resourceLabel?: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  powerScore: number;
  duelPeriodCost: number;
  effectPuckSpeedPoints?: number;
  effectRecoveryMinutes?: number;
  timing?: DuelInventoryTiming;
  chargesAvailable: number;
  chargesReserved: number;
}

export interface InventoryPurchase {
  id: string;
  itemId: string | null;
  title: string;
  kind: InventoryKind | null;
  tokensSpent: number;
  chargesAdded: number;
  createdAt: string;
}

export interface BankPurchase {
  id: string;
  title: string;
  amountRub: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'canceled';
  createdAt: string;
  paidAt: string | null;
}

export type InventoryTransactionCurrency = 'coin' | 'star' | 'experience' | 'ruble';

export interface InventoryTransactionAmount {
  currency: InventoryTransactionCurrency;
  value: number;
}

export interface InventoryTransaction {
  id: string;
  title: string;
  subtitle: string;
  category: 'inventory' | 'bank' | 'reward' | 'duel' | 'adjustment' | 'other';
  flow: 'credit' | 'debit' | 'neutral';
  amounts: InventoryTransactionAmount[];
  createdAt: string;
}

export type InventoryTransactionFilter = 'all' | 'credit' | 'debit' | 'ruble';

export interface InventoryTransactionPage {
  transactions: InventoryTransaction[];
  nextCursor: string | null;
}

export interface CareerPreferences {
  replacementRules: Partial<Record<'stick'|'skates'|'nutrition'|'goalie_skates'|'goalie_protection', AmateurReplacement>>;
  nutritionFor: AmateurNutritionFor;
}
export interface CareerOffer extends Pick<InventoryItem,'id'|'title'|'rarity'|'currencyPrice'|'description'|'imageUrl'|'chargesPerPurchase'> {
  kind: InventoryKind | 'goalie_skates' | 'goalie_protection';
  catalogVersion: number;
  resourceUnit: DuelInventoryResourceUnit;
  starPrice: number;
}
export interface InventoryState {
  nutritionBonuses?: readonly number[];
  replacementAllowed?: Partial<Record<keyof CareerPreferences['replacementRules'], boolean[]>>;
  careerCatalog?: CareerOffer[];
  lastWear?: {
    source: string;
    changes: Array<{slot:string;from:string;to:string|null;title:string|null}>;
  };
  preferences?: CareerPreferences;
  goalieItems?: Array<{
    id: string;
    itemId: string;
    kind: 'goalie_skates' | 'goalie_protection';
    resourceCapacity: number;
    rarity: InventoryItem['rarity'];
    title: string;
    resourceUnit: 'distance' | 'shot';
    chargesAvailable: number;
    chargesReserved: number;
  }>;
  visitorCard?: VisitorState['card'];
  balances: {
    tokens: number;
    stars: number;
    experience?: number;
  };
  equipped: {
    stickItemId: string | null;
    skatesItemId: string | null;
    nutritionItemId: string | null;
    goalieSkatesItemId?: string | null;
    goalieProtectionItemId?: string | null;
  };
  items: Record<InventoryKind, InventoryItem[]>;
  purchaseHistory?: InventoryPurchase[];
  bankHistory?: BankPurchase[];
  transactionHistory?: InventoryTransaction[];
}

export interface EquipmentPatch extends Partial<CareerPreferences> {
  stickItemId?: string | null;
  skatesItemId?: string | null;
  nutritionItemId?: string | null;
  goalieSkatesItemId?: string | null;
  goalieProtectionItemId?: string | null;
}

export function fetchMyInventory(): Promise<InventoryState> {
  return apiFetch<InventoryState>('/inventory/me');
}

export function fetchInventoryTransactions(
  filter: InventoryTransactionFilter,
  cursor: string | null = null,
  limit = 20,
): Promise<InventoryTransactionPage> {
  const query = new URLSearchParams({ filter, limit: String(limit) });
  if (cursor !== null) query.set('cursor', cursor);
  return apiFetch<InventoryTransactionPage>(`/inventory/transactions?${query.toString()}`);
}

export function patchEquipment(patch: EquipmentPatch): Promise<InventoryState> {
  return apiFetch<InventoryState>('/inventory/equipment', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function purchaseInventoryItem(
  itemId: string,
  purchase?: { currency: 'coins' | 'stars'; expectedPriceStars?: number; expectedPriceCoins?: number; catalogVersion?: number; idempotencyKey: string },
): Promise<InventoryState> {
  return apiFetch<InventoryState>(`/inventory/items/${itemId}/purchase`, {
    method: 'POST',
    ...(purchase === undefined ? {} : {
      body: JSON.stringify({
        currency: purchase.currency,
        idempotency_key: purchase.idempotencyKey,
        ...(purchase.catalogVersion === undefined ? {} : { catalog_version: purchase.catalogVersion }),
        ...(purchase.expectedPriceCoins === undefined ? {} : { expected_price_coins: purchase.expectedPriceCoins }),
        ...(purchase.expectedPriceStars === undefined ? {} : { expected_price_stars: purchase.expectedPriceStars }),
      }),
    }),
  });
}

export type RecoveryRole = 'player' | 'goalie';

export function recoverAthlete(input: { itemId: string; role: RecoveryRole; idempotencyKey: string }) {
  return apiFetch<{ inventory: InventoryState; role: RecoveryRole; appliedPoints: number }>(
    '/inventory/recovery/use',
    { method: 'POST', body: JSON.stringify({ ...input, action: 'recover' }) },
  );
}

export interface UseRecoveryKitInput {
  itemId: string;
  action: 'start_daily_period' | 'start_classic';
  buyIfNeeded: boolean;
  idempotencyKey: string;
}

export interface UseRecoveryKitResponse {
  inventory: InventoryState;
  gameplayLock: GameplayLockDTO | null;
  appliedMinutes: number;
}

export function useRecoveryKit(input: UseRecoveryKitInput): Promise<UseRecoveryKitResponse> {
  return apiFetch<UseRecoveryKitResponse>('/inventory/recovery/use', {
    method: 'POST',
    body: JSON.stringify(input),
  }).catch((error: unknown) => {
    showAmateurLevelRequiredError(error);
    throw error;
  });
}
