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
  const barBonus = playerBarTime
    ? Math.min(10, state.barBonus + elapsedMs / 300000)
    : state.barBonus;
  if (state.restMs < LONG_REST_MS && restMs >= LONG_REST_MS) {
    const total = Math.max(
      0,
      (state.initial - 70) * 0.2 - ((restMs - LONG_REST_MS) / HOUR_MS) * rate,
    );
    return { ...state, total, floor: 0, restMs, barBonus };
  }
  const total = Math.max(
    state.floor,
    state.total - (elapsedMs / HOUR_MS) * rate - (barBonus - state.barBonus),
  );
  return { ...state, total, restMs, barBonus };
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
      // Adjust the long-rest baseline by the actual credit, keeping elapsed rest.
      initial: total === 0 ? 0 : Math.max(total, state.initial - 20),
    },
  };
}

export function amateurGoalieWidthFactor(fatigue: number): number {
  checkRange(fatigue, 0, 100, 'Fatigue');
  return 1 - 0.0005 * Math.max(0, fatigue - 40);
}
