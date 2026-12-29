import { queueDuelResult } from './inviteChat.js';
import { type Duel,checkOffer,confirmOffer,changed,fund,settle,presence,duelView } from './duelStakes.js';
import { controlled, offline, reconnectMs, substitute, turnEnds } from './durakPresence.js';
import { chooseMariaAction } from './mariaStrategy.js';
import { createCharacterReactionPlan, observeMariaAction, queueCharacterReaction, tickCharacterReaction, type CharacterReactionPlan } from './characterReactions.js';
import { emptyPoolReactions, type PoolReactions } from '@hockey/game-core';
import { resetCardReactions } from './cardReactionState.js';
import { releaseRestrictedWaitingRoom } from './durakRooms.js';
import { assertBarGameAccess } from './gameAccess.js';
import {BAR_INVITATION_MS} from './invitationDeadline.js';
import { createBarInviteMessage, syncBarInviteMessages, publishBarInviteMessages, discardBarInviteMessages } from './inviteChat.js';
import { assertNewGamesFree } from './games/admission.js';
import { randomUUID, randomInt } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { durak } from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { projectGame } from './durakState.js';
import { currentRoom, acceptRoomInvite, tickCardRooms } from './durakRooms.js';
import { admitVisitorGame } from './visitorService.js';
import { createDurakAchievementTelemetry, observeDurakGameTransition, qualifiersForDurakPlayer, type DurakAchievementTelemetry } from './durakAchievementAdapter.js';
import { observeBarFeats, recordBarGameResult } from '../achievements/barProgress.js';
type Match = {
  id: string;
  player_a: string;
  player_b: string;
  state: durak.Game & {
    duel?: Duel;
    seen?: number[];
    readiness?: { ready: string[]; expiresAt: number; startsAt: number | null; cancelled: boolean };
    telemetry?: DurakAchievementTelemetry;
  };
  deadline_at: Date | null;
  ended_at: Date | null;
  created_at: Date;
};
type MariaMatch = {
  id: string;
  user_id: string;
  state: {
    seen?: number;
    remaining?: number;
    game: durak.Game;
    strategy?: 2;
    telemetry: DurakAchievementTelemetry;
    characterReactions?: CharacterReactionPlan;
  };
  deadline_at: Date | null;
  ended_at: Date | null;
  started_at: Date;
};
export async function cardTransaction<T>(
  pool: Pool,
  run: (client: PoolClient, now: number) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    // All admission paths and actions share one short lock in this initial implementation.
    await client.query('select pg_advisory_xact_lock(196, 1)');
    const now = Date.now();
    await client.query('delete from bar_card_queue where expires_at <= $1', [new Date(now)]);
    await client.query(
      "update bar_card_invites set status='expired' where status='pending' and expires_at <= $1",
      [new Date(now)],
    );
    const result = await run(client, now);
    await syncBarInviteMessages(pool, client);
    await client.query('commit');
    await publishBarInviteMessages(pool, client);
    return result;
  } catch (error) {
    discardBarInviteMessages(client);
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
async function save(
  client: PoolClient,
  match: Match,
  game: durak.Game,
  deadline: number,
  now: number,
) {
  if(game.result!==null&&!match.ended_at){
    const stars=match.state.duel?.stars??0;
    if(!stars||await settle(client,match.id,game.result,now))
      queueDuelResult(client,{id:match.id,kind:'cards',a:match.player_a,b:match.player_b,winner:game.result,stars});
  }
  if(durak.activePlayer(match.state)!==durak.activePlayer(game)) await resetCardReactions(client,'online',match.id);
  await client.query(
    'update bar_card_matches set state=$2, deadline_at=$3, ended_at=$4 where id=$1',
    [
      match.id,
      JSON.stringify(game),
      game.result === null ? new Date(deadline) : null,
      game.result === null ? null : new Date(now),
    ],
  );
  return {
    ...match,
    state: game,
    deadline_at: game.result === null ? new Date(deadline) : null,
    ended_at: game.result === null ? null : new Date(now),
  };
}
async function publishCardProgress(client:PoolClient,match:Match,game:Match['state'],now:number,eligible=true) {
  if(!game.telemetry)return;
  for(const p of [0,1] as const)await observeBarFeats(client,p===0?match.player_a:match.player_b,`${match.id}:${game.revision}:${p}`,new Date(now),game.telemetry.participated[p]?qualifiersForDurakPlayer(game.telemetry,p,eligible&&game.result===p):{},'online',{key:match.id,startedAt:match.created_at});
  if(game.result!==null)await recordBarGameResult(client,{eventId:match.id,game:'durak',startedAt:match.created_at,occurredAt:new Date(now),mode:'online',eligible,participants:([0,1] as const).map(p=>({userId:p===0?match.player_a:match.player_b,opponentId:p===0?match.player_b:match.player_a,won:game.result===p,eligible:game.telemetry!.participated[p]===true,outcome:game.result==='draw'?'draw':game.result===p?'win':'loss',qualifiers:qualifiersForDurakPlayer(game.telemetry!,p,eligible&&game.result===p)}))});
}
async function reconcile(client: PoolClient, match: Match, now: number,seat?:0|1): Promise<Match> {
  if (match.ended_at || !match.deadline_at) return match;
  const readiness = match.state.readiness;
  if (readiness) {
    if (readiness.startsAt !== null && now >= readiness.startsAt) {
      const game = { ...match.state };
      if(game.duel?.stars)game.duel.seen=[readiness.startsAt,readiness.startsAt];
      else game.seen = [readiness.startsAt, readiness.startsAt];
      delete game.readiness;
      match = await save(
        client,
        match,
        { ...game, revision: game.revision + 1 },
        readiness.startsAt + durak.turnDuration(match.state),
        now,
      );
    } else if (readiness.startsAt === null && now >= readiness.expiresAt) {
      readiness.cancelled = true;
      match.state.revision++;
      await client.query(
        'update bar_card_matches set state=$2,deadline_at=null,ended_at=$3 where id=$1',
        [match.id, JSON.stringify(match.state), new Date(now)],
      );
      return { ...match, ended_at: new Date(now), deadline_at: null };
    } else return match;
  }
  if (!match.deadline_at) return match;
  let game=match.state,deadline=match.deadline_at.getTime();
  const d=game.duel;
  if(d?.seen){
    const prior=JSON.stringify(d),elapsed=d.elapsed??0;
    const winner=presence(d,now,seat);
    if(winner!==null){
      d.disconnected=true;
      const end={...game,phase:'ended' as const,result:winner,revision:game.revision+1};
      await publishCardProgress(client,match,end,now,false);
      return save(client,match,end,0,now);
    }
    deadline+=(d.elapsed??0)-elapsed;
    if(prior!==JSON.stringify(d))match=await save(client,match,game,deadline,now);
    if(d.paused!==undefined)return match;
  }
  for(let i=0;game.result===null&&deadline<=now&&i<1000;i++) {
    const player = durak.activePlayer(game);
    const seen = game.seen?.[player];
    if (
      seen != null &&
      offline(seen, now) &&
      !controlled(seen, now) &&
      !durak.automaticAction(game)
    )
      return save(client, match, game, seen + reconnectMs, now);
    const action = controlled(seen, now)
      ? substitute(game, player)
      : durak.timeoutAction(game, player);
    if(!action)break;
    const next=durak.applyAction(game,player,action) as Match['state'];
    if(next===game)break;
    if(game.telemetry)next.telemetry=observeDurakGameTransition(game.telemetry,game,next,player,action);
    await publishCardProgress(client,match,next,now);
    if(durak.activePlayer(game)!==durak.activePlayer(next))await resetCardReactions(client,'online',match.id);
    game = next;
    deadline = game.seen
      ? turnEnds(game.seen[durak.activePlayer(game)], now, durak.turnDuration(game))
      : deadline + durak.turnDuration(game);
  }
  return game===match.state?match:save(client,match,game,deadline,now);
}
async function active(client: PoolClient, user: string, now: number) {
  const { rows } = await client.query<Match>(
    'select * from bar_card_matches where ended_at is null and (player_a=$1 or player_b=$1)',
    [user],
  );
  for (const row of rows) {
    const current = await reconcile(client, row, now);
    if (!current.ended_at) return current;
  }
  return null;
}
export async function assertFree(client: PoolClient, user: string, now: number) {
  const access = await client.query<{ novice: boolean }>('select not (amateur_onboarding_completed or amateur_access_preserved) as novice from users where id=$1', [user]);
  if (access.rows[0]?.novice) await releaseRestrictedWaitingRoom(client, user, now);
  const maria=await client.query<MariaMatch>('select * from bar_maria_matches where user_id=$1 and ended_at is null',[user]);
  if(maria.rows[0]&&!(await reconcileMaria(client,maria.rows[0],now)).ended_at)throw new AppError('card_busy','Сначала заверши текущую партию.',409);
  await assertNewGamesFree(client,user,now);
  const room = await currentRoom(client, user, now);
  if (room)
    throw new AppError('card_busy', 'Сначала покинь текущий стол.', 409, { roomId: room.id });
  const match = await active(client, user, now);
  if (match)
    throw new AppError('card_busy', 'Сначала заверши текущую партию.', 409, { matchId: match.id });
}
async function create(client: PoolClient, a: string, b: string, now: number,stars?:number) {
  await assertBarGameAccess(client,a,'cards');
  await assertBarGameAccess(client,b,'cards');
  await assertFree(client, a, now);
  await assertFree(client, b, now);
  await clearNewGameWaiting(client,[a,b]);
  const id = randomUUID();
  const game = durak.createGame(() => randomInt(0, 0x100000000) / 0x100000000);
  await client.query(
    'insert into bar_card_matches(id,player_a,player_b,state,deadline_at) values($1,$2,$3,$4,$5)',
    [
      id,
      a,
      b,
      JSON.stringify({
        ...game,
        ...(stars!==undefined?{duel:{stars}}:{}),
        telemetry: createDurakAchievementTelemetry(game),
        readiness: { ready: [], expiresAt: now + 60000, startsAt: null, cancelled: false },
      }),
      new Date(now + 60000),
    ],
  );
  await client.query('delete from bar_card_queue where user_id=any($1::uuid[])', [[a, b]]);
  await client.query(
    "update bar_card_invites set status='cancelled' where status='pending' and (sender_id=any($1::uuid[]) or receiver_id=any($1::uuid[]))",
    [[a, b]],
  );
  return id;
}
export async function cardLobby(pool: Pool, user: string) {
  return cardTransaction(pool, async (client, now) => {
    const match = await active(client, user, now);
    const room = await currentRoom(client, user, now);
    const queue = await client.query<{ expires_at: Date }>(
      'select expires_at from bar_card_queue where user_id=$1',
      [user],
    );
    const invites = await client.query(
      `select i.id,i.sender_id,i.receiver_id,i.expires_at,i.status,i.match_id,i.room_id,i.stars,i.counter_to is not null as counter,
      (select chat_id from messages where metadata->>'type'='bar_game_invite' and metadata->>'inviteId'=i.id::text limit 1) as "chatId",
      (room.data->>'capacity')::int as capacity, room.data->'formats' as capacities,
      case when room.data ? 'party' then (exists(
        select 1 from jsonb_array_elements_text(room.data->'seats') seat
        where seat like 'bot:%' and seat is distinct from room.data#>>array['party','replacements',i.receiver_id::text]
      ))::int end as cost,
      s.display_name as sender_name,s.avatar_url as sender_avatar_url,r.display_name as receiver_name
      from bar_card_invites i join users s on s.id=i.sender_id join users r on r.id=i.receiver_id
      left join bar_card_rooms room on room.id=i.room_id
      where (i.sender_id=$1 or i.receiver_id=$1) and (i.status='pending' or (i.status='accepted' and i.created_at > $2))
      order by i.created_at desc limit 30`,
      [user, new Date(now - 600_000)],
    );
    return {
      matchId: match?.id ?? null,
      roomId: room?.id ?? null,
      searching: queue.rowCount! > 0,
      searchExpiresAt: queue.rows[0]?.expires_at.toISOString() ?? null,
      serverNow: now,
      invites: invites.rows,
    };
  });
}
export async function queueCards(pool: Pool, user: string, cancel = false) {
  return cardTransaction(pool, async (client, now) => {
    if (cancel) {
      await client.query('delete from bar_card_queue where user_id=$1', [user]);
      return { matchId: null };
    }
    const existing = await active(client, user, now);
    if (existing) return { matchId: existing.id };
    await assertFree(client, user, now);
    const ownInvite = await client.query(
      "select id from bar_card_invites where (sender_id=$1 or receiver_id=$1) and status='pending'",
      [user],
    );
    if (ownInvite.rowCount)
      throw new AppError('card_waiting', 'Отмени текущий вызов перед поиском.', 409);
    const others = await client.query<{ user_id: string }>(
      'select q.user_id from bar_card_queue q join users u on u.id=q.user_id where q.user_id<>$1 and (u.amateur_onboarding_completed or u.amateur_access_preserved) order by q.created_at',
      [user],
    );
    for (const other of others.rows) {
      if (await active(client, other.user_id, now)) {
        await client.query('delete from bar_card_queue where user_id=$1', [other.user_id]);
        continue;
      }
      return { matchId: await create(client, other.user_id, user, now) };
    }
    await client.query(
      'insert into bar_card_queue(user_id,expires_at) values($1,$2) on conflict(user_id) do nothing',
      [user, new Date(now + 120_000)],
    );
    return { matchId: null };
  });
}
export async function inviteCards(pool: Pool, user: string, receiver: string,stars=0) {
  return cardTransaction(pool, async (client, now) => {
    await checkOffer(client,user,stars);
    if (user === receiver) throw new AppError('card_self', 'Нельзя вызвать себя.', 400);
    const target = await client.query(
      "select id from users where id=$1 and account_kind='player' and blocked_at is null",
      [receiver],
    );
    if (!target.rowCount) throw new AppError('not_found', 'Игрок не найден.', 404);
    await assertBarGameAccess(client, user, 'cards');
    await assertBarGameAccess(client, receiver, 'cards', 'recipient');
    await assertFree(client, user, now);
    await assertFree(client, receiver, now);
    const pending = await client.query<{ id: string; receiver_id: string; stars:number; room_id:string|null }>(
      "select id,receiver_id,stars,room_id from bar_card_invites where sender_id=$1 and status='pending'",
      [user],
    );
    if (pending.rows[0]) {
      if (pending.rows[0].stars!==stars||pending.rows[0].room_id)changed();
      if (pending.rows[0].receiver_id === receiver) return { id: pending.rows[0].id };
      throw new AppError('card_waiting', 'Отмени текущий вызов.', 409);
    }
    const queue = await client.query('select user_id from bar_card_queue where user_id=$1', [user]);
    if (queue.rowCount) throw new AppError('card_waiting', 'Останови поиск перед вызовом.', 409);
    const waiting = await client.query(
      "select id from bar_card_invites where (sender_id=any($1::uuid[]) or receiver_id=any($1::uuid[])) and status='pending'",
      [[user, receiver]],
    );
    if (waiting.rowCount) throw new AppError('card_waiting', 'Сначала закрой текущий вызов.', 409);
    const targetQueue = await client.query('select user_id from bar_card_queue where user_id=$1', [
      receiver,
    ]);
    if (targetQueue.rowCount)
      throw new AppError('card_waiting', 'Соперник уже в поиске игры.', 409);
    const id = randomUUID();
    await client.query(
      'insert into bar_card_invites(id,sender_id,receiver_id,expires_at,stars) values($1,$2,$3,$4,$5)',
      [id, user, receiver, new Date(now + BAR_INVITATION_MS),stars],
    );
    await createBarInviteMessage(pool, client, { id, stars,senderId: user, receiverId: receiver, kind: 'cards', capacity: 2, expiresAt: new Date(now + BAR_INVITATION_MS), roomId: null });
    return { id };
  });
}
export async function respondCards(
  pool: Pool,
  user: string,
  id: string,
  action: 'accept' | 'decline' | 'cancel',expected=0,
) {
  return cardTransaction(pool, async (client, now) => {
    const result = await client.query<{
      stars:number;sender_id: string;
      receiver_id: string;
      status: string;
      match_id: string | null;
      room_id: string | null;
    }>('select * from bar_card_invites where id=$1 for update', [id]);
    const invite = result.rows[0];
    if (!invite || ![invite.sender_id, invite.receiver_id].includes(user))
      throw new AppError('not_found', 'Вызов не найден.', 404);
    if (action === 'cancel' ? user !== invite.sender_id : user !== invite.receiver_id)
      throw new AppError('forbidden', 'Это действие недоступно.', 403);
    if ((invite.status === 'accepted' && action === 'accept') || (invite.status === 'declined' && action === 'decline') || (invite.status === 'cancelled' && action === 'cancel'))
      return { matchId: invite.match_id, roomId: invite.room_id };
    if (invite.status !== 'pending')
      throw new AppError('card_invite_expired', 'Вызов уже закрыт.', 409);
    if(action==='accept')await confirmOffer(client,invite,expected);
    const matchId =
      action === 'accept' && !invite.room_id
        ? await create(client, invite.sender_id, invite.receiver_id, now,expected)
        : null;
    const roomId =
      action === 'accept' && invite.room_id
        ? await acceptRoomInvite(client, user, invite.room_id, now)
        : null;
    await client.query('update bar_card_invites set status=$2,match_id=$3 where id=$1', [
      id,
      action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'cancelled',
      matchId,
    ]);
    return { matchId, roomId };
  });
}
export async function getCardMatch(
  pool: Pool,
  user: string,
  id: string,
  command?: { revision: number; action: durak.Action | 'surrender' | 'ready' },preview=false,
) {
  return cardTransaction(pool, async (client, now) => {
    const result = await client.query<Match>('select * from bar_card_matches where id=$1', [id]);
    let match = result.rows[0];
    if (!match || ![match.player_a, match.player_b].includes(user))
      throw new AppError('not_found', 'Партия не найдена.', 404);
    const player: durak.Player = match.player_a === user ? 0 : 1;
    match = await reconcile(client,match,now,preview?undefined:player);
    if(!match.ended_at&&command&&match.state.duel?.paused!==undefined&&command.action!=='surrender')
      throw new AppError('reconnecting','Ждём возвращения соперника.',409);
    const last = match.state.seen?.[player];
    if (!match.ended_at && last != null && now - last >= 2000) {
      match.state.seen![player] = now;
      const returned = controlled(last, now) && durak.activePlayer(match.state) === player;
      match = await save(
        client,
        match,
        match.state,
        returned ? now + durak.turnDuration(match.state) : match.deadline_at!.getTime(),
        now,
      );
    }
    if (command && !match.ended_at && match.state.readiness) {
      if (command.action !== 'ready')
        throw new AppError('card_not_started', 'Подтвердите готовность.', 409);
      const readiness = match.state.readiness;
      if (!readiness.ready.includes(user) && readiness.startsAt === null) {
        readiness.ready.push(user);
        if (readiness.ready.length === 2){
          if(match.state.duel&&!await fund(client,match,'cards',match.state.duel,now))readiness.cancelled=true;
          else readiness.startsAt=now+5000;
        }
        match.state.revision++;
        match.deadline_at = readiness.cancelled?null:new Date(readiness.startsAt ?? readiness.expiresAt);
        if(readiness.cancelled)match.ended_at=new Date(now);
        await client.query('update bar_card_matches set state=$2,deadline_at=$3,ended_at=$4 where id=$1', [
          id,
          JSON.stringify(match.state),
          match.deadline_at,match.ended_at,
        ]);
      }
    } else if (command && command.action === 'ready') {
      // A repeated ready request after the countdown must never become a move.
    } else if (
      command &&
      command.action !== 'ready' &&
      !match.ended_at &&
      command.revision === match.state.revision
    ) {
      const game =
        command.action === 'surrender'
          ? {
              ...match.state,
              phase: 'ended' as const,
              result: durak.other(player),
              revision: match.state.revision + 1,
            }
          : durak.applyAction(match.state, player, command.action);
      if (game === match.state)
        throw new AppError('card_invalid_move', 'Этой картой сейчас нельзя ходить.', 400);
      const telemetry = match.state.telemetry;
      if(telemetry) {
        telemetry.participated[player]=true;
        if(command.action!=='surrender')observeDurakGameTransition(telemetry,match.state,game,player,command.action);
        (game as Match['state']).telemetry=telemetry;
      }
      await publishCardProgress(client,match,game,now,command.action!=='surrender');
      match = await save(
        client,
        match,
        game,
        turnEnds(match.state.seen?.[durak.activePlayer(game)], now, durak.turnDuration(game)),
        now,
      );
    }
    const opponent = await client.query<{ display_name: string; avatar_url: string | null }>(
      'select display_name,avatar_url from users where id=$1',
      [player === 0 ? match.player_b : match.player_a],
    );
    return {
      id,
      ...projectGame(match.state, player),
      ...(match.state.duel?{duel:duelView(match.state.duel,now)}:{}),
      ...(match.state.readiness
        ? {
            hand: [],
            opponentCount: 0,
            deckCount: 0,
            table: [],
            readiness: {
              ...match.state.readiness,
              selfReady: match.state.readiness.ready.includes(user),
              opponentReady: match.state.readiness.ready.includes(
                player === 0 ? match.player_b : match.player_a,
              ),
              ready: undefined,
            },
          }
        : {}),
      deadline: match.deadline_at?.getTime() ?? null,
      serverNow: now,
      opponent: {
        userId:player===0?match.player_b:match.player_a,
        computer: !match.ended_at && controlled(match.state.seen?.[durak.other(player)], now),
        displayName: opponent.rows[0]!.display_name,
        avatarUrl: opponent.rows[0]!.avatar_url,
      },
    };
  });
}
export async function tickCardMatches(pool: Pool) {
  await cardTransaction(pool, async (client, now) => {
    const due = await client.query<Match>(
      `select * from bar_card_matches where ended_at is null and (deadline_at<=$1 or
         least((state#>>'{duel,seen,0}')::bigint,(state#>>'{duel,seen,1}')::bigint)+60000<=$2)
         order by deadline_at limit 50`,
      [new Date(now),now],
    );
    for (const match of due.rows) await reconcile(client, match, now);
    const maria=await client.query<MariaMatch>('select * from bar_maria_matches where ended_at is null and deadline_at<=$1 limit 50',[new Date(now)]);
    for(const row of maria.rows)await reconcileMaria(client,row,now);
    await tickCardRooms(client, now);
  });
}

function mariaView(row: MariaMatch, now: number) {
  return {
    id: row.id,
    paused: row.state.remaining != null,
    ...projectGame(row.state.game, 0),
    deadline: row.deadline_at?.getTime() ?? null,
    serverNow: now,
    opponent: { displayName: 'Мария', avatarUrl: '/bar/cards/avatar-v2.webp' },
  };
}
function mariaDuration(game:durak.Game) {return durak.activePlayer(game)===1?900:durak.turnDuration(game);}
function mariaAction(game:durak.Game):durak.Action|undefined {
  const actions=durak.legalActions(game,1),cards=[...game.hands[1]].sort(durak.cardOrder(game.trump));
  for(const c of cards){const a=actions.find(a=>(a.type==='beat'||a.type==='play')&&a.cardId===c.id);if(a)return a;}
  return actions.find(a=>a.type==='finish'||a.type==='take');
}
async function saveMariaHistory(client:PoolClient,row:MariaMatch,now:number,surrendered=false) {
  if(row.state.game.result===null)return;
  const result=row.state.game.result==='draw'?'draw':row.state.game.result===0?'win':'loss';
  await client.query(`insert into bar_computer_card_history(id,user_id,character_id,result,started_at,ended_at,surrendered,caught_cheats,provenance)
    values($1,$2,'maria',$3,$4,$5,$6,0,'server') on conflict(id) do nothing`,[row.id,row.user_id,result,row.started_at,new Date(now),surrendered]);
  await client.query(`update bar_visitor_receipts set payload=jsonb_build_object('finished',true) where user_id=$1 and id=$2 and kind='game' and character_id='maria'`,[row.user_id,row.id]);
}
async function saveMaria(client: PoolClient, row: MariaMatch, now: number,surrendered=false) {
  const ended = row.state.game.result !== null;
  row.deadline_at = ended ? null : new Date(now + mariaDuration(row.state.game));
  row.ended_at = ended ? new Date(now) : null;
  await client.query('update bar_maria_matches set state=$2,deadline_at=$3,ended_at=$4 where id=$1', [row.id, JSON.stringify(row.state), row.deadline_at, row.ended_at]);
  if(ended)await saveMariaHistory(client,row,now,surrendered);
}
async function tickMariaReactions(client:PoolClient,row:MariaMatch,now:number,before?:durak.Game) {
  if(row.ended_at&&!row.state.characterReactions)return;
  let plan=row.state.characterReactions??createCharacterReactionPlan(`${row.id}:maria`,now);
  if(before){const event=observeMariaAction(before,row.state.game,now);if(event)plan=queueCharacterReaction(plan,event);}
  const state=(await client.query<{state:PoolReactions}>("select state from bar_card_reactions where kind='maria' and match_id=$1",[row.id])).rows[0]?.state??emptyPoolReactions();
  const next=tickCharacterReaction(plan,state,now,row.state.game.result===null);
  const changed=next.plan!==row.state.characterReactions;
  row.state.characterReactions=next.plan;
  if(next.reactions!==state)await client.query("insert into bar_card_reactions(kind,match_id,state) values('maria',$1,$2) on conflict(kind,match_id) do update set state=excluded.state",[row.id,JSON.stringify(next.reactions)]);
  if(changed)await client.query('update bar_maria_matches set state=$2 where id=$1',[row.id,JSON.stringify(row.state)]);
}
async function reconcileMaria(client: PoolClient, row: MariaMatch, now: number) {
  if (row.ended_at || !row.deadline_at) {await tickMariaReactions(client,row,now);return row;}
  let game = row.state.game;
  let deadline = row.deadline_at.getTime();
  for (let i=0;i<100 && game.result === null && deadline <= now;i++) {
    const actor = durak.activePlayer(game);
    if (
      actor === 0 &&
      row.state.seen != null &&
      offline(row.state.seen, now) &&
      !controlled(row.state.seen, now) &&
      !durak.automaticAction(game)
    ) {
      deadline = row.state.seen + reconnectMs;
      break;
    }
    const action =
      actor === 1
        ? row.state.strategy === 2
          ? chooseMariaAction(game)
          : mariaAction(game)
        : controlled(row.state.seen, now)
          ? substitute(game, actor)
          : durak.timeoutAction(game, actor);
    if (!action) break;
    const next = durak.applyAction(game, actor, action);
    observeDurakGameTransition(row.state.telemetry, game, next, actor, action);
    if(durak.activePlayer(game)!==durak.activePlayer(next))await resetCardReactions(client,'maria',row.id);
    const event=observeMariaAction(game,next,now);
    if(event)row.state.characterReactions=queueCharacterReaction(row.state.characterReactions??createCharacterReactionPlan(`${row.id}:maria`,now),event);
    game = next;
    deadline =
      row.state.seen == null
        ? deadline + mariaDuration(game)
        : turnEnds(
            durak.activePlayer(game) === 0 ? row.state.seen : undefined,
            now,
            mariaDuration(game),
          );
    await observeBarFeats(client,row.user_id,`${row.id}:${next.revision}`,new Date(now),row.state.telemetry.participated[0]?qualifiersForDurakPlayer(row.state.telemetry,0,next.result===0):{},'character',{key:row.id,startedAt:row.started_at});
  }
  if (game !== row.state.game || deadline!==row.deadline_at.getTime()) {
    row.state.game = game; row.deadline_at = game.result === null ? new Date(deadline) : null; row.ended_at = game.result === null ? null : new Date(now);
    await client.query('update bar_maria_matches set state=$2,deadline_at=$3,ended_at=$4 where id=$1',[row.id,JSON.stringify(row.state),row.deadline_at,row.ended_at]);
    if(game.result!==null)await saveMariaHistory(client,row,now);
    if (game.result !== null) await recordBarGameResult(client,{eventId:row.id,game:'durak',occurredAt:new Date(now),startedAt:row.started_at,mode:'character',eligible:row.state.telemetry.participated[0]===true,participants:[{userId:row.user_id,opponentId:'maria',won:game.result===0,outcome:game.result==='draw'?'draw':game.result===0?'win':'loss',qualifiers:qualifiersForDurakPlayer(row.state.telemetry,0,row.state.game.result===0)}]});
  }
  await tickMariaReactions(client,row,now);
  return row;
}
export async function startMariaMatch(pool: Pool, user: string) {
  return cardTransaction(pool, async (client, now) => {
    const activeMaria = await client.query<MariaMatch>('select * from bar_maria_matches where user_id=$1 and ended_at is null', [user]);
    if (activeMaria.rows[0]) return mariaView(await reconcileMaria(client, activeMaria.rows[0]!, now), now);
    await assertFree(client, user, now);
    const id = randomUUID();
    await admitVisitorGame(client, user, 'maria', id, now);
    const game = durak.createGame(() => randomInt(0, 0x100000000) / 0x100000000);
    const state = {
      game,
      seen: now,
      strategy: 2 as const,
      telemetry: createDurakAchievementTelemetry(game),
      characterReactions: createCharacterReactionPlan(`${id}:maria`, now),
    };
    const deadline = new Date(now + mariaDuration(game));
    await client.query('insert into bar_maria_matches(id,user_id,state,deadline_at) values($1,$2,$3,$4)',[id,user,JSON.stringify(state),deadline]);
    return mariaView({id,user_id:user,state,deadline_at:deadline,ended_at:null,started_at:new Date(now)}, now);
  });
}
export async function getMariaMatch(
  pool: Pool,
  user: string,
  id: string,
  command?: { revision: number; action: durak.Action | 'surrender' | 'pause' | 'resume' },
) {
  return cardTransaction(pool, async (client, now) => {
    const result = await client.query<MariaMatch>('select * from bar_maria_matches where id=$1 and user_id=$2 for update',[id,user]);
    let row=result.rows[0]; if(!row) throw new AppError('not_found','Партия не найдена.',404);
    row=await reconcileMaria(client,row,now);
    if (!row.ended_at && row.state.seen != null && now - row.state.seen >= 2000) {
      if (
        row.deadline_at &&
        controlled(row.state.seen, now) &&
        durak.activePlayer(row.state.game) === 0
      )
        row.deadline_at = new Date(now + durak.turnDuration(row.state.game));
      row.state.seen = now;
      await client.query('update bar_maria_matches set state=$2,deadline_at=$3 where id=$1', [
        id,
        JSON.stringify(row.state),
        row.deadline_at,
      ]);
    }
    if(command && !row.ended_at && command.revision===row.state.game.revision) {
      if (command.action === 'pause' || command.action === 'resume') {
        if (command.action === 'pause' && row.deadline_at) {
          row.state.remaining = Math.max(0, row.deadline_at.getTime() - now);
          row.deadline_at = null;
        } else if (command.action === 'resume' && row.state.remaining != null) {
          row.deadline_at = new Date(now + row.state.remaining);
          delete row.state.remaining;
        } else return mariaView(row, now);
        row.state.game.revision++;
        await client.query('update bar_maria_matches set state=$2,deadline_at=$3 where id=$1', [
          id,
          JSON.stringify(row.state),
          row.deadline_at,
        ]);
        return mariaView(row, now);
      }
      if (row.state.remaining != null)
        throw new AppError('card_paused', 'Сначала закрой статистику.', 409);
      const before=row.state.game;
      row.state.telemetry.participated[0]=true;
      const next=command.action==='surrender'?{...before,phase:'ended' as const,result:1 as const,revision:before.revision+1}:durak.applyAction(before,0,command.action);
      if(next===before) throw new AppError('card_invalid_move','Этой картой сейчас нельзя ходить.',400);
      if(command.action!=='surrender')observeDurakGameTransition(row.state.telemetry,before,next,0,command.action);
      if(durak.activePlayer(before)!==durak.activePlayer(next))await resetCardReactions(client,'maria',row.id);
      row.state.game=next; await saveMaria(client,row,now,command.action==='surrender');
      if(command.action!=='surrender')await tickMariaReactions(client,row,now,before);
      await observeBarFeats(client,user,`${row.id}:${next.revision}`,new Date(now),qualifiersForDurakPlayer(row.state.telemetry,0,row.state.game.result===0),'character',{key:row.id,startedAt:row.started_at});
      if(next.result !== null) await recordBarGameResult(client,{eventId:row.id,game:'durak',occurredAt:new Date(now),startedAt:row.started_at,mode:'character',eligible:row.state.telemetry.participated[0]===true,participants:[{userId:user,opponentId:'maria',won:next.result===0,eligible:command.action!=='surrender',outcome:next.result==='draw'?'draw':next.result===0?'win':'loss',qualifiers:qualifiersForDurakPlayer(row.state.telemetry,0,row.state.game.result===0)}]});
    }
    return mariaView(row,now);
  });
}

export async function clearNewGameWaiting(client:PoolClient,users:string[]){
 await client.query('delete from bar_game_queue where user_id=any($1::uuid[])',[users]);
 await client.query("update bar_game_invites set status='cancelled' where status='pending' and (sender_id=any($1::uuid[]) or receiver_id=any($1::uuid[]))",[users]);
}
