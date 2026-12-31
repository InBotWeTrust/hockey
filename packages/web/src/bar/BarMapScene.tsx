import {SectionLoading} from '../components/SectionLoading.js';
import {useBarSceneReady} from './useBarSceneReady.js';
import {MapExitLink} from '../components/MapExitLink.js';
import {useCallback,useEffect,useLayoutEffect,useRef,useState,Fragment,type CSSProperties} from 'react';
import {barActionsFor,isBarAssetPath,type BarAction,type BarOccupantId} from '@hockey/game-core';
import {BarTerminal,Scoreboard,type TerminalTab} from './BarTerminal';
import type {OnlineBarGame} from './barLobbyNavigation';
import {ArrowLeft} from 'lucide-react';
import type {BarSceneProps} from './BarScene.js';
import {CharacterEmotionFigure} from './CharacterEmotionFigure.js';
import {CharacterHitArea} from './CharacterHitArea.js';
import {barCharacters,type BarCharacter} from './conversationApi.js';
import {BarAvatarDock} from './BarAvatarDock.js';
import {BarIdentityPanel} from './BarIdentityPanel.js';
import {useHorizontalPan} from './useHorizontalPan.js';
import {useBarLighting} from './barLighting.js';
import {barMapBackground} from './barMapArtwork.js';
import {CharacterGesture} from './characterGesture.js';
import {useBarInvitation,type PendingBarInvitation} from './useBarInvitation.js';
import './bar-map-scene.css';
import './bar-terminal.css';
import './hall-camera.css';

