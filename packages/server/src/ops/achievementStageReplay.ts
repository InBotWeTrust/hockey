/** Pure replay of proven attempt observations and original reward-claim actions. */
export interface StageReward {
  currency: number;
  stars: number;
  experience: number;
  tokens: number;
}
export interface ReplayDefinition {
  stage: number;
  target: number;
  reward: StageReward;
}
export type ReplayEvent =
  | { kind: 'attempt'; key: string; at: number; startedAt: number; value: number }
  | { kind: 'claim'; at: number };
export interface ReplayedStage {
  stage: number;
  openedAt: number;
  progress: number;
  completedAt: number | null;
  sourceKey: string | null;
  claimedAt: number | null;
  reward: StageReward;
}
export function replayAchievementStages(
  definitions: ReplayDefinition[],
  events: ReplayEvent[],
  openedAt: number,
  exact = false,
) {
  if (
    !definitions.length ||
    definitions.some((d, i) => d.stage !== i + 1 || !Number.isSafeInteger(d.target))
  )
    throw new Error('Replay requires a contiguous validated ladder');
  const expectedPaid: StageReward = { currency: 0, stars: 0, experience: 0, tokens: 0 };
  const claimed: ReplayedStage[] = [];
  const used = new Set<string>();
  const open = (index: number, at: number): ReplayedStage | null => {
    const d = definitions[index];
    return d
      ? {
          stage: d.stage,
          openedAt: at,
          progress: 0,
          completedAt: null,
          sourceKey: null,
          claimedAt: null,
          reward: d.reward,
        }
      : null;
  };
  let active = open(0, openedAt);
  for (const event of [...events].sort((a, b) => a.at - b.at || (a.kind === 'attempt' ? -1 : 1))) {
    if (!active || event.at < active.openedAt) continue;
    if (event.kind === 'attempt') {
      if (
        active.completedAt !== null ||
        used.has(event.key) ||
        (active.stage > 1 && event.startedAt < active.openedAt)
      )
        continue;
      if (!Number.isSafeInteger(event.value) || event.value < 0)
        throw new Error('Invalid attempt value');
      active.progress = Math.max(active.progress, event.value);
      const target = definitions[active.stage - 1]!.target;
      if (exact ? event.value === target : event.value >= target) {
        active.completedAt = event.at;
        active.sourceKey = event.key;
        used.add(event.key);
      }
    } else if (active.completedAt !== null) {
      active.claimedAt = event.at;
      claimed.push(active);
      for (const key of ['currency', 'stars', 'experience', 'tokens'] as const)
        expectedPaid[key] += active.reward[key];
      active = open(active.stage, event.at);
    }
  }
  return { claimed, active, expectedPaid };
}
