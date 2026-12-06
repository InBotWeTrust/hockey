import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CosmeticsCatalog } from './CosmeticsCatalog.js';
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import {
  fetchCosmetics,
  purchaseCosmetic,
  selectCosmetic,
  type CosmeticState,
} from '../api/cosmetics.js';
vi.mock('../api/cosmetics.js', () => ({
  fetchCosmetics: vi.fn(),
  purchaseCosmetic: vi.fn(),
  selectCosmetic: vi.fn(),
}));
const fixture = (): CosmeticState => ({
  products: [
    {
      id: 'uniform-test',
      kind: 'uniform',
      title: 'Ретро',
      description: 'Бордовая форма.',
      coins: 9500,
      starPrice: 190,
      cover: '/cover.webp',
      images: [
        { src: '/cover.webp', label: 'Комплект' },
        { src: '/ready.webp', label: 'Вратарь' },
      ],
      sprites: {},
      owned: false,
      available: true,
      lockedReason: null,
    },
  ],
  selectedUniformId: null,
  selectedArenaId: null,
  balances: { coins: 20000, stars: 1000 },
  amateur: true,
});
let data: CosmeticState;
beforeEach(() => {
  vi.clearAllMocks();
  data = fixture();
  useAuthStore.setState({ user: { id: 'local-shop-user' } as never });
  useCosmeticsStore.getState().clear();
  vi.mocked(fetchCosmetics).mockImplementation(async () => data);
});
function open() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CosmeticsCatalog kind="uniform" />
    </QueryClientProvider>,
  );
}
it('lets beginners inspect the item but shows the amateur gate on purchase', async () => {
  data.products[0]!.available = false;
  data.products[0]!.lockedReason = 'amateur_required';
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  expect(screen.getByAltText('Комплект')).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Экран 1 из 2' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Дальше' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Следующий экран' }));
  expect(screen.getByAltText('Вратарь')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  fireEvent.click(screen.getByRole('button', { name: 'Купить Ретро' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Для покупки требуется статус любителя.');
  expect(purchaseCosmetic).not.toHaveBeenCalled();
});
it('shows both currencies, prevents duplicate taps and reuses the request key on retry', async () => {
  let reject!: (e: Error) => void;
  vi.mocked(purchaseCosmetic)
    .mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    )
    .mockResolvedValue({ ...data, products: [{ ...data.products[0]!, owned: true }] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Купить Ретро' }));
  expect(screen.getByRole('button', { name: 'Купить за 190 звёзд' })).toBeEnabled();
  const coins = screen.getByRole('button', { name: /Купить за 9.*500 монет/ });
  fireEvent.click(coins);
  fireEvent.click(coins);
  expect(purchaseCosmetic).toHaveBeenCalledTimes(1);
  await act(async () => reject(new Error('Попробуйте ещё раз')));
  expect(screen.getByRole('dialog')).toHaveTextContent('Попробуйте ещё раз');
  fireEvent.click(screen.getByRole('button', { name: /Купить за 9.*500 монет/ }));
  await screen.findByRole('button', { name: 'Куплено Ретро' });
  expect(purchaseCosmetic).toHaveBeenCalledTimes(2);
  expect(vi.mocked(purchaseCosmetic).mock.calls[0]![2]).toBe(
    vi.mocked(purchaseCosmetic).mock.calls[1]![2],
  );
});
it('shows purchased uniforms without shop equip controls', async () => {
  data.products[0]!.owned = true;
  open();
  expect(await screen.findByRole('button', { name: 'Куплено Ретро' })).toBeDisabled();
  expect(screen.queryByText('Исходная форма')).toBeNull();
  expect(screen.queryByRole('button', { name: /Надеть/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Подробнее о Ретро' }));
  fireEvent.click(screen.getByRole('button', { name: 'Куплено' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(purchaseCosmetic).not.toHaveBeenCalled();
  expect(selectCosmetic).not.toHaveBeenCalled();
});

it('keeps arena selection in the profile and shows purchased arenas without equip actions', async () => {
  data.products[0]!.kind = 'arena';
  data.products[0]!.owned = true;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CosmeticsCatalog kind="arena" />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Подробнее о Ретро' });
  expect(screen.queryByText('Стандартный стадион')).toBeNull();
  expect(screen.queryByRole('button', { name: /Сделать домашней/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Куплено Ретро' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Подробнее о Ретро' }));
  expect(screen.queryByRole('button', { name: 'Следующий экран' })).toBeNull();
  expect(screen.queryByRole('status', { name: /Экран/ })).toBeNull();
  expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute(
    'src',
    data.products[0]!.cover,
  );
  expect(screen.getByRole('dialog')).toHaveTextContent('Куплено');
  fireEvent.click(screen.getByRole('button', { name: 'Куплено' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(purchaseCosmetic).not.toHaveBeenCalled();
  expect(selectCosmetic).not.toHaveBeenCalled();
});

it('explains the bonus game lock and closes the arena details without offering a purchase', async () => {
  data.products[0]!.kind = 'arena';
  data.products[0]!.available = false;
  data.products[0]!.lockedReason = 'city_required';
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CosmeticsCatalog kind="arena" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Откроется после прохождения бонусной игры');
  expect(screen.getByRole('dialog').querySelector('button.purchase-action')).toHaveTextContent(
    'Понятно',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(purchaseCosmetic).not.toHaveBeenCalled();
});
