import { createHash } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import sharp from 'sharp';
import { z } from 'zod';
import { createServiceProxyFetch } from '../network/serviceProxy.js';
import { AppError } from '../plugins/errors.js';

const day = 86400;
const limit = 2 * 1024 * 1024;
const requestBody = z.object({
  url: z
    .string()
    .max(2048)
    .regex(/^https:\/\/t\.me\/i\/userpic\/\d{1,4}\/[\w-]+(?:\.[a-zA-Z0-9]+)?$/),
});

async function download(url: string, fetcher: typeof fetch, proxyUrl?: string): Promise<string> {
  const signal = AbortSignal.timeout(5000);
  const response = await fetcher(url, { signal, redirect: 'manual' });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const target = new URL(response.headers.get('location') ?? '', url);
    if (
      !/^https:\/\/cdn\d*\.(?:telesco\.pe|telegram\.org|telegram-cdn\.org)$/.test(target.origin) ||
      target.username ||
      target.password ||
      !target.pathname.startsWith('/file/')
    ) {
      throw new Error('Invalid avatar redirect');
    }
    const cdn = createServiceProxyFetch(target.origin, proxyUrl);
    try {
      return await readImage(await cdn.fetcher(target.href, { signal, redirect: 'manual' }));
    } finally {
      await cdn.close();
    }
  }
  return readImage(response);
}

async function readImage(response: Response): Promise<string> {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim();
  if (
    response.status !== 200 ||
    !response.body ||
    Number(response.headers.get('content-length')) > limit ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(type ?? '')
  ) {
    await response.body?.cancel();
    throw new Error('Invalid avatar response');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Avatar exceeds limit');
    }
    chunks.push(value);
  }
  const input = Buffer.concat(chunks);
  const image = sharp(input, { limitInputPixels: 4096 * 4096, failOn: 'warning' });
  const { format } = await image.metadata();
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') throw new Error('Invalid image');
  const bytes = await image
    .rotate()
    .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
    .webp()
    .toBuffer();
  return 'data:image/webp;base64,' + bytes.toString('base64');
}

export const telegramAvatarRoutes: FastifyPluginAsync<{ proxyUrl?: string }> = async (
  app,
  options,
) => {
  const transport = createServiceProxyFetch('https://t.me', options.proxyUrl);
  app.addHook('onClose', async () => transport.close());
  const pending = new Map<string, Promise<string>>();
  const load = async (url: string) => {
    const key = 'avatar:telegram:v1:' + createHash('sha256').update(url).digest('hex');
    const saved = await app.redis.get(key);
    const cached: { photo: string; refreshAt: number } | null = saved ? JSON.parse(saved) : null;
    if (cached && cached.refreshAt > Date.now()) return cached.photo;
    if (await app.redis.get(key + ':retry')) {
      if (cached) return cached.photo;
      throw new AppError('avatar_unavailable', 'Avatar temporarily unavailable', 503);
    }
    try {
      const photo = await download(url, transport.fetcher, options.proxyUrl);
      await app.redis.set(
        key,
        JSON.stringify({ photo, refreshAt: Date.now() + day * 1000 }),
        'EX',
        30 * day,
      );
      return photo;
    } catch {
      await app.redis.set(key + ':retry', '1', 'EX', 60);
      if (cached) return cached.photo;
      throw new AppError('avatar_unavailable', 'Avatar temporarily unavailable', 503);
    }
  };

  app.post(
    '/avatars/telegram',
    { preHandler: [app.authenticate], bodyLimit: 3072 },
    async (req, reply) => {
      const { url } = requestBody.parse(req.body);
      // Never use arbitrary client-supplied URLs as an outbound proxy.
      const { rows } = await app.pg.query(
        'select 1 from users where tg_avatar_url = $1 and (avatar_url = $1 or id = $2) limit 1',
        [url, req.user.id],
      );
      if (!rows.length) throw new AppError('not_found', 'Avatar not found', 404);
      let task = pending.get(url);
      if (!task) {
        task = load(url).finally(() => pending.delete(url));
        pending.set(url, task);
      }
      reply.header('Cache-Control', 'private, no-store');
      return { photo: await task };
    },
  );
};
