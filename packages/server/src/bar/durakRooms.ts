import { controlled, offline, reconnectMs, turnEnds } from './durakPresence.js';
import { resetCardReactions } from './cardReactionState.js';
import {createDurakAchievementTelemetry,observeDurakTableTransition,qualifiersForDurakPlayer,type DurakAchievementTelemetry} from './durakAchievementAdapter.js';
import {observeBarFeats,recordBarGameResult} from '../achievements/barProgress.js';
import {BAR_INVITATION_MS} from './invitationDeadline.js';
import { createBarInviteMessage, queueDuelResult } from './inviteChat.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { type durak, durakTable } from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { assertFree, cardTransaction, clearNewGameWaiting, inviteCards } from './durakService.js';

import { assertVisitorAttempt } from './visitorService.js';
import { assertBarGameAccess } from './gameAccess.js';
import {
  bot,
  botMove,
  chargeParty,
  shuffleSeats,
  characterOf,
  cost,
  duration,
  editParty,
  full,
  humans,
  names,
  recordTurn,
  reservations,
  resetConsent,
  solo,
  unavailable,
  type Party,
  type PartyCommand,
} from './durakParty.js';

export type Room = {
  nextRoom?: string;
  party?: Party;
  seen?: Record<string, number>;
  remaining?: number;
  finish?: number[];
  emptyOrder?: number[];
  fast?: boolean;
  line?: { at: number; seat: string; text: string; reaction: string };
  achievementStartedAt?: number;
  achievementTelemetry?: DurakAchievementTelemetry;
  seats: string[];
  capacity: number;
  formats?: number[];
  flexibleInvites?: boolean;
  owner: string;
  status: 'waiting' | 'confirming' | 'countdown' | 'playing' | 'ended';
  readyUntil?: number | null;
  searchUntil: number | null;
  countdownAt: number | null;
  proposed: boolean;
  ready: string[];
  readyFromRevision?: number;
  revision: number;
  game: durakTable.TableGame | null;
  deadline: number | null;
  redirect?: string;
};
export type RoomCommand =
  | PartyCommand
  | { type: 'leave' | 'renew' | 'pause' | 'propose' | 'start' | 'ready' }
  | { type: 'move'; action: durakTable.TableAction };
