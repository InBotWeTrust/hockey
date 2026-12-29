import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './authStore.js';
import {
  initializeMobileAuthDeepLinks,
  handleMobileAuthDeepLink,
  startMobileAuth,
} from './mobileAuth.js';

describe('Android mobile authentication', () => {
  const secureSession = { save: vi.fn(), load: vi.fn(), clear: vi.fn() };
  const browser = { open: vi.fn(), close: vi.fn() };

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.getState().clearSession();
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      Plugins: { SecureSession: secureSession, Browser: browser },
    });
    secureSession.save.mockReset().mockResolvedValue(undefined);
    secureSession.load.mockReset();
    secureSession.clear.mockReset().mockResolvedValue(undefined);
    browser.open.mockReset().mockResolvedValue(undefined);
    browser.close.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('listens for Android returns even when launched from the home screen', async () => {
    const app = { getLaunchUrl: vi.fn().mockResolvedValue(undefined), addListener: vi.fn() };
    vi.stubGlobal('Capacitor', {
      Plugins: { App: app, SecureSession: secureSession, Browser: browser },
    });
    await initializeMobileAuthDeepLinks();
    expect(app.addListener).toHaveBeenCalledWith('appUrlOpen', expect.any(Function));
  });

  it.each(['launch', 'resume'])('exchanges the VK handoff once on %s', async (mode) => {
    const url = 'https://ultimatehockey.ru/mobile/auth/complete?code=' + 'x'.repeat(43);
    const app = {
      getLaunchUrl: vi.fn().mockResolvedValue(mode === 'launch' ? { url } : undefined),
      addListener: vi.fn(),
    };
    vi.stubGlobal('Capacitor', {
      Plugins: { App: app, SecureSession: secureSession, Browser: browser },
    });
    secureSession.load.mockResolvedValue({
      value: JSON.stringify({ provider: 'vk', codeVerifier: 'v'.repeat(64) }),
    });
    const exchange = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'access',
          refreshToken: 'refresh',
          user: { id: 'user-1', displayName: 'Игрок' },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    await initializeMobileAuthDeepLinks();
    if (mode === 'resume') {
      const receive = app.addListener.mock.calls[0]![1];
      receive({ url });
      receive({ url });
    }
    await vi.waitFor(() => expect(browser.close).toHaveBeenCalledOnce());
    expect(exchange).toHaveBeenCalledOnce();
    expect(exchange.mock.calls[0]![0]).toBe('https://ultimatehockey.ru/api/mobile/auth/exchange');
    expect(useAuthStore.getState().accessToken).toBe('access');
    expect(window.location.pathname).toBe('/');
  });

  it('lets the player retry an expired handoff', async () => {
    const url = 'https://ultimatehockey.ru/mobile/auth/complete?code=' + 'x'.repeat(43);
    const app = { getLaunchUrl: vi.fn().mockResolvedValue({ url }), addListener: vi.fn() };
    vi.stubGlobal('Capacitor', {
      Plugins: { App: app, SecureSession: secureSession, Browser: browser },
    });
    secureSession.load.mockResolvedValue({
      value: JSON.stringify({ codeVerifier: 'v'.repeat(64) }),
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"error":{"code":"mobile_auth_used"}}', { status: 409 }),
    );
    await initializeMobileAuthDeepLinks();
    expect(window.location.pathname).toBe('/login');
    expect(sessionStorage.getItem('hockey.mobileAuthError')).toContain('ещё раз');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('handles a cancelled VK login without exchanging a code', async () => {
    await expect(
      handleMobileAuthDeepLink('https://ultimatehockey.ru/mobile/auth/complete?error=vk_cancelled'),
    ).resolves.toBe(true);
    expect(sessionStorage.getItem('hockey.mobileAuthError')).toContain('ВКонтакте');
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it.each(['telegram', 'vk'] as const)(
    'opens installed %s before the browser',
    async (provider) => {
      const SocialLogin = {
        availability: vi.fn().mockResolvedValue({ clientId: '123' }),
        open: vi.fn().mockResolvedValue({ status: 'opened' }),
      };
      vi.stubGlobal('Capacitor', {
        Plugins: { SecureSession: secureSession, Browser: browser, SocialLogin },
      });
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        Response.json({ attemptId: 'a'.repeat(43), providerChallenge: 'p'.repeat(43) }),
      );
      await startMobileAuth(provider);
      expect(SocialLogin.open).toHaveBeenCalledWith({ provider, challenge: 'p'.repeat(43) });
      expect(browser.open).not.toHaveBeenCalled();
    },
  );

  it.each(['telegram', 'vk'] as const)(
    'finishes %s in the app without a web navigation',
    async (provider) => {
      const attemptId = 'a'.repeat(43);
      const SocialLogin = {
        availability: vi.fn().mockResolvedValue({ clientId: provider === 'telegram' ? '8408047271' : '123' }),
        open: vi
          .fn()
          .mockResolvedValue(
            provider === 'vk'
              ? { status: 'code', code: 'test', deviceId: 'device' }
              : { status: 'opened' },
          ),
      };
      const App = {
        addListener: vi.fn(),
        getLaunchUrl: vi
          .fn()
          .mockResolvedValue({ url: 'https://app761665447-login.tg.dev/tglogin?code=test' }),
      };
      vi.stubGlobal('Capacitor', {
        Plugins: { SecureSession: secureSession, Browser: browser, SocialLogin, App },
      });
      secureSession.load.mockResolvedValue({
        value: JSON.stringify({
          provider,
          attemptId,
          nativeClientId: provider === 'telegram' ? '8408047271' : '123',
          codeVerifier: 'v'.repeat(64),
        }),
      });
      const send = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ attemptId, providerChallenge: 'p'.repeat(43) }))
        .mockResolvedValueOnce(
          Response.json({
            redirectUrl: 'https://ultimatehockey.ru/mobile/auth/complete?code=' + 'c'.repeat(43),
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            accessToken: 'access',
            refreshToken: 'refresh',
            user: { id: 'user-1', displayName: 'Игрок' },
          }),
        );
      await startMobileAuth(provider);
      if (provider === 'telegram') await initializeMobileAuthDeepLinks();
      expect(send.mock.calls.map((call) => call[0])).toEqual(
        ['attempt', 'native/complete', 'exchange'].map(
          (path) => 'https://ultimatehockey.ru/api/mobile/auth/' + path,
        ),
      );
      expect(JSON.parse(String(send.mock.calls[1]![1]?.body))).toEqual({
        attemptId,
        provider,
        code: 'test',
        ...(provider === 'vk' ? { deviceId: 'device' } : {}),
      });
      expect(useAuthStore.getState().accessToken).toBe('access');
      expect(browser.open).not.toHaveBeenCalled();
    },
  );

  it.each([['761665447', '123'], ['8408047271', '8408047271']])('rejects mismatched Telegram app %s and client %s', async (appId, clientId) => {
    const App = {
      addListener: vi.fn(),
      getLaunchUrl: vi
        .fn()
        .mockResolvedValue({ url: `https://app${appId}-login.tg.dev/tglogin?code=test` }),
    };
    vi.stubGlobal('Capacitor', {
      Plugins: { SecureSession: secureSession, Browser: browser, App },
    });
    secureSession.load.mockResolvedValue({
      value: JSON.stringify({ provider: 'telegram', nativeClientId: clientId }),
    });
    const send = vi.spyOn(globalThis, 'fetch');
    await initializeMobileAuthDeepLinks();
    expect(send).not.toHaveBeenCalled();
  });

  it('starts the available Telegram flow on the first tap when cross-app login is not configured', async () => {
    const SocialLogin = {
      availability: vi.fn().mockRejectedValue(new Error('NOT_CONFIGURED')),
      open: vi.fn(),
    };
    vi.stubGlobal('Capacitor', {
      Plugins: { SecureSession: secureSession, Browser: browser, SocialLogin },
    });
    const attemptId = 'a'.repeat(43);
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ attemptId }));
    await startMobileAuth('telegram');
    expect(send).toHaveBeenCalledOnce();
    expect(JSON.parse(String(send.mock.calls[0]![1]?.body))).not.toHaveProperty('nativeClientId');
    expect(SocialLogin.open).not.toHaveBeenCalled();
    expect(secureSession.save).toHaveBeenCalledWith(expect.objectContaining({ slot: 'pendingAuth' }));
    expect(browser.open).toHaveBeenCalledOnce();
    expect(browser.open).toHaveBeenCalledWith({
      url: 'https://ultimatehockey.ru/mobile-auth/telegram?attempt=' + attemptId,
    });
  });

  it('does not open a browser after a native cancellation', async () => {
    const SocialLogin = {
      availability: vi.fn().mockResolvedValue({ clientId: '123' }),
      open: vi.fn().mockResolvedValue({ status: 'cancelled' }),
    };
    vi.stubGlobal('Capacitor', {
      Plugins: { SecureSession: secureSession, Browser: browser, SocialLogin },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ attemptId: 'a'.repeat(43), providerChallenge: 'p'.repeat(43) }),
    );
    await startMobileAuth('vk');
    expect(secureSession.clear).toHaveBeenCalledWith({ slot: 'pendingAuth' });
    expect(browser.open).not.toHaveBeenCalled();
  });

  it('creates a PKCE attempt and opens Telegram in the system browser', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ attemptId: 'attempt-1', expiresAt: '2026-09-13T10:00:00Z' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await startMobileAuth('telegram');

    const request = vi.mocked(fetch).mock.calls[0]!;
    expect(request[0]).toBe('https://ultimatehockey.ru/api/mobile/auth/attempt');
    expect(JSON.parse(String(request[1]?.body))).toMatchObject({
      provider: 'telegram',
      codeChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(secureSession.save).toHaveBeenCalledWith({
      slot: 'pendingAuth',
      value: expect.stringContaining('codeVerifier'),
    });
    expect(browser.open).toHaveBeenCalledWith({
      url: 'https://ultimatehockey.ru/mobile-auth/telegram?attempt=attempt-1',
    });
  });

  it('opens shared tables on cold launch and message links on resume without starting authentication', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const launch = '/bar/cards/join/' + id;
    const message = '/chat/' + id + '?goto=' + id;
    const listener = vi.fn();
    vi.stubGlobal('Capacitor', {
      Plugins: {
        SecureSession: secureSession,
        Browser: browser,
        App: {
          getLaunchUrl: async () => ({ url: 'https://ultimatehockey.ru' + launch }),
          addListener: listener,
        },
      },
    });
    const oldPath = window.location.pathname + window.location.search;
    try {
      await initializeMobileAuthDeepLinks();
      expect(window.location.pathname).toBe(launch);
      listener.mock.calls[0]![1]({ url: 'https://ultimatehockey.ru' + message });
      expect(window.location.pathname + window.location.search).toBe(message);
      expect(secureSession.load).not.toHaveBeenCalled();
      expect(browser.open).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState({}, '', oldPath);
    }
  });

  it('ignores links outside the exact verified completion path', async () => {
    await expect(
      handleMobileAuthDeepLink('https://attacker.example/mobile/auth/complete?code=stolen'),
    ).resolves.toBe(false);
    expect(secureSession.load).not.toHaveBeenCalled();
  });

  it('consumes a valid handoff and stores the normal auth session', async () => {
    const navigateHome = vi.fn();
    secureSession.load.mockResolvedValue({
      value: JSON.stringify({ codeVerifier: 'v'.repeat(64) }),
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'access',
          refreshToken: 'refresh',
          user: { id: 'user-1', displayName: 'Игрок' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await expect(
      handleMobileAuthDeepLink(
        `https://ultimatehockey.ru/mobile/auth/complete?code=${'c'.repeat(43)}`,
        navigateHome,
      ),
    ).resolves.toBe(true);
    expect(useAuthStore.getState()).toMatchObject({
      accessToken: 'access',
      refreshToken: 'refresh',
      user: { id: 'user-1' },
    });
    expect(browser.close).toHaveBeenCalledOnce();
    expect(secureSession.clear).toHaveBeenCalledWith({ slot: 'pendingAuth' });
    expect(navigateHome).toHaveBeenCalledOnce();
  });

  it('returns to login and clears an invalid referral code from native OAuth', async () => {
    sessionStorage.setItem('hockey.pendingReferral', 'WRONG');

    await expect(
      handleMobileAuthDeepLink(
        'https://ultimatehockey.ru/mobile/auth/complete?error=referral_code_invalid',
      ),
    ).resolves.toBe(true);

    expect(sessionStorage.getItem('hockey.pendingReferral')).toBeNull();
    expect(sessionStorage.getItem('hockey.mobileAuthError')).toMatch(/Код приглашения не найден/);
    expect(browser.close).toHaveBeenCalledOnce();
    expect(secureSession.clear).toHaveBeenCalledWith({ slot: 'pendingAuth' });
    expect(window.location.pathname).toBe('/login');
  });
});
