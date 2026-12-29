import { durak } from '@hockey/game-core';

export const reconnectMs = 60_000;
// Allow several missed room polls before treating an expired turn as a disconnect.
export function offline(seen: number | undefined, now: number) {
  return seen != null && now - seen > 5000;
}
export function controlled(seen: number | undefined, now: number) {
  return seen != null && now - seen >= reconnectMs;
}
export function turnEnds(seen: number | undefined, now: number, duration: number) {
  return seen != null && offline(seen, now)
    ? Math.max(now + 1400, seen + reconnectMs)
    : now + duration;
}
export function substitute(game: durak.Game, player: durak.Player) {
  const legal = durak.legalActions(game, player);
  for (const card of [...game.hands[player]].sort(durak.cardOrder(game.trump))) {
    const move = legal.find((a) => 'cardId' in a && a.cardId === card.id);
    if (move) return move;
  }
  return legal[0];
}