export type RoomView = {
  party?: boolean;
  open?: boolean;
  free?: number;
  cost?: number;
  failure?: string;
  solo?: boolean;
  paused?: boolean;
  fast?: boolean;
  line?: Room['line'];
  id: string;
  owner: string;
  capacity: number;
  formats: number[];
  status: Room['status'];
  searchUntil: number | null;
  countdownAt: number | null;
  proposed: boolean;
  ready: string[];
  readyUntil: number | null;
  revision: number;
  serverNow: number;
  seats: {
    character?: string;
    place?: number;
    computer?: boolean;
    reserved?: boolean;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    count: number;
    status: string;
  }[];
  pending: string[];
  invitations: { replace?: string; id: string; userId: string; displayName: string; avatarUrl: string | null }[];
  left?: boolean;
  game: null | {
    player: number;
    hand: durak.Card[];
    deckCount: number;
    trump: durak.Suit;
    trumpCard: durak.Card;
    attacker: number;
    defender: number;
    turn: number;
    table: durak.Pair[];
    phase: durakTable.TableGame['phase'];
    taking: boolean;
    deadline: number | null;
    actions: durakTable.TableAction[];
    result: string | null;
  };
};
const random = () => randomInt(0, 0x100000000) / 0x100000000;
const roomFormats = (room: Room) => room.formats ?? [room.capacity];
function compatibleFormats(room: Room, formats: number[], seats: number) {
  return roomFormats(room).filter((n) => formats.includes(n) && n >= seats);
}
function setFormats(room: Room, formats: number[]) {
  room.formats = formats;
  room.capacity = formats.includes(room.seats.length) ? room.seats.length : Math.max(...formats);
}
async function observeRoom(client:PoolClient,id:string,data:Room,before:durakTable.TableGame,after:durakTable.TableGame,actor:number,action:durakTable.TableAction|null,now:number) {
  recordTurn(data, before, after, actor, action, now);
  if(before.phase!=='ended'&&after.phase==='ended'&&data.seats.length===2&&!cost(data)){
    const winner=after.status.every(status=>status==='won')?'draw':after.status[0]==='won'?0:1;
    queueDuelResult(client,{id,kind:'cards',a:data.seats[0]!,b:data.seats[1]!,winner,stars:0});
  }
  if(before.turn!==after.turn)await resetCardReactions(client,'room',id);
  const telemetry=data.achievementTelemetry;
  if(!telemetry||data.achievementStartedAt===undefined)return;
  if(action)observeDurakTableTransition(telemetry,before,after,actor,action);
  for(let p=0;p<data.seats.length;p++) {
    if (bot(data.seats[p]!)) continue;
    const won=after.status[p]==='won'&&action!==null;
    const q=telemetry.participated[p]?qualifiersForDurakPlayer(telemetry,p,won):{};
    await observeBarFeats(
      client,
      data.seats[p]!,
      `room:${id}:${after.revision}:${p}`,
      new Date(now),
      q,
      cost(data) ? 'character' : 'online',
      { key: `room:${id}`, startedAt: new Date(data.achievementStartedAt) },
    );
  }
  for(let p=0;p<data.seats.length;p++) {
    if (bot(data.seats[p]!)) continue;
    if(before.status[p]!=='playing'||after.status[p]==='playing')continue;
    const won=after.status[p]==='won';
    await recordBarGameResult(client, {
      eventId: `room:${id}`,
      game: 'durak',
      mode: cost(data) ? 'character' : 'online',
      startedAt: new Date(data.achievementStartedAt),
      occurredAt: new Date(now),
      eligible: action !== null,
      participants: [
        {
          userId: data.seats[p]!,
          opponentId: data.seats
            .filter((_, i) => i !== p)
            .slice()
            .sort()
            .join(':'),
          won,
          eligible: telemetry.participated[p] === true,
          qualifiers: qualifiersForDurakPlayer(telemetry, p, won && action !== null),
        },
      ],
    });
  }
}
async function save(client: PoolClient, id: string, data: Room, now: number, readyOnly = false) {
  // Concurrent guests may have seen the same revision. Never carry that window across edits.
  if (!readyOnly) delete data.readyFromRevision;
  await client.query('update bar_card_rooms set data=$2,ended_at=$3 where id=$1', [
    id,
    JSON.stringify(data),
    data.status === 'ended' ? new Date(now) : null,
  ]);
  if (data.status === 'ended') {
    if (data.game && cost(data))
      await client.query(
        "update bar_visitor_receipts set payload=jsonb_build_object('finished',true) where id=$1 and user_id=any($2::uuid[]) and kind='game'",
        [id, humans(data)],
      );
    await client.query('delete from bar_card_room_players where room_id=$1', [id]);
    await client.query(
      "update bar_card_invites set status='cancelled' where room_id=$1 and status='pending'",
      [id],
    );
  } else if (data.game) {
    const inactive = data.seats.filter((s, i) => !bot(s) && data.game!.status[i] !== 'playing');
    if (inactive.length)
      await client.query(
        'delete from bar_card_room_players where room_id=$1 and user_id=any($2::uuid[])',
        [id, inactive],
      );
  }
}
export async function reconcileRoom(
  client: PoolClient,
  id: string,
  data: Room,
  now: number,
): Promise<Room> {
  let dirty = false;
  if (data.status === 'confirming' && data.readyUntil != null && now >= data.readyUntil) {
    if (data.party) resetConsent(data);
    else data.status = 'ended';
    data.readyUntil = null;
    data.revision++;
    dirty = true;
  }
  if (data.status === 'countdown' && data.countdownAt !== null && data.countdownAt <= now) {
    if (!(await chargeParty(client, id, data, now))) {
      data.revision++;
      await save(client, id, data, now);
      return data;
    }
    data.capacity = data.seats.length;
    data.formats = [data.capacity];
    data.seen = Object.fromEntries(humans(data).map((s) => [s, data.countdownAt!]));
    if (data.seats.length > 2) shuffleSeats(data.seats);
    data.game = durakTable.createTable(data.seats.length, random);
    data.achievementStartedAt=now;
    data.achievementTelemetry=createDurakAchievementTelemetry(data.game);
    data.deadline = data.countdownAt + duration(data, data.game);
    data.status = 'playing';
    data.searchUntil = null;
    data.revision++;
    dirty = true;
    await client.query(
      "update bar_card_invites set status='cancelled' where room_id=$1 and status='pending'",
      [id],
    );
  }
  for (let i = 0; i < 150 && data.status === 'playing' && data.deadline != null; i++) {
    const seat = data.seats[data.game!.turn]!;
    const seen = data.seen?.[seat];
    const takeover = controlled(seen, now);
    if (data.deadline > now) break;
    // A disconnected player's next action waits for the full reconnect grace period.
    if (
      seen != null &&
      !takeover &&
      offline(seen, now) &&
      !durakTable.automaticAction(data.game!)
    ) {
      data.deadline = seen + reconnectMs;
      dirty = true;
      break;
    }
    const action =
      bot(seat) || takeover ? botMove(data.game!, seat) : durakTable.timeout(data.game!);
    if (!action) break;
    const before = data.game!;
    data.game = durakTable.apply(before, before.turn, action);
    await observeRoom(client, id, data, before, data.game, before.turn, action, now);
    data.deadline = nextDeadline(data, data.game, now);
    data.revision++;
    dirty = true;
    if (data.game.phase === 'ended') {
      data.status = 'ended';
      data.deadline = null;
    }
  }
  if (dirty) await save(client, id, data, now);
  return data;
}
async function load(client: PoolClient, id: string, now: number) {
  const row = await client.query<{ data: Room }>('select data from bar_card_rooms where id=$1', [
    id,
  ]);
  if (!row.rows[0]) throw new AppError('not_found', 'Стол не найден.', 404);
  return reconcileRoom(client, id, row.rows[0].data, now);
}
async function resolveRoomId(client: PoolClient, user: string, id: string): Promise<string> {
  for (let i = 0; i < 64; i++) {
    const row = await client.query<{ data: Room }>('select data from bar_card_rooms where id=$1', [
      id,
    ]);
    const data = row.rows[0]?.data;
    if (!data || !data.seats.includes(user))
      throw new AppError('not_found', 'Стол не найден.', 404);
    if (!data.redirect) return id;
    id = data.redirect;
  }
  throw new AppError('card_redirect', 'Обнови страницу стола.', 409);
}
async function matchSearchingRooms(client: PoolClient, now: number) {
  const rows = await client.query<{ id: string; data: Room }>(
    "select r.id,r.data from bar_card_rooms r where ended_at is null and data->>'status'='waiting' and not exists(select 1 from bar_card_room_players p join users u on u.id=p.user_id where p.room_id=r.id and not (u.amateur_onboarding_completed or u.amateur_access_preserved)) and (data->>'searchUntil')::bigint>$1 and not exists(select 1 from bar_card_invites i where i.room_id=r.id and i.status='pending') order by created_at,id",
    [now],
  );
  for (let i = 0; i < rows.rows.length; i++) {
    const target = rows.rows[i]!;
    if (target.data.status !== 'waiting' || target.data.proposed) continue;
    for (let j = i + 1; j < rows.rows.length; j++) {
      const source = rows.rows[j]!;
      const formats = compatibleFormats(
        target.data,
        roomFormats(source.data),
        target.data.seats.length + source.data.seats.length,
      );
      if (source.data.status !== 'waiting' || source.data.proposed || !formats.length) continue;
      target.data.seats.push(...source.data.seats);
      setFormats(target.data, formats);
      target.data.ready = [];
      target.data.revision++;
      await client.query('update bar_card_room_players set room_id=$1 where room_id=$2', [
        target.id,
        source.id,
      ]);
      source.data.status = 'ended';
      source.data.redirect = target.id;
      source.data.revision++;
      await save(client, source.id, source.data, now);
      if (target.data.seats.length === target.data.capacity) startCountdown(target.data, now);
      await save(client, target.id, target.data, now);
      if (target.data.seats.length === target.data.capacity) break;
    }
  }
}
/** Releases a waiting legacy seat made inaccessible by novice restrictions. */
export async function releaseRestrictedWaitingRoom(client: PoolClient, user: string, now: number) {
  const room = await currentRoom(client, user, now);
  if (!room || room.data.status !== 'waiting') return;
  const data = await load(client, room.id, now);
  if (data.status !== 'waiting') return;
  data.seats = data.seats.filter(player => player !== user);
  data.ready = data.party ? data.ready.filter(p => p !== user) : [];
  data.proposed = false;
  data.countdownAt = null;
  data.readyUntil = null;
  data.status = humans(data).length ? 'waiting' : 'ended';
  if (data.owner === user) {
    data.owner = humans(data)[0] ?? user;
    data.ready = data.ready.filter(p => p !== data.owner);
    data.searchUntil = null;
  }
  await client.query('delete from bar_card_room_players where user_id=$1 and room_id=$2', [user, room.id]);
  await client.query("update bar_card_invites set status='cancelled' where room_id=$1 and sender_id=$2 and status='pending'", [room.id, user]);
  data.revision++;
  await save(client, room.id, data, now);
}
export async function currentRoom(client: PoolClient, user: string, now: number) {
  const rows = await client.query<{ id: string; data: Room }>(
    'select r.id,r.data from bar_card_room_players p join bar_card_rooms r on r.id=p.room_id where p.user_id=$1',
    [user],
  );
  const row = rows.rows[0];
  if (!row) return null;
  const data = await reconcileRoom(client, row.id, row.data, now);
  if (
    data.status === 'ended' ||
    (data.game && data.game.status[data.seats.indexOf(user)] !== 'playing')
  )
    return null;
  return { id: row.id, data };
}
async function view(
  client: PoolClient,
  user: string,
  id: string,
  data: Room,
  now: number,
): Promise<RoomView> {
  const rows = await client.query<{ id: string; display_name: string; avatar_url: string | null }>(
    'select id,display_name,avatar_url from users where id=any($1::uuid[])',
    [humans(data)],
  );
  const player = data.seats.indexOf(user);
  const g = data.game;
  const invited = await client.query<{ id: string; receiver_id: string; display_name: string; avatar_url: string | null }>(
    "select i.id,i.receiver_id,u.display_name,u.avatar_url from bar_card_invites i join users u on u.id=i.receiver_id where i.room_id=$1 and i.status='pending' order by i.created_at",
    [id],
  );
  const reserved = data.party ? await reservations(client, id, data) : null;
  const failure = data.party?.failure;
  const limitMessage = 'Закончились попытки на игры с персонажами';
  const limitedNames = failure && typeof failure !== 'string'
    ? humans(data)
        .filter((uid) => failure.limitedPlayerIds.includes(uid))
        .map((uid) => rows.rows.find((row) => row.id === uid)?.display_name || 'Игрок')
    : [];
  return {
    id,
    ...(data.party
      ? {
          party: true,
          open: data.party.open,
          free: reserved!.free,
          ...(limitedNames.length
            ? { failure: limitMessage + '\n' + limitedNames.join(', ') }
            : typeof failure === 'string' ? { failure: limitMessage } : {}),
        }
      : {}),
    cost: cost(data),
    solo: solo(data),
    paused: data.remaining != null,
    fast: !!data.fast,
    ...(data.line && now - data.line.at < 4000 ? { line: data.line } : {}),
    owner: data.owner,
    capacity: data.capacity,
    formats: roomFormats(data),
    status: data.status,
    searchUntil: data.searchUntil,
    countdownAt: data.countdownAt,
    proposed: data.proposed,
    ready: data.ready,
    readyUntil: data.readyUntil ?? null,
    revision: data.revision,
    serverNow: now,
    seats: data.seats.map((userId, index) => ({
      userId,
      ...(bot(userId)
        ? { character: characterOf(userId), reserved: reserved?.reserved.includes(userId) ?? false }
        : {}),
      ...(data.finish?.includes(index) ? { place: data.finish.indexOf(index) + 1 } : {}),
      computer: !!g && g.status[index] === 'playing' && controlled(data.seen?.[userId], now),
      displayName: bot(userId)
        ? names[characterOf(userId)]
        : rows.rows.find((r) => r.id === userId)!.display_name,
      avatarUrl: bot(userId)
        ? '/bar/cards/' +
          (userId === 'bot:maria' ? '' : characterOf(userId) + '-') +
          'avatar-v2.webp'
        : rows.rows.find((r) => r.id === userId)!.avatar_url,
      count: g?.hands[index]?.length ?? 0,
      status: g?.status[index] ?? 'waiting',
    })),
    pending: invited.rows.map((i) => i.receiver_id),
    invitations: invited.rows.map((i) => ({
      id: i.id,
      ...(data.party?.replacements[i.receiver_id] ? { replace: data.party.replacements[i.receiver_id]! } : {}),
      userId: i.receiver_id,
      displayName: i.display_name,
      avatarUrl: i.avatar_url,
    })),
    game: g
      ? {
          player,
          hand: g.hands[player]!,
          deckCount: g.deck.length,
          trump: g.trump,
          trumpCard: g.trumpCard,
          attacker: g.attacker,
          defender: g.defender,
          turn: g.turn,
          table: g.table,
          phase: g.phase,
          taking: g.taking,
          deadline: data.deadline,
          actions: data.remaining != null ? [] : durakTable.legal(g, player),
          result: g.status[player] === 'playing' ? null : g.status[player]!,
        }
      : null,
  };
}
export function startCountdown(data: Room, now: number) {
  if (!humans(data).every((p) => data.ready.includes(p))) {
    data.status = 'confirming';
    data.readyUntil = now + 60000;
    data.searchUntil = null;
    data.countdownAt = null;
    return;
  }
  data.readyUntil = null;
  if (!data.party) {
    data.capacity = data.seats.length;
    data.formats = [data.capacity];
  }
  data.status = 'countdown';
  data.countdownAt = now + 5000;
  data.searchUntil = null;
}
export async function joinCardRoom(pool: Pool, user: string, selected: number | number[], searching = true) {
  return cardTransaction(pool, (client, now) => joinCardRoomInTransaction(client, user, selected, searching, now));
}
async function joinCardRoomInTransaction(client: PoolClient, user: string, selected: number | number[], searching: boolean, now: number, allowPrivateFormats = false, party = false) {
    const formats = [...new Set(Array.isArray(selected) ? selected : [selected])].sort(
      (a, b) => a - b,
    );
    if (
      !formats.length ||
      formats.some((n) => !Number.isInteger(n) || n < 2 || n > 6) ||
      (!searching && formats.length !== 1 && !allowPrivateFormats)
    )
      throw new AppError('card_format', 'Выбери от 2 до 6 игроков.', 400);
    const capacity = Math.max(...formats);
    const own = await currentRoom(client, user, now);
    if (own) {
      if (
        !!own.data.party !== party ||
        own.data.status === 'playing' ||
        !compatibleFormats(own.data, formats, own.data.seats.length).length
      )
        throw new AppError('card_busy', 'Ты уже за другим столом.', 409);
      return { roomId: own.id };
    }
    await assertFree(client, user, now);
    const pending = await client.query(
      "select id from bar_card_invites where (sender_id=$1 or receiver_id=$1) and status='pending'",
      [user],
    );
    if (pending.rowCount) throw new AppError('card_waiting', 'Сначала ответь на приглашение.', 409);
    const queued = await client.query('select user_id from bar_card_queue where user_id=$1', [
      user,
    ]);
    if (queued.rowCount) throw new AppError('card_waiting', 'Сначала останови текущий поиск.', 409);
    if (searching) {
      const candidates = await client.query<{ id: string; data: Room }>(
        "select id,data from bar_card_rooms where ended_at is null and data->>'status'='waiting' and not exists(select 1 from bar_card_room_players p join users u on u.id=p.user_id where p.room_id=bar_card_rooms.id and not (u.amateur_onboarding_completed or u.amateur_access_preserved)) order by created_at,id",
      );
      for (const row of candidates.rows) {
        const r = row.data;
        const reserved = await client.query(
          "select id from bar_card_invites where room_id=$1 and status='pending'",
          [row.id],
        );
        const common = compatibleFormats(r, formats, r.seats.length + reserved.rowCount! + 1);
        if (r.proposed || r.searchUntil === null || r.searchUntil <= now || !common.length)
          continue;
        r.seats.push(user);
        setFormats(r, common);
        r.ready = [];
        r.revision++;
        await clearNewGameWaiting(client, [user]);
        await client.query('insert into bar_card_room_players(user_id,room_id) values($1,$2)', [
          user,
          row.id,
        ]);
        if (r.seats.length === r.capacity) startCountdown(r, now);
        await save(client, row.id, r, now);
        return { roomId: row.id };
      }
    }
    const id = randomUUID();
    const data: Room = {
      ...(party ? { party: { open: true, removed: [], replacements: {} } } : {}),
      seats: [user],
      capacity,
      formats,
      ...(allowPrivateFormats ? { flexibleInvites: true } : {}),
      owner: user,
      status: 'waiting',
      searchUntil: searching ? now + 120000 : null,
      countdownAt: null,
      proposed: false,
      ready: [],
      revision: 0,
      game: null,
      deadline: null,
    };
    await client.query('insert into bar_card_rooms(id,data) values($1,$2)', [
      id,
      JSON.stringify(data),
    ]);
    await clearNewGameWaiting(client, [user]);
    await client.query('insert into bar_card_room_players(user_id,room_id) values($1,$2)', [
      user,
      id,
    ]);
    return { roomId: id };
}

