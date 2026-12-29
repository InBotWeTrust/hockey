import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { assertBarGameAccess } from '../bar/gameAccess.js';
import { AppError } from '../plugins/errors.js';
import { assertCanAccessChat } from './guards.js';
import { InvalidInputError, MessageNotFoundError } from './errors.js';
import { findOrCreateDM, sendMessage } from './service.js';
import type { ChatMessageDTO, ChatType, MessageRow } from './types.js';

const id = z.string().uuid();
export const shareSchema = z
  .object({
    requestId: id,
    source: z.union([z.object({ roomId: id }).strict(), z.object({ messageId: id }).strict()]),
    targets: z
      .array(z.union([z.object({ chatId: id }).strict(), z.object({ userId: id }).strict()]))
      .min(1)
      .max(5),
  })
  .strict();
type Share = z.infer<typeof shareSchema>;
async function contentFor(client: PoolClient, user: string, source: Share['source']) {
  let roomId = 'roomId' in source ? source.roomId : undefined;
  const metadata: Record<string, unknown> = {};
  if ('messageId' in source) {
    const row = (
      await client.query<MessageRow>(
        `select m.*,case when u.blocked_at is null then u.display_name end as sender_display_name
       from messages m join users u on u.id=m.sender_id
       where m.id=$1 and not m.is_deleted for share of m`,
        [source.messageId],
      )
    ).rows[0];
    if (!row) throw new MessageNotFoundError(source.messageId);
    const chat = await assertCanAccessChat(client, user, row.chat_id);
    const meta = row.metadata ?? {};
    if (chat.type === 'channel') throw new InvalidInputError('Публикации канала переслать нельзя.');
    metadata.forwardedAuthor =
      typeof meta.forwardedAuthor === 'string'
        ? meta.forwardedAuthor
        : (row.sender_display_name ?? 'Участник');
    if (meta.type === 'durak_table' || (meta.type === 'bar_game_invite' && meta.party === true)) {
      roomId = id.parse(meta.roomId);
    } else {
      if (meta.type != null) throw new InvalidInputError('Этот тип сообщения нельзя переслать.');
      if (Array.isArray(meta.attachments)) metadata.attachments = meta.attachments;
      return { content: row.content, metadata };
    }
  }
  const room = (
    await client.query<{ allowed: boolean; open: boolean }>(
      `select (data->'seats') ? $2 as allowed,
       data#>>'{party,open}'='true' and data->>'status'='waiting'
         and not (data#>'{party,removed}' ? $2) as open
     from bar_card_rooms where id=$1 and data ? 'party' for share`,
      [roomId, user],
    )
  ).rows[0];
  if (!room || ('roomId' in source && !room.allowed))
    throw new AppError('forbidden', 'Нет доступа к столу.', 403);
  if (!room.open) throw new AppError('closed', 'Приглашения закрыты.', 409);
  return {
    content: 'Дурак · приглашение за стол',
    metadata: { ...metadata, type: 'durak_table', roomId },
  };
}
export async function shareMessages(
  pool: Pool,
  user: string,
  input: Share,
  consume: () => Promise<void>,
) {
  const client = await pool.connect();
  const events: { type: ChatType; message: ChatMessageDTO }[] = [];
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
      'chat-share:' + user,
    ]);
    const receipt = (
      await client.query<{ sent: number; same: boolean }>(
        'select sent,request=$3::jsonb as same from chat_share_receipts where sender_id=$1 and request_id=$2',
        [user, input.requestId, JSON.stringify(input)],
      )
    ).rows[0];
    if (receipt) {
      if (!receipt.same) throw new InvalidInputError('Запрос уже использован.');
      await client.query('commit');
      return { sent: receipt.sent, events };
    }
    const payload = await contentFor(client, user, input.source);
    const destinations = new Map<string, ChatType>();
    for (const target of input.targets) {
      let chatId: string;
      if ('userId' in target) {
        const valid = await client.query(
          "select id from users where id=$1 and blocked_at is null and account_kind='player'",
          [target.userId],
        );
        if (!valid.rowCount) throw new InvalidInputError('Игрок недоступен.');
        chatId = (await findOrCreateDM(pool, user, target.userId, client)).chatId;
      } else chatId = target.chatId;
      const chat = await assertCanAccessChat(client, user, chatId);
      if (chat.type === 'channel') throw new InvalidInputError('В канал пересылать нельзя.');
      if (payload.metadata.type === 'durak_table' && chat.type === 'direct') {
        const { rows } = await client.query<{ user_id: string }>(
          'select user_id from chat_members where chat_id=$1 and user_id<>$2',
          [chatId, user],
        );
        for (const recipient of rows)
          await assertBarGameAccess(client, recipient.user_id, 'cards', 'recipient');
      }
      destinations.set(chatId, chat.type);
    }
    for (const [chatId, type] of destinations) {
      await consume();
      const message = await sendMessage(pool, { chatId, senderId: user, ...payload }, client);
      events.push({ type, message });
    }
    await client.query(
      'insert into chat_share_receipts(sender_id,request_id,request,sent) values($1,$2,$3,$4)',
      [user, input.requestId, JSON.stringify(input), events.length],
    );
    await client.query('commit');
    return { sent: events.length, events };
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
