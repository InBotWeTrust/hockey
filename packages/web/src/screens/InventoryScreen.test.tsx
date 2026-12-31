import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  type RenderResult,
} from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryState } from '../api/inventory.js';
import { redirectToPaymentConfirmation } from '../api/payments.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { InventoryScreen } from './InventoryScreen.js';
import { useAuthStore } from '../auth/authStore.js';
import { parseShopCategory } from './inventoryShopCategories.js';
import { readFileSync } from 'node:fs';

const { preloadArtwork } = vi.hoisted(() => ({ preloadArtwork: vi.fn() }));

vi.mock('../app/artworkCache.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, preloadArtwork };
});

const designSystemCss = readFileSync('src/app/design-system.css', 'utf8');

const emptyInventory: InventoryState = {
  balances: { tokens: 1000, stars: 2, experience: 77 },
  equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
  items: { stick: [], skates: [], nutrition: [], recovery: [] },
};

const coinPackages = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'starter',
    title: 'Стартовый набор',
    description: 'Первое пополнение',
    coinAmount: 7450,
    priceRub: 149,
    badgeText: null,
    marker: null,
    sortOrder: 1,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    slug: 'player',
    title: 'Малый запас',
    description: 'Для небольших покупок',
    coinAmount: 16000,
    priceRub: 299,
    badgeText: 'Выгода 7%',
    marker: null,
    sortOrder: 2,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    slug: 'club',
    title: 'Игровой запас',
    description: 'Оптимальный выбор',
    coinAmount: 40000,
    priceRub: 699,
    badgeText: 'Выгода 14%',
    marker: 'hit' as const,
    sortOrder: 3,
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    slug: 'season',
    title: 'Большой запас',
    description: 'Для частых покупок',
    coinAmount: 90000,
    priceRub: 1490,
    badgeText: 'Выгода 21%',
    marker: null,
    sortOrder: 4,
  },
  {
    id: '00000000-0000-4000-8000-000000000005',
    slug: 'professional',
    title: 'Клубный банк',
    description: 'Серьёзный запас',
    coinAmount: 190000,
    priceRub: 2990,
    badgeText: 'Выгода 27%',
    marker: null,
    sortOrder: 5,
  },
  {
    id: '00000000-0000-4000-8000-000000000006',
    slug: 'major-league',
    title: 'Премиальный банк',
    description: 'Очень большой запас',
    coinAmount: 325000,
    priceRub: 4990,
    badgeText: 'Выгода 30%',
    marker: 'top' as const,
    sortOrder: 6,
  },
  {
    id: '00000000-0000-4000-8000-000000000007',
    slug: 'maximum',
    title: 'Максимальный банк',
    description: 'Максимальная выгода',
    coinAmount: 700000,
    priceRub: 9990,
    badgeText: 'Выгода 40%',
    marker: 'premium' as const,
    sortOrder: 7,
  },
] as const;

const inventoryWithItems: InventoryState = {
  balances: { tokens: 1000, stars: 2, experience: 77 },
  equipped: {
    stickItemId: 'stick-bronze',
    skatesItemId: null,
    nutritionItemId: 'nutrition-gold',
  },
  items: {
    stick: [
      {
        id: 'stick-bronze',
        kind: 'stick',
        title: 'Бронзовая клюшка',
        description: 'Надёжная клюшка для первых дуэлей.',
        imageUrl: '/inventory/sticks.webp',
        currencyPrice: 120,
        chargesPerPurchase: 5,
        resourceUnit: 'shot',
        rarity: 'common',
        powerScore: 24,
        duelPeriodCost: 1,
        chargesAvailable: 3,
        chargesReserved: 0,
      },
    ],
    skates: [
      {
        id: 'skates-empty',
        kind: 'skates',
        title: 'Серебряные коньки',
        description: 'Быстрее выводят игрока в зону броска.',
        imageUrl: null,
        currencyPrice: 1500,
        chargesPerPurchase: 5,
        resourceUnit: 'distance',
        rarity: 'rare',
        powerScore: 12,
        duelPeriodCost: 1,
        chargesAvailable: 0,
        chargesReserved: 0,
      },
    ],
    nutrition: [
      {
        id: 'nutrition-gold',
        kind: 'nutrition',
        title: 'Золотое питание',
        description: 'Держит концентрацию в конце периода.',
        imageUrl: null,
        currencyPrice: 60,
        chargesPerPurchase: 300_000,
        resourceUnit: 'energy_ms',
        rarity: 'legendary',
        powerScore: 8,
        duelPeriodCost: 1,
        chargesAvailable: 300_000,
        chargesReserved: 1,
      },
    ],
    recovery: [
      {
        id: 'recovery-15',
        kind: 'recovery',
        title: 'Малый набор для восстановления',
        description: 'Сокращает текущее восстановление на 15 минут.',
        imageUrl: '/inventory/recovery-15.webp',
        currencyPrice: 600,
        chargesPerPurchase: 1,
        resourceUnit: 'period',
        rarity: 'common',
        powerScore: 0,
        duelPeriodCost: 0,
        effectRecoveryMinutes: 15,
        chargesAvailable: 0,
        chargesReserved: 0,
      },
      {
        id: 'recovery-30',
        kind: 'recovery',
        title: 'Набор для восстановления',
        description: 'Сокращает текущее восстановление на 30 минут.',
        imageUrl: '/inventory/recovery-30.webp',
        currencyPrice: 1000,
        chargesPerPurchase: 1,
        resourceUnit: 'period',
        rarity: 'rare',
        powerScore: 0,
        duelPeriodCost: 0,
        effectRecoveryMinutes: 30,
        chargesAvailable: 0,
        chargesReserved: 0,
      },
      {
        id: 'recovery-60',
        kind: 'recovery',
        title: 'Большой набор для восстановления',
        description: 'Полностью снимает часовое восстановление.',
        imageUrl: '/inventory/recovery-60.webp',
        currencyPrice: 1800,
        chargesPerPurchase: 1,
        resourceUnit: 'period',
        rarity: 'legendary',
        powerScore: 0,
        duelPeriodCost: 0,
        effectRecoveryMinutes: 60,
        chargesAvailable: 0,
        chargesReserved: 0,
      },
    ],
  },
  purchaseHistory: [
    {
      id: 'ledger-1',
      itemId: 'stick-bronze',
      title: 'Бронзовая клюшка',
      kind: 'stick',
      tokensSpent: 120,
      chargesAdded: 5,
      createdAt: '2026-05-27T10:15:00.000Z',
    },
  ],
  bankHistory: [
    {
      id: 'payment-1',
      title: 'Игровой запас',
      amountRub: 299,
      status: 'paid',
      createdAt: '2026-05-27T10:10:00.000Z',
      paidAt: '2026-05-27T10:11:00.000Z',
    },
  ],
  transactionHistory: [
    {
      id: 'reward-1',
      title: 'Недельная награда',
      subtitle: '27.05, 10:20 · награда',
      category: 'reward',
      flow: 'credit',
      amounts: [
        { currency: 'coin', value: 100 },
        { currency: 'star', value: 2 },
        { currency: 'experience', value: 10 },
      ],
      createdAt: '2026-05-27T10:20:00.000Z',
    },
    {
      id: 'inventory-ledger-1',
      title: 'Бронзовая клюшка',
      subtitle: '27.05, 10:15 · товар · 5 бросков',
      category: 'inventory',
      flow: 'debit',
      amounts: [{ currency: 'coin', value: -120 }],
      createdAt: '2026-05-27T10:15:00.000Z',
    },
    {
      id: 'bank-payment-1',
      title: 'Игровой запас',
      subtitle: '27.05, 10:10 · банк · Оплачено',
      category: 'bank',
      flow: 'debit',
      amounts: [{ currency: 'ruble', value: -299 }],
      createdAt: '2026-05-27T10:10:00.000Z',
    },
  ],
};

