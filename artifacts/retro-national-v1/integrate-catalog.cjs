const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),web=path.join(root,'packages/web'),pub=path.join(web,'public');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const config=read(__dirname+'/config.json'),manifest=read(__dirname+'/manifest.json');
const catalogFile=root+'/artifacts/cosmetics-dev-release/catalog.json',catalog=read(catalogFile);
const regFile=web+'/src/components/locker-uniform-registration.json',reg=read(regFile);
const descriptions={
 'canada-1972':'Бело-красная форма с крупным кленовым листом на свитере. Красные шорты и краги, белый шлем. В комплекте есть вратарская форма.',
 'usa-1980':'Тёмно-синий свитер с белыми плечами, красно-белыми полосами и надписью USA. Тёмно-синие шорты и краги, белый шлем. В комплекте есть вратарская форма.',
 'sweden-1978':'Жёлтый свитер с синими полосами и тремя синими коронами. Синие шорты и краги, жёлтый шлем. В комплекте есть вратарская форма.',
 'finland-1980':'Синий свитер с белыми плечами, надписями FINLAND и SUOMI и золотым львом на груди. Синие шорты и краги, белый шлем. В комплекте есть вратарская форма.',
 'czechia-1998':'Красный свитер с белой окантовкой, гербом Чехии и сине-белыми вставками внизу. Синие шорты, красные краги и шлем. В комплекте есть вратарская форма.',
};
const labels={'ultimate-player-left':'Стойка · влево','ultimate-player-right':'Стойка · вправо','ultimate-player-left-shoot':'Бросок · влево','ultimate-player-right-shoot':'Бросок · вправо','player-falling':'Споткнулся','player-rest':'Усталость','goalie-ready':'Вратарь · стойка','goalie-save':'Вратарь · сейв'};
const products=[];
for(const kit of config.kits){
 const slug='retro-'+kit.id,id='uniform-'+slug,url='/shop/cosmetics/uniforms/'+slug;
 const dest=pub+url;fs.mkdirSync(dest,{recursive:true});
 for(const role of Object.keys(labels))fs.copyFileSync(path.join(__dirname,kit.id,role+'.webp'),path.join(dest,role+'.webp'));
 for(const role of ['locker','cover'])fs.copyFileSync(path.join(__dirname,'shop-covers',kit.id,role+'.webp'),path.join(dest,role+'.webp'));
 const entry=structuredClone(reg['uniforms/red-machine']);entry.file='../../shop/cosmetics/uniforms/'+slug+'/locker.webp';
 for(const [role,part] of Object.entries(entry.parts)){
  const source=path.join(root,manifest.assets[kit.id+'/'+role].file),hash=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').slice(0,12);
  part.file=`uniforms/national-retro/${slug}/${role}-${hash}.webp`;
  const target=path.join(pub,'locker-room/v1',part.file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);
 }
 reg['uniforms/'+slug]=entry;
 const sprites=Object.fromEntries(Object.keys(labels).map(role=>[role,url+'/'+role+'.webp']));
 const product={id,kind:'uniform',title:kit.name.replace(' · ',' '),description:descriptions[kit.id],coins:74500,cover:url+'/locker.webp',images:[{src:url+'/locker.webp',label:'В раздевалке'},{src:url+'/cover.webp',label:'Раскладка на льду'},...Object.entries(labels).map(([role,label])=>({src:sprites[role],label}))],sprites};
 const index=catalog.findIndex(p=>p.id===id);if(index<0)catalog.push(product);else catalog[index]=product;products.push(product);
}
fs.writeFileSync(catalogFile,JSON.stringify(catalog,null,2)+'\n');fs.writeFileSync(regFile,JSON.stringify(reg,null,2)+'\n');
const rows=products.map(p=>`('${p.id}','uniform','${JSON.stringify(p).replaceAll("'","''")}'::jsonb)`).join(',\n');
fs.writeFileSync(root+'/packages/server/db/migrations/279_national_retro_uniforms.sql','-- Five national retro uniforms; amateur access, no bonus completion gate.\ninsert into cosmetic_product(id,kind,data) values\n'+rows+';\n');
fs.writeFileSync(__dirname+'/shop-covers/descriptions.txt',products.map(p=>p.title+'\n'+p.description).join('\n\n')+'\n');
console.log(JSON.stringify({products:products.map(p=>p.id),coins:74500,artworkFiles:75}));
