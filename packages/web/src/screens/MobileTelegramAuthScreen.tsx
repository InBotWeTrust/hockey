import { useCallback, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { parseMobileCompletion } from '../auth/mobileAuth.js';
import { apiFetch } from '../api/apiFetch.js';
import { useProviders } from '../auth/MaxLogin.js';
import { TelegramOidcButton } from '../auth/TelegramOidcButton.js';
import { TelegramLoginButton, type TelegramAuthPayload } from '../auth/TelegramLoginButton.js';

export interface MobileTelegramAuthScreenProps {
  oidcId?: string | null;
  navigateTo?: (url: string) => void;
}

export function MobileAuthPage(): JSX.Element {
  const { pathname, search } = useLocation();
  const providers = useProviders(pathname === '/mobile-auth/telegram');
  const result = parseMobileCompletion('https://ultimatehockey.ru/mobile/auth/complete' + search);
  const query = result && ('code' in result ? 'code=' + result.code : 'error=' + result.error);
  return (
    <main className="mobile-auth">
      <section>
        <img src="/icons/app-logo.webp" width="72" height="72" alt="" />
        <strong>Ультимейт Хоккей</strong>
        {pathname === '/mobile-auth/telegram' ? (
          providers?.retry ? (
            <button type="button" className="btn" onClick={providers.retry}>
              Повторить загрузку
            </button>
          ) : providers ? (
            <MobileTelegramAuthScreen
              oidcId={providers.telegramOidc ? providers.telegramId : null}
            />
          ) : (
            <p>Загрузка…</p>
          )
        ) : query ? (
          <>
            <h1>Вернуться в игру</h1>
            <p>
              {result && 'error' in result
                ? result.error === 'vk_cancelled'
                  ? 'Вход через ВКонтакте отменён.'
                  : 'Проверьте код приглашения в игре.'
                : 'Откройте приложение, чтобы завершить вход.'}
            </p>
            <a
              href={`intent://ultimatehockey.ru/mobile/auth/complete?${query}#Intent;scheme=https;package=ru.ultimatehockey.app;end`}
            >
              Открыть игру
            </a>
          </>
        ) : (
          <p role="alert">Ссылка для входа устарела. Начните вход заново в приложении.</p>
        )}
      </section>
    </main>
  );
}

export function MobileTelegramAuthScreen({
  oidcId,
  navigateTo = (url) => window.location.replace(url),
}: MobileTelegramAuthScreenProps): JSX.Element {
  const [searchParams] = useSearchParams();
  const attemptId = searchParams.get('attempt') ?? '';
  const validAttempt = /^[A-Za-z0-9_-]{43}$/.test(attemptId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME ?? '';

  const complete = useCallback(
    async (payload: TelegramAuthPayload) => {
      if (!validAttempt || pending) return;
      setPending(true);
      setError(null);
      try {
        const response = await apiFetch<{ redirectUrl: string }>('/mobile/auth/telegram/complete', {
          method: 'POST',
          body: JSON.stringify({ attemptId, ...payload }),
        });
        if (!parseMobileCompletion(response.redirectUrl)) throw new Error('invalid completion URL');
        navigateTo(response.redirectUrl);
      } catch {
        setError('Не удалось завершить вход через Telegram. Попробуйте ещё раз.');
        setPending(false);
      }
    },
    [attemptId, navigateTo, pending, validAttempt],
  );

  return (
    <>
      <h1>Вход через Telegram</h1>
      {validAttempt && !pending && <p>Подтвердите аккаунт, чтобы вернуться в игру.</p>}
      {!validAttempt ? (
        <div role="alert">Ссылка для входа устарела. Вернитесь в приложение.</div>
      ) : pending ? (
        <div role="status">Возвращаемся в приложение…</div>
      ) : oidcId ? (
        <TelegramOidcButton
          clientId={oidcId}
          attemptId={attemptId}
          onAuth={(payload) => void complete(payload)}
        />
      ) : (
        <TelegramLoginButton
          botUsername={botUsername}
          onAuth={(payload) => void complete(payload)}
        />
      )}
      {error && <div role="alert">{error}</div>}
    </>
  );
}
