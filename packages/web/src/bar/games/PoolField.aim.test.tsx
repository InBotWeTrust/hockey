import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { barPool } from '@hockey/game-core';
import { PoolField } from './GameFields.js';
afterEach(cleanup);
function setup(ballInHand = false, cueKind?: 'standard' | 'carbon') {
  const game = { ...barPool.create(0), ballInHand },
    send = vi.fn();
  const { container, rerender } = render(
    <PoolField {...(cueKind ? {engineVersion:26, cueKind} : {})} game={game} balls={game.balls} disabled={false} send={send} />,
  );
  const table = screen.getByRole('img', { name: 'Бильярдный стол' });
  const geometry = {
    getScreenCTM: () => ({ inverse: () => ({}) }),
    setPointerCapture: vi.fn(),
    createSVGPoint: () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x / 100, y: this.y / 100 };
      },
    }),
  };
  for (const layer of container.querySelectorAll('svg')) Object.assign(layer, geometry);
  send.mockClear();
  return { container, table, send, game, rerender };
}
function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  element: Element,
  x: number,
  y: number,
) {
  const event = createEvent[type](element);
  Object.defineProperties(event, {
    clientX: { value: x },
    clientY: { value: y },
    pointerId: { value: 1 },
  });
  fireEvent(element, event);
}
it('ignores dragging the aiming line and only rotates when dragging the cue', () => {
  const { container, table, send } = setup();
  pointer('pointerDown', table, 50, 50);
  pointer('pointerMove', table, 20, 60);
  pointer('pointerUp', table, 20, 60);
  expect(send).not.toHaveBeenCalled();
  const handle = container.querySelector('.bar-pool-cue-handle');
  expect(handle).not.toBeNull();
  pointer('pointerDown', handle!, 50, 200);
  pointer('pointerMove', table, 20, 180);
  pointer('pointerUp', table, 20, 180);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'aim' }));
});
it('still places a ball in hand by tapping the table', () => {
  const { table, send } = setup(true);
  pointer('pointerDown', table, 35, 110);
  expect(send).toHaveBeenCalledWith({ type: 'place', point: { x: 0.35, y: 1.1 } });
});
it('reduces cue rotation for a broad finger movement without jumping on pickup', () => {
 const {container,table,send}=setup();
 const cue=container.querySelector('.bar-pool-cue-angle') as HTMLElement;
 const initial=parseFloat(cue.style.transform.replace('rotate(',''))*Math.PI/180;
 const handle=container.querySelector('.bar-pool-cue-handle')!;
 pointer('pointerDown',handle,50,200);
 pointer('pointerUp',table,50,200);
 expect(send.mock.lastCall?.[0].angle).toBeCloseTo(initial,6);
 pointer('pointerDown',handle,50,200);
 pointer('pointerMove',table,98,200);
 pointer('pointerUp',table,98,200);
 expect(send.mock.lastCall?.[0].angle-initial).toBeCloseTo(-Math.PI/4*0.35,6);
});
it('renders the cue in a separate overlay sharing the table proportions',()=>{
 const {container,table}=setup();
 const overlay=container.querySelector('.bar-pool-cue-overlay')!;
 expect(overlay).not.toBeNull();
 expect(overlay.getAttribute('aria-hidden')).toBe('true');
 expect(overlay.getAttribute('viewBox')).toBe(table.getAttribute('viewBox'));
 expect(overlay.querySelector('.bar-pool-cue')).not.toBeNull();
});

it('rotates from the visible overlay cue without starting a power pull', () => {
  const {container,table,send}=setup();
  const overlay=container.querySelector('.bar-pool-cue-overlay')!;
  Object.assign(overlay, {
    getScreenCTM: (table as unknown as SVGSVGElement).getScreenCTM,
    createSVGPoint: (table as unknown as SVGSVGElement).createSVGPoint,
    setPointerCapture: vi.fn(),
  });
  const handle=overlay.querySelector('.bar-pool-cue-handle')!;
  pointer('pointerDown',handle,50,200);
  pointer('pointerMove',overlay,75,180);
  pointer('pointerUp',overlay,75,180);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({type:'aim'}));
  expect(screen.getByRole('slider',{name:'Сила удара'})).toHaveValue('0');
  expect(send.mock.calls.some(([action])=>action.type==='shot')).toBe(false);
});

it('can reach full pullback from the middle of the available power track', () => {
  const {send}=setup();
  const slider=screen.getByRole('slider',{name:'Сила удара'});
  Object.assign(slider,{setPointerCapture:vi.fn(),getBoundingClientRect:()=>({left:0,width:200})});
  pointer('pointerDown',slider,100,220);
  pointer('pointerMove',slider,0,220);
  pointer('pointerUp',slider,0,220);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({type:'shot',power:1}));
});

