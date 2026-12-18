import {legendSample,legendShoot,legendAdvance,createLegendSession,LEGEND_RULES,legendWon} from './rules.js';
const $=id=>document.getElementById(id);
export function play(i,name){
 const index=[0,3,5][i],d=$('match'),rule=LEGEND_RULES[index];
 let s=createLegendSession(index,42),last=performance.now(),frame;
 d.querySelector('h3').textContent=name;
 $('shooter').src='art/skater1.webp';$('guard').src='art/keeper'+i+'.webp';
 d.showModal();
 d.onclose=()=>cancelAnimationFrame(frame);
 $('fire').onclick=()=>{s=s.phase==='finished'?createLegendSession(index,42):legendShoot(s)};
 function tick(now){
  if(!d.open)return;
  s=legendAdvance(s,Math.min(.1,(now-last)/1000));last=now;
  const a=legendSample(index,s.elapsed,42),f=s.flight;
  const pos=(id,x)=>$(id).style.left=x/5.72+'%';
  pos('goal',a.goalX);pos('guard',a.x);pos('shooter',a.playerX+66);
  $('shield').hidden=a.shieldX==null;if(!$('shield').hidden)pos('shield',a.shieldX);
  pos('disc',f?f.x:a.playerX);$('disc').style.top=(f?96-70*f.age/f.duration:96)+'%';
  $('score').textContent='Голы '+s.goals+' / '+rule.target+'　Броски '+s.shots+' / '+rule.shots+'　'+Math.ceil(rule.seconds-s.elapsed)+' с';
  $('fire').disabled=!!f;
  $('fire').textContent=s.phase==='finished'?'Ещё раз':'Бросок';
  $('notice').textContent=s.phase==='finished'?(legendWon(s)?'Победа!':'Попробуй ещё раз'):(f?'':({goal:'Гол!',save:'Вратарь отбил!',miss:'Мимо'}[s.last]|| (rule.streak?'Забей трижды подряд':'Бросай, когда откроется угол')));
  frame=requestAnimationFrame(tick);
 }
 tick(last);
}
