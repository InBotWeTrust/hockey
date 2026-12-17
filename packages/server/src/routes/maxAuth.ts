import { send } from '../auth/maxBot.js';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { ensureNewUserReferral } from '../referrals/service.js';
import type { AppUser, FindOrCreateInput } from '../auth/users.js';

export interface MaxOptions {
  token: string;
  secret: string;
}
interface Attempt {
  id: string;
  link_user: string | null;
  max_uid: string | null;
  first_name: string | null;
  confirmed: boolean;
  failures: number;
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const actor = z.object({
  user_id: z.number().int().positive().safe(),
  is_bot: z.literal(false),
  first_name: z.string().optional(),
});
const update = z.discriminatedUnion('update_type', [
  z.object({ update_type: z.literal('bot_started'), payload: z.string(), user: actor }),
  z.object({
    update_type: z.literal('message_callback'),
    callback: z.object({ user: actor, payload: z.string(), callback_id: z.string() }),
  }),
]);
const exchange = z.object({
  proof: z.string().regex(/^[\w-]{43}$/),
  id: z.string().regex(/^[\w-]{32}$/),
  pin: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  register: z.boolean().optional(),
  timezone: z.string().optional(),
  referralCode: z.string().trim().min(1).max(32).optional(),
  referralSource: z.enum(['manual', 'link']).optional(),
  installationId: z.string().min(8).max(128).optional(),
});
function pin(secret: string, id: string, uid: string) {
  return String(
    createHmac('sha256', secret)
      .update('max-link:' + id + ':' + uid)
      .digest()
      .readUInt32BE() % 1000000,
  ).padStart(6, '0');
}
export function registerMaxAuth(
  app: FastifyInstance,
  opts: MaxOptions,
  metadata: (req: FastifyRequest, input: z.infer<typeof exchange>) => Partial<FindOrCreateInput>,
  issue: (user: AppUser) => Promise<unknown>,
) {
  app.post('/auth/max/start', async (req, reply) => {
    const { link } = z.object({ link: z.boolean() }).parse(req.body);
    if (link) await app.authenticate(req, reply);
    // Caddy sets X-Forwarded-For on the private server network.
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string' ? forwarded.split(',').at(-1)?.trim() : undefined;
    const limit = 'max-start:' + digest(clientIp || req.ip);
    const count = await app.redis.incr(limit);
    if (count === 1) await app.redis.expire(limit, 60);
    if (count > 20) throw new AppError('rate_limit', 'Слишком много попыток', 429);
    const id = randomBytes(24).toString('base64url'),
      proof = randomBytes(32).toString('base64url');
    await app.pg.query('delete from max_login_attempt where expires_at<=now()');
    await app.pg.query('insert into max_login_attempt(id,proof_hash,link_user) values($1,$2,$3)', [
      id,
      digest(proof),
      link ? req.user.id : null,
    ]);
    reply.header('Cache-Control', 'no-store');
    return { id, proof };
  });

  app.post('/auth/max/webhook', async (req) => {
    const secret = req.headers['x-max-bot-api-secret'];
    if (
      typeof secret !== 'string' ||
      !timingSafeEqual(Buffer.from(digest(secret)), Buffer.from(digest(opts.secret)))
    )
      throw new AppError('forbidden', 'Invalid webhook', 403);
    const parsed = update.safeParse(req.body);
    if (!parsed.success) return { ok: true };
    const event = parsed.data;
    const { user, payload } = event.update_type === 'bot_started' ? event : event.callback;
    const uid = String(user.user_id);
    if (event.update_type === 'bot_started') {
      const id = /^uh_([\w-]{32})$/.exec(payload)?.[1];
      if (!id) return { ok: true };
      const {
        rows: [row],
      } = await app.pg.query<Attempt>(
        `update max_login_attempt set max_uid=$2,first_name=$3
 where id=$1 and expires_at>now() and not confirmed and max_uid is null returning *`,
        [id, uid, user.first_name?.trim().slice(0, 32) || 'Игрок'],
      );
      if (!row) return { ok: true };
      try {
        await send(
          opts.token,
          'messages?user_id=' + uid,
          row.link_user
            ? {
                text:
                  'Код привязки MAX к карьере в Ультимейт Хоккей: ' +
                  pin(opts.secret, id, uid) +
                  '. Введите только в настройках своей игры. Никому не сообщайте код.',
              }
            : {
                text:
                  'Вход в Ультимейт Хоккей. Сверьте номер ' +
                  id.slice(0, 6) +
                  ' с игрой. Если вы не начинали вход на своём устройстве, не подтверждайте.',
                attachments: [
                  {
                    type: 'inline_keyboard',
                    payload: {
                      buttons: [
                        [{ type: 'callback', text: 'Подтвердить вход', payload: 'uh_ok_' + id }],
                      ],
                    },
                  },
                ],
              },
        );
      } catch (error) {
        await app.pg.query(
          'update max_login_attempt set max_uid=null,first_name=null where id=$1 and not confirmed',
          [id],
        );
        throw error;
      }
    } else {
      const id = /^uh_ok_([\w-]{32})$/.exec(payload)?.[1];
      if (!id) return { ok: true };
      const result = await app.pg.query(
        `update max_login_attempt set confirmed=true
 where id=$1 and max_uid=$2 and link_user is null and expires_at>now() and not confirmed`,
        [id, uid],
      );
      if (result.rowCount)
        await send(
          opts.token,
          'answers?callback_id=' + encodeURIComponent(event.callback.callback_id),
          { notification: 'Вход подтверждён. Вернитесь в игру.' },
        );
    }
    return { ok: true };
  });

  app.post('/auth/max/exchange', async (req, reply) => {
    const input = exchange.parse(req.body);
    if (input.pin) await app.authenticate(req, reply);
    reply.header('Cache-Control', 'no-store');
    const client = await app.pg.connect();
    let user: AppUser;
    try {
      await client.query('begin');
      const {
        rows: [a],
      } = await client.query<Attempt>(
        `select * from max_login_attempt where id=$1 and proof_hash=$2 and expires_at>now() for update`,
        [input.id, digest(input.proof)],
      );
      if (!a || a.failures >= 5) throw new AppError('expired', 'Запрос устарел', 410);
      if (a.link_user) {
        if (!input.pin || req.user.id !== a.link_user)
          throw new AppError('forbidden', 'Invalid owner', 403);
        if (!a.max_uid || pin(opts.secret, a.id, a.max_uid) !== input.pin) {
          await client.query('update max_login_attempt set failures=failures+1 where id=$1', [
            a.id,
          ]);
          await client.query('commit');
          return { state: 'wrong_pin' };
        }
      } else if (!a.confirmed || !a.max_uid) {
        await client.query('commit');
        return { state: 'pending' };
      }
      await client.query('select pg_advisory_xact_lock(hashtext($1))', ['max:' + a.max_uid]);
      const {
        rows: [owner],
      } = await client.query<{ user_id: string }>(
        "select user_id from auth_providers where provider='max' and provider_uid=$1",
        [a.max_uid],
      );
      if (!owner && !a.link_user && !input.register) {
        await client.query('commit');
        return { state: 'new' };
      }
      if (a.link_user && owner && owner.user_id !== a.link_user)
        throw new AppError('conflict', 'max_already_linked', 409);
      const id = owner?.user_id ?? a.link_user ?? randomUUID();
      if (!owner && !a.link_user) {
        const info = metadata(req, input);
        await client.query(
          `insert into users(id,display_name,timezone,display_source,custom_first_name,custom_display_name)
 values($1,$2,$3,'custom',$2,$2)`,
          [id, a.first_name, info.timezone ?? 'UTC'],
        );
        await client.query('insert into user_equipment(user_id) values($1)', [id]);
        await client.query("insert into user_sticks(user_id,stick_id) values($1,'training')", [id]);
        await ensureNewUserReferral(client, {
          userId: id,
          ...(info.referralCode ? { referralCode: info.referralCode } : {}),
          ...(info.referralSource ? { referralSource: info.referralSource } : {}),
          ...(info.referralIpHash ? { ipHash: info.referralIpHash } : {}),
          ...(info.referralInstallationHash
            ? { installationHash: info.referralInstallationHash }
            : {}),
        });
      }
      if (!owner)
        await client.query(
          "insert into auth_providers(id,user_id,provider,provider_uid) values($1,$2,'max',$3)",
          [randomUUID(), id, a.max_uid],
        );
      const {
        rows: [profile],
      } = await client.query<AppUser>(
        `select id,role,display_name as "displayName",avatar_url as "avatarUrl",display_source as "displaySource" from users where id=$1 and blocked_at is null for update`,
        [id],
      );
      if (!profile) throw new AppError('forbidden', 'user is blocked', 403);
      await client.query('delete from max_login_attempt where id=$1', [a.id]);
      await client.query('commit');
      if (a.link_user) return { state: 'linked' };
      user = profile;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
    return { state: 'authenticated', session: await issue(user) };
  });
}
