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

function galleryFixture(withGoalie = true) {
  const root = '/shop/cosmetics/uniforms/test/';
  const poses = [
    ['locker', 'В раздевалке'], ['cover', 'На льду'],
    ['ultimate-player-left', 'Стойка'], ['ultimate-player-right', 'Зеркальная стойка'],
    ['ultimate-player-left-shoot', 'Бросок'], ['ultimate-player-right-shoot', 'Зеркальный бросок'],
    ['player-falling', 'Споткнулся'], ['player-rest', 'Отдых'],
    ...(withGoalie ? [['goalie-ready', 'Вратарь'], ['goalie-save', 'Сейв']] : []),
  ];
  data.products[0]!.images = poses.map(([file, label]) => ({ src: `${root}${file}.webp?v=hash`, label: label! }));
}

it.each([false, true])('shows one stance and shot without falling or resting, goalie=%s', async withGoalie => {
  galleryFixture(withGoalie);
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  const labels = ['В раздевалке', 'На льду', 'Стойка', 'Бросок', ...(withGoalie ? ['Вратарь', 'Сейв'] : [])];
  for (const [index, label] of labels.entries()) {
    expect(screen.getByAltText(label)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: `Экран ${index + 1} из ${labels.length}` })).toBeInTheDocument();
    if (index < labels.length - 1) fireEvent.click(screen.getByRole('button', { name: 'Следующий экран' }));
  }
  expect(screen.getByRole('button', { name: 'Следующий экран' })).toBeDisabled();
  expect(data.products[0]!.images).toHaveLength(withGoalie ? 10 : 8);
});

function swipe(element: Element, startX: number, endX: number, startY = 100, endY = 100) {
  fireEvent.pointerDown(element, { pointerId: 1, isPrimary: true, button: 0, clientX: startX, clientY: startY });
  fireEvent.pointerMove(element, { pointerId: 1, clientX: endX, clientY: endY });
  fireEvent.pointerUp(element, { pointerId: 1, clientX: endX, clientY: endY });
}

