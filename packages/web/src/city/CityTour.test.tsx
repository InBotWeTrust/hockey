import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CityMap } from './CityMap.js';
import { applyTourAction, cityTourPlaces, type CityTourApi, type TourState } from './cityTour.js';
const initial: TourState = {
  viewed: [],
  lastLocation: 'yard',
  completed: false,
  gameStarted: false,
  eligible: true,
  target: 100,
  autoShow: true,
};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);
function setup(overrides: Partial<TourState> = {}, manual = false) {
  let state = { ...initial, ...overrides };
  let opened = false;
  const api: CityTourApi = {
    open: vi.fn(async () => {
      const result = { ...state, autoShow: !opened && Boolean(state.autoShow) };
      opened = true;
      return result;
    }),
    action: vi.fn(async (a) => {
      state = applyTourAction(state, a);
      return state;
    }),
  };
  const navigate = vi.fn();
  const props = {
    tourPreviewApi: api,
    gymAvailable: true,
    owner: 'tour-test',
    level: 'beginner' as const,
    daily: '0/90',
    training: '0/100',
    tasks: 'Задания',
    bonus: 'Игры',
    onNavigate: navigate,
    tourRequested: manual,
    maintenanceBlocked: true,
    weatherOverride: 'clear' as const,
  };
  return { api, navigate, props, view: render(<CityMap {...props} />) };
}
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    fireEvent.click(button);
  });
};
it('pans right to the nearest place without counting it until tapped', async () => {
  const t = setup();
  await screen.findByText('Осмотреть город');
  const viewport = screen.getByLabelText('Карта района');
  Object.defineProperty(viewport, 'clientWidth', { value: 400 });
  Object.defineProperty(viewport.firstElementChild, 'clientWidth', { value: 3000 });
  const scroll = vi.fn();
  viewport.scrollTo = scroll;
  await click('Осмотреть город');
  expect(scroll).toHaveBeenCalledWith({ left: expect.closeTo(426.007, 2), behavior: 'smooth' });
  expect(screen.getByRole('button', { name: 'Открыть ленту' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('1/13')).toBeVisible();
  expect(t.navigate).not.toHaveBeenCalled();
  await click('На карте: Лента');
  expect(screen.getByText('Читать ленту')).toBeVisible();
});

it('offers the yard once, then lets the player choose places freely', async () => {
  const t = setup();
  await click('Осмотреть город');
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.getByText('1/13')).toBeVisible();
  expect(t.api.action).not.toHaveBeenCalledWith({ action: 'view', location: 'locker' });
  await click('Знакомство');
  expect(document.querySelectorAll('.district-hit.is-unseen')).toHaveLength(12);
  await click('Выбрать Банк');
  expect(screen.getByRole('heading', { name: 'Банк' })).toBeVisible();
  expect(screen.queryByText('Далее')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Скрыть подсказку' })).toBeNull();
  await click('На карте: Раздевалка');
  await click('В раздевалку');
  expect(t.navigate).toHaveBeenCalledWith('/locker-room');
});
it('dismisses outside, remembers visits after play and opens a known place directly', async () => {
  const t = setup({ gameStarted: true, eligible: false, autoShow: false });
  await click('Выбрать Магазин');
  await screen.findByText('В магазин');
  fireEvent.click(screen.getByLabelText('Карта района'));
  expect(screen.queryByRole('heading')).toBeNull();
  expect(t.navigate).not.toHaveBeenCalled();
  await click('На карте: Магазин');
  expect(t.navigate).toHaveBeenCalledWith('/inventory');
});
it('keeps gym active and labels the two unfinished venues', async () => {
  const t = setup({ viewed: ['yard'], autoShow: false });
  await screen.findByRole('button', { name: 'Знакомство' });
  for (const place of ['Арена Ультимейт', 'Зал славы']) {
    await click('Выбрать ' + place);
    expect(screen.getByText(/Раздел в разработке/)).toBeVisible();
    await click('Понятно');
    expect(t.navigate).not.toHaveBeenCalled();
  }
  await click('Выбрать Спортзал');
  await click('В спортзал');
  expect(t.navigate).toHaveBeenCalledWith('/gym');
});
it('counts all 13 in arbitrary order, with no forced return to the yard', async () => {
  const t = setup();
  await click('Осмотреть город');
  for (const name of [
    'Открыть профиль',
    'Выбрать Раздевалка',
    'Выбрать Магазин',
    'Выбрать Задания',
    'Открыть ленту',
    'Выбрать Банк',
    'Выбрать Стадион «Центральный»',
    'Выбрать Спортзал',
    'Выбрать Бар "4-й период"',
    'Выбрать Зал славы',
    'Выбрать Бонусные игры',
    'Выбрать Арена Ультимейт',
  ]) {
    await click(name);
    fireEvent.click(screen.getByLabelText('Карта района'));
  }
  expect(screen.queryByRole('button', { name: 'Знакомство' })).toBeNull();
  await waitFor(() =>
    expect(t.api.action).toHaveBeenCalledWith({ action: 'view', location: 'pro' }),
  );
  expect(t.navigate).not.toHaveBeenCalled();
  expect(cityTourPlaces).toHaveLength(13);
});
it('opens the first game and never repeats the intro on a completed tour', async () => {
  const t = setup();
  await click('Во двор');
  expect(t.navigate).toHaveBeenCalledWith('/daily');
  t.view.unmount();
  const done = setup({ viewed: cityTourPlaces.map((p) => p.id), completed: true, autoShow: false });
  await waitFor(() => expect(done.api.open).toHaveBeenCalled());
  expect(screen.queryByLabelText('Знакомство с городом')).toBeNull();
});
it('does not count the restored selection when automatically showing the yard',async()=>{
 sessionStorage.setItem('city-place-v2:tour-test:beginner','bank');
 const t=setup();
 await click('Осмотреть город');
 expect(t.api.action).not.toHaveBeenCalledWith({action:'view',location:'bank'});
 expect(screen.getByText('1/13')).toBeVisible();
});
