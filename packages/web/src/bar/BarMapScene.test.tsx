import {render,screen,fireEvent} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {createDefaultBarLayout} from '@hockey/game-core';
import {afterEach,expect,it,vi} from 'vitest';
import {BarMapScene} from './BarMapScene.js';
import {useState} from 'react';
const lighting=vi.hoisted(()=>({phase:'day' as 'day'|'night'|'morning'|'sunset',previous:null}));
vi.mock('./barLighting.js',()=>({useBarLighting:()=>lighting}));
afterEach(()=>{lighting.phase='day';});

it('preserves physical character interactions and cancels them during a pan',()=>{
 const layout=createDefaultBarLayout(),incident=vi.fn();
 const id=layout.slots.find(slot=>slot.occupantId==='grigory')!.id;
 const view=render(<MemoryRouter><BarMapScene layered layout={layout} activeSlotId={id} onSelectSlot={vi.fn()} onAction={vi.fn()} onPhysicalIncident={incident}/></MemoryRouter>);
 const hit=view.container.querySelector('[data-map-character-hit="grigory"] [data-bar-character]')!;
 const pointer=(type:string,x=0)=>{
  const event=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:100});
  Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});fireEvent(hit,event);
 };
 for(let i=0;i<3;i++){pointer('pointerdown');pointer('pointermove',40);pointer('pointerup',40);}
 expect(incident).not.toHaveBeenCalled();
 view.container.querySelector<HTMLElement>('.bar-map-viewport')!.scrollLeft=0;
 for(let i=0;i<3;i++){pointer('pointerdown');pointer('pointerup');fireEvent.click(hit);}
 expect(incident).toHaveBeenCalledOnce();
 expect(incident).toHaveBeenCalledWith('grigory');
});

it.each(['morning','sunset','night'] as const)('uses the fresh %s panorama while preserving the game layers',phase=>{
 lighting.phase=phase;
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 expect(view.container.querySelector('[data-bar-map-background]')).toHaveAttribute('src',`/bar/map-v42/${phase}-v1.webp`);
 expect(view.container.querySelectorAll('[data-map-character]')).toHaveLength(8);
 expect(view.container.querySelectorAll('[data-map-prop]')).toHaveLength(5);
});


it('keeps avatar navigation smooth after the controlled selection updates',()=>{
 const layout=createDefaultBarLayout();
 function Controlled(){
  const [active,setActive]=useState(layout.slots.find(slot=>slot.occupantId==='oleg')!.id);
  return <MemoryRouter><BarMapScene layered layout={layout} activeSlotId={active} onSelectSlot={setActive} onAction={vi.fn()}/></MemoryRouter>;
 }
 const view=render(<Controlled/>);
 const viewport=view.container.querySelector<HTMLElement>('.bar-map-viewport')!;
 const scroll=vi.fn();viewport.scrollTo=scroll;
 fireEvent.click(screen.getByRole('button',{name:'Григорий'}));
 expect(scroll).toHaveBeenCalled();
 expect(scroll.mock.lastCall?.[0]).toMatchObject({behavior:'smooth'});
});

it('gives every interactive object a fixed pulse anchor with a separate expanding ring',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 const targets=view.container.querySelectorAll('[data-map-target]');
 expect(targets).toHaveLength(11);
 for(const target of targets){
  const anchor=target.querySelector('.bar-map-pulse');
  expect(anchor,target.getAttribute('data-map-target')!).not.toBeNull();
  expect(anchor).toHaveAttribute('aria-hidden','true');
  expect(anchor!.querySelector(':scope > .bar-map-pulse__ring')).not.toBeNull();
 }
});

it('keeps independent game tables from intersecting in the panorama',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 const tables=Array.from(view.container.querySelectorAll<HTMLElement>('[data-map-prop]')).map(el=>({
  id:el.dataset.mapProp!,left:parseFloat(el.style.left),top:parseFloat(el.style.top),width:parseFloat(el.style.width),height:parseFloat(el.style.height),
 }));
 for(let i=0;i<tables.length;i++)for(let j=i+1;j<tables.length;j++){
  const a=tables[i]!,b=tables[j]!;
  const overlapX=Math.min(a.left+a.width,b.left+b.width)-Math.max(a.left,b.left);
  const overlapY=Math.min(a.top+a.height,b.top+b.height)-Math.max(a.top,b.top);
  expect(overlapX>0&&overlapY>0,`${a.id} intersects ${b.id}`).toBe(false);
 }
});

