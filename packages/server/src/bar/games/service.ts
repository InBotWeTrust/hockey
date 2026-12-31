import { checkOffer,confirmOffer,fund,duelView } from '../duelStakes.js';
import { createCharacterReactionPlan } from '../characterReactions.js';
import {readPoolCue,equipPoolCue} from '../poolCueService.js';
import { searchBarPlayers } from '../playerSearch.js';
import { assertBarGameAccess } from '../gameAccess.js';
import {BAR_INVITATION_MS} from '../invitationDeadline.js';
import { createBarInviteMessage } from '../inviteChat.js';
import { admitVisitorGame } from '../visitorService.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  CHARACTER_GAME,
  barBattleship,
  createMatch,
  publicRuntime,
  withPoolCue,
  command,
  type BarGameId,
  type GameCharacter,
  type BarGameSnapshot,
  type BarGameCommand,
  type BarGameLobby,
  type BarGameInvite,
  type PoolCueKind,
  type PoolReaction,
  addPoolReaction, emptyPoolReactions,
} from '@hockey/game-core';
import { cardTransaction, assertFree } from '../durakService.js';
import { createPrivateOchko } from './ochkoDeck.js';
import { chooseStake, recordOchkoStars } from './ochkoEconomy.js';
import { AppError } from '../../plugins/errors.js';
import { reconcile, persist, matchTime, type MatchRow } from './admission.js';
const names = {
  maria: 'Мария',
  daria: 'Дарья',
  veronika: 'Вероника',
  arsenich: 'Арсенич',
  grigory: 'Григорий',
  oleg: 'Олег',
  timofey:'Тимофей',
};
const portraits = {
  timofey:'/bar/cards/timofey-avatar-v2.webp',
  grigory: '/bar/cards/grigory-avatar-v1.webp',
  oleg: '/bar/emotions/oleg/neutral-v1.webp',
  maria: '/bar/cards/avatar-v2.webp',
  daria: '/bar/cards/daria-avatar-v2.webp',
  veronika: '/bar/cards/veronika-avatar-v1.webp',
  arsenich: '/bar/cards/arsenich-avatar-v2.webp',
};
const tx = cardTransaction;
const conflict = () =>
  new AppError('bar_game_changed', 'Состояние партии изменилось. Обновляем поле.', 409);
