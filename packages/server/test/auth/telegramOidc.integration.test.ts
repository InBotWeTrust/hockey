import type * as Jose from 'jose';
import Fastify from 'fastify';
import { resolve } from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { generateKeyPair, SignJWT } from 'jose';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { errorsPlugin } from '../../src/plugins/errors.js';
import { authRoutes } from '../../src/routes/auth.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  hasIntegrationEnv,
  resetDatabase,
} from '../helpers/testDb.js';

const pair = generateKeyPair('ES256');
vi.mock('jose', async (original) => ({
  ...(await original<typeof Jose>()),
  createRemoteJWKSet: () => async () => (await pair).publicKey,
}));

describe.skipIf(!hasIntegrationEnv)('Telegram login migration', () => {
  const app = Fastify();
  const opts = {
    accessSecret: 'a'.repeat(40),
    refreshSecret: 'b'.repeat(40),
    telegramBotToken: '123:test',
  };
  beforeAll(async () => {
    const pg = createTestPool();
    app.decorate('pg', pg);
    app.decorate('redis', createTestRedis());
    await resetDatabase(pg);
    await applyMigrations(pg, resolve('db/migrations'));
    await app.register(errorsPlugin);
    await app.register(authRoutes, { ...opts, prefix: '/old' });
    await app.register(authRoutes, { ...opts, telegramOidcEnabled: true });
  }, 30000);
  afterAll(async () => {
    await app.close();
    await app.pg.end();
    app.redis.disconnect();
  });
  const post = (url: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url, payload });
  it('retains the widget player, progress and single provider link across the switch', async () => {
    const fields = {
      auth_date: String(Math.floor(Date.now() / 1000)),
      first_name: 'Test',
      id: '321',
    };
    const hash = createHmac('sha256', createHash('sha256').update(opts.telegramBotToken).digest())
      .update(
        Object.entries(fields)
          .map(([k, v]) => k + '=' + v)
          .join('\n'),
      )
      .digest('hex');
    expect((await post('/old/auth/telegram/oidc/challenge', {})).statusCode).toBe(404);
    const legacy = await post('/old/auth/telegram', { ...fields, hash });
    expect(legacy.statusCode).toBe(200);
    const { id } = legacy.json().user;
    await app.pg.query('update users set xp=123 where id=$1', [id]);
    const { nonce, proof } = (await post('/auth/telegram/oidc/challenge', {})).json();
    const idToken = await new SignJWT({ nonce, id: 321, name: 'New Name' })
      .setSubject('99999999999')
      .setAudience('123')
      .setIssuer('https://oauth.telegram.org')
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign((await pair).privateKey);
    const login = await post('/auth/telegram', { idToken, proof });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.id).toBe(id);
    expect(
      (
        await app.pg.query(
          "select u.id,u.xp::int,ap.provider_uid from users u join auth_providers ap on u.id=ap.user_id where ap.provider='telegram' and ap.provider_uid in ('321','99999999999')",
        )
      ).rows,
    ).toEqual([{ id, xp: 123, provider_uid: '321' }]);
    expect((await post('/auth/telegram', { idToken, proof })).statusCode).toBe(401);
  });
});
