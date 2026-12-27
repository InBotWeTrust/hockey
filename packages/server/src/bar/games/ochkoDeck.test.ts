import { expect, it } from 'vitest';
import { createPrivateOchko } from './ochkoDeck.js';
it('defaults new character games to five deals instead of a legacy engine',()=>{
 expect(createPrivateOchko(0)).toHaveProperty('series.totalRounds',5);
});

it('keeps the new round pause in private character and online decks', () => {
  for (const character of [true, false]) {
    expect(createPrivateOchko(1000, 17, character)).toHaveProperty('roundPauseMs', 3000);
    expect(createPrivateOchko(1000, 16, character)).not.toHaveProperty('roundPauseMs');
  }
});

it('uses five deals only for new Grigory matches', () => {
  expect(createPrivateOchko(0, 20, true)).toHaveProperty('series.totalRounds', 5);
  expect(createPrivateOchko(0, 20, false)).toHaveProperty('series.totalRounds', 4);
  expect(createPrivateOchko(0, 19, true)).toHaveProperty('series.totalRounds', 4);
});

it('only enables varied bluffs in new Grigory games', () => {
  expect(createPrivateOchko(0)).toHaveProperty('variedBluffs', true);
  expect(createPrivateOchko(0, 26)).not.toHaveProperty('variedBluffs');
  expect(createPrivateOchko(0, 27, false)).not.toHaveProperty('variedBluffs');
});
