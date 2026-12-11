import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { goalkeeperSpriteLayout } from './goalkeeperSpriteLayout.js';

const uniforms = resolve('public/shop/cosmetics/uniforms');
const files = readdirSync(uniforms).flatMap(kit => ['ready','save'].flatMap(pose => {
  const file = resolve(uniforms, kit, `goalie-${pose}.webp`);
  return existsSync(file) ? [{file,pose,url:`/shop/cosmetics/uniforms/${kit}/goalie-${pose}.webp`}] : [];
}));

it.each(files)('normalizes the actual silhouette and skate baseline of $url', async ({file,pose,url}) => {
  const {data,info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let left=info.width,right=0,top=info.height,bottom=0;
  for(let y=0;y<info.height;y++) for(let x=0;x<info.width;x++) {
    if(data[(y*info.width+x)*4+3]!<=64) continue;
    left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
  }
  const layout=goalkeeperSpriteLayout(`${url}?v=content-version#pose`);
  const targetHeight=pose==='ready'?689/832:672/832;
  const targetBottom=pose==='ready'?760/832:743/832;
  const targetCenter=pose==='ready'?416/832:417/832;
  expect((bottom-top)/info.height*layout.scale).toBeCloseTo(targetHeight,6);
  expect((bottom/info.height-.5)*layout.scale+.5+layout.offsetY).toBeCloseTo(targetBottom,6);
  expect(((left+right)/2/info.width-.5)*layout.scale+.5+layout.offsetX).toBeCloseTo(targetCenter,6);
});

it.each(['/sprites/test-goalie-black.webp','/bonus-games/nhl-cities/goalkeepers/toronto-ready.webp'])('preserves the standard visual scale for %s', url => {
  expect(goalkeeperSpriteLayout(url)).toEqual({scale:1,offsetX:0,offsetY:0});
});
