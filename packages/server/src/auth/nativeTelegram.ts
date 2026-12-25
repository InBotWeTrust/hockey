import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import type { TelegramLoginUser } from './telegram.js';

const issuer = 'https://oauth.telegram.org';
const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer));

export async function exchangeNativeTelegram(
  clientId: string,
  code: string,
  verifier: string,
  getKey: JWTVerifyGetKey = keys,
): Promise<TelegramLoginUser> {
  const response = await fetch(issuer + '/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: `https://app${clientId}-login.tg.dev/tglogin`,
    }),
  });
  if (!response.ok) throw new Error('Telegram exchange failed');
  const data = z
    .object({ id_token: z.string().optional(), result: z.string().optional() })
    .parse(await response.json());
  const token = data.id_token ?? data.result;
  if (!token) throw new Error('Missing Telegram identity');
  const { payload } = await jwtVerify(token, getKey, {
    issuer,
    audience: clientId,
    algorithms: ['RS256', 'ES256', 'EdDSA', 'ES256K'],
    requiredClaims: ['sub', 'iat', 'exp'],
    maxTokenAge: '5m',
    clockTolerance: 10,
  });
  // OIDC subject is not the numeric Telegram Bot API user ID.
  const profile = z
    .object({
      id: z
        .union([z.number(), z.string().regex(/^[1-9][0-9]*$/)])
        .pipe(z.coerce.number().int().positive().safe()),
      name: z.string().optional(),
      preferred_username: z.string().optional(),
      picture: z.string().url().optional(),
    })
    .parse(payload);
  return {
    id: profile.id,
    firstName: profile.name ?? '',
    authDate: new Date(payload.iat! * 1000),
    ...(profile.preferred_username ? { username: profile.preferred_username } : {}),
    ...(profile.picture?.startsWith('https://') ? { photoUrl: profile.picture } : {}),
  };
}
