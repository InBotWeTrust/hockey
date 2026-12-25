import type { TelegramTransport } from '../auth/nativeTelegram.js';
import type { FastifyPluginAsync } from 'fastify';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { verifyTelegramLoginPayload, verifyTelegramMiniAppInitData } from '../auth/telegram.js';
import { beginTelegramOidc, challengeBody, consumeTelegramOidc, oidcBody } from '../auth/telegramOidc.js';
import { assertMobileAuthAttempt } from '../auth/mobileHandoff.js';
import { createJwt, verifyAccessToken, verifyRefreshToken } from '../auth/jwt.js';
import { authenticateDevAccessCode, isDevAccessCodeActive } from '../auth/devAccessCode.js';
import { exchangeVkCode, fetchVkProfile, type VkProfile } from '../auth/vk.js';
import { findOrCreateTelegramUser, findOrLinkOrCreateVkUser, type AppUser } from '../auth/users.js';
import { canUseExperimentalTrainingCourt } from '../auth/featureAccess.js';
import { saveRefresh, consumeRefresh, revokeRefresh } from '../auth/session.js';
import { AppError } from '../plugins/errors.js';
import { registerMaxAuth, type MaxOptions } from './maxAuth.js';

export interface AuthRoutesOptions {
  max?: MaxOptions;
  telegramBotToken: string;
  telegramOidcEnabled?: boolean;
  telegramTransport?: TelegramTransport;
  vkAppId?: string;
  accountRecoveryTelegramProviderUids?: readonly string[];
  accessSecret: string;
  refreshSecret: string;
  accessTtlSec?: number;
  devLoginEnabled?: boolean;
  devAccessCodeLoginEnabled?: boolean;
}

const tgBodySchema = z
  .object({
    id: z.union([z.string(), z.number()]),
    first_name: z.string(),
    last_name: z.string().optional(),
    username: z.string().optional(),
    photo_url: z.string().optional(),
    auth_date: z.union([z.string(), z.number()]),
    hash: z.string(),
    timezone: z.string().optional(),
    referralCode: z.string().trim().min(1).max(32).optional(),
    referralSource: z.enum(['manual', 'link']).optional(),
    installationId: z.string().min(8).max(128).optional(),
  })
  .passthrough();

const vkBodySchema = z.object({
  code: z.string().min(1),
  redirectUri: z.string().url(),
  codeVerifier: z.string().min(1),
  deviceId: z.string().min(1),
  timezone: z.string().optional(),
  referralCode: z.string().trim().min(1).max(32).optional(),
  referralSource: z.enum(['manual', 'link']).optional(),
  installationId: z.string().min(8).max(128).optional(),
});

const telegramContext = z.object({
  timezone: z.string().optional(),
  referralCode: z.string().trim().min(1).max(32).optional(),
  referralSource: z.enum(['manual', 'link']).optional(),
  installationId: z.string().min(8).max(128).optional(),
});

const tgMiniAppBodySchema = telegramContext.extend({ initData: z.string().min(1) });
const tgOidcBodySchema = telegramContext.merge(oidcBody);

const devAccessCodeBodySchema = z.object({
  code: z.string().min(6),
  timezone: z.string().optional(),
});

async function assertUserCanAuthenticate(
  app: Parameters<FastifyPluginAsync>[0],
  userId: string,
): Promise<void> {
  const { rows } = await app.pg.query<{ blocked_at: Date | null }>(
    'select blocked_at from users where id = $1',
    [userId],
  );
  const user = rows[0];
  if (!user) {
    throw new AppError('unauthenticated', 'user not found', 401);
  }
  if (user.blocked_at !== null) {
    throw new AppError('forbidden', 'user is blocked', 403);
  }
}

function safeIanaTimezone(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length === 0 || input.length > 64) {
    return undefined;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: input });
    return input;
  } catch {
    return undefined;
  }
}

function referralRiskFields(
  secret: string,
  ip: string,
  input: {
    referralCode?: string | undefined;
    referralSource?: 'manual' | 'link' | undefined;
    installationId?: string | undefined;
  },
) {
  if (input.referralCode === undefined) return {};
  const hash = (value: string): string =>
    createHmac('sha256', secret).update(value).digest('hex');
  return {
    referralCode: input.referralCode,
    referralSource: input.referralSource ?? ('manual' as const),
    referralIpHash: hash(`ip:${ip}`),
    ...(input.installationId !== undefined
      ? { referralInstallationHash: hash(`installation:${input.installationId}`) }
      : {}),
  };
}

