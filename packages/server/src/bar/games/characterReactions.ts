import { emptyPoolReactions, type Runtime } from '@hockey/game-core';
import {
  createCharacterReactionPlan,
  observeCharacterAction,
  queueCharacterReaction,
  tickCharacterReaction,
} from '../characterReactions.js';
import type { MatchRow } from './admission.js';
export function updateCharacterReactions(
  row: MatchRow,
  now: number,
  gameNow: number,
  before?: Runtime,
  transitions?: Array<[Runtime, Runtime]>,
): boolean {
  if (!row.character || row.data.ready || row.data.rulesClock?.pausedAt != null) return false;
  if (row.ended_at && !row.data.characterReactions) return false;
  const previous = row.data.characterReactions;
  let plan = previous ?? createCharacterReactionPlan(`${row.id}:${row.character}`, now);
  for (const [from, to] of transitions?.length
    ? transitions
    : before
      ? [[before, row.data.runtime] as [Runtime, Runtime]]
      : []) {
    const event = observeCharacterAction(from, to, now, gameNow);
    if (event) plan = queueCharacterReaction(plan, event);
  }
  const reactions = row.data.poolReactions ?? emptyPoolReactions();
  const result = tickCharacterReaction(
    plan,
    reactions,
    now,
    row.data.runtime.game.winner === null && gameNow >= row.data.runtime.animationUntil,
  );
  row.data.characterReactions = result.plan;
  if (result.reactions !== reactions) row.data.poolReactions = result.reactions;
  return result.plan !== previous || result.reactions !== reactions;
}
