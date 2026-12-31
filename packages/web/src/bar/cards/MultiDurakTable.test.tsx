import { ApiError } from '../../api/apiFetch.js';
import * as rooms from './roomApi.js';
import { waitFor, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MultiDurakTable } from './MultiDurakTable.js';
import type { RoomView } from './roomApi.js';
afterEach(cleanup);
it('uses a silhouette for two seats and keeps opponent details in the menu', () => {
  const view = { ...base, capacity: 2, seats: base.seats.slice(0, 2) };
  render(
    <MemoryRouter>
      <MultiDurakTable view={view} busy={false} error={null} now={1000} onCommand={vi.fn()} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('img', { name: 'Соперник с картами' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Меню игры' })).toHaveTextContent('(6)Борис');
  expect(screen.getByText('Борис')).toBeInTheDocument();
  expect(screen.queryByText('Борис (6)')).not.toBeInTheDocument();
});
const card = { id: 'clubs-6', rank: 6, suit: 'clubs' as const };
const base: RoomView = {
  id: 'room',
  owner: 'a',
  capacity: 3,
  status: 'playing',
  searchUntil: null,
  countdownAt: null,
  proposed: false,
  ready: [],
  revision: 1,
  serverNow: 1000,
  pending: [],
  seats: [
    { userId: 'a', displayName: 'Александр', avatarUrl: null, count: 6, status: 'playing' },
    { userId: 'b', displayName: 'Борис', avatarUrl: null, count: 6, status: 'playing' },
    { userId: 'c', displayName: 'Егор', avatarUrl: null, count: 6, status: 'playing' },
  ],
  game: {
    player: 0,
    hand: [card],
    deckCount: 18,
    trump: 'clubs',
    trumpCard: card,
    attacker: 0,
    defender: 1,
    turn: 0,
    table: [],
    phase: 'attack',
    taking: false,
    deadline: 21000,
    actions: [{ type: 'play', cardId: card.id }],
    result: null,
  },
};
it('selects on the first click and sends a move only on confirmation', () => {
  const send = vi.fn();
  render(
    <MemoryRouter>
      <MultiDurakTable view={base} busy={false} error={null} now={1000} onCommand={send} />
    </MemoryRouter>,
  );
  const hand = screen.getByRole('group', { name: 'Твои карты' });
  const button = within(hand).getByRole('button');
  fireEvent.click(button);
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('Подтвердить выбор');
  fireEvent.click(button);
  expect(send).toHaveBeenCalledWith({ type: 'move', action: { type: 'play', cardId: 'clubs-6' } });
});
it('shows a pass instruction instead of suggesting an impossible throw-in', () => {
  const send = vi.fn();
  const view = {
    ...base,
    game: { ...base.game!, phase: 'throw' as const, actions: [{ type: 'pass' as const }] },
  };
  render(
    <MemoryRouter>
      <MultiDurakTable view={view} busy={false} error={null} now={18000} onCommand={send} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Нажми «Бито»');
  fireEvent.click(screen.getByRole('button', { name: 'Бито' }));
  expect(send).toHaveBeenCalledWith({ type: 'move', action: { type: 'pass' } });
});
it('requires confirmation before surrendering', () => {
  const send = vi.fn();
  render(
    <MemoryRouter>
      <MultiDurakTable view={base} busy={false} error={null} now={1000} onCommand={send} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Выйти из игры' }));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Выйти из игры' }));
  fireEvent.click(screen.getByRole('button', { name: 'Сдаться' }));
  expect(send).toHaveBeenCalledWith({ type: 'leave' });
});
it('shows readiness on the table without dealing cards or enabling moves', () => {
  const send = vi.fn();
  render(<MemoryRouter><MultiDurakTable view={{ ...base, game: null, status: 'confirming',
    readyUntil: 61000, ready: ['b'] }} userId="a" busy={false} error={null} now={1000} onCommand={send} /></MemoryRouter>);
  expect(screen.getByRole('timer')).toHaveTextContent('60');
  expect(screen.getAllByText('Готов')).toHaveLength(2);
  expect(document.querySelector('.durak-ready-panel')).toBeNull();
  expect(document.querySelector('.durak-controls')).toBeNull();
  expect(within(screen.getByRole('group', { name: 'Твои карты' })).queryByRole('button')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Готов' }));
  expect(send).toHaveBeenCalledWith({ type: 'ready' });
});
it.each([3, 4, 5, 6])('rotates every perspective without renumbering %i seats', (capacity) => {
  const seats = Array.from({ length: capacity }, (_, i) => ({
    ...base.seats[0]!, userId: String(i), displayName: 'Player ' + i,
  }));
  const ui = (player: number) => (
    <MemoryRouter>
      <MultiDurakTable view={{ ...base, capacity, seats, game: { ...base.game!, player } }}
        userId={String(player)} busy={false} error={null} now={1000} onCommand={vi.fn()} />
    </MemoryRouter>
  );
  const { container, rerender } = render(ui(0));
  for (let player = 0; player < capacity; player++) {
    rerender(ui(player));
    const nodes = container.querySelectorAll('.durak-multi-seat');
    const self = nodes[capacity === 3 ? 1 : capacity === 4 ? 2 : capacity - 2]!;
    expect(self).toHaveAttribute('data-self', 'true');
    expect(self.querySelector('.durak-seat-position')?.textContent).toBe(String(player + 1));
    expect(container.querySelector('[aria-current="step"]')).toHaveTextContent('Player 0');
    for (const node of nodes) {
      const index = Number(node.querySelector('.durak-seat-position')?.textContent) - 1;
      expect(node).toHaveTextContent('Player ' + index);
    }
  }
});

it('places six seats around the table and marks self separately from taking', () => {
  const seats = Array.from({ length: 6 }, (_, i) => ({ userId: String(i), displayName: `Player ${i}`, avatarUrl: null, count: 6, status: 'playing' }));
  const { container } = render(<MemoryRouter><MultiDurakTable view={{ ...base, capacity: 6, seats,
    game: { ...base.game!, player: 1, defender: 1, taking: true } }} busy={false} error={null} now={1000} onCommand={vi.fn()} /></MemoryRouter>);
  expect(Array.from(container.querySelectorAll('.durak-seat-position')).map(el => el.textContent)).toEqual(['4', '5', '6', '3', '2', '1']);
  expect(container.querySelector('[data-self="true"]')).toHaveAttribute('data-taking', 'true');
  expect(screen.getByText('Берёт карты')).toBeInTheDocument();
});

it('keeps trump visible in the menu after the deck is empty', () => {
  render(<MemoryRouter><MultiDurakTable view={{ ...base, capacity: 6, seats: Array.from({ length: 6 }, (_, i) => ({ ...base.seats[0]!, userId: String(i) })), game: { ...base.game!, deckCount: 0 } }} busy={false} error={null} now={1000} onCommand={vi.fn()} /></MemoryRouter>);
  expect(screen.getByLabelText('Козырь ♣')).toBeInTheDocument();
});

it('uses finish when the defender is taking instead of calling the cards beaten', () => {
  render(
    <MemoryRouter>
      <MultiDurakTable
        view={{
          ...base,
          game: { ...base.game!, taking: true, phase: 'throw', actions: [{ type: 'pass' }] },
        }}
        busy={false}
        error={null}
        now={1000}
        onCommand={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Завершить' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Борис берёт. Заверши ход.');
});
it('does not ask an empty hand to throw in at the end of the game', () => {
  render(
    <MemoryRouter>
      <MultiDurakTable
        view={{
          ...base,
          game: {
            ...base.game!,
            hand: [],
            deckCount: 0,
            phase: 'throw',
            actions: [{ type: 'pass' }],
          },
        }}
        busy={false}
        error={null}
        now={1000}
        onCommand={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: 'Бито' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Завершаем заход');
});

it.each([2, 3, 4, 5, 6])('shows menu trump only at a six-player table (%i seats)', capacity => {
  const seats = Array.from({ length: capacity }, (_, i) => ({ ...base.seats[0]!, userId: String(i), displayName: `Player ${i}` }));
  render(<MemoryRouter><MultiDurakTable view={{ ...base, capacity, seats }} busy={false} error={null} now={1000} onCommand={vi.fn()} /></MemoryRouter>);
  const menu = screen.getByRole('region', { name: 'Меню игры' });
  if (capacity === 6) expect(within(menu).getByText('Козырь')).toBeInTheDocument();
  else expect(within(menu).queryByText('Козырь')).not.toBeInTheDocument();
});

it('keeps the countdown notice above the table with no lower readiness container',()=>{
 render(<MemoryRouter><MultiDurakTable view={{...base,game:null,status:'countdown',countdownAt:4000,ready:['a','b']}} userId="a" busy={false} error={null} now={1000} onCommand={()=>{}}/></MemoryRouter>);
 expect(screen.getAllByText('Игра начинается')).toHaveLength(1);
 expect(document.querySelector('.durak-ready-actions')).toBeNull();
 expect(document.querySelector('.durak-controls')).toBeNull();
});
it.each([true,false])('names the defender taking cards and offers valid choices (throw=%s)',canThrow=>{
 const game={...base.game!,phase:'throw' as const,taking:true,table:[{attack:card}],actions:[{type:'pass' as const},...(canThrow?[{type:'play' as const,cardId:card.id}]:[])]};
 render(<MemoryRouter><MultiDurakTable view={{...base,game}} userId="a" busy={false} error={null} now={1000} onCommand={()=>{}}/></MemoryRouter>);
 expect(screen.getByRole('status')).toHaveTextContent(canThrow?'Борис берёт. Подкинь или заверши ход.':'Борис берёт. Заверши ход.');
});

it('allows scrolling the hand while card actions are disabled', () => {
  const send = vi.fn();
  render(
    <MemoryRouter>
      <MultiDurakTable view={base} busy={true} error={null} now={1000} onCommand={send} />
    </MemoryRouter>,
  );
  const hand = screen.getByRole('group', { name: 'Твои карты' });
  expect(within(hand).getByRole('button')).toBeDisabled();
  Object.defineProperties(hand, { scrollWidth: { value: 900 }, clientWidth: { value: 400 } });
  fireEvent.wheel(hand, { deltaY: 3, deltaMode: 1 });
  expect(hand.scrollLeft).toBe(48);
  fireEvent.wheel(hand, { deltaY: 40, ctrlKey: true });
  fireEvent.wheel(hand, { deltaY: 10, deltaX: 100 });
  expect(hand.scrollLeft).toBe(48);
  expect(send).not.toHaveBeenCalled();
});
it('keeps early finishers as spectators and shows standings only on completion', async () => {
  const won = {
    ...base,
    game: { ...base.game!, result: 'won', hand: [] },
    seats: base.seats.map((s, i) => (i ? s : {
      ...s, status: 'won', place: 1, avatarUrl: '/bar/cards/avatar-v2.webp',
    })),
  };
  const ui = (view: RoomView) => (
    <MemoryRouter>
      <MultiDurakTable view={view} busy={false} error={null} now={1000} onCommand={vi.fn()} />
    </MemoryRouter>
  );
  const { rerender } = render(ui(won));
  const rows = await screen.findAllByRole('listitem');
  expect(rows[0]!.querySelector('img')).toHaveAttribute('src', '/bar/cards/avatar-v2.webp');
  expect(rows[1]!.querySelector('.user-avatar__initial')).toHaveAttribute('data-initial', 'Б');
  fireEvent.click(screen.getByRole('button', { name: 'Наблюдать' }));
  expect(screen.queryByText('Итоги партии')).not.toBeInTheDocument();
  rerender(
    ui({
      ...won,
      status: 'ended',
      seats: won.seats.map((s, i) => ({
        ...s,
        place: [1, 3, 2][i]!,
        status: i === 1 ? 'lost' : 'won',
      })),
    }),
  );
  await waitFor(() => expect(screen.getByText('Итоги партии')).toBeVisible());
  expect(screen.getAllByRole('listitem').map((row) =>
    row.querySelector('.user-avatar__initial')?.getAttribute('data-initial'),
  )).toEqual(['А', 'Е', 'Б']);
  expect(screen.getAllByRole('listitem').map((n) => n.textContent)).toEqual([
    '1АлександрПобеда',
    '2ЕгорПобеда',
    '3БорисС картами',
  ]);
});
it('marks only the live turn, and distinguishes the defender when someone else throws', () => {
  const ui = (turn: number, phase: 'throw' | 'defend') => (
    <MemoryRouter>
      <MultiDurakTable
        view={{ ...base, game: { ...base.game!, phase, turn } }}
        busy={false}
        error={null}
        now={1000}
        onCommand={vi.fn()}
      />
    </MemoryRouter>
  );
  const { container, rerender } = render(ui(2, 'throw'));
  const active = () => container.querySelectorAll('.durak-multi-seat[aria-current="step"]');
  expect(active()).toHaveLength(1);
  expect(active()[0]).toHaveTextContent('Егор');
  expect(screen.queryByText('Ход')).not.toBeInTheDocument();
  expect(container.querySelector('[data-defender="true"]')).toHaveTextContent('Борис');
  rerender(ui(1, 'defend'));
  expect(active()).toHaveLength(1);
  expect(active()[0]).toHaveTextContent('Борис');
});

it.each([
  ['bar_game_limit', ['a'], 'Александр'],
  ['card_rematch_limit', ['b'], 'Борис'],
  ['card_rematch_limit', ['b', 'a'], 'Александр, Борис'],
] as const)('explains a blocked rematch and leaves editing available (%s)', async (code, limitedPlayerIds, text) => {
  const request = vi.spyOn(rooms, 'createParty').mockRejectedValue(new ApiError(409, code, '', { limitedPlayerIds }));
  try {
    const view: RoomView = {
      ...base,
      status: 'ended',
      game: { ...base.game!, result: 'won' },
      seats: base.seats.map((s, i) => ({ ...s, status: i === 2 ? 'lost' : 'won', place: i + 1 })),
    };
    render(
      <MemoryRouter>
        <MultiDurakTable view={view} busy={false} error={null} now={1000} onCommand={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByText('Реванш тем же составом'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Закончились попытки на игры с персонажами');
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.getByText('Изменить состав')).toBeEnabled();
  } finally {
    request.mockRestore();
  }
});
