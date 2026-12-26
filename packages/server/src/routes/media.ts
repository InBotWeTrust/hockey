import { telegramAvatarRoutes } from './telegramAvatar.js';
import { Buffer } from 'node:buffer';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { assertCanAccessChat } from '../chat/guards.js';
import { assertAdminUser } from '../chat/channel.js';
import { appendEvent } from '../duel/eventLog.js';
import { createMediaObjectKey, type ObjectStorageClient } from '../storage/objectStorage.js';
import { createMediaProxyUrl, verifyMediaAccessToken } from '../storage/mediaAccess.js';

type MediaPurpose = 'chat_attachment' | 'profile_avatar' | 'chat_avatar';
type MediaKind = 'image' | 'voice' | 'file';

interface MediaRoutesOptions {
  telegramAvatarProxyUrl?: string;
  objectStorage?: ObjectStorageClient;
  mediaAccessSecret: string;
  systemUserId?: string;
}

interface MediaObjectRow {
  id: string;
  owner_user_id: string;
  purpose: MediaPurpose;
  object_key: string;
  url: string;
  content_type: string;
  size_bytes: number;
  original_name: string;
  created_at: Date;
}

interface ByteRange {
  start: number;
  end: number;
}

const uuid = z.string().uuid();
const MB = 1024 * 1024;
const avatarContentTypes = new Set(['image/webp']);
const chatContentTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'application/pdf',
  'application/zip',
  'application/octet-stream',
  'text/plain',
]);
const mediaLimits = {
  avatarWebpBytes: 2 * MB,
  chatImageBytes: 10 * MB,
  chatVoiceBytes: 25 * MB,
  chatFileBytes: 25 * MB,
};

function readHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeContentType(value: string | string[] | undefined): string {
  return readHeader(value)?.split(';')[0]?.trim().toLowerCase() ?? '';
}

function cleanOriginalName(value: string | string[] | undefined): string {
  return (readHeader(value) ?? '')
    .replace(/[^\wа-яА-ЯёЁ ._()-]/g, '')
    .trim()
    .slice(0, 160);
}

function mediaKind(contentType: string): MediaKind {
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('audio/')) return 'voice';
  return 'file';
}

function chatUploadLimit(contentType: string): number {
  const kind = mediaKind(contentType);
  if (kind === 'image') return mediaLimits.chatImageBytes;
  if (kind === 'voice') return mediaLimits.chatVoiceBytes;
  return mediaLimits.chatFileBytes;
}

