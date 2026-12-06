import { describe, expect, it } from 'vitest';
import { resolveCosmeticAppearance } from './cosmeticAppearance.js';
const sprites = {
  'ultimate-player-left': '/new/left.webp',
  'ultimate-player-right': '/new/right.webp',
  'ultimate-player-left-shoot': '/new/left-shot.webp',
  'ultimate-player-right-shoot': '/new/right-shot.webp',
  'player-falling': '/new/fall.webp',
  'player-rest': '/new/rest.webp',
  'goalie-ready': '/retro/ready.webp',
  'goalie-save': '/retro/save.webp',
};
describe('cosmetic appearance', () => {
  it('replaces all six player states while preserving size and motion', () => {
    const result = resolveCosmeticAppearance(
      { spriteWidth: 101, restSpriteWidth: 84, baseRotation: 0 },
      {},
      undefined,
      sprites,
    );
    expect(result.player.spriteUrls).toEqual({ left: '/new/left.webp', right: '/new/right.webp' });
    expect(result.player.shotSpriteUrls?.right).toBe('/new/right-shot.webp');
    expect(result.player.stumbleSpriteUrl).toBe('/new/fall.webp');
    expect(result.player.restSpriteUrl).toBe('/new/rest.webp');
    expect(result.player.spriteWidth).toBe(101);
    expect(result.player.restSpriteWidth).toBe(84);
  });
  it('preserves courtyard player and goalie', () => {
    const player = {
      spriteUrls: {
        left: '/sprites/street-player-left.webp',
        right: '/sprites/street-player-right.webp',
      },
    };
    const goalie = { idleSpriteUrl: '/street/goalie.webp' };
    expect(resolveCosmeticAppearance(player, goalie, undefined, sprites)).toEqual({
      player,
      goalie,
    });
  });
  it('uses the home city goalie before retro goalie and retains geometry', () => {
    const result = resolveCosmeticAppearance(
      {},
      { sizeScale: 1.134 },
      '/bonus-games/nhl-cities/arenas/toronto.webp',
      sprites,
    );
    expect(result.goalie).toMatchObject({
      idleSpriteUrl: '/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp',
      saveSpriteUrl: '/bonus-games/nhl-cities/goalkeepers/toronto-save.webp',
      sizeScale: 1.134,
    });
  });
  it('uses retro goalies on the standard stadium and defaults without a selection', () => {
    expect(resolveCosmeticAppearance({}, {}, undefined, sprites).goalie.idleSpriteUrl).toBe(
      '/retro/ready.webp',
    );
    expect(resolveCosmeticAppearance({ spriteWidth: 101 }, {}, undefined, null).player).toEqual({
      spriteWidth: 101,
    });
  });
});