it('shows the 80% standard limit in new matches and clamps power on downgrade',()=>{
 const game=barPool.create(0),send=vi.fn();
 const view=render(<PoolField game={game} balls={game.balls} disabled={false} send={send} engineVersion={26} cueKind="carbon"/>);
 const slider=screen.getByRole('slider',{name:'Сила удара'});
 fireEvent.change(slider,{target:{value:'100'}});
 view.rerender(<PoolField game={game} balls={game.balls} disabled={false} send={send} engineVersion={26} cueKind="standard"/>);
 expect(slider).toHaveAttribute('max','80');expect(slider).toHaveValue('80');
 view.rerender(<PoolField game={game} balls={game.balls} disabled={false} send={send} engineVersion={26} cueKind="carbon"/>);
 expect(slider).toHaveAttribute('max','100');expect(slider).toHaveValue('80');
});
it('shows the actual carbon cue during an opponents final carbon stroke after resource exhaustion',()=>{
 const game=barPool.create(1);
 const {container}=render(<PoolField game={game} balls={game.balls} disabled send={vi.fn()} engineVersion={26} cueKind="standard" opponent now={1000} animationStart={1000} shot={{angle:0,power:1,cue:{x:.5,y:1.5},cueKind:'carbon'}}/>);
 expect(container.querySelector('.bar-pool-cue-body image')).toHaveAttribute('href','/bar/games/cues/carbon-blue-v1.webp');
});
it('renders Veronikas personal wooden cue on her aim and keeps it for her stroke after the turn changes',()=>{
 const game=barPool.create(1);
 const view=render(<PoolField game={game} balls={game.balls} engineVersion={26} cueKind="standard" veronikaCue disabled opponent aim={{actor:1,angle:0,power:.5}} send={vi.fn()} now={1000}/>);
 expect(view.container.querySelector('.bar-pool-cue-body image')).toHaveAttribute('href','/bar/games/cues/veronika-burgundy-v1.webp');
 view.rerender(<PoolField game={game} balls={game.balls} engineVersion={26} cueKind="standard" veronikaShot disabled opponent send={vi.fn()} now={1000} animationStart={1000} shot={{angle:0,power:.5,cue:{x:.5,y:1.5},cueKind:'standard'}}/>);
 expect(view.container.querySelector('.bar-pool-cue-body image')).toHaveAttribute('href','/bar/games/cues/veronika-burgundy-v1.webp');
});

it('renders the carbon target-ball continuation as a connected path through the cushion', () => {
  const game = { ...barPool.create(1), balls: [
    { id: 0, x: 0.5, y: 1.4, pocketed: false },
    { id: 1, x: 0.9, y: 1.4, pocketed: false },
  ] };
  const view = render(<PoolField game={game} balls={game.balls} engineVersion={26}
    cueKind="carbon" disabled opponent aim={{ actor: 1, angle: 0, power: 0 }} send={vi.fn()} />);
  const path = view.getByTestId('pool-guide-ball').getAttribute('d')!;
  expect(path.match(/L/g)).toHaveLength(2);
  const coordinates = path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
  expect(coordinates[2]).toBeCloseTo(1 - barPool.R);
  expect(coordinates[4]).toBeLessThan(coordinates[2]!);
});

it('draws the struck-ball guide after a carbon cue-ball cushion rebound', () => {
  const game = { ...barPool.create(1), balls: [
    { id: 0, x: 0.8, y: 0.6, pocketed: false },
    { id: 1, x: 0.88, y: 0.87, pocketed: false },
  ] };
  const view = render(<PoolField game={game} balls={game.balls} engineVersion={26}
    cueKind="carbon" disabled opponent aim={{ actor: 1, angle: Math.PI / 4, power: 0 }} send={vi.fn()} />);
  expect(view.getByTestId('pool-guide-rail')).toBeInTheDocument();
  const continuation = view.getByTestId('pool-guide-ball').getAttribute('d')!;
  const coords = continuation.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
  expect(coords[2]).toBeLessThan(coords[0]!);
  expect(coords[3]).toBeGreaterThan(coords[1]!);
});

it('shows four standard-cue dashes after the target ball', () => {
  const game = { ...barPool.create(1), ballInHand:false, balls: [
    {id:0,x:0.3,y:1.5,pocketed:false}, {id:1,x:0.7,y:1.5,pocketed:false},
  ] };
  const view=render(<PoolField game={game} balls={game.balls} engineVersion={26}
    cueKind="standard" disabled opponent aim={{actor:1,angle:0,power:0}} send={vi.fn()}/>);
  const path=view.getByTestId('pool-guide-ball');
  const points=path.getAttribute('d')!.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
  const dash=path.parentElement!.getAttribute('stroke-dasharray')!.split(/\s+/).map(Number);
  const length=Math.hypot(points[2]!-points[0]!,points[3]!-points[1]!);
  expect(length/(dash[0]!+dash[1]!)).toBeCloseTo(4);
});

it.each(['carbon','standard'] as const)('resets the %s aim on a real cue change and publishes the reset', kind => {
  const {container, table, send, game, rerender} = setup(false,kind);
  const angle = () => container.querySelector<SVGGElement>('.bar-pool-cue-angle')!.style.transform;
  const initial = angle();
  pointer('pointerDown',container.querySelector('.bar-pool-cue-handle')!,50,200);
  pointer('pointerMove',table,20,180);
  pointer('pointerUp',table,20,180);
  expect(angle()).not.toBe(initial);
  send.mockClear();
  rerender(<PoolField engineVersion={26} cueKind={kind==='carbon'?'standard':'carbon'} game={game} balls={game.balls} disabled={false} send={send}/>);
  expect(angle()).toBe(initial);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({type:'aim',angle:-Math.PI/2+Math.sin(game.balls[0]!.x*71)*0.15,spin:{x:0,y:0}}));
});