async function load(
  c: PoolClient,
  user: string,
  id: string,
  now: number,
  beforeReconcile?: (row: MatchRow) => void,preview=false,
) {
  const { rows } = await c.query<MatchRow>(
    'select * from bar_game_matches where id=$1 for update',
    [id],
  );
  const r = rows[0];
  if (!r || (r.player_a !== user && r.player_b !== user))
    throw new AppError('not_found', 'Партия не найдена.', 404);
  beforeReconcile?.(r);
  return reconcile(c,r,now,preview?undefined:user===r.player_a?0:1);
}
async function view(
  c: PoolClient,
  r: MatchRow,
  user: string,
  now: number,
): Promise<BarGameSnapshot> {
  const { rows } = await c.query<{ id: string; display_name: string; avatar_url: string | null }>(
    'select id,display_name,avatar_url from users where id=any($1::uuid[])',
    [[r.player_a, ...(r.player_b ? [r.player_b] : [])]],
  );
  const person = (id: string) => {
    const p = rows.find((x) => x.id === id);
    return {
      userId: id,
      displayName: p?.display_name ?? 'Игрок',
      avatarUrl: p?.avatar_url ?? null,
    };
  };
  const runtime = publicRuntime(r.data.runtime, user === r.player_a ? 0 : 1,matchTime(r, now));
  if (r.data.ready && runtime.game.kind === 'ochko')
    runtime.game = {
      ...runtime.game,
      hands: runtime.game.hands.map((hand) => hand.map(() => -1)) as [number[], number[]],
      scores: [-1, -1],
      winner: null,
      golden: [false, false],
      done: [false, false],
    };
  return {
    id: r.id,
    kind: r.kind,
    character: r.character,
    player: user === r.player_a ? 0 : 1,
    participants: [
      person(r.player_a),
      r.player_b
        ? person(r.player_b)
        : {
            userId: r.character!,
            displayName: names[r.character!],
            avatarUrl: portraits[r.character!],
          },
    ],
    runtime,
    ...({ poolReactions: { ...(r.data.poolReactions ?? emptyPoolReactions()), serverNow: now } }),
    ...(r.kind==='billiards'&&runtime.engineVersion>=26?{poolCue:await readPoolCue(c,user)}:{}),
    ...(r.data.stake ? { stake: r.data.stake } : {}),
    ...(r.data.duel?{duel:duelView(r.data.duel,now)}:{}),
    ready: r.data.ready,
    serverNow: matchTime(r, now),
    ...(r.character && r.data.rulesClock?.pausedAt != null && r.data.rulesClock.stats ? { statsPaused: true } : {}),
    rulesPaused: !!r.character && r.data.rulesClock?.pausedAt != null,
  };
}
async function clearAdmission(c: PoolClient, users: string[]) {
  await c.query('delete from bar_game_queue where user_id=any($1::uuid[])', [users]);
  await c.query('delete from bar_card_queue where user_id=any($1::uuid[])', [users]);
  await c.query(
    "update bar_game_invites set status='cancelled' where status='pending' and (sender_id=any($1::uuid[]) or receiver_id=any($1::uuid[]))",
    [users],
  );
  await c.query(
    "update bar_card_invites set status='cancelled' where status='pending' and (sender_id=any($1::uuid[]) or receiver_id=any($1::uuid[]))",
    [users],
  );
}
async function create(
  c: PoolClient,
  a: string,
  b: string | null,
  kind: BarGameId,
  character: GameCharacter | null,
  now: number,
  id: string = randomUUID(),
  starter: 0 | 1 = randomInt(2) as 0 | 1,
  stars?:number,
) {
  await assertBarGameAccess(c, a, kind);
  if (b) await assertBarGameAccess(c, b, kind);
  await assertFree(c, a, now);
  if (b) await assertFree(c, b, now);
  if (character) await admitVisitorGame(c, a, character, id, now);
  const row: MatchRow = {
    id,
    kind,
    player_a: a,
    player_b: b,
    character,
    data: {
      ...(stars!==undefined?{duel:{stars}}:{}),
      runtime: createMatch(kind, starter, kind === 'armwrestling' && character ? now + 3000 : now, character !== null, randomInt(0x100000000)),
      achievementStartedAt: character && kind !== 'battleship' ? now : null,
      starter,
      ready: character && kind!=='battleship'
        ? null
        : { players: character?[1]:[], expiresAt: now + (kind === 'battleship' ? 240000 : 60000), startsAt: null, cancelled: false },
    },
    ended_at: null,
  };
  if(character)row.data.characterReactions=createCharacterReactionPlan(`${id}:${character}`,now);
  if(kind==='billiards'){
    row.data.runtime.poolCues=[(await readPoolCue(c,a)).selected,b?(await readPoolCue(c,b)).selected:'standard'];
  }
  if (kind === 'battleship') {
    const g = row.data.runtime.game as unknown as barBattleship.State;
    g.fleets[0] = [];
    if (!character) g.fleets[1] = [];
  }
  if (kind === 'ochko' && character) row.data.runtime.game = createPrivateOchko(now, row.data.runtime.engineVersion);
  await c.query(
    'insert into bar_game_matches(id,kind,player_a,player_b,character,data) values($1,$2,$3,$4,$5,$6)',
    [id, kind, a, b, character, JSON.stringify(row.data)],
  );
  await clearAdmission(c, b ? [a, b] : [a]);
  return row;
}
export async function startComputer(
  pool: Pool,
  user: string,
  character: GameCharacter,
  requestId: string,
  previousId?: string,
) {
  return tx(pool, async (c, now) => {
    const existing = await c.query<MatchRow>(
      'select * from bar_game_matches where id=$1 for update',
      [requestId],
    );
    if (existing.rows[0]) {
      const r = existing.rows[0];
      if (r.player_a !== user || r.character !== character) throw conflict();
      return view(c, await reconcile(c, r, now), user, now);
    }
    let starter: 0 | 1 = randomInt(2) as 0 | 1;
    if (previousId) {
      const prev = await load(c, user, previousId, now);
      if (!prev.ended_at || prev.character !== character || prev.player_a !== user)
        throw conflict();
      starter = prev.data.starter === 0 ? 1 : 0;
    }
    const row = await create(
      c,
      user,
      null,
      CHARACTER_GAME[character],
      character,
      now,
      requestId,
      starter,
    );
    return view(c, row, user, now);
  });
}
export const readGame = (pool: Pool, user: string, id: string,preview=false) =>
  tx(pool, async (c, now) => view(c, await load(c, user, id, now,undefined,preview), user, now));
