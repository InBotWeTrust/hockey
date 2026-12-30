import { waitFor, act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DurakRoomScreen } from './DurakRoomScreen.js';
import * as api from './roomApi.js';
import type { RoomView } from './roomApi.js';
vi.mock('./roomApi.js', () => ({ readRoom: vi.fn(), roomCommand: vi.fn(), roomInvite: vi.fn() }));
vi.mock('./onlineApi.js', () => ({
  searchPlayers: vi.fn(async () => []),
  respond: vi.fn(async () => ({ matchId: null })),
}));
const room: RoomView = {
  id: 'table',
  owner: 'a',
  capacity: 5,
  status: 'waiting',
  searchUntil: Date.now() + 120000,
  countdownAt: null,
  proposed: false,
  ready: [],
  revision: 1,
  serverNow: Date.now(),
  pending: [],
  game: null,
  seats: [
    { userId: 'a', displayName: 'Александр', avatarUrl: null, count: 0, status: 'waiting' },
    { userId: 'b', displayName: 'Борис', avatarUrl: null, count: 0, status: 'waiting' },
  ],
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});
function renderRoom() {
  render(
    <MemoryRouter initialEntries={['/room/table']}>
      <Routes>
        <Route path="/room/:id" element={<DurakRoomScreen previewUserId="a" />} />
      </Routes>
    </MemoryRouter>,
  );
}
it('highlights all players without character attempts before a deal', async () => {
  const failure = 'Закончились попытки на игры с персонажами\nАлександр, Борис';
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, party: true, cost: 1, failure });
  renderRoom();
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(failure);
  expect(alert).toHaveClass('party-lobby-error');
});
it('shows occupied and free seats with a fixed waiting timer', async () => {
  vi.mocked(api.readRoom).mockResolvedValue(room);
  renderRoom();
  await act(async () => {});
  expect(screen.getByText('Игроки: 2 из 5')).toBeInTheDocument();
  expect(screen.getAllByText('Свободное место')).toHaveLength(3);
  expect(screen.queryByText('Начать вдвоём')).not.toBeInTheDocument();
});
it('offers renewal and explicit consent after expiry', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, searchUntil: 0 });
  vi.mocked(api.roomCommand).mockResolvedValue({
    ...room,
    searchUntil: null,
    proposed: true,
    ready: ['a'],
    revision: 2,
  });
  renderRoom();
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Начать текущим составом' }));
  await act(async () => {});
  expect(api.roomCommand).toHaveBeenCalledWith('table', 1, { type: 'propose' }, expect.any(AbortSignal));
  expect(screen.getByText('Готовы: 1 из 2')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Готов' })).toBeDisabled();
});
it('ignores an older snapshot arriving after a command', async () => {
  vi.useFakeTimers();
  let resolve!: (r: RoomView) => void;
  vi.mocked(api.readRoom)
    .mockResolvedValueOnce({ ...room, searchUntil: 0 })
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
  vi.mocked(api.roomCommand).mockResolvedValue({ ...room, revision: 2 });
  renderRoom();
  await act(async () => {});
  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить поиск' }));
  await act(async () => {});
  await act(async () => {
    resolve({ ...room, searchUntil: 0 });
  });
  expect(screen.queryByRole('button', { name: 'Продолжить поиск' })).not.toBeInTheDocument();
});

