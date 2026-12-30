import { randomInt } from 'node:crypto';
import { durakTable, visitorCharacters, type durak } from '@hockey/game-core';
import type { PoolClient } from 'pg';
import { AppError } from '../plugins/errors.js';
import { admitVisitorGame, assertVisitorAttempt } from './visitorService.js';
import type { Room } from './durakRooms.js';

export type Character = (typeof visitorCharacters)[number];
export const names: Record<Character, string> = {
  maria: 'Мария',
  grigory: 'Григорий',
  arsenich: 'Арсенич',
  veronika: 'Вероника',
  timofey: 'Тимофей',
  daria: 'Дарья',
  oleg: 'Олег',
};
export type Party = {
  open: boolean;
  removed: string[];
  replacements: Record<string, string>;
  failure?: string | { limitedPlayerIds: string[] };
};
export type PartyCommand =
  | { type: 'fill' | 'edit' | 'fast' }
  | { type: 'bot'; character: Character | 'random'; replace?: string }
  | { type: 'remove'; seat: string }
  | { type: 'open'; open: boolean }
  | { type: 'stats'; paused: boolean };

export function shuffleSeats(seats: string[], draw: (bound: number) => number = randomInt) {
  for (let i = seats.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [seats[i], seats[j]] = [seats[j]!, seats[i]!];
  }
}

export const bot = (seat: string) => seat.startsWith('bot:');
export const characterOf = (seat: string) => seat.slice(4) as Character;
export const humans = (room: Room) => room.seats.filter((s) => !bot(s));
export const solo = (room: Room) => humans(room).length === 1;
export const cost = (room: Room, replacing?: string) =>
  room.seats.some((s) => bot(s) && s !== replacing) ? 1 : 0;
export const unavailable = () =>
  new AppError('card_unavailable', 'Сейчас это действие недоступно.', 409);
export const full = () => new AppError('card_full', 'Свободных мест нет.', 409);
export function resetConsent(room: Room) {
  room.status = 'waiting';
  room.proposed = false;
  room.ready = [];
  room.readyUntil = null;
  room.countdownAt = null;
  if (room.party) delete room.party.failure;
}
// A new human or a cheaper lineup does not invalidate existing players' consent.
function updateWaitingParty(room: Room, previousCost: number) {
  const ready = room.status === 'waiting' && cost(room) <= previousCost ? room.ready : [];
  resetConsent(room);
  room.ready = ready.filter(id => id !== room.owner && room.seats.includes(id));
}
export async function reservations(client: PoolClient, id: string, room: Room) {
  const rows = (
    await client.query<{ receiver_id: string }>(
      "select receiver_id from bar_card_invites where room_id=$1 and status='pending'",
      [id],
    )
  ).rows;
  const targets = rows.map((r) => r.receiver_id);
  const replacements = room.party!.replacements;
  // A reserved character stays in the seat until acceptance. Expiry needs no compensating write.
  for (const key of Object.keys(replacements)) if (!targets.includes(key)) delete replacements[key];
  return {
    targets,
    reserved: Object.values(replacements),
    free: room.capacity - room.seats.length - targets.filter((t) => !replacements[t]).length,
  };
}
async function checkFirstCharacter(client: PoolClient, room: Room, now: number) {
  const limitedPlayerIds: string[] = [];
  // The visitor check can initialize a daily account. A preview must not persist those writes.
  await client.query('savepoint check_character');
  for (const player of humans(room).sort()) {
    try {
      await assertVisitorAttempt(client, player, 'maria', now);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'bar_game_limit') throw error;
      limitedPlayerIds.push(player);
    }
  }
  await client.query('rollback to savepoint check_character');
  await client.query('release savepoint check_character');
  if (limitedPlayerIds.length) {
    throw new AppError('card_character_limit', 'Закончились попытки на игры с персонажами.', 409, {
      limitedPlayerIds,
    });
  }
}

