import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {FloatingGamePanel} from './FloatingGamePanel.js';
import type {ArenaEntry} from '../screens/DailyScreen.js';
afterEach(()=>localStorage.clear());
const daily:ArenaEntry={id:'daily',kind:'daily',eyebrow:'Ежедневная игра',title:'Период доступен',subtitle:'',meta:'',ctaLabel:'На лёд',dockState:'ready',onEnter:()=>{}};
const props={owner:'test',entries:[daily],activeIndex:0,onActiveIndexChange:vi.fn(),renderFace:(e:ArenaEntry)=><article>{e.title}</article>,renderActions:()=> <button>На лёд</button>};
it.each(['/bar/games/match/a','/?view=amateur&match=a&play=1','/?view=classic&tournament=a'])(
 'does not pulse the only current game on %s',route=>{
  const id=route.startsWith('/bar')?'bar-game-a':route.includes('classic')?'classic-a':'duel-a';
  render(<MemoryRouter initialEntries={[route]}><FloatingGamePanel {...props} entries={[{...daily,id,kind:route.startsWith('/bar')?'bar':'duel',inProgress:true,dockState:'active'}]}/></MemoryRouter>);
  expect(screen.getByLabelText('Незавершённых игр: 1')).toHaveClass('floating-shortcut__badge--neutral');
  expect(screen.getByLabelText('Незавершённых игр: 1')).not.toHaveClass('floating-shortcut__badge--pulse');
 });
function show(override:Partial<typeof props>={}){return render(<MemoryRouter initialEntries={['/?view=training&play=1']}><div className="app-shell"><FloatingGamePanel {...props} {...override}/></div></MemoryRouter>);}
it('shows a neutral square during gameplay and opens a complete window without the old summary',async()=>{
 show();const button=screen.getByRole('button',{name:'Открыть игры'});
 expect(button).toHaveClass('floating-games','floating-shortcut--playing');
 expect(screen.getByLabelText('Незавершённых игр: 1')).toHaveClass('floating-shortcut__badge--neutral');
 fireEvent.click(button);
 await waitFor(()=>expect(screen.getByRole('dialog',{name:'Игры'})).toBeVisible());
 expect(screen.getByText('Период доступен')).toBeVisible();expect(screen.getByRole('button',{name:'На лёд'})).toBeVisible();
 expect(screen.queryByText('Ежедневная игра')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Закрыть игры'}));
 expect(screen.getByRole('button',{name:'Открыть игры'})).toBeVisible();
});
it('turns red for an unfinished duel and prefers that entry when opening',()=>{
 const change=vi.fn();show({entries:[daily,{...daily,id:'duel',kind:'duel',dockState:'blocked'}],onActiveIndexChange:change});
 expect(screen.getByLabelText('Незавершённых игр: 2')).not.toHaveClass('floating-shortcut__badge--neutral');
 fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));expect(change).toHaveBeenCalledWith(1);
});
it('hides the badge after all games are completed',()=>{
 show({entries:[{...daily,dockState:'done'}]});expect(screen.queryByLabelText(/Незавершённых игр:/)).toBeNull();
});

