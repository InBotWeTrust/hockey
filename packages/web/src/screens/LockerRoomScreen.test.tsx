import { fetchCosmetics } from '../api/cosmetics.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import { useAuthStore } from '../auth/authStore.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { classicTeam } from '@hockey/game-core';
import { ProfileStatsScreen } from './ProfileDestinationScreens';
import { LockerRoomScreen } from './LockerRoomScreen.js';
import { apiFetch } from '../api/apiFetch.js';
import { fetchMyInventory, recoverAthlete, patchEquipment, type InventoryState } from '../api/inventory.js';
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
vi.mock('../api/cosmetics.js',()=>({fetchCosmetics:vi.fn(),selectCosmetic:vi.fn()}));
vi.mock('../api/inventory.js', () => ({ fetchMyInventory: vi.fn(), recoverAthlete: vi.fn(), patchEquipment: vi.fn() }));
function mount(path = '/locker-room') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/locker-room" element={<LockerRoomScreen />} />
          <Route path="/profile/stats" element={<ProfileStatsScreen />} />
          <Route path="/sections" element={<p>Карта</p>} />
          <Route path="/inventory" element={<p>Магазин</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  useCosmeticsStore.getState().clear();
  vi.mocked(fetchCosmetics).mockResolvedValue({products:[],selectedUniformId:null,selectedArenaId:null,balances:{coins:0,stars:0},amateur:true});
  useAuthStore.getState().setSession({accessToken:'test',refreshToken:'test',user:{id:'locker-owner',displayName:'Игрок'}});
  sessionStorage.clear();
  vi.mocked(apiFetch).mockResolvedValue({ competitionLevel: 'beginner' });
  vi.mocked(fetchMyInventory).mockResolvedValue({
    balances: { tokens: 0, stars: 0, experience: 0 },
    equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
    items: { stick: [], skates: [], nutrition: [], recovery: [] },
  });
});
it('opens selectors from cabinet objects and six dock icons without inventory cards', async () => {
  mount();
  await screen.findByRole('button', { name: 'Выбрать форму' });
  expect(screen.queryByRole('group', { name: 'Вариант шкафчика' })).toBeNull();
  await waitFor(() => expect(useCosmeticsStore.getState().data).not.toBeNull());
  expect(screen.getAllByRole('tab')).toHaveLength(6);
  expect(screen.queryByRole('button', { name: 'Форма: Исходная форма' })).toBeNull();
  for (const [tab, dialog] of [
    ['Форма', 'Выбор формы'], ['Клюшки', 'Клюшка'], ['Коньки', 'Коньки'],
    ['Питание', 'Питание'], ['Восстановление', 'Наборы для восстановления'],
    ['Площадка', 'Домашняя площадка'],
  ] as const) {
    fireEvent.click(screen.getByRole('tab', { name: tab }));
    expect(await screen.findByRole('dialog', { name: dialog })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать форму' }));
  expect(await screen.findByRole('dialog', { name: 'Выбор формы' })).toBeInTheDocument();
});

it.each([
  ['beginner', 'beginner'],
  ['amateur', 'amateur'],
  ['professional', 'detailed'],
])('uses one %s cabinet scene and six equipment shortcuts', async (level) => {
  vi.mocked(apiFetch).mockResolvedValue({ competitionLevel: level });
  mount();
  await screen.findByRole('button', { name: 'Выбрать клюшку' });
  expect(document.querySelector('.locker-room-scene .section-scene__panorama img')).toBeNull();
  expect(screen.getByAltText(`${level === 'beginner' ? 'Дворовая' : level === 'amateur' ? 'Любительская' : 'Профи'} раздевалка`)).toHaveAttribute('src', cosmeticArtworkUrl(`/locker-room/v1/${level}.webp`));
  expect(screen.getAllByRole('tab')).toHaveLength(6);
  expect(screen.getByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
  const exit = screen.getByRole('link', { name: 'На карту' });
  expect(
    exit.compareDocumentPosition(screen.getByRole('tab', { name: 'Форма' })) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Форма' }), { key: 'ArrowRight' });
  expect(screen.getAllByRole('tab')).toHaveLength(6);
  fireEvent.click(exit);
  expect(screen.getByText('Карта')).toBeVisible();
});
it('keeps exit during loading and lets profile loading retry without mounting equipment', async () => {
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('offline'));
  mount();
  expect(screen.getByRole('link', { name: 'На карту' })).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить раздевалку');
  expect(fetchMyInventory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByRole('button', { name: 'Выбрать клюшку' });
});
it('opens the recovery stock modal and keeps access to the shop', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Открыть восстановление' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Наборов восстановления пока нет');
  fireEvent.click(screen.getByRole('button', { name: 'В магазин' }));
  await waitFor(() => expect(screen.getByText('Магазин')).toBeVisible());
});

it('loads the shared compact account summary instead of the full profile', async () => {
  mount();
  await screen.findByRole('button', { name: 'Выбрать клюшку' });
  expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url === '/me?summary=true&countersOnly=true')).toBe(true);
  expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url === '/me')).toBe(false);
});