export async function editParty(
  client: PoolClient,
  id: string,
  room: Room,
  user: string,
  command: PartyCommand,
  now: number,
) {
  if (command.type === 'stats') {
    if (
      !solo(room) ||
      room.status !== 'playing' ||
      room.game?.status[room.seats.indexOf(user)] !== 'playing'
    )
      throw unavailable();
    if (command.paused && room.deadline != null) {
      room.remaining = Math.max(0, room.deadline - now);
      room.deadline = null;
    } else if (!command.paused && room.remaining != null) {
      room.deadline = now + room.remaining;
      delete room.remaining;
    }
    return;
  }
  if (command.type === 'fast') {
    if (
      room.status !== 'playing' ||
      !room.game ||
      room.seats.some((s, i) => !bot(s) && room.game!.status[i] === 'playing')
    )
      throw unavailable();
    room.fast = true;
    room.deadline = now;
    return;
  }
  if (room.owner !== user) throw new AppError('forbidden', 'Состав меняет создатель стола.', 403);
  const party = room.party;
  if (!party || room.game) throw unavailable();
  const previousCost = cost(room);
  const { reserved, free } = await reservations(client, id, room);
  if (command.type === 'open') {
    party.open = command.open;
    if (!party.open) {
      await client.query(
        "update bar_card_invites set status='cancelled' where room_id=$1 and status='pending'",
        [id],
      );
      party.replacements = {};
    }
  } else if (command.type === 'remove') {
    if (
      command.seat === user ||
      !room.seats.includes(command.seat) ||
      reserved.includes(command.seat)
    )
      throw unavailable();
    room.seats = room.seats.filter((s) => s !== command.seat);
    if (!bot(command.seat)) {
      party.removed.push(command.seat);
      await client.query('delete from bar_card_room_players where room_id=$1 and user_id=$2', [
        id,
        command.seat,
      ]);
    }
  } else if (command.type === 'bot' || command.type === 'fill') {
    const replace = command.type === 'bot' ? command.replace : undefined;
    if (replace && (!bot(replace) || !room.seats.includes(replace) || reserved.includes(replace)))
      throw unavailable();
    if (!replace && free <= 0) throw full();
    if (!previousCost) await checkFirstCharacter(client, room, now);
    for (let i = 0; i < (command.type === 'fill' ? free : 1); i++) {
      const options = visitorCharacters.filter((key) => !room.seats.includes('bot:' + key));
      const key =
        command.type === 'bot' && command.character !== 'random'
          ? command.character
          : options[randomInt(options.length)]!;
      if (!options.includes(key))
        throw new AppError('card_duplicate', 'Персонаж уже за столом.', 409);
      if (replace) room.seats[room.seats.indexOf(replace)] = 'bot:' + key;
      else room.seats.push('bot:' + key);
    }
  }
  updateWaitingParty(room, previousCost);
}

export async function chargeParty(client: PoolClient, id: string, room: Room, now: number) {
  if (!cost(room)) return true;
  await client.query('savepoint deal');
  const limitedPlayerIds: string[] = [];
  // Keep the lock order stable and check everyone before rolling back the deal.
  for (const user of humans(room).sort()) {
    try {
      await admitVisitorGame(client, user, 'maria', id, now);
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'bar_game_limit') throw err;
      limitedPlayerIds.push(user);
    }
  }
  if (limitedPlayerIds.length) {
    await client.query('rollback to savepoint deal');
    resetConsent(room);
    room.party!.failure = { limitedPlayerIds };
  }
  await client.query('release savepoint deal');
  return !limitedPlayerIds.length;
}