it('drags the window by its handle and restores its position after remounting',async()=>{
 const view=show();fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 const handle=screen.getByRole('button',{name:'Переместить окно игр'});
 const dialog=screen.getByRole('dialog',{name:'Игры'});
 vi.spyOn(dialog,'getBoundingClientRect').mockReturnValue({x:100,y:12,left:100,top:12,width:430,height:260,right:530,bottom:272,toJSON:()=>({})});
 fireEvent.pointerDown(handle,{pointerId:1,isPrimary:true,button:0,clientX:200,clientY:25});
 fireEvent.pointerMove(handle,{pointerId:1,isPrimary:true,clientX:250,clientY:125});
 fireEvent.pointerUp(handle,{pointerId:1,isPrimary:true,clientX:250,clientY:125});
 expect(dialog).toHaveStyle({left:'150px',top:'112px'});
 view.unmount();show();fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 await waitFor(()=>expect(screen.getByRole('dialog',{name:'Игры'})).toHaveStyle({left:'150px',top:'112px'}));
});
it('keeps a saved window reachable after a smaller viewport and separates accounts',async()=>{
 localStorage.setItem('floating-games-window-v1:test',JSON.stringify({x:9000,y:9000}));
 const view=show();fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 const dialog=screen.getByRole('dialog',{name:'Игры'});
 await waitFor(()=>expect(parseFloat(dialog.style.top)).toBeLessThan(window.innerHeight));
 expect(parseFloat(dialog.style.left)).toBeLessThan(window.innerWidth);
 view.unmount();show({owner:'another'});fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 expect(screen.getByRole('dialog',{name:'Игры'}).style.left).toBe('');
});
it('opens a tournament before daily and training every time, even after browsing another card',()=>{
 const change=vi.fn();show({entries:[daily,{...daily,id:'cup',kind:'classic',dockState:'active'}],onActiveIndexChange:change});
 fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));expect(change).toHaveBeenLastCalledWith(1);
 fireEvent.click(screen.getByRole('button',{name:'Закрыть игры'}));
 change.mockClear();fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));expect(change).toHaveBeenCalledWith(1);
});

it('centers the initial window vertically before any position has been saved',()=>{
 show({owner:'fresh-position'});fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 const dialog=screen.getByRole('dialog',{name:'Игры'});
 expect(dialog.parentElement).toHaveStyle({alignItems:'center'});
 expect(dialog.style.top).toBe('');expect(dialog.style.left).toBe('');
});
it('opens without a modal backdrop, page inertness or scroll lock',()=>{
 document.body.style.overflow='auto';
 const background=document.createElement('div');background.id='nonmodal-background';document.body.append(background);
 show();fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 expect(document.querySelector('.modal-backdrop')).toBeNull();
 expect(screen.getByRole('dialog',{name:'Игры'})).toHaveAttribute('aria-modal','false');
 expect(document.body.style.overflow).toBe('auto');
 expect(background).not.toHaveAttribute('inert');
 expect(background).not.toHaveAttribute('aria-hidden','true');
 background.remove();document.body.style.overflow='';
});

it('pulses only for a started duel, including waiting, until it completes', () => {
 const duel={...daily,id:'started',kind:'duel' as const,dockState:'blocked' as const,inProgress:true};
 const view=show({entries:[duel]});
 expect(screen.getByLabelText('Незавершённых игр: 1')).toHaveClass('floating-shortcut__badge--pulse');
 view.unmount();
 const pending=show({entries:[{...duel,inProgress:false,dockState:'ready'}]});
 expect(screen.getByLabelText('Незавершённых игр: 1')).not.toHaveClass('floating-shortcut__badge--pulse');
 pending.unmount();
 show({entries:[{...duel,dockState:'done'}]});
 expect(screen.queryByLabelText('Незавершённых игр: 1')).toBeNull();
});

