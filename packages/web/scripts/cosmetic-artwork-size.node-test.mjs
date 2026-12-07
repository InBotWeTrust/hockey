import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
const web = fileURLToPath(new URL('../', import.meta.url));
const registration=JSON.parse(await readFile(path.join(web,'src/components/locker-uniform-registration.json'),'utf8'));
// Native pixels allow at least 2x the current 430px-wide cabinet display.
const maxEdge={helmet:256,gloves:320,jersey:896,shorts:384,socks:256};
test('ships wardrobe objects at display-sized resolutions with the original logical registration aspect', async()=>{
  let count=0;
  for(const entry of Object.values(registration))for(const [role,part] of Object.entries(entry.parts)){
    const meta=await sharp(path.join(web,'public/locker-room/v1',part.file)).metadata();
    assert.ok(Math.max(meta.width,meta.height)<=maxEdge[role],`${part.file}: ${meta.width}x${meta.height} exceeds ${maxEdge[role]}`);
    assert.ok(Math.abs(meta.width/meta.height-part.canvas.width/part.canvas.height)<.01,`Aspect changed: ${part.file}`);
    assert.equal(meta.hasAlpha,true,`Transparency missing: ${part.file}`);
    count++;
  }
  assert.equal(count,114);
});
test('keeps shared game/gallery sprites below 832px while preserving their logical aspect',async()=>{
  const catalog=JSON.parse(await readFile(path.resolve(web,'../../artifacts/cosmetics-dev-release/catalog.json'),'utf8'));
  const sprites=new Set(catalog.filter(x=>x.kind==='uniform').flatMap(x=>Object.values(x.sprites)));
  for(const url of sprites){
    const meta=await sharp(path.join(web,'public',url)).metadata();
    assert.ok(Math.max(meta.width,meta.height)<=832,`${url} exceeds gallery resolution`);
    const basename=path.basename(url);
    const old=basename.startsWith('goalie-')?{width:1,height:1}:await sharp(path.join(web,'public/sprites',basename)).metadata();
    assert.ok(Math.abs(meta.width/meta.height-old.width/old.height)<.01,`Sprite aspect changed: ${url}`);
  }
  assert.equal(sprites.size,142);
});
test('ships all five national retro products with matching cabinet and gallery assets',async()=>{
  const catalog=JSON.parse(await readFile(path.resolve(web,'../../artifacts/cosmetics-dev-release/catalog.json'),'utf8'));
  for(const slug of ['canada-1972','usa-1980','sweden-1978','finland-1980','czechia-1998']){
    const product=catalog.find(p=>p.id===`uniform-retro-${slug}`);
    assert.ok(product,`Missing national retro product ${slug}`);
    assert.equal(product.coins,74500);
    assert.equal(product.cover,`/shop/cosmetics/uniforms/retro-${slug}/locker.webp`);
    assert.equal(Object.keys(product.sprites).length,8);
    assert.ok(registration[`uniforms/retro-${slug}`]);
    for(const name of ['cover','locker']){
      const meta=await sharp(path.join(web,`public/shop/cosmetics/uniforms/retro-${slug}/${name}.webp`)).metadata();
      assert.equal(meta.width,640);assert.equal(meta.height,640);
    }
  }
});
