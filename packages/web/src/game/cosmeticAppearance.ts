import type { PlayerOptions } from './renderer/Player.js';
import type { GoalieOptions } from './renderer/Goalie.js';
export function resolveCosmeticAppearance(
  player: PlayerOptions,
  goalie: GoalieOptions,
  background: string | undefined,
  sprites: Record<string, string> | null,
) {
  if (Object.values(player.spriteUrls ?? {}).some((url) => url.includes('street-player')))
    return { player, goalie };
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
          ...player,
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
      : player;
  const city = background?.match(
    /^(\/bonus-games\/(?:nhl-cities|hockey-cities|world-tour))\/arenas\/([^/]+)\.webp$/,
  );
  const nextGoalie: GoalieOptions = city
    ? {
        ...goalie,
        idleSpriteUrl: `${city[1]}/goalkeepers/${city[2]}-ready.webp`,
        saveSpriteUrl: `${city[1]}/goalkeepers/${city[2]}-save.webp`,
      }
    : sprites?.['goalie-ready'] && sprites['goalie-save']
      ? { ...goalie, idleSpriteUrl: sprites['goalie-ready'], saveSpriteUrl: sprites['goalie-save'] }
      : goalie;
  return { player: nextPlayer, goalie: nextGoalie };
}
