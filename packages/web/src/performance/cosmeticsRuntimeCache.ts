/** Must remain self-contained: Workbox serializes this matcher into the worker. */
export const cosmeticsRuntimeCache = {
  urlPattern: ({ url }: { url: URL }): boolean =>
    url.origin === self.location.origin && /^\/(?:shop\/cosmetics|shop\/products|bar\/games\/cues|locker-room|bonus-games\/(?:nhl-cities|hockey-cities|world-tour)\/(?:arenas|goalkeepers))\/.+\.webp$/.test(url.pathname),
  handler: 'CacheFirst' as const,
  options: {
    cacheName: 'hockey-cosmetics-v1',
    cacheableResponse: { statuses: [200] },
    expiration: { maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
  },
};
