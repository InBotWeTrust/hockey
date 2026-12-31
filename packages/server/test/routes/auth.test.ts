import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createJwt } from '../../src/auth/jwt.js';
import { createDevAccessCode } from '../../src/auth/devAccessCode.js';
import { findOrLinkOrCreateVkUser } from '../../src/auth/users.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
  getTestUrls,
} from '../helpers/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

const BOT_TOKEN = '111:test-bot-token';
const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';

function signPayload(data: Record<string, string>, botToken: string): string {
  const secretKey = createHash('sha256').update(botToken).digest();
  const checkString = Object.keys(data)
    .filter((k) => k !== 'hash')
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  return createHmac('sha256', secretKey).update(checkString).digest('hex');
}

function signMiniAppInitData(data: Record<string, string>, botToken: string): string {
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const checkString = Object.keys(data)
    .filter((k) => k !== 'hash')
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  return createHmac('sha256', secretKey).update(checkString).digest('hex');
}

function freshTgPayload(overrides: Partial<Record<string, string>> = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const base: Record<string, string> = {
    id: '100500',
    first_name: 'Egor',
    auth_date: String(nowSec),
    ...overrides,
  };
  base.hash = signPayload(base, BOT_TOKEN);
  return base;
}

function freshMiniAppInitData(overrides: Partial<Record<string, string>> = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const data: Record<string, string> = {
    auth_date: String(nowSec),
    query_id: 'AAEtest-query',
    user: JSON.stringify({ id: 200500, first_name: 'Mini', username: 'mini_player' }),
    ...overrides,
  };
  data.hash = signMiniAppInitData(data, BOT_TOKEN);
  return new URLSearchParams(data).toString();
}

