import { generateKeyPair, SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exchangeNativeTelegram } from './nativeTelegram.js';

describe('Android Telegram identity', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  async function fixture(aud = '111', id: number | null = 123) {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const token = await new SignJWT({ id, name: 'Test', preferred_username: 'player' })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('https://oauth.telegram.org')
      .setSubject('opaque-subject')
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    const send = vi.fn().mockResolvedValue(Response.json({ id_token: token }));
    vi.stubGlobal('fetch', send);
    return { send, publicKey };
  }

  it('exchanges the code using the bound Android redirect and keeps the Bot API identity', async () => {
    const { send, publicKey } = await fixture();
    const user = await exchangeNativeTelegram(
      '111',
      'test-code',
      'verifier',
      async () => publicKey,
    );
    expect(user).toMatchObject({ id: 123, username: 'player' });
    const form = send.mock.calls[0]![1].body as URLSearchParams;
    expect(form.get('redirect_uri')).toBe('https://app761665447-login.tg.dev/tglogin');
    expect(form.get('code_verifier')).toBe('verifier');
  });
  it('rejects a token for another client', async () => {
    const { publicKey } = await fixture('222');
    await expect(
      exchangeNativeTelegram('111', 'code', 'verifier', async () => publicKey),
    ).rejects.toThrow();
  });
  it('rejects an unrelated signing key', async () => {
    await fixture();
    const { publicKey } = await generateKeyPair('ES256');
    await expect(
      exchangeNativeTelegram('111', 'code', 'verifier', async () => publicKey),
    ).rejects.toThrow();
  });
  it('does not use an opaque subject as a Telegram user id', async () => {
    const { publicKey } = await fixture('111', null);
    await expect(
      exchangeNativeTelegram('111', 'code', 'verifier', async () => publicKey),
    ).rejects.toThrow();
  });
});