// Coordinates belong to the full 2172 x 724 source, independent of viewport width.
const classicPlaces:Partial<Record<BarOccupantId,{x:number;floor:number;height:number}>>={
 oleg:{x:16,floor:84,height:46},igor:{x:38,floor:59,height:45},
 veronika:{x:51,floor:85,height:40},timofey:{x:61,floor:88,height:41},
 arsenich:{x:71,floor:91,height:43},maria:{x:80.5,floor:91,height:41},
 grigory:{x:89.5,floor:90,height:42},daria:{x:97,floor:87,height:45},
 broadcasts:{x:23,floor:60,height:0},online:{x:59.5,floor:60,height:0},
};
interface Target {id:string;owner:BarOccupantId;label:string;box:[number,number,number,number];action?:BarAction}
const classicTargets:Target[]=[
 {id:'armwrestling',owner:'oleg',label:'Играть в армрестлинг с Олегом',box:[3.5,46,11,30],action:'armwrestling'},
 {id:'television',owner:'broadcasts',label:'Открыть трансляции',box:[18.3,22.5,10,18],action:'broadcasts'},
 {id:'club-cards',owner:'igor',label:'Клубные карты',box:[42.3,32,3.3,8]},
 {id:'scoreboard',owner:'igor',label:'Рейтинг бара',box:[37.75,4.35,6.65,12.1]},
 {id:'billiards',owner:'veronika',label:'Играть в бильярд с Вероникой',box:[49.8,23,5,30],action:'billiards'},
 {id:'terminal',owner:'online',label:'Открыть терминал',box:[57.5,23,4.5,17]},
 {id:'battleship',owner:'timofey',label:'Играть в морской бой с Тимофеем',box:[64,48,4.6,12],action:'battleship'},
 {id:'checkers',owner:'arsenich',label:'Играть в шашки с Арсеничем',box:[74.3,56,5,9],action:'checkers'},
 {id:'maria-cards',owner:'maria',label:'Играть в карты с Марией',box:[80.5,60,5,7],action:'cards'},
 {id:'grigory-cards',owner:'grigory',label:'Играть в очко с Григорием',box:[92.5,60,5.7,8],action:'ochko'},
 {id:'darts',owner:'daria',label:'Играть в дартс с Дарьей',box:[94.5,18,5.4,24],action:'darts'},
];
const layeredPlaces:typeof classicPlaces={
 ...classicPlaces,broadcasts:{x:422/18,floor:60,height:0},online:{x:1075/18,floor:60,height:0},igor:{x:38,floor:61,height:43},
 oleg:{x:8,floor:76,height:46},veronika:{x:51,floor:73,height:37},
 timofey:{x:64,floor:72,height:38},arsenich:{x:94.1,floor:75,height:37},
 maria:{x:84,floor:72.5,height:37},grigory:{x:74,floor:74,height:37},
 daria:{x:89,floor:64,height:40},
};
// Frame the whole room around the portrait. Offsets are fractions of room height.
const portraits:Record<BarCharacter,{zoom:number;dx:number;top:number}>={
 oleg:{zoom:3.04,dx:-.021,top:.08},igor:{zoom:2.82,dx:0,top:.073},
 veronika:{zoom:3.48,dx:.085,top:.066},timofey:{zoom:3.31,dx:.021,top:.064},
 grigory:{zoom:3.46,dx:.028,top:.046},maria:{zoom:3.43,dx:.016,top:.073},
 daria:{zoom:4.03,dx:.027,top:.047},arsenich:{zoom:3.27,dx:-.006,top:.069},
};
const newCharacters=new Set(['timofey','arsenich','maria','grigory','daria']);
// Traced in a 1800 x 600 view of the layered panorama. The older portraits have different poses.
const talkContours:Partial<Record<BarOccupantId,string>>={
 oleg:'M124 179H165L170 208L166 219L187 233L205 317L197 341L202 401L224 437L212 453H175L166 361L158 330L145 345L144 399L110 403L99 329L84 286L91 246L121 220Z',
 igor:'M664 110H700L704 136L701 150L720 165L726 210L714 221H646L642 183L650 161L667 151Z',
 veronika:'M890 219H918L923 249L917 257L946 266L961 306L946 331L951 429L922 436L890 435L894 321L863 312L872 279L886 259Z',
 timofey:'M1128 210H1164L1169 254L1196 262L1216 311L1207 329L1190 428L1161 426L1159 344L1132 340L1118 395L1095 389L1101 328L1089 305L1108 266L1129 254Z',
 grigory:'M1310 232L1350 226L1358 263L1382 275L1402 320L1382 341L1394 417L1355 432L1334 355L1320 420L1291 424L1297 337L1263 308L1282 273L1307 265Z',
 maria:'M1492 218L1531 216L1539 259L1559 274L1580 320L1567 333L1541 303L1540 342L1527 428L1490 429L1490 303L1467 331L1456 315L1475 270L1496 258Z',
 daria:'M1584 147L1625 145L1634 185L1641 232L1626 281L1613 377L1581 378L1587 284L1572 236L1569 199L1582 184Z',
 arsenich:'M1672 231H1713L1718 265L1743 280L1761 325L1745 354L1740 425L1704 420L1696 365L1683 434L1651 437L1658 347L1629 329L1649 280L1668 269Z',
};
const mapBox=(x:number,y:number,w:number,h:number):Target['box']=>[x/18,y/6,w/18,h/6];
// Cover the visible surface and front edge, leaving knees and hands available for conversation.
const gameZones:Record<string,Target['box']>={
 television:mapBox(332,141,180,98),
 terminal:mapBox(1037,138,76,104),
 scoreboard:mapBox(680,24.5,116,76),
 armwrestling:mapBox(244,294,199,76),
 battleship:mapBox(1056,333,102,71),
 checkers:mapBox(1635,351,153,79),
 'maria-cards':mapBox(1441,356,112,54),
 'grigory-cards':mapBox(1252,355,120,56),
 billiards:mapBox(871,103,112,157),
 darts:mapBox(1705,125,74,96),
 'club-cards':mapBox(763,186,55,49),
};

const layeredProps=[
 {id:'armwrestling-table',target:'armwrestling',box:[13.3,45.4,11.4,33.6]},
 {id:'battleship-table',target:'battleship',box:[57.7,54,7.5,23]},
 {id:'checkers-table',target:'checkers',box:[90.8,57,8.6,24.3]},
 {id:'maria-cards-table',target:'maria-cards',asset:'/bar/map-v36/cards-table-v1.webp',box:[79.2,59.5,8,17.5]},
 {id:'grigory-cards-table',target:'grigory-cards',asset:'/bar/map-v36/cards-table-v1.webp',box:[68.5,59,8.8,19.2]},
] satisfies {id:string;target:string;asset?:string;box:Target['box']}[];
const layeredTargets=classicTargets.map(target=>({...target,box:gameZones[target.id]??target.box}));
const rectangle=([left,top,width,height]:Target['box']):CSSProperties=>({left:`${left}%`,top:`${top}%`,width:`${width}%`,height:`${height}%`});

