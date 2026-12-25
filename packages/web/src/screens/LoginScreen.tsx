import { TelegramOidcButton } from '../auth/TelegramOidcButton.js';
import { MaxLogin, useProviders } from '../auth/MaxLogin.js';
import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { loginDestination } from '../auth/loginDestination.js';
import { TelegramLoginButton, type TelegramAuthPayload } from '../auth/TelegramLoginButton.js';
import { apiFetch, ApiError } from '../api/apiFetch.js';
import { useAuthStore, type AuthSession } from '../auth/authStore.js';
import { startVkOAuth } from '../auth/vkAuth.js';
import { detectTimezone } from '../auth/timezone.js';
import { useTelegramMiniAppAuth } from '../auth/useTelegramMiniAppAuth.js';
import { startMobileAuth, type MobileAuthProvider } from '../auth/mobileAuth.js';
import { isNativeAndroid } from '../platform/runtime.js';
import {
  clearPendingReferralCode,
  getPendingReferralCode,
  referralAuthFields,
  setPendingReferralCode,
} from '../auth/referral.js';

const COMPACT_CODE_VIEWPORT_HEIGHT = 520;

function isKeyboardSizedViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return (window.visualViewport?.height ?? window.innerHeight) <= COMPACT_CODE_VIEWPORT_HEIGHT;
}

