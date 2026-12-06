import versions from './cosmetic-artwork-versions.json';

/** Content versions invalidate both the browser and service-worker image cache. */
export function cosmeticArtworkUrl(url: string): string {
  const [pathname] = url.split(/[?#]/);
  const digest = (versions as Record<string, string>)[pathname ?? ''];
  if (!digest) return url;
  const parsed = new URL(url, 'https://artwork.invalid');
  parsed.searchParams.set('v', digest);
  return parsed.pathname + parsed.search + parsed.hash;
}