it('describes all six cabinet objects with their stock including base equipment and empty supplies', async () => {
  mount();
  await waitFor(() => {
    for (const [name, description] of [
      ['Выбрать форму', 'Комплектов формы: 1'],
      ['Выбрать клюшку', 'Клюшек: 1'],
      ['Выбрать коньки', 'Пар коньков: 1'],
      ['Выбрать питание', 'Банок питания: 0'],
      ['Открыть восстановление', 'Применений восстановления: 0'],
      ['Выбрать площадку', 'Площадок: 1'],
    ] as const) {
      expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(description);
    }
  });
});

it('does not open equipment after dragging across an object, but keeps normal taps working', async () => {
  mount();
  const target=await screen.findByRole('button',{name:'Выбрать коньки'});
  const pointer=(type:string,x:number,y:number)=>{
    const event=new Event(type,{bubbles:true});
    Object.defineProperties(event,{isPrimary:{value:true},button:{value:0},pointerId:{value:7},clientX:{value:x},clientY:{value:y},pointerType:{value:'mouse'}});
    fireEvent(target,event);
  };
  pointer('pointerdown',180,460);pointer('pointermove',80,460);pointer('pointerup',80,460);
  fireEvent.click(target,{detail:1});
  expect(screen.queryByRole('dialog')).toBeNull();
  pointer('pointerdown',180,460);pointer('pointerup',180,460);
  fireEvent.click(target,{detail:1});
  expect(await screen.findByRole('dialog',{name:'Коньки'})).toBeInTheDocument();
});

function setupCareer(goalie = true) {
  const athlete = {
    fatigue: { total: 23.6 },
    skills: [75, 80, 85].map((percent) => ({ units: 45000, form: { percent } })),
  };
  vi.mocked(apiFetch).mockImplementation(async (url) =>
    url === '/me/career'
      ? { player: athlete, goalie: goalie ? { ...athlete, fatigue: { total: 12 } } : null }
      : url === '/duel/training/keeper'
        ? { team: classicTeam({ levels:[25,25,25], forms:[75,80,85], fatigue:0 }, { levels:[25,25,25], forms:[75,80,85], fatigue:12 }, {}) }
        : url === '/me/shot-statistics' ? {shots:0, recentShots:0, rateShots:0, indexGames:0, aimShots:0}
      : { id:'locker-owner', stats:{shots:10,goals:4,accuracy:40,playStreakDays:1,bestPlayStreakDays:1}, competitionLevel: goalie ? 'amateur' : 'beginner', amateurStarterSet: true },
  );
  const inventory = {
    preferences: {replacementRules:{},nutritionFor:'both' as const},
    balances: { tokens: 0, stars: 0 },
    equipped: {
      stickItemId: null,
      skatesItemId: null,
      nutritionItemId: null,
      goalieSkatesItemId: null,
      goalieProtectionItemId: null,
    },
    goalieItems: goalie
      ? [
          {
            id: 'pads1',
            itemId: 'catalog-id',
            kind: 'goalie_protection' as const,
            title: 'Защита вратаря',
            resourceUnit: 'shot' as const,
            resourceCapacity: 2400,
            rarity: 'common' as const,
            chargesAvailable: 600,
            chargesReserved: 0,
          },
        ]
      : [],
    items: { stick: [], skates: [], nutrition: [], recovery: [] },
  };
  vi.mocked(fetchMyInventory).mockResolvedValue(inventory);
  return inventory;
}