export const actGame = (pool: Pool, user: string, id: string, input: BarGameCommand) =>
  tx(pool, async (c, now) => {
    let storedRevision = -1;
    const row = await load(c, user, id, now, (r) => {
      storedRevision = r.data.runtime.revision;
    });
    const beforeRuntime = row.data.runtime;
    const payload = JSON.stringify(input);
    const receipt = await c.query<{ user_id: string; payload: string }>(
      'select * from bar_game_commands where match_id=$1 and request_id=$2',
      [id, input.requestId],
    );
    if (receipt.rows[0]) {
      if (receipt.rows[0].user_id !== user || receipt.rows[0].payload !== payload) throw conflict();
      return view(c, row, user, now);
    }
    if (
      (input.revision !==
        (row.kind === 'armwrestling' || input.action.type === 'rules-pause' ? storedRevision : row.data.runtime.revision) &&
        !(
          (row.kind === 'ochko' &&
            (input.action.type === 'ochko-hit' || input.action.type === 'ochko-stand' || input.action.type==='ochko-next' || input.action.type==='ochko-challenge')) ||
          (row.kind === 'armwrestling' && (input.action.type === 'arm-input' || (input.action.type === 'surrender'&&input.revision<=storedRevision)))
        )) ||
      row.ended_at
    )
      throw conflict();
    const player = user === row.player_a ? 0 : 1;
    if (row.kind === 'armwrestling' && (input.action.type === 'arm-input' || (input.action.type === 'surrender'&&input.revision<=storedRevision))) {
      const rate = row.data.inputRate ?? [[], []];
      rate[player] = rate[player].filter((at) => at > now - 1000);
      if (rate[player].length >= 12)
        throw new AppError('bar_input_rate', 'Слишком частые движения. Попробуй ещё раз.', 429);
      rate[player].push(now);
      row.data.inputRate = rate;
    }
    if(row.data.duel?.paused!==undefined && input.action.type!=='surrender')throw conflict();
    if(input.action.type==='pool-cue'){
      if(row.kind!=='billiards'||row.data.runtime.engineVersion<26||row.data.rulesClock?.pausedAt!=null)throw conflict();
      if(row.data.ready){if(row.data.ready.startsAt!==null||row.data.ready.cancelled)throw conflict();}
      else if(row.data.runtime.game.turn!==player||matchTime(row,now)<row.data.runtime.animationUntil||matchTime(row,now)>=row.data.runtime.deadline)throw conflict();
      await equipPoolCue(c,user,input.action.cue);
      row.data.runtime = withPoolCue(row.data.runtime, player, input.action.cue);
    } else if (input.action.type === 'rules-pause') {
      if (!row.character || row.player_b !== null || player !== 0) throw conflict();
      const clock = row.data.rulesClock ?? { elapsed: 0, pausedAt: null };
      if (input.action.paused && clock.pausedAt === null) {
        clock.pausedAt = now;
        clock.stats = !!input.action.stats;
      }
      if (!input.action.paused && clock.pausedAt !== null) {
        clock.elapsed += now - clock.pausedAt;
        clock.pausedAt = null;
        delete clock.stats;
      }
      row.data.rulesClock = clock;
      row.data.runtime.revision++;
    } else if (input.action.type === 'ready') {
      if (row.data.rulesClock?.pausedAt != null) throw conflict();
      const ready = row.data.ready;
      if (!ready || ready.cancelled || ready.startsAt !== null) throw conflict();
      if (row.kind === 'battleship' && !barBattleship.validFleet((row.data.runtime.game as unknown as barBattleship.State).fleets[player])) throw new AppError('fleet_incomplete', 'Расставь все 12 кораблей', 409);
      if (!ready.players.includes(player)) ready.players.push(player);
      if (ready.players.length === 2) {
        if(row.data.duel&&row.player_b&&!await fund(c,{id,player_a:row.player_a,player_b:row.player_b},row.kind,row.data.duel,now))ready.cancelled=true;
        else ready.startsAt=matchTime(row,now)+5000;
      }
      row.data.runtime.revision++;
    } else {
      if (row.data.rulesClock?.pausedAt != null && input.action.type !== 'surrender') throw conflict();
      if (row.data.ready && input.action.type !== 'surrender' && !(row.kind==='battleship'&& !row.data.ready.players.includes(player)&&row.data.ready.startsAt===null&&(input.action.type==='naval-configure'||input.action.type==='naval-shuffle'||input.action.type==='naval-deploy'))) throw conflict();
      if (input.action.type==='surrender' && row.data.ready && row.data.duel && row.data.ready.startsAt===null) row.data.ready.cancelled=true;
      else if (input.action.type === 'surrender' && row.data.ready) {
        row.data.ready = null;
        row.data.runtime = {
          ...row.data.runtime,
          game: { ...row.data.runtime.game, winner: player === 0 ? 1 : 0 },
          reason: 'surrender',
          revision: row.data.runtime.revision + 1,
        };
      } else
        try {
          const paidCue=row.kind==='billiards'&&row.data.runtime.engineVersion>=26&&input.action.type==='shot'&&row.data.runtime.poolCues?.[player]==='carbon';
          if(paidCue&&(await readPoolCue(c,user,true)).remainingShots<1)throw new Error('Empty cue');
          row.data.runtime = command(row.data.runtime, player, input.action, matchTime(row, now));
          if(paidCue){
            const left=(await c.query<{remaining_shots:number}>("update bar_pool_cue_accounts set remaining_shots=remaining_shots-1,selected=case when remaining_shots=1 then 'standard' else selected end where user_id=$1 and remaining_shots>0 returning remaining_shots",[user])).rows[0];
            if(!left)throw new Error('Empty cue');
            if(left.remaining_shots===0){const cues:[PoolCueKind,PoolCueKind]=[...row.data.runtime.poolCues!];cues[player]='standard';row.data.runtime.poolCues=cues;}
          }
        } catch {
          throw conflict();
        }
    }
    await persist(c, row, now, beforeRuntime);
    await c.query(
      'insert into bar_game_commands(match_id,request_id,user_id,payload) values($1,$2,$3,$4)',
      [id, input.requestId, user, payload],
    );
    return view(c, row, user, now);
  });
