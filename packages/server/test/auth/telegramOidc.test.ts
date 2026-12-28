import type * as Jose from 'jose';
import Fastify from 'fastify';
import { generateKeyPair, SignJWT } from 'jose';
import { it, expect, vi, beforeAll, afterAll } from 'vitest';
import { errorsPlugin } from '../../src/plugins/errors.js';
import { authRoutes } from '../../src/routes/auth.js';
import { mobileAuthRoutes } from '../../src/routes/mobileAuth.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';

const pair = generateKeyPair('ES256');
vi.mock('jose', async (original) => ({
  ...(await original<typeof Jose>()),
  createRemoteJWKSet: () => async () => (await pair).publicKey,
}));
vi.mock('../../src/auth/users.js', () => ({
  findOrCreateTelegramUser: vi.fn(async () => ({
    id: 'player',
    displayName: 'Test',
    role: 'player',
  })),
}));
const app = Fastify();
const records = new Map<string, string>();
const opts = {
  accessSecret: 'test-only-access-key',
  refreshSecret: 'test-only-refresh-key',
  telegramBotToken: '123:test',
  telegramOidcEnabled: true,
};
beforeAll(async () => {
  app.decorate('redis', {
    setex: async (k: string, _ttl: number, v: string) => records.set(k, v),
    getdel: async (k: string) => {
      const v = records.get(k);
      records.delete(k);
      return v;
    },
    get: async (k: string) => records.get(k),
    set: async () => 'OK',
    eval: async () => ['ok'],
  } as never);
  app.decorate('pg', {
    query: async () => ({ rows: [{ grip: 'right', allowed: false }] }),
  } as never);
  await app.register(errorsPlugin);
  await app.register(authRoutes, opts);
  await app.register(mobileAuthRoutes, opts);
});
afterAll(async () => {
  await app.close();
});
async function signed(nonce: string) {
  return new SignJWT({
    nonce,
    id: 321,
    given_name: 'Test',
    family_name: 'Player',
    preferred_username: 'tester',
  })
    .setSubject('99999999999')
    .setAudience('123')
    .setIssuer('https://oauth.telegram.org')
    .setProtectedHeader({ alg: 'ES256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign((await pair).privateKey);
}
const post = (url: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url, payload });
it('keeps the existing Telegram player and referral data and rejects replays', async () => {
  expect((await app.inject('/auth/providers')).json().telegramOidc).toBe(true);
  const { nonce, proof } = (await post('/auth/telegram/oidc/challenge', {})).json();
  const body = {
    idToken: await signed(nonce),
    proof,
    timezone: 'Europe/Moscow',
    referralCode: 'GIFT',
    id: 777,
  };
  const session = await post('/auth/telegram', body);
  expect(session.statusCode).toBe(200);
  expect(session.json().user.id).toBe('player');
  expect(findOrCreateTelegramUser).toHaveBeenCalledWith(
    app.pg,
    expect.objectContaining({
      providerUid: '321',
      firstName: 'Test',
      lastName: 'Player',
      timezone: 'Europe/Moscow',
      referralCode: 'GIFT',
    }),
  );
  expect((await post('/auth/telegram', body)).statusCode).toBe(401);
});
it('rejects a token issued for a different nonce', async () => {
  const { proof } = (await post('/auth/telegram/oidc/challenge', {})).json();
  expect((await post('/auth/telegram', { proof, idToken: await signed('other') })).statusCode).toBe(
    401,
  );
});
it('binds browser confirmation to the Android attempt', async () => {
  const { attemptId } = (
    await post('/mobile/auth/attempt', { provider: 'telegram', codeChallenge: 'x'.repeat(43) })
  ).json();
  const { nonce, proof } = (await post('/auth/telegram/oidc/challenge', { attemptId })).json();
  const body = { idToken: await signed(nonce), proof };
  expect((await post('/auth/telegram', body)).statusCode).toBe(401);
  const response = await post('/mobile/auth/telegram/complete', { ...body, attemptId });
  expect(response.statusCode).toBe(200);
  expect(response.json().redirectUrl).toContain(
    'https://ultimatehockey.ru/mobile/auth/complete?code=',
  );
});
