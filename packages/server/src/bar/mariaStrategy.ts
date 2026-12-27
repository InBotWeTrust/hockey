import { durak } from '@hockey/game-core';

// Once the stock is empty, the unseen cards are exactly the defender's or
// attacker's remaining hand. Derive them from public information.
function endgame(game: durak.Game): durak.Game | undefined {
  if (game.deck.length || game.hands[0].length + game.hands[1].length > 9) return;
  const seen = new Set([...game.discard, ...game.hands[1]].map(card => card.id));
  for (const pair of game.table) {
    seen.add(pair.attack.id);
    if (pair.defence) seen.add(pair.defence.id);
  }
  const unseen: durak.Card[] = [];
  for (const suit of ['clubs', 'spades', 'hearts', 'diamonds'] as const) {
    for (let rank = 6; rank <= 14; rank++) {
      const id = `${suit}-${rank}`;
      if (!seen.has(id)) unseen.push({ id, suit, rank });
    }
  }
  if (unseen.length === game.hands[0].length) return { ...game, hands: [unseen, game.hands[1]] };
}

// Only override the normal move for a forced win. Bound work per candidate
// because multiple expired turns can be processed in one server transaction.
function forcesWin(game: durak.Game, depth: number, budget: { left: number }): boolean {
  if (game.result !== null) return game.result === 1;
  if (!depth || --budget.left < 0) return false;
  const actor = durak.activePlayer(game);
  const actions = durak.legalActions(game, actor);
  const wins = (action: durak.Action) =>
    forcesWin(durak.applyAction(game, actor, action), depth - 1, budget);
  return actor === 1 ? actions.some(wins) : actions.length > 0 && actions.every(wins);
}

export function chooseMariaAction(game: durak.Game): durak.Action | undefined {
  const actions = durak.legalActions(game, 1);
  if (actions.length <= 1) return actions[0];
  const known = endgame(game);
  if (known) {
    const win = actions.find(action =>
      forcesWin(durak.applyAction(known, 1, action), 12, { left: 80 }));
    if (win) return win;
  }
  const hand = game.hands[1];
  const order = durak.cardOrder(game.trump);
  const cost = (card: durak.Card) => {
    const pair = !game.table.length && hand.some(c => c !== card && c.rank === card.rank);
    return card.rank + (card.suit === game.trump ? 20 : 0) - (pair ? 2 : 0);
  };
  const finish = actions.find(a => a.type === 'finish');
  for (const card of [...hand].sort((a, b) => cost(a) - cost(b) || order(a, b))) {
    const move = actions.find(a => 'cardId' in a && a.cardId === card.id);
    if (!move) continue;
    if (finish && game.deck.length && card.suit === game.trump) return finish;
    if (move.type === 'beat' && card.suit === game.trump && game.table.length === 1 &&
        game.deck.length > 7 && game.table[0]!.attack.suit !== game.trump) {
      return { type: 'take' };
    }
    return move;
  }
  return finish ?? actions.find(a => a.type === 'take');
}
