import { createRng, durakTable, visitorCharacters } from '@hockey/game-core';
import { expect, it } from 'vitest';
import { botMove, chooseMove, recordTurn, type PublicTurn } from './durakParty.js';
import type { Room } from './durakRooms.js';

it('varies risk by character without receiving the stock or other hands', () => {
  const turn: PublicTurn = {
    hand: [
      { id: 'a', suit: 'clubs', rank: 13 },
      { id: 'b', suit: 'hearts', rank: 6 },
    ],
    trump: 'clubs',
    deckCount: 5,
    discard: [],
    phase: 'throw',
    actions: [{ type: 'play', cardId: 'a' }, { type: 'pass' }],
  };
  expect(chooseMove('grigory', turn).type).toBe('play');
  expect(chooseMove('veronika', turn).type).toBe('pass');
  expect(chooseMove('arsenich', turn).type).toBe('pass');
  expect(chooseMove('daria', turn).type).toBe('play');
});
it.each([2, 3, 4, 5, 6])(
  'finishes %i seats, including empty stock and multiple finishers in one bout',
  (count) => {
    for (let seed = 0; seed < 25; seed++) {
      const seats = Array.from(
        { length: count },
        (_, i) => 'bot:' + visitorCharacters[(i + seed) % 7],
      );
      const room: Room = {
        seats,
        owner: seats[0]!,
        capacity: count,
        status: 'playing',
        revision: 0,
        game: null,
        ready: [],
        deadline: null,
        proposed: false,
        searchUntil: null,
        countdownAt: null,
      };
      let g = durakTable.createTable(count, createRng('party-' + seed).next);
      let last = -Infinity;
      for (let n = 0; n < 600 && g.phase !== 'ended'; n++) {
        const action = botMove(g, seats[g.turn]!);
        const other = {
          ...g,
          deck: [...g.deck].reverse(),
          hands: g.hands.map((cards, i) => (i === g.turn ? cards : [...cards].reverse())),
        };
        expect(botMove(other, seats[g.turn]!)).toEqual(action);
        const next = durakTable.apply(g, g.turn, action);
        expect(next).not.toBe(g);
        recordTurn(room, g, next, g.turn, action, n * 1000);
        if (room.line && room.line.at !== last) {
          expect(room.line.at - last).toBeGreaterThanOrEqual(12000);
          last = room.line.at;
        }
        g = next;
      }
      expect(g.phase).toBe('ended');
      expect(new Set(room.finish).size).toBe(count);
      if (g.status.includes('lost')) expect(room.finish?.at(-1)).toBe(g.status.indexOf('lost'));
    }
  },
);