it('shows a partial shot balance without rounding the last shot to zero', async () => {
  const data = setupCareer();
  data.goalieItems[0]!.chargesAvailable = 0.4;
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: /Щитки/ }));
  expect(await screen.findByText(/0,4 броска/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText(/уменьшает просвет между щитками/)).toBeVisible());
});

it('reports actual career wear after reloading the locker', async () => {
  const data = setupCareer();
  vi.mocked(fetchMyInventory).mockResolvedValue({
    ...data,
    lastWear: { source: 'duel', changes: [{ slot: 'stick', from: 'a', to: null, title: null }] },
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Выбрать клюшку' }));
  expect(await screen.findByText(/После дуэли.*Клубная клюшка/)).toBeInTheDocument();
});

it('saves career preferences without closing the slot or equipping an item', async () => {
  const data = setupCareer();
  vi.mocked(patchEquipment).mockResolvedValue({
    ...data,
    preferences: { replacementRules: {}, nutritionFor: 'goalie' },
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Выбрать питание' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Вратарю' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Вратарю' })).toHaveAttribute('aria-pressed', 'true'),
  );
  expect(patchEquipment).toHaveBeenCalledWith({ nutritionFor: 'goalie' });
  const rule = screen.getByRole('combobox', { name: 'Автозамена из запаса' });
  expect(rule).toHaveTextContent('Выключена');
  fireEvent.click(rule);
  expect(screen.getAllByRole('option')).toHaveLength(4);
  fireEvent.click(screen.getByRole('option', { name: 'Тот же или ниже' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  await waitFor(() =>
    expect(patchEquipment).toHaveBeenCalledWith({ replacementRules: { nutrition: 'sameOrLower' } }),
  );
});

it('opens one protection slot from three zones and keeps the selected item on the goalie', async () => {
  const inventory = setupCareer();
  vi.mocked(patchEquipment).mockResolvedValue({
    ...inventory,
    equipped: { ...inventory.equipped, goalieProtectionItemId: 'pads1' },
  });
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  expect(screen.queryByRole('button', { name: 'Выбрать площадку' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Карточка/ })).toBeNull();
  for (const zone of [/Ловушка/, /Клюшка вратаря/]) {
    fireEvent.click(screen.getByRole('button', { name: zone }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Защита вратаря' })).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
  fireEvent.click(screen.getByRole('button', { name: /Щитки/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Защита вратаря.*600/ }));
  await waitFor(() =>
    expect(patchEquipment).toHaveBeenCalledWith({ goalieProtectionItemId: 'pads1' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Щитки/ })).toHaveTextContent('25%'),
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Хоккеист' }));
  expect(screen.getByRole('button', { name: 'Выбрать площадку' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Карточка/ })).toBeNull();
});

it('keeps the goalie cabinet hidden until the personal goalie is granted', async () => {
  setupCareer(false);
  mount();
  await screen.findByRole('button', { name: 'Выбрать площадку' });
  expect(screen.queryByRole('tab', { name: 'Вратарь' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Щитки/ })).toBeNull();
});

it('opens the player profile with skill levels, individual form and shooting stats', async () => {
  setupCareer(false);
  mount('/profile/stats');
  expect(await screen.findByRole('rowheader', { name: /Сила броска/ })).toBeVisible();
  expect(screen.getByRole('table')).toHaveTextContent('18,75');
  expect(screen.getByText('Броски в матчах')).toBeVisible();
  expect(screen.queryByRole('tab', {name:'Вратарь'})).toBeNull();
  expect(fetchMyInventory).not.toHaveBeenCalled();
});

it('keeps the previous selection on failure and retries without purchasing', async () => {
  const inventory = setupCareer();
  vi.mocked(patchEquipment)
    .mockRejectedValueOnce(new Error('conflict'))
    .mockResolvedValueOnce({
      ...inventory,
      equipped: { ...inventory.equipped, goalieProtectionItemId: 'pads1' },
    });
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: /Щитки/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Защита вратаря.*600/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить выбор');
  expect(screen.getByRole('button', { name: /Клубная защита/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: /Защита вратаря.*600/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: /Щитки/ })).toHaveTextContent('25%');
  expect(patchEquipment).toHaveBeenCalledTimes(2);
});

function stockRecovery() {
  const inventory: InventoryState = setupCareer();
  const offer = {
    id: 'kit',
    kind: 'recovery' as const,
    title: 'Набор',
    rarity: 'common' as const,
    description: '',
    imageUrl: null,
    currencyPrice: 4990,
    starPrice: 40,
    chargesPerPurchase: 1,
    resourceUnit: 'period' as const,
    catalogVersion: 1,
  };
  inventory.careerCatalog = [offer];
  inventory.items.recovery = [
    {
      ...offer,
      id: 'instance',
      itemId: offer.id,
      chargesAvailable: 1,
      chargesReserved: 0,
      powerScore: 0,
      duelPeriodCost: 0,
    },
  ];
  return inventory;
}

it('uses shared career recovery for the selected goalie once and refreshes the cabinet', async () => {
  const inventory = stockRecovery();
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Открыть восстановление/ }));
  const goalie = await screen.findByRole('button', { name: /Вратарь.*12%/ });
  fireEvent.click(goalie);
  expect(goalie).toHaveAttribute('aria-pressed', 'true');
  const use = screen.getByRole('button', { name: 'Использовать набор' });
  const result = { ...inventory, items: { ...inventory.items, recovery: [] } };
  vi.mocked(recoverAthlete).mockResolvedValueOnce({
    role: 'goalie',
    appliedPoints: 12,
    inventory: result,
  });
  vi.mocked(apiFetch).mockResolvedValueOnce({
    player: { fatigue: { total: 23.6 }, skills: [] },
    goalie: { fatigue: { total: 0 }, skills: [] },
  });
  fireEvent.click(use);
  fireEvent.click(use);
  await waitFor(() => expect(recoverAthlete).toHaveBeenCalledTimes(1));
  expect(vi.mocked(recoverAthlete).mock.calls[0]?.[0]).toMatchObject({
    itemId: 'kit',
    role: 'goalie',
    idempotencyKey: expect.any(String),
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: /Восстановление/ }));
  await waitFor(() => expect(screen.getByText('В запасе — 0')).toBeVisible());
  expect(screen.getByRole('button', { name: 'В магазин' })).toBeEnabled();
});

it('does not redirect a kit to the other athlete when the active goalie is rested', async () => {
  stockRecovery();
  const skills = [75, 80, 85].map((percent) => ({ units: 45000, form: { percent } }));
  vi.mocked(apiFetch).mockImplementation(async (url) =>
    url === '/me/career'
      ? { player: { fatigue: { total: 24 }, skills }, goalie: { fatigue: { total: 0 }, skills } }
      : { competitionLevel: 'amateur', amateurStarterSet: true },
  );
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: /Восстановление/ }));
  const apply = await screen.findByRole('button', { name: 'Использовать набор' });
  expect(apply).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Хоккеист Усталость/ }));
  expect(apply).toBeEnabled();
});

