import { describe, expect, it, vi } from 'vitest';
import {
  bonusGameArtworkUrls,
  preloadArtwork,
  preloadCriticalArtwork,
  preloadStartupArtwork,
  profileArtworkUrls,
  shopArtworkUrls,
  startupArtworkUrls,
} from './artworkCache.js';
import type { BonusGameCard } from '../api/bonusGames.js';
import type { InventoryItem, InventoryState } from '../api/inventory.js';
import type { ProfileData } from '../screens/profileTypes.js';

function inventoryItem(overrides: Partial<InventoryItem>): InventoryItem {
  return {
    id: 'item',
    kind: 'stick',
    title: 'Предмет',
    description: '',
    imageUrl: null,
    currencyPrice: 0,
    chargesPerPurchase: 1,
    rarity: 'common',
    powerScore: 0,
    duelPeriodCost: 0,
    chargesAvailable: 1,
    chargesReserved: 0,
    ...overrides,
  };
}

function profileWithArtwork(): ProfileData {
  return {
    id: 'player-1',
    registeredAt: '2026-09-17T00:00:00.000Z',
    displayName: 'Игрок',
    avatarUrl: '/avatars/player.webp',
    grip: 'right',
    competitionLevel: 'beginner',
    beginnerOnboardingCompleted: false,
    amateurUnlockGoalsRequired: 300,
    stats: { shots: 0, goals: 0, accuracy: 0, playStreakDays: 0 },
    achievements: [
      {
        id: 'achievement-1',
        photoUrl: '/achievements/first-goal.webp',
        title: 'Первая шайба',
        description: '',
        requirement: '',
        isUnlocked: true,
      },
    ],
  };
}

function inventoryWithSelectedEquipment(): InventoryState {
  return {
    balances: { tokens: 0, stars: 0 },
    equipped: {
      stickItemId: 'stick-1',
      skatesItemId: 'skates-1',
      nutritionItemId: 'nutrition-1',
    },
    items: {
      stick: [inventoryItem({ id: 'stick-1', kind: 'stick', imageUrl: '/inventory/stick.webp' })],
      skates: [
        inventoryItem({
          id: 'skates-1',
          kind: 'skates',
          imageUrl: '/inventory/skates-custom.webp',
        }),
      ],
      nutrition: [
        inventoryItem({
          id: 'nutrition-1',
          kind: 'nutrition',
          imageUrl: '/inventory/nutrition-custom.webp',
        }),
      ],
      recovery: [
        inventoryItem({
          id: 'recovery-1',
          kind: 'recovery',
          imageUrl: '/inventory/recovery.webp',
        }),
      ],
    },
  };
}