it('places eight separate characters over one map without duplicating TV or terminal artwork',()=>{
 const view=render(<MemoryRouter><BarMapScene layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 expect(view.container.querySelectorAll('[data-map-character]')).toHaveLength(8);
 expect(view.container.querySelectorAll('[data-bar-map-background]')).toHaveLength(1);
 expect(view.container.querySelector('[data-map-character="broadcasts"]')).toBeNull();
 expect(view.container.querySelector('[data-map-character="online"]')).toBeNull();
 for(const name of ['Играть в карты с Марией','Играть в очко с Григорием','Играть в морской бой с Тимофеем','Играть в шашки с Арсеничем','Играть в дартс с Дарьей','Играть в бильярд с Вероникой'])expect(screen.getByRole('button',{name})).toBeInTheDocument();
});

it('opens a remote game on the first click and selects its owner before launching',()=>{
 const layout=createDefaultBarLayout(),select=vi.fn(),action=vi.fn();
 render(<MemoryRouter><BarMapScene layout={layout} activeSlotId={layout.slots.find(s=>s.occupantId==='oleg')!.id} onSelectSlot={select} onAction={action}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Играть в дартс с Дарьей'}));
 expect(select).toHaveBeenCalledWith(layout.slots.find(s=>s.occupantId==='daria')!.id);
 expect(action).toHaveBeenCalledWith('darts','daria');
 expect(select.mock.invocationCallOrder[0]).toBeLessThan(action.mock.invocationCallOrder[0]!);
});
it('opens a remote terminal on the first click even when the selected slot changes',()=>{
 const layout=createDefaultBarLayout();function Controlled(){const[slot,setSlot]=useState('bar-3');return <MemoryRouter><BarMapScene layout={layout} activeSlotId={slot} onSelectSlot={setSlot} onAction={vi.fn()}/></MemoryRouter>}
 render(<Controlled/>);fireEvent.click(screen.getByRole('button',{name:'Открыть терминал'}));expect(screen.getByRole('button',{name:'Закрыть терминал'})).toBeInTheDocument();
});
it('opens conversation on a character click and selects the return location',()=>{
 const layout=createDefaultBarLayout(),select=vi.fn(),talk=vi.fn();const view=render(<MemoryRouter><BarMapScene layered layout={layout} activeSlotId="bar-3" onSelectSlot={select} onAction={vi.fn()} onTalk={talk}/></MemoryRouter>);
 fireEvent.click(view.container.querySelector('[data-map-character="daria"]')!);expect(talk).toHaveBeenCalledWith('daria');expect(select).toHaveBeenCalledWith(layout.slots.find(s=>s.occupantId==='daria')!.id);
});

it('renders layered neutral masters and five independent game tables without switching back to old emotional furniture',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" characterEmotions={{timofey:'joy'}} onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 expect(view.container.querySelector('[data-bar-map-background]')).toHaveAttribute('src','/bar/map-v42/day-v1.webp');
 expect(view.container.querySelectorAll('[data-map-prop]')).toHaveLength(5);
 expect(view.container.querySelector('[data-map-character="arsenich"] img')).toHaveAttribute('src','/bar/map-v36/arsenich-neutral-v1.webp');
 for(const id of ['timofey','maria','grigory','daria'])expect(view.container.querySelector(`[data-map-character="${id}"] img`)).toHaveAttribute('src',`/bar/map-v30/${id}-neutral-v1.webp`);
});

it('occludes Igor with the complete counter sprite while keeping the dartboard inside the room art',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 expect(view.container.querySelector('.bar-map-counter')).toHaveAttribute('src','/bar/map-v31/counter-v1.webp');
 expect(view.container.querySelector('[data-map-dartboard]')).toBeNull();
});

