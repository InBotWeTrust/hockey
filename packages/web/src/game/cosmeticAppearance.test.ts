import { describe, expect, it } from 'vitest';
import { resolveCosmeticAppearance } from './cosmeticAppearance.js';
const sprites = {
  'ultimate-player-left': '/new/left.webp',
  'ultimate-player-right': '/new/right.webp',
  'ultimate-player-left-shoot': '/new/left-shot.webp',
  'ultimate-player-right-shoot': '/new/right-shot.webp',
  'player-falling': '/new/fall.webp',
  'player-rest': '/new/rest.webp',
  'goalie-ready': '/retro/ready.webp',
  'goalie-save': '/retro/save.webp',
};
describe('bonus game appearance restrictions', () => {
  it.each([
    ['/bonus-games/nhl-cities/arenas/toronto.webp', sprites],
    ['/bonus-games/world-tour/arenas/prague.webp', sprites],
    ['/bonus-games/hockey-cities/arenas/minsk.webp', null],
  ] as const)('preserves the attempt goalkeeper and its revision on %s', (background, kit) => {
    const goalie = {
      idleSpriteUrl: '/bonus-games/goalkeepers/attempt-ready.webp?v=snapshot',
      saveSpriteUrl: '/bonus-games/goalkeepers/attempt-save.webp?v=snapshot',
      sizeScale: 1.134,
      saveSizeScale: 0.96,
    };
    const result = resolveCosmeticAppearance({}, goalie, background, kit, undefined, 'player-only');
    expect(result.goalie).toEqual(goalie);
    expect(result.player.spriteUrls?.left).toBe(kit?.['ultimate-player-left']);
  });

  it.each(['beach', 'ski-resort', 'cyberpunk-yard'])('keeps the amateur player and venue goalkeeper for %s challenges', async slug => {
    const { PERSPECTIVE_PLAYER_OPTIONS } = await import('./perspectiveActors.js');
    const goalie = {
      idleSpriteUrl: `/bonus-games/goalkeepers/${slug}-ready.webp?v=snapshot`,
      saveSpriteUrl: `/bonus-games/goalkeepers/${slug}-save.webp?v=snapshot`,
    };
    const result = resolveCosmeticAppearance(
      PERSPECTIVE_PLAYER_OPTIONS, goalie, `/bonus-games/arenas/${slug}.webp`, sprites, undefined, 'none',
    );
    expect(result).toEqual({ player: PERSPECTIVE_PLAYER_OPTIONS, goalie });
  });
});
describe('cosmetic appearance', () => {
  it('replaces all six player states while preserving size and motion', () => {
    const result = resolveCosmeticAppearance(
      { spriteWidth: 101, restSpriteWidth: 84, baseRotation: 0 },
      {},
      undefined,
      sprites,
    );
    expect(result.player.spriteUrls).toEqual({ left: '/new/left.webp', right: '/new/right.webp' });
    expect(result.player.shotSpriteUrls?.right).toBe('/new/right-shot.webp');
    expect(result.player.stumbleSpriteUrl).toBe('/new/fall.webp');
    expect(result.player.restSpriteUrl).toBe('/new/rest.webp');
    expect(result.player.spriteWidth).toBe(101);
    expect(result.player.restSpriteWidth).toBe(84);
  });
  it('preserves courtyard player and goalie', () => {
    const player = {
      spriteUrls: {
        left: '/sprites/street-player-left.webp',
        right: '/sprites/street-player-right.webp',
      },
    };
    const goalie = { idleSpriteUrl: '/street/goalie.webp' };
    expect(resolveCosmeticAppearance(player, goalie, undefined, sprites)).toEqual({
      player,
      goalie,
    });
  });
  it('uses the home city goalie before retro goalie and retains geometry', () => {
    const result = resolveCosmeticAppearance(
      {},
      { sizeScale: 1.134 },
      '/bonus-games/nhl-cities/arenas/toronto.webp',
      sprites,
    );
    expect(result.goalie).toMatchObject({
      idleSpriteUrl: '/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp',
      saveSpriteUrl: '/bonus-games/nhl-cities/goalkeepers/toronto-save.webp',
      sizeScale: 1.134,
    });
  });
  it('uses retro goalies on the standard stadium and defaults without a selection', () => {
    expect(resolveCosmeticAppearance({}, {}, undefined, sprites).goalie.idleSpriteUrl).toBe(
      '/retro/ready.webp',
    );
    expect(resolveCosmeticAppearance({ spriteWidth: 101 }, {}, undefined, null).player).toEqual({
      spriteWidth: 101,
    });
  });
});

