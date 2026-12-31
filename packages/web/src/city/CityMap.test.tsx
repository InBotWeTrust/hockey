import {act,render,screen,fireEvent} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {CityMap} from './CityMap.js';
// Navigation tests must not depend on the clock-selected animated weather.
const defaultProps={owner:'test',daily:'12/90 бросков сегодня',training:'4/100 бросков',tasks:'Награды: 8/53 · Уровни: 34/280',bonus:'Пройдено: 40/50',onNavigate:vi.fn()};
const base={...defaultProps,weatherOverride:'clear' as const};
it('keeps direct place entry, badges and collapse without a duplicate identity header',()=>{
 sessionStorage.clear();localStorage.removeItem('city-navigation-collapsed-v1:test');
 const navigate=vi.fn();const view=render(<CityMap {...base} level="beginner" taskCount={2} onNavigate={navigate}/>);
 expect(view.container.querySelector('.district-identity')).toBeNull();
 expect(view.container.querySelector('.district-actions')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Задания'}));
 expect(navigate).toHaveBeenCalledWith('/achievements');
 expect(screen.getByLabelText('Задания и челленджи: 2')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Свернуть навигацию'}));
 expect(screen.queryByRole('navigation',{name:'Места района'})).toBeNull();
 expect(screen.getByLabelText('Уведомления: 2')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Показать навигацию'}));
 expect(screen.getByRole('button',{name:'Выбрать Задания'})).toHaveAttribute('aria-pressed','true');
});
it('keeps daily entry on the home venue and training in the yard',()=>{
 const navigate=vi.fn();const v=render(<CityMap {...base} level="amateur" onNavigate={navigate}/>);
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Стадион «Центральный»'}));
 expect(navigate).toHaveBeenLastCalledWith('/daily');
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Дворовый каток'}));
 expect(navigate).toHaveBeenLastCalledWith('/?view=training&section=open&from=sections');
 v.unmount();sessionStorage.clear();render(<CityMap {...base} level="professional" onNavigate={navigate}/>);
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Арена Ультимейт'}));
 expect(navigate).toHaveBeenLastCalledWith('/daily');
});
it('keeps bank and task routes while development locations remain closed',()=>{
 sessionStorage.clear();const navigate=vi.fn();render(<CityMap {...base} level="beginner" onNavigate={navigate}/>);
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Банк'}));expect(navigate).toHaveBeenLastCalledWith('/inventory?tab=bank');
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Задания'}));expect(navigate).toHaveBeenLastCalledWith('/achievements');
 navigate.mockClear();fireEvent.click(screen.getByRole('button',{name:'Выбрать Спортзал'}));
 expect(navigate).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Выбрать Спортзал'})).toHaveAttribute('aria-pressed','true');
});

it('restores both scrollers instantly and animates a new selection without observer interruption',()=>{
 sessionStorage.clear();
 const scroll=vi.fn();const original=HTMLElement.prototype.scrollTo;
 HTMLElement.prototype.scrollTo=scroll;
 const previous=globalThis.ResizeObserver;
 globalThis.ResizeObserver=class {constructor(private cb:ResizeObserverCallback){} observe(target:Element){this.cb([{target} as ResizeObserverEntry],this as unknown as ResizeObserver);}unobserve(){}disconnect(){}} as typeof ResizeObserver;
 try{
  const view=render(<CityMap {...base} level="beginner"/>);
  expect(scroll.mock.calls.map(c=>c[0].behavior)).toEqual(['auto','auto']);
  scroll.mockClear();fireEvent.click(screen.getByRole('button',{name:'Выбрать Банк'}));
  expect(scroll.mock.calls.map(c=>c[0].behavior)).toEqual(['smooth','smooth']);
  view.unmount();scroll.mockClear();render(<CityMap {...base} level="beginner"/>);
  expect(scroll.mock.calls.map(c=>c[0].behavior)).toEqual(['auto','auto']);
 }finally{HTMLElement.prototype.scrollTo=original;globalThis.ResizeObserver=previous;}
});

it('keeps the feed shortcut after tasks',()=>{
 sessionStorage.clear();render(<CityMap {...base} level="beginner"/>);
 const dock=screen.getByRole('navigation',{name:'Места района'});
 expect(Array.from(dock.querySelectorAll('button')).filter(button=>!['Выбрать Раздевалка','Открыть ленту'].includes(button.getAttribute('aria-label')??'')).slice(1,6).map(b=>b.getAttribute('aria-label'))).toEqual(['Выбрать Дворовый каток','Выбрать Магазин','Выбрать Задания','Выбрать Банк','Выбрать Стадион «Центральный»']);
});

function mapGeometry(){
 const viewport=screen.getByLabelText('Карта района');
 const world=viewport.firstElementChild as HTMLElement;
 Object.defineProperty(viewport,'clientWidth',{configurable:true,value:400});
 Object.defineProperty(world,'clientWidth',{configurable:true,value:3000});
 const scroll=vi.fn();viewport.scrollTo=scroll;
 return {viewport,scroll};
}
it('opens the bank immediately even when its map object is off center',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 const {viewport}=mapGeometry();viewport.scrollLeft=500;
 fireEvent.click(screen.getByRole('button',{name:'На карте: Банк'}));
 expect(base.onNavigate).toHaveBeenCalledTimes(1);
 expect(base.onNavigate).toHaveBeenCalledWith('/inventory?tab=bank');
 expect(sessionStorage.getItem('city-place-v2:test:beginner')).toBe('bank');
});
for(const [level,title,left] of [['beginner','Дворовый каток',181],['amateur','Стадион «Центральный»',1117],['professional','Арена Ультимейт',2410]] as const){
 it(`opens the centered daily venue for ${level}`,()=>{
  sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level={level}/>);
  const {viewport}=mapGeometry();viewport.scrollLeft=left;
  fireEvent.click(screen.getByRole('button',{name:`На карте: ${title}`}));
  expect(base.onNavigate).toHaveBeenCalledWith('/daily');
 });
}
it('keeps development buildings closed on both map and dock clicks',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 const {viewport}=mapGeometry();
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Спортзал'}));viewport.scrollLeft=1375;
 fireEvent.click(screen.getByRole('button',{name:'На карте: Спортзал'}));
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Спортзал'}));
 expect(base.onNavigate).not.toHaveBeenCalled();
});
it('does not open a centered building after a swipe',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 const {viewport}=mapGeometry();viewport.scrollLeft=181;
 const pointer=(type:string,x:number)=>{const event=new Event(type,{bubbles:true});Object.defineProperties(event,{isPrimary:{value:true},button:{value:0},clientX:{value:x},clientY:{value:300},pointerType:{value:'touch'}});fireEvent(viewport,event);};
 pointer('pointerdown',200);pointer('pointermove',170);pointer('pointerup',170);
 fireEvent.click(screen.getByRole('button',{name:'На карте: Дворовый каток'}),{detail:1});
 expect(base.onNavigate).not.toHaveBeenCalled();
});

