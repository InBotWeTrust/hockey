import type { CSSProperties } from 'react';

export const AMATEUR_DAILY_COURT_BACKGROUND = '/sprites/amateur-central-empty-2ef71ce6f102.webp';
export const AMATEUR_DUEL_COURT_BACKGROUND = '/sprites/amateur-central-half-c950229b0ea9.webp';
export const AMATEUR_TOURNAMENT_COURT_BACKGROUND =
  '/sprites/amateur-central-full-6b9cc1c314c7.webp';
export const LONG_COURT_RINK_ASPECT_RATIO = '1212 / 2000';
export const LONG_COURT_GAME_LAYER_STYLE: CSSProperties = {
  top: '24.55%',
  height: '74.2%',
  bottom: 'auto',
};

export function amateurDuelCourtBackground(match: {
  source: string;
  arena: { artwork_url: string };
}): string {
  const standard = ['/sprites/arena-ice-court.webp', '/sprites/arena-ice-court-v2.webp'].includes(
    match.arena.artwork_url,
  );
  if (!standard) return match.arena.artwork_url;
  return match.source === 'tournament'
    ? AMATEUR_TOURNAMENT_COURT_BACKGROUND
    : AMATEUR_DUEL_COURT_BACKGROUND;
}
