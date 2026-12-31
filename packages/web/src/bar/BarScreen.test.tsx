import {createDefaultBarLayout} from '@hockey/game-core';
vi.mock('./layoutApi.js',()=>({fetchBarLayout:vi.fn(async()=>({revision:1,layout:createDefaultBarLayout(),novice:false}))}));
import type * as BarNoviceModule from './useBarNovice.js';
vi.mock('./useBarNovice.js', async (importOriginal) => ({
  ...(await importOriginal<typeof BarNoviceModule>()),
  useBarNovice: () => false,
}));
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { BarScreen, BarBroadcastsScreen } from './BarScreen.js';
import type { BarSocketOptions } from './BarSocket.js';
import type { BarMatch } from './types.js';
let options: BarSocketOptions;
const disconnect = vi.fn();
vi.mock('./BarSocket.js', () => ({
  BarSocket: class {
    constructor(o: BarSocketOptions) {
      options = o;
    }
    connect() {}
    disconnect() {
      disconnect();
    }
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const match: BarMatch = {
  id: 'm',
  kind: 'duel',
  format: 'express',
  totalPeriods: 3,
  title: null,
  group: 'online',
  status: 'active',
  startsAt: null,
  expiresAt: null,
  players: [
    {
      userId: 'a',
      name: 'Первый',
      avatarUrl: null,
      grip: 'left',
      goals: 2,
      state: 'period_active',
      period: 1,
      until: null,
    },
    {
      userId: 'b',
      name: 'Второй',
      avatarUrl: null,
      grip: 'right',
      goals: 1,
      state: 'break_active',
      period: 1,
      until: null,
    },
  ],
};
describe('bar board', () => {
  it('uses bottom circle navigation and exits to the bar without changing its selected slot',()=>{
    const previousSlot=sessionStorage.getItem('bar-active-slot');
    sessionStorage.setItem('bar-active-slot','bar-10');
    const view=render(<MemoryRouter initialEntries={['/bar/broadcasts']}><Routes>
      <Route path="/bar/broadcasts" element={<BarBroadcastsScreen/>}/>
      <Route path="/bar" element={<h1>Бар у телевизора</h1>}/>
    </Routes></MemoryRouter>);
    const dock=screen.getByRole('navigation',{name:'Разделы трансляций'});
    expect(dock).toContainElement(screen.getByRole('button',{name:'Назад в бар'}));
    expect(dock).toContainElement(screen.getByRole('tab',{name:'Онлайн'}));
    expect(dock).toContainElement(screen.getByRole('tab',{name:'Предстоящие'}));
    expect(screen.queryByText('Выбери события')).not.toBeInTheDocument();
    expect(view.container.querySelector('.bar-filters')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Назад в бар'}));
    expect(screen.getByRole('heading',{name:'Бар у телевизора'})).toBeInTheDocument();
    expect(sessionStorage.getItem('bar-active-slot')).toBe('bar-10');
    expect(disconnect).toHaveBeenCalled();
    if(previousSlot===null)sessionStorage.removeItem('bar-active-slot');
    else sessionStorage.setItem('bar-active-slot',previousSlot);
  });
  it('filters online matches and targeted invitations, and replaces expired cards', () => {
    render(
      <MemoryRouter>
        <BarBroadcastsScreen />
      </MemoryRouter>,
    );
    act(() => {
      options.onStatus('ready');
      options.onSnapshot({
        totals: { online: 12, upcoming: 47 },
        online: [match],
        upcoming: [{ ...match, id: 'inv', group: 'upcoming', status: 'invited' }],
        hasMore: false,
        page: 0,
      });
    });
    expect(screen.getByText('Онлайн')).toBeInTheDocument();
    expect(screen.getByText('Предстоящие')).toBeInTheDocument();
    expect(screen.getByText('Текущие встречи (12)')).toBeInTheDocument();
    expect(screen.getByText(/Дуэль.*Экспресс/)).toBeInTheDocument();
    expect(screen.getByText('Период 1/3')).toBeInTheDocument();
    expect(screen.getByText('Перерыв')).toBeInTheDocument();
    expect(screen.getByText('2 : 1')).toBeInTheDocument();
    expect(screen.queryByText('Ожидает ответа')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Онлайн' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Предстоящие' }));
    expect(screen.getByText('Текущие встречи (47)')).toBeInTheDocument();
    expect(screen.queryByText('2 : 1')).not.toBeInTheDocument();
    const invite = screen.getByText('Ожидает ответа').closest('button');
    expect(invite).toBeDisabled();
    act(() =>
      options.onSnapshot({
        online: [match],
        upcoming: [],
        totals: { online: 12, upcoming: 0 },
        hasMore: false,
        page: 0,
      }),
    );
    expect(screen.queryByText('Ожидает ответа')).not.toBeInTheDocument();
    expect(screen.getByText('Пока нет предстоящих матчей')).toBeInTheDocument();
  });
  it('shows the scheduled tournament start only for upcoming meetings', () => {
    render(
      <MemoryRouter>
        <BarBroadcastsScreen />
      </MemoryRouter>,
    );
    const startsAt = '2026-10-08T16:00:00Z';
    const tournament = { ...match, kind: 'tournament' as const, startsAt };
    act(() =>
      options.onSnapshot({
        online: [tournament],
        upcoming: [{ ...tournament, group: 'upcoming' }],
        hasMore: false,
        page: 0,
      }),
    );
    expect(screen.queryByText(/^Начало:/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Предстоящие' }));
    expect(screen.getByText(/^Начало:/)).toHaveAttribute('datetime', startsAt);
    expect(screen.queryByText('Ожидает начала')).not.toBeInTheDocument();
  });
  it('disconnects the board subscription when leaving the page', () => {
    const view = render(
      <MemoryRouter>
        <BarBroadcastsScreen />
      </MemoryRouter>,
    );
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});

it('opens the bar at the manager and pages to the online terminal', async () => {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<BarScreen />} />
        <Route path="/bar/cards/online" element={<div>Выбор соперника</div>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByRole('button',{name:'Вероника'})).toHaveAttribute('aria-current','page');
  expect(
    screen.getByRole('navigation', { name: 'Места в баре' }).querySelectorAll('button[data-slot]'),
  ).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }));
  expect(screen.getByRole('button',{name:'Играть онлайн'})).toHaveAttribute('aria-current','page');
  fireEvent.click(screen.getByRole('button', { name: 'Играть онлайн' }));
  expect(screen.queryByRole('tab', {name:'Карты'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name:'Найти соперников'}));
  expect(screen.getByRole('tab', { name: 'Карты' })).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Бильярд' })).toBeEnabled();
  expect(screen.getByRole('tab', { name: 'Дартс' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Начать поиск' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Найти соперников' })).not.toBeInTheDocument();
});
