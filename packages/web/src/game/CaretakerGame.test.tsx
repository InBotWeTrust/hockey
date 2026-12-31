import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {CaretakerGame} from './CaretakerGame.js';
import type {CaretakerState} from '../api/caretaker.js';
const initial:CaretakerState={id:'assignment',attemptId:'attempt',kind:'turn',period:1,seq:0,progress:0,target:5,startedAt:new Date().toISOString(),serverNow:new Date().toISOString(),completed:false,readyAt:new Date(Date.now()+900000).toISOString()};
it('does not submit for idle users and exits explicitly',()=>{const send=vi.fn(),exit=vi.fn();render(<CaretakerGame initial={initial} send={send} onExit={exit} onComplete={()=>{}}/>);expect(send).not.toHaveBeenCalled();fireEvent.click(screen.getByText('Закончить позже'));expect(exit).toHaveBeenCalledOnce();});
it('retries exactly the same action after network failure',async()=>{const send=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({...initial,seq:1,progress:1});const view=render(<CaretakerGame initial={initial} send={send} onExit={()=>{}} onComplete={()=>{}}/>);const field=view.container.querySelector('.caretaker-field')!;Object.assign(field,{setPointerCapture:()=>{}});vi.spyOn(field,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:300,height:300} as DOMRect);fireEvent.pointerDown(field,{clientX:100,clientY:100,pointerId:1});expect(await screen.findByRole('alert')).toHaveTextContent('offline');fireEvent.click(screen.getByText('Повторить'));await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);});
it('keeps completed cleanup visible when normal readiness already passed',()=>{const exit=vi.fn();render(<CaretakerGame initial={{...initial,completed:true,progress:5,readyAt:new Date(0).toISOString()}} onExit={exit} onComplete={()=>{}}/>);expect(screen.getByText('Лёд убран! Следующий период доступен.')).toBeVisible();expect(exit).not.toHaveBeenCalled();});
it('submits a short trail drag on release instead of dropping it',async()=>{const send=vi.fn().mockResolvedValue({...initial,kind:'trail',seq:1,progress:1,target:60});const view=render(<CaretakerGame initial={{...initial,kind:'trail',target:60}} send={send} onExit={()=>{}} onComplete={()=>{}}/>);const field=view.container.querySelector('.caretaker-field')!;Object.assign(field,{setPointerCapture:()=>{}});vi.spyOn(field,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:300,height:300} as DOMRect);fireEvent.pointerDown(field,{clientX:75,clientY:30,pointerId:1});fireEvent.pointerUp(field,{clientX:75,clientY:42,pointerId:1});await waitFor(()=>expect(send).toHaveBeenCalledOnce());});

it.each(['push','trail','piles','turn','throw'] as const)('keeps sound, progress, rules and exit in order for %s', kind => {
  const exit = vi.fn();
  render(<CaretakerGame initial={{...initial,kind}} onExit={exit} onComplete={vi.fn()} />);
  const header = screen.getByRole('progressbar', {name:'Уборка льда'}).closest('header')!;
  const rules = screen.getByRole('button', {name:'Правила игры'});
  const leave = screen.getByRole('button', {name:'Выйти'});
  expect(header.children[0]).toBe(screen.getByRole('button', {name:/ключить звук/}));
  expect(header.children[1]).toContainElement(screen.getByRole('progressbar', {name:'Уборка льда'}));
  expect(header.children[2]).toBe(rules);
  expect(header.children[3]).toBe(leave);
  fireEvent.click(rules);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Понятно'));
  fireEvent.click(leave);
  expect(exit).toHaveBeenCalledOnce();
});
