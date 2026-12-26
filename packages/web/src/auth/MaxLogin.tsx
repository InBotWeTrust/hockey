import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, ApiError } from '../api/apiFetch.js';
import { androidMaxLogin, maxBotUrl } from './mobileAuth.js';
import { isNativeAndroid } from '../platform/runtime.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { clearPendingReferralCode, referralAuthFields } from './referral.js';
import { detectTimezone } from './timezone.js';
import { useAuthStore, type AuthSession } from './authStore.js';

export function useProviders(enabled: boolean) {
  const query = useQuery({
    queryKey: ['pwa-providers'],
    enabled,
    staleTime: 60000,
    queryFn: () =>
      apiFetch<{ max: boolean; telegramId: string | null; telegramOidc?: boolean }>(
        '/auth/providers',
      ),
  });
  return query.data
    ? { ...query.data, retry: undefined }
    : query.isError
      ? { max: false, telegramId: null, telegramOidc: false, retry: () => void query.refetch() }
      : undefined;
}

type Attempt = { id: string; proof: string; until: number };
type Result = { state: 'pending' | 'new' } | { state: 'authenticated'; session: AuthSession };
function parseAttempt(value: string | null | undefined): Attempt | null {
  const saved = JSON.parse(value ?? 'null') as Attempt | null;
  return saved &&
    saved.until > Date.now() &&
    /^[\w-]{32}$/.test(saved.id) &&
    /^[\w-]{43}$/.test(saved.proof)
    ? saved
    : null;
}

function restore(key: string) {
  try {
    const saved = parseAttempt(sessionStorage.getItem(key));
    if (!saved) sessionStorage.removeItem(key);
    return saved;
  } catch {
    return null;
  }
}

