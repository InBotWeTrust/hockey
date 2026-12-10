import { fetchVisitor } from './visitorApi.js';
import { useAuthStore } from '../auth/authStore.js';
import type * as ApiModule from '../api/apiFetch.js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { VisitorShop } from './VisitorShop.js';
import { apiFetch, ApiError } from '../api/apiFetch.js';
vi.mock('../api/apiFetch.js', async (original) => ({
  ...(await original<typeof ApiModule>()),
  apiFetch: vi.fn(),
}));
const catalog = {
  revision: 1,
  settings: {
    cardDays: 30,
    freeMessages: 10,
    cardMessages: 30,
    freeGames: 3,
    cardGames: 2,
    products: [
      {
        id: 'visitor-card',
        title: 'Карта посетителя',
        kind: 'card',
        amount: 1,
        coins: 14900,
        stars: 300,
      },
    ],
  },
  state: {
    serverNow: '2026-10-17T12:00:00Z',
    resetAt: '2026-10-18T00:00:00Z',
    card: { purchased: false, active: false, expiresAt: null },
    messages: { remaining: 0, paid: 0 },
    games: { byCharacter: { maria: 0 } },
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});
const balances = { balances: { tokens: 20000, stars: 1000 } };
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VisitorShop />
    </QueryClientProvider>,
  );
it('purchases with no remaining messages and retries an uncertain purchase using the same request', async () => {
  useCosmeticsStore.setState({ ownerId: useAuthStore.getState().user?.id ?? 'preview', fetchedAt: 100 });
  const purchases: unknown[] = [];
  let attempts = 0;
  vi.mocked(apiFetch).mockImplementation(async (url, options) => {
    if (url === '/bar/visitor') return catalog as never;
    if (url === '/inventory/me') return balances as never;
    purchases.push(JSON.parse(String(options?.body)));
    attempts++;
    if (attempts === 1) throw new Error('offline');
    return catalog.state as never;
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Купить Карта постоянного клиента/ }));
  fireEvent.click(screen.getByRole('button', { name: /Купить за 14.*900 монет/ }));
  await screen.findByText('offline');
  expect(screen.getByRole('button', { name: 'Купить за 300 звёзд' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Купить за 14.*900 монет/ }));
  await screen.findByText('Покупка готова. Можно продолжать!');
  expect(useCosmeticsStore.getState().fetchedAt).toBeNull();
  expect(purchases).toHaveLength(2);
  expect(purchases[1]).toEqual(purchases[0]);
});
it('keeps Igor catalog open underneath the standard purchase dialog', async () => {
  vi.mocked(apiFetch).mockImplementation(
    async (url) => (url === '/bar/visitor' ? catalog : balances) as never,
  );
  const close = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VisitorShop onClose={close} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Купить Карта постоянного клиента/ }));
  expect(
    screen.getByRole('dialog', { name: /Купить.*Карта постоянного клиента/ }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  expect(screen.getByRole('dialog', { name: 'Стойка Игоря' })).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
});
it('uses the refreshed price and a fresh request after a definitive price rejection', async () => {
  let current = catalog;
  const purchases: Array<{ expectedPrice: number; expectedRevision: number; id: string }> = [];
  vi.mocked(apiFetch).mockImplementation(async (url, options) => {
    if (url === '/bar/visitor') return current as never;
    if (url === '/inventory/me') return balances as never;
    purchases.push(JSON.parse(String(options?.body)));
    if (purchases.length === 1) {
      current = {
        ...catalog,
        revision: 2,
        settings: {
          ...catalog.settings,
          products: [{ ...catalog.settings.products[0]!, stars: 350 }],
        },
      };
      throw new ApiError(409, 'bar_price_changed', 'Цена изменилась.');
    }
    return catalog.state as never;
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Купить Карта постоянного клиента/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Купить за 300 звёзд' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Купить за 350 звёзд' }));
  await screen.findByText('Покупка готова. Можно продолжать!');
  expect(purchases).toHaveLength(2);
  expect(purchases[1]).toMatchObject({ expectedPrice: 350, expectedRevision: 2 });
  expect(purchases[1]!.id).not.toBe(purchases[0]!.id);
});
it('renders insufficient funds and price changes without granting a card', async () => {
  vi.mocked(apiFetch).mockImplementation(async (url) => {
    if (url === '/bar/visitor') return catalog as never;
    if (url === '/inventory/me') return balances as never;
    throw new ApiError(409, 'bar_insufficient_funds', 'Не хватает средств для покупки.');
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Купить Карта постоянного клиента/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Купить за 300 звёзд' }));
  expect(await screen.findByText('Не хватает средств для покупки.')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Купить за 300 звёзд' })).toBeEnabled(),
  );
});
it('shows cue details in the standard product layout before currency selection', async () => {
  const cue = { id: 'pool-cue-carbon', title: 'Карбоновый кий', kind: 'cue', amount: 500, coins: 6450, stars: 129 };
  vi.mocked(apiFetch).mockImplementation(async (url) => (url === '/bar/visitor'
    ? { ...catalog, settings: { ...catalog.settings, products: [cue] } } : balances) as never);
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Карбоновый кий' }));
  const dialog = screen.getByRole('dialog', { name: 'Карбоновый кий' });
  expect(dialog).toHaveClass('inventory-item-modal-card');
  expect(screen.getByText('Цена')).toBeInTheDocument();
  expect(screen.getByText('Запас')).toBeInTheDocument();
  const image = screen.getByRole('img', { name: 'Карбоновый кий' });
  expect(image).toHaveClass('visitor-product-art--detail');
  expect(dialog.textContent).toMatch(/Цена.*Запас.*500 ударов/s);
  fireEvent.click(screen.getByRole('button', { name: 'Купить' }));
  expect(screen.getByRole('button', { name: /Купить за 6.*450 монет/ })).toBeInTheDocument();
});

it('declares cue catalog support so old cached clients can keep the legacy catalog', async () => {
  vi.mocked(apiFetch).mockResolvedValue(catalog);
  await fetchVisitor();
  expect(apiFetch).toHaveBeenCalledWith('/bar/visitor', {
    headers: { 'x-hockey-visitor-cues': '1' },
  });
});
