import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type * as Motion from 'motion/react';
import { readFileSync } from 'node:fs';
import { SectionPanorama, adjacentSection } from './SectionPanorama.js';
const navigationCss = readFileSync('src/components/section-panorama.css', 'utf8');
const dragStarts=vi.hoisted(()=>vi.fn());
vi.mock('motion/react',async importOriginal=>{
  const actual=await importOriginal<typeof Motion>();
  return {...actual,useDragControls:()=>{
    const controls=actual.useDragControls();
    controls.start=dragStarts;
    return controls;
  }};
});

const pages = ['Клюшки', 'Коньки', 'Питание'].map((label, i) => ({
  id: String(i),
  label,
  image: '/thumb.webp',
}));
beforeEach(() => sessionStorage.clear());
it('keeps the page heading and selection while omitting duplicate dock identity', () => {
  const change = vi.fn();
  const view = render(<SectionPanorama label="Магазин" pages={pages} selected="0" onSelect={change} panorama="/shop.webp" storageKey="compact">
    <h1>Клюшки</h1>
  </SectionPanorama>);
  expect(screen.getByRole('heading', { name: 'Клюшки', level: 1 })).toBeVisible();
  expect(view.container.querySelector('.section-scene__identity')).toBeNull();
  expect(screen.getByRole('link', { name: 'На карту' })).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Коньки' }));
  expect(change).toHaveBeenCalledWith('1');
});
it('keeps circle navigation visible and delegates selection without submitting content', () => {
  const change = vi.fn();
  render(
    <SectionPanorama
      label="Магазин"
      pages={pages}
      selected="0"
      onSelect={change}
      panorama="/shop.webp"
      storageKey="test"
    >
      <button>Купить</button>
    </SectionPanorama>,
  );
  expect(screen.getByRole('tab', { name: 'Клюшки' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'Коньки' }));
  expect(change).toHaveBeenCalledWith('1');
  expect(screen.queryByLabelText('Свернуть навигацию')).toBeNull();
  const exit = screen.getByRole('link', { name: 'На карту' });
  expect(exit).toHaveAttribute('href', '/sections');
  expect(
    exit.compareDocumentPosition(screen.getByRole('tab', { name: 'Клюшки' })) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
it('clamps swipes at the first and last section', () => {
  expect(adjacentSection(pages, '0', -1)).toBe('0');
  expect(adjacentSection(pages, '2', 1)).toBe('2');
  expect(adjacentSection(pages, '0', 1)).toBe('1');
});
it('restores independent vertical positions on switching and remounting', () => {
  const props = {
    label: 'Магазин',
    pages,
    onSelect: vi.fn(),
    panorama: '/shop.webp',
    storageKey: 'scroll-test',
  };
  const view = render(
    <SectionPanorama {...props} selected="0">
      <p>Товары</p>
    </SectionPanorama>,
  );
  const scroll = screen.getByTestId('section-page-scroll');
  scroll.scrollTop = 320;
  fireEvent.scroll(scroll);
  view.rerender(
    <SectionPanorama {...props} selected="1">
      <p>Товары</p>
    </SectionPanorama>,
  );
  expect(scroll.scrollTop).toBe(0);
  scroll.scrollTop = 100;
  fireEvent.scroll(scroll);
  view.rerender(
    <SectionPanorama {...props} selected="0">
      <p>Товары</p>
    </SectionPanorama>,
  );
  expect(scroll.scrollTop).toBe(320);
  view.unmount();
  render(
    <SectionPanorama {...props} selected="1">
      <p>Товары</p>
    </SectionPanorama>,
  );
  expect(screen.getByTestId('section-page-scroll').scrollTop).toBe(100);
});
it('ignores corrupt optional scroll storage', () => {
  sessionStorage.setItem('corrupt', 'null');
  expect(() =>
    render(
      <SectionPanorama
        label="Магазин"
        pages={pages}
        selected="0"
        onSelect={vi.fn()}
        panorama="/shop.webp"
        storageKey="corrupt"
      >
        <p>Товары</p>
      </SectionPanorama>,
    ),
  ).not.toThrow();
});
it('restores a saved position after the catalog finishes loading', () => {
  sessionStorage.setItem('delayed', JSON.stringify({ '0': 320 }));
  const props = {
    label: 'Магазин',
    pages,
    selected: '0',
    onSelect: vi.fn(),
    panorama: '/shop.webp',
    storageKey: 'delayed',
  };
  const view = render(
    <SectionPanorama {...props}>
      <p>Загрузка</p>
    </SectionPanorama>,
  );
  const scroll = screen.getByTestId('section-page-scroll');
  // A browser clamps scrollTop while an asynchronous catalog is shorter than the viewport.
  scroll.scrollTop = 0;
  fireEvent.scroll(scroll);
  view.rerender(
    <SectionPanorama {...props}>
      <p>Загруженные товары</p>
    </SectionPanorama>,
  );
  expect(scroll.scrollTop).toBe(320);
});

it('reserves the measured floating panel height at the end of the scrollable content', () => {
  const bounds = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ height: 132 } as DOMRect);
  render(
    <SectionPanorama
      label="Магазин"
      pages={pages}
      selected="0"
      onSelect={vi.fn()}
      panorama="/shop.webp"
      storageKey="overlay"
    >
      <p>Last card</p>
    </SectionPanorama>,
  );
  expect(
    screen.getByTestId('section-page-scroll').style.getPropertyValue('--section-panel-height'),
  ).toBe('132px');
  bounds.mockRestore();
});

it('shows numeric reward counts and caps large badges', () => {
  render(
    <SectionPanorama
      label="Задания"
      pages={[
        { id: 'tasks', label: 'Задания', image: '/thumb.webp', attention: 12 },
        { id: 'challenges', label: 'Челленджи', image: '/thumb.webp', attention: 123 },
      ]}
      selected="tasks"
      onSelect={vi.fn()}
      panorama="/tasks.webp"
      storageKey="counts"
    >
      <p>Tasks</p>
    </SectionPanorama>,
  );
  expect(screen.getAllByLabelText('Есть награда').map((el) => el.textContent)).toEqual([
    '12',
    '99+',
  ]);
});

it('persists the current section tab beyond the session without restoring over explicit selection',()=>{
 localStorage.clear();
 const view=render(<SectionPanorama label="Test" pages={pages} selected="1" onSelect={()=>{}} panorama="/test.webp" storageKey="section-scroll:one:shop"><p>Test</p></SectionPanorama>);
 expect(localStorage.getItem('section-scroll:one:shop:selected')).toBe('1');
 view.rerender(<SectionPanorama label="Test" pages={pages} selected="2" onSelect={()=>{}} panorama="/test.webp" storageKey="section-scroll:one:shop"><p>Test</p></SectionPanorama>);
 expect(localStorage.getItem('section-scroll:one:shop:selected')).toBe('2');
 expect(screen.getByRole('tab',{name:'Питание'})).toHaveAttribute('aria-selected','true');
 localStorage.clear();
});

it('drags overflowed section circles with a mouse and suppresses the release click',()=>{
 const change=vi.fn();render(<SectionPanorama label="Бонусные игры" pages={pages} selected="0" onSelect={change} panorama="/bonus.webp" storageKey="drag-test"><p>Test</p></SectionPanorama>);
 const dock=screen.getByRole('tablist',{name:'Навык'});dock.scrollLeft=180;
 const target=screen.getByRole('tab',{name:'Коньки'});
 const mouse=(type:string,x:number)=>{const event=new Event(type,{bubbles:true});Object.defineProperties(event,{isPrimary:{value:true},button:{value:0},pointerId:{value:1},clientX:{value:x},clientY:{value:20},pointerType:{value:'mouse'}});fireEvent(target,event);};
 mouse('pointerdown',220);mouse('pointermove',120);mouse('pointerup',120);
 expect(dock.scrollLeft).toBe(280);
 fireEvent.click(target,{detail:1});expect(change).not.toHaveBeenCalled();
 fireEvent.click(target,{detail:0});expect(change).toHaveBeenCalledWith('1');
});

it('renders every internal menu item as an icon while keeping the panorama and badges',()=>{
 const sections=['profile','rewards','friends','settings','story','open','daily','course','advanced','duels','tournaments','tasks','challenges','bank','history','stick','skates','nutrition','recovery','bar','inventory','speed','accuracy','marksmanship','endurance','rhythm','challenge'];
 const view=render(<SectionPanorama label="Все разделы" pages={sections.map(id=>({id,label:id,image:'/thumb.webp',attention:id==='tasks'?7:0}))} selected="daily" onSelect={vi.fn()} panorama="/scene.webp" storageKey="all-icons"><p>Контент</p></SectionPanorama>);
 const dock=screen.getByRole('tablist');
 expect(dock.querySelectorAll('img')).toHaveLength(0);
 for(const tab of screen.getAllByRole('tab'))expect(tab.querySelector('svg')).not.toBeNull();
 expect(view.container.querySelector('.section-scene__panorama img')).toHaveAttribute('src','/scene.webp');
 expect(screen.getByLabelText('Есть награда')).toHaveTextContent('7');
});

it.each([true,false])('enables scene swiping only when swipeEnabled=%s and preserves dock clicks', swipeEnabled=>{
  dragStarts.mockClear();
  const change=vi.fn();
  render(<SectionPanorama label="Test" pages={pages} selected="0" onSelect={change} panorama={null} storageKey="static-cabinet" swipeEnabled={swipeEnabled}><p>Шкафчик</p></SectionPanorama>);
  const target=screen.getByText('Шкафчик');
  for(const [type,x] of [['pointerdown',220],['pointermove',100],['pointerup',100]] as const){
    const event=new Event(type,{bubbles:true});
    Object.defineProperties(event,{isPrimary:{value:true},button:{value:0},pointerId:{value:1},clientX:{value:x},clientY:{value:20},pointerType:{value:'mouse'}});
    fireEvent(target,event);
  }
  expect(dragStarts).toHaveBeenCalledTimes(swipeEnabled?1:0);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('tab',{name:'Коньки'}));
  expect(change).toHaveBeenCalledWith('1');
});

