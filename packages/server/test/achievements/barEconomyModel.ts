// Offline comparison only. Decisions use the player's visible hand and revealed cards.
import assert from 'node:assert/strict';
import { advance, barOchko, command, createMatch, publicRuntime } from '@hockey/game-core';
import { ochkoPayout } from '../../src/bar/games/ochkoEconomy.js';
import { defaultVisitorSettings as settings } from '../../src/bar/visitorRules.js';

function play(seed: number, stop: number, checkScore: boolean) {
  let now = 0;
  let match = createMatch('ochko', 0, now, true, seed);
  for (let step = 0; step < 100; step++) {
    match = advance(match, now);
    const game = publicRuntime(match, 0, now).game;
    if (game.kind !== 'ochko' || game.series?.totalRounds !== 5) throw Error('Expected five deals');
    const { phase, round } = game.series;
    if (game.winner !== null) {
      assert.equal(round, 5);
      assert.equal(match.reason, 'played');
      return game.winner;
    }
    if (phase === 'play' && !game.done[0]) {
      if (now < game.dealUntil[0]) {
        now = game.dealUntil[0];
        continue;
      }
      match = command(
        match,
        0,
        {
          type: game.scores[0] < stop ? 'ochko-hit' : 'ochko-stand',
          seq: game.actionSeq[0] + 1,
          round,
        },
        now,
      );
    } else if (phase === 'review') {
      const points = game.hands[1].map(barOchko.cardPoints);
      const total =
        points.length === 2 && points.every((p) => p === 11)
          ? 21
          : points.reduce((a, b) => a + b, 0);
      if (checkScore && total !== game.series.declared)
        match = command(match, 0, { type: 'ochko-challenge', round }, now);
      match = command(match, 0, { type: 'ochko-next', round }, now);
    } else {
      now = match.deadline;
    }
  }
  throw Error('Unfinished series at seed ' + seed);
}

const count = 10000;
const stake = 3;
const price = settings.products.find((p) => p.kind === 'card')!.stars;
for (const [stop, checkScore] of [
  [17, false],
  [17, true],
  [15, true],
] as const) {
  let wins = 0,
    draws = 0,
    net = 0;
  for (let i = 1; i <= count; i++) {
    const winner = play(Math.imul(i, 0x9e3779b1) >>> 0, stop, checkScore);
    wins += Number(winner === 0);
    draws += Number(winner === 'draw');
    net += ochkoPayout(stake, winner) - stake;
  }
  const free = (net / count) * settings.cardDays * settings.freeGames;
  const paid = (net / count) * settings.cardDays * settings.cardGames - price;
  console.log({
    stop,
    checkScore,
    wins,
    draws,
    losses: count - wins - draws,
    free,
    paid,
    difference: paid - free,
  });
}
