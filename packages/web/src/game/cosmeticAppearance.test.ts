import { describe, expect, it } from 'vitest';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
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
  it('keeps the coach in neutral clothing and applies only the selected goalie uniform', () => {
    const player = { spriteUrls: { left: '/street-player-left.webp', right: '/street-player-right.webp' } };
    const result = resolveCosmeticAppearance(player, {}, undefined, sprites, undefined, 'goalie-only');
    expect(result.player).toBe(player);
    expect(result.goalie.idleSpriteUrl).toBe(cosmeticArtworkUrl(sprites['goalie-ready']));
    expect(result.goalie.saveSpriteUrl).toBe(cosmeticArtworkUrl(sprites['goalie-save']));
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
  it('uses the selected uniform before the city goalie and retains geometry', () => {
    const result = resolveCosmeticAppearance(
      {},
      { sizeScale: 1.134 },
      '/bonus-games/nhl-cities/arenas/toronto.webp',
      sprites,
    );
    expect(result.goalie).toMatchObject({
      idleSpriteUrl: '/retro/ready.webp',
      saveSpriteUrl: '/retro/save.webp',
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
it('does not use the shooters kit or home arena for a default opponent',()=>{
  expect(resolveCosmeticAppearance({}, {idleSpriteUrl:'/base.webp'}, undefined, sprites, null).goalie.idleSpriteUrl).toBe('/base.webp');
  expect(resolveCosmeticAppearance({}, {idleSpriteUrl:'/base.webp'}, '/bonus-games/nhl-cities/arenas/toronto.webp', sprites, null).goalie.idleSpriteUrl).toBe('/base.webp');
});
it('applies an explicit opponent kit before the city keeper and the selected own kit outside a duel',()=>{
  const opponent={'goalie-ready':'/opponent/ready.webp','goalie-save':'/opponent/save.webp'};
  expect(resolveCosmeticAppearance({}, {}, '/bonus-games/nhl-cities/arenas/toronto.webp',sprites,opponent).goalie.idleSpriteUrl).toBe('/opponent/ready.webp');
  expect(resolveCosmeticAppearance({}, {}, '/bonus-games/nhl-cities/arenas/toronto.webp',sprites).goalie.idleSpriteUrl).toBe('/retro/ready.webp');
});

it('every catalog uniform supplies both goalkeeper poses and beats every arena', async () => {
  const {readFileSync,existsSync}=await import('node:fs');
  const {resolve}=await import('node:path');
  const products=JSON.parse(readFileSync(resolve('../../artifacts/cosmetics-dev-release/catalog.json'),'utf8')) as Array<{kind:string;sprites:Record<string,string>;images:Array<{src:string}>}>;
  const uniforms=products.filter(product=>product.kind==='uniform');
  const cities=products.filter(product=>product.kind==='arena');
  expect(uniforms).toHaveLength(21);
  expect(cities).toHaveLength(50);
  for(const kit of uniforms){
    for(const pose of ['ready','save']){
      const url=kit.sprites['goalie-'+pose];
      expect(url).toBeTruthy();
      expect(existsSync(resolve('public',url!.slice(1)))).toBe(true);
      expect(kit.images.some(image=>image.src===url)).toBe(true);
    }
    for(const city of cities){
      const ice=city.images.find(image=>image.src.startsWith('/bonus-games/'))!.src;
      for(const mode of ['all','training'] as const){
        const own=resolveCosmeticAppearance({}, {}, ice,kit.sprites,undefined,mode).goalie;
        expect(own.idleSpriteUrl).toBe(cosmeticArtworkUrl(kit.sprites['goalie-ready']!));
        expect(own.saveSpriteUrl).toBe(cosmeticArtworkUrl(kit.sprites['goalie-save']!));
      }
      const opponent=resolveCosmeticAppearance({}, {}, '/bonus-games/world-tour/arenas/prague.webp',null,kit.sprites,'all',ice+'?v=cache-version').goalie;
      expect(opponent.idleSpriteUrl).toBe(cosmeticArtworkUrl(kit.sprites['goalie-ready']!));
      expect(opponent.saveSpriteUrl).toBe(cosmeticArtworkUrl(kit.sprites['goalie-save']!));
    }
  }
});
it('uses the selected arena when no uniform goalkeeper is available', () => {
  const keeper=resolveCosmeticAppearance({}, {}, '/bonus-games/world-tour/arenas/prague.webp',null,null,'all','/bonus-games/nhl-cities/arenas/toronto.webp').goalie;
  expect(keeper.idleSpriteUrl).toBe('/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp');
  expect(keeper.saveSpriteUrl).toBe('/bonus-games/nhl-cities/goalkeepers/toronto-save.webp');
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

const duelHome = [
  { name: 'default', arena: null, kit: null, ready: '/base/ready.webp', save: '/base/save.webp' },
  { name: 'arena', arena: '/bonus-games/nhl-cities/arenas/toronto.webp', kit: null, ready: '/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp', save: '/bonus-games/nhl-cities/goalkeepers/toronto-save.webp' },
  { name: 'retro', arena: null, kit: { 'goalie-ready': '/home/retro-ready.webp', 'goalie-save': '/home/retro-save.webp' }, ready: '/home/retro-ready.webp', save: '/home/retro-save.webp' },
  { name: 'arena+retro', arena: '/bonus-games/nhl-cities/arenas/toronto.webp', kit: { 'goalie-ready': '/home/retro-ready.webp', 'goalie-save': '/home/retro-save.webp' }, ready: '/home/retro-ready.webp', save: '/home/retro-save.webp' },
];
const duelAway = [
  { name: 'default', arena: null, kit: null, ready: '/base/ready.webp', save: '/base/save.webp' },
  { name: 'arena', arena: '/bonus-games/world-tour/arenas/helsinki.webp', kit: null, ready: '/bonus-games/world-tour/goalkeepers/helsinki-ready.webp', save: '/bonus-games/world-tour/goalkeepers/helsinki-save.webp' },
  { name: 'retro', arena: null, kit: { 'goalie-ready': '/away/retro-ready.webp', 'goalie-save': '/away/retro-save.webp' }, ready: '/away/retro-ready.webp', save: '/away/retro-save.webp' },
  { name: 'arena+retro', arena: '/bonus-games/world-tour/arenas/helsinki.webp', kit: { 'goalie-ready': '/away/retro-ready.webp', 'goalie-save': '/away/retro-save.webp' }, ready: '/away/retro-ready.webp', save: '/away/retro-save.webp' },
];
it.each(duelHome.flatMap(home => duelAway.map(away => ({home,away,name:`${home.name} vs ${away.name}`}))))(
  'uses opposite keepers on the same home ice: $name', ({home,away}) => {
    const base = {idleSpriteUrl:'/base/ready.webp', saveSpriteUrl:'/base/save.webp', sizeScale:1.134};
    const homeView = resolveCosmeticAppearance({}, base, home.arena ?? undefined, home.kit, away.kit, 'all', away.arena);
    const awayView = resolveCosmeticAppearance({}, base, home.arena ?? undefined, away.kit, home.kit, 'all', home.arena);
    expect(homeView.goalie).toMatchObject({idleSpriteUrl:away.ready,saveSpriteUrl:away.save,sizeScale:1.134});
    expect(awayView.goalie).toMatchObject({idleSpriteUrl:home.ready,saveSpriteUrl:home.save,sizeScale:1.134});
  },
);
