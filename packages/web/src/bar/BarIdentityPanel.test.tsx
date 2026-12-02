import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createDefaultBarLayout } from '@hockey/game-core';
import { BarIdentityPanel } from './BarIdentityPanel.js';
it('shows only the selected name alongside details, conversation and games',()=>{
 const action=vi.fn(),talk=vi.fn();
 render(<BarIdentityPanel profile={createDefaultBarLayout().profiles.grigory} characterId="grigory" actions={['cards']} onAction={action} onTalk={talk}/>);
 expect(screen.queryByRole('heading')).not.toBeInTheDocument();
 expect(screen.getByText('Григорий')).toBeVisible();
 expect(screen.queryByText('Заливщик льда')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Разговор'}));expect(talk).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Игры'}));expect(action).toHaveBeenCalledWith('cards');
 fireEvent.click(screen.getByRole('button',{name:'Подробнее'}));
 expect(screen.getByRole('heading',{name:'Григорий'})).toBeVisible();
 expect(screen.getByText('Заливщик льда · 41 год')).toBeVisible();
});
it('updates the compact label when selecting another character or section',()=>{
 const layout=createDefaultBarLayout();
 const view=render(<BarIdentityPanel profile={layout.profiles.grigory} actions={[]} onAction={vi.fn()}/>);
 expect(screen.getByText('Григорий')).toBeVisible();
 view.rerender(<BarIdentityPanel profile={layout.profiles.oleg} actions={[]} onAction={vi.fn()}/>);
 expect(screen.queryByText('Григорий')).not.toBeInTheDocument();
 expect(screen.getByText('Олег')).toBeVisible();
 view.rerender(<BarIdentityPanel profile={{...layout.profiles.oleg,name:'Играть онлайн'}} actions={['online']} onAction={vi.fn()}/>);
 expect(screen.getByText('Играть онлайн')).toBeVisible();
 expect(screen.getByRole('button',{name:'Найти соперников'})).toBeVisible();
});
it('opens authored details with correct age and closes on Escape',()=>{
 render(<BarIdentityPanel profile={createDefaultBarLayout().profiles.grigory} characterId="grigory" actions={['cards']} onAction={vi.fn()}/>);
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Подробнее'}));
 expect(screen.getByRole('dialog')).toBeInTheDocument();
 expect(screen.getByText('Заливщик льда · 41 год')).toBeInTheDocument();
 fireEvent.keyDown(document,{key:'Escape'});
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
