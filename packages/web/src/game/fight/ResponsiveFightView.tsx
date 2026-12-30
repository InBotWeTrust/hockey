import { sound } from '../../audio/world.js';
import { FightHitstop } from './fightHitstop.js';
import { FightMovementPresentation } from './fightMovementPresentation.js';
import { FightReserve } from './FightReserve.js';
import { useEffect,useRef,useState } from 'react';
import { Assets,type Application } from 'pixi.js';
import { FIGHT_ENTRANCE_MS,fightInRange,getFightPosture,neutralFightInput,type FightHeldInput } from '@hockey/game-core';
import { PixiStage } from '../PixiStage.js';
import { Fighter,FIGHT_ASSETS,BAR_FIGHT_ASSETS } from './Fighter.js';
import { FightTimeline } from './fightTimeline.js';
import { fightEntranceX } from './fightEntrance.js';
import { ResponsiveFightControls } from './ResponsiveFightControls.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import type { FightViewProps } from './FightView.js';
import './fight.css';
export function ResponsiveFightView(props:FightViewProps):JSX.Element{
 const {state,player,nowMs,currentPlayer,opponent}=props;const other=(1-player) as 0|1;
 const latest=useRef(props);latest.current=props;
 const app=useRef<Application|null>(null),fighters=useRef<Fighter[]>([]);
 const previousVisual=useRef(new Map<number,{pose:string;x:number}>());
 const flashes=useRef(new Map<number,HTMLSpanElement>());
 const timeline=useRef(new FightTimeline(state));timeline.current.observe(state,nowMs);
 const hitstop=useRef(new FightHitstop(state));
 if(props.skin==='bar')hitstop.current.observe(state,nowMs);
 const movement=useRef(new FightMovementPresentation());
 const held=useRef<FightHeldInput>(neutralFightInput());const predictedReady=useRef(0);
 const clock=useRef({now:nowMs,performance:performance.now()});clock.current={now:nowMs,performance:performance.now()};
 const [failed,setFailed]=useState(false);
 const terminal=state.status==='resolved'||state.status==='cancelled';
 const disabled=terminal||nowMs<state.phaseStartedAtMs||nowMs>=state.deadlineMs;
 const reset=(props.predictionReset??0)+state.phaseId*100000;
 useEffect(()=>{timeline.current.clearPrediction();movement.current.clear();predictedReady.current=0;held.current=neutralFightInput();},[reset]);
 const setInput=(input:FightHeldInput)=>{const p=latest.current;const id=p.onInput?.(input);if(id===false){held.current=neutralFightInput();movement.current.clear();return;}
  movement.current.input(p.state,p.player,clock.current.now+Math.max(0,performance.now()-clock.current.performance),input,typeof id==='string'?id:undefined,predictedReady.current);held.current={...input};};
 const attack=()=>{
   const current=latest.current;const posture=getFightPosture(current.state,current.player,current.nowMs);
   const ready=Math.max(predictedReady.current,posture.readyAtMs);
   if(current.nowMs<ready-150)return;
   const id=current.onAttack?.();if(id===false)return;
   // Server handles the final150ms buffer; do not replace the current action's picture.
   if(current.nowMs<ready)return;
   const crouch=held.current.crouch;
   timeline.current.predict(typeof id==='string'?id:crypto.randomUUID(),current.player,current.nowMs,crouch?'body':'head',crouch);
   predictedReady.current=current.nowMs+current.state.rules.windupMs+current.state.rules.activeMs+current.state.rules.attackRecoveryMs;
 };
 const layout=()=>{
  const a=app.current;if(!a)return;
  const p=latest.current;const liveTime=clock.current.now+Math.max(0,performance.now()-clock.current.performance);
  const time=p.skin==='bar'?hitstop.current.time(liveTime):liveTime;
  const host=a.canvas.parentElement;if(host&&host.clientWidth>0&&host.clientHeight>0&&(a.screen.width!==host.clientWidth||a.screen.height!==host.clientHeight))a.renderer.resize(host.clientWidth,host.clientHeight);
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  const scale=Math.min((a.screen.width-16)/580,a.screen.height*.84/512);
  const baseline=Math.min(a.screen.height*.9,a.screen.height*.6+405*scale*.5);
  const positions=movement.current.positions(p.state,p.player,time,predictedReady.current);
  fighters.current.forEach((fighter,side)=>{
   const index=(side===0?p.player:1-p.player) as 0|1;
   const visual=timeline.current.frame(p.state,index,time);
   const posture=getFightPosture(p.state,index,time);
   if(time===liveTime&&index===p.player&&time>=Math.max(posture.readyAtMs,predictedReady.current)&&p.state.hp[index]>0&&!visual.reaction&&!visual.pose.includes('attack')){
     visual.pose=held.current.crouch?(held.current.guard&&posture.guardUnits>0?'crouch_block':'crouch'):(held.current.guard&&posture.guardUnits>0?'block_head':'idle');
   }
   const x=a.screen.width*(p.player===0?positions[index]:1-positions[index])+(side===0?-8:8);
   fighter.view.position.set(fightEntranceX(a.screen.width,side as 0|1,p.state.phaseId,p.state.phaseStartedAtMs,time,reduced,scale,x),baseline);
   const margin=a.screen.width*.08;if(p.state.phaseId!==0||time>=p.state.phaseStartedAtMs)fighter.view.x=Math.max(margin,Math.min(a.screen.width-margin,fighter.view.x));
   fighter.update(visual.pose,scale*384,scale*512,reduced,visual.reaction,undefined,visual.pose==='lose'?Math.min(1,Math.max(0,(time-(p.state.endedAtMs??time)-200)/350)):undefined,visual.motion,visual.recovery);
   const before=previousVisual.current.get(index);
   const pan=side===0?-.3:.3;
   if(before){
     if(visual.pose.includes('attack')&&!before.pose.includes('attack'))sound('swing',.31,pan);
     if(visual.pose==='lose'&&before.pose!=='lose'){
       sound('fall',.55,pan);
       if(p.skin==='bar')sound('spectators',.24);
     }else if(Math.abs(before.x-positions[index])>.0001)sound(p.skin==='bar'?'foot':'stride',.23,pan,330);
   }
   previousVisual.current.set(index,{pose:visual.pose,x:positions[index]});
   const flash=flashes.current.get(index);
   if(flash){const r=visual.reaction;const visible=r&&(r.kind==='hit'||r.kind==='guard')&&r.progress>=0&&r.progress<1;
     const started=flash.hidden&&visible;
     flash.hidden=!visible;
     if(visible){const contact=[...(p.state.responsive?.contacts??[])].reverse().find(c=>c.defender===index&&c.outcome!=='miss');
       if(started)sound(r.kind==='guard'?'block':contact?.zone==='head'?'head':'body',.66,index===0?-.3:.3);
       const point=fighter.targets[contact?.zone??'head'];flash.style.left=`${fighter.view.x+point.x}px`;flash.style.top=`${fighter.view.y+point.y}px`;
       flash.dataset.kind=r.kind;flash.style.opacity=String(1-r.progress);flash.style.transform=`translate(-50%,-50%) scale(${.7+r.progress*.7})`;}}

  });
 };
 const layoutRef=useRef(layout);layoutRef.current=layout;
 useEffect(()=>{let frame=0;const tick=()=>{layoutRef.current();frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>{cancelAnimationFrame(frame);app.current=null;fighters.current=[];};},[]);
 return <section className="fight-scene fight-scene--responsive" aria-label="Драка"><div className="fight-stage"><div className="fight-scoreboard game-scoreboard game-scoreboard--stable-surface"><div className="fight-scoreboard__row game-scoreboard__row">
 {([player,other] as const).map((index,side)=><div key={index} className={`fight-health fight-health--${side} game-scoreboard__metric`} aria-label={`${side===0?'Ты':'Соперник'}: ${state.hp[index]} HP`}>
 <div className="fight-player-identity"><UserAvatar avatarUrl={(side===0?currentPlayer:opponent)?.avatarUrl} name={(side===0?currentPlayer:opponent)?.name??(side===0?'Ты':'Соперник')} size={28} alt={side===0?'Аватар текущего игрока':'Аватар соперника'}/>
 <span className="fight-health__name game-scoreboard__label">{(side===0?currentPlayer:opponent)?.name??(side===0?'Ты':'Соперник')}</span></div>
 <FightReserve kind="health" value={state.hp[index]} total={state.rules.initialHpByPlayer?.[index]??state.rules.initialHp}/>
 <FightReserve kind="guard" value={getFightPosture(state,index,nowMs).guardUnits} total={state.rules.guardUnitsByPlayer?.[index]??3}/></div>)}
 <div className="fight-timer game-scoreboard__metric game-scoreboard__metric--timer" role="timer"><span className="game-scoreboard__label">Время</span><strong className="game-scoreboard__value">{nowMs<state.phaseStartedAtMs ? (Math.max(0,Math.ceil((state.phaseStartedAtMs-FIGHT_ENTRANCE_MS-nowMs)/1000)) || 'Старт') : Math.max(0,Math.ceil((state.deadlineMs-nowMs)/1000))}</strong>{(nowMs<state.phaseStartedAtMs||state.status==='sudden_death')&&<small>{nowMs<state.phaseStartedAtMs?'Подготовка':'До первого попадания'}</small>}</div></div></div>
 <div className="fight-arena"><PixiStage preloadHockeyAssets={false} onResize={layout} onReady={a=>{app.current=a;void Assets.load([...FIGHT_ASSETS,...(props.skin==='bar'?BAR_FIGHT_ASSETS:[])]).then(()=>{if(app.current!==a)return;fighters.current=([0,1] as const).map(side=>{const f=new Fighter(side,props.skin==='bar'?(side===0?'player':'oleg'):undefined);a.stage.addChild(f.view);return f;});layoutRef.current();}).catch(()=>{if(app.current===a)setFailed(true);});}}/><div className="fight-feedback-layer" aria-hidden="true">{([0,1] as const).map(i=><span key={i} hidden className="fight-responsive-flash" ref={node=>{if(node)flashes.current.set(i,node);else flashes.current.delete(i);}}/>)}</div>{failed&&<p className="fight-notice" role="status">Игроки не загрузились.</p>}</div></div>
 <ResponsiveFightControls disabled={disabled} onInput={setInput} onAttack={attack} inRange={fightInRange(state,nowMs)} reset={reset}/></section>;
}
