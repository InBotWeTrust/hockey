import { apiFetch } from '../api/apiFetch.js';
import { resolveSharedDestination } from '../platform/deepLinks.js';
import { isNativeAndroid } from '../platform/runtime.js';
import { useAuthStore, type AuthSession } from './authStore.js';
import { clearPendingReferralCode, referralAuthFields } from './referral.js';

export type MobileAuthProvider = 'telegram' | 'vk';

interface NativePlugins {
  SocialLogin?: {
    openMax(options: { attemptId: string }): Promise<void>;
    availability(options: { provider: MobileAuthProvider }): Promise<{ clientId?: string }>;
    open(options: {
      provider: MobileAuthProvider;
      challenge: string;
    }): Promise<
      { status: 'opened' | 'cancelled' } | { status: 'code'; code: string; deviceId: string }
    >;
  };
  SecureSession: {
    save(options: { value: string; slot?: string }): Promise<void>;
    load(options?: { slot?: string }): Promise<{ value?: string }>;
    clear(options?: { slot?: string }): Promise<void>;
  };
  Browser: {
    open(options: { url: string }): Promise<void>;
    close(): Promise<void>;
  };
  App?: {
    getLaunchUrl(): Promise<{ url?: string } | undefined>;
    addListener(
      event: 'appUrlOpen',
      callback: (event: { url: string }) => void,
    ): Promise<{ remove(): Promise<void> }>;
  };
}

function nativePlugins(): NativePlugins {
  const plugins = (
    globalThis as typeof globalThis & {
      Capacitor?: { Plugins?: Partial<NativePlugins> };
    }
  ).Capacitor?.Plugins;
  if (!plugins?.SecureSession || !plugins.Browser) {
    throw new Error('Native authentication bridge is unavailable');
  }
  return plugins as NativePlugins;
}

export const androidMaxLogin = {
  async load() {
    return (await nativePlugins().SecureSession.load({ slot: 'pendingMax' })).value;
  },
  async save(value: string) {
    await nativePlugins().SecureSession.save({ slot: 'pendingMax', value });
  },
  async clear() {
    await nativePlugins().SecureSession.clear({ slot: 'pendingMax' });
  },
  async open(attemptId: string, browser: boolean) {
    const plugins = nativePlugins();
    if (browser) {
      await plugins.Browser.open({ url: maxBotUrl(attemptId) });
      return;
    }
    if (!plugins.SocialLogin) throw new Error('MAX unavailable');
    await plugins.SocialLogin.openMax({ attemptId });
  },
};

export function maxBotUrl(id: string) {
  return 'https://max.ru/id101602099457_2_bot?start=uh_' + id;
}

function randomVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startMobileAuth(
  provider: MobileAuthProvider,
  browserOnly = false,
): Promise<void> {
  if (!isNativeAndroid()) throw new Error('Mobile authentication requires Android');
  const plugins = nativePlugins();
  const social = browserOnly ? undefined : plugins.SocialLogin;
  let nativeClientId: string | undefined;
  try {
    nativeClientId = (await social?.availability({ provider }))?.clientId;
  } catch (error) {
    // A build without a Telegram client ID uses the same flow as a phone without Telegram.
    if (provider !== 'telegram' || !(error instanceof Error) || error.message !== 'NOT_CONFIGURED') {
      throw error;
    }
  }
  const codeVerifier = randomVerifier();
  const attempt = await apiFetch<{
    attemptId: string;
    expiresAt: string;
    providerChallenge?: string;
  }>('/mobile/auth/attempt', {
    method: 'POST',
    body: JSON.stringify({
      provider,
      nativeClientId,
      codeChallenge: await challenge(codeVerifier),
      ...referralAuthFields(),
    }),
  });
  await plugins.SecureSession.save({
    slot: 'pendingAuth',
    value: JSON.stringify({ codeVerifier, attemptId: attempt.attemptId, provider, nativeClientId }),
  });
  if (social && nativeClientId) {
    if (!attempt.providerChallenge) throw new Error('Native login unavailable');
    const result = await social.open({ provider, challenge: attempt.providerChallenge });
    if (result.status === 'cancelled') {
      await plugins.SecureSession.clear({ slot: 'pendingAuth' });
    } else if (result.status === 'code') {
      if (!(await finishNative(provider, attempt.attemptId, result.code, result.deviceId))) {
        throw new Error('Invalid VK completion');
      }
    }
    return;
  }
  const url =
    provider === 'vk'
      ? `https://ultimatehockey.ru/api/mobile/auth/vk/start?attempt=${encodeURIComponent(attempt.attemptId)}`
      : `https://ultimatehockey.ru/mobile-auth/telegram?attempt=${encodeURIComponent(attempt.attemptId)}`;
  await plugins.Browser.open({ url });
}

async function finishNative(
  provider: MobileAuthProvider,
  attemptId: string,
  code: string,
  deviceId?: string,
) {
  const { redirectUrl } = await apiFetch<{ redirectUrl: string }>('/mobile/auth/native/complete', {
    method: 'POST',
    body: JSON.stringify({ provider, attemptId, code, deviceId }),
  });
  const pending = await nativePlugins().SecureSession.load({ slot: 'pendingAuth' });
  if (!pending.value || JSON.parse(pending.value).attemptId !== attemptId) return false;
  return handleMobileAuthDeepLink(redirectUrl);
}