export function LoginScreen(): JSX.Element {
  const destination=loginDestination(useLocation().state?.from);
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const accessToken = useAuthStore((s) => s.accessToken);
  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME ?? '';
  const devCodeLoginEnabled = import.meta.env.VITE_DEV_ACCESS_CODE_LOGIN_ENABLED === 'true';
  const [devCode, setDevCode] = useState('');
  const [devCodeExpanded, setDevCodeExpanded] = useState(false);
  const [devCodeError, setDevCodeError] = useState<string | null>(null);
  const [devCodePending, setDevCodePending] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);
  const [devPending, setDevPending] = useState(false);
  const [vkError, setVkError] = useState<string | null>(null);
  const [vkPending, setVkPending] = useState(false);
  const [mobilePendingProvider, setMobilePendingProvider] = useState<MobileAuthProvider | null>(
    null,
  );
  const [browserRetry, setBrowserRetry] = useState<MobileAuthProvider | null>(null);
  const [mobileAuthError, setMobileAuthError] = useState<string | null>(null);
  useEffect(() => {
    const readError = () => {
      try {
        const message = sessionStorage.getItem('hockey.mobileAuthError');
        if (!message) return;
        sessionStorage.removeItem('hockey.mobileAuthError');
        setMobileAuthError(message);
        setReferralCode(getPendingReferralCode());
      } catch { /* Storage unavailable */ }
    };
    readError();
    window.addEventListener('hockey.mobileAuthError', readError);
    return () => window.removeEventListener('hockey.mobileAuthError', readError);
  }, []);
  const [compactCodeViewport, setCompactCodeViewport] = useState(isKeyboardSizedViewport);
  const [miniAppLoginStarted, setMiniAppLoginStarted] = useState(false);
  const [referralCode, setReferralCode] = useState(getPendingReferralCode);
  const miniAppAuth = useTelegramMiniAppAuth(miniAppLoginStarted);

  const providers = useProviders(!isNativeAndroid() && !miniAppAuth.isTelegramMiniApp);
  const [showWidget, setShowWidget] = useState(false);

  const mutation = useMutation<AuthSession, Error, TelegramAuthPayload>({
    mutationFn: (payload) =>
      apiFetch<AuthSession>('/auth/telegram', {
        method: 'POST',
        body: JSON.stringify({ ...payload, timezone: detectTimezone(), ...referralAuthFields() }),
      }),
    onSuccess: (session) => {
      setSession(session);
      clearPendingReferralCode();
      navigate(destination, { replace: true });
    },
  });

  useEffect(() => {
    if (miniAppAuth.isTelegramMiniApp && accessToken) {
      navigate(destination, { replace: true });
    }
  }, [accessToken, miniAppAuth.isTelegramMiniApp, navigate, destination]);

  useEffect(() => {
    if (!devCodeLoginEnabled) return;
    const update = (): void => setCompactCodeViewport(isKeyboardSizedViewport());
    const viewport = window.visualViewport;
    update();
    viewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, [devCodeLoginEnabled]);

  if (miniAppAuth.isTelegramMiniApp) {
    return (
      <main className="screen login-screen login-screen--mini-app">
        <div className="glass login-screen__mini-app-card">
          <h1>Вход в Ultimate Hockey</h1>
          <p>
            Нажимая «Войти через Telegram», вы соглашаетесь с документами:{' '}
            <Link to="/terms">Условия использования</Link> и{' '}
            <Link to="/privacy">Политика конфиденциальности</Link>, а также даёте{' '}
            <Link to="/personal-data-consent">согласие на обработку персональных данных</Link>.
          </p>
          <label className="login-screen__referral">
            <span>Код приглашения <small>необязательно</small></span>
            <input value={referralCode} maxLength={32} autoCapitalize="characters" autoComplete="off" placeholder="Введите код" onChange={(event) => setReferralCode(setPendingReferralCode(event.target.value))} />
          </label>
          <button
            type="button"
            className="btn btn--cta"
            disabled={miniAppLoginStarted && !miniAppAuth.isError}
            onClick={() => {
              if (miniAppAuth.isError) {
                miniAppAuth.retry();
                return;
              }
              setMiniAppLoginStarted(true);
            }}
          >
            {miniAppLoginStarted && !miniAppAuth.isError ? 'Входим…' : 'Войти через Telegram'}
          </button>
          {miniAppAuth.isError ? <div role="alert">Не удалось войти через Telegram</div> : null}
        </div>
      </main>
    );
  }

  const submitDevCode = async (): Promise<void> => {
    const normalized = devCode.trim();
    if (!normalized) {
      setDevCodeError('Введите код доступа');
      return;
    }
    setDevCodeError(null);
    setDevCodePending(true);
    try {
      const session = await apiFetch<AuthSession>('/auth/dev-code', {
        method: 'POST',
        body: JSON.stringify({ code: normalized, timezone: detectTimezone() }),
      });
      setSession(session);
      navigate(destination, { replace: true });
    } catch (err) {
      setDevCodeError(
        err instanceof ApiError && err.status === 401
          ? 'Код не найден или уже отключён'
          : err instanceof ApiError
            ? err.message
            : 'Не удалось войти по коду',
      );
    } finally {
      setDevCodePending(false);
    }
  };

  const openMobileAuth = async (provider: MobileAuthProvider, browserOnly = false): Promise<void> => {
    setBrowserRetry(null);
    setMobileAuthError(null);
    setMobilePendingProvider(provider);
    try {
      await startMobileAuth(provider, browserOnly);
    } catch {
      if (!browserOnly) setBrowserRetry(provider);
      setMobileAuthError('Не удалось открыть вход. Попробуйте ещё раз.');
    } finally {
      setMobilePendingProvider(null);
    }
  };

  return (
    <main
      className={`screen login-screen${devCodeExpanded && compactCodeViewport ? ' login-screen--compact-code' : ''}`}
      style={{
        textAlign: 'center',
        height: 'var(--app-viewport-height, 100dvh)',
        minHeight: 0,
        overflowX: 'hidden',
        overflowY: 'auto',
        paddingTop: 'var(--app-safe-top)',
        paddingBottom: 'max(12px, var(--app-safe-bottom))',
      }}
    >
      <div className="login-screen__brand">
        <img src="/icons/app-logo.webp" alt="Ультимейт Хоккей" className="login-screen__logo" />
        <h1 className="login-screen__title">Ультимейт Хоккей</h1>
        <div className="login-screen__tagline">Построй карьеру профессионального хоккеиста</div>
        <div className="login-screen__benefits" aria-label="Возможности игры">
          {['тренировки', 'игры', 'соревнования', 'призы'].map((benefit) => (
            <span key={benefit} className="login-screen__benefit">
              {benefit}
            </span>
          ))}
        </div>
      </div>

      <div className="login-screen__spacer" style={{ flex: 1, minHeight: 8 }} />

      <div className="login-screen__actions">
        {isNativeAndroid() ? (
          <>
            <button
              type="button"
              className="btn login-screen__auth-button"
              disabled={mobilePendingProvider !== null}
              onClick={() => void openMobileAuth('telegram')}
              style={{
                alignSelf: 'center',
                background: '#229ed9',
                color: '#fff',
                justifyContent: 'center',
              }}
            >
              {mobilePendingProvider === 'telegram'
                ? 'Открываем Telegram…'
                : 'Войти через Telegram'}
            </button>
            <button
              type="button"
              className="btn login-screen__auth-button login-screen__auth-button--vk"
              disabled={mobilePendingProvider !== null}
              onClick={() => void openMobileAuth('vk')}
              style={{
                alignSelf: 'center',
                background: '#0077ff',
                color: '#fff',
                justifyContent: 'center',
              }}
            >
              {mobilePendingProvider === 'vk' ? 'Открываем ВКонтакте…' : 'Войти через ВКонтакте'}
            </button>
          </>
        ) : (
          <>
            <div className="login-providers-title">Войти через</div>
            <div className="login-providers" role="group" aria-label="Войти через">
              {providers?.retry ? (
                <button type="button" className="btn btn--ghost" onClick={providers.retry}>Обновить способы входа</button>
              ) : providers?.telegramOidc && providers.telegramId ? (
                <TelegramOidcButton key={mutation.submittedAt} icon clientId={providers.telegramId} disabled={mutation.isPending} onAuth={mutation.mutate} />
              ) : (
                <button type="button" className="icon-btn login-provider" aria-label="Войти через Telegram"
                  disabled={!providers || mutation.isPending}
                  onClick={() => {
                    const login = (window as Window & { Telegram?: { Login?: {
                      auth: (options: {bot_id: string; request_access: string}, callback: (user: TelegramAuthPayload | false) => void) => void
                    } } }).Telegram?.Login;
                    if (!providers?.telegramId || !login?.auth) {
                      setShowWidget(true);
                      return;
                    }
                    login.auth({bot_id: providers.telegramId, request_access: 'write'}, user => {
                      if (user) mutation.mutate(user);
                      else setShowWidget(true);
                    });
                  }}>
                  <img src="/icons/telegram-community-v2.png" alt="" />
                </button>
              )}
              <button
              type="button"
              className="icon-btn login-provider"
              aria-label="Войти через ВКонтакте"
              disabled={vkPending}
              onClick={async () => {
                setVkError(null);
                setVkPending(true);
                try {
                  await startVkOAuth();
                } catch (err) {
                  setVkPending(false);
                  setVkError(err instanceof Error ? err.message : 'Ошибка входа через ВКонтакте');
                }
              }}
            >
              <img src="/icons/vk-community.png" alt="" />
            </button>
            {providers?.max && <MaxLogin onComplete={() => navigate(destination, {replace:true})} />}
            </div>
            {providers && !providers.retry && !providers.telegramOidc && <div hidden={!showWidget} style={{alignSelf:'center'}}>
              <TelegramLoginButton botUsername={botUsername} onAuth={mutation.mutate} />
            </div>}
          </>
        )}

        <label className="login-screen__referral">
          <span>Код приглашения <small>необязательно</small></span>
          <input
            value={referralCode}
            maxLength={32}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Введите код"
            onChange={(event) => setReferralCode(setPendingReferralCode(event.target.value))}
          />
        </label>

        {devCodeLoginEnabled && !devCodeExpanded ? (
          <button
            type="button"
            className="btn btn--ghost login-screen__auth-button"
            onClick={() => setDevCodeExpanded(true)}
          >
            Тестовый вход
          </button>
        ) : null}

        {devCodeLoginEnabled && devCodeExpanded ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitDevCode();
            }}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              alignItems: 'stretch',
              maxWidth: 360,
              width: '100%',
              margin: '0 auto',
            }}
          >
            <input
              value={devCode}
              onChange={(event) => setDevCode(event.target.value)}
              autoCapitalize="characters"
              autoComplete="one-time-code"
              inputMode="text"
              placeholder="Код доступа"
              aria-label="Код доступа"
              style={{
                width: '100%',
                height: 58,
                borderRadius: 24,
                border: '1px solid rgba(255,255,255,0.82)',
                background: 'var(--liquid-inset-bg)',
                color: 'var(--ink)',
                padding: '0 20px',
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: 1.8,
                textAlign: 'center',
                outline: 'none',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.74)',
              }}
            />
            <button
              type="submit"
              className="btn btn--cta login-screen__auth-button"
              disabled={devCodePending}
              style={{ justifyContent: 'center' }}
            >
              {devCodePending ? 'Проверяем…' : 'Войти'}
            </button>
          </form>
        ) : null}

        <button
          type="button"
          className="btn btn--ghost login-screen__auth-button"
          onClick={() => navigate('/demo')}
          style={{
            alignSelf: 'center',
            padding: '0 14px',
            justifyContent: 'center',
            fontSize: 15,
            fontWeight: 800,
            letterSpacing: 0,
            whiteSpace: 'nowrap',
          }}
        >
          Демо-режим
        </button>

        {mutation.isPending && (
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>Проверяем профиль…</div>
        )}
        {mutation.isError && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--red-deep)' }}>
            {mutation.error instanceof ApiError ? mutation.error.message : 'Ошибка входа'}
          </div>
        )}
        {vkError && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--red-deep)' }}>
            {vkError}
          </div>
        )}
        {mobileAuthError && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--red-deep)' }}>
            {mobileAuthError}
          </div>
        )}
        {browserRetry && (
          <button type="button" className="btn btn--ghost" onClick={() => void openMobileAuth(browserRetry, true)}>
            Войти через браузер
          </button>
        )}
        {devCodeError && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--red-deep)' }}>
            {devCodeError}
          </div>
        )}

        {import.meta.env.DEV && !devCodeLoginEnabled && (
          <>
            <button
              type="button"
              className="btn btn--ghost login-screen__auth-button"
              disabled={devPending}
              onClick={async () => {
                setDevError(null);
                setDevPending(true);
                try {
                  const session = await apiFetch<AuthSession>('/auth/dev', {
                    method: 'POST',
                    body: JSON.stringify({ timezone: detectTimezone() }),
                  });
                  setSession(session);
                  navigate(destination, { replace: true });
                } catch (err) {
                  // eslint-disable-next-line no-console
                  console.error('dev login failed', err);
                  const msg =
                    err instanceof ApiError
                      ? `${err.status} ${err.code}: ${err.message}`
                      : err instanceof Error
                        ? err.message
                        : 'Ошибка входа (см. console)';
                  setDevError(msg);
                } finally {
                  setDevPending(false);
                }
              }}
              style={{ justifyContent: 'center' }}
            >
              Войти как Dev
            </button>
            {devError && (
              <div
                role="alert"
                style={{ fontSize: 13, color: 'var(--red-deep, #b91c1c)', textAlign: 'center' }}
              >
                {devError}
              </div>
            )}
          </>
        )}

        <div
          className="login-screen__terms"
          style={{
            paddingBottom: 'max(2px, var(--app-safe-bottom))',
          }}
        >
          Нажимая «Войти», вы соглашаетесь с{' '}
          <Link to="/terms">Условиями использования</Link>,{' '}
          <Link to="/privacy">Политикой конфиденциальности</Link> и даёте{' '}
          <Link to="/personal-data-consent">согласие на обработку персональных данных</Link>.
        </div>
      </div>
    </main>
  );
}
