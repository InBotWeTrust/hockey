import { describe, expect, it } from 'vitest';
import { replayAchievementStages } from '../../src/ops/achievementStageReplay.js';
const definitions = [3, 5, 7].map((total, i) => ({
  stage: i + 1,
  target: total,
  reward: { currency: 0, stars: (i + 1) * 5, experience: (i + 1) * 5, tokens: 0 },
}));
const attempt = (key: string, at: number, value: number) => ({
  kind: 'attempt' as const,
  key,
  at,
  startedAt: at - 1,
  value,
});
const claim = (at: number) => ({ kind: 'claim' as const, at });
describe('evidence-led fresh stage replay', () => {
  it('ignores automatic claims and rebases a later legitimate game to the next valid level', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), claim(11), claim(12), attempt('m2', 20, 7), claim(21)],
      0,
    );
    expect(r.claimed.map((s) => [s.stage, s.sourceKey, s.claimedAt])).toEqual([
      [1, 'm1', 11],
      [2, 'm2', 21],
    ]);
    expect(r.expectedPaid.stars).toBe(15);
    expect(r.active).toMatchObject({ stage: 3, openedAt: 21, completedAt: null });
  });
  it('does not consume another revision of a used match', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), claim(11), { ...attempt('m1', 12, 7), startedAt: 9 }, claim(13)],
      0,
    );
    expect(r.claimed).toHaveLength(1);
    expect(r.active?.completedAt).toBeNull();
  });
  it('keeps a legitimately completed unclaimed level and independent fresh attempts', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), claim(11), attempt('m2', 20, 5)],
      0,
    );
    expect(r.active).toMatchObject({ stage: 2, completedAt: 20, sourceKey: 'm2' });
    expect(r.expectedPaid.stars).toBe(5);
  });
  it('ignores a game started before the level opened even when settled later', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), claim(11), { ...attempt('m2', 20, 7), startedAt: 9 }],
      0,
    );
    expect(r.active?.completedAt).toBeNull();
  });
  it('does not invent a completion from distinct inadequate attempts or future exact margins', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), attempt('m2', 20, 3), claim(21)],
      0,
      true,
    );
    expect(r.claimed).toHaveLength(1);
    expect(r.claimed[0]?.sourceKey).toBe('m2');
    expect(r.active?.completedAt).toBeNull();
  });
  it('requires a new attempt after a claim even if a high result arrived while reward waited', () => {
    const r = replayAchievementStages(
      definitions,
      [attempt('m1', 10, 7), attempt('m2', 20, 7), claim(21), claim(22)],
      0,
    );
    expect(r.claimed).toHaveLength(1);
  });
});