it('does not render removed novice characters or their game targets',()=>{
 const layout=createDefaultBarLayout();
 layout.slots=layout.slots.filter(slot=>!['maria','arsenich','timofey'].includes(slot.occupantId??''));
 const view=render(<MemoryRouter><BarMapScene layered layout={layout} activeSlotId={layout.slots.find(slot=>slot.occupantId==='igor')!.id} onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 expect(screen.queryByRole('button',{name:/Мария|Арсенич|Тимофей|служебную дверь/i})).toBeNull();
 for(const id of ['maria','arsenich','timofey'])expect(view.container.querySelector(`[data-map-character="${id}"]`)).toBeNull();
 expect(screen.getByRole('button',{name:'Игорь'})).toBeInTheDocument();
 expect(view.container.querySelectorAll('[data-map-empty-chair]')).toHaveLength(3);
 expect(view.container.querySelector('[data-map-prop="battleship-table"]')).toHaveAttribute('src','/bar/novice-furniture-v1/battleship-table.webp');
 expect(view.container.querySelector('[data-map-prop="checkers-table"]')).toHaveAttribute('src','/bar/novice-furniture-v1/checkers-table.webp');
 expect(view.container.querySelector('[data-map-prop="maria-cards-table"]')).toHaveAttribute('src','/bar/novice-furniture-v1/cards-table.webp');
 expect(view.container.querySelector('[data-map-prop="grigory-cards-table"]')).toHaveAttribute('src','/bar/map-v36/cards-table-v1.webp');
});

it('keeps the conversation hit contour above game targets without lifting character artwork',()=>{
 const layout=createDefaultBarLayout(),talk=vi.fn(),action=vi.fn();const view=render(<MemoryRouter><BarMapScene layered layout={layout} activeSlotId="bar-3" onSelectSlot={vi.fn()} onAction={action} onTalk={talk}/></MemoryRouter>);
 const hit=view.container.querySelector('[data-map-character-hit="veronika"]');expect(hit).not.toBeNull();
 fireEvent.click(hit!);expect(talk).toHaveBeenCalledWith('veronika');expect(action).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Играть в бильярд с Вероникой'}));expect(action).toHaveBeenCalledWith('billiards','veronika');
 expect(view.container.querySelector('[data-map-character="veronika"] [data-map-character-hit]')).toBeNull();
});
it('uses the same map return route for the exit sign and the bottom back circle',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-3" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 const sign=view.container.querySelector('.bar-map-exit');expect(sign).not.toBeNull();
 expect(sign).toHaveAttribute('href','/sections');expect(sign).toHaveAttribute('href',view.container.querySelector('.bar-avatar-dock__exit')!.getAttribute('href'));
});

it('wraps the novice TV within four games and restores seven for amateurs',()=>{
 const layout=createDefaultBarLayout();
 const scene=(novice:boolean)=><MemoryRouter><BarMapScene novice={novice} layered layout={layout} activeSlotId={layout.defaultSlotId} onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>;
 const view=render(scene(true));
 const tv=view.container.querySelector('[data-map-target="scoreboard"]')!;
 const dots=()=>tv.querySelectorAll('rect[height="3"][width="10"]').length;
 expect(dots()).toBe(4);
 expect(tv.getAttribute('aria-description')).toMatch(/^Дартс/);
 fireEvent.wheel(tv,{deltaY:-40});
 expect(tv.getAttribute('aria-description')).toMatch(/^Армрестлинг/);
 fireEvent.wheel(tv,{deltaY:40});
 expect(tv.getAttribute('aria-description')).toMatch(/^Дартс/);
 view.rerender(scene(false));
 expect(dots()).toBe(7);
});