it('does not apply fixed navigation label widths to reward counters', () => {
  render(<SectionPanorama label="Задания" pages={[{id:'tasks',label:'Задания',image:'/tasks.webp',attention:1}]} selected="tasks" onSelect={vi.fn()} panorama={null} storageKey="badge-width"><p>Tasks</p></SectionPanorama>);
  const badge = screen.getByLabelText('Есть награда');
  const style = document.createElement('style');
  style.textContent = navigationCss;
  document.head.append(style);
  try {
    const fixedLabelRules = Array.from(style.sheet!.cssRules).filter((rule): rule is CSSStyleRule => 'selectorText' in rule && (rule as CSSStyleRule).style.getPropertyValue('width') === '56px');
    expect(fixedLabelRules.length).toBeGreaterThan(0);
    expect(fixedLabelRules.some(rule => badge.matches(rule.selectorText))).toBe(false);
    const label = screen.getByRole('tab', {name:'Задания'}).querySelector('span:not(.section-scene__icon):not(.section-scene__attention)')!;
    expect(fixedLabelRules.some(rule => label.matches(rule.selectorText))).toBe(true);
  } finally {
    style.remove();
  }
});

it.each(['Вид тренировки', 'Разделы: Двор'])('keeps fixed left-aligned spacing in %s', label => {
  const style = document.createElement('style');
  style.textContent = navigationCss;
  document.head.append(style);
  try {
    const {getByRole} = render(<div className="section-scene__dock" aria-label={label}><button><span>Начальное обучение</span></button></div>);
    const button = getByRole('button');
    expect(getComputedStyle(button).flexGrow).toBe('0');
    const caption = getComputedStyle(button.querySelector('span')!);
    expect(caption.whiteSpace).toBe('nowrap');
    expect(caption.textOverflow).toBe('ellipsis');
  } finally {
    style.remove();
  }
});