it('puts profile first and opens it immediately regardless of map position',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 expect(screen.getByRole('navigation',{name:'Места района'}).querySelector('button')).toHaveAttribute('aria-label','Открыть профиль');
 const {viewport}=mapGeometry();viewport.scrollLeft=500;
 fireEvent.click(screen.getByRole('button',{name:'Открыть профиль'}));
 expect(base.onNavigate).toHaveBeenCalledTimes(1);
 expect(base.onNavigate).toHaveBeenCalledWith('/profile');
 expect(sessionStorage.getItem('city-place-v2:test:beginner')).toBe('profile');
});
it('keeps the map booth without a dock circle',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 expect(screen.queryByRole('button',{name:'Выбрать Чат'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'На карте: Лента'}));
 expect(base.onNavigate).toHaveBeenCalledWith('/chat?view=feed');
 expect(sessionStorage.getItem('city-place-v2:test:beginner')).toBe('chat');
 expect(sessionStorage.getItem('chat-return-v1:test')).toBe('/sections');
});

it('shows live counters on their circles and removes zero badges',()=>{
 sessionStorage.clear();const view=render(<CityMap {...base} level="beginner" avatarUrl="/avatar.webp" chatCount={120} gameCount={3} taskCount={2} barCount={1}/>);
 expect(screen.getByLabelText('Дуэли и турниры: 3')).toHaveTextContent('3');
 expect(screen.getByLabelText('Задания и челленджи: 2')).toHaveTextContent('2');
 expect(screen.getByLabelText('Приглашения в бар: 1')).toHaveTextContent('1');
 expect(screen.getByRole('button',{name:'Открыть профиль'}).querySelector('img')).toHaveAttribute('src','/avatar.webp');
 view.rerender(<CityMap {...base} level="beginner" chatCount={0} gameCount={0} taskCount={0} barCount={0}/>);
 expect(screen.queryByLabelText('Непрочитанные: 120')).toBeNull();
 expect(document.querySelector('.district-badge')).toBeNull();
});
it('renders actual city weather instead of the old synthetic schedule without intercepting input',()=>{
 localStorage.setItem('city-weather-v1',JSON.stringify({weather:'overcast',until:Date.now()+3_600_000,blizzardAt:Date.now()+6*24*3_600_000}));
 const view=render(<CityMap {...defaultProps} level="beginner" currentWeather={{kind:'fog',temperature:5,description:'Туман',observedAt:new Date().toISOString(),fetchedAt:new Date().toISOString()}}/>);
 expect(view.container.querySelector('[data-weather="fog"]')).not.toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Магазин'}));
 expect(screen.getByRole('button',{name:'Выбрать '+'Магазин'})).toHaveAttribute('aria-pressed','true');
 view.unmount();localStorage.removeItem('city-weather-v1');
});
it('opens profile on the first apartment tap',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner" avatarUrl="/avatar.webp"/>);
 mapGeometry();fireEvent.click(screen.getByRole('button',{name:'На карте: Моя квартира'}));
 expect(base.onNavigate).toHaveBeenCalledTimes(1);
 expect(base.onNavigate).toHaveBeenCalledWith('/profile');
});
it('does not open the apartment after a map swipe',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 const {viewport}=mapGeometry();viewport.setPointerCapture=vi.fn();
 const pointer=(type:string,x:number)=>{const event=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:200});Object.defineProperties(event,{isPrimary:{value:true},pointerId:{value:1},pointerType:{value:'mouse'}});fireEvent(viewport,event);};
 pointer('pointerdown',200);pointer('pointermove',100);pointer('pointerup',100);
 fireEvent.click(screen.getByRole('button',{name:'На карте: Моя квартира'}),{detail:1});
 expect(base.onNavigate).not.toHaveBeenCalled();
});

