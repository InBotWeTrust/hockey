import { it, expect } from 'vitest';
import { emptyPoolReactions, createMatch } from '@hockey/game-core';
import {
  createCharacterReactionPlan,
  queueCharacterReaction,
  tickCharacterReaction,
  observeCharacterAction,
} from './characterReactions.js';
it('has a stable random allowance including zero and five, never exceeding five', () => {
  const budgets = new Set(
    Array.from({ length: 100 }, (_, i) => createCharacterReactionPlan(`game-${i}`, 0).budget),
  );
  expect(budgets.has(0)).toBe(true);
  expect(budgets.has(5)).toBe(true);
  expect(createCharacterReactionPlan('game', 0)).toEqual(createCharacterReactionPlan('game', 0));
});
it('delays an event until its animation ends and records it only once', () => {
  const plan = { ...createCharacterReactionPlan('a', 0), budget: 5 };
  const queued = queueCharacterReaction(plan, {
    id: 'shot-1',
    emoji: '🔥',
    dueAt: 5000,
    strong: true,
  });
  const early = tickCharacterReaction(queued, emptyPoolReactions(), 4999, false);
  expect(early.reactions.events[1]).toBeNull();
  const shown = tickCharacterReaction(early.plan, early.reactions, 5000, false);
  expect(shown.reactions.events[1]?.emoji).toBe('🔥');
  expect(shown.plan.sent).toBe(1);
  expect(
    queueCharacterReaction(shown.plan, { id: 'shot-1', emoji: '🔥', dueAt: 6000, strong: true }),
  ).toBe(shown.plan);
  expect(tickCharacterReaction(shown.plan, shown.reactions, 6000, false).plan.sent).toBe(1);
});
it('keeps cooldown and per-turn limits and never exceeds its match allowance', () => {
  let plan = { ...createCharacterReactionPlan('a', 0), budget: 2 },
    state = emptyPoolReactions();
  for (let i = 0; i < 8; i++) {
    state = { ...state, used: [0, 0] };
    plan = queueCharacterReaction(plan, {
      id: `shot-${i}`,
      emoji: '👏',
      dueAt: i * 5000,
      strong: true,
    });
    const next = tickCharacterReaction(plan, state, i * 5000, false);
    plan = next.plan;
    state = next.reactions;
  }
  expect(plan.sent).toBe(2);
  expect(state.sequence).toBe(2);
  const zero = { ...createCharacterReactionPlan('none', 0), budget: 0 };
  expect(
    tickCharacterReaction(
      queueCharacterReaction(zero, { id: 'win', emoji: '🤝', dueAt: 0, strong: true }),
      emptyPoolReactions(),
      100000,
      true,
    ).reactions.sequence,
  ).toBe(0);
});
it('does not make ambient reactions on paused or ended games', () => {
  const plan = { ...createCharacterReactionPlan('a', 0), budget: 5, nextAmbientAt: 0 };
  expect(tickCharacterReaction(plan, emptyPoolReactions(), 100000, false).plan.sent).toBe(0);
});

it('sometimes emits ambient reactions but remains within its random match budget', () => {
  let plan = { ...createCharacterReactionPlan('ambient-test', 0), budget: 5, nextAmbientAt: 0 },
    state = emptyPoolReactions();
  for (let i = 0; i < 30; i++) {
    state = { ...state, used: [0, 0] };
    const next = tickCharacterReaction(plan, state, i * 45000, true);
    plan = next.plan;
    state = next.reactions;
  }
  expect(plan.sent).toBeGreaterThan(0);
  expect(plan.sent).toBeLessThanOrEqual(5);
});
it('reacts to good human actions and ignores aiming, fouls and opponent actions', () => {
  const before = createMatch('billiards', 0, 0, false, 1);
  const after = {
    ...before,
    game: { ...before.game },
    feedback: { type: 'shot' as const, actor: 0 as const, pocketed: [1, 2], foul: false },
    revision: 1,
    animationUntil: 5000,
  };
  expect(observeCharacterAction(before, after, 1000, 1000)).toMatchObject({
    emoji: '🔥',
    dueAt: 5000,
    strong: true,
  });
  expect(
    observeCharacterAction(
      before,
      { ...after, feedback: { ...after.feedback, foul: true } },
      1000,
      1000,
    ),
  ).toBeNull();
  expect(
    observeCharacterAction(
      before,
      { ...after, feedback: { ...after.feedback, actor: 1 } },
      1000,
      1000,
    ),
  ).toBeNull();
  expect(observeCharacterAction(before, { ...before, revision: 1 }, 1000, 1000)).toBeNull();
});