it('shows the invited player in the reserved seat and cancels with a right-hand icon',async()=>{
 const invited={...room,capacity:2,seats:[room.seats[0]!],searchUntil:null,pending:['c'],invitations:[{id:'invite-c',userId:'c',displayName:'ренго か',avatarUrl:'/invited-avatar.png'}]};
 vi.mocked(api.readRoom).mockResolvedValueOnce(invited).mockResolvedValue({...invited,pending:[],invitations:[]});renderRoom();await act(async()=>{});
 expect(screen.getByText('ренго か')).toBeInTheDocument();
 expect(document.querySelector('img[src="/invited-avatar.png"]')).not.toBeNull();
 expect(screen.queryByText('Свободное место')).not.toBeInTheDocument();
 expect(screen.getAllByText('Ждём ответ на приглашение')).toHaveLength(1);
 expect(screen.queryByRole('button',{name:'Продолжить поиск'})).not.toBeInTheDocument();
 expect(screen.queryByText(/Поиск завершён/)).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Отменить'})).not.toBeInTheDocument();
 const cancel=screen.getByRole('button',{name:'Отменить приглашение: ренго か'});
 expect(cancel).toHaveClass('icon-btn');fireEvent.click(cancel);await act(async()=>{});
 expect((await import('./onlineApi.js')).respond).toHaveBeenCalledWith('invite-c','cancel');
 expect(screen.queryByText('ренго か')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Начать поиск'})).toBeInTheDocument();
});

it('returns to the bar without leaving the table or cancelling invitations', async () => {
 vi.mocked(api.readRoom).mockResolvedValue({...room,pending:['target']});
 render(<MemoryRouter initialEntries={['/room/table']}><Routes><Route path="/room/:id" element={<DurakRoomScreen previewUserId="a"/>}/><Route path="/bar" element={<p>Bar map</p>}/></Routes></MemoryRouter>);
 await act(async()=>{});
 fireEvent.click(screen.getByRole('button',{name:'Назад'}));
 expect(screen.getByText('Bar map')).toBeVisible();
 expect(api.roomCommand).not.toHaveBeenCalled();
});

it('a stalled room command allows background recovery',async()=>{
 vi.useFakeTimers();vi.mocked(api.readRoom).mockResolvedValue({...room,searchUntil:0});
 vi.mocked(api.roomCommand).mockImplementation(()=>new Promise(()=>{}));
 renderRoom();await act(async()=>{});
 fireEvent.click(screen.getByRole('button',{name:'Начать текущим составом'}));
 await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
 expect(api.roomCommand).toHaveBeenCalledTimes(1);
 expect(vi.mocked(api.readRoom).mock.calls.length).toBeGreaterThan(1);
 expect(screen.getByRole('button',{name:'Начать текущим составом'})).toBeEnabled();
});
it('keeps the start label short after a manual character choice', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, party: true, open: true, free: 3, cost: 0 });
  vi.mocked(api.roomCommand).mockResolvedValue({
    ...room,
    party: true,
    open: true,
    free: 2,
    cost: 1,
    seats: [
      room.seats[0]!,
      { userId: 'bot:timofey', displayName: 'Тимофей', avatarUrl: null, count: 0, status: 'waiting', character: 'timofey' },
    ],
    revision: 2,
  });
  renderRoom();
  fireEvent.click(await screen.findByRole('button', { name: 'Персонаж' }));
  fireEvent.click(screen.getByRole('button', { name: /Тимофей/ }));
  expect(api.roomCommand).toHaveBeenCalledWith(
    'table',
    1,
    { type: 'bot', character: 'timofey' },
    expect.any(AbortSignal),
  );
  await screen.findByRole('button', { name: 'Заменить · Тимофей' });
  expect(screen.getByRole('button', { name: 'Начать игру' })).toBeEnabled();
  expect(screen.queryByText(/При старте каждый/)).toBeNull();
});

it('uses the full-width profile logout style for leaving a custom table', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, party: true, open: true, free: 3 });
  vi.mocked(api.roomCommand).mockResolvedValue({ ...room, left: true });
  renderRoom();
  const leave = await screen.findByRole('button', { name: 'Покинуть стол' });
  expect(leave).toHaveClass('profile-logout-btn', 'profile-logout-btn--danger');
  await act(async () => {
    fireEvent.click(leave);
  });
  expect(api.roomCommand).toHaveBeenCalledWith(
    'table',
    1,
    { type: 'leave' },
    expect.any(AbortSignal),
  );
});

it('pairs the replace and remove icons and keeps their actions distinct', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({
    ...room,
    party: true,
    open: true,
    free: 3,
    cost: 1,
    seats: [
      room.seats[0]!,
      { ...room.seats[1]!, userId: 'bot:maria', character: 'maria', displayName: 'Мария' },
    ],
  });
  renderRoom();
  const replace = await screen.findByRole('button', { name: 'Заменить · Мария' });
  const remove = screen.getByRole('button', { name: 'Убрать · Мария' });
  expect(replace.className).toEqual(remove.className);
  expect(replace.querySelector('svg')).not.toBeNull();
  expect(replace.textContent).toBe('');
  fireEvent.click(replace);
  await waitFor(() => expect(screen.getByText('Пригласить игрока')).toBeVisible());
  expect(api.roomCommand).not.toHaveBeenCalled();
});

it.each([
  ['maria', 'Официантка'],
  ['grigory', 'Заливщик льда'],
  ['arsenich', 'Работник стадиона'],
  ['daria', 'Официантка'],
  ['veronika', 'Управляющая баром'],
  ['timofey', 'Руководитель службы стадиона'],
  ['oleg', 'Охранник'],
] as const)('shows the bar role for %s in the roster', async (character, role) => {
  vi.mocked(api.readRoom).mockResolvedValue({
    ...room,
    party: true,
    open: true,
    capacity: 2,
    free: 0,
    seats: [room.seats[0]!, { ...room.seats[1]!, character, userId: 'bot:' + character }],
  });
  renderRoom();
  await screen.findByText('Создатель стола');
  expect(screen.getByText(role)).toBeVisible();
  expect(screen.queryByText('Поделиться')).toBeNull();
  expect(screen.getByText('Закрыть вход')).toBeVisible();
  expect(screen.queryByText('Персонаж')).toBeNull();
});

it('shows the waiting timer inside the player list after confirming', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({
    ...room,
    party: true,
    status: 'confirming',
    ready: ['a'],
    readyUntil: Date.now() + 54000,
  });
  renderRoom();
  const timer = await screen.findByRole('timer');
  expect(timer).toHaveTextContent(/Ждём остальных · \d+ с/);
  expect(screen.getByText('Борис').closest('.party-seats')).toContainElement(timer);
});