it('uses the opponent keeper instead of the shooters retro keeper in a duel',()=>{
  const opponent={'goalie-ready':'/opponent/ready.webp','goalie-save':'/opponent/save.webp'};
  const result=resolveCosmeticAppearance({}, {sizeScale:1.134}, undefined, sprites, opponent);
  expect(result.player.spriteUrls?.left).toBe('/new/left.webp');
  expect(result.goalie).toMatchObject({idleSpriteUrl:'/opponent/ready.webp',saveSpriteUrl:'/opponent/save.webp',sizeScale:1.134});
});
it('does not dress a default opponent in the shooters kit and preserves the city fallback',()=>{
  expect(resolveCosmeticAppearance({}, {idleSpriteUrl:'/base.webp'}, undefined, sprites, null).goalie.idleSpriteUrl).toBe('/base.webp');
  expect(resolveCosmeticAppearance({}, {}, '/bonus-games/nhl-cities/arenas/toronto.webp', sprites, null).goalie.idleSpriteUrl).toBe('/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp');
});
it('applies an explicit opponent kit before the city keeper but preserves the city outside a duel',()=>{
  const opponent={'goalie-ready':'/opponent/ready.webp','goalie-save':'/opponent/save.webp'};
  expect(resolveCosmeticAppearance({}, {}, '/bonus-games/nhl-cities/arenas/toronto.webp',sprites,opponent).goalie.idleSpriteUrl).toBe('/opponent/ready.webp');
  expect(resolveCosmeticAppearance({}, {}, '/bonus-games/nhl-cities/arenas/toronto.webp',sprites).goalie.idleSpriteUrl).toContain('/toronto-ready.webp');
});

it('falls back to the selected city for every ordinary kit without a dedicated goalkeeper',async()=>{
  const {readFileSync,existsSync}=await import('node:fs');
  const {resolve}=await import('node:path');
  const products=JSON.parse(readFileSync(resolve('../../artifacts/cosmetics-dev-release/catalog.json'),'utf8')) as Array<{kind:string;sprites:Record<string,string>;images:Array<{src:string}>}>;
  const ordinary=products.filter(product=>product.kind==='uniform'&&!product.sprites['goalie-ready']);
  const cities=products.filter(product=>product.kind==='arena');
  expect(ordinary).toHaveLength(13);
  expect(cities).toHaveLength(50);
  for(const city of cities){
    const ice=city.images.find(image=>image.src.startsWith('/bonus-games/'))!.src;
    const keeperRoot=ice.replace('/arenas/','/goalkeepers/').replace(/\.webp$/,'');
    for(const kit of ordinary){
      const keeper=resolveCosmeticAppearance({}, {}, ice+'?v=cache-version',sprites,kit.sprites).goalie;
      expect(keeper.idleSpriteUrl).toBe(keeperRoot+'-ready.webp');
      expect(keeper.saveSpriteUrl).toBe(keeperRoot+'-save.webp');
    }
    expect(existsSync(resolve('public', keeperRoot.slice(1)+'-ready.webp'))).toBe(true);
    expect(existsSync(resolve('public', keeperRoot.slice(1)+'-save.webp'))).toBe(true);
  }
});
it('uses the ordinary amateur goalkeeper without a dedicated kit or city',async()=>{
  const {PERSPECTIVE_GOALIE_OPTIONS}=await import('./perspectiveActors.js');
  const ordinaryKit={'ultimate-player-left':'/ordinary/left.webp'};
  for(const opponent of [null,ordinaryKit]){
    const result=resolveCosmeticAppearance({},PERSPECTIVE_GOALIE_OPTIONS,'/sprites/amateur-central-half-c950229b0ea9.webp',sprites,opponent);
    expect(result.goalie).toEqual(PERSPECTIVE_GOALIE_OPTIONS);
    expect(result.goalie.idleSpriteUrl).toBe('/sprites/test-goalie-black.webp');
    expect(result.goalie.saveSpriteUrl).toBe('/sprites/test-goalie-black-save.webp');
  }
});