async function prune(c: PoolClient, now: number) {
  await c.query(
    'delete from bar_ochko_offers where expires_at<=$1 and not exists(select 1 from bar_game_stakes where offer_id=bar_ochko_offers.id)',
    [new Date(now)],
  );
  await c.query('delete from bar_game_queue where expires_at<=$1', [new Date(now)]);
  await c.query(
    "update bar_game_invites set status='expired' where status='pending' and expires_at<=$1",
    [new Date(now)],
  );
}
export const gameLobby = (pool: Pool, user: string) =>
  tx(pool, async (c, now): Promise<BarGameLobby> => {
    await prune(c, now);
    const active = await c.query<MatchRow>(
      'select * from bar_game_matches where ended_at is null and (player_a=$1 or player_b=$1)',
      [user],
    );
    let matchId: string | null = null;
    for (const r of active.rows) if (!(await reconcile(c, r, now)).ended_at) matchId = r.id;
    const queue = await c.query<{ kind: BarGameId; expires_at: Date }>(
      'select kind,expires_at from bar_game_queue where user_id=$1',
      [user],
    );
    const invitations = await c.query<{
      stars:number;counter_to:string|null;chat_id:string;
      id: string;
      kind: BarGameId;
      sender_id: string;
      receiver_id: string;
      sender_name: string;
      sender_avatar_url: string | null;
      receiver_name: string;
      status: string;
      match_id: string | null;
      expires_at: Date;
    }>(
      `select i.*,(select chat_id from messages where metadata->>'type'='bar_game_invite' and metadata->>'inviteId'=i.id::text limit 1) as chat_id,s.display_name as sender_name,s.avatar_url as sender_avatar_url,r.display_name as receiver_name from bar_game_invites i join users s on s.id=i.sender_id join users r on r.id=i.receiver_id where (i.sender_id=$1 or i.receiver_id=$1) and (i.status='pending' or (i.status='accepted' and i.created_at>$2)) order by i.created_at desc limit 30`,
      [user, new Date(now - 600000)],
    );
    const invites: BarGameInvite[] = invitations.rows.map((i) => ({
      id: i.id, stars:i.stars,counter:!!i.counter_to,chatId:i.chat_id,
      kind: i.kind,
      senderId: i.sender_id,
      receiverId: i.receiver_id,
      senderName: i.sender_name,
      senderAvatarUrl: i.sender_avatar_url,
      receiverName: i.receiver_name,
      status: i.status,
      matchId: i.match_id,
      expiresAt: i.expires_at.getTime(),
    }));
    return {
      matchId,
      searching: queue.rows[0]?.kind ?? null,
      expiresAt: queue.rows[0]?.expires_at.getTime() ?? null,
      invites,
      serverNow: now,
    };
  });