export async function readCardRoom(pool: Pool, user: string, id: string) {
  return cardTransaction(pool, async (client, now) => {
    id = await resolveRoomId(client, user, id);
    const data = await load(client, id, now);
    if (!data.seats.includes(user)) throw new AppError('not_found', 'Стол не найден.', 404);
    await heartbeat(client, id, data, user, now);
    return view(client, user, id, data, now);
  });
}
async function heartbeat(client: PoolClient, id: string, data: Room, user: string, now: number) {
  if (
    data.status !== 'playing' ||
    data.game!.status[data.seats.indexOf(user)] !== 'playing' ||
    !data.seen
  )
    return;
  const previous = data.seen[user] ?? 0;
  if (now - previous < 2000) return;
  data.seen[user] = now;
  if (data.seats[data.game!.turn] === user && data.deadline != null && controlled(previous, now))
    data.deadline = now + duration(data, data.game!);
  await client.query('update bar_card_rooms set data=$2 where id=$1', [id, JSON.stringify(data)]);
}
function nextDeadline(room: Room, game: durakTable.TableGame, now: number) {
  const seen = room.seen?.[room.seats[game.turn]!];
  return turnEnds(durakTable.automaticAction(game) ? undefined : seen, now, duration(room, game));
}
export async function commandCardRoom(
  pool: Pool,
  user: string,
  id: string,
  revision: number,
  command: RoomCommand,
) {
  return cardTransaction(pool, async (client, now) => {
    id = await resolveRoomId(client, user, id);
    const data = await load(client, id, now);
    if (!data.seats.includes(user)) throw new AppError('not_found', 'Стол не найден.', 404);
    await heartbeat(client, id, data, user, now);
    const earlyReady = data.party && data.status === 'waiting' && command.type === 'ready';
    const concurrentReady = earlyReady && data.readyFromRevision != null &&
      revision >= data.readyFromRevision && revision < data.revision;
    if ((revision !== data.revision && !concurrentReady) || data.status === 'ended')
      return view(client, user, id, data, now);
    if (earlyReady) {
      if (user !== data.owner && !data.ready.includes(user)) {
        data.readyFromRevision ??= data.revision;
        data.ready.push(user);
        data.revision++;
        await save(client, id, data, now, true);
      }
      return view(client, user, id, data, now);
    }
    if (
      command.type === 'bot' ||
      command.type === 'fill' ||
      command.type === 'remove' ||
      command.type === 'open' ||
      command.type === 'stats' ||
      command.type === 'fast' ||
      command.type === 'edit'
    ) {
      await editParty(client, id, data, user, command, now);
    } else if (command.type === 'move') {
      if (data.remaining != null) throw unavailable();
      if (!data.game || data.status !== 'playing')
        throw new AppError('card_not_started', 'Партия ещё не началась.', 409);
      const next = durakTable.apply(data.game, data.seats.indexOf(user), command.action);
      if (next === data.game)
        throw new AppError('card_invalid_move', 'Сейчас этот ход недоступен.', 400);
      if(data.achievementTelemetry)data.achievementTelemetry.participated[data.seats.indexOf(user)]=true;
      await observeRoom(client,id,data,data.game,next,data.seats.indexOf(user),command.action,now);
      data.game = next;
      data.deadline = nextDeadline(data, next, now);
      if (next.phase === 'ended') {
        data.status = 'ended';
        data.deadline = null;
      }
    } else if (command.type === 'leave') {
      if (
        !data.party &&
        data.capacity === 2 &&
        (data.status === 'confirming' || data.status === 'countdown')
      ) {
        data.status = 'ended';
        data.readyUntil = null;
        data.countdownAt = null;
        data.revision++;
        await save(client, id, data, now);
        return { ...(await view(client, user, id, data, now)), left: true };
      }
      if (data.game) {
        const next = durakTable.surrender(data.game, data.seats.indexOf(user));
        if (next === data.game) return view(client, user, id, data, now);
        delete data.remaining;
        const previousTurn = data.game.turn;
        const previousPhase = data.game.phase;
        await observeRoom(client,id,data,data.game,next,data.seats.indexOf(user),null,now);
        data.game = next;
        if (data.deadline === null || next.turn !== previousTurn || next.phase !== previousPhase)
          data.deadline = nextDeadline(data, next, now);
        if (next.phase === 'ended') {
          data.status = 'ended';
          data.deadline = null;
        }
      } else {
        data.seats = data.seats.filter((p) => p !== user);
        data.ready = data.party && data.status === 'waiting' ? data.ready.filter(p => p !== user) : [];
        data.proposed = false;
        data.countdownAt = null;
        data.readyUntil = null;
        data.status = humans(data).length ? 'waiting' : 'ended';
        if (data.owner === user) {
          data.owner = humans(data)[0] ?? user;
          data.ready = data.ready.filter(p => p !== data.owner);
          data.searchUntil = null;
        }
        await client.query('delete from bar_card_room_players where user_id=$1 and room_id=$2', [
          user,
          id,
        ]);
        await client.query(
          "update bar_card_invites set status='cancelled' where room_id=$1 and sender_id=$2 and status='pending'",
          [id, user],
        );
        data.revision++;
        await save(client, id, data, now);
        return { ...(await view(client, user, id, data, now)), left: true };
      }
    } else {
      if (data.party && (command.type === 'renew' || command.type === 'pause')) throw unavailable();
      if (data.status === 'confirming' && command.type === 'ready') {
        if (!data.ready.includes(user)) data.ready.push(user);
        if (humans(data).every((p) => data.ready.includes(p))) startCountdown(data, now);
        data.revision++;
        await save(client, id, data, now);
        return view(client, user, id, data, now);
      }
      if (data.status !== 'waiting')
        throw new AppError('card_not_waiting', 'Стол уже готов к игре.', 409);
      if (command.type !== 'ready' && data.owner !== user)
        throw new AppError('forbidden', 'Это действие доступно создателю стола.', 403);
      if (command.type === 'pause') {
        data.searchUntil = null;
      } else if (command.type === 'renew') {
        data.searchUntil = now + 120000;
        data.ready = [];
        data.proposed = false;
      } else if (command.type === 'propose' || command.type === 'start') {
        if (command.type === 'start' && !data.party) throw unavailable();
        if (data.searchUntil !== null && data.searchUntil > now)
          throw new AppError('card_searching', 'Дождись окончания поиска.', 409);
        if (data.seats.length < 2)
          throw new AppError('card_seats', 'Нужны хотя бы два игрока.', 409);
        if (data.party) {
          if ((await reservations(client, id, data)).targets.length)
            throw new AppError(
              'card_pending',
              'Сначала дождись ответа или отмени приглашения.',
              409,
            );
          if (command.type === 'start' && humans(data).some(p => p !== user && !data.ready.includes(p)))
            throw new AppError('card_consent', 'Дождись готовности всех игроков.', 409);
          delete data.party.failure;
        }
        data.proposed = true;
        data.ready = data.party ? [user, ...data.ready.filter(p => p !== user)] : [user];
        startCountdown(data, now);
        await client.query(
          "update bar_card_invites set status='cancelled' where room_id=$1 and status='pending'",
          [id],
        );
      } else {
        if (!data.proposed) throw new AppError('card_consent', 'Предложение ещё не создано.', 409);
        if (!data.ready.includes(user)) data.ready.push(user);
      }
      if (
        data.status === 'waiting' &&
        data.proposed &&
        humans(data).every((p) => data.ready.includes(p))
      )
        startCountdown(data, now);
    }
    data.revision++;
    await save(client, id, data, now);
    if (command.type === 'renew') {
      await matchSearchingRooms(client, now);
      id = await resolveRoomId(client, user, id);
      return view(client, user, id, await load(client, id, now), now);
    }
    return view(client, user, id, data, now);
  });
}
export async function inviteToRoom(
  pool: Pool,
  user: string,
  id: string,
  target: string,
  replace?: string,
) {
  return cardTransaction(pool, (client, now) =>
    inviteToRoomInTransaction(pool, client, user, id, target, now, replace),
  );
}
async function inviteToRoomInTransaction(pool: Pool, client: PoolClient, user: string, id: string, target: string, now: number,replace?:string) {
    const data = await load(client, id, now);
    if (data.owner !== user || !data.seats.includes(user))
      throw new AppError('forbidden', 'Приглашать может создатель стола.', 403);
    if (data.status !== 'waiting' || data.proposed)
      throw new AppError('card_not_waiting', 'Стол уже готов к игре.', 409);
    if (replace && !data.party) throw unavailable();
    if (data.party && !data.party.open) throw unavailable();
    await assertBarGameAccess(client, user, 'cards');
    await assertBarGameAccess(client, target, 'cards', 'recipient');
    if (data.seats.includes(target)) throw new AppError('card_self', 'Игрок уже за столом.', 400);
    const existing = await client.query<{ id: string }>(
      "select id from bar_card_invites where room_id=$1 and receiver_id=$2 and status='pending'",
      [id, target],
    );
    if (existing.rows[0]) return { id: existing.rows[0].id };
    await assertFree(client, target, now);
    const valid = await client.query(
      "select id from users where id=$1 and account_kind='player' and blocked_at is null",
      [target],
    );
    if (!valid.rowCount) throw new AppError('not_found', 'Игрок не найден.', 404);
    const pending = await client.query(
      "select id from bar_card_invites where (sender_id=$1 or receiver_id=$1) and status='pending'",
      [target],
    );
    const queue = await client.query('select user_id from bar_card_queue where user_id=$1', [
      target,
    ]);
    if (pending.rowCount || queue.rowCount)
      throw new AppError('card_waiting', 'Игрок уже ожидает другую партию.', 409);
    const reserved = await client.query(
      "select id from bar_card_invites where room_id=$1 and status='pending'",
      [id],
    );
    if (data.party) {
      const seats = await reservations(client, id, data);
      if (replace) {
        if (!bot(replace) || !data.seats.includes(replace) || seats.reserved.includes(replace))
          throw unavailable();
        data.party.replacements[target] = replace;
      } else if (seats.free < 1) throw full();
      data.party.removed = data.party.removed.filter((s) => s !== target);
    } else if (data.seats.length + reserved.rowCount! >= data.capacity)
      throw new AppError('card_full', 'Свободных мест нет.', 409);
    const inviteId = randomUUID();
    if (!data.flexibleInvites) data.formats = [data.capacity];
    data.revision++;
    await save(client, id, data, now);
    await client.query(
      'insert into bar_card_invites(id,sender_id,receiver_id,room_id,expires_at) values($1,$2,$3,$4,$5)',
      [inviteId, user, target, id, new Date(now + BAR_INVITATION_MS)],
    );
    await createBarInviteMessage(pool, client, {
      id: inviteId,
      ...(data.party ? { party: true, cost: cost(data, replace) } : {}),
      senderId: user,
      receiverId: target,
      kind: 'cards',
      capacity: data.capacity,
      capacities: roomFormats(data),
      roomId: id,
      expiresAt: new Date(now + BAR_INVITATION_MS),
    });
    return { id: inviteId };
}
export async function inviteCardsFromProfile(pool: Pool, user: string, target: string, capacity: number | number[]) {
  const formats = [...new Set(Array.isArray(capacity) ? capacity : [capacity])];
  if (formats.length === 1 && formats[0] === 2) {
    return { ...(await inviteCards(pool, user, target)), roomId: null };
  }
  return cardTransaction(pool, async (client, now) => {
    if (user === target) throw new AppError('card_self', 'Нельзя вызвать себя.', 400);
    const { roomId } = await joinCardRoomInTransaction(client, user, capacity, false, now, true);
    const invite = await inviteToRoomInTransaction(pool, client, user, roomId, target, now);
    return { ...invite, roomId };
  });
}

