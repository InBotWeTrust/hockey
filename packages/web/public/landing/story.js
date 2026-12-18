const $=id=>document.getElementById(id);
const scenes=[...document.querySelectorAll('section')];
const names=['Ультимейт Хоккей','У борта','Первый бросок','Мечта','Город','Выход на лёд','Больше, чем хоккей','Легенды ворот','Бар «4-й период»','Мировое турне','Кубок','Твоя история'];
const legends=['Вламислав Двояк','Хендрик Ловквист','Глеб Холдон','И другие легенды хоккея'];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clamp=n=>Math.min(1,Math.max(0,n));
function ease(n){n=clamp(n);return n*n*(3-2*n)}
const opacity=(id,n)=>$(id).style.opacity=n;
const holds=[7,8],span=.78;
// Each pair gives a local animation endpoint and its scroll budget in viewports.
// Keep wipes short and leave the native scroll gesture in control.
const pacing=[
 [[0.22,0.91],[0.78,1.27]], // Yard: read before moving in
 [[0.25,0.44],[0.78,1.34]], // Coach: reveal then read
 [[0.37,1.34],[0.62,0.35],[0.78,0.65]], // Aim, shoot, celebrate
 [[0.43,0.88],[0.78,1.21]], // Lights, then the arena
 [[0.13,0.62],[0.38,0.54],[0.45,0.64],[0.7,0.54],[0.78,0.62]], // Three city stops separated by pans
 [[0.24,0.8],[0.59,0.67],[0.78,0.84]], // Tunnel, rush, title
 [[0.78,3.54]], // Four modes
 [[0.78,5.91]], // Goalies
 [[0.78,5.91]], // Bar
 [[0.78,1.46]], // Tour
 [[0.46,0.82],[0.78,0.99]], // Cup
 [[0.51,1.36],[0.65,0.59]], // Return to the yard
];
const points=[[0,0]];
function append(end,length){
 points.push([end,points.at(-1)[1]+length]);
}
pacing.forEach((parts,i)=>{
 for(const [end,length] of parts)append(i+end,length);
 if(i<pacing.length-1)append(i+1,.32);
});
const total=points.at(-1)[1];
// Menu navigation and scrolling share the same reversible timeline.
function interpolate(value,axis){
 const other=1-axis;
 for(let k=1;k<points.length;k++){
  const a=points[k-1],b=points[k];
  if(value<=b[axis])return a[other]+(b[other]-a[other])*clamp((value-a[axis])/(b[axis]-a[axis]));
 }
 return points.at(-1)[other];
}
const track=p=>interpolate(p,0);
const position=y=>interpolate(y,1);
const distance=()=>Math.max(1,document.documentElement.scrollHeight-innerHeight);
function go(i){
 const offset=[0,.35,.17,.48,.12,.02,.1,.07,.07,.28,.46,.65][i];
 scrollTo({top:track(i+offset)*distance()/total,behavior:reduced.matches?'instant':'smooth'});
}
function modal(content){
 $('inside').innerHTML=content;
 $('panel').showModal();
}
$('menu').onclick=()=>{
 modal('<h2>Главы</h2>');
 names.forEach((title,i)=>{
  const b=document.createElement('button');b.textContent=(i+1)+' · '+title;
  b.onclick=()=>{$('panel').close();go(i)};$('inside').append(b);
 });
};
for(const d of document.querySelectorAll('dialog')){
 d.querySelector('.close').onclick=()=>d.close();
 d.onclick=e=>{if(e.target===d)d.close()};
}
$('home').onclick=()=>go(0);
const locations=[
 {art:'shop',alt:'Витрины с клюшками, коньками и хоккейной формой',text:'Подбери клюшку, коньки и форму.'},
 {art:'gym',alt:'Хоккеист выполняет становую тягу в зале у катка',text:'Освой становую тягу со штангой.'}
];
document.querySelectorAll('[data-stop]').forEach(b=>b.onclick=()=>{
 const location=locations[b.dataset.stop];
 if(!location)return go(5);
 modal(`<article class="location"><img src="art/${location.art}.webp" alt="${location.alt}"><div><h2>${b.textContent}</h2><p>${location.text}</p></div></article>`);
});
let selected=0,chapter=-1,manualMode=null,shot=0,request=0;
const lineup=$('lineup'),prev=$('prevKeeper'),next=$('nextKeeper');
function choose(i){
 selected=i;
 const group=i===legends.length-1;
 $('play').hidden=group;
 $('allLegends').hidden=!group;
 $('name').classList.toggle('group',group);
 $('name').textContent=legends[i];
 prev.disabled=i===0;
 next.disabled=i===legends.length-1;
 [...lineup.children].forEach((b,n)=>b.setAttribute('aria-pressed',i===n));
}
const step=()=>lineup.children[0].getBoundingClientRect().width;
function center(i){
 lineup.scrollTo({left:i*step(),behavior:reduced.matches?'instant':'smooth'});
}
legends.forEach((name,i)=>{
 const b=document.createElement('button');
 b.innerHTML='<img draggable="false" data-art="keeper'+i+'" alt="'+name+'">';
 b.onclick=()=>center(i);
 lineup.append(b);
});
choose(0);
prev.onclick=()=>center(selected-1);
next.onclick=()=>center(selected+1);
lineup.onscroll=()=>{
 const i=Math.max(0,Math.min(legends.length-1,Math.round(lineup.scrollLeft/step())));
 if(i!==selected)choose(i);
};
lineup.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
 e.preventDefault();
 const i=selected+(e.key==='ArrowLeft'?-1:1);
 lineup.children[i]?.focus({preventScroll:true});
 center(i);
};
let drag;
lineup.onpointerdown=e=>{
 if(e.pointerType!=='mouse'||e.button!==0)return;
 drag={x:e.clientX,left:lineup.scrollLeft};
};
lineup.onpointermove=e=>{
 if(!drag||!e.buttons||e.pointerType!=='mouse')return;
 const dx=drag.x-e.clientX;
 if(!lineup.hasPointerCapture(e.pointerId)){
  if(Math.abs(dx)<5)return;
  lineup.setPointerCapture(e.pointerId);
  lineup.classList.add('dragging');
 }
 lineup.scrollLeft=drag.left+dx;
};
lineup.onpointerup=lineup.onpointercancel=lineup.onlostpointercapture=()=>{
 drag=null;
 lineup.classList.remove('dragging');
};
$('play').onclick=async()=>{const i=selected;if(i===legends.length-1)return;const {play}=await import('./match.js');play(i,legends[i])};
for(let i=0;i<52;i++){
 const dot=document.createElement('i'),r=Math.random()*3+1;
 dot.style.cssText='width:'+r+'px;height:'+r+'px;left:'+Math.random()*100+'%;top:'+Math.random()*90+'%;animation-delay:-'+Math.random()*9+'s;animation-duration:'+(3+Math.random()*6)+'s';
 $('snow').append(dot);
}
const modes=[...document.querySelectorAll('[data-mode]')];
const captions=['Выйди один на один с другим игроком.','Пройди отбор и поборись за кубок.','Работай над силой и точностью броска.','Обсуди матч и договорись о реванше.'];
let shown=-1;
function showMode(i){
 if(shown===i)return;
 shown=i;
 $('mode').textContent=modes[i].textContent;
 $('description').textContent=captions[i];
 modes.forEach((b,j)=>{
  b.setAttribute('aria-pressed',j===i);
  $('pair').children[j].classList.toggle('current',j===i);
 });
 $('pair').style.rotate=(i%2?3:-3)+'deg';
}
function selectMode(i){manualMode=(i+modes.length)%modes.length;showMode(manualMode)}
modes.forEach((b,i)=>b.onclick=()=>selectMode(i));
const pair=$('pair');
let startX,wheelAt=-Infinity;
pair.onpointerdown=e=>{
 if(!e.isPrimary)return;
 startX=e.clientX;pair.setPointerCapture(e.pointerId);
};
pair.onpointerup=e=>{
 if(!e.isPrimary||Math.abs(e.clientX-startX)<30)return;
 selectMode(shown+Math.sign(startX-e.clientX));
};
pair.onwheel=e=>{
 if(Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;
 e.preventDefault();
 if(performance.now()-wheelAt>220)selectMode(shown+Math.sign(e.deltaX));
 wheelAt=performance.now();
};
const room=$('room'),hall=$('hall'),zones=[...hall.querySelectorAll('button')];
const rules=['Кто точнее попадёт в яблочко — ты или Дарья?','Сыграй с Вероникой в «восьмёрку».','Попробуй прижать руку Олега к столу.','Набери больше очков, чем Григорий, но не больше 21.'];
const arrows=[...$('games').querySelectorAll('button')];
let zone=-1;
function focusZone(i){
 if(zone===i)return;
 zone=i;
 zones.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
 $('games').querySelector('h3').textContent=zones[i].dataset.game;
 $('games').querySelector('p').textContent=rules[i];
 arrows[0].disabled=i===0;arrows[1].disabled=i===zones.length-1;
}
function visit(i){
 const b=zones[i];if(!b)return;
 focusZone(i);
 hall.style.setProperty('--focus',b.offsetLeft+'px');
 room.scrollTo({left:b.offsetLeft-room.clientWidth/2,behavior:reduced.matches?'instant':'smooth'});
 hall.classList.add('closeup');
}
zones.forEach((b,i)=>b.onclick=()=>visit(i));
arrows.forEach((b,i)=>b.onclick=()=>visit(zone+(i?1:-1)));
room.onscroll=()=>{
 if(hall.classList.contains("closeup"))return;
 if(room.scrollLeft<2)return focusZone(0);
 if(room.scrollLeft+room.clientWidth>=room.scrollWidth-2)return focusZone(zones.length-1);
 const x=room.scrollLeft+room.clientWidth/2;
 const nearest=zones.reduce((a,b)=>Math.abs(a.offsetLeft-x)<Math.abs(b.offsetLeft-x)?a:b);
 focusZone(zones.indexOf(nearest));
};
let grab;
room.onpointerdown=e=>{
 hall.classList.remove('closeup');
 if(e.pointerType==='mouse'&&e.button===0)grab=[e.clientX,room.scrollLeft];
};
room.onpointermove=e=>{
 if(!grab||!e.buttons||Math.abs(grab[0]-e.clientX)<5)return;
 room.setPointerCapture(e.pointerId);
 room.scrollLeft=grab[1]+grab[0]-e.clientX;
};
room.onpointerup=room.onpointercancel=()=>{grab=null};
room.onwheel=e=>{if(Math.abs(e.deltaX)>Math.abs(e.deltaY))hall.classList.remove('closeup')};
focusZone(0);

$('aim').onclick=()=>{shot=performance.now();queue()};
$('next').onclick=()=>go((chapter+1)%scenes.length);
function load(n){
 scenes[n]?.querySelectorAll('[data-art]').forEach(img=>{
  img.src='art/'+img.dataset.art+'.webp';delete img.dataset.art;
 });
}
function draw(i,t){
 const s=scenes[i],m=reduced.matches?0:1,u=ease(t/.79)*m;
 const zoom=(q,z)=>s.querySelector(q).style.transform='scale('+z+')';
 if(i===0||i===5){
  const v=reduced.matches?1:u;
  zoom('.bg',1+.12*v);
  zoom('.gate',1+1.65*v);
  s.querySelector('.gate').style.opacity=1-ease((v-.52)*3);
  s.querySelector('.light').style.opacity=1-v;
  zoom('.player',1+.78*v);
  if(i===0){
   const a=s.querySelector('strong');
   a.style.transform='translateY('+(-55*v)+'%) scale('+(1-.25*v)+')';
   a.style.opacity=1-ease(v*2);
   s.querySelector('span').style.transform='translateY('+(30*v)+'%) scale('+(1+.067*v)+')';
   opacity('lead',1-ease(v*4.2)*(m?1:0));
   if(!m){a.style.opacity=1;a.style.transform='none';s.querySelector('span').style.transform='none'}
  }else{
   const r=ease((v-.38)/.5);
   opacity('exit',1-ease(v/.35));opacity('brand',r);
   $('brand').style.transform='translateY('+(90*(1-r))+'%) skew(-10deg) scale('+(.55+.45*r)+','+(.55+(Math.min(1.43,.123*innerHeight/Math.min(innerWidth*.16,innerHeight*.12))-.55)*r)+')';
  }
 }
 if(i===1){
  zoom('.panel img',1+u*.16);
  s.querySelector('.insert').style.transform='translateX('+(-150*m*(1-ease(t*4)))+'%) rotate('+(u*12)+'deg)';
  s.querySelector('.panel').style.transform='translateY('+(u*-9)+'%)';
 }
 if(i===2){
  const age=performance.now()-shot;
  let flight=shot?clamp(age/450):ease((t-.37)*4);
  if(shot&&age<460)queue();
  if(!m)flight=Math.round(flight);
  $('puck').style.setProperty('--dx',.18*(1-flight));
  $('puck').style.setProperty('--dy',.29*(1-flight)-Math.sin(Math.PI*flight)*.08);
  zoom('#puck',1-flight*.67);
  opacity('aim',flight?0:1);
  $('result').textContent=flight===1?'Гол!':'Первый бросок';
  $('prompt').textContent=flight===1?'Нажми на ворота ещё раз':'Нажми на ворота';
  zoom('.bg',1+flight*.1);
 }
 if(i===3){
  zoom('.bg',1+u*.4);zoom('.player',1+.6*u);
  const a=m?ease((t-.1)*3):1;
  opacity('beams',a);s.querySelector('.bg').style.filter='brightness('+(.34+.68*a)+')';
  s.querySelector('h2').style.transform='translateY('+(70*(1-a))+'%) skew(-10deg) scale('+(.6+.4*a)+')';
 }
 if(i===4){
  const w=$('pan').offsetWidth;
  const focus=m?.17+.31*ease((t-.13)*4)+.34*ease((t-.45)*4):t<.3?.17:t<.58?.48:.82;
  $('pan').style.transform='translateX('+Math.min(0,Math.max(innerWidth-w,innerWidth/2-w*focus))+'px)';
 }
 if(i===6)showMode(manualMode??Math.min(3,Math.floor(t*5)));
 if(i===9){
  zoom('.bg',1.18-.18*u);
  s.querySelector('path').style.strokeDashoffset=m?1-u:0;
 }
 if(i===10)zoom('.bg',1+(1-u)*m*.85);
 if(i===11){
  const v=m?ease(t/.51):1;
  opacity('backyard',v);opacity('pro',1-v);opacity('kid',v);opacity('shadow',v*.78);
  $('pro').style.transform='scale('+(1-.42*v)+')';
  s.querySelector('.copy').style.opacity=v;
 }
}
// Move once per stop. Horizontal swipes remain independent between stops.
let lastStop=-1;
function followChapter(active,p){
 if(!holds.includes(active)){lastStop=-1;return}
 const index=Math.min(3,Math.floor(4*clamp((p-active)/span)));
 const stop=active*4+index;
 if(lastStop===stop)return;
 lastStop=stop;
 if(active===7)center(index);
 else visit(index);
}
function paint(){
 request=0;
 const p=position(clamp(scrollY/distance())*total),i=Math.floor(p),t=p-i;
 const fade=reduced.matches?0:ease((t-.78)/.22);
 const active=i+(fade>.5?1:0);
 if(chapter!==active){
  chapter=active;
  const last=active===scenes.length-1;
  document.querySelector('footer > a').hidden=![0,5,11].includes(active);
  document.querySelector('footer > a').textContent=last?'Начать карьеру':'Начать играть';
  document.querySelector('footer nav').hidden=!last;
  if(active!==2)shot=0;
  if(active!==6)manualMode=null;
  $('count').textContent=active===0?names[0].replace(' ','\n'):names[active];
  $('next').textContent=active===scenes.length-1?'В начало':'Листай вниз';
  $('next').classList.toggle('back',active===scenes.length-1);
 }
 followChapter(active,p);
 $('menu').style.setProperty('--fill',100*clamp(scrollY/distance())+'%');
 opacity('snow',Math.max(clamp(5.5-p),clamp((p-11)*2)));
 load(i);if(t>.04||i>0)load(i+1);
 const iris=i===2&&fade>0;
 $('flight').style.display=iris?'block':'none';
 if(iris)$('flight').style.setProperty('--size',Math.sin(Math.PI*fade));
 $('slash').style.display=fade&&!iris?'block':'none';
 $('slash').style.transform='translateX('+(-36+140*fade)+'%)';
 scenes.forEach((s,j)=>{
  const visible=j===i||j===i+1&&fade>0;
  s.classList.toggle('active',visible);s.inert=j!==active;
  if(!visible)return;
  s.style.clipPath=iris?(j===i||fade>.5?'none':'inset(100%)'):j===i?'none':'polygon(0 0,'+(fade*140)+'% 0,'+(fade*140-40)+'% 100%,0 100%)';
  const alpha=j===i?1-ease(fade*4):ease((fade-.75)*4);
  s.querySelector('.copy').style.opacity=alpha;
  s.querySelector('.copy').style.transform='translateY('+(j===i?-30*fade:36*(1-fade))+'px)';
  draw(j,j===i?t:0);
 });
}
function queue(){if(!request)request=requestAnimationFrame(paint)}
addEventListener('pointermove',e=>{
 if(reduced.matches||e.pointerType!=='mouse')return;
 $('stage').style.setProperty('--x',(e.clientX/innerWidth-.5)*-10+'px');
 $('stage').style.setProperty('--y',(e.clientY/innerHeight-.5)*-8+'px');
});
addEventListener('scroll',queue,{passive:true});addEventListener('resize',queue);reduced.addEventListener('change',queue);paint();
