import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import {
  coverage,
  FundBalance,
  TournamentBreakdown,
  TournamentReceipts,
  type Tour,
} from './TournamentBudget.js';
import * as api from '../api/apiFetch.js';
import { replaceAmounts } from '../tournament/TournamentPrizeImport.js';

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
