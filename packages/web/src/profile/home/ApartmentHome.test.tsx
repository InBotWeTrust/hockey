import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ApartmentHome } from './ApartmentHome.js';
import { apartmentProfile } from '../../section-preview/apartmentFixtures.js';

vi.mock('../../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
beforeEach(() => localStorage.clear());
function Location() {
  return <output aria-label="Маршрут">{useLocation().pathname}</output>;
}
function setup(initial = '/profile', empty = false, panel = false) {
  if (!panel && !localStorage.getItem('apartment-appearance:test')) {
    localStorage.setItem('apartment-appearance:test', JSON.stringify({ design: 'base', version: 2 }));
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['referrals', 'summary'], { unclaimedRewardsCount: 0 });
  client.setQueryData(['profile'], {
    ...apartmentProfile,
    trophySummary: empty
      ? {
          regularSeasonWins: 0,
          tournamentChampionships: 0,
          tournamentPodiums: 0,
          completedChallenges: 0,
        }
      : apartmentProfile.trophySummary,
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <ApartmentHome owner="test">
          <p>Содержимое действующего профиля</p>
          <input aria-label="Черновик" defaultValue="" />
        </ApartmentHome>
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const viewport = screen.getByRole('group', { name: 'Перемещение по квартире' });
  viewport.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    if (typeof options === 'object') viewport.scrollLeft = options.left ?? viewport.scrollLeft;
  });
  return view;
}
it('shares the five menu routes across both halves of the panel room', () => {
  const view = setup('/profile', false, true);
  expect(screen.getByRole('img', { name: 'Квартира: Панельный дом' })).toBeVisible();
  expect(view.container.querySelector('[data-layer="player"]')).toBeNull();
  const tabs = screen.getAllByRole('tab');
  ['profile', 'rewards', 'friends', 'settings', 'story'].forEach((id, i) => {
    const target = view.container.querySelector<SVGGElement>(`[data-apartment-page="${id}"]`)!;
    expect(Number(target.dataset.centerX) < 627).toBe(i < 3);
    fireEvent.click(target);
    expect(tabs[i]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(tabs[i]!);
    expect(target).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(tabs[i]!);
    expect(target).toHaveAttribute('aria-expanded', 'true');
  });
});

it('opens the existing profile as a dismissible interface over the room', async () => {
  setup();
  expect(screen.queryByText('Содержимое действующего профиля')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  const dialog = await screen.findByRole('region', { name: 'Профиль' });
  expect(dialog).toBeInTheDocument();
  expect(dialog.closest('.modal-backdrop')).toBeNull();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('Содержимое действующего профиля')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Профиль' })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole('img', { name: 'Квартира: Базовая' })).toBeInTheDocument();
});
it('keeps the apartment mounted while opening the existing friends route', async () => {
  setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Друзья' }));
  expect(screen.getByLabelText('Маршрут')).toHaveTextContent('/profile/friends');
  expect(await screen.findByRole('region', { name: 'Друзья' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  expect(screen.queryByRole('region', { name: 'Друзья' })).not.toBeInTheDocument();
});
it('does not display unearned cups and tolerates corrupt appearance preferences', () => {
  localStorage.setItem('apartment-appearance:test', '{broken');
  const view = setup('/profile', true);
  expect(view.container.querySelectorAll('[data-trophy-index]')).toHaveLength(0);
  expect(screen.getByRole('img', { name: 'Квартира: Панельный дом' })).toBeInTheDocument();
});

it('uses the project navigation and has no extra home or back control in the header', () => {
  setup();
  expect(screen.getByRole('tablist', { name: 'Разделы: Квартира' })).toHaveClass(
    'section-scene__dock',
  );
  expect(screen.getAllByRole('tab')).toHaveLength(5);
  expect(screen.queryByRole('button', { name: 'На карту' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Домой' })).not.toBeInTheDocument();
});

it.each([false, true])('keeps free scroll after a mouse drag (panel %s)', async (panel) => {
  setup('/profile', false, panel);
  const surface = screen.getByRole('group', { name: 'Перемещение по квартире' });
  fireEvent.pointerDown(surface, { clientX: 280, clientY: 250, button: 0, pointerType: 'mouse', isPrimary: true });
  fireEvent.pointerMove(surface, { clientX: 220, clientY: 255 });
  fireEvent.pointerUp(surface, { clientX: 220, clientY: 255 });
  expect(surface.scrollLeft).toBe(60);
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(surface.scrollLeft).toBe(60);
  fireEvent.pointerDown(surface, { clientX: 220, clientY: 250, button: 0, pointerType: 'mouse', isPrimary: true });
  fireEvent.pointerMove(surface, { clientX: 250, clientY: 255 });
  fireEvent.pointerUp(surface, { clientX: 250, clientY: 255 });
  expect(surface.scrollLeft).toBe(30);
});
it('uses one continuous floor image rather than wrapping it at the room edge', () => {
  const view = setup();
  const floorImage = view.container.querySelector('[data-surface="floor"]');
  expect(floorImage?.tagName).toBe('image');
  expect(Number(floorImage?.getAttribute('x'))).toBeLessThan(-30);
  expect(floorImage?.closest('pattern')).toBeNull();
});
it('ignores vertical gestures and cancels interrupted drags', () => {
  setup();
  const surface = screen.getByRole('group', { name: 'Перемещение по квартире' });
  fireEvent.pointerDown(surface, { clientX: 280, clientY: 250, button: 0, pointerType: 'mouse', isPrimary: true });
  fireEvent.pointerMove(surface, { clientX: 275, clientY: 370 });
  fireEvent.pointerUp(surface, { clientX: 275, clientY: 370 });
  expect(screen.getByRole('img', { name: 'Квартира: Базовая' }).getAttribute('viewBox')).toMatch(
    /^-30 /,
  );
  fireEvent.pointerDown(surface, { clientX: 280, clientY: 250, button: 0, pointerType: 'mouse', isPrimary: true });
  fireEvent.pointerCancel(surface);
  fireEvent.pointerMove(surface, { clientX: 30, clientY: 250 });
  fireEvent.pointerUp(surface, { clientX: 30, clientY: 250 });
  expect(screen.getByRole('img', { name: 'Квартира: Базовая' }).getAttribute('viewBox')).toMatch(
    /^-30 /,
  );
  vi.unstubAllGlobals();
});

it('opens object interfaces and returns to the room without losing content', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Персонаж: профиль' }));
  const content = screen.getByText('Содержимое действующего профиля');
  expect(screen.getByRole('region', { name: 'Профиль' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  expect(screen.queryByRole('region', { name: 'Профиль' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.getByText('Содержимое действующего профиля')).toBe(content);
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Телевизор: сюжет' }));
  expect(screen.getByRole('region', { name: 'Сюжет' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('opens appearance inside the same panel and returns to settings', () => {
  setup('/profile/settings');
  fireEvent.click(screen.getByRole('button', { name: /^Оформление квартиры/ }));
  expect(screen.getByRole('region', { name: 'Оформление квартиры' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'К настройкам' }));
  expect(screen.getByRole('region', { name: 'Настройки' })).toBeInTheDocument();
});

it('retains draft values and scroll position when collapsed', () => {
  const view = setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Черновик' }), {
    target: { value: 'Мой текст' },
  });
  const scroller = view.container.querySelector('.home-apartment-panel__scroll')!;
  scroller.scrollTop = 123;
  fireEvent.scroll(scroller);
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  expect(view.container.querySelector('.home-apartment-panel')).toHaveAttribute('inert');
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.getByRole('textbox', { name: 'Черновик' })).toHaveValue('Мой текст');
  expect(scroller.scrollTop).toBe(123);
});
it('does not activate an object after dragging across it or block the next dock click', () => {
  setup();
  const surface = screen.getByRole('group', { name: 'Перемещение по квартире' });
  const target = screen.getByRole('button', { name: 'Персонаж: профиль' });
  fireEvent.pointerDown(target, { clientX: 280, clientY: 250, button: 0, pointerType: 'mouse', isPrimary: true });
  fireEvent.pointerMove(surface, { clientX: 220, clientY: 255 });
  fireEvent.pointerUp(surface, { clientX: 220, clientY: 255 });
  fireEvent.click(target, { detail: 1 });
  expect(screen.queryByRole('region', { name: 'Профиль' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Друзья' }));
  expect(screen.getByRole('region', { name: 'Друзья' })).toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('keeps a fixed HTML pulse anchor for each object with the character marker on the chest', () => {
  const view = setup();
  const player = view.container.querySelector<HTMLElement>('[data-pulse-for="profile"]')!;
  expect(player).not.toBeNull();
  expect(player.querySelector('span.home-apartment__pulse-ring')).not.toBeNull();
  const target = view.container.querySelector('[data-apartment-page="profile"] rect')!;
  const chestY = Number(target.getAttribute('y')) + Number(target.getAttribute('height')) * .25;
  expect(parseFloat(player.style.top)).toBeCloseTo((chestY + 60) / 840 * 100);
  expect(view.container.querySelector('.home-apartment__object-glow')).toBeNull();
});
it('keeps the dock while opening a terminal-style interface without duplicated identity', () => {
  setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.getByRole('tablist', { name: 'Разделы: Квартира' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Открыть паспорт игрока' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Вернуться в квартиру' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  expect(screen.getByRole('button', { name: 'Открыть паспорт игрока' })).toBeInTheDocument();
});
it('shows a short settings menu instead of all settings at once', () => {
  setup('/profile/settings');
  expect(screen.getByRole('button', { name: 'Профиль Имя, фото и описание' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Приложение Тема и иконки на карте' }));
  expect(screen.getByRole('region', { name: 'Приложение' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'К настройкам' }));
  expect(screen.getByRole('region', { name: 'Настройки' })).toBeInTheDocument();
});

it('switches the open interface from the dock and only collapses on repeated selection', () => {
  setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Настройки' }));
  expect(screen.getByRole('region', { name: 'Настройки' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Профиль' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Настройки' }));
  expect(screen.queryByRole('region', { name: 'Настройки' })).not.toBeInTheDocument();
});

it('switches apartment sections without repeating their headings in the dock', () => {
  const view = setup();
  const title = () =>
    view.container.querySelector('.home-apartment__navigation .section-scene__identity strong');
  expect(title()).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Награды' }));
  expect(title()).toBeNull();
  expect(screen.getByRole('tab', { name: 'Награды' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'Друзья' }));
  expect(title()).toBeNull();
  expect(screen.getByRole('tab', { name: 'Друзья' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { selected: true }));
  expect(title()).toBeNull();
  expect(screen.queryByRole('tab', { selected: true })).toBeNull();
  expect(
    view.container.querySelector('.home-apartment__navigation .section-scene__identity > span'),
  ).toBeNull();
});

it('opens the passport without an extra Apartment heading or enclosing card', () => {
  setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.queryByRole('heading', { name: 'Квартира' })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Профиль' })).toHaveClass(
    'home-apartment-panel--passport',
  );
});

it('shows content without a section heading or close control and dismisses from the active dock', () => {
  setup();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.queryByRole('heading', { name: 'Профиль' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Закрыть раздел' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Профиль' }));
  expect(screen.queryByRole('region', { name: 'Профиль' })).not.toBeInTheDocument();
});
it('combines identity, avatar experience and two icon-only balances in one header', () => {
  const view = setup();
  const identity = view.container.querySelector('.home-apartment__identity')!;
  expect(identity.querySelector('.public-profile-experience')).not.toBeNull();
  expect(identity.querySelector('.home-apartment__wallet')).not.toBeNull();
  expect(identity.querySelectorAll('.home-apartment__wallet > div')).toHaveLength(2);
  expect(identity.querySelector('.home-apartment__wallet small')).toBeNull();
  expect(identity.querySelector('.home-apartment__wallet')).toHaveTextContent(/1\s000/);
});

it('asks the browser to smoothly center the object selected from the dock', () => {
  const view = setup();
  const viewport = screen.getByRole('group', { name: 'Перемещение по квартире' });
  fireEvent.click(screen.getByRole('tab', { name: 'Настройки' }));
  const center = Number(view.container.querySelector('[data-apartment-page="settings"]')!.getAttribute('data-center-x'));
  expect(viewport.scrollTo).toHaveBeenLastCalledWith({ left: Math.max(0, Math.min(894 - 450, center + 30 - 225)), behavior: 'smooth' });
});
it('keeps the same settings surface when entering and leaving a subsection', () => {
  setup('/profile/settings');
  const surface = screen.getByRole('region', { name: 'Настройки' });
  expect(surface).toHaveClass('home-apartment-panel--settings');
  fireEvent.click(screen.getByRole('button', { name: 'Профиль Имя, фото и описание' }));
  expect(screen.getByRole('region', { name: 'Профиль' })).toBe(surface);
  expect(surface).toHaveClass('home-apartment-panel--settings');
  fireEvent.click(screen.getByRole('button', { name: 'К настройкам' }));
  expect(screen.getByRole('region', { name: 'Настройки' })).toBe(surface);
});

it('bounds the full room geometry at the painted right edge and clamps keyboard panning', () => {
 setup();
 const surface=screen.getByRole('group',{name:'Перемещение по квартире'});
 for(let i=0;i<20;i++) fireEvent.keyDown(surface,{key:'ArrowRight'});
 expect(surface.scrollLeft).toBe(894-450);
 expect(screen.getByRole('img',{name:'Квартира: Базовая'})).toHaveAttribute('viewBox','-30 -60 894 840');
 for(let i=0;i<20;i++) fireEvent.keyDown(surface,{key:'ArrowLeft'});
 expect(surface.scrollLeft).toBe(0);
});
it('opens settings shortcuts from room objects and retains the laptop settings menu', () => {
 setup();
 for (const [label, title] of [
  ['Зеркало: имя, аватар и описание','Профиль'],
  ['Окно: город и погода','Город'],
  ['Лампа: тема приложения','Тема приложения'],
  ['Каталог: оформление квартиры','Оформление квартиры'],
 ] as const) {
  fireEvent.click(screen.getByRole('button',{name:label}));
  expect(screen.getByRole('region',{name:title})).toHaveClass('home-apartment-panel--settings');
  expect(screen.getByRole('button',{name:'Закрыть раздел'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Закрыть раздел'}));
 }
 fireEvent.click(screen.getByRole('button',{name:'Ноутбук: настройки'}));
 expect(screen.getByRole('navigation',{name:'Разделы настроек'})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'К настройкам'})).not.toBeInTheDocument();
});

it('renders generated phone and laptop sprites instead of geometric stand-ins', () => {
 const view=setup();
 for(const id of ['phone','laptop','mirror','catalogue','lamp']) {
  expect(view.container.querySelector(`image[data-layer="${id}"]`)).toHaveAttribute('href',`/apartment/interactive/${id}-${id === 'mirror' ? 'v2' : 'v1'}.webp`);
 }
 expect(view.container.querySelector('.home-apartment__devices')).toBeNull();
});

it('dismisses content from empty room space and switches directly to another object', () => {
 setup();
 const room=screen.getByRole('group',{name:'Перемещение по квартире'});
 fireEvent.click(screen.getByRole('tab',{name:'Профиль'}));
 fireEvent.click(screen.getByRole('textbox',{name:'Черновик'}));
 expect(screen.getByRole('region',{name:'Профиль'})).toBeInTheDocument();
 fireEvent.click(room, { detail: 1 });
 expect(screen.queryByRole('region',{name:'Профиль'})).toBeNull();
 fireEvent.click(screen.getByRole('tab',{name:'Профиль'}));
 fireEvent.click(screen.getByRole('button',{name:'Телевизор: сюжет'}));
 expect(screen.queryByRole('region',{name:'Профиль'})).toBeNull();
 expect(screen.getByLabelText('Маршрут')).toHaveTextContent('/profile/story');
 expect(screen.getByRole('region',{name:'Сюжет'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Телевизор: сюжет'}));
 expect(screen.queryByRole('region',{name:'Сюжет'})).toBeNull();
});

it.each([[220,255],[275,370]])('keeps content open after a swipe ending at %s,%s', (x,y) => {
 setup();
 fireEvent.click(screen.getByRole('tab',{name:'Профиль'}));
 const room=screen.getByRole('group',{name:'Перемещение по квартире'});
 fireEvent.pointerDown(room,{clientX:280,clientY:250,button:0,pointerType:'mouse',isPrimary:true});
 fireEvent.pointerMove(room,{clientX:x,clientY:y});
 fireEvent.pointerUp(room,{clientX:x,clientY:y});
 fireEvent.click(room, { detail: 1 });
 expect(screen.getByRole('region',{name:'Профиль'})).toBeInTheDocument();
 fireEvent.pointerDown(room,{clientX:200,clientY:250,button:0,pointerType:'mouse',isPrimary:true});
 fireEvent.pointerUp(room,{clientX:200,clientY:250});
 fireEvent.click(room, { detail: 1 });
 expect(screen.queryByRole('region',{name:'Профиль'})).toBeNull();
 vi.unstubAllGlobals();
});

it('uses native horizontal scroll position without closing content or snapping', () => {
 setup();
 fireEvent.click(screen.getByRole('tab',{name:'Профиль'}));
 const viewport=screen.getByRole('group',{name:'Перемещение по квартире'});
 viewport.scrollLeft=137;
 fireEvent.scroll(viewport);
 expect(screen.getByRole('img',{name:'Квартира: Базовая'})).toHaveAttribute('viewBox','-30 -60 894 840');
 expect(viewport.scrollLeft).toBe(137);
 expect(screen.getByRole('region',{name:'Профиль'})).toBeInTheDocument();
});

it('exits to the map through the door even while content is open', () => {
 setup();
 fireEvent.click(screen.getByRole('tab',{name:'Профиль'}));
 fireEvent.click(screen.getByRole('button',{name:'Дверь: выйти на карту'}));
 expect(screen.getByLabelText('Маршрут')).toHaveTextContent('/sections');
});

it('returns to the room from an object shortcut but to the settings menu from menu navigation', () => {
 setup();
 fireEvent.click(screen.getByRole('button',{name:'Окно: город и погода'}));
 fireEvent.click(screen.getByRole('button',{name:'Закрыть раздел'}));
 expect(screen.queryByRole('region',{name:'Настройки'})).toBeNull();
 expect(screen.queryByRole('region',{name:'Город'})).toBeNull();
 fireEvent.click(screen.getByRole('tab',{name:'Настройки'}));
 fireEvent.click(screen.getByRole('button',{name:'Город Погода и время суток'}));
 fireEvent.click(screen.getByRole('button',{name:'К настройкам'}));
 expect(screen.getByRole('navigation',{name:'Разделы настроек'})).toBeInTheDocument();
});

it.each([false, true])('exits through the persistent bottom menu arrow with content open: %s', (open) => {
  setup();
  if (open) fireEvent.click(screen.getByRole('tab', { name: 'Друзья' }));
  const exit = screen.getByRole('link', { name: 'На карту' });
  expect(exit.closest('.home-apartment__navigation')).not.toBeNull();
  expect(exit).toHaveAttribute('href', '/sections');
  fireEvent.click(exit);
  expect(screen.getByLabelText('Маршрут')).toHaveTextContent('/sections');
});

it('keeps both scene viewBoxes fixed during native scroll without rebuilding room objects', () => {
  const view = setup();
  const surface = screen.getByRole('group', { name: 'Перемещение по квартире' });
  const art = screen.getByRole('img', { name: 'Квартира: Базовая' });
  const targets = screen.getByRole('group', { name: 'Предметы квартиры' });
  const artBox = art.getAttribute('viewBox'), hitBox = targets.getAttribute('viewBox');
  const furniture = view.container.querySelector('[data-layer="sofa"]');
  for (const left of [25, 137, 250, 90]) {
    surface.scrollLeft = left;
    fireEvent.scroll(surface);
    expect(art).toHaveAttribute('viewBox', artBox);
    expect(targets).toHaveAttribute('viewBox', hitBox);
    expect(view.container.querySelector('[data-layer="sofa"]')).toBe(furniture);
    expect(surface.scrollLeft).toBe(left);
  }
});

it('animates pulse indicators outside SVG while retaining every object hit target', () => {
  const view = setup();
  const targets = screen.getByRole('group', { name: 'Предметы квартиры' });
  const pulses = view.container.querySelectorAll('.home-apartment__pulses .home-apartment__pulse');
  expect(pulses.length).toBe(targets.querySelectorAll('[role="button"]').length);
  for (const pulse of pulses) {
    expect(pulse.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(pulse.querySelector('.home-apartment__pulse-ring')).not.toBeNull();
  }
  expect(targets.querySelector('.home-apartment__pulse-ring')).toBeNull();
});

it('leaves touch movement and momentum to the browser and does not move the scene from pointer events', () => {
  setup();
  const surface = screen.getByRole('group', { name: 'Перемещение по квартире' });
  surface.scrollLeft = 137;
  fireEvent.pointerDown(surface, { clientX: 280, clientY: 250, button: 0, pointerType: 'touch', isPrimary: true });
  fireEvent.pointerMove(surface, { clientX: 50, clientY: 255, pointerType: 'touch' });
  fireEvent.pointerCancel(surface);
  expect(surface.scrollLeft).toBe(137);
  surface.scrollLeft = 250;
  fireEvent.scroll(surface);
  expect(surface.scrollLeft).toBe(250);
});

it('centers immediately when reduced motion is enabled', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  try {
    setup();
    fireEvent.click(screen.getByRole('tab', { name: 'Настройки' }));
    expect(screen.getByRole('group', { name: 'Перемещение по квартире' }).scrollTo).toHaveBeenLastCalledWith({ left: expect.any(Number), behavior: 'auto' });
  } finally { vi.unstubAllGlobals(); }
});

it('uses the dock-aligned story viewport only while browsing episodes', () => {
  setup('/profile/story');
  expect(screen.getByRole('region', { name: 'Сюжет' })).toHaveClass('home-apartment-panel--story');
  fireEvent.click(screen.getByRole('tab', { name: 'Друзья' }));
  expect(screen.getByRole('region', { name: 'Друзья' })).not.toHaveClass('home-apartment-panel--story');
});

it('pans forward through the panel room in dock order and back on reverse selection', () => {
  setup('/profile', false, true);
  const viewport = screen.getByRole('group', { name: 'Перемещение по квартире' });
  const select = (name: string) => {
    fireEvent.click(screen.getByRole('tab', { name }));
    return viewport.scrollLeft;
  };
  const positions = ['Профиль', 'Награды', 'Друзья', 'Настройки', 'Сюжет'].map(select);
  for (let i = 1; i < positions.length; i++) {
    expect(positions[i]).toBeGreaterThan(positions[i - 1]!);
  }
  expect(['Настройки', 'Друзья', 'Награды', 'Профиль'].map(select)).toEqual(positions.slice(0, -1).reverse());
});

it('upgrades the old automatic base choice and remembers an explicit return to base', () => {
  localStorage.setItem('apartment-appearance:test', JSON.stringify({ design: 'base' }));
  const view = setup('/profile', false, true);
  expect(screen.getByRole('img', { name: 'Квартира: Панельный дом' })).toHaveAttribute('src', '/apartment/panel-room-v2.webp');
  fireEvent.click(screen.getByRole('button', { name: 'Каталог: оформление квартиры' }));
  fireEvent.click(screen.getByRole('button', { name: /^Базовая/ }));
  view.unmount();
  setup('/profile', false, true);
  expect(screen.getByRole('img', { name: 'Квартира: Базовая' })).toBeVisible();
});
