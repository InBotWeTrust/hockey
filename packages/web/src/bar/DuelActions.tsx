import { starText } from '../components/starText.js';
import { useState } from 'react';
import type { BarGameId, DuelView } from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch.js';
import { useGameInvites } from './games/gameInviteStore.js';
import { useCardInvites } from './cards/cardInvites.js';
import { gameApi } from './games/api.js';
import { invite } from './cards/onlineApi.js';
import { StakePicker, useStakeLimit } from './StakePicker.js';
import { queryClient } from '../app/queryClient.js';
import { chatKeys } from '../lib/queryKeys.js';

export function StakeChoice({ stars, change }: { stars: number; change: (n: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="glass duel-stakes-choice" onClick={() => setOpen(true)}>
        Ставка <b>{stars ? starText(stars + ' ★') : 'Без ставки'} ›</b>
      </button>
      {open && (
        <StakePicker mode="offer" initial={stars} apply={change} close={() => setOpen(false)} />
      )}
    </>
  );
}

export function Rematch({
  userId,
  kind,
  stars,
}: {
  userId: string;
  kind: BarGameId | 'cards';
  stars: number;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <>
      {sent ? (
        <small role="status">Вызов отправлен в чат</small>
      ) : (
        <button type="button" className="btn btn--ghost duel-rematch" onClick={() => setOpen(true)}>
          Предложить реванш
        </button>
      )}
      {open && (
        <StakePicker
          mode="rematch"
          initial={stars}
          close={() => setOpen(false)}
          apply={async (amount) => {
            if (kind === 'cards') await invite(userId, amount);
            else await gameApi.invite(kind, userId, amount);
            setSent(true);
            void queryClient.invalidateQueries({ queryKey: chatKeys.all });
          }}
        />
      )}
    </>
  );
}

export function StakeAnswer({
  id,
  cards,
  stars,
  busy,
  answer,
  done,
  showBalance = false,
  inGamePanel = false,
}: {
  id: string;
  cards: boolean;
  stars: number;
  busy: boolean;
  answer: (action: 'accept' | 'decline') => void;
  done?: () => void;
  showBalance?: boolean;
  inGamePanel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const { limit, failed, refresh } = useStakeLimit(!!stars);
  const balanceVisible = showBalance && stars > 0;
  const over = limit && limit.limit < stars;
  if (sent) return <small role="status">Встречное предложение отправлено</small>;
  return (
    <div className="duel-answer">
      {balanceVisible &&
        (failed ? (
          <button className="btn btn--ghost" onClick={refresh}>
            Обновить баланс
          </button>
        ) : (
          <small>
            {limit ? starText(`Баланс: ${limit.balance.toLocaleString('ru-RU')} ★`) : 'Баланс: …'}
          </small>
        ))}
      {!balanceVisible && over && (
        <small>
          {!inGamePanel && <>{starText(`Ставка ${stars} ★`)} · </>}
          {starText(`Твой максимум — ${limit.limit} ★`)}
        </small>
      )}
      <div className="duel-answer__actions">
        <button className="btn btn--ghost" disabled={busy} onClick={() => setOpen(true)}>
          {over && limit.limit
            ? starText('Предложить ' + limit.limit + ' ★')
            : inGamePanel
              ? 'Изменить'
              : 'Изменить ставку'}
        </button>
        <button className="btn btn--ghost" disabled={busy} onClick={() => answer('decline')}>
          Отклонить
        </button>
      </div>
      {!over && (
        <button
          className="btn btn--cta"
          disabled={busy || (balanceVisible && !limit)}
          onClick={() => answer('accept')}
        >
          {stars ? starText('Принять за ' + stars + ' ★') : 'Принять'}
        </button>
      )}
      {open && (
        <StakePicker
          mode="counter"
          initial={stars}
          close={() => setOpen(false)}
          apply={async (amount) => {
            await apiFetch('/bar/games/invites/' + encodeURIComponent(id) + '/counter', {
              method: 'POST',
              body: JSON.stringify({ cards, stars: amount }),
            });
            const owner = useGameInvites.getState().owner;
            if (cards) useCardInvites.getState().remove(id);
            else if (owner) useGameInvites.getState().remove(owner, id);
            setSent(true);
            done?.();
            void queryClient.invalidateQueries({ queryKey: chatKeys.all });
          }}
        />
      )}
    </div>
  );
}

export function duelNotice(d?: DuelView) {
  if (!d?.stars) return null;
  if (d.cancelled) return 'Лимит изменился. Списаний нет.';
  if (d.reconnectMs !== undefined)
    return 'Ждём возвращения · ' + Math.ceil(d.reconnectMs / 1000) + ' с';
  return null;
}
export function DuelOutcome({ stars, won }: { stars: number; won: boolean | null }) {
  if (!stars) return null;
  return (
    <p className="duel-stakes-outcome" data-loss={won === false}>
      {won === null ? 'Ставка возвращена' : starText((won ? '+' : '−') + stars + ' ★')}
    </p>
  );
}
