import {readFile, access, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {cosmeticArtworkPolicy} from './cosmetic-artwork-policy.mjs';
const web = fileURLToPath(new URL('../', import.meta.url));
const root = path.resolve(web,'../..');
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(web,'public');
const json = async file => JSON.parse(await readFile(file,'utf8'));
const versions = await json(path.join(web,'src/app/cosmetic-artwork-versions.json'));
const {catalog,registration,urls} = await cosmeticArtworkPolicy(web);
if(Object.keys(registration).length!==23)throw Error('Unexpected cabinet outfit count');
if(catalog.filter(x=>x.kind==='uniform').length!==21 || catalog.filter(x=>x.kind==='arena').length!==50) throw Error('Unexpected catalog counts');
for(const url of urls){
  const file=path.join(output,url);
  await access(file);
  if(url.startsWith('/locker-room/') || url.startsWith('/shop/cosmetics/')){
    const digest=createHash('sha256').update(await readFile(file)).digest('hex').slice(0,12);
    if(versions[url]!==digest) throw Error('Stale or missing digest: '+url);
  }
}
if(output!==path.join(web,'public')){
  async function checkNoUnused(directory) {
    for(const entry of await readdir(path.join(output,directory),{withFileTypes:true})){
      const relative=directory+'/'+entry.name;
      if(entry.isDirectory())await checkNoUnused(relative);
      else if(!versions['/'+relative])throw Error('Unused artwork shipped: '+relative);
    }
  }
  await checkNoUnused('locker-room');await checkNoUnused('shop/cosmetics');
  const sw=await readFile(path.join(output,'sw.js'),'utf8');
  if(!sw.includes('hockey-cosmetics-v1') || !sw.includes('maxEntries:160')) throw Error('Cosmetic worker cache missing');
  const poses = [...urls].filter(url => url.startsWith('/shop/cosmetics/uniforms/') &&
    /\/goalie-(stick|glove|impact|fall)\.webp$/.test(url));
  if (poses.length !== 84 || poses.some(url => sw.includes(url.slice(1)))) {
    throw Error('Expected 84 on-demand uniform frames outside the startup cache');
  }
  if(sw.includes('previews/')) throw Error('Local previews precached');
  try {await access(path.join(output,'previews'));throw Error('Local previews shipped');}catch(error){if(error.code!=='ENOENT')throw error;}
}
console.log(`PASS: 21 uniforms, 50 arenas, 23 cabinet outfits, ${urls.size} referenced assets, valid file digests${output!==path.join(web,'public')?', bounded worker cache and no local previews':''}`);
