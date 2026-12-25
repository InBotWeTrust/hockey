import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { createServiceProxyFetch } from '../network/serviceProxy.js';
import { z } from 'zod';
import type { TelegramLoginUser } from './telegram.js';

const issuer = 'https://oauth.telegram.org';
const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer));

export function createTelegramTransport(proxyUrl: string) {
  const agent = new HttpsProxyAgent(proxyUrl, { timeout: 10000 });
  const tunnel = createServiceProxyFetch(issuer, proxyUrl);
  return {
    keys: createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer), { agent, timeoutDuration: 10000 }),
    fetcher: tunnel.fetcher,
    async close() {
      agent.destroy();
      await tunnel.close();
    },
  };
}

export type TelegramTransport = ReturnType<typeof createTelegramTransport>;

export async function exchangeNativeTelegram(
  clientId: string,
  code: string,
  verifier: string,
  getKey: JWTVerifyGetKey = keys,
  fetcher: typeof fetch = fetch,
): Promise<TelegramLoginUser> {
  const response = await fetcher(issuer + '/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: 'https://app761665447-login.tg.dev/tglogin',
    }),
  });
  if (!response.ok) throw new Error('Telegram exchange failed');
  const data = z
    .object({ id_token: z.string().optional(), result: z.string().optional() })
    .parse(await response.json());
  const token = data.id_token ?? data.result;
  if (!token) throw new Error('Missing Telegram identity');
  return verifyTelegramIdToken(token, clientId, undefined, getKey);
}

export async function verifyTelegramIdToken(
  token: string,
  clientId: string,
  nonce: string | undefined,
  getKey: JWTVerifyGetKey = keys,
): Promise<TelegramLoginUser> {
  const { payload } = await jwtVerify(token, getKey, {
    issuer,
    audience: clientId,
    algorithms: ['RS256', 'ES256', 'EdDSA', 'ES256K'],
    requiredClaims: ['sub', 'iat', 'exp'],
    maxTokenAge: '5m',
    clockTolerance: 10,
  });
  if (nonce !== undefined && payload.nonce !== nonce) throw new Error('Telegram login mismatch');
  // OIDC subject is not the numeric Telegram Bot API user ID.
  const profile = z
    .object({
      id: z
        .union([z.number(), z.string().regex(/^[1-9][0-9]*$/)])
        .pipe(z.coerce.number().int().positive().safe()),
      name: z.string().optional(),
      given_name: z.string().optional(),
      family_name: z.string().optional(),
      preferred_username: z.string().optional(),
      picture: z.string().url().optional(),
    })
    .parse(payload);
  return {
    id: profile.id,
    firstName: profile.given_name || profile.name || '',
    ...(profile.given_name && profile.family_name ? { lastName: profile.family_name } : {}),
    authDate: new Date(payload.iat! * 1000),
    ...(profile.preferred_username ? { username: profile.preferred_username } : {}),
    ...(profile.picture?.startsWith('https://') ? { photoUrl: profile.picture } : {}),
  };
}