describe('preloadArtwork', () => {
  it('warms the featured bonus game preview before entering the play screen', () => {
    const game = {
      id: 'beach',
      skill_code: 'speed',
      sort_order: 1,
      preview_artwork_url: '/bonus-games/previews/beach.webp',
      arena: { thumbnail_url: '/bonus-games/arenas/beach.webp' },
    } as BonusGameCard;

    expect(bonusGameArtworkUrls([game], 'speed', 'beach')).toEqual([
      '/bonus-games/arenas/featured/beach.webp?v=20261001-nhl-city-tours-v1',
      '/bonus-games/previews/beach.webp?v=20261001-nhl-city-tours-v1',
    ]);
  });

  it('does not download obsolete section and profile cards at startup', () => {
    const created: Array<{ src: string }> = [];
    vi.stubGlobal('Image', vi.fn(() => {
      const image = { src: '' };
      created.push(image);
      return image;
    }));
    try {
      preloadCriticalArtwork();
      const urls = created.map(image => image.src);
      for (const url of ['/modes/shop-retail-v2.webp', '/modes/amateur-game-v3.webp',
        '/modes/pro-game.webp', '/bonus-games/section-card-v5.webp',
        ...['stats', 'equipment', 'achievements', 'arena', 'settings'].map(name => `/profile/${name}-card-art.png`)]) {
        expect(urls).not.toContain(url);
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('collects the shop overview and only the open category artwork', () => {
    expect(shopArtworkUrls(inventoryWithSelectedEquipment(), 'recovery')).toEqual([
      '/section-panoramas/shop-v1.webp',
        ...Array.from({length:5},(_,i)=>`/section-panoramas/shop-${i}.webp`),
      cosmeticArtworkUrl('/shop/cosmetics/uniforms/red-line/locker.webp'),
      cosmeticArtworkUrl('/shop/cosmetics/arenas/toronto/cover.webp'),
      cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
    ]);
  });

  it('collects exactly the visible profile artwork and preserves each URL once', () => {
    const profile = profileWithArtwork();
    profile.achievements.push({ ...profile.achievements[0]!, id: 'achievement-2' });

    expect(profileArtworkUrls(profile, inventoryWithSelectedEquipment())).toEqual([
      '/avatars/player.webp',
      cosmeticArtworkUrl('/locker-room/v1/sticks/bronze.webp'),
      '/inventory/skates-custom.webp?v=20260911-locker-equipment-v2',
      '/inventory/nutrition-custom.webp?v=20260911-locker-equipment-v2',
      cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
      '/achievements/thumbnails/first-goal.webp',
      '/icons/vk-community.png',
      '/icons/telegram-community-v2.png',
      '/profile/story-cinema.webp',
    ]);
  });

  it('warms each stable artwork URL once and retains the decoded image', () => {
    const cache = new Map<string, HTMLImageElement>();
    const created: Array<{ decoding: string; fetchPriority: string; src: string }> = [];
    const createImage = vi.fn(() => {
      const image = { decoding: '', fetchPriority: '', src: '' };
      created.push(image);
      return image as HTMLImageElement;
    });

    preloadArtwork(['/background.webp', '/profile.webp'], cache, createImage);
    preloadArtwork(['/profile.webp'], cache, createImage);

    expect(createImage).toHaveBeenCalledTimes(2);
    expect(created).toEqual([
      { decoding: 'async', fetchPriority: 'low', src: '/background.webp' },
      { decoding: 'async', fetchPriority: 'low', src: '/profile.webp' },
    ]);
    expect([...cache.keys()]).toEqual(['/background.webp', '/profile.webp']);
  });

  it('uses the signed-in player level for the first arena background and cube', () => {
    expect(startupArtworkUrls('beginner')).toEqual([
      '/backgrounds/arena-beginner-reference-v8.webp',
      '/sprites/app-arena-cube-beginner.webp',
      '/sprites/app-arena-ice.webp',
    ]);
    expect(startupArtworkUrls('amateur')).toEqual([
      '/backgrounds/arena-amateur-reference-v6.webp',
      '/sprites/app-arena-cube-amateur.webp',
      '/sprites/app-arena-ice.webp',
      '/sprites/amateur-central-empty-2ef71ce6f102.webp',
    ]);
    expect(startupArtworkUrls('professional')).toEqual([
      '/sprites/app-arena-ice.webp',
      '/sprites/app-arena-cube.webp',
      '/sprites/amateur-central-empty-2ef71ce6f102.webp',
    ]);
  });

  it('waits for the selected-level artwork to decode before releasing the startup screen', async () => {
    const resolveDecodes: Array<() => void> = [];
    const decode = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDecodes.push(resolve);
        }),
    );
    const createImage = vi.fn(
      () => ({ decoding: '', fetchPriority: '', src: '', decode }) as unknown as HTMLImageElement,
    );

    const preloading = preloadStartupArtwork('amateur', new Map(), createImage);

    expect(createImage).toHaveBeenCalledTimes(4);
    expect(decode).toHaveBeenCalledTimes(4);
    resolveDecodes.forEach((resolve) => resolve());
    await preloading;
  });
});

it('bounds retained decoded artwork across a long session and retains recently used images', async () => {
  const cache = new Map<string, HTMLImageElement>();
  const createImage = () => ({src:'',decoding:'',fetchPriority:''}) as unknown as HTMLImageElement;
  preloadArtwork(Array.from({length:64},(_,i)=>`/image-${i}.webp`),cache,createImage);
  await new Promise(resolve => setTimeout(resolve, 0));
  preloadArtwork(['/image-0.webp'],cache,createImage);
  preloadArtwork(['/image-64.webp'],cache,createImage);
  expect(cache.size).toBe(64);
  expect(cache.has('/image-0.webp')).toBe(true);
  expect(cache.has('/image-1.webp')).toBe(false);
});

it('bounds speculative requests and cancels queued work when leaving a screen', async () => {
  const cache = new Map<string, HTMLImageElement>();
  const releases: Array<() => void> = [];
  const create = vi.fn(() => ({src: '', decode: () => new Promise<void>(resolve => releases.push(resolve))}) as unknown as HTMLImageElement);
  const cancel = preloadArtwork(Array.from({length: 100}, (_, i) => `/queued-${i}.webp`), cache, create);
  expect(create).toHaveBeenCalledTimes(4);
  releases[0]!();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(create).toHaveBeenCalledTimes(5);
  cancel();
  releases.forEach(resolve => resolve());
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(create).toHaveBeenCalledTimes(5);
});

it('shares its concurrency budget across screens and retries failed artwork', async () => {
  const cache = new Map<string, HTMLImageElement>();
  const finishes: Array<{resolve: () => void; reject: () => void}> = [];
  const create = vi.fn(() => ({src: '', decode: () => new Promise<void>((resolve,reject) => finishes.push({resolve,reject:()=>reject(new Error('offline'))}))}) as unknown as HTMLImageElement);
  const cancelFirst = preloadArtwork(['/a','/b','/c','/d','/old'],cache,create);
  const cancelSecond = preloadArtwork(['/next','/a'],cache,create);
  expect(create).toHaveBeenCalledTimes(4);
  cancelFirst();
  finishes[0]!.reject();
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(create).toHaveBeenCalledTimes(5);
  expect(cache.has('/old')).toBe(false);
  preloadArtwork(['/a'], cache, create);
  finishes[1]!.resolve();
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(create).toHaveBeenCalledTimes(6);
  expect(cache.has('/a')).toBe(true);
  cancelSecond();
  finishes.forEach(f=>f.resolve());
});
import { cosmeticArtworkUrl } from './cosmeticArtwork.js';
