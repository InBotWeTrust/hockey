import { createRng } from '@hockey/game-core';
import roster from './daily-goalkeepers.json';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import { versionBonusGameGoalkeeper } from './bonusGameArtwork.js';
import { PERSPECTIVE_GOALIE_OPTIONS } from './perspectiveActors.js';
import type { GoalieOptions } from './renderer/Goalie.js';

export const DAILY_GOALKEEPERS: readonly GoalieOptions[] = [
  PERSPECTIVE_GOALIE_OPTIONS,
  ...roster.bonus.map(base => ({
    ...PERSPECTIVE_GOALIE_OPTIONS,
    idleSpriteUrl: versionBonusGameGoalkeeper(`${base}-ready.webp`),
    saveSpriteUrl: versionBonusGameGoalkeeper(`${base}-save.webp`),
  })),
  ...roster.uniforms.map(base => ({
    ...PERSPECTIVE_GOALIE_OPTIONS,
    idleSpriteUrl: cosmeticArtworkUrl(`${base}-ready.webp`),
    saveSpriteUrl: cosmeticArtworkUrl(`${base}-save.webp`),
  })),
];

// One fixed shuffled cycle gives everyone the same keeper and avoids repeats
// until every design has appeared. Cosmetic selection never enters this seed.
const rotation = [...DAILY_GOALKEEPERS];
const rng = createRng('daily-goalkeeper-rotation-v1');
for (let index = rotation.length - 1; index > 0; index--) {
  const other = rng.range(0, index + 1);
  [rotation[index], rotation[other]] = [rotation[other]!, rotation[index]!];
}

export function dailyGoalkeeperOptions(dayDate: string | null): GoalieOptions {
  if (!dayDate || !/^\d{4}-\d{2}-\d{2}$/.test(dayDate)) return PERSPECTIVE_GOALIE_OPTIONS;
  const date = new Date(`${dayDate}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dayDate) return PERSPECTIVE_GOALIE_OPTIONS;
  const day = Math.floor(date.getTime() / 86_400_000);
  return rotation[((day % rotation.length) + rotation.length) % rotation.length]!;
}
