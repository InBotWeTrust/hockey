import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, ApiError } from '../api/apiFetch.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { clearPendingReferralCode, referralAuthFields } from './referral.js';
import { detectTimezone } from './timezone.js';
import { useAuthStore, type AuthSession } from './authStore.js';

export function useProviders(enabled: boolean) {
  return useQuery({
    queryKey: ['pwa-providers'],
    enabled,
    staleTime: 60000,
    queryFn: () => apiFetch<{ max: boolean; telegramId: string | null }>('/auth/providers'),
  }).data;
}

type Attempt = { id: string; proof: string; until: number };
type Result =
  | { state: 'pending' | 'new' | 'linked' | 'wrong_pin' }
  | { state: 'authenticated'; session: AuthSession };
function restore(key: string): Attempt | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Attempt | null;
    if (saved && saved.until > Date.now() && /^[\w-]{32}$/.test(saved.id)) return saved;
    sessionStorage.removeItem(key);
  } catch {
    /* Storage is optional while the app stays open. */
  }
  return null;
}
export function MaxLogin({ owner, onComplete }: { owner?: string; onComplete: () => void }) {
  const key = 'hockey.max.' + (owner ?? 'login');
  const [attempt, setAttempt] = useState(() => restore(key));
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState('');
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
      sessionStorage.removeItem(key);
    } catch {
      /* optional */
    }
    setAttempt(null);
    setBusy(false);
    setError('');
    setPin('');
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
        body: JSON.stringify({ link: !!owner }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const next = { ...result, until: Date.now() + 300000 };
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* optional */
      }
      setAttempt(next);
    } catch {
      if (active.current === controller) setError('Не удалось открыть MAX. Попробуйте ещё раз.');
    } finally {
      finish();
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
          ...(owner
            ? { pin }
            : { register: manual, timezone: detectTimezone(), ...referralAuthFields() }),
        }),
      });
      if (controller.signal.aborted) return;
      setError('');
      if (result.state === 'pending') return;
      if (result.state === 'new') {
        setNewPlayer(true);
        return;
      }
      if (result.state === 'wrong_pin') {
        setError('Проверьте код из MAX.');
        return;
      }
      reset();
      if (result.state === 'authenticated') {
        useAuthStore.getState().setSession(result.session);
        clearPendingReferralCode();
      }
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
        setError(
          e.status === 409
            ? 'MAX уже привязан к другой карьере.'
            : e.status === 403
              ? 'Вход недоступен.'
              : e.message,
        );
      } else
        setError('Нет связи с сервером. ' + (manual ? 'Попробуйте ещё раз.' : 'Повторяем запрос…'));
    } finally {
      finish();
    }
  }
  const check = useRef(exchange);
  check.current = exchange;
  useEffect(() => {
    if (!attempt || owner || newPlayer || paused) return;
    const poll = () => void check.current(attempt);
    const timer = window.setInterval(poll, 2500);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('pageshow', poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('pageshow', poll);
    };
  }, [attempt, owner, newPlayer, paused]);
  return (
    <>
      {owner ? (
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={() => void start()}
        >
          Привязать MAX
        </button>
      ) : (
        <button
          type="button"
          aria-label="Войти через MAX"
          className="icon-btn login-provider login-provider--max"
          disabled={busy}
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
      )}
      {!attempt && error && (
        <div role="alert" className="max-error">
          {error}
        </div>
      )}
      {attempt && (
        <AccessibleModal
          title={owner ? 'Привязка MAX' : 'Вход через MAX'}
          onClose={reset}
          closeBlocked={busy}
        >
          <div className="max-login">
            {newPlayer ? (
              <>
                <p>
                  К этому MAX ещё не привязана карьера. Уже играете? Войдите через Telegram или VK и
                  привяжите MAX в настройках профиля.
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
                  {owner
                    ? 'Получите код в боте «Кубок Деда Мороза» и введите его здесь.'
                    : 'В боте «Кубок Деда Мороза» сверьте номер, подтвердите вход и вернитесь в игру.'}
                </p>
                {!owner && <strong>{attempt.id.slice(0, 6)}</strong>}
                <a
                  className="btn btn--cta"
                  href={'https://max.ru/id101602099457_2_bot?start=uh_' + attempt.id}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Открыть MAX
                </a>
                {owner && (
                  <>
                    <input
                      aria-label="Код из MAX"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="Код из MAX"
                      value={pin}
                      onChange={(event) =>
                        setPin(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn--ghost"
                      disabled={pin.length !== 6 || busy}
                      onClick={() => void exchange(attempt, true)}
                    >
                      Подтвердить привязку
                    </button>
                  </>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={busy} className="btn btn--ghost" onClick={reset}>
              Отмена
            </button>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
