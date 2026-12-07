import { fetchCosmetics } from '../api/cosmetics.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import { useAuthStore } from '../auth/authStore.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LockerRoomScreen } from './LockerRoomScreen.js';
import { apiFetch } from '../api/apiFetch.js';
import { fetchMyInventory } from '../api/inventory.js';
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
vi.mock('../api/cosmetics.js',()=>({fetchCosmetics:vi.fn(),selectCosmetic:vi.fn()}));
vi.mock('../api/inventory.js', () => ({ fetchMyInventory: vi.fn(), patchEquipment: vi.fn() }));
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/locker-room']}>
        <Routes>
          <Route path="/locker-room" element={<LockerRoomScreen />} />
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
