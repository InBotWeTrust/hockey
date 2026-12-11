import { Assets,Texture, type Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { Goalie } from './Goalie.js';
import { Player } from './Player.js';

describe('rink character shadows', () => {
  it('renders the player without a separate shadow layer in every configuration', () => {
    const legacyOptions = { spriteWidth: 66, shadow: true };
    const player = new Player('right', legacyOptions);

    expect(player.container.children).toHaveLength(1);
  });

  it('renders the goalie without a separate shadow layer in every configuration', () => {
    const legacyOptions = { sizeScale: 1, shadow: true };
    const goalie = new Goalie(legacyOptions);

    expect(goalie.container.children).toHaveLength(1);
  });
});

describe('temporary ski goalkeeper pose',()=>{
  it('restores the shot save pose correctly after a skid ends',()=>{
    const goalie=new Goalie();const scale={factor:1,offsetX:0,offsetY:0};
    const state={position:{x:286,y:100},width:30,height:40} as Parameters<Goalie['update']>[0];
    goalie.update(state,scale);const idle=goalie.container.children[0]!.width;
    goalie.setSlipPose(true);goalie.update(state,scale);
    expect(goalie.container.children[0]!.width).toBeGreaterThan(idle);
    const saving=goalie.container.children[0]!.width;
    goalie.setSavePose(true);goalie.setSlipPose(false);goalie.update(state,scale);
    expect(goalie.container.children[0]!.width).toBe(saving);
    goalie.setSavePose(false);goalie.update(state,scale);
    expect(goalie.container.children[0]!.width).toBe(idle);
    goalie.destroy();
  });
});


describe('asynchronous cosmetic appearance',()=>{
 it('keeps the newest player selection when earlier texture loads finish later',async()=>{
  const pending=new Map<string,(texture:Texture)=>void>();
  const load=vi.spyOn(Assets,'load').mockImplementation((url:unknown)=>new Promise(resolve=>pending.set(String(url),resolve)) as never);
  const player=new Player('right',{spriteUrl:'/original'});
  player.setAppearance({spriteUrl:'/first'});player.setAppearance({spriteUrl:'/second'});
  const latest=new Texture();pending.get('/second')!(latest);await new Promise(resolve=>setTimeout(resolve,0));
  pending.get('/original')!(new Texture());pending.get('/first')!(new Texture());await new Promise(resolve=>setTimeout(resolve,0));
  expect((player.container.children[0] as Sprite).texture).toBe(latest);player.destroy();load.mockRestore();
 });
 it('switches goalie poses together and ignores old constructor loads',async()=>{
  const pending=new Map<string,(texture:Texture)=>void>();
  const load=vi.spyOn(Assets,'load').mockImplementation((url:unknown)=>new Promise(resolve=>pending.set(String(url),resolve)) as never);
  const goalie=new Goalie({idleSpriteUrl:'/old-idle',saveSpriteUrl:'/old-save'});goalie.setSavePose(true);
  goalie.setAppearance({idleSpriteUrl:'/city-idle',saveSpriteUrl:'/city-save'});
  const idle=new Texture(),save=new Texture();pending.get('/city-idle')!(idle);pending.get('/city-save')!(save);await new Promise(resolve=>setTimeout(resolve,0));
  expect((goalie.container.children[0] as Sprite).texture).toBe(save);
  pending.get('/old-idle')!(new Texture());pending.get('/old-save')!(new Texture());await new Promise(resolve=>setTimeout(resolve,0));
  expect((goalie.container.children[0] as Sprite).texture).toBe(save);goalie.setSavePose(false);expect((goalie.container.children[0] as Sprite).texture).toBe(idle);
  goalie.destroy();load.mockRestore();
 });
});

describe('retro goalkeeper visual scale', () => {
  it('matches USA body height and skate baseline to Red Machine in both poses', async () => {
    const load = vi.spyOn(Assets,'load').mockImplementation(async () => new Texture() as never);
    const us = new Goalie({idleSpriteUrl:'/shop/cosmetics/uniforms/retro-usa-1980/goalie-ready.webp?v=current',saveSpriteUrl:'/shop/cosmetics/uniforms/retro-usa-1980/goalie-save.webp'});
    const reference = new Goalie({idleSpriteUrl:'/shop/cosmetics/uniforms/red-machine/goalie-ready.webp',saveSpriteUrl:'/shop/cosmetics/uniforms/red-machine/goalie-save.webp'});
    const state = {position:{x:286,y:100},width:30,height:40} as Parameters<Goalie['update']>[0];
    const scale = {factor:1.75,offsetX:12,offsetY:8};
    await new Promise(resolve=>setTimeout(resolve,0));
    try {
      for (const saving of [false,true]) {
        us.setSavePose(saving);reference.setSavePose(saving);
        us.update(state,scale);reference.update(state,scale);
        const sprite=us.container.children[0] as Sprite,base=reference.container.children[0] as Sprite;
        // Measured opaque silhouettes: left/top/right/bottom, exclusive ends.
        const box=saving?[27,70,804,730]:[94,11,738,781];
        const target=saving?[28,71,806,743]:[119,71,713,760];
        expect(sprite.height*(box[3]!-box[1]!)/832).toBeCloseTo(base.height*(target[3]!-target[1]!)/832,3);
        expect(sprite.y+sprite.height*(box[3]!/832-.5)).toBeCloseTo(base.y+base.height*(target[3]!/832-.5),3);
        expect(sprite.x+sprite.width*((box[0]!+box[2]!)/1664-.5)).toBeCloseTo(base.x+base.width*((target[0]!+target[2]!)/1664-.5),3);
      }
    } finally { us.destroy();reference.destroy();load.mockRestore(); }
  });
});

it('switches retro scale only together with loaded textures and resets it for a city keeper', async () => {
  const pending=new Map<string,(texture:Texture)=>void>();
  const load=vi.spyOn(Assets,'load').mockImplementation((url:unknown)=>new Promise(resolve=>pending.set(String(url),resolve)) as never);
  const us='/shop/cosmetics/uniforms/retro-usa-1980/goalie-';
  const goalie=new Goalie({idleSpriteUrl:us+'ready.webp',saveSpriteUrl:us+'save.webp'});
  const state={position:{x:286,y:100},width:30,height:40} as Parameters<Goalie['update']>[0];
  const scale={factor:1,offsetX:0,offsetY:0};
  try {
    pending.get(us+'ready.webp')!(new Texture());pending.get(us+'save.webp')!(new Texture());
    await new Promise(resolve=>setTimeout(resolve,0));
    goalie.update(state,scale);
    const sprite=goalie.container.children[0] as Sprite;
    expect(sprite.height*770/832).toBeCloseTo(69*689/832,3);
    const oldHeight=sprite.height;
    goalie.setAppearance({idleSpriteUrl:'/city/ready.webp',saveSpriteUrl:'/city/save.webp'});
    goalie.update(state,scale);expect(sprite.height).toBe(oldHeight);
    pending.get('/city/ready.webp')!(new Texture());pending.get('/city/save.webp')!(new Texture());
    await new Promise(resolve=>setTimeout(resolve,0));
    goalie.update(state,scale);expect(sprite.height).toBe(69);expect(sprite.y).toBe(100);
    goalie.setSavePose(true);goalie.update(state,scale);expect(sprite.height).toBe(88);
  } finally {goalie.destroy();load.mockRestore();}
});