describe.skipIf(!hasIntegrationEnv)('POST /auth/telegram', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;

  beforeAll(async () => {
    const pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, MIGRATIONS_DIR);
    await pool.end();
    const redis = createTestRedis();
    await resetRedis(redis);
    redis.disconnect();

    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: 3000,
        LOG_LEVEL: 'warn',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET,
        REFRESH_SECRET,
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS: '7770102',
        DEV_ACCESS_CODE_LOGIN_ENABLED: true,
        DAILY_SEED_SECRET: 'daily-seed-secret-at-least-16!!',
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('issues tokens on valid payload and creates user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      accessToken: string;
      refreshToken: string;
      user: { id: string; displayName: string; grip: 'left' | 'right' };
    };
    expect(body.user.displayName).toBe('Egor');
    expect(body.user.grip).toBe('right');
    expect(body.accessToken.split('.')).toHaveLength(3);
    expect(body.refreshToken.split('.')).toHaveLength(3);
  });

  it('keeps the assigned career on refresh and sign-in after enrollment closes', async () => {
    const login = async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/telegram',
        payload: freshTgPayload({ id: '7880017', first_name: 'Career' }),
      });
      expect(res.statusCode).toBe(200);
      return res.json() as { accessToken: string; refreshToken: string; user: { id: string } };
    };
    const checkCareer = async (accessToken: string) => {
      const headers = { authorization: `Bearer ${accessToken}` };
      const res = await app.inject({ method: 'GET', url: '/me/career', headers });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ version: 1, goalie: null });
      const me = await app.inject({ method: 'GET', url: '/me', headers });
      expect(me.json().amateurUnlockGoalsRequired).toBe(100);
    };
    await app.pg.query('update amateur_career_rules set enabled=true where version=1');
    const first = await login().finally(async () => {
      await app.pg.query('update amateur_career_rules set enabled=false where version=1');
    });
    await checkCareer(first.accessToken);
    const refresh = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: first.refreshToken },
    });
    expect(refresh.statusCode).toBe(200);
    await checkCareer(refresh.json().accessToken);
    const next = await login();
    expect(next.user.id).toBe(first.user.id);
    await checkCareer(next.accessToken);
  });

  it('returns 401 on invalid hash', async () => {
    const payload = freshTgPayload();
    payload.first_name = 'Mallory';
    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload,
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('returns 400 on missing required fields', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: { foo: 'bar' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('issues tokens for valid dev access code when enabled', async () => {
    const pool = createTestPool();
    try {
      const { code } = await createDevAccessCode(pool, {
        label: 'Test admin',
        displayName: 'Test Admin',
        telegramProviderUid: '432014500',
        role: 'admin',
        code: 'TEST-DEV-100',
      });

      const res = await app.inject({
        method: 'POST',
        url: '/auth/dev-code',
        payload: { code, timezone: 'Europe/Moscow' },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        accessToken: string;
        refreshToken: string;
        user: { displayName: string; role: string };
      };
      expect(body.user.displayName).toBe('Test Admin');
      expect(body.user.role).toBe('admin');
      expect(body.accessToken.split('.')).toHaveLength(3);
      expect(body.refreshToken.split('.')).toHaveLength(3);
    } finally {
      await pool.end();
    }
  });

  it('rejects refresh rotation after the access code is revoked', async () => {
    const pool = createTestPool();
    try {
      const { code, id } = await createDevAccessCode(pool, {
        label: 'Revocable production review',
        displayName: 'Review Admin',
        telegramProviderUid: '432014500',
        role: 'admin',
        code: 'REVIEW-STOP-1',
      });
      const login = await app.inject({
        method: 'POST',
        url: '/auth/dev-code',
        payload: { code },
      });
      expect(login.statusCode).toBe(200);
      const firstRefreshToken = (login.json() as { refreshToken: string }).refreshToken;

      const firstRefresh = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: firstRefreshToken },
      });
      expect(firstRefresh.statusCode).toBe(200);
      const rotatedRefreshToken = (firstRefresh.json() as { refreshToken: string }).refreshToken;

      await pool.query('update dev_access_codes set revoked_at = now() where id = $1', [id]);
      const refresh = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: rotatedRefreshToken },
      });

      expect(refresh.statusCode).toBe(401);
      expect(refresh.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    } finally {
      await pool.end();
    }
  });

  it('issues tokens from valid Telegram Mini App initData', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram-mini-app',
      payload: { initData: freshMiniAppInitData(), timezone: 'Europe/Moscow' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      accessToken: string;
      refreshToken: string;
      user: { id: string; displayName: string; grip: 'left' | 'right' };
    };
    expect(body.user.displayName).toBe('Mini');
    expect(body.user.grip).toBe('right');
    expect(body.accessToken.split('.')).toHaveLength(3);
    expect(body.refreshToken.split('.')).toHaveLength(3);
  });

  it('returns 401 on invalid Telegram Mini App hash', async () => {
    const params = new URLSearchParams(freshMiniAppInitData());
    params.set('user', JSON.stringify({ id: 200501, first_name: 'Mallory' }));

    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram-mini-app',
      payload: { initData: params.toString() },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('links Telegram identity to current Bearer VK user', async () => {
    const vkUser = await findOrLinkOrCreateVkUser(app.pg, {
      vkUserId: 77701,
      profile: { firstName: 'Vera', lastName: 'Only', avatarUrl: 'vk.png' },
      timezone: 'Europe/Moscow',
    });
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    const token = await jwt.issueAccessToken({ sub: vkUser.id });

    const res = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({
        id: '7770101',
        first_name: 'Tanya',
        last_name: 'Linked',
        photo_url: 'tg.png',
      }),
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as { user: { id: string; displayName: string } };
    expect(body.user).toMatchObject({ id: vkUser.id, displayName: 'Vera Only' });

    const providers = await app.pg.query(
      'select provider from auth_providers where user_id=$1 order by provider',
      [vkUser.id],
    );
    expect(providers.rows.map((r: { provider: string }) => r.provider)).toEqual(['telegram', 'vk']);
  });

  it('moves current VK identity to the existing Telegram user when linking Telegram', async () => {
    const owner = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({ id: '7770102', first_name: 'Owner' }),
    });
    expect(owner.statusCode).toBe(200);
    const ownerBody = owner.json() as { user: { id: string } };

    const vkUser = await findOrLinkOrCreateVkUser(app.pg, {
      vkUserId: 77702,
      profile: { firstName: 'Other', avatarUrl: 'vk.png' },
    });
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    const token = await jwt.issueAccessToken({ sub: vkUser.id });

    const merged = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({ id: '7770102', first_name: 'Owner' }),
      headers: { authorization: `Bearer ${token}` },
    });

    expect(merged.statusCode).toBe(200);
    expect(merged.json()).toMatchObject({
      user: { id: ownerBody.user.id, displayName: 'Owner' },
    });
    const ownerProviders = await app.pg.query(
      'select provider from auth_providers where user_id=$1 order by provider',
      [ownerBody.user.id],
    );
    expect(ownerProviders.rows.map((r: { provider: string }) => r.provider)).toEqual([
      'telegram',
      'vk',
    ]);
    const sourceProviders = await app.pg.query(
      'select provider from auth_providers where user_id=$1',
      [vkUser.id],
    );
    expect(sourceProviders.rowCount).toBe(0);
  });

  it('returns 409 when Telegram identity is already linked and current user has no VK', async () => {
    const owner = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({ id: '7770103', first_name: 'Owner' }),
    });
    expect(owner.statusCode).toBe(200);

    const other = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({ id: '7770104', first_name: 'Other' }),
    });
    expect(other.statusCode).toBe(200);
    const otherBody = other.json() as { accessToken: string };

    const conflict = await app.inject({
      method: 'POST',
      url: '/auth/telegram',
      payload: freshTgPayload({ id: '7770103', first_name: 'Owner' }),
      headers: { authorization: `Bearer ${otherBody.accessToken}` },
    });

    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      error: { code: 'conflict', message: 'telegram_already_linked' },
    });
  });

  describe('POST /auth/refresh', () => {
    async function login() {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/telegram',
        payload: freshTgPayload(),
      });
      return res.json() as { accessToken: string; refreshToken: string };
    }

    it('rotates refresh and issues a new pair', async () => {
      const first = await login();
      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: first.refreshToken },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { accessToken: string; refreshToken: string };
      expect(body.refreshToken).not.toBe(first.refreshToken);

      const reuse = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: first.refreshToken },
      });
      expect(reuse.statusCode).toBe(401);
    });

    it('rejects tampered refresh as 401', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: 'not.a.valid.jwt' },
      });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the provided refresh token', async () => {
      const login = await app.inject({
        method: 'POST',
        url: '/auth/telegram',
        payload: freshTgPayload(),
      });
      const tokens = login.json() as { refreshToken: string };

      const logout = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        payload: { refreshToken: tokens.refreshToken },
      });
      expect(logout.statusCode).toBe(204);

      const reuse = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: tokens.refreshToken },
      });
      expect(reuse.statusCode).toBe(401);
    });

    it('returns 204 even for unknown refresh (no user enumeration)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        payload: { refreshToken: 'garbage.jwt.here' },
      });
      expect(res.statusCode).toBe(204);
    });
  });
});
