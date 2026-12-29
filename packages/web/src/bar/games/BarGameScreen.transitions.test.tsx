import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import type {ReactNode} from 'react';
import {MemoryRouter,Route,Routes,useLocation} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {createMatch,publicRuntime,type BarGameSnapshot} from '@hockey/game-core';
import {appBackdropClassName} from '../../app/App.js';
import {SectionLoading} from '../../components/SectionLoading.js';
import {BarGameScreen} from './BarGameScreen.js';
import {DurakScreen} from '../cards/DurakScreen.js';
import {createGame} from '../cards/rules.js';
const state=vi.hoisted(()=>({view:null as BarGameSnapshot|null,error:null as string|null,now:10000,send:vi.fn()}));
vi.mock('./useGameMatch.js',()=>({useGameMatch:()=>({view:state.view,now:state.now,error:state.error,busy:false,armBlocked:false,cuePending:false,uncertain:false,send:state.send,react:vi.fn(),retry:vi.fn()})}));
vi.mock('../VisitorGameGate.js',()=>({VisitorGameGate:({children}:{children:ReactNode})=><>{children}</>}));
afterEach(()=>{cleanup();vi.useRealTimers();state.view=null;state.error=null;state.now=10000;state.send.mockClear();});
function Surface({cards,finished=false}:{cards?:boolean;finished?:boolean}){
 const location=useLocation();
 return <div data-testid="route-surface" className={`app-shell ${appBackdropClassName(location.pathname)}`}>
  <Routes>
   <Route path="/bar/games/match/:id" element={<BarGameScreen/>}/>
   <Route path="/bar/cards/computer/:opponentId" element={cards?<DurakScreen initialGame={{...createGame(()=>.4),attacker:0,...(finished?{phase:'ended' as const,result:0 as const}:{})}}/>:null}/>
   <Route path="/bar" element={<SectionLoading message="Загружаем бар…"/>}/>
  </Routes>
 </div>;
}
const characters={darts:'daria',billiards:'veronika',checkers:'arsenich',battleship:'timofey',armwrestling:'oleg',ochko:'grigory'} as const;
const kinds=Object.keys(characters) as Array<keyof typeof characters>;
function snapshot(kind:keyof typeof characters):BarGameSnapshot{
 return {id:'test',kind,character:characters[kind],player:0,participants:[
  {userId:'player',displayName:'Игрок',avatarUrl:null},{userId:'opponent',displayName:'Соперник',avatarUrl:null},
 ],runtime:publicRuntime(createMatch(kind,0,0,false,4),0),ready:null,serverNow:10000};
}
function assertBar(){expect(screen.getByTestId('route-surface')).toHaveClass('app-shell--bar');}
it.each(kinds)('shows only the puck until %s arrives and offers return on network failure',kind=>{
 const view=render(<MemoryRouter initialEntries={[`/bar/games/match/${kind}`]}><Surface/></MemoryRouter>);
 assertBar();
 expect(screen.getByRole('status').querySelector('.section-loading__puck')).toBeTruthy();
 expect(document.querySelector('.bar-game-screen--playing')).toBeNull();
 expect(screen.queryByRole('button')).toBeNull();
 state.error='Связь потеряна';
 view.rerender(<MemoryRouter><Surface/></MemoryRouter>);
 expect(screen.getByRole('alert')).toHaveTextContent(state.error);
 fireEvent.click(screen.getByRole('button',{name:'Вернуться в бар'}));
 expect(screen.getByRole('status')).toHaveTextContent('Загружаем бар');assertBar();
});
it('keeps the pool scene hidden through a failed table decode and a retry',async()=>{
 const original=Object.getOwnPropertyDescriptor(Image.prototype,'decode');
 let complete!:()=>void;
 let fail=true;
 Object.defineProperty(Image.prototype,'decode',{configurable:true,value:function(this:HTMLImageElement){
  if(!this.src.includes('billiards-table'))return Promise.resolve();
  if(fail)return Promise.reject(new Error('offline'));
  return new Promise<void>(resolve=>{complete=resolve;});
 }});
 try{
  state.view=snapshot('billiards');
  render(<MemoryRouter initialEntries={['/bar/games/match/test']}><Surface/></MemoryRouter>);
  expect(document.querySelector('.bar-pool-field')).not.toBeVisible();
  const failedTable=document.querySelector('image[href*="billiards-table"]');
  expect(failedTable).toBeTruthy();
  fail=false;
  fireEvent.click(await screen.findByText('Повторить'));
  expect(document.querySelector('.section-loading__puck')).toBeTruthy();
  expect(document.querySelector('image[href*="billiards-table"]')).not.toBe(failedTable);
  await act(async()=>{complete();});
  await screen.findByRole('button',{name:'Выйти из партии'});
  expect(document.querySelector('.bar-pool-field')).toBeVisible();
  expect(document.querySelector('.section-loading__puck')).toBeNull();
 }finally{
  if(original)Object.defineProperty(Image.prototype,'decode',original);
  else Reflect.deleteProperty(Image.prototype,'decode');
 }
});
it.each(kinds.flatMap(kind=>[false,true].map(finished=>({kind,finished}))))('returns from $kind (already finished=$finished) directly into the bar surface',({kind,finished})=>{
 state.view=snapshot(kind);
 if(finished)state.view.runtime.game.winner=0;
 const view=render(<MemoryRouter initialEntries={[`/bar/games/match/${kind}`]}><Surface/></MemoryRouter>);
 assertBar();
 if(!finished){
  fireEvent.click(screen.getByRole('button',{name:'Выйти из партии'}));
  expect(screen.getByRole('dialog')).toHaveTextContent('Выход засчитается как поражение');assertBar();
  fireEvent.click(screen.getByRole('button',{name:'Сдаться'}));
  expect(state.send).toHaveBeenCalledWith({type:'surrender'});
  state.view={...state.view,runtime:{...state.view.runtime,reason:'surrender',game:{...state.view.runtime.game,winner:1}}};
  view.rerender(<MemoryRouter initialEntries={[`/bar/games/match/${kind}`]}><Surface/></MemoryRouter>);
 }
 // Ochko deliberately shows the finished deal for 5.6 seconds before results.
 state.now+=6000;
 view.rerender(<MemoryRouter initialEntries={[`/bar/games/match/${kind}`]}><Surface/></MemoryRouter>);
 expect(screen.getByRole('dialog')).toBeInTheDocument();assertBar();
 fireEvent.click(screen.getByRole('button',{name:'Вернуться в бар'}));
 expect(screen.getByRole('status')).toHaveTextContent('Загружаем бар');assertBar();
});
it.each([false,true])('returns from Maria cards (already finished=%s) without leaving the bar surface',finished=>{
 vi.useFakeTimers();
 render(<MemoryRouter initialEntries={['/bar/cards/computer/maria']}><Surface cards finished={finished}/></MemoryRouter>);
 assertBar();
 if(!finished){
  fireEvent.click(screen.getByRole('button',{name:'Выйти из игры'}));assertBar();
  fireEvent.click(screen.getByRole('button',{name:'Сдаться'}));
 }
 expect(screen.getByRole('dialog')).toHaveTextContent(finished?'Ты выиграл':'Ты проиграл');
 fireEvent.click(screen.getByRole('button',{name:'Вернуться в бар'}));
 expect(screen.getByRole('status')).toHaveTextContent('Загружаем бар');assertBar();
});