it('offers guests sharing only while an open seat is available', async () => {
  const full = { ...room, owner: 'b', party: true, open: true, capacity: 2, free: 0 };
  const available = { ...full, seats: room.seats.slice(0, 1), free: 1, revision: 2 };
  vi.mocked(api.readRoom)
    .mockResolvedValueOnce(full)
    .mockResolvedValueOnce(available)
    .mockResolvedValue({ ...available, open: false, revision: 3 });
  renderRoom();
  await screen.findByText('Борис');
  expect(screen.queryByText('Поделиться')).toBeNull();
  expect(document.querySelector('.party-toolbar')).toBeNull();
  await act(async () => { fireEvent(document, new Event('visibilitychange')); });
  expect(await screen.findByText('Поделиться')).toBeVisible();
  await act(async () => { fireEvent(document, new Event('visibilitychange')); });
  expect(screen.queryByText('Поделиться')).toBeNull();
});

it('shows a compact guest confirmation timer and a short ready action with characters', async () => {
  const view: RoomView = {
    ...room,
    party: true,
    owner: 'b',
    cost: 1,
    capacity: 3,
    seats: [...room.seats, { ...room.seats[0]!, userId: 'bot:maria', character: 'maria', displayName: 'Мария' }],
    status: 'confirming',
    ready: ['b'],
    readyUntil: Date.now() + 43000,
  };
  vi.mocked(api.readRoom).mockResolvedValue(view);
  vi.mocked(api.roomCommand).mockResolvedValue({ ...view, revision: 2, ready: ['b', 'a'] });
  renderRoom();
  const timer = await screen.findByRole('timer');
  expect(timer).toHaveTextContent(/Подтверди участие · \d+ с/);
  expect(screen.getByText('Мария').closest('.party-seats')).toContainElement(timer);
  const ready = screen.getByRole('button', { name: 'Готов' });
  expect(ready).toHaveClass('btn--cta', 'party-start');
  fireEvent.click(ready);
  await screen.findByText(/Ждём остальных/);
  expect(api.roomCommand).toHaveBeenCalledWith('table', 1, { type: 'ready' }, expect.any(AbortSignal));
});

it('explains empty searches in the party player picker', async () => {
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, party: true, open: true, free: 3 });
  renderRoom();
  fireEvent.click(await screen.findByRole('button', { name: 'Игрок' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Сергей' } });
  expect(await screen.findByText('Никого не нашли. Попробуй другое имя.')).toBeVisible();
});

it('labels occupied players only once and keeps them unavailable', async () => {
  const { searchPlayers } = await import('./onlineApi.js');
  vi.mocked(searchPlayers).mockResolvedValueOnce([{ userId: 'other', displayName: 'Василий', avatarUrl: null, busy: true }]);
  vi.mocked(api.readRoom).mockResolvedValue({ ...room, party: true, open: true, free: 3 });
  renderRoom();
  fireEvent.click(await screen.findByRole('button', { name: 'Игрок' }));
  expect((await screen.findByText('Василий')).closest('button')).toBeDisabled();
  expect(screen.getAllByText('В игре')).toHaveLength(1);
});

it('keeps the names of blocked players through polling and allows the free game to start', async () => {
  const { ApiError } = await import('../../api/apiFetch.js');
  const table = { ...room, searchUntil: null, party: true, cost: 0, open: true, free: 2, ready: ['b', 'c'],
    seats: [...room.seats, { ...room.seats[0]!, userId: 'c', displayName: 'Иван' }] };
  vi.mocked(api.readRoom).mockResolvedValue(table);
  vi.mocked(api.roomCommand)
    .mockRejectedValueOnce(new ApiError(409, 'card_character_limit', 'Conflict', { limitedPlayerIds: ['c', 'b'] }))
    .mockResolvedValueOnce({ ...table, seats: room.seats, status: 'countdown', revision: 3, countdownAt: Date.now() + 5000 });
  renderRoom();
  fireEvent.click(await screen.findByRole('button', { name: 'Заполнить персонажами' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Закончились попытки на игры с персонажами Борис, Иван');
  await act(async () => { fireEvent(document, new Event('visibilitychange')); });
  expect(screen.getByRole('alert')).toHaveTextContent('Борис, Иван');
  expect(screen.getAllByText('Готов')).toHaveLength(2);
  vi.mocked(api.readRoom).mockResolvedValue({ ...table, seats: room.seats, free: 3, revision: 2, ready: ['b'] });
  await act(async () => { fireEvent(document, new Event('visibilitychange')); });
  expect(screen.getByRole('alert')).toHaveTextContent('Борис');
  expect(screen.getByRole('alert')).not.toHaveTextContent('Иван');
  fireEvent.click(screen.getByRole('button', { name: 'Начать игру' }));
  await screen.findByRole('timer');
  expect(screen.queryByRole('alert')).toBeNull();
});
