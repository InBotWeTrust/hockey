import { cleanup, render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { barPool } from '@hockey/game-core';
import * as suggestion from './poolSuggestion.js';
import { PoolField } from './GameFields.js';
const table = (): barPool.Game => ({...barPool.create(0),break:false,groups:['solids','stripes'],balls:[
  {id:0,x:.7,y:1,pocketed:false},{id:1,x:.3,y:1,pocketed:false},
]});
beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers();});
function field(game:barPool.Game, props:Partial<Parameters<typeof PoolField>[0]>={}) {
  return <PoolField againstVeronika game={game} balls={game.balls} engineVersion={26} cueKind="carbon" disabled={false} send={()=>{}} {...props}/>;
}
it('highlights a legal ball for two pulses once per settled position',()=>{
  const game=table(),view=render(field(game));
  expect(screen.getByTestId('pool-ball-hint')).toHaveAttribute('data-ball-id','1');
  act(()=>vi.advanceTimersByTime(1400));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field({...game,balls:game.balls.map(b=>({...b}))}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  const next={...game,balls:game.balls.map(b=>({...b,x:b.x+.01}))};
  view.rerender(field(next));
  expect(screen.getByTestId('pool-ball-hint')).toHaveAttribute('data-ball-id','1');
});
it('waits for the local players turn and stopped balls, and skips placement and ended games',()=>{
  const game=table(),view=render(field(game,{opponent:true,disabled:true}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field(game,{disabled:true}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field({...game,ballInHand:true}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field(game));
  expect(screen.getByTestId('pool-ball-hint')).toBeInTheDocument();
  view.rerender(field({...game,winner:0}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
});
it('shows a hint on carbon equip but not on aim updates or a temporary disabled state',()=>{
  const game=table(),view=render(field(game,{cueKind:'standard'}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field(game));
  expect(screen.getByTestId('pool-ball-hint')).toBeInTheDocument();
  act(()=>vi.advanceTimersByTime(1400));
  view.rerender(field(game,{aim:{actor:0,angle:.5,power:.3}}));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field(game,{disabled:true}));
  view.rerender(field(game));
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  view.rerender(field(game,{cueKind:'standard'}));
  view.rerender(field(game));
  expect(screen.getByTestId('pool-ball-hint')).toBeInTheDocument();
});

it('does not recalculate recommendations for frame and aim updates',()=>{
  const recommend=vi.spyOn(suggestion,'recommendedPoolBall');
  const game=table(),view=render(field(game));
  expect(recommend).toHaveBeenCalledTimes(1);
  for(let i=0;i<30;i++) view.rerender(field({...game,balls:game.balls.map(b=>({...b}))},{now:i*50,aim:{actor:0,angle:i/30,power:.3}}));
  expect(recommend).toHaveBeenCalledTimes(1);
  view.rerender(field(game,{opponent:true,disabled:true}));
  view.rerender(field(game));
  expect(recommend).toHaveBeenCalledTimes(2);
});

it('does not compute a carbon recommendation in online matches',()=>{
  const recommend=vi.spyOn(suggestion,'recommendedPoolBall');
  render(<PoolField game={table()} balls={table().balls} engineVersion={26} cueKind="carbon" disabled={false} send={()=>{}}/>);
  expect(screen.queryByTestId('pool-ball-hint')).toBeNull();
  expect(recommend).not.toHaveBeenCalled();
});