export const queueGame = (pool: Pool, user: string, kind: BarGameId, cancel = false) =>
  tx(pool, async (c, now) => {
    await prune(c, now);
    if (cancel) {
      await c.query('delete from bar_game_queue where user_id=$1', [user]);
      return { matchId: null };
    }
    await assertFree(c, user, now);
    const candidates = await c.query<{ user_id: string }>(
      "select q.user_id from bar_game_queue q join users u on u.id=q.user_id where q.kind=$1 and q.user_id<>$2 and (q.kind not in ('checkers','battleship') or u.amateur_onboarding_completed or u.amateur_access_preserved) order by q.created_at,q.user_id",
      [kind, user],
    );
    for (const candidate of candidates.rows) {
      try {
        await assertFree(c, candidate.user_id, now);
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 409) {
          await c.query('delete from bar_game_queue where user_id=$1', [candidate.user_id]);
          continue;
        }
        throw error;
      }
      const r = await create(c, candidate.user_id, user, kind, null, now);
      return { matchId: r.id };
    }
    await c.query('delete from bar_card_queue where user_id=$1', [user]);
    await c.query(
      'insert into bar_game_queue(user_id,kind,expires_at) values($1,$2,$3) on conflict(user_id) do update set kind=excluded.kind,expires_at=excluded.expires_at',
      [user, kind, new Date(now + 120000)],
    );
    return { matchId: null };
  });
export const searchGamePlayers = (pool: Pool, user: string, q: string) =>
  tx(pool, (c, now) => searchBarPlayers(c, user, q, new Date(now)));
export const inviteGame = (pool: Pool, user: string, target: string, kind: BarGameId,stars=0) =>
  tx(pool, async (c, now) => {
    await prune(c, now);
    await checkOffer(c,user,stars);
    if (target === user) throw new AppError('bad_request', 'Выбери другого игрока.', 400);
    const targetRow = await c.query(
      "select id from users where id=$1 and account_kind='player' and blocked_at is null",
      [target],
    );
    if (!targetRow.rows.length) throw new AppError('not_found', 'Игрок не найден.', 404);
    await assertBarGameAccess(c, user, kind);
    await assertBarGameAccess(c, target, kind, 'recipient');
    await assertFree(c, user, now);
    try {
      await assertFree(c, target, now);
    } catch (error) {
      if (!(error instanceof AppError) || !['bar_game_busy', 'card_busy'].includes(error.code))
        throw error;
      throw new AppError('bar_recipient_busy', 'Соперник уже играет или сидит за столом.', 409);
    }
    const duplicate = await c.query<{ id: string;stars:number;sender_id:string }>(
      "select id,stars,sender_id from bar_game_invites where ((sender_id=$1 and receiver_id=$2) or (sender_id=$2 and receiver_id=$1)) and kind=$3 and status='pending'",
      [user, target, kind],
    );
    const existing = duplicate.rows[0];
    if (existing) {
      if (existing.sender_id !== user)
        throw new AppError('bar_invite_incoming', 'Соперник уже пригласил тебя. Ответь в чате.', 409);
      if (existing.stars !== stars)
        throw new AppError('bar_invite_outgoing', 'Ты уже отправил приглашение с другой ставкой.', 409);
      return { id: existing.id };
    }
    const id = randomUUID();
    await c.query(
      'insert into bar_game_invites(id,kind,sender_id,receiver_id,expires_at,stars) values($1,$2,$3,$4,$5,$6)',
      [id, kind, user, target, new Date(now + BAR_INVITATION_MS),stars],
    );
    await createBarInviteMessage(pool, c, { id, stars,senderId: user, receiverId: target, kind, capacity: 2, expiresAt: new Date(now + BAR_INVITATION_MS), roomId: null });
    return { id };
  });