it('keeps the recovery key on a network retry and reports a stock conflict', async () => {
  stockRecovery();
  vi.mocked(recoverAthlete)
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(
      Object.assign(new Error('Наборы закончились.'), { status: 409, code: 'recovery_empty' }),
    );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Открыть восстановление/ }));
  const apply = await screen.findByRole('button', { name: 'Использовать набор' });
  fireEvent.click(apply);
  expect(await screen.findByRole('alert')).toHaveTextContent('Попробуй ещё раз');
  fireEvent.click(apply);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Наборы закончились.'));
  await waitFor(() => expect(screen.getByText('В запасе — 0')).toBeVisible());
  expect(screen.getByRole('button', { name: 'В магазин' })).toBeVisible();
  const calls = vi.mocked(recoverAthlete).mock.calls;
  expect(calls[0]?.[0].role).toBe('player');
  expect(calls[0]?.[0]).toEqual(calls[1]?.[0]);
});

it('opens the same team uniform and recovery stock from the goalie cabinet', async () => {
  setupCareer();
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  await waitFor(() => expect(useCosmeticsStore.getState().data).not.toBeNull());
  for (const [button, dialog] of [
    [/Маска вратаря/, 'Выбор формы'],
    [/Восстановление/, 'Наборы для восстановления'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: button }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: dialog })).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
});

