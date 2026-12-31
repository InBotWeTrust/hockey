import { shareMessages, shareSchema } from './share.js';
import { fetchTrophyDetails } from '../profile/summary.js';
import type { FastifyPluginAsync } from 'fastify';
import { getFanSummary } from '../social/service.js';
import { z } from 'zod';
import {
  DEFAULT_NEWS_CHANNEL_SLUG,
  getMyChats,
  getMessages,
  type GetMessagesOpts,
  sendMessage,
  type SendMessageOpts,
  deleteMessage,
  markChatAsRead,
  findOrCreateDM,
  createGroupChat,
  addGroupChatMembers,
  removeGroupChatMember,
  searchUsers,
  searchMessages,
  getUnreadCounts,
  addReaction,
  removeReaction,
  getMessageOr404,
  pinChat,
  unpinChat,
  getChatInfo,
  getUserPublicProfile,
  updateMessage,
} from './service.js';
import {
  addChannelPostCommentReaction,
  addChannelPostComment,
  assertAdminUser,
  clearChannelPollVote,
  deleteChannelPost,
  deleteChannelPostComment,
  getChannelPost,
  getChannelPostComments,
  getChannelPostReactionUsers,
  getChannelPostViewers,
  recordChannelPostViews,
  removeChannelPostCommentReaction,
  setChannelPollVote,
  updateChannelPostContent,
} from './channel.js';
import { assertCanAccessChat, assertOwnsMessage } from './guards.js';
import {
  checkAndConsumeRateLimit,
  invalidateUnreadCache,
  getUnreadFromCache,
  setUnreadCache,
} from './cache.js';
import {
  publishMessageNew,
  publishMessageDeleted,
  publishMessageUpdated,
  publishChatRead,
  publishReactionAdded,
  publishReactionRemoved,
} from './events.js';
import { EMOJI_WHITELIST } from './whitelist.js';
import { InvalidInputError } from './errors.js';
import { enqueueFirstDialogMessagePush } from '../push/chat.js';
import { sendNewsPostPush } from '../push/news.js';
import type { PushVapidOptions } from '../push/service.js';
import { createMediaProxyUrl } from '../storage/mediaAccess.js';
import type { ChannelPostCommentDTO, ChatMessageDTO } from './types.js';

const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });

interface ChatAttachmentRow {
  id: string;
  url: string;
  content_type: string;
  size_bytes: number;
  original_name: string;
}

interface ChatRoutesOptions extends PushVapidOptions {
  mediaAccessSecret: string;
}

function attachmentKind(contentType: string): 'image' | 'voice' | 'file' {
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('audio/')) return 'voice';
  return 'file';
}

