import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { verifyTelegramIdToken, type TelegramTransport } from './nativeTelegram.js';

export const oidcBody = z.object({
  idToken: z.string().min(1).max(16384),
  proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const challengeBody = z.object({
  attemptId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .optional(),
});

function key(proof: string, attemptId?: string) {
  return `telegram-oidc:${attemptId ?? 'web'}:${proof}`;
}

export async function beginTelegramOidc(redis: Redis, attemptId?: string) {
  const proof = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  await redis.setex(key(proof, attemptId), 600, nonce);
  return { proof, nonce };
}

export async function consumeTelegramOidc(
  redis: Redis,
  clientId: string,
  body: z.infer<typeof oidcBody>,
  attemptId?: string,
  transport?: TelegramTransport,
) {
  const nonce = await redis.getdel(key(body.proof, attemptId));
  if (!nonce) throw new AppError('unauthenticated', 'Telegram login expired', 401);
  try {
    return await verifyTelegramIdToken(body.idToken, clientId, nonce, transport?.keys);
  } catch {
    throw new AppError('unauthenticated', 'Invalid Telegram login', 401);
  }
}
