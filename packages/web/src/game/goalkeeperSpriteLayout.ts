import layouts from './goalkeeperSpriteLayouts.json';

export interface GoalkeeperSpriteLayout {
  scale: number;
  offsetX: number;
  offsetY: number;
}

const unmodified: GoalkeeperSpriteLayout = { scale: 1, offsetX: 0, offsetY: 0 };

/** Normalize authored silhouettes, not canvas dimensions or gameplay hitboxes. */
export function goalkeeperSpriteLayout(url: string): GoalkeeperSpriteLayout {
  const path = url.split(/[?#]/)[0] ?? '';
  return (layouts as Record<string, GoalkeeperSpriteLayout>)[path] ?? unmodified;
}