for(const [level,id,name] of [['beginner','yard','Дворовый каток'],['amateur','stadium','Стадион «Центральный»'],['professional','pro','Арена Ультимейт']] as const){
 it(`fixes the game panel above the map and starts at the ${level} home venue`,()=>{
  sessionStorage.setItem(`city-place-v2:test:${level}`,'bank');
  const view=render(<CityMap {...base} level={level} startAtDaily gamePanel={<div>Game panel</div>}/>);
  expect(view.container.querySelector('.district-game-anchor')).toHaveAttribute('data-venue',id);
  expect(view.container.querySelector('.district-game-anchor')?.parentElement).toHaveClass('district');
  expect(screen.getByRole('button',{name:`Выбрать ${name}`})).toHaveAttribute('aria-pressed','true');expect(view.container.querySelector('.district-world')).not.toContainElement(screen.getByText('Game panel'));
 });
}
for(const [level,name] of [['beginner','Дворовый каток'],['amateur','Стадион «Центральный»'],['professional','Арена Ультимейт']] as const){
 it(`keeps the ${level} home circle free of duplicate timers and enters the section directly`,()=>{
  const open=vi.fn();const view=render(<CityMap {...base} level={level} gameStatus={{label:'04:59',urgent:true}} onOpenGamePanel={open}/>);
  expect(screen.queryByLabelText(/Статус игр:/)).not.toBeInTheDocument();
  const circle=screen.getByRole('button',{name:`Выбрать ${name}`});
  fireEvent.click(circle);expect(open).not.toHaveBeenCalled();expect(base.onNavigate).toHaveBeenCalledWith('/daily');
  view.rerender(<CityMap {...base} level={level} gameStatus={{label:null,urgent:false}} onOpenGamePanel={open}/>);expect(screen.queryByLabelText(/Статус игр:/)).not.toBeInTheDocument();
 });
}