/** Layered panorama and the archived flat preview share the same actions. */
export function BarMapScene({layout,novice=true,activeSlotId,onSelectSlot,onAction,onTalk,onStaffRoom,onVisitorShop,onBack,notice,onPhysicalIncident,characterEmotions={},activityCounts={},onlineGame,onlineRequestKey,hideIdentity=false,conversationStarted=false,layered=false}:BarSceneProps&{layered?:boolean}){
 const places=layered?layeredPlaces:classicPlaces;
 const targets=layered?layeredTargets:classicTargets;
 const dockLayout=layered?{...layout,slots:[...layout.slots].sort((a,b)=>
  (a.occupantId?places[a.occupantId]?.x??100:100)-(b.occupantId?places[b.occupantId]?.x??100:100))}:layout;
 const lighting=useBarLighting('map',layered);
 const background=layered?barMapBackground(lighting.phase):'/bar/map-v29/day-v1.webp';
 const viewport=useRef<HTMLDivElement>(null),world=useRef<HTMLDivElement>(null),camera=useRef<HTMLDivElement>(null);
 const {scene, status, retry}=useBarSceneReady();
 const incident=useRef(onPhysicalIncident);incident.current=onPhysicalIncident;
 const gestureTarget=useRef<BarCharacter|null>(null);
 const [gesture]=useState(()=>new CharacterGesture(()=>{if(gestureTarget.current)incident.current?.(gestureTarget.current);}));
 const pan=useHorizontalPan(viewport,()=>gesture.cancel());
 useEffect(()=>{const el=viewport.current;if(!el)return;const wheel=(e:WheelEvent)=>{if(e.ctrlKey||e.metaKey||!e.cancelable||Math.abs(e.deltaY)<=Math.abs(e.deltaX)||hideIdentity||el.scrollWidth<=el.clientWidth)return;e.preventDefault();el.scrollLeft+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?el.clientWidth:1)};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel)},[hideIdentity]);
 const positioned=useRef(false);
 const [game,setGame]=useState<OnlineBarGame>(onlineGame??'cards');
 const [tvPinned,setTvPinned]=useState(false);
 const resumeTv=useCallback(()=>setTvPinned(false),[]);
 const chooseGame=(id:OnlineBarGame)=>{setGame(id);setTvPinned(true);};
 const [terminalTab,setTerminalTab]=useState<TerminalTab|null>(null);
 const terminalOpen=terminalTab!==null;
 const [terminalSource,setTerminalSource]=useState<'terminal'|'tv'>('terminal');
 const nearTerminal=terminalOpen&&terminalSource==='terminal'&&!hideIdentity;
 const openTerminal=()=>{
   setTerminalSource('terminal');
   setTerminalTab('play');
 };
 const slot=layout.slots.find(s=>s.id===activeSlotId)??layout.slots[0]!;
 const owner=slot.occupantId,profile=owner?layout.profiles[owner]:null;
 const incomingInvitation=useBarInvitation(owner==='online'&&!hideIdentity);
 const [terminalInvitation,setTerminalInvitation]=useState<PendingBarInvitation|null>(null);
 const openedInvitation=useRef<string|null>(null),terminalDismissed=useRef(false);
 useEffect(()=>{setTerminalInvitation(null);openedInvitation.current=null;terminalDismissed.current=false;},[owner]);
 useEffect(()=>{
  if(owner!=='online'||!incomingInvitation||openedInvitation.current===incomingInvitation.id)return;
  openedInvitation.current=incomingInvitation.id;setTerminalInvitation(incomingInvitation);
  if(!terminalDismissed.current){
   setGame(incomingInvitation.kind);
   openTerminal();
  }
 },[owner,incomingInvitation]);
 const active=useRef(owner);active.current=owner;
 const destination=(id:BarOccupantId)=>{
  const x=places[id]?.x;if(x===undefined||!viewport.current||!world.current)return null;
  const width=viewport.current.clientWidth,room=world.current.clientWidth;
  const person=room*x/100;
  let left=person-width/2;
  // On narrow screens keep the nearby pad or dartboard in reach alongside the person.
  if(layered&&(id==='oleg'||id==='daria')){
   const [start,,span]=id==='oleg'?gameZones.armwrestling!:gameZones.darts!;
   const gameCenter=room*(start+span/2)/100;
   const margin=id==='oleg'?32:Math.min(76,room*span/200);
   left=Math.max(left,Math.min(person-width*.20,gameCenter+margin-width));
  }
  return Math.max(0,Math.min(room-width,left));
 };
 const centered=(id:BarOccupantId)=>{const left=destination(id);return left===null||Math.abs((viewport.current?.scrollLeft??0)-left)<=4;};
 const focus=(id:BarOccupantId,behavior:ScrollBehavior='smooth')=>{
  const left=destination(id);if(left===null)return;
  viewport.current?.scrollTo?.({left,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':behavior});
 };
 const select=(id:BarOccupantId,talking=false)=>{const next=layout.slots.find(s=>s.occupantId===id);if(next){if(owner!==id||!centered(id))gesture.cancel();if(id!=='online')setTerminalTab(null);if(owner===id&&!talking)focus(id);onSelectSlot(next.id);}};
 const ready=(id:BarOccupantId)=>{if(!layout.slots.some(s=>s.occupantId===id))return false;select(id);return true;};
 const act=(action:BarAction,id:BarOccupantId)=>{if(ready(id))onAction(action,id);};
 const talking=useRef(hideIdentity);talking.current=hideIdentity;
 const frameConversation=(id:BarOccupantId)=>{
  const el=viewport.current, room=world.current, layers=camera.current;
  const place=places[id], portrait=portraits[id as BarCharacter];
  if(!el||!room||!layers||!place||!portrait)return;
  // Stop any dock momentum at this exact frame. The scroll offset survives closing.
  const start=el.scrollLeft;
  el.scrollTo?.({left:start,behavior:'instant'});
  const {zoom,dx,top}=portrait;
  const width=room.clientWidth,height=width/3;
  const x=start+el.clientWidth/2+dx*height-zoom*width*place.x/100;
  const y=height*(top-zoom*(place.floor-place.height)/100);
  const minX=start+el.clientWidth-width*zoom;
  layers.style.setProperty('--camera-x',Math.min(start,Math.max(minX,x))+'px');
  layers.style.setProperty('--camera-y',y+'px');
  layers.style.setProperty('--camera-zoom',String(zoom));
 };
 useLayoutEffect(()=>{if(owner&&!hideIdentity)focus(owner,positioned.current?'smooth':'auto');positioned.current=true;if(owner!=='online')setTerminalTab(null);gesture.cancel();gestureTarget.current=null;},[owner]);
 useEffect(()=>{if(onlineGame&&owner==='online'&&!hideIdentity){setGame(onlineGame);setTerminalInvitation(null);openTerminal();}},[onlineGame,onlineRequestKey,owner,hideIdentity]);
 useEffect(()=>()=>gesture.cancel(),[gesture]);
 useLayoutEffect(()=>{if(hideIdentity&&owner)frameConversation(owner)},[hideIdentity,owner]);
 useEffect(()=>{
  const el=viewport.current;if(!el||typeof ResizeObserver==='undefined')return;
  let width=el.clientWidth,height=el.clientHeight;
  const observer=new ResizeObserver(()=>{if(width===el.clientWidth&&height===el.clientHeight)return;width=el.clientWidth;height=el.clientHeight;gesture.cancel();if(active.current){if(talking.current)frameConversation(active.current);else focus(active.current,'auto');}});observer.observe(el);return()=>observer.disconnect();
 },[]);
 return <>
 {status!=='ready' && <div className="bar-scene-loading">
   {status==='failed'
    ? <SectionLoading message="Не удалось загрузить бар." retry={retry}/>
    : <SectionLoading message="Загружаем бар…"/>}
 </div>}
 <main ref={scene} data-near-terminal={nearTerminal?"yes":"no"} data-focus={owner} data-talking={hideIdentity?"yes":"no"} aria-busy={status!=='ready'} className="bar-space bar-map-scene" data-bar-map-preview={layered?'v30':'v29'} data-bar-lighting={lighting.phase}>
  <div ref={viewport} className="bar-map-viewport" aria-label="Панорама бара" tabIndex={0} {...pan}
   onContextMenu={e=>{if((e.target as Element).closest('[data-bar-character]'))e.preventDefault();}}
   onPointerDown={e=>{
    if(e.button!==0||e.isPrimary===false||hideIdentity)return;
    const id=(e.target as Element).closest('[data-bar-character]')?.getAttribute('data-bar-character') as BarCharacter|null;
    if(id&&id===owner&&centered(id)){gestureTarget.current=id;gesture.down(e.pointerId,e.clientX,e.clientY);}else gesture.cancel();
   }}
   onPointerMove={e=>gesture.move(e.pointerId,e.clientX,e.clientY)}
   onPointerUp={e=>gesture.up(e.pointerId)} onPointerCancel={()=>gesture.cancel()}>

   <div ref={world} className="bar-map-world">
    <div ref={camera} className="bar-camera-layers">
    {layered&&lighting.previous&&<img className="bar-map-background" src={barMapBackground(lighting.previous)} alt="" draggable={false}/>}
    <img key={background} className={`bar-map-background${layered&&lighting.previous?' bar-map-background--enter':''}`} data-bar-map-background src={background} alt="" draggable={false}/>
    {layered&&(['timofey','arsenich','maria'] as const).filter(id=>!layout.slots.some(slot=>slot.occupantId===id)).map(id=>{
     const place=layeredPlaces[id]!;const width=place.height*2/9;
     return <img key={id} data-map-empty-chair={id} className="bar-map-character" src={`/bar/novice-furniture-v1/${id}-chair.webp`} alt="" draggable={false}
      style={{left:`${place.x-width/2}%`,top:`${place.floor-place.height}%`,width:`${width}%`,height:`${place.height}%`,objectFit:'contain',pointerEvents:'none'}}/>;
    })}
    {layout.slots.map(s=>{
     const id=s.occupantId,place=id?places[id]:null,composition=id?layout.profiles[id].composition:null;
     if(!id||!place?.height||!isBarAssetPath(composition)||!barCharacters.includes(id as BarCharacter))return null;
     const width=place.height*2/9;
     return <Fragment key={s.id}><div className={`bar-map-character${id==='igor'?' bar-map-character--behind-counter':''}`} data-map-character={id}
      style={{left:`${place.x-width/2}%`,top:`${place.floor-place.height}%`,width:`${width}%`,height:`${place.height}%`}}
      onClick={()=>{if(hideIdentity)return;select(id,!!onTalk);onTalk?.(id as BarCharacter);}}>
      {layered&&newCharacters.has(id)?<img src={id==='arsenich'?'/bar/map-v36/arsenich-neutral-v1.webp':`/bar/map-v30/${id}-neutral-v1.webp`} alt="" draggable={false} style={{width:'100%',height:'100%',objectFit:'contain'}}/>:<CharacterEmotionFigure character={id} emotion={characterEmotions[id as BarCharacter]??'neutral'} fallback={composition} style={{width:'100%',height:'100%',objectFit:'contain'}} onFallbackError={()=>{}}/>}
     </div>
     {!hideIdentity&&<div className={`bar-map-character bar-map-character--hit${id==='igor'?' bar-map-character--behind-counter':''}`} data-map-character-hit={id}
      style={{left:`${place.x-width/2}%`,top:`${place.floor-place.height}%`,width:`${width}%`,height:`${place.height}%`}}
      onClick={()=>{select(id,!!onTalk);onTalk?.(id as BarCharacter);}}>
      {layered&&talkContours[id]?(
       <svg className="bar-space__character-hit" style={{inset:0,width:'100%',height:'100%',overflow:'visible'}}
        viewBox={[(place.x-width/2)*18,(place.floor-place.height)*6,width*18,place.height*6].join(' ')}>
        <path data-bar-character={id} d={talkContours[id]}/>
       </svg>
      ):<CharacterHitArea character={id as BarCharacter} x={50} y={50} style={{inset:0,width:'100%',height:'100%'}}/>}
     </div>}
     </Fragment>;
    })}
    <img className={layered?'bar-map-counter bar-map-counter--sprite':'bar-map-counter'} src={layered?'/bar/map-v31/counter-v1.webp':background} style={layered?rectangle([28.5,31,20,30]):undefined} alt="" draggable={false}/>
    {layered&&layeredProps.map(prop=>{
     const target=layeredTargets.find(target=>target.id===prop.target);
     const empty=target&&!layout.slots.some(slot=>slot.occupantId===target.owner);
     const emptyAsset=prop.id==='battleship-table'?'battleship-table':prop.id==='checkers-table'?'checkers-table':prop.id==='maria-cards-table'?'cards-table':null;
     return <img key={prop.id} data-map-prop={prop.id} className="bar-map-prop" src={empty&&emptyAsset?`/bar/novice-furniture-v1/${emptyAsset}.webp`:'asset' in prop?prop.asset:`/bar/map-v30/${prop.id}-v1.webp`} style={rectangle(prop.box)} alt="" draggable={false}/>;
    })}
    {targets.filter(target=>(!hideIdentity||target.id==='scoreboard')&&layout.slots.some(slot=>slot.occupantId===target.owner)).map(target=>target.id==='scoreboard'
      ? <Scoreboard novice={novice} key={target.id} style={layered?{...rectangle(target.box),clipPath:'polygon(0 6.25%, 100% 0, 100% 97%, 0 100%)'}:rectangle(target.box)} label={target.label} disabled={hideIdentity} paused={terminalOpen}
          selection={tvPinned?game:null} onChoose={chooseGame} onResume={resumeTv}
          onOpen={id=>{chooseGame(id);setTerminalSource('tv');setTerminalTab('rating');}}/>
      : <button key={target.id} className="bar-map-target" data-map-target={target.id} data-tabletop={layered&&layeredProps.some(prop=>prop.target===target.id)?true:undefined} disabled={hideIdentity} aria-label={target.label} style={rectangle(target.box)} onClick={()=>{
     if(!ready(target.owner))return;
     if(target.action)onAction(target.action,target.owner);
     else if(target.id==='terminal')openTerminal();
     else if(target.id==='club-cards')onVisitorShop?.();
    }}>{!hideIdentity&&<span className="bar-map-pulse" aria-hidden="true"><span className="bar-map-pulse__ring"/></span>}</button>)}
    {!hideIdentity&&layered&&<MapExitLink className="bar-map-target bar-map-exit">{null}</MapExitLink>}
    {!hideIdentity&&onStaffRoom&&<button className="bar-map-target bar-map-target--secret" aria-label="Открыть служебную дверь" style={rectangle(layered?mapBox(476,100,78,42):[27,16,3.3,8])} onClick={()=>onStaffRoom(layout.slots.find(s=>s.occupantId==='broadcasts')?.id??slot.id)}/>}
    </div>
   </div>
  </div>
  <header className="bar-space__header bonus-games-catalog__header">{onBack&&<button className="icon-btn catalog-header-back" aria-label="Назад" onClick={onBack}><ArrowLeft size={16}/></button>}<h1 className="screen-title-on-arena">Бар «4-й период»</h1></header>
  {notice&&<div className="bar-space__notice">{notice}</div>}
  {terminalTab&&!hideIdentity&&<BarTerminal novice={novice}
    key={terminalInvitation?.id??'manual'}
    tab={terminalTab} select={setTerminalTab} initial={game} onChoose={chooseGame}
    close={()=>{terminalDismissed.current=true;setTerminalTab(null);}}
  />}
  {!hideIdentity&&<div className={`bar-bottom-chrome${terminalOpen?' bar-bottom-chrome--terminal-open':''}`}>
   <section className="bar-space__actions" aria-live="polite" hidden={terminalOpen}>{profile&&owner&&<BarIdentityPanel key={owner} profile={profile} characterId={owner} actions={barActionsFor(owner)} conversationStarted={conversationStarted}
    {...(onTalk&&barCharacters.includes(owner as BarCharacter)?{onTalk:()=>onTalk(owner as BarCharacter)}:{})}
    onAction={action=>{if(owner==='online')openTerminal();else act(action,owner);}}/>}</section>
   <BarAvatarDock layout={dockLayout} activeSlotId={activeSlotId} activityCounts={activityCounts} onSelectSlot={id=>{const next=layout.slots.find(s=>s.id===id);if(next?.occupantId){select(next.occupantId);if(next.occupantId==='online')openTerminal();}}}/>
  </div>}
 </main>
 </>;
}
