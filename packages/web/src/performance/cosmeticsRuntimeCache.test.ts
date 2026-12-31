import { afterEach, expect, it, vi } from 'vitest';
import { cosmeticsRuntimeCache } from './cosmeticsRuntimeCache.js';
afterEach(() => { vi.unstubAllGlobals(); });
it('caches requested wardrobe images and fetch-loaded player textures, but excludes APIs and external files', () => {
  vi.stubGlobal('self', {location: {origin: 'https://dev.ultimatehockey.ru'}});
  const matches = (path: string) => cosmeticsRuntimeCache.urlPattern({url: new URL(path, self.location.origin)});
  expect(matches('/shop/cosmetics/uniforms/red-machine/ultimate-player-left.webp?v=abc')).toBe(true);
  for (const pose of ['stick','glove','impact','fall']) {
    expect(matches('/shop/cosmetics/uniforms/start/goalie-'+pose+'.webp?v=123')).toBe(true);
  }
  expect(matches('/bar/games/cues/carbon-blue-v1.webp')).toBe(true);
  expect(matches('/shop/products/bar-pool-cue-carbon-blue-v1.webp')).toBe(true);
  expect(matches('/locker-room/v1/amateur.webp?v=abc')).toBe(true);
  expect(matches('/bonus-games/nhl-cities/arenas/toronto.webp')).toBe(true);
  expect(matches('/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp')).toBe(true);
  expect(matches('/api/cosmetics')).toBe(false);
  expect(matches('https://external.test/locker-room/v1/amateur.webp')).toBe(false);
  expect(cosmeticsRuntimeCache.options.expiration.maxEntries).toBeLessThanOrEqual(160);
  expect(cosmeticsRuntimeCache.options.cacheableResponse.statuses).toEqual([200]);
});
