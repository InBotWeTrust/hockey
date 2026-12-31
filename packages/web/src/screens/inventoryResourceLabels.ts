import type { InventoryKind, InventoryItem, InventoryState } from '../api/inventory.js';

type InventoryResourceUnit = NonNullable<InventoryItem['resourceUnit']>;
type DisplayResourceUnit = Exclude<InventoryResourceUnit, 'period'> | 'charge';

const RESOURCE_UNIT_BY_KIND: Record<
  Exclude<InventoryKind, 'recovery'>,
  Exclude<InventoryResourceUnit, 'period'>
> = {
  stick: 'shot',
  skates: 'distance',
  nutrition: 'energy_ms',
};

function numberText(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}

function pluralRu(value: number, one: string, few: string, many: string): string {
  const normalized = Math.abs(Math.trunc(value));
  const mod100 = normalized % 100;
  const mod10 = normalized % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function effectiveResourceUnit(
  kind: InventoryKind | null | undefined,
  unit: InventoryItem['resourceUnit'] | undefined,
): DisplayResourceUnit {
  if (unit && unit !== 'period') return unit;
  if (kind === 'recovery') return 'charge';
  if (!kind) return 'charge';
  return RESOURCE_UNIT_BY_KIND[kind];
}

export function formatInventoryResourceAmount(
  kind: InventoryKind | null | undefined,
  amount: number,
  unit?: InventoryItem['resourceUnit'],
): string {
  const normalized = Math.max(0, Math.trunc(amount));
  const resourceUnit = effectiveResourceUnit(kind, unit);

  if (resourceUnit === 'shot') {
    return `${numberText(normalized)} ${pluralRu(normalized, 'бросок', 'броска', 'бросков')}`;
  }

  if (resourceUnit === 'distance') {
    return `${numberText(normalized)} ${pluralRu(normalized, 'прокат', 'проката', 'прокатов')}`;
  }

  if (resourceUnit === 'charge') {
    return `${numberText(normalized)} ${pluralRu(normalized, 'заряд', 'заряда', 'зарядов')}`;
  }

  if (normalized > 0 && normalized < 60_000) {
    const seconds = Math.ceil(normalized / 1000);
    return `${numberText(seconds)} ${pluralRu(seconds, 'секунда', 'секунды', 'секунд')} энергии`;
  }
  const minutes = normalized > 0 ? Math.ceil(normalized / 60_000) : 0;
  return `${numberText(minutes)} ${pluralRu(minutes, 'минута', 'минуты', 'минут')} энергии`;
}

export function formatInventoryBadgeAmount(
  kind: InventoryKind | null | undefined,
  amount: number,
  unit?: InventoryItem['resourceUnit'],
): string {
  const normalized = Math.max(0, Math.trunc(amount));
  const resourceUnit = effectiveResourceUnit(kind, unit);

  if (resourceUnit === 'energy_ms') {
    if (normalized > 0 && normalized < 60_000) {
      return `${numberText(Math.ceil(normalized / 1000))} сек`;
    }
    return `${numberText(normalized > 0 ? Math.ceil(normalized / 60_000) : 0)} мин`;
  }

  return numberText(normalized);
}

export function formatProfileInventoryBadgeAmount(
  kind: InventoryKind | null | undefined,
  amount: number,
  unit?: InventoryItem['resourceUnit'],
): string {
  const normalized = Math.max(0, Math.trunc(amount));
  const resourceUnit = effectiveResourceUnit(kind, unit);
  if (resourceUnit === 'shot') return `${numberText(normalized)} бр`;
  if (resourceUnit === 'distance') return `${numberText(normalized)} пр`;
  return formatInventoryBadgeAmount(kind, normalized, unit);
}

export function formatInventoryStockLabel(item: InventoryItem): string {
  if (item.chargesAvailable <= 0) return 'Нет запаса';
  return `Осталось ${formatInventoryResourceAmount(item.kind, item.chargesAvailable, item.resourceUnit)}`;
}

export function recoveryStock(inventory: InventoryState | undefined) {
  const offer = inventory?.careerCatalog?.find((item) => item.kind === 'recovery');
  const all = inventory?.items.recovery ?? [];
  const items = offer ? all.filter((item) => (item.itemId ?? item.id) === offer.id) : all;
  if (offer) {
    const count = items.reduce((sum, item) => sum + Math.floor(item.chargesAvailable), 0);
    const label = numberText(count) + ' ' + pluralRu(count, 'набор', 'набора', 'наборов');
    return { offer, items, count, label, badge: numberText(count) + ' шт.' };
  }
  const count = recoveryMinutesAvailable(items);
  return {
    offer,
    items,
    count,
    label: formatRecoveryMinutesTotal(count),
    badge: numberText(count) + ' мин',
  };
}

export function recoveryMinutesAvailable(items: InventoryItem[]): number {
  return items.reduce(
    (total, item) =>
      total + Math.max(0, item.chargesAvailable) * Math.max(0, item.effectRecoveryMinutes ?? 0),
    0,
  );
}

export function formatRecoveryMinutesTotal(minutes: number): string {
  const normalized = Math.max(0, Math.trunc(minutes));
  return `${numberText(normalized)} ${pluralRu(normalized, 'минута', 'минуты', 'минут')}`;
}
