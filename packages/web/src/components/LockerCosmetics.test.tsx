import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { LockerCosmetics } from './LockerCosmetics.js';
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { fetchCosmetics, selectCosmetic, type CosmeticState } from '../api/cosmetics.js';
vi.mock('../api/cosmetics.js', () => ({ fetchCosmetics: vi.fn(), selectCosmetic: vi.fn() }));
const state = (): CosmeticState => ({
  products: [
    {
      id: 'uniform-one',
      kind: 'uniform',
      title: 'Красная линия',
      description: '',
      coins: 9500,
      starPrice: 190,
      cover: '/uniform.webp',
      images: [],
      sprites: {},
      owned: true,
      available: true,
      lockedReason: null,
    },
    {
      id: 'arena-one',
      kind: 'arena',
      title: 'Торонто',
      description: '',
      coins: 9500,
      starPrice: 190,
      cover: '/arena.webp',
      images: [],
      sprites: {},
      owned: true,
      available: true,
      lockedReason: null,
    },
    {
      id: 'uniform-unowned',
      kind: 'uniform',
      title: 'Не куплено',
      description: '',
      coins: 9500,
      starPrice: 190,
      cover: '/other.webp',
      images: [],
      sprites: {},
      owned: false,
      available: true,
      lockedReason: null,
    },
  ],
  selectedUniformId: null,
  selectedArenaId: null,
  balances: { coins: 0, stars: 0 },
  amateur: true,
});
let data: CosmeticState;
beforeEach(() => {
  vi.clearAllMocks();
  data = state();
  useAuthStore.setState({ user: { id: 'locker-cosmetics-owner' } as never });
  useCosmeticsStore.getState().clear();
  vi.mocked(fetchCosmetics).mockImplementation(async () => data);
  vi.mocked(selectCosmetic).mockImplementation(async (kind, id) => ({
    ...data,
    ...(kind === 'uniform' ? { selectedUniformId: id } : { selectedArenaId: id }),
  }));
});
function mount() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LockerCosmetics />
    </QueryClientProvider>,
  );
}
it('shows owned uniforms only and saves the chosen uniform once', async () => {
  let finish!: (s: CosmeticState) => void;
  vi.mocked(selectCosmetic).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Форма: Исходная форма' }));
  expect(screen.queryByRole('radio', { name: 'Не куплено' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Красная линия' }));
  const save = screen.getByRole('button', { name: 'Сохранить' });
  fireEvent.click(save);
  fireEvent.click(save);
  expect(selectCosmetic).toHaveBeenCalledTimes(1);
  expect(selectCosmetic).toHaveBeenCalledWith('uniform', 'uniform-one');
  await act(async () => finish({ ...data, selectedUniformId: 'uniform-one' }));
  await screen.findByRole('button', { name: 'Форма: Красная линия' });
});
it('changes the home arena and allows a free return to the default stadium', async () => {
  data.selectedArenaId = 'arena-one';
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Домашняя площадка: Торонто' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Стандартный стадион' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(selectCosmetic).toHaveBeenCalledWith('arena', null));
  await screen.findByRole('button', { name: 'Домашняя площадка: Стандартный стадион' });
});
it('keeps the previous selection after a failed save and allows retry or cancel', async () => {
  vi.mocked(selectCosmetic).mockRejectedValueOnce(new Error('Не удалось сохранить выбор.'));
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Форма: Исходная форма' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Красная линия' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить');
  expect(useCosmeticsStore.getState().data?.selectedUniformId).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await screen.findByRole('button', { name: 'Форма: Красная линия' });
});

it('shows a yard rather than a stadium as the beginner default', async () => {
 data.amateur=false; data.products=[];
 mount();
 fireEvent.click(await screen.findByRole('button', {name:'Домашняя площадка: Двор'}));
 expect(screen.getByRole('radio',{name:'Двор'})).toBeChecked();
 expect(screen.queryByText('Стандартный стадион')).toBeNull();
});
