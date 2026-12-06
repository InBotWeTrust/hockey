import { beforeEach, expect, it, vi } from 'vitest';
import { apiFetch } from './apiFetch.js';
import { fetchCosmetics, purchaseCosmetic, selectCosmetic, type CosmeticState } from './cosmetics.js';
import versions from '../app/cosmetic-artwork-versions.json';
vi.mock('./apiFetch.js', () => ({ apiFetch: vi.fn() }));
const cover = '/shop/cosmetics/uniforms/red-machine/locker.webp';
const sprite = '/shop/cosmetics/uniforms/red-machine/ultimate-player-left.webp';
const response = (): CosmeticState => ({
  products: [{ id: 'uniform-red-machine', kind: 'uniform', title: 'Красная машина', description: '', coins: 99500, starPrice: 1990,
    cover, images: [{src: cover, label: 'Обложка'}], sprites: {'ultimate-player-left': sprite}, owned: true, available: true, lockedReason: null }],
  selectedUniformId: 'uniform-red-machine', selectedArenaId: null, balances: {coins: 100, stars: 0}, amateur: true,
});
beforeEach(() => { vi.mocked(apiFetch).mockReset(); });
it.each(['load', 'purchase', 'select'])('versions covers, galleries and Pixi textures after %s without changing ownership or prices', async action => {
  const original = response();
  vi.mocked(apiFetch).mockResolvedValue(original);
  const result = await (action === 'load' ? fetchCosmetics() : action === 'purchase' ? purchaseCosmetic(original.products[0]!, 'coins', 'request') : selectCosmetic('uniform', 'uniform-red-machine'));
  const hashes = versions as Record<string, string>;
  expect(hashes[cover]).toMatch(/^[a-f0-9]{12}$/);
  expect(result.products[0]!.cover).toBe(`${cover}?v=${hashes[cover]}`);
  expect(result.products[0]!.images[0]!.src).toBe(result.products[0]!.cover);
  expect(result.products[0]!.sprites['ultimate-player-left']).toBe(`${sprite}?v=${hashes[sprite]}`);
  expect(result.products[0]).toMatchObject({coins: 99500, starPrice: 1990, owned: true});
  expect(result.selectedUniformId).toBe(original.selectedUniformId);
  expect(original.products[0]!.cover).toBe(cover);
});