export async function acceptRoomInvite(client: PoolClient, user: string, id: string, now: number) {
  const data = await load(client, id, now);
  if (data.seats.includes(user)) return id;
  const replace = data.party?.replacements[user];
  if (data.party) {
    await assertBarGameAccess(client, user, 'cards');
    if (!data.party.open || !(await reservations(client, id, data)).targets.includes(user))
      throw unavailable();
  }
  if (
    data.status !== 'waiting' ||
    data.proposed ||
    (!replace && data.seats.length >= data.capacity)
  )
    throw new AppError('card_full', 'Стол уже заполнен.', 409);
  await assertFree(client, user, now);
  if (cost(data, replace)) await assertVisitorAttempt(client, user, 'maria', now);
  if (replace) {
    if (!data.seats.includes(replace)) throw unavailable();
    data.seats[data.seats.indexOf(replace)] = user;
    delete data.party!.replacements[user];
  } else data.seats.push(user);
  if (!data.party) data.ready = [];
  else delete data.party.failure;
  data.revision++;
  await clearNewGameWaiting(client, [user]);
  await client.query('insert into bar_card_room_players(user_id,room_id) values($1,$2)', [
    user,
    id,
  ]);
  if (!data.party && data.seats.length === data.capacity) startCountdown(data, now);
  await save(client, id, data, now);
  return id;
}
export async function tickCardRooms(client: PoolClient, now: number) {
  await matchSearchingRooms(client, now);
  const rows = await client.query<{ id: string; data: Room }>(
    "select id,data from bar_card_rooms where ended_at is null and ((data->>'status'='confirming' and (data->>'readyUntil')::bigint <= $1) or (data->>'status'='countdown' and (data->>'countdownAt')::bigint <= $1) or (data->>'status'='playing' and (data->>'deadline')::bigint <= $1)) order by created_at limit 100",
    [now],
  );
  for (const row of rows.rows) await reconcileRoom(client, row.id, row.data, now);
}

