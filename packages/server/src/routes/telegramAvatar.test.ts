import Fastify from 'fastify';
import sharp from 'sharp';
import { afterEach, expect, it, vi } from 'vitest';
import { errorsPlugin } from '../plugins/errors.js';
import { mediaRoutes } from './media.js';

const url = 'https://t.me/i/userpic/320/sample.jpg';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup() {
  const app = Fastify();
  const values = new Map<string, string>();
  const fetcher = vi.fn<Parameters<typeof fetch>, Promise<Response>>();
  vi.stubGlobal('fetch', fetcher);
  const query = vi.fn().mockResolvedValue({ rows: [{}] });
  app.decorate('pg', { query } as unknown as typeof app.pg);
  app.decorate('redis', {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => values.set(key, value),
  } as unknown as typeof app.redis);
  app.decorate('authenticate', async (req, reply) => {
    if (!req.headers.authorization) return reply.code(401).send();
    req.user = { id: 'viewer' };
  });
  await app.register(errorsPlugin);
  await app.register(mediaRoutes, { mediaAccessSecret: 'fixture' });
  const request = (src = url, auth = true) =>
    app.inject({
      method: 'POST',
      url: '/avatars/telegram',
      payload: { url: src },
      headers: auth ? { authorization: 'Bearer fixture' } : {},
    });
  return { app, request, query, fetcher, values };
}

it('shares downloads, caches WebP and retains the last photo on Telegram outage', async () => {
  const { app, request, fetcher } = await setup();
  const jpeg = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } })
    .jpeg()
    .toBuffer();
  fetcher.mockResolvedValueOnce(
    new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } }),
  );
  const [first, second] = await Promise.all([request(), request()]);
  expect(first.statusCode).toBe(200);
  expect(first.json().photo).toMatch(/^data:image\/webp;base64,UklGR/);
  expect(second.body).toBe(first.body);
  expect((await request()).body).toBe(first.body);
  expect(fetcher).toHaveBeenCalledTimes(1);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 86400000);
  fetcher.mockRejectedValue(new Error('offline'));
  expect((await request()).body).toBe(first.body);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect((await request()).body).toBe(first.body);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await app.close();
});

it('limits downloads to authenticated requests for saved Telegram photos', async () => {
  const { app, request, query, fetcher } = await setup();
  expect((await request(url, false)).statusCode).toBe(401);
  for (const bad of [
    'https://t.me.evil.org/i/userpic/320/a.jpg',
    'https://t.me/i/userpic/320/../admin',
    'https://t.me/not-photo',
  ]) {
    expect((await request(bad)).statusCode).toBe(400);
  }
  query.mockResolvedValue({ rows: [] });
  expect((await request()).statusCode).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
  await app.close();
});

it.each([
  () => Response.redirect('http://127.0.0.1/', 302),
  () => new Response('bad', { headers: { 'content-type': 'image/jpeg' } }),
  () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
  () => new Response(new Uint8Array(2097153), { headers: { 'content-type': 'image/png' } }),
])('rejects unsafe redirects and invalid, oversized or non-raster content', async (response) => {
  const { app, request, fetcher } = await setup();
  fetcher.mockResolvedValueOnce(response());
  expect((await request()).statusCode).toBe(503);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await app.close();
});

it('follows a single Telegram CDN redirect without forwarding credentials', async () => {
  const { app, request, fetcher } = await setup();
  const target = 'https://cdn4.telesco.pe/file/sample.jpg';
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  fetcher
    .mockResolvedValueOnce(Response.redirect(target, 302))
    .mockResolvedValueOnce(
      new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } }),
    );
  expect((await request()).statusCode).toBe(200);
  expect(fetcher.mock.calls[1]?.[0]).toBe(target);
  expect(fetcher.mock.calls[1]?.[1]?.headers).toBeUndefined();
  expect(fetcher.mock.calls[1]?.[1]?.redirect).toBe('manual');
  await app.close();
});
