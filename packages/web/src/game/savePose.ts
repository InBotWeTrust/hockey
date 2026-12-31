import pockets from './glovePockets.json';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork';
import sides from './goalkeeperSides.json';

export type SavePose = 'stick' | 'save' | 'glove';
export type SaveBox = { centerX: number; xMin: number; xMax: number };

export function savePose(delta: number, pad: number): SavePose {
  return Math.abs(delta) <= pad ? 'save' : delta < 0 ? 'stick' : 'glove';
}

export function contactPose(puckX: number, box: SaveBox): SavePose {
  // Practice uses a pad radius of 0.1 of the base width for a 0.7-wide contact zone.
  return savePose(puckX - box.centerX, (box.xMax - box.xMin) / 7);
}

export function saveText(pose: SavePose) {
  return pose === 'stick'
    ? 'Уверенная игра блином'
    : pose === 'glove'
      ? 'Точно в ловушку!'
      : 'Вратарь на месте!';
}

export function sideUrl(base: string, pose: 'stick' | 'glove') {
  const path = base.split(/[?#]/)[0]!;
  const pair = (sides as Record<string, Record<'stick' | 'glove', string>>)[path];
  if (pair) return pair[pose];
  if (!path.startsWith('/shop/cosmetics/uniforms/') || !path.endsWith('/goalie-save.webp')) return;
  const url = path.replace('goalie-save.webp', 'goalie-' + pose + '.webp');
  const versioned = cosmeticArtworkUrl(url);
  return versioned === url ? undefined : versioned;
}

// Measured from the upper-left corner of each transparent glove frame.
export function glovePocket(url: string): readonly number[] {
  return (pockets as Record<string, number[]>)[url.split(/[?#]/)[0]!] ?? [0.85, 0.32];
}