const styles = {
  maria: {
    trump: 14,
    throwLimit: 13,
    pairs: 3,
    pressure: 0,
    lines: [
      'Попробуем с этой.',
      'К этой паре есть ещё одна.',
      'Крыто. Считаем дальше.',
      'Заберу. Есть план.',
    ],
  },
  grigory: {
    trump: 6,
    throwLimit: 30,
    pairs: 5,
    pressure: 0,
    lines: ['Ну, поехали!', 'А вот ещё вдогонку!', 'И это отбил!', 'Ох, нахватался!'],
  },
  arsenich: {
    trump: 24,
    throwLimit: 12,
    pairs: 4,
    pressure: 0,
    lines: [
      'Начнём с малого.',
      'С парой надёжнее.',
      'Козыри ещё пригодятся.',
      'Приберегу на потом.',
    ],
  },
  veronika: {
    trump: 18,
    throwLimit: 9,
    pairs: 1,
    pressure: 0,
    lines: ['Пока так.', 'Только одну.', 'Всё под контролем.', 'Лучше возьму.'],
  },
  timofey: {
    trump: 13,
    throwLimit: 14,
    pairs: 2,
    pressure: 0,
    lines: ['Помню, что вышло.', 'Ранг совпал.', 'Минус ещё одна.', 'Пересчитаю.'],
  },
  daria: {
    trump: 3,
    throwLimit: 22,
    pairs: 0,
    pressure: 2,
    lines: ['А если так?', 'Рискнём!', 'Получилось!', 'Эх, была не была!'],
  },
  oleg: {
    trump: 8,
    throwLimit: 18,
    pairs: 2,
    pressure: 1.6,
    lines: ['Держи!', 'Дожимаем!', 'Легко!', 'Заберу и отыграюсь.'],
  },
};
export type PublicTurn = {
  hand: durak.Card[];
  discard: durak.Card[];
  trump: durak.Suit;
  deckCount: number;
  phase: durakTable.TableGame['phase'];
  actions: durakTable.TableAction[];
};
export function chooseMove(who: Character, turn: PublicTurn) {
  const style = styles[who];
  const options = turn.actions
    .flatMap((action) => {
      if (!('cardId' in action)) return [];
      const c = turn.hand.find((card) => card.id === action.cardId)!;
      const pair = turn.hand.some((card) => card !== c && card.rank === c.rank);
      const spent =
        who === 'timofey'
          ? turn.discard.filter((card) => card.suit === c.suit && card.rank > c.rank).length
          : 0;
      const price = c.rank + (c.suit === turn.trump ? style.trump : 0);
      const score =
        action.type === 'beat'
          ? price
          : price - style.pressure * c.rank - (pair ? style.pairs : 0) - spent * 2;
      return [{ action, price, score }];
    })
    .sort((a, b) => a.score - b.score);
  const best = options[0];
  if (!best) return turn.actions[0]!;
  if (turn.deckCount && turn.hand.length > 1) {
    if (turn.phase === 'throw' && best.price > style.throwLimit) return { type: 'pass' } as const;
    if (turn.phase === 'defend' && best.price >= 30 && (who === 'arsenich' || who === 'veronika'))
      return { type: 'take' } as const;
  }
  return best.action;
}
export function botMove(g: durakTable.TableGame, seat: string) {
  return chooseMove(bot(seat) ? characterOf(seat) : 'maria', {
    hand: g.hands[g.turn]!,
    discard: g.discard,
    trump: g.trump,
    deckCount: g.deck.length,
    phase: g.phase,
    actions: durakTable.legal(g, g.turn),
  });
}
export function recordTurn(
  room: Room,
  before: durakTable.TableGame,
  after: durakTable.TableGame,
  actor: number,
  action: durakTable.TableAction | null,
  now: number,
) {
  const seat = room.seats[actor]!;
  if (
    bot(seat) &&
    action &&
    action.type !== 'pass' &&
    !room.fast &&
    (!room.line || now - room.line.at >= 12000)
  ) {
    const index =
      action.type === 'take' ? 3 : action.type === 'beat' ? 2 : before.phase === 'throw' ? 1 : 0;
    const key = characterOf(seat);
    room.line = {
      at: now,
      seat,
      text: styles[key].lines[index]!,
      reaction: ['🤔', '🔥', '👏', '😅'][index]!,
    };
  }
  // Resolve simultaneous exits by the order of the last cards played in this bout.
  if (before.hands[actor]!.length && !after.hands[actor]!.length && action)
    (room.emptyOrder ??= []).push(actor);
  const order = [...new Set([...(room.emptyOrder ?? []), ...room.seats.map((_, i) => i)])];
  for (const i of order)
    if (before.status[i] === 'playing' && after.status[i] === 'won') (room.finish ??= []).push(i);
  if (after.bout !== before.bout || after.phase === 'ended') room.emptyOrder = [];
  if (after.phase === 'ended') {
    for (const status of ['lost', 'left'])
      for (const i of order) if (after.status[i] === status) (room.finish ??= []).push(i);
  }
}
export function duration(room: Room, g: durakTable.TableGame) {
  return room.fast ? 0 : bot(room.seats[g.turn]!) ? 1400 : durakTable.turnDuration(g);
}
