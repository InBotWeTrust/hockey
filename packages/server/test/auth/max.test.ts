import Fastify from 'fastify';
import { resolve } from 'node:path';
import { it, expect, vi, describe, afterAll, beforeAll } from 'vitest';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  hasIntegrationEnv,
  resetDatabase,
} from '../helpers/testDb.js';
import { errorsPlugin } from '../../src/plugins/errors.js';
import { authRoutes } from '../../src/routes/auth.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';

const send = vi.hoisted(() => vi.fn(async (_token: string, _path: string, _body: unknown) => {}));
vi.mock('../../src/auth/maxBot.js', () => ({ send }));

describe.skipIf(!hasIntegrationEnv)('MAX PWA', () => {
  const app = Fastify();
  const max = { token: 'fake', secret: 'test-only'.repeat(5) };
  beforeAll(async () => {
    const pg = createTestPool();
    app.decorate('pg', pg);
    app.decorate('redis', createTestRedis());
    await resetDatabase(pg);
    await applyMigrations(pg, resolve('db/migrations'));
    await app.register(errorsPlugin);
    app.decorate('authenticate', async (req) => {
      if (!req.headers.authorization) throw new Error('Missing owner');
      req.user = { id: req.headers.authorization };
    });
    await app.register(authRoutes, {
      max,
      telegramBotToken: 'fake',
      accessSecret: 'a'.repeat(40),
      refreshSecret: 'b'.repeat(40),
    });
  }, 30000);
  afterAll(async () => {
    await app.close();
    await app.pg.end();
    app.redis.disconnect();
  });
  function post(path: string, payload: object, authorization = '', secret = max.secret) {
    return app.inject({
      method: 'POST',
      url: '/auth/max/' + path,
      payload,
      headers: { authorization, 'x-max-bot-api-secret': secret },
    });
  }
  const actor = { user_id: 101, is_bot: false, first_name: 'Макс' };
  const start = (id: string) => ({ update_type: 'bot_started', payload: 'uh_' + id, user: actor });
  const confirm = (id: string, user = actor) => ({
    update_type: 'message_callback',
    callback: { callback_id: 'test', payload: 'uh_ok_' + id, user },
  });
  it('rejects unsigned, unrelated and mismatched events and allows only one exchange', async () => {
    const tg = await findOrCreateTelegramUser(app.pg, { providerUid: '101', displayName: 'Test' });
    const attempt = (await post('start', { link: false })).json();
    expect((await post('webhook', start(attempt.id), '', 'wrong')).statusCode).toBe(403);
    await post('webhook', { ...start(attempt.id), payload: 'cup' });
    expect(send).not.toHaveBeenCalled();
    await post('webhook', start(attempt.id));
    await post('webhook', start(attempt.id));
    expect(send).toHaveBeenCalledTimes(1);
    await post('webhook', confirm(attempt.id, { ...actor, user_id: 102 }));
    expect((await post('exchange', attempt)).json().state).toBe('pending');
    await post('webhook', confirm(attempt.id));
    expect((await post('exchange', { ...attempt, proof: 'x'.repeat(43) })).statusCode).toBe(410);
    expect((await post('exchange', attempt)).json().state).toBe('new');
    const results = await Promise.all(
      [1, 2].map(() => post('exchange', { ...attempt, register: true })),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 410]);
    const session = results.find((r) => r.statusCode === 200)!.json().session;
    expect(session.user.id).not.toBe(tg.id);
    expect(session.accessToken).toBeTruthy();
    const next = (await post('start', { link: false })).json();
    await post('webhook', start(next.id));
    await post('webhook', confirm(next.id));
    expect((await post('exchange', next)).json().session.user.id).toBe(session.user.id);
  });
  it('binds only with the correct owner and code, refuses reassignment', async () => {
    const tg = await findOrCreateTelegramUser(app.pg, { providerUid: '303', displayName: 'Test' });
    const other = await findOrCreateTelegramUser(app.pg, {
      providerUid: '304',
      displayName: 'Other',
    });
    for (const id of [tg.id, other.id]) {
      const attempt = (await post('start', { link: true }, id)).json();
      await post('webhook', { ...start(attempt.id), user: { ...actor, user_id: 303 } });
      const pin = JSON.stringify(send.mock.calls.at(-1)?.[2]).match(/\d{6}/)![0];
      expect(
        (await post('exchange', { ...attempt, pin }, id === tg.id ? other.id : tg.id)).statusCode,
      ).toBe(403);
      expect(
        (
          await post('exchange', { ...attempt, pin: pin === '000000' ? '111111' : '000000' }, id)
        ).json().state,
      ).toBe('wrong_pin');
      expect((await post('exchange', { ...attempt, pin }, id)).statusCode).toBe(
        id === tg.id ? 200 : 409,
      );
    }
  });
  it('expires attempts, blocks suspended users and limits PIN guessing', async () => {
    const attempt = (await post('start', { link: false })).json();
    await app.pg.query('update max_login_attempt set expires_at=now() where id=$1', [attempt.id]);
    expect((await post('exchange', attempt)).statusCode).toBe(410);
    const player = await findOrCreateTelegramUser(app.pg, {
      providerUid: '909',
      displayName: 'Test',
    });
    const link = (await post('start', { link: true }, player.id)).json();
    for (let i = 0; i < 5; i++) {
      expect((await post('exchange', { ...link, pin: '123456' }, player.id)).json().state).toBe(
        'wrong_pin',
      );
    }
    expect((await post('exchange', { ...link, pin: '123456' }, player.id)).statusCode).toBe(410);
    await app.pg.query(
      "insert into auth_providers(id,user_id,provider,provider_uid) values(gen_random_uuid(),$1,'max','909')",
      [player.id],
    );
    await app.pg.query('update users set blocked_at=now() where id=$1', [player.id]);
    const login = (await post('start', { link: false })).json();
    const user = { ...actor, user_id: 909 };
    await post('webhook', { ...start(login.id), user });
    await post('webhook', confirm(login.id, user));
    expect((await post('exchange', login)).statusCode).toBe(403);
  });
});
