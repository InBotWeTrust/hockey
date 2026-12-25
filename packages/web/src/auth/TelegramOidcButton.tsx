import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/apiFetch.js';

type Challenge = { nonce: string; proof: string };
type Login = {
  auth: (
    options: { client_id: number; scope: string[]; nonce: string; lang: string },
    callback: (result: { id_token?: string; error?: string }) => void,
  ) => void;
  close: () => void;
};
type Props = {
  clientId: string;
  attemptId?: string;
  onAuth: (payload: { idToken: string; proof: string }) => void;
  disabled?: boolean;
  icon?: boolean;
};

let sdk: Promise<Login> | undefined;
function loadSdk() {
  if (sdk) return sdk;
  sdk = new Promise<Login>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      sdk = undefined;
      reject(new Error('Telegram Login unavailable'));
    };
    const timer = window.setTimeout(fail, 10000);
    script.async = true;
    script.src = 'https://oauth.telegram.org/js/telegram-login.js?6';
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      const login = (window as Window & { Telegram?: { Login?: Login } }).Telegram?.Login;
      if (!login?.auth) return fail();
      resolve(login);
    };
    document.head.appendChild(script);
  });
  return sdk;
}

export function TelegramOidcButton({ clientId, attemptId, onAuth, disabled, icon }: Props) {
  const [ready, setReady] = useState<{ login: Login; challenge: Challenge } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const active = useRef<Challenge | null>(null);
  const timer = useRef<number>();
  const renew = () => setRevision((value) => value + 1);

  useEffect(() => {
    setBusy(false);
    if (disabled) return;
    let alive = true;
    let refresh: number | undefined;
    setReady(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    Promise.all([
      loadSdk(),
      apiFetch<Challenge>('/auth/telegram/oidc/challenge', {
        method: 'POST',
        body: JSON.stringify({ attemptId }),
        signal: controller.signal,
      }),
    ])
      .then(([login, challenge]) => {
        if (!alive) return;
        setReady({ login, challenge });
        refresh = window.setTimeout(() => {
          if (!active.current) renew();
        }, 5 * 60_000);
      })
      .catch(() => {
        if (alive) setError('Не удалось загрузить вход через Telegram.');
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      alive = false;
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(refresh);
      window.clearTimeout(timer.current);
      active.current = null;
    };
  }, [clientId, attemptId, revision, disabled]);

  const open = () => {
    if (!ready || active.current || disabled) return;
    const { login, challenge } = ready;
    active.current = challenge;
    setBusy(true);
    setError('');
    const complete = (result: { id_token?: string; error?: string }) => {
      if (active.current !== challenge) return;
      active.current = null;
      window.clearTimeout(timer.current);
      setBusy(false);
      setReady(null);
      if (result.id_token && !result.error) {
        onAuth({ idToken: result.id_token, proof: challenge.proof });
        return;
      } else if (result.error !== 'popup_closed')
        setError('Не удалось войти. Разрешите всплывающие окна и попробуйте ещё раз.');
      renew();
    };
    timer.current = window.setTimeout(() => {
      login.close?.();
      complete({ error: 'timeout' });
    }, 120000);
    try {
      login.auth(
        {
          client_id: Number(clientId),
          scope: ['profile', 'write'],
          lang: 'ru',
          nonce: challenge.nonce,
        },
        complete,
      );
    } catch {
      complete({ error: 'unavailable' });
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label="Войти через Telegram"
        disabled={disabled || busy || !ready}
        className={icon ? 'icon-btn login-provider' : 'btn login-screen__auth-button'}
        style={
          icon ? undefined : { background: '#229ed9', color: '#fff', justifyContent: 'center' }
        }
        onClick={open}
      >
        {icon ? (
          <img src="/icons/telegram-community-v2.png" alt="" />
        ) : busy ? (
          'Подтвердите вход'
        ) : !ready && !error ? (
          'Загрузка…'
        ) : (
          'Войти через Telegram'
        )}
      </button>
      {busy && (
        <div className="telegram-oidc-error">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              active.current = null;
              ready?.login.close?.();
              setReady(null);
              setBusy(false);
              renew();
            }}
          >
            Отменить вход
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="telegram-oidc-error">
          {error}
          {!ready && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setError('');
                renew();
              }}
            >
              Повторить
            </button>
          )}
        </div>
      )}
    </>
  );
}