function mockInventoryFetch(
  inventory: InventoryState,
  purchasedInventory = inventory,
  paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded' | 'canceled' | 'error' = 'pending',
  confirmationUrl: string | null = null,
  receiptEmail: string | null = null,
): void {
  vi.restoreAllMocks();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith('/api/inventory/me')) {
      return new Response(JSON.stringify(inventory), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/api/bank/packages')) {
      return new Response(JSON.stringify({ packages: coinPackages }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/api/bank/receipt-email')) {
      return new Response(JSON.stringify({ receiptEmail }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/api/bank/payments') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          paymentId: '00000000-0000-4000-8000-000000000099',
          status: 'pending',
          confirmationUrl,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (/\/api\/bank\/payments\/[\w-]+$/.test(url)) {
      if (paymentStatus === 'error') {
        return new Response(
          JSON.stringify({ error: { code: 'unavailable', message: 'unavailable' } }),
          {
            status: 503,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify({ status: paymentStatus }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes('/api/inventory/transactions')) {
      const parsed = new URL(url, 'http://localhost');
      const filter = parsed.searchParams.get('filter') ?? 'all';
      const cursor = parsed.searchParams.get('cursor');
      const matching = (inventory.transactionHistory ?? []).filter((entry) => {
        if (filter === 'credit') return entry.flow === 'credit';
        if (filter === 'debit') return entry.flow === 'debit' && entry.category !== 'bank';
        if (filter === 'ruble') return entry.amounts.some((amount) => amount.currency === 'ruble');
        return true;
      });
      const offset = cursor === null ? 0 : 20;
      return new Response(
        JSON.stringify({
          transactions: matching.slice(offset, offset + 20),
          nextCursor: matching.length > offset + 20 ? 'next-page' : null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/inventory/equipment') && init?.method === 'PATCH') {
      return new Response(JSON.stringify(inventory), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/api/inventory/items/stick-bronze/purchase') && init?.method === 'POST') {
      return new Response(JSON.stringify(purchasedInventory), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: { code: 'not_found', message: 'not found' } }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  });
}

function LocationProbe(): JSX.Element {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderInventory(initialEntry = '/inventory'): RenderResult {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <Routes>
          <Route path="/inventory" element={<InventoryScreen />} />
          <Route path="/sections" element={<div>sections screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function paymentCalls() {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(
      ([input, init]) => String(input).endsWith('/api/bank/payments') && init?.method === 'POST',
    );
}

function confirmReceiptEmail(email = 'buyer@example.com'): void {
  fireEvent.change(screen.getByRole('textbox', { name: 'Электронная почта' }), {
    target: { value: email },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Перейти к оплате' }));
}

describe('InventoryScreen', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    preloadArtwork.mockClear();
    sessionStorage.clear();
    localStorage.clear();
    useAuthStore.getState().setSession({
      accessToken: 'buyer-access',
      refreshToken: 'buyer-refresh',
      user: { id: 'buyer-one', displayName: 'Buyer', competitionLevel: 'amateur' },
    });
    mockInventoryFetch(emptyInventory);
  });

  it.each(['stick','skates','nutrition','recovery'] as const)('keeps %s purchases locked for beginners',async category=>{
    useAuthStore.getState().updateUser({competitionLevel:'beginner'});
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category='+category);
    const item=inventoryWithItems.items[category][0]!;
    fireEvent.click(await screen.findByRole('button',{name:'Открыть '+item.title}));
    const dialog=await screen.findByRole('dialog',{name:item.title});
    await waitFor(()=>expect(within(dialog).getByText('Требуется статус «Любитель»')).toBeVisible());
    fireEvent.click(within(dialog).getByRole('button',{name:'Понятно'}));
    expect(screen.queryByRole('dialog',{name:item.title})).toBeNull();
    expect(vi.mocked(fetch).mock.calls.some(([url,options])=>String(url).includes('/purchase')&&options?.method==='POST')).toBe(false);
  });

  it.each([['bank','Банк','Банк'],['history','История транзакций','История']])('places the %s section heading and balance in one row',async(tab,region,title)=>{
    mockInventoryFetch({...inventoryWithItems,balances:{tokens:9588750,stars:2452,experience:0}});
    renderInventory('/inventory?tab='+tab);
    const section=await screen.findByRole('region',{name:region});
    const heading=within(section).getByRole('heading',{name:title,level:2});
    const row=heading.closest('.inventory-catalog-summary')!;
    expect(within(row as HTMLElement).getByLabelText(/^Монеты:/)).toHaveTextContent('9 588 750');
    expect(within(row as HTMLElement).getByLabelText(/^Звёзды:/)).toHaveTextContent('2 452');
    expect(screen.getAllByLabelText(/^Монеты:/)).toHaveLength(1);
  });

  it('uses department circles and keeps bank history separate on direct links', async () => {
    mockInventoryFetch(inventoryWithItems);renderInventory('/inventory?category=stick');
    expect(await screen.findByRole('heading', {name:'Клюшки'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab',{name:'Коньки'}));
    expect(await screen.findByRole('heading',{name:'Коньки'})).toBeInTheDocument();
    expect(screen.queryByRole('tab',{name:'Банк'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Назад'}));
    expect(screen.getByText('sections screen')).toBeInTheDocument();
  });
  it('opens history directly with a bank panorama and preserves filters', async () => {
    renderInventory('/inventory?tab=history');
    expect(screen.getByRole('tab',{name:'История'})).toHaveAttribute('aria-selected','true');
    expect(screen.getByRole('tab',{name:'Банк'})).toBeInTheDocument();
    expect(screen.queryByRole('tab',{name:'Клюшки'})).toBeNull();
    expect(await screen.findByRole('tab',{name:'Начисления'})).toBeInTheDocument();
  });

  it('retains the overview and current category artwork after loading shop data', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=recovery');

    await screen.findByRole('heading', { name: 'Восстановление' });

    await waitFor(() =>
      expect(preloadArtwork).toHaveBeenCalledWith([
        '/section-panoramas/shop-v1.webp',
        ...Array.from({length:5},(_,i)=>`/section-panoramas/shop-${i}.webp`),
        cosmeticArtworkUrl('/shop/cosmetics/uniforms/red-line/locker.webp'),
        cosmeticArtworkUrl('/shop/cosmetics/arenas/toronto/cover.webp'),
        cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
      ]),
    );
  });

  it('keeps department navigation decorative and preserves unique products', async()=>{mockInventoryFetch({...inventoryWithItems,items:{...inventoryWithItems.items,stick:[...inventoryWithItems.items.stick,{...inventoryWithItems.items.stick[0]!,id:'duplicate'}]}});renderInventory();await screen.findByText('Бронзовая клюшка');expect(screen.getAllByRole('button',{name:/Подробнее о Бронзовая клюшка/})).toHaveLength(1);for(const title of ['Клюшки','Коньки','Питание','Восстановление','Бар'])expect(screen.getByRole('tab',{name:title}).querySelector('.section-scene__icon')).toHaveAttribute('aria-hidden','true');});

  it('lays out category cards in two columns with square artwork above the copy', () => {
    const grid = designSystemCss.match(/\.inventory-category-grid\s*\{([^}]+)\}/)?.[1];
    const card = designSystemCss.match(
      /\.amateur-hub-card\.inventory-category-card\s*\{([^}]+)\}/,
    )?.[1];
    const artwork = designSystemCss.match(
      /\.inventory-category-card \.amateur-hub-card__art\s*\{([^}]+)\}/,
    )?.[1];
    const title = designSystemCss.match(
      /\.inventory-category-card \.amateur-hub-card__copy strong\s*\{([^}]+)\}/,
    )?.[1];
    expect(grid).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(card).toMatch(/grid-template-rows:\s*auto auto/);
    expect(card).toMatch(/column-gap:\s*0/);
    expect(artwork).toMatch(/width:\s*100%/);
    expect(artwork).toMatch(/height:\s*auto/);
    expect(artwork).toMatch(/aspect-ratio:\s*1/);
    expect(title).toMatch(/white-space:\s*nowrap/);
  });

  it('uses a bank-specific heading when switching between bank and history',async()=>{renderInventory('/inventory?tab=bank');expect(screen.getByRole('heading',{name:'Банк'})).toBeInTheDocument();fireEvent.click(screen.getByRole('tab',{name:'История'}));expect(screen.getByRole('heading',{name:'История'})).toBeInTheDocument();expect(screen.queryByRole('tab',{name:'Товары'})).toBeNull();});

  it('delivers one shared panorama and seven department icons',()=>{const {container}=renderInventory();expect(container.querySelector('.section-scene__panorama img')).toHaveAttribute('src','/section-panoramas/shop-v1.webp');expect(container.querySelectorAll('.section-scene__dock img')).toHaveLength(0);expect(container.querySelectorAll('.section-scene__dock .section-scene__icon svg')).toHaveLength(7);});

  it('keeps all department circles accessible when the current department is empty',async()=>{renderInventory();expect(await screen.findByText('В разделе пока нет товаров')).toBeInTheDocument();expect(screen.getAllByRole('tab')).toHaveLength(7);expect(screen.getByRole('link',{name:'На карту'})).toBeInTheDocument();});

  it('shows a category-local empty state and preserves the shop balance', async () => {
    mockInventoryFetch({
      ...inventoryWithItems,
      items: { ...inventoryWithItems.items, skates: [] },
    });
    renderInventory('/inventory?category=skates');

    expect(await screen.findByText('В разделе пока нет товаров')).toBeInTheDocument();
    expect(screen.getByLabelText('Монеты: 1 000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Клюшки' }));
    expect(await screen.findByText('Бронзовая клюшка')).toBeInTheDocument();
  });

  it.each([
    ['stick', 'Клюшки', 'shop-zone--sticks', '/shop/backgrounds/sticks.webp'],
    ['skates', 'Коньки', 'shop-zone--skates', '/shop/backgrounds/skates.webp'],
    ['nutrition', 'Питание', 'shop-zone--nutrition', '/shop/backgrounds/nutrition.webp'],
    ['recovery', 'Восстановление', 'shop-zone--recovery', '/shop/backgrounds/recovery.webp'],
  ])(
    'shows the %s category on its position in the shared panorama',
    async (category, title, _zone, artwork) => {
      mockInventoryFetch(inventoryWithItems);
      renderInventory(`/inventory?category=${category}`);

      await screen.findByRole('heading', { name: title });
      await waitFor(() => expect(screen.queryByLabelText('Загрузка приложения')).not.toBeInTheDocument());
      const main = screen.getByRole('main');
      expect(main).toHaveClass('section-scene');
      expect(screen.getByRole('tab',{name:title})).toHaveAttribute('aria-selected','true');
      expect(main.querySelectorAll(`img[src="${artwork}"]`)).toHaveLength(0);
    },
  );

  it('keeps the full recovery heading and the balance in the page header', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=recovery');

    const heading = await screen.findByRole('heading', { name: 'Восстановление' });
    expect(heading).toHaveTextContent(
      'Восстановление',
    );
    expect(heading.closest('.inventory-shop-header')).toHaveClass(
      'inventory-shop-header--category',
    );
    expect(await screen.findByLabelText('Монеты: 1 000')).toBeInTheDocument();
  });

  it('opens the first shop department without the retired goods/bank tabs',async()=>{mockInventoryFetch(inventoryWithItems);renderInventory();expect(await screen.findByRole('heading',{name:'Клюшки'})).toBeInTheDocument();expect(screen.getAllByRole('tab')).toHaveLength(7);expect(screen.queryByRole('tab',{name:'Банк'})).toBeNull();});

  it('opens one category and hides the main shop tabs', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=stick');

    expect(await screen.findByRole('heading', { name: 'Клюшки' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Разделы магазина' })).toBeNull();
    expect(await screen.findByText('Бронзовая клюшка')).toBeInTheDocument();
    expect(screen.queryByText('Серебряные коньки')).toBeNull();
  });

  it('returns directly to the map from a department',async()=>{mockInventoryFetch(inventoryWithItems);renderInventory('/inventory?category=stick');await screen.findByRole('heading',{name:'Клюшки'});fireEvent.click(screen.getByRole('button',{name:'Назад'}));expect(screen.getByText('sections screen')).toBeInTheDocument();});

  it('reconciles both scene and department when browser navigation changes the URL',async()=>{mockInventoryFetch(inventoryWithItems);window.history.replaceState(null,'','/inventory?tab=bank');const client=new QueryClient({defaultOptions:{queries:{retry:false}}});render(<QueryClientProvider client={client}><BrowserRouter><InventoryScreen/></BrowserRouter></QueryClientProvider>);expect(screen.getByRole('tab',{name:'Банк'})).toHaveAttribute('aria-selected','true');act(()=>{window.history.pushState(null,'','/inventory?category=skates');window.dispatchEvent(new PopStateEvent('popstate'));});expect(await screen.findByRole('heading',{name:'Коньки'})).toBeInTheDocument();expect(screen.getByRole('tab',{name:'Коньки'})).toHaveAttribute('aria-selected','true');});

  it('falls back to sticks for an invalid department link',async()=>{mockInventoryFetch(inventoryWithItems);renderInventory('/inventory?category=invalid');expect(await screen.findByRole('heading',{name:'Клюшки'})).toBeInTheDocument();expect(screen.getByRole('tab',{name:'Клюшки'})).toHaveAttribute('aria-selected','true');});

  it('shows only one shop card per equipment rarity', async () => {
    const duplicatedInventory: InventoryState = {
      ...inventoryWithItems,
      items: {
        ...inventoryWithItems.items,
        stick: [
          inventoryWithItems.items.stick[0]!,
          {
            ...inventoryWithItems.items.stick[0]!,
            id: 'stick-bronze-duplicate',
          },
        ],
      },
    };
    mockInventoryFetch(duplicatedInventory);

    renderInventory('/inventory?category=stick');

    expect(
      await screen.findByRole('button', { name: /Подробнее о Бронзовая клюшка/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Подробнее о Бронзовая клюшка/i })).toHaveLength(
      1,
    );
  });

  it('does not claim payment success when the owner status cannot be checked', async () => {
    sessionStorage.setItem('hockey.bank.paymentId', '00000000-0000-4000-8000-000000000099');
    mockInventoryFetch(inventoryWithItems, inventoryWithItems, 'error');
    renderInventory('/inventory?payment=return');

    expect(await screen.findByText(/Не удалось проверить статус оплаты/)).toBeInTheDocument();
    expect(screen.queryByText('Оплата подтверждена')).toBeNull();
  });

  it('shows the three recovery kits with their agreed durations and prices', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=recovery');

    const recovery = await screen.findByRole('region', { name: 'Восстановление' });
    expect(within(recovery).getByText('Малый набор для восстановления')).toBeInTheDocument();
    expect(within(recovery).getByText('Набор для восстановления')).toBeInTheDocument();
    expect(within(recovery).getByText('Большой набор для восстановления')).toBeInTheDocument();
    expect(within(recovery).getByText('Снимает 15 минут')).toBeInTheDocument();
    expect(within(recovery).getByText('Снимает 30 минут')).toBeInTheDocument();
    expect(within(recovery).getByText('Снимает 1 час')).toBeInTheDocument();
    expect(within(recovery).getByLabelText('600 монет или 24 звёзд')).toBeInTheDocument();
    expect(within(recovery).getAllByLabelText(/1.000 монет/)).not.toHaveLength(0);
    expect(within(recovery).getAllByLabelText(/1.800 монет/)).not.toHaveLength(0);
  });

  it('reserves two product description lines in shop cards', async () => {
    mockInventoryFetch(inventoryWithItems);

    renderInventory('/inventory?category=stick');

    expect(await screen.findByText('5 бросков')).toHaveStyle({ minHeight: '2.4em' });
  });

  it('shows seven progressively better bank packages with highlighted offers', async () => {
    mockInventoryFetch(inventoryWithItems);

    renderInventory('/inventory?tab=bank');

    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));

    await screen.findByText('Стартовый набор');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/bank/packages', expect.anything());

    expect(screen.getByText('Стартовый набор')).toBeInTheDocument();
    expect(screen.getByText('Малый запас')).toBeInTheDocument();
    expect(screen.getByText('Игровой запас')).toBeInTheDocument();
    expect(screen.getByText('Большой запас')).toBeInTheDocument();
    expect(screen.getByText('Клубный банк')).toBeInTheDocument();
    expect(screen.getByText('Премиальный банк')).toBeInTheDocument();
    expect(screen.getByText('Максимальный банк')).toBeInTheDocument();
    expect(screen.getByText('7 450 монет')).toBeInTheDocument();
    expect(screen.getByText('16 000 монет')).toBeInTheDocument();
    expect(screen.getByText('40 000 монет')).toBeInTheDocument();
    expect(screen.getByText('90 000 монет')).toBeInTheDocument();
    expect(screen.getByText('190 000 монет')).toBeInTheDocument();
    expect(screen.getByText('325 000 монет')).toBeInTheDocument();
    expect(screen.getByText('700 000 монет')).toBeInTheDocument();
    expect(screen.getByText('Выгода 7%')).toBeInTheDocument();
    expect(screen.getByText('Выгода 14%')).toBeInTheDocument();
    expect(screen.getByText('Выгода 21%')).toBeInTheDocument();
    expect(screen.getByText('Выгода 27%')).toBeInTheDocument();
    expect(screen.getByText('Выгода 30%')).toBeInTheDocument();
    expect(screen.getByText('Выгода 40%')).toBeInTheDocument();
    expect(screen.getByText('Хит')).toBeInTheDocument();
    expect(screen.getByText('Топ')).toBeInTheDocument();
    expect(screen.getByText('Премиум')).toBeInTheDocument();
    expect(screen.getByText('Максимальная выгода')).toBeInTheDocument();
    expect(screen.getByLabelText('Купить 700 000 монет за 9 990 ₽')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(7);
  });

  it('creates one payment for the selected API package', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?tab=bank');

    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    const buy = await screen.findByRole('button', { name: /Купить.*40.*000.*699/ });
    expect(buy).toBeEnabled();
    fireEvent.click(buy);
    fireEvent.click(buy);

    expect(
      await screen.findByRole('dialog', { name: 'Введите почту для получения чека' }),
    ).toBeInTheDocument();
    expect(paymentCalls()).toHaveLength(0);
    fireEvent.change(screen.getByRole('textbox', { name: 'Электронная почта' }), {
      target: { value: 'buyer@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Перейти к оплате' }));

    await screen.findByRole('button', { name: /Купить.*40.*000.*699/ });
    const requests = paymentCalls();
    expect(requests).toHaveLength(1);
    expect(JSON.parse(String(requests[0]?.[1]?.body))).toEqual({
      packageId: coinPackages[2].id,
      attemptId: expect.any(String),
      receiptEmail: 'buyer@example.com',
    });
  });

  it('uses the standard close action and one CTA in the receipt email modal', async () => {
    renderInventory('/inventory?tab=bank');
    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));

    const dialog = await screen.findByRole('dialog', {
      name: 'Введите почту для получения чека',
    });
    const heading = within(dialog).getByRole('heading');
    expect(heading).toContainHTML('<br>');
    expect(heading).toHaveTextContent('Введите почту дляполучения чека');
    expect(within(dialog).queryByText('Получение чека')).not.toBeInTheDocument();
    expect(dialog.querySelector('.modal-copy')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Отмена' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Электронная почта')).toHaveClass('section-label');
    const summary = within(dialog).getByLabelText('40 000 монет за 699 рублей');
    expect(summary).toHaveClass('receipt-payment-summary');
    expect(summary.querySelector('.lucide-circle-dollar-sign')).not.toBeNull();
    expect(summary.querySelector('.lucide-russian-ruble')).toBeNull();
    expect(within(summary).getByLabelText('40 000 монет')).toBeInTheDocument();
    expect(within(summary).getByText('·')).toBeInTheDocument();
    expect(within(summary).getByText('699 ₽')).toBeInTheDocument();
    expect(within(summary).queryByText('за')).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Перейти к оплате' }).parentElement,
    ).toHaveClass('receipt-payment-actions');
    expect(within(dialog).getByRole('button', { name: 'Перейти к оплате' })).toHaveClass(
      'btn',
      'btn--cta',
    );

    const email = await screen.findByRole('textbox', { name: 'Электронная почта' });
    fireEvent.change(email, { target: { value: 'wrong-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Перейти к оплате' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Введите корректный email');
    expect(paymentCalls()).toHaveLength(0);

    const closeButton = within(dialog).getByRole('button', { name: 'Закрыть' });
    expect(closeButton.closest('.modal-header')).not.toBeNull();
    fireEvent.click(closeButton);
    expect(screen.queryByText('Введите почту для получения чека')).not.toBeInTheDocument();
    expect(paymentCalls()).toHaveLength(0);
  });

  it('prefills the last receipt email and lets the user replace it', async () => {
    mockInventoryFetch(inventoryWithItems, inventoryWithItems, 'pending', null, 'last@example.com');
    renderInventory('/inventory?tab=bank');
    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));

    const email = await screen.findByRole('textbox', { name: 'Электронная почта' });
    await waitFor(() => expect(email).toHaveValue('last@example.com'));
    fireEvent.change(email, { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Перейти к оплате' }));

    await waitFor(() => expect(paymentCalls()).toHaveLength(1));
    expect(JSON.parse(String(paymentCalls()[0]?.[1]?.body))).toMatchObject({
      receiptEmail: 'new@example.com',
    });
  });

  it('redirects to a valid HTTPS payment confirmation URL', () => {
    const assign = vi.fn();

    expect(redirectToPaymentConfirmation('https://yoomoney.ru/checkout/confirmed', assign)).toBe(
      true,
    );
    expect(assign).toHaveBeenCalledWith('https://yoomoney.ru/checkout/confirmed');
  });

  it.each([
    'network',
    'payment_provider_unavailable',
    'payment_attempt_expired',
    'payment_provider_conflict',
  ])(
    'retains an unresolved attempt after %s across retry and reload, then replaces it only after paid',
    async (failure) => {
      const requests: Array<{ packageId: string; attemptId: string }> = [];
      const fallback = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith('/api/bank/payments') && init?.method === 'POST') {
          requests.push(JSON.parse(String(init.body)));
          if (requests.length < 3) {
            if (failure === 'network') throw new TypeError('Failed to fetch');
            return new Response(JSON.stringify({ error: { code: failure } }), {
              status: failure === 'payment_provider_unavailable' ? 502 : 409,
            });
          }
          return new Response(
            JSON.stringify({
              paymentId: '00000000-0000-4000-8000-000000000099',
              status: 'paid',
              confirmationUrl: null,
            }),
          );
        }
        return fallback(input, init);
      });
      let view = renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Купить.*40.*000.*699/ })).toBeEnabled(),
      );
      fireEvent.click(screen.getByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]).toEqual(requests[0]);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Купить.*40.*000.*699/ })).toBeEnabled(),
      );
      view.unmount();
      view = renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await waitFor(() => expect(requests).toHaveLength(3));
      expect(requests[2]).toEqual(requests[0]);
      await screen.findByText(/Оплата подтверждена/);
      fireEvent.click(screen.getByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await waitFor(() => expect(requests).toHaveLength(4));
      expect(requests[3]?.attemptId).not.toBe(requests[0]?.attemptId);
      view.unmount();
    },
  );

  it('scopes unresolved attempts to both buyer and package across account switches', async () => {
    const requests: Array<{ packageId: string; attemptId: string }> = [];
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/bank/payments') && init?.method === 'POST') {
        requests.push(JSON.parse(String(init.body)));
        throw new TypeError('Failed to fetch');
      }
      return fallback(input, init);
    });
    for (const [buyer, packageName] of [
      ['buyer-one', /Купить.*40.*000.*699/],
      ['buyer-one', /Купить.*16.*000.*299/],
      ['buyer-two', /Купить.*40.*000.*699/],
      ['buyer-one', /Купить.*40.*000.*699/],
    ] as const) {
      useAuthStore.getState().updateUser({ id: buyer });
      const view = renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      fireEvent.click(await screen.findByRole('button', { name: packageName }));
      confirmReceiptEmail();
      await waitFor(() => expect(screen.getByRole('button', { name: packageName })).toBeEnabled());
      view.unmount();
    }
    expect(requests).toHaveLength(4);
    expect(new Set(requests.slice(0, 3).map((request) => request.attemptId)).size).toBe(3);
    expect(requests[3]).toEqual(requests[0]);
  });

  it('fails closed before sending a payment when persistent attempt storage is unavailable', async () => {
    renderInventory('/inventory?tab=bank');
    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    const buy = await screen.findByRole('button', { name: /Купить.*40.*000.*699/ });
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });
    fireEvent.click(buy);
    confirmReceiptEmail();
    await screen.findByText(/Не удалось сохранить попытку оплаты/);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(
          ([input, init]) =>
            String(input).endsWith('/api/bank/payments') && init?.method === 'POST',
        ),
    ).toHaveLength(0);
  });

  it('does not overwrite corrupt unresolved attempt data with a new payment', async () => {
    const key = `hockey.bank.attempt.buyer-one.${coinPackages[2].id}`;
    localStorage.setItem(key, '{broken attempt');
    renderInventory('/inventory?tab=bank');
    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
    confirmReceiptEmail();
    await screen.findByText(/Не удалось сохранить попытку оплаты/);
    expect(localStorage.getItem(key)).toBe('{broken attempt');
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(
          ([input, init]) =>
            String(input).endsWith('/api/bank/payments') && init?.method === 'POST',
        ),
    ).toHaveLength(0);
  });

  it.each([
    [
      'missing status',
      { paymentId: '00000000-0000-4000-8000-000000000099', confirmationUrl: null },
    ],
    ['missing payment ID', { status: 'paid', confirmationUrl: null }],
  ])(
    'does not treat a successful response with %s as proof that a payment is terminal',
    async (_case, response) => {
      const requests: Array<{ packageId: string; attemptId: string }> = [];
      const fallback = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith('/api/bank/payments') && init?.method === 'POST') {
          requests.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify(response));
        }
        return fallback(input, init);
      });
      renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      const buy = await screen.findByRole('button', { name: /Купить.*40.*000.*699/ });
      fireEvent.click(buy);
      confirmReceiptEmail();
      await waitFor(() => expect(buy).toBeEnabled());
      fireEvent.click(buy);
      confirmReceiptEmail();
      await waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]).toEqual(requests[0]);
    },
  );

  it('styles an active bank action normally and only dims the action while disabled', async () => {
    const style = document.createElement('style');
    style.textContent = designSystemCss;
    document.head.append(style);
    try {
      renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      const buy = await screen.findByRole('button', { name: /Купить.*40.*000.*699/ });
      expect(getComputedStyle(buy).cursor).toBe('pointer');
      expect(Number(getComputedStyle(buy).opacity || 1)).toBe(1);
      fireEvent.click(buy);
      confirmReceiptEmail();
      expect(buy).toBeDisabled();
      expect(getComputedStyle(buy).cursor).toBe('not-allowed');
      expect(getComputedStyle(buy).opacity).toBe('0.5');
      await waitFor(() => expect(buy).toBeEnabled());
    } finally {
      style.remove();
    }
  });

  it.each(['javascript:alert(1)', 'http://yoomoney.ru/checkout', 'not a URL'])(
    'rejects an unsafe payment confirmation URL: %s',
    (confirmationUrl) => {
      const assign = vi.fn();

      expect(redirectToPaymentConfirmation(confirmationUrl, assign)).toBe(false);
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it('shows a payment error instead of navigating to an unsafe confirmation URL', async () => {
    mockInventoryFetch(inventoryWithItems, inventoryWithItems, 'pending', 'javascript:alert(1)');
    renderInventory('/inventory?tab=bank');

    fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
    fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
    confirmReceiptEmail();

    expect(await screen.findByText(/Не удалось перейти к оплате/)).toBeInTheDocument();
    expect(sessionStorage.getItem('hockey.bank.paymentId')).toBeNull();
  });

  it.each(['paid', 'canceled'] as const)(
    'starts a new attempt only after the returned payment is %s',
    async (status) => {
      const requests: Array<{ packageId: string; attemptId: string }> = [];
      mockInventoryFetch(inventoryWithItems, inventoryWithItems, status);
      const fallback = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith('/api/bank/payments') && init?.method === 'POST') {
          requests.push(JSON.parse(String(init.body)));
        }
        return fallback(input, init);
      });
      const view = renderInventory('/inventory?tab=bank');
      fireEvent.click(await screen.findByRole('tab', { name: 'Банк' }));
      fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await screen.findByText(/Не удалось перейти к оплате/);
      view.unmount();
      sessionStorage.setItem('hockey.bank.paymentId', '00000000-0000-4000-8000-000000000099');
      renderInventory('/inventory?payment=return');
      await screen.findByText(status === 'paid' ? /Оплата подтверждена/ : /Оплата отменена/);
      fireEvent.click(await screen.findByRole('button', { name: /Купить.*40.*000.*699/ }));
      confirmReceiptEmail();
      await waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]?.attemptId).not.toBe(requests[0]?.attemptId);
    },
  );

  it.each([
    ['pending', 'Платёж ожидает подтверждения', false],
    ['paid', 'Оплата подтверждена', true],
    ['canceled', 'Оплата отменена', true],
  ] as const)(
    'checks the owner payment status after a returned %s payment',
    async (status, copy, isTerminal) => {
      useCosmeticsStore.setState({ ownerId: 'buyer-one', fetchedAt: 100 });
      sessionStorage.setItem('hockey.bank.paymentId', '00000000-0000-4000-8000-000000000099');
      mockInventoryFetch(inventoryWithItems, inventoryWithItems, status);
      renderInventory('/inventory?payment=return');

      expect(window.sessionStorage.getItem('hockey.bank.paymentId')).toBe(
        '00000000-0000-4000-8000-000000000099',
      );
      expect(await screen.findByText('Проверяем статус оплаты…')).toBeInTheDocument();
      expect(await screen.findByText(new RegExp(copy))).toBeInTheDocument();
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/bank/payments/00000000-0000-4000-8000-000000000099',
        expect.anything(),
      );
      expect(sessionStorage.getItem('hockey.bank.paymentId')).toBe(
        isTerminal ? null : '00000000-0000-4000-8000-000000000099',
      );
      expect(useCosmeticsStore.getState().fetchedAt).toBe(isTerminal ? null : 100);
      if (isTerminal) {
        await waitFor(() => {
          expect(screen.getByTestId('location-search')).toHaveTextContent('?tab=bank');
        });
      } else {
        expect(screen.getByTestId('location-search')).toHaveTextContent('?payment=return');
      }
    },
  );

  it('keeps polling a pending returned payment without clearing its return marker', async () => {
    vi.useFakeTimers();
    try {
      sessionStorage.setItem('hockey.bank.paymentId', '00000000-0000-4000-8000-000000000099');
      mockInventoryFetch(inventoryWithItems, inventoryWithItems, 'pending');
      renderInventory('/inventory?payment=return');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(
        screen.getByText('Платёж ожидает подтверждения. Монеты будут зачислены после оплаты.'),
      ).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });

      const statusCalls = vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) =>
          String(input).endsWith('/api/bank/payments/00000000-0000-4000-8000-000000000099'),
        );
      expect(statusCalls).toHaveLength(2);
      expect(sessionStorage.getItem('hockey.bank.paymentId')).toBe(
        '00000000-0000-4000-8000-000000000099',
      );
      expect(screen.getByTestId('location-search')).toHaveTextContent('?payment=return');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows transaction history with currency icons and filters', async () => {
    mockInventoryFetch(inventoryWithItems);

    renderInventory('/inventory?tab=bank');

    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.some(([input]) => String(input).includes('/api/inventory/transactions')),
    ).toBe(false);

    fireEvent.click(await screen.findByRole('tab', { name: 'История' }));

    const filters = await screen.findByRole('tablist', { name: 'Фильтр истории' });
    expect(filters).toHaveClass('segmented-tabs');
    expect(screen.getByRole('tab', { name: 'Все', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Начисления' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Списания' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Рубли' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: '27 мая' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Операции за 27 мая' })).toBeInTheDocument();
    expect(screen.getByText('Недельная награда')).toBeInTheDocument();
    expect(screen.getByText('Бронзовая клюшка')).toBeInTheDocument();
    expect(screen.getByText('Игровой запас')).toBeInTheDocument();
    expect(screen.getByLabelText('Начисление монет: 100')).toHaveStyle({
      color: 'var(--reward-coin)',
    });
    expect(screen.getByLabelText('Начисление звёзд: 2')).toHaveStyle({
      color: 'var(--reward-star)',
    });
    const experienceCredit = screen.getByLabelText('Начисление опыта: 10');
    expect(experienceCredit).toHaveStyle({
      color: 'var(--reward-experience)',
    });
    expect(experienceCredit.querySelector('svg')).toHaveClass('lucide-trending-up');
    expect(screen.getByLabelText('Списание монет: 120')).toHaveStyle({
      color: 'var(--red-deep)',
    });
    expect(screen.getByLabelText('Списание рублей: 299 ₽')).toHaveStyle({
      color: 'var(--red-deep)',
    });
    expect(screen.getByText(/банк · Оплачено/)).toBeInTheDocument();
    expect(screen.getByText(/товар · 5 бросков/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Начисления' }));
    expect(await screen.findByText('Недельная награда')).toBeInTheDocument();
    expect(screen.queryByText('Бронзовая клюшка')).not.toBeInTheDocument();
    expect(screen.queryByText('Игровой запас')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Рубли' }));
    expect(await screen.findByText('Игровой запас')).toBeInTheDocument();
    expect(screen.queryByText('Недельная награда')).not.toBeInTheDocument();
  });

  it('loads transaction history in pages of twenty', async () => {
    const transactions = Array.from({ length: 21 }, (_, index) => ({
      id: `reward-${index + 1}`,
      title: `Награда ${index + 1}`,
      subtitle: '06.09, 18:42 · достижение',
      category: 'reward' as const,
      flow: 'credit' as const,
      amounts: [{ currency: 'coin' as const, value: index + 1 }],
      createdAt: new Date(Date.UTC(2026, 8, 6, 15, 42, 21 - index)).toISOString(),
    }));
    mockInventoryFetch({ ...inventoryWithItems, transactionHistory: transactions });

    renderInventory('/inventory?tab=bank');
    fireEvent.click(await screen.findByRole('tab', { name: 'История' }));

    expect(await screen.findByText('Награда 20')).toBeInTheDocument();
    expect(screen.queryByText('Награда 21')).toBeNull();
    const loadMore = screen.getByRole('button', { name: 'Загрузить ещё' });
    fireEvent.click(loadMore);

    expect(await screen.findByText('Награда 21')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Загрузить ещё' })).toBeNull();
  });

  it('shows an unboxed empty state for a filtered transaction history', async () => {
    mockInventoryFetch({
      ...inventoryWithItems,
      purchaseHistory: [],
      bankHistory: [],
      transactionHistory: [],
    });

    renderInventory('/inventory?tab=bank');

    fireEvent.click(await screen.findByRole('tab', { name: 'История' }));
    const empty = await screen.findByText('Операций пока нет.');
    expect(empty.closest('.glass')).toBeNull();
  });

  it('keeps a deep-linked empty category distinct from an entirely empty shop', async () => {
    renderInventory('/inventory?category=recovery');

    expect(await screen.findByText('В разделе пока нет товаров')).toBeInTheDocument();
    expect(screen.queryByText('Товары скоро появятся')).toBeNull();
  });

  it('opens item details and keeps parameters out of the card', async () => {
    mockInventoryFetch(inventoryWithItems);

    renderInventory('/inventory?category=stick');

    expect(
      await screen.findByRole('button', { name: /Подробнее о Бронзовая клюшка/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Бросок +24')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Подробнее о Бронзовая клюшка/i }));

    const dialog = screen.getByRole('dialog', { name: 'Бронзовая клюшка' });
    expect(within(dialog).getByLabelText('120 монет или 5 звёзд')).toBeInTheDocument();
    expect(within(dialog).getByText('5 бросков')).toBeInTheDocument();
    expect(within(dialog).getByText('Надёжная клюшка для первых дуэлей.')).toBeInTheDocument();
    expect(within(dialog).queryByText('5 периодов')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Купить' })).toBeEnabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Бронзовая клюшка' })).not.toBeInTheDocument();
  });

  it('shows both purchase currencies inline with an outlined coin and filled star', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=stick');

    const card = await screen.findByRole('button', { name: 'Открыть Бронзовая клюшка' });
    const cardPrice = within(card).getByLabelText('120 монет или 5 звёзд');
    expect(within(cardPrice).getByText('или')).toBeInTheDocument();
    expect(cardPrice.querySelectorAll('svg[fill="currentColor"]')).toHaveLength(1);
    const cardCoin = cardPrice.querySelector('svg');
    expect(cardCoin).toHaveAttribute('stroke', 'currentColor');
    expect(cardCoin).toHaveAttribute('fill', 'none');

    fireEvent.click(card);
    const dialog = screen.getByRole('dialog', { name: 'Бронзовая клюшка' });
    const detailPrice = within(dialog).getByLabelText('120 монет или 5 звёзд');
    expect(within(dialog).getByText('Цена')).toBeInTheDocument();
    expect(within(dialog).queryByText('Бонусная цена')).not.toBeInTheDocument();
    expect(within(detailPrice).getByText('или')).toBeInTheDocument();
    expect(detailPrice.querySelectorAll('svg[fill="currentColor"]')).toHaveLength(1);
    const detailCoin = detailPrice.querySelector('svg');
    expect(detailCoin).toHaveAttribute('stroke', 'currentColor');
    expect(detailCoin).toHaveAttribute('fill', 'none');
  });

  it('confirms a purchase with a header close control and two matching currency actions', async () => {
    mockInventoryFetch(inventoryWithItems);
    renderInventory('/inventory?category=stick');
    fireEvent.click(await screen.findByRole('button', { name: 'Купить Бронзовая клюшка за 120 монет' }));

    const dialog = screen.getByRole('dialog', { name: 'Купить клюшку «Бронзовая клюшка»?' });
    expect(within(dialog).getByText('В инвентарь добавится 5 бросков.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Цена:/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Закрыть' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Отмена' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Купить за 120 монет' })).toHaveClass('btn--cta');
    expect(within(dialog).getByRole('button', { name: 'Купить за 5 звёзд' })).toHaveClass('btn--cta');
  });

  it('names skates in the purchase confirmation and quotes the product title', async () => {
    mockInventoryFetch({
      ...inventoryWithItems,
      balances: { ...inventoryWithItems.balances, tokens: 2000 },
    });
    renderInventory('/inventory?category=skates');

    fireEvent.click(await screen.findByRole('button', { name: 'Купить Серебряные коньки за 1 500 монет' }));
    expect(screen.getByRole('dialog', { name: 'Купить коньки «Серебряные коньки»?' })).toBeInTheDocument();
  });

  it('disables purchase when tokens are not enough', async () => {
    mockInventoryFetch(inventoryWithItems);

    renderInventory('/inventory?category=skates');

    expect(await screen.findByText('Серебряные коньки')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Не хватает монет на Серебряные коньки' }),
    ).toBeDisabled();
  });

  it('confirms purchase before spending tokens', async () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: vibrate });
    const inventoryWithInstanceItem: InventoryState = {
      ...inventoryWithItems,
      equipped: { ...inventoryWithItems.equipped, stickItemId: 'instance-stick-bronze' },
      items: {
        ...inventoryWithItems.items,
        stick: [
          {
            ...inventoryWithItems.items.stick[0]!,
            id: 'instance-stick-bronze',
            itemId: 'stick-bronze',
            instanceId: 'instance-stick-bronze',
          },
        ],
      },
    };
    const purchasedInventory: InventoryState = {
      ...inventoryWithInstanceItem,
      balances: { ...inventoryWithInstanceItem.balances, tokens: 880 },
      items: {
        ...inventoryWithInstanceItem.items,
        stick: [{ ...inventoryWithInstanceItem.items.stick[0]!, chargesAvailable: 8 }],
      },
    };
    mockInventoryFetch(inventoryWithInstanceItem, purchasedInventory);

    renderInventory('/inventory?category=stick');

    expect(
      await screen.findByRole('button', { name: 'Купить Бронзовая клюшка за 120 монет' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Купить Бронзовая клюшка за 120 монет' }));

    const confirm = screen.getByRole('dialog', { name: 'Купить клюшку «Бронзовая клюшка»?' });
    expect(document.body.firstElementChild).toHaveAttribute('inert');
    expect(
      within(confirm).getByText('В инвентарь добавится 5 бросков.'),
    ).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Купить за 120 монет' }));

    expect(await screen.findByLabelText('Монеты: 880')).toBeInTheDocument();
    expect(await screen.findByText('Бронзовая клюшка добавлена')).toBeInTheDocument();
    expect(screen.getByText('+5 бросков в инвентарь')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveClass('inventory-purchase-toast');
    expect(screen.getByRole('img', { name: 'Бронзовая клюшка' })).toHaveAttribute(
      'src',
      cosmeticArtworkUrl('/locker-room/v1/sticks/bronze.webp'),
    );
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/inventory/items/stick-bronze/purchase',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(vibrate).toHaveBeenCalledWith([10, 35, 15]);
  });

  it('shows career shop goalie gear with a quoted purchase and no balance in details', async () => {
    const offer = {
      id: 'stick-bronze',
      kind: 'goalie_protection' as const,
      rarity: 'common' as const,
      catalogVersion: 1,
      starPrice: 8,
      currencyPrice: 6000,
      resourceUnit: 'shot' as const,
      chargesPerPurchase: 2400,
      title: 'Защита вратаря',
      description: 'Щитки и ловушка',
      imageUrl: null,
    };
    mockInventoryFetch({
      ...inventoryWithItems,
      balances: { tokens: 6000, stars: 8 },
      careerCatalog: [offer],
    });
    renderInventory();
    fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
    const card = await screen.findByRole('button', { name: 'Подробнее о Защита вратаря' });
    const art = cosmeticArtworkUrl('/locker-room/career/gear/protection/bronze.webp');
    expect(card.querySelector('img')).toHaveAttribute('src', art);
    expect(card.querySelector('[data-tier=bronze]')).toBeInTheDocument();
    expect(card.querySelector('[data-part=glove]')).toHaveAttribute('src',
      cosmeticArtworkUrl('/locker-room/career/gear/amber/glove.webp'));
    fireEvent.click(card);
    const details = within(await screen.findByRole('dialog', { name: offer.title }));
    await waitFor(() => expect(details.getByText('Щитки и ловушка')).toBeVisible());
    expect(screen.getByRole('dialog', { name: offer.title }).querySelector('img')).toHaveAttribute('src', art);
    expect(details.getByText(/2.400 бросков/)).toBeVisible();
    expect(details.queryByLabelText(/^Монеты:/)).toBeNull();
    fireEvent.click(details.getByRole('button', { name: 'Купить' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Купить за 8 звёзд' }));
    await waitFor(() =>
      expect(
        vi
          .mocked(globalThis.fetch)
          .mock.calls.some(
            ([url, init]) =>
              String(url).endsWith('/purchase') &&
              JSON.parse(String(init?.body)).catalog_version === 1,
          ),
      ).toBe(true),
    );
  });

  it('offers a full star purchase when coins are insufficient and sends the server quote', async () => {
    const inventory: InventoryState = {
      ...inventoryWithItems,
      balances: { ...inventoryWithItems.balances, tokens: 0, stars: 5 },
      items: {
        ...inventoryWithItems.items,
        stick: [{ ...inventoryWithItems.items.stick[0]!, starPrice: 5 }],
      },
    };
    mockInventoryFetch(inventory, {
      ...inventory,
      balances: { ...inventory.balances, stars: 0 },
    });
    renderInventory('/inventory?category=stick');
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать способ покупки Бронзовая клюшка' }));
    const dialog = screen.getByRole('dialog', { name: 'Купить клюшку «Бронзовая клюшка»?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Купить за 5 звёзд' }));
    await waitFor(() => {
      const call = vi.mocked(globalThis.fetch).mock.calls.find(([url, init]) =>
        String(url).endsWith('/api/inventory/items/stick-bronze/purchase') && init?.method === 'POST');
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        currency: 'stars', expected_price_stars: 5, idempotency_key: expect.any(String),
      });
    });
  });
});

describe('parseShopCategory', () => {
  it.each(['stick', 'skates', 'nutrition', 'recovery'] as const)(
    'accepts the %s shop category',
    (category) => expect(parseShopCategory(category)).toBe(category),
  );

  it.each([null, '', 'bank', 'unknown'])('rejects invalid shop category %s', (category) =>
    expect(parseShopCategory(category)).toBeNull(),
  );
});

it('opens the bank tab directly from the city bank link', async () => {
  renderInventory('/inventory?tab=bank');
  await waitFor(() => expect(screen.getByRole('tab', {name:'Банк'})).toHaveAttribute('aria-selected','true'));
});