it('swipes both ways, clamps at the ends and keeps chevron navigation working', async () => {
  galleryFixture(false);
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  const gallery = screen.getByAltText('В раздевалке').closest('.cosmetic-gallery')!;
  swipe(gallery, 80, 200);
  expect(screen.getByAltText('В раздевалке')).toBeInTheDocument();
  swipe(gallery, 200, 80);
  expect(screen.getByAltText('На льду')).toBeInTheDocument();
  swipe(gallery, 80, 200);
  expect(screen.getByAltText('В раздевалке')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Следующий экран' }));
  swipe(gallery, 200, 80);
  swipe(gallery, 200, 80);
  swipe(gallery, 200, 80);
  expect(screen.getByAltText('Бросок')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Следующий экран' })).toBeDisabled();
});

it('ignores jitter, vertical scrolling, cancelled gestures and multiple fingers', async () => {
  galleryFixture();
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  const gallery = screen.getByAltText('В раздевалке').closest('.cosmetic-gallery')!;
  swipe(gallery, 200, 193);
  swipe(gallery, 200, 80, 50, 250);
  fireEvent.pointerDown(gallery, { pointerId: 1, isPrimary: true, button: 0, clientX: 200, clientY: 100 });
  fireEvent.pointerMove(gallery, { pointerId: 1, clientX: 80, clientY: 100 });
  fireEvent.pointerCancel(gallery, { pointerId: 1 });
  fireEvent.pointerUp(gallery, { pointerId: 1, clientX: 80, clientY: 100 });
  fireEvent.pointerDown(gallery, { pointerId: 1, isPrimary: true, button: 0, clientX: 200, clientY: 100 });
  fireEvent.pointerDown(gallery, { pointerId: 2, isPrimary: false, button: 0, clientX: 180, clientY: 100 });
  fireEvent.pointerUp(gallery, { pointerId: 1, clientX: 80, clientY: 100 });
  expect(screen.getByAltText('В раздевалке')).toBeInTheDocument();
});

it('does not turn a swipe ending over a chevron into a second navigation click', async () => {
  galleryFixture();
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Подробнее о Ретро' }));
  const image = screen.getByAltText('В раздевалке');
  const next = screen.getByRole('button', { name: 'Следующий экран' });
  fireEvent.pointerDown(image, { pointerId: 1, isPrimary: true, button: 0, clientX: 240, clientY: 100 });
  fireEvent.pointerMove(image, { pointerId: 1, clientX: 80, clientY: 100 });
  fireEvent.pointerUp(next, { pointerId: 1, clientX: 80, clientY: 100 });
  fireEvent.click(next, { detail: 1 });
  expect(screen.getByAltText('На льду')).toBeInTheDocument();
  fireEvent.pointerDown(next, { pointerId: 2, isPrimary: true, button: 0 });
  fireEvent.pointerUp(next, { pointerId: 2 });
  fireEvent.click(next, { detail: 1 });
  expect(screen.getByAltText('Стойка')).toBeInTheDocument();
});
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
  expect(screen.getByRole('dialog')).toHaveTextContent('Требуется статус «Любитель»');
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

it('filters city arenas by bonus skill locally and updates the section count', async () => {
  const base = data.products[0]!;
  data.products = ['speed', 'accuracy', 'marksmanship', 'endurance', 'rhythm'].map(skill =>
    Object.assign({}, base, { id: `arena-${skill}`, kind: 'arena' as const, title: `Город ${skill}`, bonusSlug: `${skill}-city` }),
  );
  render(<QueryClientProvider client={new QueryClient()}><CosmeticsCatalog kind="arena" /></QueryClientProvider>);
  await screen.findByRole('button', { name: 'Купить Город speed' });
  for (const [skill, label] of [['speed', 'Скорость'], ['accuracy', 'Точность'], ['marksmanship', 'Меткость'], ['endurance', 'Выносливость'], ['rhythm', 'Ритм']] as const) {
    fireEvent.click(screen.getByRole('tab', { name: label }));
    expect(screen.getByRole('button', { name: `Купить Город ${skill}` })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Купить Город/ })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Площадки · 1' })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('tab', { name: 'Все' }));
  expect(screen.getAllByRole('button', { name: /^Купить Город/ })).toHaveLength(5);
  expect(fetchCosmetics).toHaveBeenCalledTimes(1);
});

it('separates regular uniforms from classic, national retro kits and Red Machine', async () => {
  const base = data.products[0]!;
  data.products = ['start', 'retro-1960', 'retro-1980', 'red-machine', 'retro-finland-1980'].map(id => ({ ...base, id: `uniform-${id}`, title: id }));
  open();
  await screen.findByRole('button', { name: 'Купить start' });
  fireEvent.click(screen.getByRole('tab', { name: 'Ретро' }));
  expect(screen.queryByRole('button', { name: 'Купить start' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /^Купить / })).toHaveLength(4);
  expect(screen.getByRole('heading', { name: 'Комплекты · 4' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Комплекты' }));
  expect(screen.getAllByRole('button', { name: /^Купить / })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Купить start' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Все' }));
  expect(screen.getAllByRole('button', { name: /^Купить / })).toHaveLength(5);
});

it('reuses the fetched catalogue across shop categories and remounts', async () => {
  data.products.push(Object.assign({}, data.products[0], { id: 'arena-city', kind: 'arena' as const, title: 'Город', bonusSlug: 'speed-city' }));
  const client = new QueryClient();
  const element = (kind: 'uniform' | 'arena') => <QueryClientProvider client={client}><CosmeticsCatalog kind={kind} /></QueryClientProvider>;
  const view = render(element('uniform'));
  await screen.findByRole('button', { name: 'Купить Ретро' });
  view.rerender(element('arena'));
  await screen.findByRole('button', { name: 'Купить Город' });
  view.unmount();
  render(element('uniform'));
  await screen.findByRole('button', { name: 'Купить Ретро' });
  expect(fetchCosmetics).toHaveBeenCalledTimes(1);
});

it('marks the amateur requirement with a red cross and the status name', async () => {
 data.amateur=false; data.products[0]!.available=false; data.products[0]!.lockedReason='amateur_required';
 open();
 fireEvent.click(await screen.findByRole('button',{name:'Открыть Ретро'}));
 await waitFor(()=>expect(screen.getByText('Требуется статус «Любитель»')).toBeVisible());
 expect(screen.getByText('Требуется статус «Любитель»').querySelector('svg')).not.toBeNull();
});