it('only shows the admin shortcut for admins and preserves menu attention counters',()=>{
 const onNavigate=vi.fn();const view=render(<CityMap {...base} onNavigate={onNavigate} level="beginner"/>);
 expect(screen.queryByRole('button',{name:'Открыть админку'})).not.toBeInTheDocument();
 view.rerender(<CityMap {...base} onNavigate={onNavigate} level="beginner" isAdmin adminCount={120} referralCount={2}/>);
 const admin=screen.getByRole('button',{name:'Открыть админку'});
 expect(admin).toBe(screen.getByRole('navigation',{name:'Места района'}).lastElementChild?.previousElementSibling);
 expect(admin.querySelector('svg')).toHaveClass('lucide-shield-check');
 expect(screen.getByLabelText('События администратора: 120')).toHaveTextContent('99+');
 expect(screen.getByLabelText('Награды за приглашения: 2')).toHaveTextContent('2');
 fireEvent.click(admin);expect(onNavigate).toHaveBeenCalledWith('/admin');
 view.rerender(<CityMap {...base} level="beginner" isAdmin adminCount={0}/>);
 expect(screen.queryByLabelText(/События администратора/)).not.toBeInTheDocument();
});

it('collapses the entire navigation into a map button and remembers it per player',()=>{
 localStorage.clear();sessionStorage.clear();
 const view=render(<CityMap {...base} level="beginner"/>);
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Банк'}));
 fireEvent.click(screen.getByRole('button',{name:'Свернуть навигацию'}));
 expect(screen.queryByRole('navigation',{name:'Места района'})).toBeNull();
 expect(screen.queryByRole('heading',{name:'Банк'})).toBeNull();
 expect(screen.getByRole('button',{name:'Показать навигацию'})).toHaveAttribute('aria-expanded','false');
 view.unmount();
 const returned=render(<CityMap {...base} level="beginner"/>);
 expect(screen.getByRole('button',{name:'Показать навигацию'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Показать навигацию'}));
 expect(screen.getByRole('button',{name:'Выбрать '+'Банк'})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByRole('navigation',{name:'Места района'})).toBeVisible();
 returned.unmount();
 render(<CityMap {...base} owner="another-player" level="beginner"/>);
 expect(screen.getByRole('navigation',{name:'Места района'})).toBeVisible();
 localStorage.clear();
});

it('keeps vehicle lights on at sunset and night, and off in daylight',()=>{
 vi.useFakeTimers();
 try{
  for(const hour of [12,19,23]){
   vi.setSystemTime(new Date(2026,9,18,hour));
   const view=render(<CityMap {...base} level="beginner"/>);
   expect(['sunset','night'].includes(view.container.querySelector('[data-testid="studio-city-motion"]')?.getAttribute('data-phase')??'')).toBe(hour!==12);
   view.unmount();
  }
 }finally{vi.useRealTimers();}
});

it('labels every map circle while keeping badges and full accessible place names',()=>{
 sessionStorage.clear();
 render(<CityMap {...base} level="beginner" isAdmin adminCount={2}/>);
 const dock=screen.getByRole('navigation',{name:'Места района'});
 const labels=Array.from(dock.querySelectorAll('.district-dock__label')).map(el=>el.textContent);
 expect(labels).toContain('Профиль');
 expect(labels).toContain('Магазин');
 expect(labels).toContain('Двор');
 expect(labels).toContain('Стадион');
 expect(labels).toContain('Арена');
 expect(labels).toContain('Админ');
 expect(screen.getByRole('button',{name:'Выбрать Стадион «Центральный»'})).toHaveTextContent('Стадион');
 expect(screen.getByLabelText('События администратора: 2')).toBeInTheDocument();
});

for(const [level,place,label,path] of [['beginner','Дворовый каток','Войти во двор','/daily'],['amateur','Стадион «Центральный»','Войти на стадион','/daily'],['professional','Арена Ультимейт','Войти на арену','/daily']] as const){
 it(`uses one entrance for ${place}`,()=>{
  sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level={level}/>);
  fireEvent.click(screen.getByRole('button',{name:`Выбрать ${place}`}));
  expect(document.querySelectorAll('.district-actions button')).toHaveLength(0);
  expect(screen.queryByRole('button',{name:'Ежедневная игра'})).toBeNull();
  expect(screen.queryByRole('button',{name:label})).toBeNull();expect(base.onNavigate).toHaveBeenCalledTimes(1);expect(base.onNavigate).toHaveBeenCalledWith(path);
 });
}

it('opens a dock section on one click after panning the map elsewhere',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level="beginner"/>);
 const {viewport}=mapGeometry();viewport.scrollLeft=700;
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Банк'}));
 expect(base.onNavigate).toHaveBeenCalledTimes(1);
 expect(base.onNavigate).toHaveBeenCalledWith('/inventory?tab=bank');
});

