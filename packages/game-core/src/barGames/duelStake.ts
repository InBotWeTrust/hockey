/** Limit on one participant's contribution, in whole stars. */
export function maxDuelStake(balance: number) {
  return Number.isSafeInteger(balance) && balance > 0 ? Math.max(1, Math.floor(balance / 5)) : 0;
}
export interface DuelView {
  stars: number;
  cancelled?: boolean;
  reconnectMs?: number;
  disconnected?: boolean;
}
