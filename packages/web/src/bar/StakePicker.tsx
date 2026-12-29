import { currencyStarColor, starText } from '../components/starText.js';
import { useEffect, useRef, useState } from 'react';
import { X, Star } from 'lucide-react';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { apiFetch } from '../api/apiFetch.js';
import './duel-stakes.css';

type Limit = { balance: number; limit: number; allowed: boolean };
export function useStakeLimit(enabled: boolean) {
  const [limit, setLimit] = useState<Limit | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setFailed(false);
    void apiFetch<Limit>('/bar/games/stake-limit', { cache: 'no-store' })
      .then((data) => {
        if (live) setLimit(data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [enabled, attempt]);
  return { limit, failed, refresh: () => retry((n) => n + 1) };
}

export function StakePicker({
  initial,
  mode,
  apply,
  close,
}: {
  initial: number;
  mode: 'offer' | 'counter' | 'rematch';
  apply: (stars: number) => Promise<void> | void;
  close: () => void;
}) {
  const { limit, failed, refresh } = useStakeLimit(true);
  const [amount, setAmount] = useState<string | null>(null);
  const value = amount ?? String(Math.min(initial, limit?.limit ?? initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const stars = Number(value);
  const max = limit?.limit ?? 0;
  const valid =
    (!!limit || value === '0') &&
    value !== '' &&
    Number.isSafeInteger(stars) &&
    stars >= 0 &&
    stars <= max;
  const unchanged = mode === 'counter' && stars === initial;
  async function submit() {
    if (pending.current || !valid || unchanged) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await apply(stars);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Предложение не отправлено.');
      refresh();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <AccessibleModal
      title={
        mode === 'counter' ? 'Встречная ставка' : mode === 'rematch' ? 'Реванш' : 'Ставка на игру'
      }
      cardClassName="duel-stakes"
      backdropStyle={{ zIndex: 820 }}
      closeBlocked={busy}
      onRequestClose={close}
      headerAction={
        <button className="icon-btn" disabled={busy} aria-label="Закрыть" onClick={close}>
          <X size={17} />
        </button>
      }
    >
      {mode === 'counter' && (
        <p className="modal-copy">
          {initial
            ? starText('Соперник предлагает по ' + initial + ' ★')
            : 'Соперник предлагает игру без ставки'}
        </p>
      )}
      {failed ? (
        <button className="btn btn--ghost" onClick={refresh}>
          Обновить баланс
        </button>
      ) : limit ? (
        <>
          <div className="duel-stakes__balance">
            Баланс <strong>{starText(limit.balance.toLocaleString('ru-RU') + ' ★')}</strong>
          </div>
          {max > 0 ? (
            <>
              <label className="duel-stakes__input">
                <input
                  aria-label="Моя ставка"
                  inputMode="numeric"
                  value={value}
                  disabled={busy}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    if (/^\d{0,10}$/.test(e.target.value)) setAmount(e.target.value);
                  }}
                />
                <Star
                  style={{ color: currencyStarColor }}
                  aria-hidden="true"
                  size={20}
                  fill="currentColor"
                />
              </label>
              <div className="duel-stakes__presets">
                {[5, 10, 20]
                  .filter(
                    (n, i, a) =>
                      i === 2 ||
                      Math.max(1, Math.floor((limit.balance * n) / 100)) <
                        Math.max(1, Math.floor((limit.balance * a[i + 1]!) / 100)),
                  )
                  .map((percent) => {
                    const value = Math.max(1, Math.floor((limit.balance * percent) / 100));
                    return (
                      <button
                        key={percent}
                        className="glass"
                        disabled={busy}
                        aria-pressed={stars === value}
                        onClick={() => setAmount(String(value))}
                      >
                        {percent}%<b>{starText(value + ' ★')}</b>
                      </button>
                    );
                  })}
              </div>
              <div className="duel-stakes__detail">
                {starText(
                  valid && stars > 0
                    ? 'Банк ' + 2 * stars + ' ★ · выигрыш +' + stars + ' ★'
                    : 'Максимум ' + max + ' ★',
                )}
              </div>
            </>
          ) : (
            <p className="modal-copy">
              {limit.allowed
                ? 'Для ставки нужна хотя бы одна звезда.'
                : 'Ставки доступны со статуса «Любитель».'}
            </p>
          )}
          <button
            className="btn btn--ghost"
            disabled={busy}
            aria-pressed={stars === 0}
            onClick={() => setAmount('0')}
          >
            Без ставки
          </button>
        </>
      ) : (
        <p className="modal-copy">Проверяем баланс…</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        <button
          className="btn btn--cta modal-primary"
          onClick={() => void submit()}
          disabled={!valid || busy || unchanged}
        >
          {busy
            ? 'Подождите…'
            : unchanged
              ? 'Измени сумму'
              : !valid
                ? 'Проверь сумму'
                : starText(
                    (mode === 'offer' ? 'Выбрать' : 'Предложить') +
                      (stars ? ' по ' + stars + ' ★' : ' без ставки'),
                  )}
        </button>
      </div>
    </AccessibleModal>
  );
}
