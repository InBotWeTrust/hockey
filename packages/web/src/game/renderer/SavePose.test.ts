import { Assets, Texture, type Sprite } from 'pixi.js';
import { expect, it, vi, afterEach } from 'vitest';
import { Goalie } from './Goalie';
import { savePose, contactPose } from '../savePose';

afterEach(() => {
  vi.restoreAllMocks();
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

it('uses the puck relative to the contact hitbox including the pad edges', () => {
  const box = { centerX: 100, xMin: 65, xMax: 135 };
  expect([65, 89, 90, 100, 110, 111, 135].map((x) => contactPose(x, box))).toEqual([
    'stick',
    'stick',
    'save',
    'save',
    'save',
    'glove',
    'glove',
  ]);
  expect(savePose(-10, 10)).toBe('save');
});

it.each([
  '/shop/cosmetics/uniforms/amber/goalie-save.webp?v=old',
  '/sprites/test-goalie-black-save.webp',
  '/sprites/training-goalie-amateur-save.webp',
  '/sprites/save.webp',
  '/bonus-games/goalkeepers/beach-save.webp?v=old',
  '/bonus-games/world-tour/goalkeepers/paris-save.webp',
])('switches textures for %s and restores the original after a slip', async (saveSpriteUrl) => {
  const loaded = new Map<string, Texture>();
  vi.spyOn(Assets, 'load').mockImplementation(async (url: unknown) => {
    const texture = new Texture();
    loaded.set(String(url), texture);
    return texture as never;
  });
  const goalie = new Goalie({ saveSpriteUrl });
  await tick();
  const sprite = goalie.container.children[0] as Sprite;
  const idle = sprite.texture;
  expect(loaded.size).toBe(4);
  for (const pose of ['stick', 'save', 'glove'] as const) {
    goalie.setSavePose(true, pose);
    const url =
      pose === 'save'
        ? saveSpriteUrl
        : [...loaded.keys()].find((u) => u.includes('-' + pose + '.webp?v='));
    expect(url).toBeDefined();
    expect(sprite.texture).toBe(loaded.get(url!));
  }
  goalie.setSavePose(false);
  expect(sprite.texture).toBe(idle);
  goalie.setSlipPose(true);
  expect(sprite.texture).toBe(loaded.get(saveSpriteUrl));
  goalie.destroy();
});

it('falls back to the same uniform and ignores late side textures after a change', async () => {
  let finish!: (t: Texture) => void;
  const base = new Texture(),
    city = new Texture();
  vi.spyOn(Assets, 'load').mockImplementation((value: unknown) => {
    const url = String(value);
    if (url.includes('-stick.')) return Promise.reject(new Error('missing')) as never;
    if (url.includes('-glove.'))
      return new Promise((resolve) => {
        finish = resolve;
      }) as never;
    return Promise.resolve(url === '/city-save' ? city : base) as never;
  });
  const goalie = new Goalie({ saveSpriteUrl: '/shop/cosmetics/uniforms/amber/goalie-save.webp' });
  const sprite = goalie.container.children[0] as Sprite;
  await tick();
  goalie.setSavePose(true, 'stick');
  expect(sprite.texture).toBe(base);
  goalie.setSavePose(true, 'glove');
  goalie.setAppearance({ saveSpriteUrl: '/city-save' });
  await tick();
  finish(new Texture());
  await tick();
  expect(sprite.texture).toBe(city);
  goalie.destroy();
});
