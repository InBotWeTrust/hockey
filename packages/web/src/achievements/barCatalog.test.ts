import { describe, expect, it } from 'vitest';
import { buildBarAchievements, barAchievementDefinitions } from './barCatalog.js';
it('defines four foul comeback levels', () => {
  const task = barAchievementDefinitions.find((x) => x.id === 'bar-11-character')!;
  expect(task.levels.map((x) => x.stars)).toEqual([3, 5, 8, 12]);
});
describe('bar achievement catalogue', () => {
  it('contains every separate mode and reward stage from the agreed list', () => {
    expect(barAchievementDefinitions).toHaveLength(103);
    expect(new Set(barAchievementDefinitions.map((x) => x.id)).size).toBe(103);
    expect(barAchievementDefinitions.reduce((n, x) => n + x.levels.length, 0)).toBe(290);
    expect(
      barAchievementDefinitions.reduce((n, x) => n + x.levels.reduce((s, l) => s + l.stars, 0), 0),
    ).toBe(10589);
  });
  it('defines five scoring-run levels for both accessible billiards modes', () => {
    for (const mode of ['character', 'online']) {
      const task = buildBarAchievements('beginner').find((x) => x.id === 'bar-56-' + mode)!;
      expect(task.accessRequirement).toBeUndefined();
      const definition = barAchievementDefinitions.find((x) => x.id === task.id)!;
      expect(definition.game).toBe('billiards');
      expect(definition.levels.map((x) => x.target)).toEqual([3, 4, 5, 6, 7]);
      expect(definition.levels.map((x) => x.stars)).toEqual([3, 5, 8, 12, 20]);
    }
  });
  it('keeps double and triple pocketing as separate one-off tasks in both modes', () => {
    for (const mode of ['character', 'online'])
      for (const [number, stars] of [
        [57, 5],
        [58, 10],
      ]) {
        const task = barAchievementDefinitions.find((x) => x.id === 'bar-' + number + '-' + mode)!;
        expect(task.game).toBe('billiards');
        expect(task.levels).toHaveLength(1);
        expect(task.levels[0]?.stars).toBe(stars);
      }
  });
  it('hides Elina from the player list for both statuses', () => {
    for (const status of ['beginner', 'amateur'] as const) {
      const cards = buildBarAchievements(status);
      expect(cards.some((card) => card.id === 'bar-53-social')).toBe(false);
      expect(JSON.stringify(cards)).not.toMatch(/Элин|bar-elina/i);
    }
  });
  it('redacts inaccessible characters before the UI receives beginner cards', () => {
    const cards = buildBarAchievements('beginner');
    const hidden = cards.filter((x) => x.accessRequirement);
    expect(hidden.length).toBeGreaterThan(0);
    for (const x of hidden) {
      expect(JSON.stringify(x)).not.toMatch(/Арсенич|Тимофей|Мария|Элина|шашк|дурак|морской/iu);
      expect(x.title).toBe('Неизвестное задание');
      expect(x.rewardStars).toBe(0);
      expect(x.isClaimable).toBe(false);
      expect(x.requirement).toBe('Доступно со статуса «Любитель»');
    }
  });
  it('opens the entire catalogue for amateurs and preserves exact pool margins', () => {
    const cards = buildBarAchievements('amateur');
    expect(cards.every((x) => !x.accessRequirement)).toBe(true);
    const pool = barAchievementDefinitions.find((x) => x.number === 9);
    expect(pool?.levels.map((x) => x.target)).toEqual([3, 4, 5, 6]);
    expect(pool?.levels.map((x) => x.stars)).toEqual([3, 5, 8, 12]);
    expect(barAchievementDefinitions.find((x) => x.number === 38)?.levels).toHaveLength(2);
    expect(barAchievementDefinitions.find((x) => x.number === 4)?.levels[0]?.target).toBe(9);
  });
});