export function createParty(
  pool: Pool,
  user: string,
  capacity: number,
  rematch?: string,
  repeat = true,
) {
  return cardTransaction(pool, async (client, now) => {
    await assertBarGameAccess(client, user, 'cards');
    const old = rematch ? await load(client, rematch, now) : null;
    if (old) {
      if (old.owner !== user || old.status !== 'ended' || !old.game) throw unavailable();
      if (old.nextRoom) return { roomId: old.nextRoom };
      if (repeat && cost(old)) {
        const limitedPlayerIds: string[] = [];
        for (const player of humans(old).sort()) {
          try {
            await assertVisitorAttempt(client, player, 'maria', now);
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== 'bar_game_limit') throw error;
            limitedPlayerIds.push(player);
          }
        }
        if (limitedPlayerIds.length) {
          const hostOnly = limitedPlayerIds.length === 1 && limitedPlayerIds[0] === user;
          throw new AppError(
            hostOnly ? 'bar_game_limit' : 'card_rematch_limit',
            'Закончились попытки на игры с персонажами.',
            hostOnly ? 429 : 409,
            { limitedPlayerIds },
          );
        }
      }
      capacity = old.seats.length;
    }
    const result = await joinCardRoomInTransaction(client, user, capacity, false, now, false, true);
    if (old) {
      const next = await load(client, result.roomId, now);
      if (next.owner !== user || next.revision !== 0) throw unavailable();
      next.seats.push(...old.seats.filter(bot));
      next.revision++;
      await save(client, result.roomId, next, now);
      if (repeat)
        for (const other of humans(old).filter((s) => s !== user))
          await inviteToRoomInTransaction(pool, client, user, result.roomId, other, now);
      await client.query(
        "update bar_card_rooms set data=jsonb_set(data,'{nextRoom}',to_jsonb($2::text)) where id=$1",
        [rematch, result.roomId],
      );
    }
    return result;
  });
}
export async function inspectParty(pool: Pool, user: string, id: string) {
  const row = (
    await pool.query<{ data: Room; names: Record<string, string>; pending: string[]; personal_id: string | null }>(
      `select data,(select jsonb_object_agg(u.id::text,u.display_name) from users u
     where u.id=any(array(select s::uuid from jsonb_array_elements_text(r.data->'seats') s where s not like 'bot:%'))) as names,
     (select i.id from bar_card_invites i where i.room_id=r.id and i.receiver_id=$2
      and i.status='pending' and expires_at>now() limit 1) as personal_id,
     array(select i.receiver_id::text from bar_card_invites i where i.room_id=r.id and i.status='pending' and expires_at>now()) as pending
     from bar_card_rooms r where id=$1 and data ? 'party'`,
      [id, user],
    )
  ).rows[0];
  if (!row) throw new AppError('not_found', 'Стол не найден.', 404);
  const { data, names: players, pending, personal_id } = row;
  const party = data.party!;
  const member = data.seats.includes(user);
  const free =
    data.capacity - data.seats.length - pending.filter((s) => !party.replacements[s]).length;
  const replace = pending.includes(user) ? party.replacements[user] : undefined;
  return {
    id,
    status: data.status,
    member,
    capacity: data.capacity,
    free,
    cost: cost(data, replace),
    open: party.open && !party.removed.includes(user),
    personal: pending.includes(user),
    ...(personal_id ? { personalInviteId: personal_id } : {}),
    ...(replace ? { replaces: names[characterOf(replace)] } : {}),
    seats: data.seats.map((s) => (bot(s) ? names[characterOf(s)] : players[s])),
  };
}
export function joinParty(pool: Pool, user: string, id: string) {
  return cardTransaction(pool, async (client, now) => {
    await assertBarGameAccess(client, user, 'cards');
    const data = await load(client, id, now);
    if (!data.party) throw unavailable();
    if (data.seats.includes(user)) return { roomId: id };
    if (data.party.removed.includes(user))
      throw new AppError('forbidden', 'Создатель убрал тебя из-за стола.', 403);
    if (!data.party.open || data.status !== 'waiting' || data.proposed) throw unavailable();
    const { free, targets } = await reservations(client, id, data);
    if (targets.includes(user))
      throw new AppError('card_pending', 'Ответь на личное приглашение.', 409);
    if (free <= 0) throw full();
    await assertFree(client, user, now);
    if (cost(data)) await assertVisitorAttempt(client, user, 'maria', now);
    if (
      (
        await client.query(
          "select 1 from bar_card_invites where status='pending' and (sender_id=$1 or receiver_id=$1) union all select 1 from bar_card_queue where user_id=$1",
          [user],
        )
      ).rowCount
    )
      throw unavailable();
    data.seats.push(user);
    delete data.party.failure;
    data.revision++;
    await clearNewGameWaiting(client, [user]);
    await client.query('insert into bar_card_room_players(user_id,room_id) values($1,$2)', [
      user,
      id,
    ]);
    await save(client, id, data, now);
    return { roomId: id };
  });
}
