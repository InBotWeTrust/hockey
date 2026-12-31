import type { AmateurLoad } from './amateurActivity.js';
import { checkRange } from './amateurProgression.js';

const HOUR_MS = 3600000;
const LONG_REST_MS = 8 * HOUR_MS;

export interface AmateurFatigue extends AmateurLoad {
  /** Fatigue at the start of the current uninterrupted rest interval. */
  initial: number;
  restMs: number;
  /** Reset only this counter at the calendar boundary. */
  barBonus: number;
  /** Part of today's allowance still attributable to the uninterrupted bar interval. */
  barVisitBonus?: number;
}

export function initialAmateurFatigue(): AmateurFatigue {
  return { total: 0, floor: 0, initial: 0, restMs: 0, barBonus: 0 };
}

function checkState(state: AmateurFatigue) {
  checkRange(state.total, 0, 100, 'Fatigue');
  checkRange(state.floor, 0, state.total, 'Fatigue floor');
  checkRange(state.initial, 0, 100, 'Initial fatigue');
  checkRange(state.barBonus, 0, 10, 'Bar bonus');
  checkRange(state.restMs, 0, Number.MAX_SAFE_INTEGER, 'Rest duration');
}

function enduranceRatio(endurance: number) {
  checkRange(endurance, 20, 100, 'Physical endurance');
  return (endurance - 20) / 80;
}

export function applyAmateurLoad(
  state: AmateurFatigue,
  base: AmateurLoad,
  endurance: number,
  nutritionReduction = 0,
): AmateurFatigue {
  checkState(state);
  checkRange(base.total, 0, Number.MAX_SAFE_INTEGER, 'Base load');
  checkRange(base.floor, 0, base.total, 'Base floor');
  checkRange(nutritionReduction, 0, 0.09, 'Nutrition reduction');
  const u = enduranceRatio(endurance);
  if (!base.total) return state;
  const factor = 1 - nutritionReduction;
  const total = Math.min(100, state.total + base.total * (1 - 0.3 * u) * factor);
  const floor = Math.min(total, state.floor + base.floor * (1 - 0.15 * u) * factor);
  return { total, floor, initial: total, restMs: 0, barBonus: state.barBonus };
}

// Track how much better a continuous visit is than ordinary rest. At the floor,
// ordinary recovery can catch up between pulses. Return that difference to the
// allowance without touching the credit from an earlier visit or day.
function restSegment(state: AmateurFatigue, rate: number, ms: number, inBar: boolean): AmateurFatigue {
  const prior = inBar ? Math.min(state.barVisitBonus ?? 0, state.barBonus) : 0;
  const spent = state.barBonus - prior;
  const ordinary = Math.max(state.floor, state.total + prior - (ms / HOUR_MS) * rate);
  const bonus = inBar ? Math.min(10 - spent, prior + ms / 300000, ordinary - state.floor) : 0;
  const next = {
    ...state,
    total: Math.max(state.floor, ordinary - bonus),
    restMs: state.restMs + ms,
    barBonus: spent + bonus,
    barVisitBonus: bonus,
  };
  return next;
}

/** Advance one rest interval. Split at midnight, preserving restMs, initial and floor.
 * Only pass playerBarTime for the skater. The goalie gets ordinary rest in parallel.
 */
export function restAmateur(
  state: AmateurFatigue,
  endurance: number,
  elapsedMs: number,
  playerBarTime = false,
): AmateurFatigue {
  checkState(state);
  const rate = 6 + 2 * enduranceRatio(endurance);
  checkRange(elapsedMs, 0, Number.MAX_SAFE_INTEGER - state.restMs, 'Elapsed time');
  if (!elapsedMs) return state;
  const restMs = state.restMs + elapsedMs;
  if (state.restMs < LONG_REST_MS && restMs >= LONG_REST_MS) {
    // Close the old floor before applying the rest of the visit at the new one.
    const beforeReset = LONG_REST_MS - state.restMs;
    const before = restSegment(state, rate, beforeReset, playerBarTime);
    const reset = {
      ...state,
      total: Math.max(0, (state.initial - 70) * 0.2),
      floor: 0,
      restMs: LONG_REST_MS,
      barBonus: before.barBonus,
      barVisitBonus: 0,
    };
    return restAmateur(reset, endurance, elapsedMs - beforeReset, playerBarTime);
  }
  return restSegment(state, rate, elapsedMs, playerBarTime);
}

interface RecoveryStock {
  player: AmateurFatigue;
  goalie: AmateurFatigue;
  recoveries: number;
}

export function useAmateurRecovery(stock: RecoveryStock, role: 'player' | 'goalie'): RecoveryStock {
  const state = stock[role];
  checkState(state);
  if (!Number.isSafeInteger(stock.recoveries) || stock.recoveries < 0)
    throw new RangeError('Invalid recovery count');
  if (!stock.recoveries || !state.total) return stock;
  const total = Math.max(0, state.total - 20);
  return {
    ...stock,
    recoveries: stock.recoveries - 1,
    [role]: {
      ...state,
      total,
      floor: Math.min(total, state.floor),
      barVisitBonus: 0,
      // Adjust the long-rest baseline by the actual credit, keeping elapsed rest.
      initial: total === 0 ? 0 : Math.max(total, state.initial - 20),
    },
  };
}

export function amateurGoalieWidthFactor(fatigue: number): number {
  checkRange(fatigue, 0, 100, 'Fatigue');
  return 1 - 0.0005 * Math.max(0, fatigue - 40);
}