export function MaxLogin({ onComplete, disabled }: { onComplete: () => void; disabled?: boolean }) {
  const key = 'hockey.max.login';
  const android = isNativeAndroid();
  const [attempt, setAttempt] = useState<Attempt | null>(() => (android ? null : restore(key)));
  const [restoring, setRestoring] = useState(android);
  const [browserRetry, setBrowserRetry] = useState(false);
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    if (!android) return;
    let alive = true;
    void androidMaxLogin
      .load()
      .then((value) => {
        if (!alive) return;
        const saved = parseAttempt(value);
        if (saved) setAttempt(saved);
        else if (value) void androidMaxLogin.clear().catch(() => undefined);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setRestoring(false);
      });
    return () => {
      alive = false;
    };
  }, [android]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newPlayer, setNewPlayer] = useState(false);
  const [paused, setPaused] = useState(false);
  const active = useRef<AbortController | null>(null);
  function beginRequest() {
    const controller = new AbortController();
    active.current = controller;
    const timer = window.setTimeout(() => controller.abort('timeout'), 15000);
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    return {
      controller,
      finish: () => {
        clearTimeout(timer);
        if (active.current === controller) {
          active.current = null;
          setBusy(false);
        }
      },
    };
  }
  function reset() {
    active.current?.abort();
    active.current = null;
    try {
      if (android) void androidMaxLogin.clear().catch(() => undefined);
      else sessionStorage.removeItem(key);
    } catch {
      /* optional */
    }
    setBrowserRetry(false);
    setAttempt(null);
    setBusy(false);
    setError('');
    setNewPlayer(false);
    setPaused(false);
  }
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  async function start() {
    if (active.current) return;
    const { controller, finish } = beginRequest();
    setBusy(true);
    setError('');
    try {
      const result = await apiFetch<Attempt>('/auth/max/start', {
        method: 'POST',
        body: JSON.stringify({ link: false }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const next = { ...result, until: Date.now() + 300000 };
      if (android) {
        await androidMaxLogin.save(JSON.stringify(next));
        if (controller.signal.aborted) return;
      } else {
        try {
          sessionStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* optional */
        }
      }
      setAttempt(next);
    } catch {
      if (active.current === controller) setError('Не удалось открыть MAX. Попробуйте ещё раз.');
    } finally {
      finish();
    }
  }
  async function openAndroid(id: string) {
    if (busy || opening) return;
    setOpening(true);
    setError('');
    try {
      await androidMaxLogin.open(id, browserRetry);
    } catch {
      setBrowserRetry(true);
      setError(browserRetry ? 'Не удалось открыть браузер.' : 'Не удалось открыть приложение MAX.');
    } finally {
      setOpening(false);
    }
  }

  async function exchange(current: Attempt, manual = false) {
    if (active.current || document.hidden) return;
    if (current.until <= Date.now()) {
      reset();
      setError('Время подтверждения истекло. Начните заново.');
      return;
    }
    const { controller, finish } = beginRequest();
    if (manual) setBusy(true);
    try {
      const result = await apiFetch<Result>('/auth/max/exchange', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          id: current.id,
          proof: current.proof,
          register: manual,
          timezone: detectTimezone(),
          ...referralAuthFields(),
        }),
      });
      if (controller.signal.aborted) return;
      setError('');
      if (result.state === 'pending') return;
      if (result.state === 'new') {
        setNewPlayer(true);
        return;
      }
      if (result.state !== 'authenticated') throw new Error('Invalid MAX response');
      reset();
      useAuthStore.getState().setSession(result.session);
      clearPendingReferralCode();
      onComplete();
    } catch (e) {
      if (active.current !== controller) return;
      if (e instanceof ApiError && e.status === 410) {
        reset();
        setError('Запрос устарел. Начните заново.');
        return;
      }
      if (e instanceof ApiError && e.status < 500) {
        setPaused(true);
        setError(e.status === 403 ? 'Вход недоступен.' : e.message);
      } else
        setError('Нет связи с сервером. ' + (manual ? 'Попробуйте ещё раз.' : 'Повторяем запрос…'));
    } finally {
      finish();
    }
  }
  const check = useRef(exchange);
  check.current = exchange;
  useEffect(() => {
    if (!attempt || newPlayer || paused) return;
    const poll = () => void check.current(attempt);
    const timer = window.setInterval(poll, 2500);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('pageshow', poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('pageshow', poll);
    };
  }, [attempt, newPlayer, paused]);
  return (
    <>
      <button
        type="button"
        aria-label="Войти через MAX"
        className="icon-btn login-provider login-provider--max"
        disabled={disabled || busy || restoring || !!attempt}
        onClick={() => void start()}
      >
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
          <path
            fill="white"
            fillRule="evenodd"
            d="M20 3C10 3 3 10 3 20c0 5 2 7 2 11l-.2 4c0 2 4 1 7-1 2 2 5 3 9 3 9 0 16-8 16-17S30 3 20 3Zm0 8a9 9 0 1 1-5 16.5l-3 1 0-5A9 9 0 0 1 20 11Z"
          />
        </svg>
      </button>
      {!attempt && error && (
        <div role="alert" className="max-error">
          {error}
        </div>
      )}
      {attempt && (
        <AccessibleModal title="Вход через MAX" onClose={reset} closeBlocked={busy || opening}>
          <div className="max-login">
            {newPlayer ? (
              <>
                <p>
                  В MAX у вас пока нет карьеры. Если уже играете, выберите тот способ входа, которым
                  пользовались раньше.
                </p>
                <button
                  type="button"
                  className="btn btn--cta"
                  disabled={busy}
                  onClick={() => void exchange(attempt, true)}
                >
                  Создать новую карьеру
                </button>
              </>
            ) : (
              <>
                <p>
                  В боте «Кубок Деда Мороза» сверьте номер, подтвердите вход и вернитесь в игру.
                </p>
                <strong>{attempt.id.slice(0, 6)}</strong>
                {android ? (
                  <button
                    type="button"
                    className="btn btn--cta"
                    disabled={busy || opening}
                    onClick={() => void openAndroid(attempt.id)}
                  >
                    {browserRetry ? 'Открыть MAX в браузере' : 'Открыть MAX'}
                  </button>
                ) : (
                  <a
                    className="btn btn--cta"
                    href={maxBotUrl(attempt.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть MAX
                  </a>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={busy || opening} className="btn btn--ghost" onClick={reset}>
              Отмена
            </button>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