export const respondGame = (
  pool: Pool,
  user: string,
  id: string,
  action: 'accept' | 'decline' | 'cancel',expected=0,
) =>
  tx(pool, async (c, now) => {
    await prune(c, now);
    const result = await c.query<{
      id:string;stars:number;sender_id: string;
      receiver_id: string;
      kind: BarGameId;
      status: string;
      match_id: string | null;
    }>('select * from bar_game_invites where id=$1 for update', [id]);
    const invite = result.rows[0];
    if (!invite || (action === 'cancel' ? invite.sender_id !== user : invite.receiver_id !== user))
      throw new AppError('not_found', 'Приглашение не найдено.', 404);
    if ((action === 'accept' && invite.status === 'accepted') || (action === 'decline' && invite.status === 'declined') || (action === 'cancel' && invite.status === 'cancelled')) return { matchId: invite.match_id };
    if (invite.status !== 'pending')
      throw new AppError('bar_invite_expired', 'Приглашение уже недоступно.', 409);
    let matchId: string | null = null;
    if (action === 'accept') {
      await confirmOffer(c,invite,expected);
      const row = await create(c, invite.sender_id, invite.receiver_id, invite.kind, null, now,undefined,undefined,expected);
      matchId = row.id;
    }
    await c.query('update bar_game_invites set status=$2,match_id=$3 where id=$1', [
      id,
      action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'cancelled',
      matchId,
    ]);
    return { matchId };
  });
export const localCards = (pool: Pool, user: string, id: string, leave = false, finish = false) =>
  tx(pool, async (c, now) => {
    const existing = await c.query<{ session_id: string }>(
      'select session_id from bar_local_card_sessions where user_id=$1 and expires_at>$2',
      [user, new Date(now)],
    );
    if (leave) {
      if (finish) await c.query("update bar_visitor_receipts set payload='{\"finished\":true}' where user_id=$1 and id=$2 and kind='game' and character_id='maria'", [user, id]);
      await c.query('delete from bar_local_card_sessions where user_id=$1 and session_id=$2', [
        user,
        id,
      ]);
      return { ok: true };
    }
    if (existing.rows[0] && existing.rows[0].session_id !== id)
      throw new AppError('bar_game_busy', 'Карточная партия уже открыта.', 409);
    if (!existing.rows[0]) {
      await assertFree(c, user, now);
      await clearAdmission(c, [user]);
    }
    await admitVisitorGame(c, user, 'maria', id, now);
    await c.query(
      'insert into bar_local_card_sessions(user_id,session_id,expires_at) values($1,$2,$3) on conflict(user_id) do update set session_id=excluded.session_id,expires_at=excluded.expires_at',
      [user, id, new Date(now + 120000)],
    );
    return { ok: true };
  });
export const tickGames = (pool: Pool) =>
  tx(pool, async (c, now) => {
    const { rows } = await c.query<MatchRow>(
      `select * from bar_game_matches where ended_at is null and (character is null or data->'rulesClock'->>'pausedAt' is null) and ((data#>'{duel,seen}' is not null and least((data#>>'{duel,seen,0}')::bigint,(data#>>'{duel,seen,1}')::bigint)+60000<=$1) or (case when data->'ready' is not null and data->'ready'<>'null'::jsonb then coalesce((data->'ready'->>'startsAt')::bigint,(data->'ready'->>'expiresAt')::bigint) when kind in ('ochko','armwrestling') then (data->'runtime'->>'deadline')::bigint when (data->'runtime'->>'computer')::boolean and (data->'runtime'->'game'->>'turn')::int=1 then (data->'runtime'->>'animationUntil')::bigint else (data->'runtime'->>'deadline')::bigint end) + coalesce((data->'rulesClock'->>'elapsed')::bigint,0)+coalesce((data#>>'{duel,elapsed}')::bigint,0)<=$1) order by created_at limit 100`,
      [now],
    );
    for (const row of rows) await reconcile(c, row, now);
    await prune(c, now);
  });

export const proposeOchkoStake = (pool: Pool, user: string) =>
  tx(pool, async (c, now) => {
    const { rows } = await c.query<{ xp: number }>('select xp from users where id=$1', [user]);
    const balance = Number(rows[0]?.xp ?? 0),
      stars = chooseStake(balance, randomInt(1000000) / 1000000),
      offerId = randomUUID(),
      expiresAt = now + 300000;
    await c.query('insert into bar_ochko_offers(id,user_id,amount,expires_at)values($1,$2,$3,$4)', [
      offerId,
      user,
      stars,
      new Date(expiresAt),
    ]);
    return { offerId, stars, balance, expiresAt };
  });
