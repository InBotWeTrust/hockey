import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act,waitFor } from '@testing-library/react';
import { MemoryRouter,Routes,Route,useNavigate } from 'react-router-dom';
import { createDefaultBarLayout, type BarLayoutSnapshot } from '@hockey/game-core';
import { BarPanorama } from './BarPanorama.js';
import { fetchBarLayout } from './layoutApi.js';
import { fetchConversation, sendConversation } from './conversationApi.js';
import type * as ConversationApi from './conversationApi.js';
vi.mock('./layoutApi.js', () => ({ fetchBarLayout: vi.fn() }));
vi.mock('./conversationApi.js', async (original) => ({
  ...(await original<typeof ConversationApi>()),
  fetchConversation: vi.fn(),
  sendConversation: vi.fn(),
}));
const fixture = () => {
  const layout = createDefaultBarLayout();
  for (const p of Object.values(layout.profiles)) {
    p.avatar = null;
    p.composition = null;
  }
  return { revision: 2, layout };
};
it('shows Timofey handshake on entry, restores neutral, and does not greet again after returning',async()=>{
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 try{
  const data=fixture();
  data.layout.defaultSlotId=data.layout.slots.find(s=>s.occupantId==='timofey')!.id;
  data.layout.profiles.timofey.composition='/bar/cards/timofey-composition-v2.webp';
  data.layout.profiles.oleg.composition='/bar/cards/oleg-composition-v1.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Тимофей'})).toHaveAttribute('aria-current','page'));
  await waitFor(()=>expect(view.container.querySelector('img[data-current][src="/bar/greetings/timofey-v1.webp"]')).not.toBeNull());
  await waitFor(()=>expect(view.container.querySelector('img[data-current][src="/bar/emotions/timofey/neutral-v1.webp"]')).not.toBeNull(),{timeout:3500});
  fireEvent.click(screen.getByRole('button',{name:/^Олег$/}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Олег'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(screen.getByRole('button',{name:/^Тимофей$/}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Тимофей'})).toHaveAttribute('aria-current','page'));
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1600));});
  expect(view.container.querySelector('img[data-current][src="/bar/greetings/timofey-v1.webp"]')).toBeNull();
  view.unmount();
  render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Тимофей'})).toHaveAttribute('aria-current','page'));
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1600));});
  expect(document.querySelector('img[data-current][src="/bar/greetings/timofey-v1.webp"]')).toBeNull();
 }finally{vi.stubGlobal('Image',image);}
},10000);
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(fetchConversation).mockResolvedValue({
    revision: 0,
    greeting: 'Привет!',
    pending: false,
    turns: [],
  });
});
it('offers a continued conversation from server history after entering the bar', async () => {
  const data = fixture();
  data.layout.defaultSlotId = 'bar-3';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  vi.mocked(fetchConversation).mockResolvedValue({
    revision: 1,
    greeting: 'Привет!',
    pending: false,
    turns: [{ id: 'turn', user: 'Вопрос', assistant: 'Ответ', createdAt: 'today' }],
  });
  render(
    <MemoryRouter>
      <BarPanorama />
    </MemoryRouter>,
  );
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(await screen.findByRole('button', { name: /^(Разговор|Продолжить разговор)$/ }));
  expect(await screen.findByRole('dialog', { name: 'Разговор: Мария' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'О персонаже: Мария' })).not.toBeInTheDocument();
  expect(await screen.findByText('Ответ')).toBeInTheDocument();
  expect(screen.getAllByText('Официантка').length).toBeGreaterThan(0);
  expect(sendConversation).not.toHaveBeenCalled();
});
it('uses saved default when no page has been selected', async () => {
  const data = fixture();
  data.layout.defaultSlotId = 'bar-3';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  render(
    <MemoryRouter>
      <BarPanorama />
    </MemoryRouter>,
  );
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));
});
it('does not reset a saved stable slot on delayed reordered data', async () => {
  sessionStorage.setItem('bar-active-slot', 'bar-3');
  let resolve: (s: BarLayoutSnapshot) => void = () => {};
  vi.mocked(fetchBarLayout).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  render(
    <MemoryRouter>
      <BarPanorama />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: /^Мария$/ })).not.toBeInTheDocument();
  const data = fixture();
  data.layout.slots.reverse();
  data.layout.defaultSlotId = 'bar-1';
  await act(async () => resolve(data));
  expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page');
});
it('keeps unverified characters hidden on error and retries the read', async () => {
  vi.mocked(fetchBarLayout)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(fixture());
  render(
    <MemoryRouter>
      <BarPanorama />
    </MemoryRouter>,
  );
  await screen.findByText('Не удалось загрузить расстановку.');
  expect(screen.queryByRole('button',{name:'Вероника'})).not.toBeInTheDocument();
  expect(fetchConversation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await act(async () => {});
  expect(fetchBarLayout).toHaveBeenCalledTimes(2);
  expect(await screen.findByRole('button',{name:'Вероника'})).toHaveAttribute('aria-current','page');
});

it('restores the selected character and keeps conversation controls available', async () => {
  sessionStorage.setItem('bar-active-slot', 'bar-1');
  vi.mocked(fetchBarLayout).mockResolvedValue(fixture());
  render(<MemoryRouter><BarPanorama /></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Дарья'})).toHaveAttribute('aria-current','page'));
  expect(screen.getByRole('button', { name: 'Разговор' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Игры' })).toBeInTheDocument();
});
it('opens the existing card game with Maria', async () => {
  const data = fixture(); data.layout.defaultSlotId='bar-3';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  render(<MemoryRouter><BarPanorama /></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(screen.getByRole('button',{name:'Игры'}));
  expect(screen.getByRole('dialog')).toHaveTextContent('Дурак с Марией');
  expect(screen.getByRole('button',{name:'Играть'})).toBeInTheDocument();
});

it('shows a brief authored smile on entering a calm character and returns to neutral',async()=>{
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 const random=vi.spyOn(Math,'random').mockReturnValue(0.99);
 try{
  const data=fixture();data.layout.defaultSlotId='bar-3';data.layout.profiles.maria.composition='/bar/cards/maria-selection-v1.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(view.container.querySelector('svg[data-current][data-frame="/bar/emotions/maria/greeting-v1.webp"]')).not.toBeNull());
  await waitFor(()=>expect(view.container.querySelector('img[data-current][src="/bar/emotions/maria/neutral-v1.webp"]')).not.toBeNull(),{timeout:3000});
 }finally{random.mockRestore();vi.stubGlobal('Image',image);}
});
it('does not overwrite a newer conversation emotion with a delayed entry read',async()=>{
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 let old!:(value:{revision:number;greeting:string;pending:boolean;turns:[]})=>void,reads=0;
 const data=fixture();data.layout.defaultSlotId='bar-3';data.layout.profiles.maria.composition='/bar/cards/maria-selection-v1.webp';
 vi.mocked(fetchBarLayout).mockResolvedValue(data);
 vi.mocked(fetchConversation).mockImplementation(async character=>{
  if(character==='maria'&&++reads===1)return new Promise(resolve=>{old=resolve;});
  return {revision:2,greeting:'Привет!',pending:false,turns:[{id:'new',user:'Устал',assistant:'Бывает.',createdAt:'now',emotion:'empathy' as const}]};
 });
 try{
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(screen.getByRole('button',{name:/^(Разговор|Продолжить разговор)$/}));
  await screen.findByText('Бывает.');
  await waitFor(()=>expect(view.container.querySelector('img[src="/bar/emotions/maria/empathy-v1.webp"]')).not.toBeNull());
  await act(async()=>old({revision:0,greeting:'Привет!',pending:false,turns:[]}));
  expect(view.container.querySelector('img[src="/bar/emotions/maria/empathy-v1.webp"]')).not.toBeNull();
 }finally{vi.stubGlobal('Image',image);}
});
it('greets again after selecting back from an opened conversation at the same revision',async()=>{
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 try{
  const data=fixture();data.layout.defaultSlotId='bar-3';data.layout.profiles.maria.composition='/bar/cards/maria-selection-v1.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));

  fireEvent.click(screen.getByRole('button',{name:/^(Разговор|Продолжить разговор)$/}));
  await screen.findByText('Привет!');
  fireEvent.click(screen.getByRole('button',{name:'Закрыть разговор'}));
  fireEvent.click(await screen.findByRole('button',{name:/^Арсенич$/}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Арсенич'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(screen.getByRole('button',{name:/^Мария$/}));
  await waitFor(()=>expect(view.container.querySelector('svg[data-current][data-frame="/bar/emotions/maria/greeting-v1.webp"]')).not.toBeNull());
 }finally{vi.stubGlobal('Image',image);}
});

it.each(['maria','daria','veronika','arsenich','grigory','oleg','igor','timofey'] as const)('greets %s once per local day and renews the greeting at midnight',async character=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(2026,9,16,23,59,50));
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 try{
  const data=fixture();
  data.layout.defaultSlotId=data.layout.slots.find(s=>s.occupantId===character)!.id;
  data.layout.profiles[character].composition='/bar/original.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(view.container.querySelector('[data-current][data-character-emotion="greeting"]')).not.toBeNull();
  await act(async()=>{await vi.advanceTimersByTimeAsync(3500);});
  expect(view.container.querySelector('[data-current][data-character-emotion="greeting"]')).toBeNull();
  view.unmount();
  const again=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(again.container.querySelector('[data-current][data-character-emotion="greeting"]')).toBeNull();
  await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(again.container.querySelector('[data-current][data-character-emotion="greeting"]')).not.toBeNull();
  again.unmount();
 }finally{vi.useRealTimers();vi.stubGlobal('Image',image);}
});

it('cancels an entry greeting when navigating away before it starts without consuming the day',async()=>{
 vi.useFakeTimers();
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 try{
  const data=fixture();data.layout.defaultSlotId='bar-3';data.layout.profiles.maria.composition='/bar/original.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
  fireEvent.click(screen.getByRole('button',{name:/^Олег$/}));
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  fireEvent.click(screen.getByRole('button',{name:/^Мария$/}));
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(view.container.querySelector('svg[data-current][data-frame="/bar/emotions/maria/greeting-v1.webp"]')).not.toBeNull();
  view.unmount();
 }finally{vi.useRealTimers();vi.stubGlobal('Image',image);}
});

it('waits for a hidden tab to return before consuming its new-day greeting',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(2026,9,16,23,59,50));
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 try{
  const data=fixture();data.layout.defaultSlotId='bar-3';data.layout.profiles.maria.composition='/bar/original.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(4000);});
  visibility.mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(4000);});
  visibility.mockReturnValue('visible');fireEvent(document,new Event('visibilitychange'));
  await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(view.container.querySelector('svg[data-current][data-frame="/bar/emotions/maria/greeting-v1.webp"]')).not.toBeNull();
  view.unmount();
 }finally{visibility.mockRestore();vi.useRealTimers();vi.stubGlobal('Image',image);}
});

it('remembers the selected bar page after restarting the session',async()=>{
 const image=globalThis.Image;
 vi.stubGlobal('Image',class{onload:(()=>void)|null=null;onerror:null=null;set src(_value:string){queueMicrotask(()=>this.onload?.());}});
 try {
  const data=fixture();vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await screen.findByRole('button',{name:/^Олег$/});
  fireEvent.click(screen.getByRole('button',{name:/^Олег$/}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Олег'})).toHaveAttribute('aria-current','page'));
  view.unmount();sessionStorage.clear();
  render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Олег'})).toHaveAttribute('aria-current','page'));
 }finally{vi.stubGlobal('Image',image);}
});

it('returns an outgoing game to the online terminal with the requested game selected',async()=>{
 const {gameApi}=await import('./games/api.js');const lobby=vi.spyOn(gameApi,'lobby').mockResolvedValue({matchId:null,searching:null,invites:[],expiresAt:null,serverNow:Date.now()});
 vi.mocked(fetchBarLayout).mockResolvedValue(fixture());
 const view=render(<MemoryRouter initialEntries={['/bar?onlineGame=ochko']}><BarPanorama/></MemoryRouter>);
 await waitFor(()=>expect(screen.getByRole('button',{name:'Закрыть терминал'})).toBeVisible());
 expect(screen.getByRole('tab',{name:'Очко'})).toHaveAttribute('aria-selected','true');
 expect(screen.getByRole('heading',{name:'Бар «4-й период»'})).toBeVisible();
 view.unmount();lobby.mockRestore();
});

it('keeps the clicked game location after closing its launch and after remounting the bar',async()=>{
 vi.stubEnv('VITE_BAR_MAP_ENABLED','true');
 try{
  const data=fixture();data.layout.defaultSlotId='bar-6';vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);await waitFor(()=>expect(screen.getByRole('button',{name:'Олег'})).toHaveAttribute('aria-current','page'));
  fireEvent.click(screen.getByRole('button',{name:'Играть в дартс с Дарьей'}));
  expect(screen.getByRole('dialog')).toHaveTextContent('Дартс с Дарьей');
  fireEvent.click(screen.getByRole('button',{name:/^Закрыть$/}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Дарья'})).toHaveAttribute('aria-current','page');
  view.unmount();render(<MemoryRouter><BarPanorama/></MemoryRouter>);await waitFor(()=>expect(screen.getByRole('button',{name:'Дарья'})).toHaveAttribute('aria-current','page'));
 }finally{vi.unstubAllEnvs();}
});
it('saves the target synchronously before routing away and restores it on return',async()=>{
 vi.stubEnv('VITE_BAR_MAP_ENABLED','true');
 try{
  const data=fixture();data.layout.defaultSlotId='bar-3';vi.mocked(fetchBarLayout).mockResolvedValue(data);
  const Broadcast=()=>{const navigate=useNavigate();return <button onClick={()=>navigate('/bar')}>Вернуться в бар</button>};
  render(<MemoryRouter initialEntries={['/bar']}><Routes><Route path="/bar" element={<BarPanorama/>}/><Route path="/bar/broadcasts" element={<Broadcast/>}/></Routes></MemoryRouter>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Мария'})).toHaveAttribute('aria-current','page'));fireEvent.click(screen.getByRole('button',{name:'Открыть трансляции'}));
  const back=await screen.findByRole('button',{name:'Вернуться в бар'});const target=data.layout.slots.find(s=>s.occupantId==='broadcasts')!;
  expect(localStorage.getItem('section-scroll:guest:bar:selected')).toBe(target.id);fireEvent.click(back);
  await waitFor(()=>expect(screen.getByRole('button',{name:data.layout.profiles.broadcasts.name})).toHaveAttribute('aria-current','page'));
 }finally{vi.unstubAllEnvs();}
});

it('never mounts the full default cast before a novice layout arrives', async () => {
 let resolveLayout!: (value: BarLayoutSnapshot & {novice:boolean}) => void;
 vi.mocked(fetchBarLayout).mockReturnValue(new Promise(resolve => {resolveLayout=resolve;}));
 render(<MemoryRouter><BarPanorama/></MemoryRouter>);
 for(const name of ['Мария','Тимофей','Арсенич']) expect(screen.queryByRole('button',{name})).not.toBeInTheDocument();
 expect(fetchConversation).not.toHaveBeenCalled();
 const data=fixture();
 data.layout.slots=data.layout.slots.filter(slot=>!['maria','timofey','arsenich'].includes(slot.occupantId??''));
 await act(async()=>resolveLayout({...data,novice:true}));
 expect(await screen.findByRole('button',{name:'Игорь'})).toBeInTheDocument();
 for(const name of ['Мария','Тимофей','Арсенич']) expect(screen.queryByRole('button',{name})).not.toBeInTheDocument();
});

it('opens and reopens the amateur bar without waiting for unused profile images', async () => {
 const image=globalThis.Image;
 const requested:string[]=[];
 vi.stubGlobal('Image',class{onload=null;onerror=null;set src(value:string){requested.push(value);}});
 try{
  const data=fixture();
  data.layout.profiles.maria.avatar='/bar/unused-avatar.webp';
  data.layout.profiles.maria.composition='/bar/unused-composition.webp';
  vi.mocked(fetchBarLayout).mockResolvedValue({...data,novice:false});
  const view=render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  expect(await screen.findByRole('button',{name:'Мария'})).toBeInTheDocument();
  view.unmount();
  render(<MemoryRouter><BarPanorama/></MemoryRouter>);
  expect(await screen.findByRole('button',{name:'Тимофей'})).toBeInTheDocument();
  expect(requested).not.toContain('/bar/unused-avatar.webp');
  expect(requested).not.toContain('/bar/unused-composition.webp');
 }finally{vi.stubGlobal('Image',image);}
});

it('shows the puck until both the room and the character are decoded',async()=>{
  vi.stubEnv('VITE_BAR_MAP_ENABLED','true'); const original=HTMLImageElement.prototype.decode;
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  HTMLImageElement.prototype.decode=function(){return this.src.includes('veronika/neutral')?pending:Promise.resolve();};
  try {
    vi.mocked(fetchBarLayout).mockResolvedValue({layout:createDefaultBarLayout(),revision:1});
    render(<MemoryRouter><BarPanorama/></MemoryRouter>);
    await waitFor(()=>expect(document.querySelector('[data-bar-map-background]')).toBeTruthy());
    expect(document.querySelector('.section-loading__puck')).toBeTruthy();
    expect(document.querySelector('.bar-map-scene')).toHaveAttribute('aria-busy','true');
    await act(async()=>{release();await pending;});
    await waitFor(()=>expect(document.querySelector('.section-loading__puck')).toBeNull());
  } finally { vi.unstubAllEnvs(); HTMLImageElement.prototype.decode=original; }
});

it('offers a retry when the room fails to decode', async () => {
  vi.stubEnv('VITE_BAR_MAP_ENABLED', 'true');
  const original = HTMLImageElement.prototype.decode;
  let fail = true;
  HTMLImageElement.prototype.decode = function () {
    return fail && this.hasAttribute('data-bar-map-background') ? Promise.reject(new Error('offline')) : Promise.resolve();
  };
  try {
    vi.mocked(fetchBarLayout).mockResolvedValue({ layout: createDefaultBarLayout(), revision: 1 });
    render(<MemoryRouter><BarPanorama/></MemoryRouter>);
    const retry = await screen.findByRole('button', { name: 'Повторить' });
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(document.querySelector('.bar-map-scene')).toHaveAttribute('aria-busy', 'false'));
  } finally { vi.unstubAllEnvs(); HTMLImageElement.prototype.decode = original; }
});