function parseByteRange(value: string | string[] | undefined, size: number): ByteRange | null {
  const header = readHeader(value);
  if (header === undefined || header.trim().length === 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (match === null) return null;

  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';
  if (rawStart.length === 0 && rawEnd.length === 0) return null;

  if (rawStart.length === 0) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return null;
    const start = Math.max(0, size - suffixLength);
    return { start, end: size - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd.length > 0 ? Number(rawEnd) : size - 1;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    return null;
  }
  return { start, end: Math.min(end, size - 1) };
}

function mapMedia(row: MediaObjectRow, mediaAccessSecret: string) {
  return {
    id: row.id,
    url: createMediaProxyUrl(mediaAccessSecret, row.id),
    key: row.object_key,
    kind: mediaKind(row.content_type),
    contentType: row.content_type,
    size: row.size_bytes,
    originalName: row.original_name,
    createdAt: row.created_at.toISOString(),
  };
}

async function saveMediaObject({
  app,
  ownerUserId,
  purpose,
  objectKey,
  url,
  contentType,
  size,
  originalName,
}: {
  app: Parameters<FastifyPluginAsync>[0];
  ownerUserId: string;
  purpose: MediaPurpose;
  objectKey: string;
  url: string;
  contentType: string;
  size: number;
  originalName: string;
}): Promise<MediaObjectRow> {
  const { rows } = await app.pg.query<MediaObjectRow>(
    `insert into media_objects
       (owner_user_id, purpose, object_key, url, content_type, size_bytes, original_name)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id, owner_user_id, purpose, object_key, url, content_type,
               size_bytes, original_name, created_at`,
    [ownerUserId, purpose, objectKey, url, contentType, size, originalName],
  );
  return rows[0]!;
}

async function uploadMedia({
  app,
  objectStorage,
  userId,
  purpose,
  prefix,
  body,
  contentType,
  originalName,
  mediaAccessSecret,
}: {
  app: Parameters<FastifyPluginAsync>[0];
  objectStorage: ObjectStorageClient;
  userId: string;
  purpose: MediaPurpose;
  prefix: string;
  body: Buffer;
  contentType: string;
  originalName: string;
  mediaAccessSecret: string;
}) {
  const key = createMediaObjectKey({ prefix, contentType });
  let uploaded;
  try {
    uploaded = await objectStorage.uploadObject({ key, body, contentType });
  } catch (err) {
    app.log.error({ err, key, purpose, userId }, 'object storage media upload failed');
    throw new AppError('storage_upload_failed', 'Не удалось загрузить файл в хранилище', 502);
  }
  const row = await saveMediaObject({
    app,
    ownerUserId: userId,
    purpose,
    objectKey: uploaded.key,
    url: uploaded.url,
    contentType: uploaded.contentType,
    size: uploaded.size,
    originalName,
  });
  return mapMedia(row, mediaAccessSecret);
}

function assertUploadBody(
  body: unknown,
  contentType: string,
  allowedTypes: Set<string>,
  maxBytes: number,
): Buffer {
  if (!allowedTypes.has(contentType)) {
    throw new AppError('unsupported_media_type', 'unsupported media type', 415);
  }
  if (!(body instanceof Buffer) || body.byteLength === 0) {
    throw new AppError('bad_request', 'empty upload body', 400);
  }
  if (body.byteLength > maxBytes) {
    throw new AppError('payload_too_large', 'upload is too large', 413);
  }
  return body;
}

export const mediaRoutes: FastifyPluginAsync<MediaRoutesOptions> = async (app, options) => {
  await app.register(telegramAvatarRoutes, options.telegramAvatarProxyUrl ? { proxyUrl: options.telegramAvatarProxyUrl } : {});
  app.addContentTypeParser(
    /^(?:image\/(?:jpeg|png|webp|gif)|audio\/(?:mpeg|mp4|wav|ogg|webm)|application\/(?:pdf|zip|octet-stream)|text\/plain)$/i,
    {
      parseAs: 'buffer',
      bodyLimit: options.objectStorage?.maxUploadBytes ?? mediaLimits.chatFileBytes,
    },
    (_req, body, done) => done(null, body),
  );

  app.get('/media/:mediaId', async (req, reply) => {
    if (options.objectStorage === undefined) {
      throw new AppError('storage_not_configured', 'object storage is not configured', 503);
    }

    const { mediaId } = z.object({ mediaId: uuid }).parse(req.params);
    const token = z.object({ t: z.string().min(1) }).parse(req.query).t;
    if (!verifyMediaAccessToken(options.mediaAccessSecret, mediaId, token)) {
      throw new AppError('forbidden', 'invalid media token', 403);
    }

    const { rows } = await app.pg.query<MediaObjectRow>(
      `select id, owner_user_id, purpose, object_key, url, content_type,
              size_bytes, original_name, created_at
         from media_objects
        where id = $1`,
      [mediaId],
    );
    const row = rows[0];
    if (row === undefined) throw new AppError('not_found', 'media not found', 404);

    // Object keys are immutable; use the size recorded at upload to reject invalid ranges
    // without fetching the object, and ask storage for only the requested bytes.
    const size = Number(row.size_bytes);
    const range = parseByteRange(req.headers.range, size);
    const filename = encodeURIComponent(row.original_name || 'media');
    reply.header('Accept-Ranges', 'bytes');
    if (req.headers.range !== undefined && range === null) {
      reply.header('Content-Range', `bytes */${size}`).code(416);
      return Buffer.alloc(0);
    }

    const controller = new AbortController();
    const onClose = () => controller.abort();
    reply.raw.once('close', onClose);
    let object;
    try {
      object = await options.objectStorage.getObjectStream({
        key: row.object_key,
        signal: controller.signal,
        ...(range ? {range: {...range, total: size}} : {}),
      });
    } catch (err) {
      reply.raw.off('close', onClose);
      app.log.error({ err, mediaId, key: row.object_key }, 'object storage media read failed');
      throw new AppError('storage_read_failed', 'Не удалось открыть файл', 502);
    }
    object.body.once('close', () => reply.raw.off('close', onClose));
    reply
      .header('Cache-Control', 'private, max-age=86400')
      .header('Content-Disposition', `inline; filename*=UTF-8''${filename}`)
      .type(row.content_type || object.contentType);
    if (range !== null) {
      reply.code(206)
        .header('Content-Length', String(range.end - range.start + 1))
        .header('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    } else {
      reply.header('Content-Length', String(size));
    }
    return reply.send(object.body);
  });

  app.post('/me/avatar', { preHandler: [app.authenticate] }, async (req) => {
    if (options.objectStorage === undefined) {
      throw new AppError('storage_not_configured', 'object storage is not configured', 503);
    }

    const contentType = normalizeContentType(req.headers['content-type']);
    const body = assertUploadBody(
      req.body,
      contentType,
      avatarContentTypes,
      Math.min(mediaLimits.avatarWebpBytes, options.objectStorage.maxUploadBytes),
    );
    const media = await uploadMedia({
      app,
      objectStorage: options.objectStorage,
      userId: req.user.id,
      purpose: 'profile_avatar',
      prefix: `avatars/${req.user.id}`,
      body,
      contentType,
      originalName: cleanOriginalName(req.headers['x-file-name']),
      mediaAccessSecret: options.mediaAccessSecret,
    });

    await app.pg.query(
      `update users
          set custom_avatar_url = $1,
              custom_display_name = coalesce(custom_display_name, display_name),
              avatar_url = $1,
              display_source = 'custom'
        where id = $2`,
      [media.url, req.user.id],
    );
    await appendEvent(app.pg, req.user.id, 'profile_avatar_uploaded', {
      media_id: media.id,
      key: media.key,
      size: media.size,
      content_type: media.contentType,
    });

    return {
      avatarUrl: media.url,
      customAvatarUrl: media.url,
      displaySource: 'custom',
      media,
    };
  });

  app.post('/chat/:chatId/uploads', { preHandler: [app.authenticate] }, async (req) => {
    if (options.objectStorage === undefined) {
      throw new AppError('storage_not_configured', 'object storage is not configured', 503);
    }

    const { chatId } = z.object({ chatId: uuid }).parse(req.params);
    await assertCanAccessChat(app.pg, req.user.id, chatId);

    const contentType = normalizeContentType(req.headers['content-type']);
    const body = assertUploadBody(
      req.body,
      contentType,
      chatContentTypes,
      Math.min(chatUploadLimit(contentType), options.objectStorage.maxUploadBytes),
    );
    const media = await uploadMedia({
      app,
      objectStorage: options.objectStorage,
      userId: req.user.id,
      purpose: 'chat_attachment',
      prefix: `chat/${chatId}/${req.user.id}`,
      body,
      contentType,
      originalName: cleanOriginalName(req.headers['x-file-name']),
      mediaAccessSecret: options.mediaAccessSecret,
    });
    await appendEvent(app.pg, req.user.id, 'chat_attachment_uploaded', {
      chat_id: chatId,
      media_id: media.id,
      key: media.key,
      size: media.size,
      content_type: media.contentType,
    });

    return { media };
  });

  app.post(
    '/admin/communications/dialogs/:chatId/uploads',
    { preHandler: [app.authenticate] },
    async (req) => {
      if (options.objectStorage === undefined) {
        throw new AppError('storage_not_configured', 'object storage is not configured', 503);
      }
      if (options.systemUserId === undefined) {
        throw new AppError('configuration_error', 'SYSTEM_USER_ID is required', 409);
      }

      const { chatId } = z.object({ chatId: uuid }).parse(req.params);
      await assertAdminUser(app.pg, req.user.id);
      const officialDialog = await app.pg.query<{ id: string }>(
        `select c.id
           from chats c
           join chat_members official_member
             on official_member.chat_id = c.id and official_member.user_id = $2
           join users official on official.id = official_member.user_id
           join chat_members player_member
             on player_member.chat_id = c.id and player_member.user_id <> $2
           join users player on player.id = player_member.user_id
          where c.id = $1
            and c.type = 'direct'
            and c.is_active = true
            and official.account_kind = 'official'
            and player.account_kind = 'player'
          limit 1`,
        [chatId, options.systemUserId],
      );
      if (officialDialog.rows[0] === undefined) {
        throw new AppError('not_found', 'official dialog not found', 404);
      }

      const contentType = normalizeContentType(req.headers['content-type']);
      const body = assertUploadBody(
        req.body,
        contentType,
        chatContentTypes,
        Math.min(chatUploadLimit(contentType), options.objectStorage.maxUploadBytes),
      );
      const media = await uploadMedia({
        app,
        objectStorage: options.objectStorage,
        userId: req.user.id,
        purpose: 'chat_attachment',
        prefix: `official-dialog/${chatId}/${req.user.id}`,
        body,
        contentType,
        originalName: cleanOriginalName(req.headers['x-file-name']),
        mediaAccessSecret: options.mediaAccessSecret,
      });
      await appendEvent(app.pg, req.user.id, 'admin_official_dialog_attachment_uploaded', {
        chat_id: chatId,
        media_id: media.id,
        key: media.key,
        size: media.size,
        content_type: media.contentType,
      });

      return { media };
    },
  );
};
