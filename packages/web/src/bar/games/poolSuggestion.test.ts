import { describe, expect, it } from 'vitest';
import { barPool } from '@hockey/game-core';
import { recommendedPoolBall } from './poolSuggestion.js';

const ball = (id: number, x: number, y: number): barPool.Ball => ({id, x, y, pocketed:false});
function table(balls: barPool.Ball[], groups: barPool.Game['groups'] = ['solids','stripes']): barPool.Game {
  return {...barPool.create(0), break:false, groups, balls};
}

describe('carbon cue suggestion', () => {
  it('prefers a clear straight pot over a longer cut and never changes the table', () => {
    const game = table([ball(0,.7,1),ball(1,.3,1),ball(2,.6,.4)]);
    const before = JSON.stringify(game);
    expect(recommendedPoolBall(game)).toBe(1);
    expect(JSON.stringify(game)).toBe(before);
  });
  it('only considers the current players group', () => {
    const game = table([ball(0,.7,1),ball(9,.3,1),ball(1,.6,.4)]);
    expect(recommendedPoolBall(game)).toBe(1);
    expect(recommendedPoolBall({...game,turn:1})).toBe(9);
  });
  it('allows the eight only after the players own group is cleared', () => {
    const eight = ball(8,.3,1);
    expect(recommendedPoolBall(table([ball(0,.7,1),eight]))).toBe(8);
    expect(recommendedPoolBall(table([ball(0,.7,1),eight],[null,null]))).toBeNull();
  });
  it('does not recommend a ball through blocking balls', () => {
    const ring = Array.from({length:7},(_,i)=>ball(9+i,.7+Math.cos(i*Math.PI*2/7)*.1,1+Math.sin(i*Math.PI*2/7)*.1));
    expect(recommendedPoolBall(table([ball(0,.7,1),ball(1,.3,1),...ring]))).toBeNull();
  });
  it('skips the break, ball placement, ended games and pocketed balls', () => {
    const game = table([ball(0,.7,1),ball(1,.3,1)]);
    expect(recommendedPoolBall({...game,break:true})).toBeNull();
    expect(recommendedPoolBall({...game,ballInHand:true})).toBeNull();
    expect(recommendedPoolBall({...game,winner:0})).toBeNull();
    expect(recommendedPoolBall({...game,balls:[game.balls[0]!,{...game.balls[1]!,pocketed:true}]})).toBeNull();
  });
});
