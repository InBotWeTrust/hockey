import { it, expect } from 'vitest';
import { addPoolReaction, emptyPoolReactions } from '../../src/barGames/poolReactions.js';
it('limits each sender to two reactions per turn and three seconds apart without mutating state', () => {
  const empty = emptyPoolReactions();
  const first = addPoolReaction(empty, 0, '👍', 'a', 1000);
  expect(empty.used).toEqual([0, 0]);
  expect(() => addPoolReaction(first, 0, '🔥', 'b', 3999)).toThrow('reaction_cooldown');
  const second = addPoolReaction(first, 0, '🔥', 'b', 4000);
  expect(() => addPoolReaction(second, 0, '😡', 'c', 9000)).toThrow('reaction_turn_limit');
  expect(addPoolReaction(second, 1, '🎯', 'd', 3000).used).toEqual([2, 1]);
});
it('resets turn allowance without bypassing the cross-turn cooldown', () => {
  const first = addPoolReaction(emptyPoolReactions(), 0, '👍', 'a', 1000);
  const reset = { ...first, used: [0, 0] as [number, number] };
  expect(() => addPoolReaction(reset, 0, '🔥', 'b', 2000)).toThrow('reaction_cooldown');
  expect(addPoolReaction(reset, 0, '🔥', 'b', 4000).used[0]).toBe(1);
});
it('initializes all six seats independently at a shared card table',()=>{
 const state=emptyPoolReactions(6);
 expect(state.lastAt).toHaveLength(6);
 const next=addPoolReaction(state,5,'🤝','seat-six',1000);
 expect(next.used).toEqual([0,0,0,0,0,1]);
 expect(next.events[5]?.actor).toBe(5);
});