import {GameMenuProvider,useGameMenu} from './GameMenuContext.js';
function MapHost(){const {setMapHost}=useGameMenu();return <aside ref={setMapHost}/>;}
function CurrentRoute(){const location=useLocation();return <output aria-label="Current route">{location.pathname+location.search}</output>;}
it.each([
 ['daily','daily','Ежедневная'],
 ['training','training','Тренировка'],
 ['duel','duel','Дуэли'],
 ['cup','classic','Турнир'],
 ['bar','bar','Бильярд'],
] as const)('launches the %s activity directly from the map without opening a section or cube',async(id,kind,label)=>{
 const enter=vi.fn();
 render(<MemoryRouter initialEntries={['/sections']}><GameMenuProvider><MapHost/><CurrentRoute/><FloatingGamePanel {...props} entries={[{...daily,id,kind,eyebrow:kind==='bar'?'Бильярд':label,onEnter:enter}]}/></GameMenuProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:label}));
 expect(enter).toHaveBeenCalledOnce();
 expect(screen.getByLabelText('Current route')).toHaveTextContent('/sections');
 expect(screen.queryByRole('dialog',{name:'Игры'})).toBeNull();
});
it.each(['duel','classic','bar'] as const)('opens the nearest pending %s activity when several share an icon',async kind=>{
 const later=vi.fn(),earlier=vi.fn(),completed=vi.fn();
 const label={duel:'Дуэли',classic:'Турнир',bar:'Игры в баре'}[kind];
 render(<MemoryRouter initialEntries={['/sections']}><GameMenuProvider><MapHost/><CurrentRoute/><FloatingGamePanel {...props} entries={[
  {...daily,id:'later',kind,deadlineAt:900,onEnter:later},
  {...daily,id:'done',kind,deadlineAt:100,dockState:'done',onEnter:completed},
  {...daily,id:'earlier',kind,deadlineAt:300,onEnter:earlier},
 ]}/></GameMenuProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:label+', событий: 3'}));
 expect(earlier).toHaveBeenCalledOnce();expect(later).not.toHaveBeenCalled();expect(completed).not.toHaveBeenCalled();
 expect(screen.getByLabelText('Current route')).toHaveTextContent('/sections');
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('does not launch a disabled activity from the map',async()=>{
 const enter=vi.fn();
 render(<MemoryRouter initialEntries={['/sections']}><GameMenuProvider><MapHost/><FloatingGamePanel {...props} entries={[{...daily,disabled:true,onEnter:enter}]}/></GameMenuProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'Ежедневная'}));
 expect(enter).not.toHaveBeenCalled();
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('opens pending invitation controls without accepting or starting a match',async()=>{
 const enter=vi.fn();
 render(<MemoryRouter initialEntries={['/sections']}><GameMenuProvider><MapHost/><CurrentRoute/><FloatingGamePanel {...props} entries={[{...daily,id:'invite',kind:'bar',eyebrow:'Бильярд',secondaryActions:<button>Принять</button>,onEnter:enter}]}/></GameMenuProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'Бильярд'}));
 expect(enter).not.toHaveBeenCalled();
 expect(screen.getByLabelText('Current route')).toHaveTextContent('/bar?onlineGame=billiards');
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('never opens the cube on the map in response to an external request',()=>{
 const view=render(<MemoryRouter initialEntries={['/sections']}><FloatingGamePanel {...props} openRequest={0}/></MemoryRouter>);
 view.rerender(<MemoryRouter initialEntries={['/sections']}><FloatingGamePanel {...props} openRequest={1}/></MemoryRouter>);
 expect(screen.queryByRole('dialog',{name:'Игры'})).toBeNull();
});

it('shows the first-open movement hint outside the cube content',()=>{
 show({owner:'external-cube-hint'});
 fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
 const hint=screen.getByRole('status',{name:'Подсказка: окно игр'});
 expect(screen.getByRole('dialog',{name:'Игры'})).not.toContainElement(hint);
 expect(screen.getByRole('dialog',{name:'Игры'}).parentElement).toContainElement(hint);
});
it('starts the game shortcut on the left slightly above the middle of the section',()=>{
 const rect=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:390,height:844} as DOMRect);
 show({owner:'first-placement'});
 expect(screen.getByRole('button',{name:'Открыть игры'})).toHaveStyle({left:'12px',top:'337.6px'});
 rect.mockRestore();
});

it.each(['/bar/games/match/current', '/bar/cards/match/current', '/?view=training&play=1'])(
 'closes the game window when returning to the already open game on %s', route => {
  const enter = vi.fn();
  const entry: ArenaEntry = { ...daily, id: 'current', kind: 'bar', ctaLabel: 'Вернуться', onEnter: enter };
  render(<MemoryRouter initialEntries={[route]}><FloatingGamePanel {...props} entries={[entry]}
    renderActions={game => <button onClick={game.onEnter}>{game.ctaLabel}</button>} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Открыть игры' }));
  fireEvent.click(screen.getByRole('button', { name: 'Вернуться' }));
  expect(enter).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog', { name: 'Игры' })).not.toBeInTheDocument();
 });
