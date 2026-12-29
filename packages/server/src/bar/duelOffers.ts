import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { cardTransaction, assertFree } from './durakService.js';
import { changed, checkOffer, type DuelKind } from './duelStakes.js';
import { createBarInviteMessage } from './inviteChat.js';
import { BAR_INVITATION_MS } from './invitationDeadline.js';
import { assertBarGameAccess } from './gameAccess.js';
import { AppError } from '../plugins/errors.js';

export function counterOffer(
  pool: Pool,
  user: string,
  original: string,
  cards: boolean,
  stars: number,
) {
  return cardTransaction(pool, async (c, now) => {
    const table = cards ? 'bar_card_invites' : 'bar_game_invites';
    const {
      rows: [old],
    } = await c.query<{
      sender_id: string;
      receiver_id: string;
      kind: DuelKind;
      stars: number;
      room_id?: string;
      status: string;
      expires_at: Date;
    }>(`select * from ${table} where id=$1 and receiver_id=$2 for update`, [original, user]);
    if (!old || old.room_id) throw new AppError('not_found', 'Вызов не найден.', 404);
    const {
      rows: [prior],
    } = await c.query(`select id,stars from ${table} where counter_to=$1`, [original]);
    if (prior?.stars === stars) return { id: prior.id as string };
    if (old.status !== 'pending' || old.expires_at.getTime() <= now) changed();
    if (stars === old.stars) throw new AppError('same_stake', 'Выбери другую сумму.', 409);
    const kind = cards ? 'cards' : old.kind;
    await assertBarGameAccess(c, user, kind);
    await assertBarGameAccess(c, old.sender_id, kind, 'recipient');
    await checkOffer(c, user, stars);
    await assertFree(c, user, now);
    await assertFree(c, old.sender_id, now);
    const id = randomUUID(),
      expiresAt = new Date(now + BAR_INVITATION_MS);
    await c.query(`update ${table} set status='cancelled' where id=$1`, [original]);
    const args = [id, user, old.sender_id, expiresAt, stars, original];
    if (cards)
      await c.query(
        'insert into bar_card_invites(id,sender_id,receiver_id,expires_at,stars,counter_to) values($1,$2,$3,$4,$5,$6)',
        args,
      );
    else
      await c.query(
        'insert into bar_game_invites(id,sender_id,receiver_id,expires_at,stars,counter_to,kind) values($1,$2,$3,$4,$5,$6,$7)',
        [...args, kind],
      );
    await createBarInviteMessage(pool, c, {
      id,
      senderId: user,
      receiverId: old.sender_id,
      kind,
      capacity: 2,
      roomId: null,
      expiresAt,
      stars,
      counter: true,
    });
    return { id };
  });
}
