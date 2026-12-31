import {render,screen,fireEvent} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {FloatingShortcut} from './FloatingShortcut';
import {WindowHandleHint} from './WindowHandleHint';
afterEach(()=>{localStorage.clear();vi.restoreAllMocks();});
it('shows separate hints once per player and window kind',()=>{
 const view=render(<WindowHandleHint owner="one" kind="games"/>);
 expect(screen.getByText('Окно игр можно двигать')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Скрыть подсказку'}));
 expect(screen.queryByRole('status')).toBeNull();
 view.rerender(<WindowHandleHint owner="one" kind="messages"/>);
 expect(screen.getByText('Размер сообщений можно менять')).toBeVisible();
 view.rerender(<WindowHandleHint owner="one" kind="games"/>);
 expect(screen.queryByRole('status')).toBeNull();
 view.rerender(<WindowHandleHint owner="two" kind="games"/>);
 expect(screen.getByText('Окно игр можно двигать')).toBeVisible();
});
it('does not repeat after closing and reopening without dismissing the hint',()=>{
 const view=render(<WindowHandleHint owner="reopen" kind="games"/>);
 expect(screen.getByRole('status')).toBeVisible();view.unmount();
 render(<WindowHandleHint owner="reopen" kind="games"/>);
 expect(screen.queryByRole('status')).toBeNull();
});
it('still works once during a session when storage is unavailable',()=>{
 vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('unavailable');});
 vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('unavailable');});
 const view=render(<WindowHandleHint owner="no-storage" kind="messages"/>);
 expect(screen.getByRole('status')).toBeVisible();view.unmount();
 render(<WindowHandleHint owner="no-storage" kind="messages"/>);
 expect(screen.queryByRole('status')).toBeNull();
});

it('remembers the shared shortcut hint separately from the window hints',()=>{
 const view=render(<WindowHandleHint owner="shortcut-player" kind="shortcuts"/>);
 expect(screen.getByRole('status',{name:'Подсказка: игры и сообщения'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Скрыть подсказку'}));
 view.unmount();
 const next=render(<WindowHandleHint owner="shortcut-player" kind="shortcuts"/>);
 expect(screen.queryByRole('status')).toBeNull();
 next.rerender(<WindowHandleHint owner="shortcut-player" kind="games"/>);
 expect(screen.getByRole('status')).toBeVisible();
});

it('keeps shortcut guidance across visits until a shortcut is dragged', () => {
 const owner = 'first-drag';
 const hint = () => render(<WindowHandleHint owner={owner} kind="shortcuts"/>);
 const first = hint();
 first.unmount();
 hint();
 expect(screen.getByRole('status')).toBeVisible();
 render(<FloatingShortcut owner={owner} storagePrefix="test-position" label="Игры"
   count={0} badgeLabel="Игры" className="floating-games" icon={null} onOpen={()=>{}}/>);
 const button = screen.getByRole('button', {name:'Игры'});
 for (const [type, x] of [['pointerdown',10], ['pointermove',40], ['pointerup',40]] as const) {
   fireEvent(button, new MouseEvent(type, {bubbles:true, clientX:x, clientY:20, button:0}));
 }
 expect(screen.queryByRole('status')).toBeNull();
});

it('acknowledges the floating pair with the primary action',()=>{
 const show=()=>render(<WindowHandleHint owner="pair-primary" kind="shortcuts"/>);
 const first=show();
 fireEvent.click(screen.getByRole('button',{name:'Понятно'}));
 expect(screen.queryByRole('status')).toBeNull();
 first.unmount();
 show();
 expect(screen.queryByRole('status')).toBeNull();
});

it('waits for layout before placing the two shortcuts on first entry',()=>{
 let ready=false;
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(()=>ready?new DOMRect(0,0,390,800):new DOMRect(0,0,1,1));
 render(<div className="app-shell">{[0,60].map(offset=>
   <FloatingShortcut key={offset} owner="layout" storagePrefix={'layout-'+offset} side="left"
     initialTopFraction={.4} initialTop={offset} label={offset?'Чат':'Игры'} count={0} badgeLabel="Новые" icon={null} onOpen={()=>{}}/>
 )}</div>);
 ready=true;
 fireEvent(window,new Event('resize'));
 expect(screen.getByRole('button',{name:'Игры'}).style.top).toBe('320px');
 expect(screen.getByRole('button',{name:'Чат'}).style.top).toBe('380px');
});
