import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {MapWeeklyChallenge} from './MapWeeklyChallenge.js';
import type {WeeklyChallenge} from '../api/weeklyChallenge.js';
const challenge={hasProgress:true,status:'running',tasks:[{id:'a',title:'Забей шайбы',progress:4,target:10,completed:false},{id:'b',title:'Сыграй дуэль',progress:1,target:1,completed:true}],canClaimReward:false} as WeeklyChallenge;
beforeEach(()=>localStorage.clear());
it('only shows an icon for running challenges',()=>{
 const view=render(<MapWeeklyChallenge challenge={{...challenge,status:'finished'}} onOpen={()=>{}}/>);
 expect(screen.queryByRole('button',{name:'Челлендж'})).toBeNull();
 view.rerender(<MapWeeklyChallenge challenge={challenge} onOpen={()=>{}}/>);
 expect(screen.getByRole('button',{name:'Челлендж'})).toHaveTextContent('1/2');
 expect(screen.queryByText('Забей шайбы')).toBeNull();
});
it('opens the challenge section directly without a floating window',()=>{
 const open=vi.fn();render(<MapWeeklyChallenge challenge={challenge} onOpen={open}/>);
 fireEvent.click(screen.getByRole('button',{name:'Челлендж'}));
 expect(open).toHaveBeenCalledTimes(1);
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('hides a claimed challenge and its open window',()=>{
 const view=render(<MapWeeklyChallenge challenge={challenge} onOpen={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Челлендж'}));
 view.rerender(<MapWeeklyChallenge challenge={{...challenge,rewardClaimedAt:'2026-11-06T12:00:00Z'}} onOpen={()=>{}}/>);
 expect(screen.queryByRole('button',{name:'Челлендж'})).toBeNull();
 expect(screen.queryByRole('dialog')).toBeNull();
});
it('shows a new running challenge before participation and opens its tasks',()=>{
 render(<MapWeeklyChallenge challenge={{...challenge,id:'new',hasProgress:false,rewardClaimedAt:null,tasks:challenge.tasks.map(t=>({...t,progress:0,completed:false}))}} onOpen={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Челлендж'}));
 expect(screen.getByText('0/2')).toBeVisible();
 expect(screen.queryByRole('dialog')).toBeNull();
});