it.each(['beginner','amateur','professional'] as const)('keeps exactly one separate locker entry for %s',level=>{
 sessionStorage.clear();base.onNavigate.mockClear();render(<CityMap {...base} level={level}/>);
 expect(screen.getAllByRole('button',{name:'На карте: Раздевалка'})).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'Выбрать Раздевалка'}));
 expect(screen.getByRole('button',{name:'Выбрать '+'Раздевалка'})).toHaveAttribute('aria-pressed','true');
 expect(base.onNavigate).toHaveBeenCalledWith('/locker-room');
});
it('moves the same locker marker with level and keeps restored selection usable',()=>{
 sessionStorage.clear();sessionStorage.setItem('city-place-v2:test:beginner','locker');
 const view=render(<CityMap {...base} level="beginner"/>);
 const marker=screen.getByRole('button',{name:'На карте: Раздевалка'});
 const first=marker.style.left;
 expect(screen.getByRole('button',{name:'Выбрать '+'Раздевалка'})).toHaveAttribute('aria-pressed','true');
 view.rerender(<CityMap {...base} level="amateur"/>);
 expect(marker.style.left).not.toBe(first);
 const second=marker.style.left;
 view.rerender(<CityMap {...base} level="professional"/>);
 expect(marker.style.left).not.toBe(second);
 expect(screen.getAllByRole('button',{name:'На карте: Раздевалка'})).toHaveLength(1);
});
it.each([['beginner','Дворовый каток'],['amateur','Стадион «Центральный»'],['professional','Арена Ультимейт']] as const)('places the locker immediately after the home venue for %s', (level,name)=>{
 const view=render(<CityMap {...base} level={level}/>);
 const labels=Array.from(view.container.querySelectorAll('.district-dock button')).map(button=>button.getAttribute('aria-label'));
 expect(labels[labels.indexOf(`Выбрать ${name}`)+1]).toBe('Выбрать Раздевалка');
});
it('places the amateur locker on the stadium facade instead of the street',()=>{
 render(<CityMap {...base} level="amateur"/>);
 expect(screen.getByRole('button',{name:'На карте: Раздевалка'})).toHaveStyle({left:'44.49%',top:'46%'});
});

