import { checkAmateurActivity, type AmateurWearEvent } from './amateurActivity.js';
import { checkRange } from './amateurProgression.js';

export type AmateurReplacement = 'off' | 'same' | 'sameOrLower' | 'best';
export type AmateurNutritionFor = 'none' | 'player' | 'goalie' | 'both';

export interface AmateurItem {
  id: string;
  tier: 1 | 2 | 3;
  /** Shots (multiples of 0.1), lane widths or milliseconds, depending on slot. */
  remaining: number;
}

export interface AmateurMovement {
  /** Measured lane widths, excluding time frozen on shot results. */
  playerDistance: number;
  goalieDistance: number;
  playerHz: number;
}

const FOOD_CUT = { 1: 0.03, 2: 0.06, 3: 0.09 };
const EPSILON = 1e-8;

/** Demand before applying available stock. Use deltas per speed segment if speed changes. */
export function amateurWear(
  event: AmateurWearEvent,
  movement: AmateurMovement,
  foodFor: AmateurNutritionFor,
) {
  checkAmateurActivity(event);
  checkRange(movement.playerHz, 0, Number.MAX_SAFE_INTEGER, 'Player frequency');
  checkRange(movement.playerDistance, 0, Number.MAX_SAFE_INTEGER, 'Player distance');
  checkRange(movement.goalieDistance, 0, Number.MAX_SAFE_INTEGER, 'Goalie distance');
  const match = event.kind === 'duel' || event.kind === 'tournament';
  const full = match || event.kind === 'daily';
  const shotCost = full ? 1 : 0.1;
  const divisor = full ? 1 : 10;
  const ice =
    'activeMs' in event &&
    event.activeMs > 0 &&
    !(event.kind === 'tournament' && event.reusedDaily);
  const player = ice && event.kind !== 'goalie';
  const goalie =
    ice && (match || event.kind === 'goalie' || (event.kind === 'open' && event.ownGoalie));
  const playerFed = player && (foodFor === 'both' || foodFor === 'player');
  const goalieFed = goalie && (foodFor === 'both' || foodFor === 'goalie');
  const faced = goalie ? (match ? event.faced : event.shots) : 0;
  return {
    shotCost,
    stick: player ? event.shots / divisor : 0,
    protection: faced / divisor,
    skates: player ? movement.playerDistance / divisor : 0,
    goalieSkates: goalie ? movement.goalieDistance / divisor : 0,
    playerNutritionMs: playerFed
      ? (event.activeMs * Math.max(1, movement.playerHz / 0.75)) / divisor
      : 0,
    goalieNutritionMs: goalieFed ? event.activeMs / divisor : 0,
  } as const;
}

function replacementIndex(
  reserve: readonly AmateurItem[],
  tier: AmateurItem['tier'],
  rule: AmateurReplacement,
) {
  if (rule === 'off') return -1;
  let index = -1;
  let best = 0;
  for (const [i, item] of reserve.entries()) {
    if (rule === 'same' && item.tier !== tier) continue;
    if (rule === 'sameOrLower' && item.tier > tier) continue;
    if (item.tier > best) {
      index = i;
      best = item.tier;
    }
  }
  return index;
}

/** All items belong to the same slot. Reserve is ordered by preference within each tier.
 * A null item means unlimited club gear or no nutrition. Only shot slots pass shotCost.
 */
export function spendAmateurSlot(
  equipped: AmateurItem | null,
  reserve: readonly AmateurItem[],
  demand: number,
  rule: AmateurReplacement = 'off',
  shotCost?: 1 | 0.1,
) {
  checkRange(demand, 0, Number.MAX_SAFE_INTEGER, 'Wear demand');
  if (!['off', 'same', 'sameOrLower', 'best'].includes(rule))
    throw new RangeError('Unknown replacement rule');
  if (shotCost !== undefined && shotCost !== 1 && shotCost !== 0.1)
    throw new RangeError('Unknown shot cost');
  const ids = new Set<string>();
  for (const item of [equipped, ...reserve]) {
    if (!item) continue;
    if (!item.id || ids.has(item.id)) throw new RangeError('Invalid or duplicate inventory item');
    ids.add(item.id);
    if (![1, 2, 3].includes(item.tier)) throw new RangeError('Invalid tier');
    checkRange(item.remaining, Number.EPSILON, Number.MAX_SAFE_INTEGER, 'Item balance');
    if (shotCost && Math.abs(item.remaining * 10 - Math.round(item.remaining * 10)) > EPSILON) {
      throw new RangeError('Shot balance must be in tenths');
    }
  }
  const items = [...reserve];
  const spent: { id: string; tier: AmateurItem['tier']; amount: number }[] = [];
  let current = equipped;
  // Integer tenths prevent drift when many individual practice shots settle separately.
  const scale = shotCost ? 10 : 1;
  const step = shotCost ? shotCost * scale : 0;
  let due = step ? Math.round(demand * scale) : demand;
  if (step && (due % step !== 0 || Math.abs(due - demand * scale) > EPSILON)) {
    throw new RangeError('Expected whole shot count');
  }
  while (current && due > EPSILON) {
    const left = step ? Math.round(current.remaining * scale) : current.remaining;
    const used = Math.min(due, left);
    if (used > 0) spent.push({ id: current.id, tier: current.tier, amount: used / scale });
    if (left - used > EPSILON) {
      current = { ...current, remaining: (left - used) / scale };
      break;
    }
    // A partial final shot belongs entirely to the previous item.
    due -= step ? Math.ceil(used / step) * step : used;
    const next = replacementIndex(items, current.tier, rule);
    current = next < 0 ? null : items.splice(next, 1)[0]!;
  }
  return { equipped: current, reserve: items, spent };
}

export function spendAmateurNutrition(
  demand: Pick<ReturnType<typeof amateurWear>, 'playerNutritionMs' | 'goalieNutritionMs'>,
  equipped: AmateurItem | null,
  reserve: readonly AmateurItem[],
  rule: AmateurReplacement = 'off',
  percentages?: readonly number[],
) {
  const { playerNutritionMs, goalieNutritionMs } = demand;
  checkRange(playerNutritionMs, 0, Number.MAX_SAFE_INTEGER, 'Player nutrition');
  checkRange(goalieNutritionMs, 0, Number.MAX_SAFE_INTEGER, 'Goalie nutrition');
  const total = playerNutritionMs + goalieNutritionMs;
  const result = spendAmateurSlot(equipped, reserve, total, rule);
  const saved = result.spent.reduce((sum, item) => {
    const percent = percentages?.[item.tier - 1];
    return sum + item.amount * (percent === undefined ? FOOD_CUT[item.tier] : percent / 100);
  }, 0);
  // Proportional sharing gives each recipient the same covered fraction.
  const reduction = total ? Math.min(0.09, saved / total) : 0;
  return {
    ...result,
    playerReduction: playerNutritionMs > 0 ? reduction : 0,
    goalieReduction: goalieNutritionMs > 0 ? reduction : 0,
  };
}
