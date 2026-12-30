import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { emptyPoolReactions, createMatch, publicRuntime, type BarGameSnapshot } from '@hockey/game-core';
import { BarGameScreen } from './BarGameScreen.js';

const state = vi.hoisted(() => ({ view: null as BarGameSnapshot | null }));
vi.mock('./useGameMatch.js', () => ({
  useGameMatch: () => ({
    view: state.view, react: vi.fn(), now: 1000, busy: false, armBlocked: false, error: null,
    uncertain: false, send: vi.fn(), retry: vi.fn(),
  }),
}));
afterEach(cleanup);

it.each(['billiards', 'darts', 'checkers', 'ochko', 'battleship', 'armwrestling'] as const)(
  'blocks browser selection menus and native dragging in %s', kind => {
    state.view = {
      id: 'selection-test', kind, character: null, player: 0,
      participants: [
        { userId: 'a', displayName: 'Игрок', avatarUrl: '/player.webp' },
        { userId: 'b', displayName: 'Соперник', avatarUrl: '/opponent.webp' },
      ],
      runtime: publicRuntime(createMatch(kind, 0, 0, false, 4), 0),
      poolReactions: { ...emptyPoolReactions(), serverNow: 1000 },
      ...(kind === 'billiards' ? { poolCue: { selected: 'standard' as const, remainingShots: 500 } } : {}),
      ready: null, serverNow: 1000,
    };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><BarGameScreen /></MemoryRouter></QueryClientProvider>);
    const equipment = screen.getByRole('button', { name: /Отправить реакцию/ }).closest('.pool-equipment-controls')!;
    expect(equipment.querySelectorAll('button')).toHaveLength(2);
    if (kind === 'billiards') {
      expect(equipment).toContainElement(screen.getByRole('button', { name: 'Выбрать кий' }));
      const controls = document.querySelector('.bar-pool-controls')!;
      expect(controls.firstElementChild).toBe(screen.getByRole('button', { name: 'Выбрать точку удара' }));
      expect(controls.children[1]).toContainElement(screen.getByRole('slider', { name: 'Сила удара' }));
      expect(controls.lastElementChild).toBe(screen.getByRole('button', { name: /ключить звук/ }));
    } else {
      expect(equipment.querySelector('.sound-button')).toBeVisible();
    }
    const main = screen.getByRole('main');
    expect(fireEvent.contextMenu(main)).toBe(false);
    expect(fireEvent.dragStart(screen.getByRole('img', { name: 'Твой аватар' }))).toBe(false);
    expect(main).toHaveAttribute('data-game-interaction');
    fireEvent.click(screen.getByRole('button', { name: 'Правила игры' }));
    expect(fireEvent.contextMenu(screen.getByRole('dialog'))).toBe(false);
  },
);
