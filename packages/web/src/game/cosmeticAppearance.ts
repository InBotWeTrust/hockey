import type { PlayerOptions } from './renderer/Player.js';
import type { GoalieOptions } from './renderer/Goalie.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import { PERSPECTIVE_PLAYER_OPTIONS } from './perspectiveActors.js';

export type CosmeticAppearanceMode = 'all' | 'player-only' | 'none' | 'training';

export function resolveCosmeticAppearance(
  player: PlayerOptions,
  goalie: GoalieOptions,
  background: string | undefined,
  sprites: Record<string, string> | null,
  opponentSprites?: Record<string, string> | null,
  mode: CosmeticAppearanceMode = 'all',
) {
  if (mode === 'none' || (mode !== 'training' && Object.values(player.spriteUrls ?? {}).some((url) => url.includes('street-player'))))
    return { player, goalie };
  const basePlayer = mode === 'training' ? {
    ...player,
    spriteUrls: PERSPECTIVE_PLAYER_OPTIONS.spriteUrls,
    shotSpriteUrls: PERSPECTIVE_PLAYER_OPTIONS.shotSpriteUrls,
  } : player;
  const nextPlayer: PlayerOptions =
    sprites &&
    [
      'ultimate-player-left',
      'ultimate-player-right',
      'ultimate-player-left-shoot',
      'ultimate-player-right-shoot',
      'player-falling',
      'player-rest',
    ].every((k) => sprites[k])
      ? {
          ...basePlayer,
          spriteUrls: {
            left: sprites['ultimate-player-left']!,
            right: sprites['ultimate-player-right']!,
          },
          shotSpriteUrls: {
            left: sprites['ultimate-player-left-shoot']!,
            right: sprites['ultimate-player-right-shoot']!,
          },
          stumbleSpriteUrl: sprites['player-falling']!,
          restSpriteUrl: sprites['player-rest']!,
          stumbleSpriteUrls: undefined,
          restSpriteUrls: undefined,
        }
      : basePlayer;
  // Bonus attempts own their goalkeeper URLs, cache revisions and visual framing.
  if (mode === 'player-only') return { player: nextPlayer, goalie };
  const city = background?.split(/[?#]/)[0]?.match(
    /^(\/bonus-games\/(?:nhl-cities|hockey-cities|world-tour))\/arenas\/([^/]+)\.webp$/,
  );
  const keeperSprites = opponentSprites === undefined ? sprites : opponentSprites;
  const selectedKeeper = keeperSprites?.['goalie-ready'] && keeperSprites['goalie-save']
    ? {
        ...goalie,
        idleSpriteUrl: cosmeticArtworkUrl(keeperSprites['goalie-ready']),
        saveSpriteUrl: cosmeticArtworkUrl(keeperSprites['goalie-save']),
      }
    : null;
  const cityKeeper: GoalieOptions | null = city
    ? {
        ...goalie,
        idleSpriteUrl: `${city[1]}/goalkeepers/${city[2]}-ready.webp`,
        saveSpriteUrl: `${city[1]}/goalkeepers/${city[2]}-save.webp`,
      }
    : null;
  const nextGoalie = opponentSprites === undefined
    ? cityKeeper ?? selectedKeeper ?? goalie
    : selectedKeeper ?? cityKeeper ?? goalie;
  return { player: nextPlayer, goalie: nextGoalie };
}
