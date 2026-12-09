import { createHash } from 'node:crypto';
import {
  addPoolReaction,
  type PoolReaction,
  type PoolReactions,
  type Runtime,
  type durak,
} from '@hockey/game-core';
export interface CharacterReactionEvent {
  id: string;
  emoji: PoolReaction;
  dueAt: number;
  strong: boolean;
}
export interface CharacterReactionPlan {
  seed: string;
  budget: number;
  sent: number;
  ambientIndex: number;
  nextAmbientAt: number;
  seenEvent: string | null;
  pending: CharacterReactionEvent | null;
}
const roll = (seed: string) => createHash('sha256').update(seed).digest().readUInt32BE(0);
export function createCharacterReactionPlan(seed: string, now: number): CharacterReactionPlan {
  return {
    seed,
    budget: roll(`${seed}:budget`) % 6,
    sent: 0,
    ambientIndex: 0,
    nextAmbientAt: now + 18000 + (roll(`${seed}:first`) % 15001),
    seenEvent: null,
    pending: null,
  };
}
export function queueCharacterReaction(
  plan: CharacterReactionPlan,
  event: CharacterReactionEvent,
): CharacterReactionPlan {
  if (plan.seenEvent === event.id || plan.sent >= plan.budget) return plan;
  const next = { ...plan, seenEvent: event.id };
  if (!event.strong && roll(`${plan.seed}:${event.id}:chance`) % 100 >= 65) return next;
  // One pending event at a time; a new action may replace an older reaction that could not be shown.
  return { ...next, pending: event };
}
export function tickCharacterReaction(
  plan: CharacterReactionPlan,
  reactions: PoolReactions,
  now: number,
  ambientAllowed: boolean,
): { plan: CharacterReactionPlan; reactions: PoolReactions } {
  let next = plan;
  if (next.sent >= next.budget)
    return { plan: next.pending ? { ...next, pending: null } : next, reactions };
  if (ambientAllowed && !next.pending && now >= next.nextAmbientAt) {
    const index = next.ambientIndex + 1;
    next = {
      ...next,
      ambientIndex: index,
      nextAmbientAt: now + 22000 + (roll(`${next.seed}:wait:${index}`) % 20001),
    };
    if (roll(`${next.seed}:ambient:${index}`) % 100 < 45) {
      const palette: PoolReaction[] = ['👍', '😎', '🤝', '😮'];
      next = {
        ...next,
        pending: {
          id: `ambient-${index}`,
          emoji: palette[roll(`${next.seed}:emoji:${index}`) % palette.length]!,
          dueAt: now,
          strong: false,
        },
      };
    }
  }
  const event = next.pending;
  if (!event || now < event.dueAt) return { plan: next, reactions };
  // Never replay stale celebrations after an offline gap.
  if (now - event.dueAt > 10000) return { plan: { ...next, pending: null }, reactions };
  try {
    const updated = addPoolReaction(reactions, 1, event.emoji, `npc:${plan.seed}:${event.id}`, now);
    return {
      plan: {
        ...next,
        pending: null,
        sent: next.sent + 1,
        nextAmbientAt: Math.max(next.nextAmbientAt, now + 18000),
      },
      reactions: updated,
    };
  } catch {
    return { plan: next, reactions };
  }
}
export function observeCharacterAction(
  before: Runtime,
  after: Runtime,
  now: number,
  gameNow: number,
): CharacterReactionEvent | null {
  if (
    before.game === after.game ||
    before.game.winner !== null ||
    after.reason === 'surrender' ||
    after.reason === 'technical' ||
    after.reason === 'inactivity'
  )
    return null;
  const feedback = after.feedback;
  let emoji: PoolReaction | undefined,
    strong = false;
  if (after.game.winner === 0) {
    emoji = '👏';
    strong = true;
  } else if (feedback?.actor === 0) {
    if (feedback.type === 'dart' && !feedback.bust && (feedback.points ?? 0) >= 40) {
      emoji = '🎯';
      strong = (feedback.points ?? 0) >= 60;
    }
    if (feedback.type === 'shot' && !feedback.foul && after.game.kind === 'billiards') {
      const group = after.game.groups[0];
      const count = (feedback.pocketed ?? []).filter(
        (id) => id > 0 && id !== 8 && (group === null || (id < 8 ? 'solids' : 'stripes') === group),
      ).length;
      if (count > 0) {
        emoji = count >= 2 ? '🔥' : '👍';
        strong = count >= 2;
      }
    }
    if (feedback.type === 'checkers' && (feedback.captured ?? 0) > 0) {
      emoji = (feedback.captured ?? 0) >= 2 ? '😮' : '👏';
      strong = (feedback.captured ?? 0) >= 2;
    }
    if (feedback.type === 'naval-attack' && (feedback.points ?? 0) > 0) {
      emoji = '🎯';
    }
  }
  if (
    after.game.kind === 'ochko' &&
    before.game.kind === 'ochko' &&
    after.game.scores[0] === 21 &&
    before.game.scores[0] !== 21
  ) {
    emoji = '😮';
    strong = true;
  }
  if (!emoji) return null;
  return {
    id: `${after.revision}:${feedback?.type ?? 'result'}`,
    emoji,
    strong,
    dueAt: now + Math.max(0, after.animationUntil - gameNow),
  };
}
export function observeMariaAction(
  before: durak.Game,
  after: durak.Game,
  now: number,
): CharacterReactionEvent | null {
  let emoji: PoolReaction | undefined,
    strong = false;
  if (before.result === null && after.result === 0) {
    emoji = '👏';
    strong = true;
  } else if (
    before.phase === 'defend' &&
    before.attacker === 1 &&
    after.phase === 'attack' &&
    after.hands[0].length <= before.hands[0].length &&
    before.table.length >= 2
  ) {
    emoji = '👍';
    strong = before.table.length >= 4;
  } else if (before.hands[0].length - after.hands[0].length >= 2) {
    emoji = '🔥';
  }
  return emoji ? { id: `cards-${after.revision}`, emoji, strong, dueAt: now + 400 } : null;
}
