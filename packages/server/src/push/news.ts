import type { Pool } from 'pg';
import {
  isPushEventAllowed,
  mapPushPreferencesRow,
  type PushPreferencesRow,
} from './preferences.js';
import type { WebPushPayload } from './service.js';
import { renderPushNotificationPayload } from './templates.js';

interface NewsPushRecipientRow extends PushPreferencesRow {
  user_id: string;
}

type Queryable = Pick<Pool, 'query'>;

export interface SendNewsPostPushInput {
  senderUserId: string;
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export interface SendNewsPostPushResult {
  total: number;
  queued: number;
  skipped: number;
}

const BODY_LIMIT = 180;

function compactBody(body: string): string {
  const normalized = body
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length <= BODY_LIMIT) return normalized;
  return `${normalized.slice(0, BODY_LIMIT - 1).trimEnd()}…`;
}

function buildPayload(base: WebPushPayload, input: SendNewsPostPushInput): WebPushPayload {
  const payload: WebPushPayload = {
    title: base.title,
    body: compactBody(base.body),
    url: input.url,
  };
  if (input.tag !== undefined) payload.tag = input.tag;
  return payload;
}

async function enqueueNewsPushDeliveries(
  pool: Queryable,
  userIds: string[],
  eventKey: string,
  payload: WebPushPayload,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const result = await pool.query(
    `insert into push_delivery_log
       (user_id, event_type, event_key, status, payload, next_attempt_at)
     select user_id, 'news.posted', $2, 'queued', $3::jsonb, now()
       from unnest($1::uuid[]) as recipient(user_id)
     on conflict (user_id, event_type, event_key) do nothing`,
    [userIds, eventKey, JSON.stringify(payload)],
  );
  return result.rowCount ?? 0;
}

export async function sendNewsPostPush(
  pool: Pool,
  input: SendNewsPostPushInput,
): Promise<SendNewsPostPushResult> {
  const { rows } = await pool.query<NewsPushRecipientRow>(
    `select ps.user_id::text,
            pref.chat_new_dialog_message,
            pref.daily_game,
            pref.training_available,
            pref.game_news
       from (
         select user_id from push_subscriptions where user_id <> $1
         union
         select user_id from android_push_installations
          where user_id <> $1 and disabled_at is null
       ) ps
       left join user_push_preferences pref on pref.user_id = ps.user_id
      order by ps.user_id`,
    [input.senderUserId],
  );

  const rendered = await renderPushNotificationPayload(
    pool,
    'news.posted',
    {
      postContent: input.body,
      chatId: input.url.startsWith('/chat/') ? input.url.slice('/chat/'.length) : '',
    },
    {
      title: input.title,
      body: input.body,
      url: input.url,
    },
  );
  if (rendered === null) {
    return { total: rows.length, queued: 0, skipped: rows.length };
  }

  const payload = buildPayload(rendered, input);
  const recipients: string[] = [];
  for (const row of rows) {
    const preferences = mapPushPreferencesRow(row);
    if (isPushEventAllowed(preferences, 'news.posted')) recipients.push(row.user_id);
  }
  const queued = await enqueueNewsPushDeliveries(
    pool,
    recipients,
    `news:${input.tag ?? input.url}`,
    payload,
  );

  return { total: rows.length, queued, skipped: rows.length - recipients.length };
}
