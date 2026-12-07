const fs=require('node:fs');const path=require('node:path');const{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..');const sharp=createRequire(root+'/packages/web/package.json')('sharp');
function bounds(data,info){let l=info.width,t=info.height,r=-1,b=-1;for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++)if(data[(y*info.width+x)*4+3]>160){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}if(r<0)throw Error('Empty image');return{left:l,top:t,width:r-l+1,height:b-t+1};}
(async()=>{const[role,source]=process.argv.slice(2);if(!/^[a-z-]+$/.test(role))throw Error('Invalid role');const dest=root+'/packages/web/public/shop/cosmetics/uniforms/red-machine/'+role+'.webp';fs.mkdirSync(path.dirname(dest),{recursive:true});let record={source,file:dest.replace(root+'/packages/web/public','')};
if(role==='cover'||role==='locker'){await sharp(source).resize(640,640,{fit:'cover'}).webp({quality:94}).toFile(dest);}else{
const ref=root+'/packages/web/public/'+(role.startsWith('goalie-')?'shop/cosmetics/uniforms/retro-1980/':'sprites/')+role+'.webp';
const original=await sharp(ref).ensureAlpha().raw().toBuffer({resolveWithObject:true}),generated=await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true});const a=bounds(original.data,original.info),b=bounds(generated.data,generated.info);
const normalized=await sharp(source).extract(b).resize(a.width,a.height,{fit:'fill'}).png().toBuffer();
await sharp({create:{width:original.info.width,height:original.info.height,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:normalized,left:a.left,top:a.top}]).webp({lossless:true}).toFile(dest);
const out=await sharp(dest).ensureAlpha().raw().toBuffer();let intersection=0,union=0,mismatch=0;for(let i=3;i<out.length;i+=4){const x=original.data[i]>160,y=out[i]>160;if(x&&y)intersection++;if(x||y)union++;if(x!==y)mismatch++;}
record={...record,reference:ref,canvas:{width:original.info.width,height:original.info.height},originalBounds:a,generatedBounds:b,normalizedBounds:bounds(out,original.info),silhouetteIoU:Number((intersection/union).toFixed(6)),silhouetteMismatchPixels:mismatch,alignmentStatus:mismatch===0?'exact-silhouette':'requires-pixel-review'};
}
const manifestFile=path.join(__dirname,'assets.json');const manifest=fs.existsSync(manifestFile)?JSON.parse(fs.readFileSync(manifestFile)):{assets:{}};manifest.assets[role]=record;fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({role,...record}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