export async function loadChatAttachments(
  app: Parameters<FastifyPluginAsync>[0],
  userId: string,
  ids: string[],
  mediaAccessSecret: string,
): Promise<Array<Record<string, unknown>>> {
  if (ids.length === 0) return [];
  const { rows } = await app.pg.query<ChatAttachmentRow>(
    `select id, url, content_type, size_bytes, original_name
       from media_objects
      where owner_user_id = $1
        and purpose = 'chat_attachment'
        and id = any($2::uuid[])
      order by array_position($2::uuid[], id)`,
    [userId, ids],
  );
  if (rows.length !== ids.length) {
    throw new InvalidInputError('invalid attachment');
  }
  return rows.map((row) => ({
    id: row.id,
    url: createMediaProxyUrl(mediaAccessSecret, row.id),
    kind: attachmentKind(row.content_type),
    contentType: row.content_type,
    size: row.size_bytes,
    originalName: row.original_name,
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function signMessageAttachmentUrls(
  message: ChatMessageDTO,
  mediaAccessSecret: string,
): ChatMessageDTO {
  if (!isRecord(message.metadata) || !Array.isArray(message.metadata.attachments)) return message;
  const attachments = message.metadata.attachments.map((attachment) => {
    if (!isRecord(attachment) || typeof attachment.id !== 'string') return attachment;
    return {
      ...attachment,
      url: createMediaProxyUrl(mediaAccessSecret, attachment.id),
    };
  });
  return {
    ...message,
    metadata: {
      ...message.metadata,
      attachments,
    },
  };
}

function signCommentAttachmentUrls(
  comment: ChannelPostCommentDTO,
  mediaAccessSecret: string,
): ChannelPostCommentDTO {
  if (!isRecord(comment.metadata) || !Array.isArray(comment.metadata.attachments)) return comment;
  const attachments = comment.metadata.attachments.map((attachment) => {
    if (!isRecord(attachment) || typeof attachment.id !== 'string') return attachment;
    return {
      ...attachment,
      url: createMediaProxyUrl(mediaAccessSecret, attachment.id),
    };
  });
  return {
    ...comment,
    metadata: {
      ...comment.metadata,
      attachments,
    },
  };
}

export const chatRoutes: FastifyPluginAsync<ChatRoutesOptions> = async (app, options) => {
  app.get('/chat/list', { preHandler: [app.authenticate] }, async (req) => {
    return await getMyChats(app.pg, req.user.id);
  });

  app.post('/chat/dm', { preHandler: [app.authenticate] }, async (req) => {
    const body = z.object({ otherUserId: uuid }).parse(req.body);
    return await findOrCreateDM(app.pg, req.user.id, body.otherUserId);
  });

  app.post('/chat/groups', { preHandler: [app.authenticate] }, async (req, reply) => {
    await assertAdminUser(app.pg, req.user.id);
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(500).optional(),
        memberUserIds: z.array(uuid).min(1).max(100),
      })
      .parse(req.body);
    const result = await createGroupChat(app.pg, req.user.id, {
      name: body.name,
      memberUserIds: body.memberUserIds,
      ...(body.description !== undefined ? { description: body.description } : {}),
    });
    await Promise.all(
      [req.user.id, ...body.memberUserIds].map((userId) =>
        invalidateUnreadCache(app.redis, userId),
      ),
    );
    reply.code(201);
    return result;
  });

  app.post('/chat/:chatId/members', { preHandler: [app.authenticate] }, async (req, reply) => {
    await assertAdminUser(app.pg, req.user.id);
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    const body = z.object({ userIds: z.array(uuid).min(1).max(100) }).parse(req.body);
    await addGroupChatMembers(app.pg, chatId, body.userIds);
    await Promise.all(body.userIds.map((userId) => invalidateUnreadCache(app.redis, userId)));
    reply.code(204);
    return null;
  });

  app.delete(
    '/chat/:chatId/members/:userId',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      await assertAdminUser(app.pg, req.user.id);
      const { chatId, userId } = z.object({ chatId: uuid, userId: uuid }).parse(req.params);
      await removeGroupChatMember(app.pg, chatId, userId);
      await invalidateUnreadCache(app.redis, userId);
      reply.code(204);
      return null;
    },
  );

  app.get('/chat/users', { preHandler: [app.authenticate] }, async (req) => {
    const query = z
      .object({
        q: z.string().min(1).max(100),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      })
      .parse(req.query);
    return await searchUsers(app.pg, req.user.id, query);
  });

  app.get('/chat/:chatId/messages', { preHandler: [app.authenticate] }, async (req) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    const query = z
      .object({
        before: isoDate.optional(),
        after: isoDate.optional(),
        around: uuid.optional(),
        radius: z.coerce.number().int().min(1).max(50).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .refine((o) => !(o.around && (o.before !== undefined || o.after !== undefined)), {
        message: 'around is mutually exclusive with before/after',
      })
      .parse(req.query);
    const chat = await assertCanAccessChat(app.pg, req.user.id, chatId);
    const opts: GetMessagesOpts = { limit: query.limit };
    if (query.before !== undefined) opts.before = query.before;
    if (query.after !== undefined) opts.after = query.after;
    if (query.around !== undefined) opts.around = query.around;
    if (query.radius !== undefined) opts.radius = query.radius;
    const messages = (await getMessages(app.pg, chatId, req.user.id, opts)).map((message) =>
      signMessageAttachmentUrls(message, options.mediaAccessSecret),
    );
    if (chat.type === 'channel') {
      await recordChannelPostViews(
        app.pg,
        req.user.id,
        messages.map((message) => message.id),
      );
    }
    return messages;
  });

  app.post('/chat/share', { preHandler: [app.authenticate] }, async (req) => {
    const { events, sent } = await shareMessages(
      app.pg,
      req.user.id,
      shareSchema.parse(req.body),
      () => checkAndConsumeRateLimit(app.redis, req.user.id),
    );
    await Promise.allSettled(
      events.map(async ({ type, message }) => {
        const members = await app.pg.query<{ user_id: string }>(
          'select user_id from chat_members where chat_id=$1',
          [message.chatId],
        );
        await Promise.allSettled(
          members.rows.map((m) => invalidateUnreadCache(app.redis, m.user_id)),
        );
        await publishMessageNew(
          app.pg,
          app.realtime,
          message.chatId,
          type,
          signMessageAttachmentUrls(message, options.mediaAccessSecret),
        );
      }),
    );
    return { sent };
  });
  app.post('/chat/:chatId/messages', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    const body = z
      .object({
        content: z.string().trim().max(4000).default(''),
        replyToId: uuid.optional(),
        pollOptions: z.array(z.string().trim().min(1).max(160)).min(1).max(3).optional(),
        attachmentIds: z.array(uuid).max(10).optional(),
      })
      .refine(
        (value) =>
          value.content.length > 0 ||
          (value.attachmentIds !== undefined && value.attachmentIds.length > 0),
        { message: 'message content or attachment required' },
      )
      .parse(req.body);
    const userId = req.user.id;
    const chat = await assertCanAccessChat(app.pg, userId, chatId);
    if (chat.type === 'channel') {
      await assertAdminUser(app.pg, userId);
      if (body.replyToId !== undefined) {
        throw new InvalidInputError('channel posts do not support replies');
      }
    } else if (body.pollOptions !== undefined) {
      throw new InvalidInputError('polls are only supported in channels');
    }
    await checkAndConsumeRateLimit(app.redis, userId);
    const attachments = await loadChatAttachments(
      app,
      userId,
      body.attachmentIds ?? [],
      options.mediaAccessSecret,
    );
    let isFirstDirectMessage = false;
    if (chat.type === 'direct') {
      const firstMessage = await app.pg.query<{ is_first: boolean }>(
        `select not exists(
           select 1 from messages where chat_id = $1
         ) as is_first`,
        [chatId],
      );
      isFirstDirectMessage = firstMessage.rows[0]?.is_first === true;
    }
    const sendOpts: SendMessageOpts = { chatId, senderId: userId, content: body.content };
    if (body.replyToId !== undefined) sendOpts.replyToId = body.replyToId;
    if (body.pollOptions !== undefined) sendOpts.pollOptions = body.pollOptions;
    if (attachments.length > 0) sendOpts.metadata = { attachments };
    const dto = await sendMessage(app.pg, sendOpts);
    // Invalidate unread cache for all current members so they see fresh counts.
    const members = await app.pg.query<{ user_id: string }>(
      `select user_id from chat_members where chat_id = $1`,
      [chatId],
    );
    await Promise.all(members.rows.map((m) => invalidateUnreadCache(app.redis, m.user_id)));
    await publishMessageNew(app.pg, app.realtime, chatId, chat.type, dto);
    if (chat.type === 'direct' && isFirstDirectMessage) {
      void enqueueFirstDialogMessagePush(app.pg, {
        chatId,
        senderId: userId,
        messageId: dto.id,
        content: dto.content,
      }).catch((err) => app.log.warn({ err, chatId }, 'first dialog push failed'));
    }
    if (chat.type === 'channel' && chat.channel_slug === DEFAULT_NEWS_CHANNEL_SLUG) {
      void sendNewsPostPush(app.pg, {
        senderUserId: userId,
        title: 'Новости игры',
        body: dto.content,
        url: `/chat/${chatId}`,
        tag: `ultimate-hockey-news-${dto.id}`,
      }).catch((err) => app.log.warn({ err, chatId }, 'news push failed'));
    }
    reply.code(201);
    return dto;
  });

  app.delete(
    '/chat/messages/:messageId',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { messageId } = z.object({ messageId: uuid }).parse(req.params);
      const message = await assertOwnsMessage(app.pg, req.user.id, messageId);
      await assertCanAccessChat(app.pg, req.user.id, message.chat_id);
      await deleteMessage(app.pg, messageId);
      const chatRow = await app.pg.query<{ type: 'direct' | 'group' | 'system' | 'channel' }>(
        `select type from chats where id = $1`,
        [message.chat_id],
      );
      if (chatRow.rowCount && chatRow.rowCount > 0) {
        await publishMessageDeleted(
          app.pg,
          app.realtime,
          message.chat_id,
          chatRow.rows[0]!.type,
          messageId,
        );
      }
      reply.code(204);
      return null;
    },
  );

  app.patch('/chat/messages/:messageId', { preHandler: [app.authenticate] }, async (req) => {
    const { messageId } = z.object({ messageId: uuid }).parse(req.params);
    const body = z.object({ content: z.string().trim().min(1).max(4000) }).parse(req.body);
    const message = await assertOwnsMessage(app.pg, req.user.id, messageId);
    await assertCanAccessChat(app.pg, req.user.id, message.chat_id);
    if (
      message.metadata?.forwardedAuthor ||
      ['bar_duel_result','bar_game_invite','bar_game_invite_status'].includes(String(message.metadata?.type)) ||
      message.metadata?.type === 'durak_table' ||
      message.metadata?.party === true
    )
      throw new InvalidInputError('Пересланное сообщение или приглашение нельзя изменить.');
    const chatRow = await app.pg.query<{ type: 'direct' | 'group' | 'system' | 'channel' }>(
      `select type from chats where id = $1 and is_active = true`,
      [message.chat_id],
    );
    if (!chatRow.rowCount || chatRow.rowCount === 0) {
      throw new InvalidInputError('chat is not active');
    }
    const chatType = chatRow.rows[0]!.type;
    if (chatType === 'channel') {
      throw new InvalidInputError('channel posts must be edited through channel endpoint');
    }
    const dto = await updateMessage(app.pg, messageId, body.content, req.user.id);
    await publishMessageUpdated(app.pg, app.realtime, message.chat_id, chatType, dto);
    return dto;
  });

  app.post('/chat/:chatId/read', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    const userId = req.user.id;
    const chat = await assertCanAccessChat(app.pg, userId, chatId);
    await markChatAsRead(app.pg, chatId, userId);
    await invalidateUnreadCache(app.redis, userId);
    await publishChatRead(
      app.pg,
      app.realtime,
      chatId,
      chat.type,
      userId,
      new Date().toISOString(),
    );
    reply.code(204);
    return null;
  });

  app.get('/chat/search', { preHandler: [app.authenticate] }, async (req) => {
    const query = z
      .object({
        q: z.string().min(1).max(200),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    return await searchMessages(app.pg, req.user.id, query);
  });

  app.get('/chat/unread', { preHandler: [app.authenticate] }, async (req) => {
    const userId = req.user.id;
    const cached = await getUnreadFromCache(app.redis, userId);
    if (cached) return cached;
    const counts = await getUnreadCounts(app.pg, userId);
    await setUnreadCache(app.redis, userId, counts);
    return counts;
  });

  app.get('/chat/channel/posts/:postId', { preHandler: [app.authenticate] }, async (req) => {
    const { postId } = z.object({ postId: uuid }).parse(req.params);
    const post = await getChannelPost(app.pg, postId, req.user.id);
    await recordChannelPostViews(app.pg, req.user.id, [postId]);
    return signMessageAttachmentUrls(post, options.mediaAccessSecret);
  });

  app.patch('/chat/channel/posts/:postId', { preHandler: [app.authenticate] }, async (req) => {
    await assertAdminUser(app.pg, req.user.id);
    const { postId } = z.object({ postId: uuid }).parse(req.params);
    const body = z.object({ content: z.string().trim().min(1).max(4000) }).parse(req.body);
    const post = await updateChannelPostContent(app.pg, postId, req.user.id, body.content);
    const signedPost = signMessageAttachmentUrls(post, options.mediaAccessSecret);
    await publishMessageUpdated(app.pg, app.realtime, post.chatId, 'channel', signedPost);
    return signedPost;
  });

  app.delete(
    '/chat/channel/posts/:postId',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      await assertAdminUser(app.pg, req.user.id);
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      const { chatId } = await deleteChannelPost(app.pg, postId);
      await publishMessageDeleted(app.pg, app.realtime, chatId, 'channel', postId);
      reply.code(204);
      return null;
    },
  );

  app.post(
    '/chat/channel/posts/:postId/poll/vote',
    { preHandler: [app.authenticate] },
    async (req) => {
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      const { optionId } = z.object({ optionId: uuid }).parse(req.body);
      return signMessageAttachmentUrls(
        await setChannelPollVote(app.pg, postId, req.user.id, optionId),
        options.mediaAccessSecret,
      );
    },
  );

  app.delete(
    '/chat/channel/posts/:postId/poll/vote',
    { preHandler: [app.authenticate] },
    async (req) => {
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      return signMessageAttachmentUrls(
        await clearChannelPollVote(app.pg, postId, req.user.id),
        options.mediaAccessSecret,
      );
    },
  );

  app.get(
    '/chat/channel/posts/:postId/comments',
    { preHandler: [app.authenticate] },
    async (req) => {
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      return (await getChannelPostComments(app.pg, postId, req.user.id)).map((comment) =>
        signCommentAttachmentUrls(comment, options.mediaAccessSecret),
      );
    },
  );

  app.post(
    '/chat/channel/posts/:postId/comments',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      const body = z
        .object({
          content: z.string().trim().max(4000).default(''),
          replyToId: uuid.optional(),
          attachmentIds: z.array(uuid).max(10).optional(),
        })
        .refine(
          (value) =>
            value.content.length > 0 ||
            (value.attachmentIds !== undefined && value.attachmentIds.length > 0),
          { message: 'comment content or attachment required' },
        )
        .parse(req.body);
      await checkAndConsumeRateLimit(app.redis, req.user.id);
      const attachments = await loadChatAttachments(
        app,
        req.user.id,
        body.attachmentIds ?? [],
        options.mediaAccessSecret,
      );
      if (attachments.some((attachment) => attachment.kind === 'voice')) {
        throw new InvalidInputError('voice comments are not supported');
      }
      const comment = await addChannelPostComment(
        app.pg,
        postId,
        req.user.id,
        body.content,
        body.replyToId,
        attachments.length > 0 ? { attachments } : {},
      );
      reply.code(201);
      return comment;
    },
  );

  app.delete(
    '/chat/channel/comments/:commentId',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { commentId } = z.object({ commentId: uuid }).parse(req.params);
      await deleteChannelPostComment(app.pg, commentId, req.user.id);
      reply.code(204);
      return null;
    },
  );

  app.post(
    '/chat/channel/comments/:commentId/reactions',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { commentId } = z.object({ commentId: uuid }).parse(req.params);
      const { emoji } = z.object({ emoji: z.enum(EMOJI_WHITELIST) }).parse(req.body);
      const result = await addChannelPostCommentReaction(app.pg, commentId, req.user.id, emoji);
      reply.code(201);
      return { commentId, emoji, removed: result.removed };
    },
  );

  app.delete(
    '/chat/channel/comments/:commentId/reactions',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { commentId } = z.object({ commentId: uuid }).parse(req.params);
      const { emoji } = z.object({ emoji: z.enum(EMOJI_WHITELIST) }).parse(req.body);
      await removeChannelPostCommentReaction(app.pg, commentId, req.user.id, emoji);
      reply.code(204);
      return null;
    },
  );

  app.get('/chat/channel/posts/:postId/views', { preHandler: [app.authenticate] }, async (req) => {
    await assertAdminUser(app.pg, req.user.id);
    const { postId } = z.object({ postId: uuid }).parse(req.params);
    return await getChannelPostViewers(app.pg, postId);
  });

  app.get(
    '/chat/channel/posts/:postId/reactions/users',
    { preHandler: [app.authenticate] },
    async (req) => {
      await assertAdminUser(app.pg, req.user.id);
      const { postId } = z.object({ postId: uuid }).parse(req.params);
      return await getChannelPostReactionUsers(app.pg, postId);
    },
  );

  app.post(
    '/chat/messages/:messageId/reactions',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { messageId } = z.object({ messageId: uuid }).parse(req.params);
      const { emoji } = z.object({ emoji: z.enum(EMOJI_WHITELIST) }).parse(req.body);
      const userId = req.user.id;
      const message = await getMessageOr404(app.pg, messageId);
      const chat = await assertCanAccessChat(app.pg, userId, message.chat_id);
      const result = await addReaction(app.pg, messageId, userId, emoji);
      if (result.removed) {
        await publishReactionRemoved(
          app.pg,
          app.realtime,
          chat.id,
          chat.type,
          messageId,
          userId,
          result.removed,
        );
      }
      if (result.added) {
        await publishReactionAdded(
          app.pg,
          app.realtime,
          chat.id,
          chat.type,
          messageId,
          userId,
          result.added,
        );
      }
      reply.code(201);
      // `removed` echoes the prior emoji from this user (or null) so the
      // caller can dedupe its optimistic UI against the upcoming WS
      // `reaction:removed` event on switch.
      return { messageId, emoji, removed: result.removed };
    },
  );

  app.get('/chat/:chatId/info', { preHandler: [app.authenticate] }, async (req) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    await assertCanAccessChat(app.pg, req.user.id, chatId);
    return await getChatInfo(app.pg, chatId);
  });

  app.get('/users/:userId', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { userId } = z.object({ userId: uuid }).parse(req.params);
    const {summary,countersOnly} = z.object({summary:z.enum(['true','false']).optional(),countersOnly:z.enum(['true','false']).optional()}).parse(req.query);
    const profile = await getUserPublicProfile(app.pg, userId, {summary:summary==='true',countersOnly:countersOnly==='true'});
    if (!profile) {
      reply.code(404);
      return { error: { code: 'user_not_found', message: 'user not found' } };
    }
    return {...profile,social:await getFanSummary(app.pg,req.user.id,userId)};
  });

  app.get('/users/:userId/trophies', { preHandler: [app.authenticate] }, async (req, reply) => {
    const {userId} = z.object({userId:uuid}).parse(req.params);
    const player = await app.pg.query("select 1 from users where id=$1 and account_kind='player'",[userId]);
    if (!player.rowCount) {
      reply.code(404);
      return {error:{code:'user_not_found',message:'user not found'}};
    }
    const paging = z.object({
      section: z.enum(['regularSeasonWins','tournamentChampionships','tournamentPodiums','completedChallenges']),
      offset: z.coerce.number().int().min(0).max(100000).default(0),
    }).parse(req.query);
    const details = await fetchTrophyDetails(app.pg,userId,{section:paging.section,limit:21,offset:paging.offset});
    const hasMore = details[paging.section].length > 20;
    details[paging.section].splice(20);
    return {...details,nextOffset:hasMore ? paging.offset + 20 : null};
  });

  app.post('/chat/:chatId/pin', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    await assertCanAccessChat(app.pg, req.user.id, chatId);
    await pinChat(app.pg, req.user.id, chatId);
    reply.code(204);
    return null;
  });

  app.delete('/chat/:chatId/pin', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    await assertCanAccessChat(app.pg, req.user.id, chatId);
    await unpinChat(app.pg, req.user.id, chatId);
    reply.code(204);
    return null;
  });

  app.delete(
    '/chat/messages/:messageId/reactions',
    { preHandler: [app.authenticate] },
    async (req, reply) => {
      const { messageId } = z.object({ messageId: uuid }).parse(req.params);
      const { emoji } = z.object({ emoji: z.enum(EMOJI_WHITELIST) }).parse(req.body);
      const userId = req.user.id;
      const message = await getMessageOr404(app.pg, messageId);
      const chat = await assertCanAccessChat(app.pg, userId, message.chat_id);
      const result = await removeReaction(app.pg, messageId, userId, emoji);
      if (result.removed) {
        await publishReactionRemoved(
          app.pg,
          app.realtime,
          chat.id,
          chat.type,
          messageId,
          userId,
          emoji,
        );
      }
      reply.code(204);
      return null;
    },
  );
};
