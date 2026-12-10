export const POOL_REACTIONS = ['👍', '👏', '🔥', '😮', '😂', '🤝', '😡', '🎯', '👎', '😎'] as const;
export const POOL_REACTION_DURATION_MS = 3000;
export const POOL_REACTION_COOLDOWN_MS = 3000;
export type PoolReaction = (typeof POOL_REACTIONS)[number];
export interface PoolReactionEvent {
  id: string;
  emoji: PoolReaction;
  actor: number;
  at: number;
}
export interface PoolReactions {
  sequence: number;
  events: (PoolReactionEvent | null)[];
  used: number[];
  lastAt: (number | null)[];
}
export function emptyPoolReactions(players = 2): PoolReactions {
  return {
    sequence: 0,
    events: Array.from({ length: players }, () => null),
    used: Array.from({ length: players }, () => 0),
    lastAt: Array.from({ length: players }, () => null),
  };
}
export function addPoolReaction(
  state: PoolReactions,
  actor: number,
  emoji: PoolReaction,
  id: string,
  now: number,
): PoolReactions {
  if (!Number.isInteger(actor) || actor < 0 || actor >= state.used.length)
    throw new Error('reaction_invalid');
  if (!POOL_REACTIONS.includes(emoji)) throw new Error('reaction_invalid');
  if ((state.used[actor] ?? 0) >= 2) throw new Error('reaction_turn_limit');
  const previous = state.lastAt[actor];
  if (previous != null && now - previous < POOL_REACTION_COOLDOWN_MS)
    throw new Error('reaction_cooldown');
  const next: PoolReactions = {
    sequence: state.sequence + 1,
    events: [...state.events],
    used: [...state.used],
    lastAt: [...state.lastAt],
  };
  next.events[actor] = { id, actor, emoji, at: now };
  next.used[actor] = (next.used[actor] ?? 0) + 1;
  next.lastAt[actor] = now;
  return next;
}