export const startOchkoStake = (
  pool: Pool,
  user: string,
  input: { requestId: string; offerId: string; stars: number },
) =>
  tx(pool, async (c, now) => {
    if (!Number.isSafeInteger(input.stars) || input.stars < 1)
      throw new AppError('bar_invalid_stake', 'Укажи целое число звёзд.', 400);
    const prior = await c.query<MatchRow>('select * from bar_game_matches where id=$1', [
      input.requestId,
    ]);
    if (prior.rows[0]) {
      const row = prior.rows[0];
      if (
        row.player_a !== user ||
        row.character !== 'grigory' ||
        row.data.stake?.amount !== input.stars ||
        row.data.stakeOfferId !== input.offerId
      )
        throw conflict();
      await reconcile(c, row, now);
      return view(c, row, user, now);
    }
    // Previously accepted games must remain replayable at their original stake.
    if (input.stars > 3)
      throw new AppError('bar_invalid_stake', 'Максимальная ставка — 3 звезды.', 400);
    const offer = await c.query(
      'select id from bar_ochko_offers where id=$1 and user_id=$2 and expires_at>$3 and not exists(select 1 from bar_game_stakes where offer_id=bar_ochko_offers.id) for update',
      [input.offerId, user, new Date(now)],
    );
    if (!offer.rows[0])
      throw new AppError('bar_offer_expired', 'Предложение устарело. Попроси новую ставку.', 409);
    const wallet = await c.query<{ xp: number }>('select xp from users where id=$1 for update', [
      user,
    ]);
    const balance = Number(wallet.rows[0]?.xp ?? 0);
    if (input.stars > balance)
      throw new AppError('bar_insufficient_stars', 'Не хватает звёзд. Измени ставку.', 409);
    if (balance + input.stars > 2147483647)
      throw new AppError(
        'bar_star_capacity',
        'Для такой ставки на балансе не хватит места под выигрыш. Укажи меньше.',
        409,
      );
    const row = await create(c, user, null, 'ochko', 'grigory', now, input.requestId);
    const debit = await c.query('update users set xp=xp-$2 where id=$1 and xp >= $2 returning xp', [
      user,
      input.stars,
    ]);
    if (!debit.rows[0])
      throw new AppError('bar_insufficient_stars', 'Не хватает звёзд. Измени ставку.', 409);
    await c.query(
      'insert into bar_game_stakes(match_id,user_id,offer_id,amount)values($1,$2,$3,$4)',
      [row.id, user, input.offerId, input.stars],
    );
    await recordOchkoStars(c, user, row.id, 'bar_ochko_stake', -input.stars, now);
    row.data.stake = { amount: input.stars, payout: null };
    row.data.stakeOfferId = input.offerId;
    await persist(c, row, now);
    return view(c, row, user, now);
  });

/** Reactions share the match lock and receipts, but never consume a gameplay revision. */
export const sendPoolReaction = (pool: Pool, user: string, id: string, requestId: string, emoji: PoolReaction) =>
  tx(pool, async (c, now) => {
    const row = await load(c, user, id, now);
    const payload = JSON.stringify({ type: 'pool-reaction', emoji });
    const receipt = (await c.query<{user_id:string;payload:string}>(
      'select user_id,payload from bar_game_commands where match_id=$1 and request_id=$2', [id, requestId])).rows[0];
    if (receipt) {
      if (receipt.user_id !== user || receipt.payload !== payload) throw conflict();
      return view(c, row, user, now);
    }
    if (row.ended_at || row.data.ready || row.data.rulesClock?.pausedAt != null)
      throw new AppError('reaction_unavailable', 'Реакции доступны во время партии.', 409);
    try {
      row.data.poolReactions = addPoolReaction(row.data.poolReactions ?? emptyPoolReactions(), user === row.player_a ? 0 : 1, emoji, requestId, now);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'reaction_invalid';
      throw new AppError(code, code === 'reaction_turn_limit' ? 'Можно отправить две реакции за ход.' : code === 'reaction_cooldown' ? 'Подожди три секунды между реакциями.' : 'Неизвестная реакция.', code === 'reaction_invalid' ? 400 : 429);
    }
    await persist(c, row, now);
    await c.query('insert into bar_game_commands(match_id,request_id,user_id,payload) values($1,$2,$3,$4)', [id,requestId,user,payload]);
    return view(c, row, user, now);
  });
