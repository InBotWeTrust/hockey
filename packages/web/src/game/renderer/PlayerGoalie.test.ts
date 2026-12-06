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
