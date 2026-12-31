import {readFile} from 'node:fs/promises';
import path from 'node:path';
export const lockerPartMaxEdge={helmet:256,gloves:320,jersey:896,shorts:384,socks:256};
export async function cosmeticArtworkPolicy(web) {
  const json=async file=>JSON.parse(await readFile(file,'utf8'));
  const catalog=await json(path.resolve(web,'../../artifacts/cosmetics-dev-release/catalog.json'));
  const registration=await json(path.join(web,'src/components/locker-uniform-registration.json'));
  const variants=await json(path.join(web,'src/components/locker-cabinet-variants.json'));
  const layout=await json(path.join(web,'src/components/locker-cabinet-layout.json'));
  const urls=new Set(['/shop/cosmetics/uniforms/default/locker.webp']);
  const parts=new Map();
  for (const name of [
    'club-goalie-jersey', 'club-goalie-mask', 'club-goalie-shorts', 'club-goalie-socks',
    'gStick', 'goalie-cabinet', 'goalie-glove', 'goalie-mask', 'goalie-nutrition-empty',
    'goalie-nutrition', 'goalie-pads', 'goalie-recovery-empty', 'goalie-recovery',
    'goalie-skates', 'goalie-skatesbronze', 'goalie-skatesgold', 'goalie-skatessilver',
    'room-panorama',
  ]) urls.add(`/locker-room/career/${name}.webp`);
  const kits = ['club', ...catalog.filter(product => product.kind === 'uniform')
    .map(product => product.id.replace(/^uniform-/, ''))];
  for (const kit of kits) {
    for (const part of ['mask', 'glove', 'pads', 'stick']) {
      urls.add(`/locker-room/career/gear/${kit}/${part}.webp`);
    }
  }
  for (const tier of ['club', 'bronze', 'silver', 'gold']) {
    urls.add(`/locker-room/career/gear/protection/${tier}.webp`);
  }
  for(const level of ['beginner','amateur','professional'])urls.add(`/locker-room/v1/${level}.webp`);
  for(const product of catalog){
    urls.add(product.cover);
    for(const image of product.images)urls.add(image.src);
    for(const url of Object.values(product.sprites))urls.add(url);
    if (product.kind === 'uniform') {
      for (const pose of ['stick', 'glove', 'impact', 'fall']) {
        urls.add(product.sprites['goalie-ready'].replace('goalie-ready.webp', 'goalie-' + pose + '.webp'));
      }
    }
    if(product.kind==='uniform'&&!registration['uniforms/'+product.id.replace(/^uniform-/,'')])throw Error('Unregistered uniform '+product.id);
  }
  for(const entry of Object.values(registration))for(const [role,part] of Object.entries(entry.parts)){
    const url='/locker-room/v1/'+part.file;
    urls.add(url);parts.set(url,role);
  }
  for(const layer of layout.layers)if(layer.id!=='uniform')urls.add('/locker-room/v1/'+layer.id+'.webp');
  for(const [key,variant]of Object.entries(variants.assets))if(!registration[key])urls.add('/locker-room/v1/'+variant.file);
  return {urls,parts,catalog,registration};
}