it.each(['day','morning','sunset','night'] as const)('registers the depth panorama interactions in %s',phase=>{
 lighting.phase=phase;
 const layout=createDefaultBarLayout(),action=vi.fn(),talk=vi.fn(),staff=vi.fn(),shop=vi.fn();
 const view=render(<MemoryRouter><BarMapScene layered novice={false} layout={layout} activeSlotId={layout.defaultSlotId} onSelectSlot={vi.fn()} onAction={action} onTalk={talk} onStaffRoom={staff} onVisitorShop={shop}/></MemoryRouter>);
 const get=(id:string)=>view.container.querySelector<HTMLElement>(`[data-map-target="${id}"]`)!;
 const check=(el:HTMLElement,x:number,y:number)=>{
  expect((parseFloat(el.style.left)+parseFloat(el.style.width)/2)*18).toBeCloseTo(x,0);
  expect((parseFloat(el.style.top)+parseFloat(el.style.height)/2)*6).toBeCloseTo(y,0);
 };
 const tv=get('scoreboard');
 expect((parseFloat(tv.style.left)+parseFloat(tv.style.width))*18).toBeCloseTo(796,1);
 expect((parseFloat(tv.style.top)+parseFloat(tv.style.height))*6).toBeCloseTo(100.5,1);
 expect(tv.style.clipPath).toBe('polygon(0 6.25%, 100% 0, 100% 97%, 0 100%)');
 check(get('television'),422,190);
 check(get('terminal'),1075,190);
 check(get('darts'),1742,173);
 const door=view.container.querySelector<HTMLElement>('.bar-map-target--secret')!;
 check(door,515,121);fireEvent.click(door);expect(staff).toHaveBeenCalledOnce();
 for(const [id,game,owner] of [['armwrestling','armwrestling','oleg'],['television','broadcasts','broadcasts'],['billiards','billiards','veronika'],['battleship','battleship','timofey'],['checkers','checkers','arsenich'],['maria-cards','cards','maria'],['grigory-cards','ochko','grigory'],['darts','darts','daria']] as const){
  fireEvent.click(get(id));expect(action).toHaveBeenLastCalledWith(game,owner);
 }
 fireEvent.click(get('club-cards'));expect(shop).toHaveBeenCalledOnce();
 for(const id of ['oleg','igor','veronika','timofey','grigory','maria','daria','arsenich']){
  fireEvent.click(view.container.querySelector(`[data-bar-character="${id}"]`)!);expect(talk).toHaveBeenLastCalledWith(id);
 }
 fireEvent.click(get('terminal'));expect(screen.getByRole('button',{name:'Закрыть терминал'})).toBeVisible();
});

it('pans with the conversation zoom from the current scroll position and returns there',()=>{
 const layout=createDefaultBarLayout();
 function Controlled(){
  const [active,setActive]=useState(layout.slots.find(s=>s.occupantId==='veronika')!.id);
  const [talk,setTalk]=useState(false);
  return <MemoryRouter><BarMapScene layered layout={layout} activeSlotId={active} onSelectSlot={setActive}
    hideIdentity={talk} onTalk={()=>setTalk(true)} onAction={vi.fn()}/>
    <button onClick={()=>setTalk(false)}>End test</button></MemoryRouter>;
 }
 const view=render(<Controlled/>);
 const viewport=view.container.querySelector<HTMLElement>('.bar-map-viewport')!;
 const world=view.container.querySelector<HTMLElement>('.bar-map-world')!;
 Object.defineProperty(viewport,'clientWidth',{value:390});
 Object.defineProperty(world,'clientWidth',{value:1800});
 viewport.scrollLeft=1100;
 const scroll=vi.fn();viewport.scrollTo=scroll;
 fireEvent.click(view.container.querySelector('[data-bar-character="timofey"]')!);
 expect(scroll.mock.calls.every(([opts])=>opts.left===1100)).toBe(true);
 const layers=world.querySelector<HTMLElement>('.bar-camera-layers')!;
 expect(layers.style.getPropertyValue('--camera-zoom')).toBe('3.31');
 const x=parseFloat(layers.style.getPropertyValue('--camera-x'));
 expect(1152*3.31+x-1100).toBeCloseTo(195+12.6);
 for(const selector of ['.bar-map-counter--sprite','.bar-map-background','[data-map-prop]','[data-map-character]','[data-map-target="scoreboard"]']){
  expect(layers.querySelector(selector)).toBeTruthy();
 }
 fireEvent.click(screen.getByText('End test'));
 expect(viewport.scrollLeft).toBe(1100);
 expect(scroll.mock.calls.every(([opts])=>opts.left===1100)).toBe(true);
});

it('places the only speaker last in the scrolling row, outside the place selection',()=>{
 const view=render(<MemoryRouter><BarMapScene layered layout={createDefaultBarLayout()} activeSlotId="bar-1" onSelectSlot={vi.fn()} onAction={vi.fn()}/></MemoryRouter>);
 const row=view.container.querySelector('.bar-avatar-dock__slots')!;
 expect(view.container.querySelectorAll('.sound-button')).toHaveLength(1);
 expect(row.lastElementChild).toHaveClass('sound-button');
 expect(row.lastElementChild).not.toHaveAttribute('data-slot');
 expect(row.lastElementChild?.previousElementSibling).toHaveAttribute('data-slot');
});
