import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DAILY_GOALKEEPERS, dailyGoalkeeperOptions } from './dailyGoalkeeper.js';
import { PERSPECTIVE_GOALIE_OPTIONS } from './perspectiveActors.js';

describe('shared daily goalkeeper rotation', () => {
  it('includes the standard blue keeper, all 60 bonus keepers and every retro keeper with both poses', () => {
    expect(DAILY_GOALKEEPERS).toHaveLength(69);
    expect(new Set(DAILY_GOALKEEPERS.map(keeper => keeper.idleSpriteUrl)).size).toBe(69);
    const catalog = JSON.parse(readFileSync(resolve('../../artifacts/cosmetics-dev-release/catalog.json'), 'utf8')) as Array<{
      id: string; kind: string; sprites: Record<string, string>; images: Array<{ src: string }>;
    }>;
    for (const product of catalog) {
      const ready = product.kind === 'arena'
        ? product.images.find(image => image.src.startsWith('/bonus-games/'))!.src.replace('/arenas/', '/goalkeepers/').replace('.webp', '-ready.webp')
        : product.sprites['goalie-ready'];
      if (ready) {
        const inDailyRoster = product.kind === 'arena' || product.id === 'uniform-red-machine' || product.id.startsWith('uniform-retro-');
        expect(DAILY_GOALKEEPERS.some(keeper => keeper.idleSpriteUrl?.split('?')[0] === ready)).toBe(inDailyRoster);
      }
    }
    expect(DAILY_GOALKEEPERS.some(keeper => keeper.idleSpriteUrl === PERSPECTIVE_GOALIE_OPTIONS.idleSpriteUrl)).toBe(true);
    for (const keeper of DAILY_GOALKEEPERS) for (const url of [keeper.idleSpriteUrl, keeper.saveSpriteUrl]) {
      expect(existsSync(resolve('public', url!.split('?')[0]!.slice(1)))).toBe(true);
    }
  });

  it('uses the game date independently of device clock, reloads or purchases', () => {
    const expected = dailyGoalkeeperOptions('2026-12-08');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-01-01'));
    const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw Error('unseeded random'); });
    try { expect(dailyGoalkeeperOptions('2026-12-08')).toEqual(expected); }
    finally { clock.mockRestore(); random.mockRestore(); }
  });

  it('changes daily, uses every keeper once per cycle and retains the standard geometry', () => {
    const keepers = Array.from({ length: 70 }, (_, day) => dailyGoalkeeperOptions(new Date(Date.UTC(2026, 11, 8 + day)).toISOString().slice(0, 10)));
    expect(new Set(keepers.slice(0, 69).map(keeper => keeper.idleSpriteUrl)).size).toBe(69);
    expect(keepers[0]).toEqual(keepers[69]);
    for (let day = 0; day < 69; day++) {
      expect(keepers[day]?.idleSpriteUrl).not.toBe(keepers[day + 1]?.idleSpriteUrl);
      expect(keepers[day]).toMatchObject({ sizeScale: PERSPECTIVE_GOALIE_OPTIONS.sizeScale, saveSizeScale: PERSPECTIVE_GOALIE_OPTIONS.saveSizeScale });
    }
  });

  it.each([null, '', 'not-a-date', '2026-02-30'])('uses the standard blue keeper until a valid game date is available: %s', day => {
    expect(dailyGoalkeeperOptions(day)).toEqual(PERSPECTIVE_GOALIE_OPTIONS);
  });
});
