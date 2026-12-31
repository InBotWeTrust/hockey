import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import {
  coverage,
  FundBalance,
  FundingSummary,
  TournamentBreakdown,
  TournamentReceipts,
  type Tour,
} from './TournamentBudget.js';
import { CareerEconomy } from './CareerEconomy.js';
import * as api from '../api/apiFetch.js';
import { replaceAmounts } from '../tournament/TournamentPrizeImport.js';

it('shows full-path funding and handles free entry', () => {
  const plan = { length: 5, coins: 112900, stars: 273, stages: [] };
  const { container, rerender } = render(<FundingSummary limit={16} fee={10000} {...plan} />);
  const text = () => container.textContent?.replace(/\s/g, '');
  expect(text()).toContain('Взносыприполномнаборе(16чел.)·160000монет');
  expect(text()).toContain('Дляпокрытияфонда·13взносов');
  expect(text()).toContain('Остатоксучётомзвёзд33450');
  rerender(<FundingSummary limit={12} fee={10000} {...plan} />);
  expect(text()).toContain('Дефицитсучётомзвёзд6550');
  rerender(<FundingSummary limit={16} fee={0} {...plan} />);
  expect(text()).toContain('Бесплатныйвход');
  expect(text()).not.toContain('Infinity');
});
it('offers a new full-path draft from a legacy config without changing saved amounts', async () => {
  const legacy = {
    title: 'Кубок',
    fee: 10000,
    rounds: 3,
    wins: 3,
    days: 13,
    shots: 90,
    playShots: 78,
    daily: false,
    bronze: true,
    cover: [150, 80, 50],
    regular: [40, 30, 25, 20, 15, 10, 5, 3],
    playoff: [50, 35, 25, 15],
  };
  const data = {
    config: {
      tour: legacy,
      gear: { stick: [], skates: [], nutrition: [], goalie_skates: [], goalie_protection: [] },
      funds: {},
    },
    id: 41,
    history: [],
    approvals: [],
    report: null,
  };
  const request = vi.spyOn(api, 'apiFetch').mockResolvedValue(data);
  try {
    render(<CareerEconomy back={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Турнир' }));
    fireEvent.click(screen.getByText('Рассчитать за весь турнир'));
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/последнего проходного места/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Сохранить черновик'));
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toMatchObject({
      base: 41,
      config: { tour: { ...legacy, fullPath: true, cover: [100, 55, 30] } },
    });
    expect(legacy.cover).toEqual([150, 80, 50]);
    await screen.findByText('Рассчитать за весь турнир');
  } finally {
    request.mockRestore();
  }
});

it('selects a regular place, includes both stages and leaves historical snapshots usable', () => {
  const tour = { participantLimit: 4, rounds: 1, fee: 100 } as Tour;
  const tiers = Array(3).fill({ coins: 50, stars: 5 });
  const stage = {
    games: 1,
    wear: 50,
    cost: 50,
    tiers,
    prizes: [{ coins: 150, stars: 0, coverage: 300 }],
  };
  const plan = {
    length: 1,
    coins: 300,
    stars: 0,
    stages: [
      { ...stage, key: 'regular' },
      { ...stage, key: 'playoff' },
    ],
  };
  const { container, rerender } = render(<TournamentBreakdown tour={tour} plan={plan} />);
  expect(container.querySelectorAll('table')[1]?.textContent).toContain('75%');
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: '1-е место' }));
  expect(container.querySelectorAll('table')[1]?.textContent).toContain('150%');
  rerender(<TournamentBreakdown tour={tour} plan={{ ...plan, stages: [] }} />);
  expect(screen.getByText(/Архивный расчёт/)).toBeInTheDocument();
});

it('clears stale payments after a failed refresh', async () => {
  const row = { id: 'a', title: 'Cup', participants: 2, paid: 1, coins: 300 };
  const fetch = vi
    .spyOn(api, 'apiFetch')
    .mockResolvedValueOnce({ tournaments: [row] })
    .mockRejectedValueOnce(new Error('offline'));
  const onSelect = vi.fn();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <TournamentReceipts onSelect={onSelect} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText('Загрузить взносы'));
  fireEvent.click(await screen.findByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: /Cup/ }));
  expect(onSelect).toHaveBeenLastCalledWith(row);
  fireEvent.click(screen.getByText('Обновить взносы'));
  await screen.findByRole('alert');
  expect(onSelect).toHaveBeenLastCalledWith(undefined);
  fetch.mockRestore();
});
it('keeps unsorted experience awards beyond the last monetary place', () => {
  const rows = [4, 3, 2].map((place) => ({ place, experience: place * 10, coins: 20, stars: 5 }));
  expect(replaceAmounts(rows, [{ coins: 100, stars: 10 }]).map((r) => r.experience)).toEqual([
    0, 40, 30, 20,
  ]);
});
it('matches experience by place, not row order', () => {
  const rows = [
    { place: 3, experience: 8, coins: 5, stars: 4 },
    { place: 1, experience: 7, coins: 1, stars: 2 },
  ];
  expect(
    replaceAmounts(rows, [
      { coins: 100, stars: 10 },
      { coins: 80, stars: 8 },
    ]),
  ).toEqual([
    { place: 1, experience: 7, coins: 100, stars: 10 },
    { place: 2, experience: 0, coins: 80, stars: 8 },
    { place: 3, experience: 8, coins: 0, stars: 0 },
  ]);
});

it('uses stars for wear only and combines both stages without double charging', () => {
  expect(coverage(10000, { coins: 20000, stars: 100 }, { coins: 4000, stars: 500 })).toEqual({
    percent: 80,
    short: 6000,
  });
  expect(coverage(10000, { coins: 20000, stars: 100 }, { coins: 20000, stars: 50 })).toEqual({
    percent: 100,
    short: 0,
  });
  expect(coverage(0, { coins: 0, stars: 0 }, { coins: 0, stars: 0 })).toEqual({
    percent: null,
    short: 0,
  });
});
it('shows a real deficit separately from the estimate at 50 coins per star', () => {
  const { container } = render(<FundBalance collected={10000} coins={9800} stars={10} />);
  expect(container.textContent).toContain('Остаток монет');
  expect(container.textContent).toContain('200');
  expect(container.textContent).toContain('Дефицит с учётом звёзд');
  expect(container.textContent).toContain('300');
});
