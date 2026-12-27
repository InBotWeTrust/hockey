import { durak } from '@hockey/game-core';
import { expect, it } from 'vitest';
import { chooseMariaAction } from './mariaStrategy.js';

function setup(): durak.Game {
  const game = durak.createGame(() => 0.4);
  game.attacker = 1;
  game.trump = 'clubs';
  game.hands[1] = [
    { id: 'clubs-8', rank: 8, suit: 'clubs' },
    { id: 'hearts-6', rank: 6, suit: 'hearts' },
    { id: 'spades-7', rank: 7, suit: 'spades' },
    { id: 'diamonds-7', rank: 7, suit: 'diamonds' },
  ];
  return game;
}

it('opens with a pair and does not depend on unseen cards', () => {
  const game = setup();
  const move = chooseMariaAction(game);
  expect(move).toEqual({ type: 'play', cardId: 'diamonds-7' });
  game.hands[0] = game.deck.splice(0, 6);
  expect(chooseMariaAction(game)).toEqual(move);
});

it('keeps a trump instead of handing it to a player who is taking', () => {
  const game = setup();
  game.phase = 'taking';
  game.table = [{ attack: { id: 'spades-8', rank: 8, suit: 'spades' } }];
  expect(chooseMariaAction(game)).toEqual({ type: 'finish' });
});

it('saves a trump on the first attack while the stock is full', () => {
  const game = setup();
  game.attacker = 0;
  game.phase = 'defend';
  game.table = [{ attack: { id: 'spades-8', rank: 8, suit: 'spades' } }];
  expect(chooseMariaAction(game)).toEqual({ type: 'take' });
  game.deck = game.deck.slice(0, 4);
  expect(chooseMariaAction(game)).toEqual({ type: 'beat', target: 0, cardId: 'clubs-8' });
});