async function buildAuthUser(app: Parameters<FastifyPluginAsync>[0], user: AppUser) {
  const [{ rows }, experimentalTrainingCourt] = await Promise.all([
    app.pg.query<{ grip: 'left' | 'right' }>('select grip from users where id = $1', [user.id]),
    canUseExperimentalTrainingCourt(app.pg, {
      id: user.id,
      role: user.role,
    }),
  ]);

  return {
    id: user.id,
    displayName: user.displayName,
    role: user.role,
    grip: rows[0]?.grip ?? 'right',
    ...(user.avatarUrl !== undefined ? { avatarUrl: user.avatarUrl } : {}),
    ...(user.displaySource !== undefined ? { displaySource: user.displaySource } : {}),
    experimentalTrainingCourt,
  };
}

export async function tryReadAccessTokenFromHeader(
  header: string | undefined,
  accessSecret: string,
): Promise<string | undefined> {
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return undefined;
  try {
    const payload = await verifyAccessToken(token, accessSecret);
    return payload.sub;
  } catch {
    return undefined;
  }
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, opts) => {
  const jwt = createJwt({
    accessSecret: opts.accessSecret,
    refreshSecret: opts.refreshSecret,
    ...(opts.accessTtlSec === undefined ? {} : { accessTtlSec: opts.accessTtlSec }),
  });

  async function issueSession(user: AppUser) {
    const [accessToken, refresh] = await Promise.all([
      jwt.issueAccessToken({ sub: user.id }),
      jwt.issueRefreshToken({ sub: user.id }),
    ]);
    await saveRefresh(app.redis, {
      jti: refresh.jti,
      userId: user.id,
      ttlSec: refresh.expSec,
    });

    return {
      accessToken,
      refreshToken: refresh.token,
      user: await buildAuthUser(app, user),
    };
  }

  const telegramId = /^(\d+):/.exec(opts.telegramBotToken)?.[1] ?? null;
  const oidcEnabled = Boolean(opts.telegramOidcEnabled && telegramId);
  app.get('/auth/providers', async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { telegramId, telegramOidc: oidcEnabled, max: Boolean(opts.max) };
  });

  app.post('/auth/telegram/oidc/challenge', async (req, reply) => {
    if (!oidcEnabled) throw new AppError('not_found', 'Telegram OIDC unavailable', 404);
    const { attemptId } = challengeBody.parse(req.body);
    if (attemptId) await assertMobileAuthAttempt(app.redis, attemptId, 'telegram');
    reply.header('Cache-Control', 'no-store');
    return beginTelegramOidc(app.redis, attemptId);
  });

  if (opts.max) {
    registerMaxAuth(app, opts.max, (req, input) => {
      const timezone = safeIanaTimezone(input.timezone);
      return {
        ...(timezone ? { timezone } : {}),
        ...referralRiskFields(opts.accessSecret, req.ip, input),
      };
    }, issueSession);
  }

  app.post('/auth/telegram', async (req, reply) => {
    const schema = oidcEnabled ? tgOidcBodySchema : tgBodySchema;
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError('bad_request', 'invalid telegram payload', 400);
    const {
      timezone: rawTimezone,
      referralCode,
      referralSource,
      installationId,
      ...tgPayload
    } = parsed.data;
    let tgUser;
    if (oidcEnabled && telegramId) {
      tgUser = await consumeTelegramOidc(app.redis, telegramId, oidcBody.parse(tgPayload), undefined, opts.telegramTransport);
    } else {
      try {
        tgUser = verifyTelegramLoginPayload(tgPayload, opts.telegramBotToken);
      } catch {
        throw new AppError('unauthenticated', 'telegram hash invalid', 401);
      }
    }

    const displayName =
      [tgUser.firstName, tgUser.lastName].filter(Boolean).join(' ') || tgUser.username || 'player';
    const tz = safeIanaTimezone(rawTimezone);
    const currentUserId = await tryReadAccessTokenFromHeader(
      req.headers.authorization,
      opts.accessSecret,
    );
    const user = await findOrCreateTelegramUser(app.pg, {
      providerUid: String(tgUser.id),
      displayName,
      ...(tgUser.photoUrl !== undefined ? { avatarUrl: tgUser.photoUrl } : {}),
      ...(tgUser.username !== undefined ? { username: tgUser.username } : {}),
      ...(tgUser.firstName ? { firstName: tgUser.firstName } : {}),
      ...(tgUser.lastName !== undefined ? { lastName: tgUser.lastName } : {}),
      ...(tz !== undefined ? { timezone: tz } : {}),
      ...(currentUserId !== undefined ? { currentUserId } : {}),
      ...referralRiskFields(opts.accessSecret, req.ip, { referralCode, referralSource, installationId }),
      ...(opts.accountRecoveryTelegramProviderUids !== undefined
        ? { recoveryMergeTelegramProviderUids: opts.accountRecoveryTelegramProviderUids }
        : {}),
    });

    reply.send(await issueSession(user));
  });

  app.post('/auth/telegram-mini-app', async (req, reply) => {
    const parsed = tgMiniAppBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('bad_request', 'invalid telegram mini app payload', 400);
    }

    let tgUser;
    try {
      tgUser = verifyTelegramMiniAppInitData(parsed.data.initData, opts.telegramBotToken);
    } catch (err) {
      req.log.warn({ err }, 'telegram mini app auth failed');
      throw new AppError('unauthenticated', 'telegram hash invalid', 401);
    }

    const displayName =
      [tgUser.firstName, tgUser.lastName].filter(Boolean).join(' ') || tgUser.username || 'player';
    const tz = safeIanaTimezone(parsed.data.timezone);
    const currentUserId = await tryReadAccessTokenFromHeader(
      req.headers.authorization,
      opts.accessSecret,
    );
    const user = await findOrCreateTelegramUser(app.pg, {
      providerUid: String(tgUser.id),
      displayName,
      ...(tgUser.photoUrl !== undefined ? { avatarUrl: tgUser.photoUrl } : {}),
      ...(tgUser.username !== undefined ? { username: tgUser.username } : {}),
      ...(tgUser.firstName ? { firstName: tgUser.firstName } : {}),
      ...(tgUser.lastName !== undefined ? { lastName: tgUser.lastName } : {}),
      ...(tz !== undefined ? { timezone: tz } : {}),
      ...(currentUserId !== undefined ? { currentUserId } : {}),
      ...referralRiskFields(opts.accessSecret, req.ip, parsed.data),
      ...(opts.accountRecoveryTelegramProviderUids !== undefined
        ? { recoveryMergeTelegramProviderUids: opts.accountRecoveryTelegramProviderUids }
        : {}),
    });

    const [accessToken, refresh] = await Promise.all([
      jwt.issueAccessToken({ sub: user.id }),
      jwt.issueRefreshToken({ sub: user.id }),
    ]);
    await saveRefresh(app.redis, {
      jti: refresh.jti,
      userId: user.id,
      ttlSec: refresh.expSec,
    });

    reply.send({
      accessToken,
      refreshToken: refresh.token,
      user: await buildAuthUser(app, user),
    });
  });

  app.post('/auth/vk', async (req, reply) => {
    if (!opts.vkAppId) {
      throw new AppError('service_unavailable', 'VK auth is not configured', 503);
    }

    const parsed = vkBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('bad_request', 'invalid vk auth payload', 400);
    }

    const currentUserId = await tryReadAccessTokenFromHeader(
      req.headers.authorization,
      opts.accessSecret,
    );

    let exchange;
    try {
      exchange = await exchangeVkCode({
        code: parsed.data.code,
        redirectUri: parsed.data.redirectUri,
        codeVerifier: parsed.data.codeVerifier,
        deviceId: parsed.data.deviceId,
        appId: opts.vkAppId,
      });
    } catch (err) {
      req.log.warn({ err }, 'vk auth exchange failed');
      throw new AppError('unauthenticated', 'vk auth failed', 401);
    }

    let profile: VkProfile = {};
    try {
      profile = await fetchVkProfile({
        accessToken: exchange.accessToken,
        appId: opts.vkAppId,
      });
    } catch (err) {
      req.log.warn({ err }, 'vk profile fetch failed');
    }

    const tz = safeIanaTimezone(parsed.data.timezone);
    const user = await findOrLinkOrCreateVkUser(app.pg, {
      vkUserId: exchange.vkUserId,
      profile,
      ...(currentUserId !== undefined ? { currentUserId } : {}),
      ...referralRiskFields(opts.accessSecret, req.ip, parsed.data),
      ...(tz !== undefined ? { timezone: tz } : {}),
      ...(opts.accountRecoveryTelegramProviderUids !== undefined
        ? { recoveryMergeTelegramProviderUids: opts.accountRecoveryTelegramProviderUids }
        : {}),
    });

    const [accessToken, refresh] = await Promise.all([
      jwt.issueAccessToken({ sub: user.id }),
      jwt.issueRefreshToken({ sub: user.id }),
    ]);
    await saveRefresh(app.redis, {
      jti: refresh.jti,
      userId: user.id,
      ttlSec: refresh.expSec,
    });

    reply.send({
      accessToken,
      refreshToken: refresh.token,
      user: await buildAuthUser(app, user),
    });
  });

  app.post('/auth/refresh', async (req, reply) => {
    const body = z.object({ refreshToken: z.string().min(10) }).safeParse(req.body);
    if (!body.success) {
      throw new AppError('bad_request', 'refreshToken required', 400);
    }

    let payload;
    try {
      payload = await verifyRefreshToken(body.data.refreshToken, opts.refreshSecret);
    } catch {
      throw new AppError('unauthenticated', 'invalid refresh token', 401);
    }

    const consumed = await consumeRefresh(app.redis, payload.jti);
    if (!consumed || consumed.userId !== payload.sub) {
      throw new AppError('unauthenticated', 'refresh token not recognized', 401);
    }
    if (
      consumed.accessCodeId !== undefined &&
      !(await isDevAccessCodeActive(app.pg, consumed.accessCodeId))
    ) {
      throw new AppError('unauthenticated', 'access code has been revoked', 401);
    }
    await assertUserCanAuthenticate(app, payload.sub);

    const [accessToken, refresh] = await Promise.all([
      jwt.issueAccessToken({ sub: payload.sub }),
      jwt.issueRefreshToken({ sub: payload.sub }),
    ]);
    await saveRefresh(app.redis, {
      jti: refresh.jti,
      userId: payload.sub,
      ttlSec: refresh.expSec,
      ...(consumed.accessCodeId !== undefined ? { accessCodeId: consumed.accessCodeId } : {}),
    });

    reply.send({ accessToken, refreshToken: refresh.token });
  });

  if (opts.devLoginEnabled) {
    app.post('/auth/dev', async (req, reply) => {
      const body = z.object({ timezone: z.string().optional() }).safeParse(req.body ?? {});
      const tz = body.success ? safeIanaTimezone(body.data.timezone) : undefined;
      const user = await findOrCreateTelegramUser(app.pg, {
        providerUid: 'dev-user-1',
        displayName: 'Dev Player',
        ...(tz !== undefined ? { timezone: tz } : {}),
      });
      const [accessToken, refresh] = await Promise.all([
        jwt.issueAccessToken({ sub: user.id }),
        jwt.issueRefreshToken({ sub: user.id }),
      ]);
      await saveRefresh(app.redis, {
        jti: refresh.jti,
        userId: user.id,
        ttlSec: refresh.expSec,
      });
      reply.send({
        accessToken,
        refreshToken: refresh.token,
        user: await buildAuthUser(app, user),
      });
    });
  }

  if (opts.devAccessCodeLoginEnabled) {
    app.post('/auth/dev-code', async (req, reply) => {
      const body = devAccessCodeBodySchema.safeParse(req.body ?? {});
      if (!body.success) {
        throw new AppError('bad_request', 'code required', 400);
      }

      const tz = safeIanaTimezone(body.data.timezone);
      const { user, accessCodeId } = await authenticateDevAccessCode(app.pg, {
        code: body.data.code,
        ...(tz !== undefined ? { timezone: tz } : {}),
      });
      await assertUserCanAuthenticate(app, user.id);

      const [accessToken, refresh] = await Promise.all([
        jwt.issueAccessToken({ sub: user.id }),
        jwt.issueRefreshToken({ sub: user.id }),
      ]);
      await saveRefresh(app.redis, {
        jti: refresh.jti,
        userId: user.id,
        ttlSec: refresh.expSec,
        accessCodeId,
      });
      reply.send({
        accessToken,
        refreshToken: refresh.token,
        user: await buildAuthUser(app, user),
      });
    });
  }

  app.post('/auth/logout', async (req, reply) => {
    const body = z.object({ refreshToken: z.string().optional() }).safeParse(req.body);
    if (body.success && body.data.refreshToken) {
      try {
        const payload = await verifyRefreshToken(body.data.refreshToken, opts.refreshSecret);
        await revokeRefresh(app.redis, payload.jti);
      } catch {
        // Не информируем о валидности чужого токена
      }
    }
    reply.status(204).send();
  });
};