it('anchors the game menu outside the horizontally scrolling map',()=>{
 render(<CityMap {...base} level="amateur" gamePanel={<button>Игры сверху</button>}/>);
 expect(screen.getByLabelText('Карта района')).not.toContainElement(screen.getByRole('button',{name:'Игры сверху'}));
});

it('drags the navigation circles with a mouse without selecting a place',()=>{
 sessionStorage.clear();render(<CityMap {...base} level="amateur"/>);
 const dock=screen.getByRole('navigation',{name:'Места района'});
 dock.scrollLeft=200;
 const bank=screen.getByRole('button',{name:'Выбрать Банк'});
 const mouse=(type:string,x:number)=>{const event=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:100});Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});fireEvent(bank,event);};
 mouse('pointerdown',250);
 mouse('pointermove',150);
 mouse('pointerup',150);
 expect(dock.scrollLeft).toBe(300);
 fireEvent.click(bank,{detail:1});
 expect(bank).toHaveAttribute('aria-pressed','false');
 mouse('pointerdown',150);
 mouse('pointerup',150);
 fireEvent.click(bank,{detail:1});
 expect(bank).toHaveAttribute('aria-pressed','true');
});

it.each(['На карте: Банк','Выбрать Банк'])('opens %s on its first click and persists selection before leaving',label=>{
 sessionStorage.clear();
 const navigate=vi.fn(()=>expect(sessionStorage.getItem('city-place-v2:test:amateur')).toBe('bank'));
 const view=render(<CityMap {...base} onNavigate={navigate} level="amateur"/>);
 fireEvent.click(screen.getByRole('button',{name:label}));
 expect(navigate).toHaveBeenCalledTimes(1);
 expect(navigate).toHaveBeenCalledWith('/inventory?tab=bank');
 view.unmount();
 render(<CityMap {...base} level="amateur"/>);
 expect(screen.getByRole('button',{name:'Выбрать '+'Банк'})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByRole('button',{name:'Выбрать Банк'})).toHaveAttribute('aria-pressed','true');
});

it('renders the profile glass directly over the map while retaining the apartment hit area',()=>{
 render(<CityMap {...base} level="beginner"/>);
 const hit=screen.getByRole('button',{name:'На карте: Моя квартира'});
 const marker=document.querySelector('.district-apartment-avatar');
 expect(marker?.parentElement).toBe(hit.parentElement);
 expect(hit).toHaveStyle({width:'3%',height:'8%'});
 expect(marker).toHaveStyle({left:'7.2%',top:'35.2%'});
});

it('keeps weather visible above the map when navigation is collapsed',()=>{
 const city={id:'1',name:'Москва',region:'Москва',country:'Россия',latitude:55.75,longitude:37.62,timeZone:'Europe/Moscow'};
 const currentWeather={kind:'overcast' as const,temperature:8,description:'Пасмурно',observedAt:new Date().toISOString(),fetchedAt:new Date().toISOString()};
 render(<CityMap {...base} level="beginner" city={city} currentWeather={currentWeather}/>);
 expect(screen.getByRole('complementary',{name:'Погода: Москва'})).toHaveTextContent('+8°');
 fireEvent.click(screen.getByRole('button',{name:'Свернуть навигацию'}));
 expect(screen.getByRole('complementary',{name:'Погода: Москва'})).toBeVisible();
 expect(screen.getByRole('button',{name:'Показать навигацию'})).toBeVisible();
});

