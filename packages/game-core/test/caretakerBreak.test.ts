import {expect,it} from 'vitest';
import {caretakerBreakReadyAt} from '../src/caretaker/drift.js';

it.each([[300,60],[105,60],[90,45],[70,25],[61,16],[60,0],[50,0],[0,0]])(
  'shortens %i seconds remaining to %i seconds', (remaining, expected) => {
    const now=300000;
    expect(caretakerBreakReadyAt(now+remaining*1000,now)).toBe(now+expected*1000);
  },
);
it('preserves an already expired break deadline',()=>{
  expect(caretakerBreakReadyAt(300000,310000)).toBe(300000);
});
