import {createHash} from 'node:crypto';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
import {cosmeticArtworkPolicy,lockerPartMaxEdge} from './cosmetic-artwork-policy.mjs';
const web=fileURLToPath(new URL('../',import.meta.url));
const publicDir=path.join(web,'public');
const apply=process.argv.includes('--apply');
const policy=await cosmeticArtworkPolicy(web);
const files=[];
async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())await walk(file);
    else if(file.endsWith('.webp'))files.push(file);
    else throw Error('Unexpected artwork format: '+file);
  }
}
await walk(path.join(publicDir,'locker-room'));await walk(path.join(publicDir,'shop/cosmetics'));
const report=[],unused=[];let next=0;
await Promise.all(Array.from({length:3},async()=>{
  while(next<files.length){
    const file=files[next++],url='/'+path.relative(publicDir,file);
    const before=await readFile(file);
    if(!policy.urls.has(url)){unused.push({url,bytes:before.length});continue;}
    let source=before;
    // Encode from the saved master where possible, rather than repeatedly encoding a lossy WebP.
    if(apply)source=await readFile(path.join('/tmp/hockey-cosmetics-before-compression-20261206',path.relative(publicDir,file))).catch(()=>readFile(path.join('/tmp/hockey-cosmetics-before-resize-20261207',path.relative(publicDir,file))).catch(()=>before));
    const meta=await sharp(source).metadata();
    const role=policy.parts.get(url);
    const edge=role?lockerPartMaxEdge[role]:url.startsWith('/locker-room/')?(/\/(beginner|amateur|professional)\.webp$/.test(url)?1400:1024):url.startsWith('/shop/cosmetics/uniforms/')&&!/\/(cover|locker)\.webp$/.test(url)?832:undefined;
    const resized=edge!==undefined&&Math.max(meta.width,meta.height)>edge;
    let output=before;
    if(apply){
      let pipeline=sharp(source);
      if(edge)pipeline=pipeline.resize({width:edge,height:edge,fit:'inside',withoutEnlargement:true});
      const candidate=await pipeline.webp({quality:url.startsWith('/locker-room/')?86:85,alphaQuality:100,effort:4,smartSubsample:true}).toBuffer();
      if(candidate.length<before.length||resized){
        if(meta.hasAlpha&&!resized){
          const a=await sharp(source).extractChannel('alpha').raw().toBuffer();
          const b=await sharp(candidate).extractChannel('alpha').raw().toBuffer();
          if(!a.equals(b))throw Error('Alpha changed without resizing: '+url);
        }
        const backup=path.join('/tmp/hockey-cosmetics-before-resize-20261207',path.relative(publicDir,file));
        await mkdir(path.dirname(backup),{recursive:true});
        await writeFile(backup,before,{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
        await writeFile(file,candidate);output=candidate;
      }
    }
    const actual=await sharp(output).metadata();
    if(actual.hasAlpha!==meta.hasAlpha)throw Error('Transparency lost: '+url);
    report.push({url,before:before.length,after:output.length,width:actual.width,height:actual.height,alpha:actual.hasAlpha,digest:createHash('sha256').update(output).digest('hex').slice(0,12)});
  }
}));
report.sort((a,b)=>a.url.localeCompare(b.url));unused.sort((a,b)=>a.url.localeCompare(b.url));
const manifest=Object.fromEntries(report.map(entry=>[entry.url,entry.digest]));
await writeFile(path.join(web,'src/app/cosmetic-artwork-versions.json'),JSON.stringify(manifest,null,2)+'\n');
const categories={uniform:'/shop/cosmetics/uniforms/red-line/locker.webp',arena:'/shop/cosmetics/arenas/toronto/cover.webp'};
await writeFile(path.join(web,'src/app/cosmetic-category-artwork.json'),JSON.stringify(Object.fromEntries(Object.entries(categories).map(([kind,url])=>[kind,`${url}?v=${manifest[url]}`])),null,2)+'\n');
const summary={files:report.length,unusedFiles:unused.length,before:report.reduce((s,x)=>s+x.before,0),after:report.reduce((s,x)=>s+x.after,0),excludedBytes:unused.reduce((s,x)=>s+x.bytes,0),filesDetail:report,unused};
const artifactDir=path.resolve(web,'../../artifacts/cosmetics-dev-release');await mkdir(artifactDir,{recursive:true});
await writeFile(path.join(artifactDir,apply?'display-sized-compression.json':'asset-validation.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({files:summary.files,unusedFiles:summary.unusedFiles,before:summary.before,after:summary.after,excludedBytes:summary.excludedBytes}));