it('renders the club goalie kit and follows the selected team uniform', async () => {
  setupCareer();
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  await waitFor(() => expect(useCosmeticsStore.getState().data).not.toBeNull());
  const jersey = document.querySelector('.career-goalie [data-part=jersey]');
  expect(jersey).toHaveAttribute('src', '/locker-room/career/club-goalie-jersey.webp');
  function expectKit(slug: string) {
    for (const part of ['mask', 'glove', 'pads', 'stick']) {
      const url = '/locker-room/career/gear/' + slug + '/' + part + '.webp';
      expect(document.querySelector('.career-goalie [data-part=' + part + ']'))
        .toHaveAttribute('src', cosmeticArtworkUrl(url));
    }
  }
  expectKit('club');
  for (const [part, label] of [['mask', /Маска вратаря/], ['glove', /Ловушка/], ['food', /Питание/]] as const) {
    const image = document.querySelector<HTMLElement>('.career-goalie [data-part=' + part + ']')!;
    const target = screen.getByRole('button', { name: label });
    expect(Math.abs(parseFloat(image.style.left) - parseFloat(target.style.left))).toBeLessThan(3);
  }
  act(() =>
    useCosmeticsStore.getState().accept('locker-owner', {
      products: [
        {
          id: 'uniform-amber',
          kind: 'uniform',
          title: 'Янтарь',
          description: '',
          owned: true,
          available: true,
          lockedReason: null,
          coins: 0,
          starPrice: 0,
          images: [],
          sprites: {},
          cover: '',
        },
      ],
      selectedUniformId: 'uniform-amber',
      selectedArenaId: null,
      balances: { coins: 0, stars: 0 },
      amateur: true,
    }),
  );
  expect(jersey?.getAttribute('src')).toContain('separate-v7/amber/jersey-');
  expectKit('amber');
  fireEvent.click(screen.getByRole('button', { name: /Щитки/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Защита вратаря' });
  for (const part of ['stick', 'glove']) {
    expect(dialog.querySelector('[data-part=' + part + ']')).toHaveAttribute(
      'src', cosmeticArtworkUrl('/locker-room/career/gear/club/' + part + '.webp'),
    );
  }
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const current = useCosmeticsStore.getState().data!;
  act(() => useCosmeticsStore.getState().accept('locker-owner', {
    ...current, products: [{ ...current.products[0]!, owned: false }],
  }));
  expectKit('club');
});

it('uses the starter pack capacity on both sides and disables nutrition with one selection', async () => {
  const snapshot: InventoryState = setupCareer();
  snapshot.items.nutrition = [
    {
      id: 'pack',
      kind: 'nutrition',
      title: 'Питание',
      description: '',
      currencyPrice: 0,
      imageUrl: null,
      rarity: 'common',
      powerScore: 0,
      duelPeriodCost: 0,
      chargesAvailable: 3600000,
      chargesReserved: 0,
      chargesPerPurchase: 4500000,
      resourceCapacity: 7200000,
      resourceUnit: 'energy_ms',
    },
  ];
  snapshot.equipped.nutritionItemId = 'pack';
  vi.mocked(patchEquipment).mockResolvedValue({
    ...snapshot,
    equipped: { ...snapshot.equipped, nutritionItemId: null },
  });
  mount();
  expect(await screen.findByRole('button', { name: 'Выбрать питание' })).toHaveTextContent('50%');
  fireEvent.click(screen.getByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: 'Питание, 50%' }));
  fireEvent.click(await screen.findByRole('button', { name: /Без питания/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(patchEquipment).toHaveBeenCalledWith({ nutritionItemId: null });
  fireEvent.click(screen.getByRole('tab', { name: 'Хоккеист' }));
  expect(screen.getByRole('button', { name: 'Выбрать питание' })).toHaveTextContent('—');
  expect(document.querySelector('img[data-item=nutrition]')?.getAttribute('src')).toContain(
    'nutrition-empty',
  );
});

it('skips a class disabled for automatic replacement but keeps it selectable', async () => {
  const data = setupCareer();
  const pads = data.goalieItems[0]!;
  vi.mocked(fetchMyInventory).mockResolvedValue({
    ...data,
    equipped: { ...data.equipped, goalieProtectionItemId: pads.id },
    goalieItems: [pads, { ...pads, id: 'b', rarity: 'rare', title: 'Средняя' },
      { ...pads, id: 'c', rarity: 'legendary', title: 'Элитная' }],
    preferences: { replacementRules: { goalie_protection: 'best' }, nutritionFor: 'both' },
    replacementAllowed: { goalie_protection: [true, true, false] },
  });
  mount();
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  fireEvent.click(screen.getByRole('button', { name: /Щитки/ }));
  expect(await screen.findByText(/Дальше —/)).toHaveTextContent('Дальше — Средняя');
  expect(screen.getByText('Элитная')).toBeInTheDocument();
  expect(document.querySelector('.career-goalie .career-badge--goalie_protection [data-tier=bronze]')).toBeInTheDocument();
  expect(document.querySelector('.career-goalie [data-part=pads]')).toHaveAttribute('src',
    cosmeticArtworkUrl('/locker-room/career/gear/club/pads.webp'));
  const kits = document.querySelectorAll('.career-options[data-slot=goalie_protection] .career-option-art');
  expect(kits).toHaveLength(4);
  expect(screen.getByRole('button', { name: /Клубная защита/ }).querySelector('small')).toHaveTextContent('∞');
  expect(document.querySelector('.career-options[data-slot=goalie_protection] .career-option-badge')).toBeNull();
  const protection = screen.getByRole('button', { name: /Защита вратаря.*600/ });
  expect(protection.querySelector('small')).toHaveTextContent('25%');
  expect(Array.from(kits, kit => kit.querySelector('[data-tier]')?.getAttribute('data-tier')))
    .toEqual([undefined, 'bronze', 'silver', 'gold']);
  for (const [index, kit] of Array.from(kits).entries()) {
    const color = ['club', 'amber', 'polar', 'white-gold'][index];
    for (const part of ['stick', 'glove']) {
      expect(kit.querySelector('[data-part=' + part + ']')).toHaveAttribute(
        'src', cosmeticArtworkUrl('/locker-room/career/gear/' + color + '/' + part + '.webp'),
      );
    }
  }
  const options = document.querySelectorAll<HTMLImageElement>('.career-option-art [data-part=pads]');
  expect(Array.from(options, img => img.getAttribute('src'))).toEqual(
    ['club', 'bronze', 'silver', 'gold'].map(tier =>
      cosmeticArtworkUrl('/locker-room/career/gear/protection/' + tier + '.webp')),
  );
});

it('switches athletes and compares protection in the profile', async () => {
  setupCareer();
  mount('/profile/stats');
  fireEvent.click(await screen.findByRole('tab', { name: 'Вратарь' }));
  expect(await screen.findByRole('img', {name:/Ширина защиты/})).toBeVisible();
  expect(screen.getByRole('rowheader', {name:/Защита/})).toBeVisible();
  expect(screen.queryByText('Броски в матчах')).toBeNull();
  fireEvent.click(screen.getByRole('tab', {name:'Максимум'}));
  expect(screen.getByRole('img', {name:/Ширина защиты 120/})).toBeVisible();
  fireEvent.click(screen.getByRole('tab', {name:'Хоккеист'}));
  expect(await screen.findByText('Броски в матчах')).toBeVisible();
  expect(screen.queryByText('Зона защиты')).toBeNull();
  expect(screen.queryByRole('button', { name: 'В раздевалку' })).toBeNull();
});

it('offers the guide only on the first amateur visit and stays in the room on dismissal', async () => {
  localStorage.removeItem('hockey.locker.intro.v1:locker-owner');
  localStorage.removeItem('hockey.locker.goalie-intro.v1:locker-owner');
  setupCareer(false);
  const rookie = mount();
  await screen.findByRole('button', {name:'Выбрать клюшку'});
  expect(screen.queryByLabelText('Подсказка Арсенича')).toBeNull();
  rookie.unmount();
  const data = setupCareer();
  vi.mocked(fetchMyInventory).mockResolvedValue({...data,items:{...data.items,stick:[{
    id:'gift',kind:'stick',title:'Клюшка',description:'',imageUrl:null,currencyPrice:0,chargesPerPurchase:500,
    rarity:'common',powerScore:1,duelPeriodCost:1,chargesAvailable:500,chargesReserved:0,
  }]}});
  const first = mount();
  expect(await screen.findByLabelText('Подсказка Арсенича')).toHaveTextContent('Твой инвентарь');
  expect(screen.getByRole('link',{name:'На карту'})).toBeVisible();
  fireEvent.click(screen.getByLabelText('Пропустить знакомство'));
  expect(screen.getByRole('tab',{name:'Вратарь'})).toBeVisible();
  expect(screen.queryByLabelText('Подсказка Арсенича')).toBeNull();
  first.unmount();
  mount();
  await screen.findByRole('tab',{name:'Вратарь'});
  expect(screen.queryByLabelText('Подсказка Арсенича')).toBeNull();
});

it('presents both gift groups without equipping anything or leaving the locker', async () => {
  localStorage.removeItem('hockey.locker.intro.v1:locker-owner');
  localStorage.removeItem('hockey.locker.goalie-intro.v1:locker-owner');
  setupCareer();
  mount();
  const tip = await screen.findByLabelText('Подсказка Арсенича');
  expect(tip).toHaveTextContent('клюшку, коньки или спортпитание');
  fireEvent.click(screen.getByRole('button', {name:'К вратарю'}));
  expect(screen.getByRole('tab',{name:'Вратарь'})).toHaveAttribute('aria-selected','true');
  expect(tip).toHaveTextContent('Щитки, ловушка и клюшка меняются вместе');
  expect(tip).toHaveTextContent('Спортпитание у вас общее');
  fireEvent.click(screen.getByRole('button',{name:'Понятно'}));
  expect(screen.queryByLabelText('Подсказка Арсенича')).toBeNull();
  expect(screen.getByRole('region',{name:'Шкафчик вратаря'})).toBeVisible();
  expect(patchEquipment).not.toHaveBeenCalled();
});

it.each([false, true])('keeps the goalie hint after closing the player hint (reopen %s)', async (reopen) => {
  localStorage.removeItem('hockey.locker.intro.v1:locker-owner');
  localStorage.removeItem('hockey.locker.goalie-intro.v1:locker-owner');
  setupCareer();
  const first = mount();
  fireEvent.click(await screen.findByLabelText('Пропустить знакомство'));
  if (reopen) {
    first.unmount();
    mount();
  }
  fireEvent.click(await screen.findByRole('tab', {name:'Вратарь'}));
  expect(screen.getByLabelText('Подсказка Арсенича')).toHaveTextContent('Инвентарь вратаря');
  fireEvent.click(screen.getByRole('button',{name:'Понятно'}));
  for (const name of ['Хоккеист', 'Вратарь']) {
    fireEvent.click(screen.getByRole('tab', {name}));
    expect(screen.queryByLabelText('Подсказка Арсенича')).toBeNull();
  }
});

it.each(['Хоккеист', 'Вратарь'])('keeps floating shortcuts outside the locker header for %s', async role => {
  setupCareer();
  mount();
  await screen.findByRole('button', { name: 'Выбрать клюшку' });
  fireEvent.click(screen.getByRole('tab', { name: role }));
  const skip = screen.queryByLabelText('Пропустить знакомство');
  if (skip) fireEvent.click(skip);
  expect(await screen.findByRole('heading', { name: 'Раздевалка' })).toBeVisible();
  expect(document.querySelector('.shortcut-dock')).toBeNull();
});