it('does not show weather widget until a city is selected in settings',()=>{
 const view=render(<CityMap {...base} level="beginner" city={null}/>);
 expect(screen.queryByRole('complementary',{name:/Погода:/})).toBeNull();
 expect(view.container.querySelector('.district--weather')).toBeNull();
});

it('opens the feed without a counter and remembers the map return',()=>{
 sessionStorage.clear();localStorage.removeItem('city-navigation-collapsed-v1:test');const navigate=vi.fn();render(<CityMap {...base} level="amateur" chatCount={5} onNavigate={navigate}/>);
 const chat=screen.getByRole('button',{name:'Открыть ленту'});expect(chat.previousElementSibling).toHaveAttribute('aria-label','Выбрать Задания');expect(chat).toHaveTextContent('Лента');expect(chat.querySelector('.district-badge')).toBeNull();fireEvent.click(chat);
 expect(navigate).toHaveBeenCalledWith('/chat?view=feed');expect(sessionStorage.getItem('chat-return-v1:test')).toBe('/sections');
});

it('shows server qualification above navigation and opens the real daily state',()=>{
 sessionStorage.clear();base.onNavigate.mockClear();
 const view=render(<CityMap {...base} level="beginner" noviceProgress={{goals:42,target:100,status:'qualifying'}}/>);
 const plaque=screen.getByRole('button',{name:/Путь в Любители.*42\/100/});
 expect(plaque).toHaveTextContent('осталось шайб: 58');
 fireEvent.click(plaque);
 expect(base.onNavigate).toHaveBeenCalledWith('/daily');
 view.rerender(<CityMap {...base} level="amateur" noviceProgress={{goals:101,target:100,status:'onboarding_pending'}}/>);
 expect(screen.getByRole('button',{name:/Путь в Любители.*100\/100/})).toHaveTextContent('осталось шайб: 0');
 view.rerender(<CityMap {...base} level="amateur" noviceProgress={{goals:101,target:100,status:'complete'}}/>);
 expect(screen.queryByRole('button',{name:/Путь в Любители/})).toBeNull();
});

it('defaults map icons to the right and updates the whole map per owner', async () => {
 const {setMapIconPosition}=await import('../app/mapIconPosition.js');
 const view=render(<CityMap {...base} owner="icon-side-a" level="amateur"/>);
 expect(screen.getByRole('region',{name:'Хоккейный район'})).toHaveClass('district--icons-right');
 act(()=>setMapIconPosition('icon-side-a','left'));
 expect(screen.getByRole('region',{name:'Хоккейный район'})).toHaveClass('district--icons-left');
 view.rerender(<CityMap {...base} owner="icon-side-b" level="amateur"/>);
 expect(screen.getByRole('region',{name:'Хоккейный район'})).toHaveClass('district--icons-right');
 localStorage.removeItem('map-icon-position-v1:icon-side-a');
});
it('opens the career gym from the map and its menu',()=>{
 const navigate=vi.fn();render(<CityMap {...base} gymAvailable level="beginner" onNavigate={navigate}/>);
 for(const name of ['Выбрать Спортзал','На карте: Спортзал']){
 fireEvent.click(screen.getByRole('button',{name}))
 expect(navigate).toHaveBeenLastCalledWith('/gym')
 navigate.mockClear()
 }
})

it.each([false,true])('scrolls the speaker after all city destinations (admin %s)',isAdmin=>{
 localStorage.removeItem('city-navigation-collapsed-v1:test');
 const {container}=render(<CityMap {...base} level="amateur" isAdmin={isAdmin}/>);
 const dock=screen.getByRole('navigation',{name:'Места района'});
 expect(dock.lastElementChild).toHaveClass('sound-button');
 fireEvent.click(screen.getByRole('button',{name:'Свернуть навигацию'}));
 expect(container.querySelector('.district-panel--collapsed > .sound-button')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Показать навигацию'}));
 expect(screen.getByRole('navigation',{name:'Места района'}).lastElementChild).toHaveClass('sound-button');
});