function telegramCallback(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // BotFather assigns the Android App URL independently of the bot's client ID.
  if (
    url.hostname !== 'app761665447-login.tg.dev' ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== '/tglogin'
  )
    return null;
  return { clientId: '8408047271', params: url.searchParams };
}

async function receiveTelegram(callback: NonNullable<ReturnType<typeof telegramCallback>>) {
  const plugins = nativePlugins();
  const saved = await plugins.SecureSession.load({ slot: 'pendingAuth' });
  if (!saved.value) return false;
  const pending = JSON.parse(saved.value);
  if (pending.provider !== 'telegram' || pending.nativeClientId !== callback.clientId) return false;
  if (callback.params.has('error')) {
    await plugins.SecureSession.clear({ slot: 'pendingAuth' });
    reportMobileAuthError('Вход через Telegram отменён.');
    navigateTo('/login');
    return true;
  }
  const codes = callback.params.getAll('code');
  if (codes.length !== 1 || !codes[0]) return false;
  return finishNative('telegram', pending.attemptId, codes[0]);
}

function navigateTo(path = '/'): void {
  window.history.replaceState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function parseMobileCompletion(rawUrl: string) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    url.origin !== 'https://ultimatehockey.ru' ||
    url.pathname !== '/mobile/auth/complete' ||
    url.username ||
    url.password ||
    url.hash ||
    [...url.searchParams].length !== 1
  )
    return null;
  const code = url.searchParams.get('code');
  if (code && /^[A-Za-z0-9_-]{43}$/.test(code)) return { code } as const;
  const error = url.searchParams.get('error');
  if (error === 'referral_code_invalid' || error === 'vk_cancelled') return { error } as const;
  return null;
}

function reportMobileAuthError(message: string): void {
  try {
    sessionStorage.setItem('hockey.mobileAuthError', message);
  } catch {
    /* Storage unavailable */
  }
  window.dispatchEvent(new Event('hockey.mobileAuthError'));
}

export async function handleMobileAuthDeepLink(
  rawUrl: string,
  navigateHome: () => void = () => navigateTo('/'),
): Promise<boolean> {
  const completion = parseMobileCompletion(rawUrl);
  if (!completion) return false;
  if ('error' in completion) {
    const plugins = nativePlugins();
    if (completion.error === 'referral_code_invalid') clearPendingReferralCode();
    reportMobileAuthError(
      completion.error === 'vk_cancelled'
        ? 'Вход через ВКонтакте отменён.'
        : 'Код приглашения не найден. Проверьте код или оставьте поле пустым.',
    );
    await plugins.SecureSession.clear({ slot: 'pendingAuth' });
    await plugins.Browser.close().catch(() => undefined);
    navigateTo('/login');
    return true;
  }
  const handoffCode = completion.code;
  const plugins = nativePlugins();
  const pendingResult = await plugins.SecureSession.load({ slot: 'pendingAuth' });
  if (!pendingResult.value) return false;
  let pending: { codeVerifier?: unknown };
  try {
    pending = JSON.parse(pendingResult.value) as { codeVerifier?: unknown };
  } catch {
    await plugins.SecureSession.clear({ slot: 'pendingAuth' });
    return false;
  }
  if (typeof pending.codeVerifier !== 'string') return false;

  const session = await apiFetch<AuthSession>('/mobile/auth/exchange', {
    method: 'POST',
    body: JSON.stringify({ handoffCode, codeVerifier: pending.codeVerifier }),
  });
  useAuthStore.getState().setSession(session);
  clearPendingReferralCode();
  await plugins.SecureSession.clear({ slot: 'pendingAuth' });
  await plugins.Browser.close().catch(() => undefined);
  navigateHome();
  return true;
}

export async function initializeMobileAuthDeepLinks(): Promise<void> {
  if (!isNativeAndroid()) return;
  const app = nativePlugins().App;
  if (!app) return;
  let activeUrl: string | undefined;
  const receive = async (url: string) => {
    const destination = resolveSharedDestination(url);
    if (destination) {
      navigateTo(destination);
      return;
    }
    const telegram = telegramCallback(url);
    if (activeUrl || (!telegram && !parseMobileCompletion(url))) return;
    activeUrl = url;
    try {
      if (await (telegram ? receiveTelegram(telegram) : handleMobileAuthDeepLink(url))) return;
    } catch {
      // A stale or interrupted exchange must not leave the login screen waiting.
    } finally {
      activeUrl = undefined;
    }
    if (!useAuthStore.getState().accessToken) {
      reportMobileAuthError('Не удалось завершить вход. Попробуйте войти ещё раз.');
      navigateTo('/login');
    }
  };
  await app.addListener('appUrlOpen', ({ url }) => {
    void receive(url);
  });
  const launch = await app.getLaunchUrl();
  if (launch?.url) await receive(launch.url);
}
