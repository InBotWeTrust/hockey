import { starText } from '../components/starText.js';
import { useState, type ReactNode } from 'react';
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
  lost,
  userId,
  kind,
  stars,
}: {
  lost: boolean;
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
          {lost ? 'Предложить реванш' : 'Предложить ещё раз'}
        </button>
      )}
      {open && (
        <StakePicker
          mode={lost ? 'rematch' : 'repeat'}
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
  renderToast,
  inGamePanel = false,
}: {
  id: string;
  cards: boolean;
  stars: number;
  busy: boolean;
  answer: (action: 'accept' | 'decline') => void;
  done?: () => void;
  renderToast?: (actions: ReactNode, detail?: ReactNode) => ReactNode;
  inGamePanel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const { limit, failed, refresh } = useStakeLimit(!!stars);
  const balanceVisible = !!renderToast && stars > 0;
  const over = limit && limit.limit < stars;
  const detail =
    balanceVisible &&
    (failed ? (
      <button className="btn btn--ghost" onClick={refresh}>
        Обновить баланс
      </button>
    ) : limit ? (
      starText(`Баланс: ${limit.balance.toLocaleString('ru-RU')} ★`)
    ) : (
      'Баланс: …'
    ));
  const offer = over && limit.limit > 0;
  const actions = sent ? (
    <small role="status">Встречное предложение отправлено</small>
  ) : (
    <div className="duel-answer">
      {!balanceVisible && !inGamePanel && over && (
        <small>{starText(`Ставка ${stars} ★`)}</small>
      )}
      <div className="duel-answer__actions">
        <button
          className={renderToast ? 'btn stake-toast-offer' : 'btn btn--ghost'}
          disabled={busy}
          onClick={() => setOpen(true)}
        >
          {offer
            ? starText('Предложить ' + limit.limit + ' ★')
            : inGamePanel
              ? 'Изменить'
              : 'Изменить ставку'}
        </button>
        <button
          className={renderToast ? 'btn stake-toast-decline' : 'btn btn--ghost'}
          disabled={busy}
          onClick={() => answer('decline')}
        >
          Отклонить
        </button>
      </div>
      {!over && (
        <button
          className={renderToast ? 'btn stake-toast-accept' : 'btn btn--cta'}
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
  return renderToast ? renderToast(actions, detail) : actions;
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
  if (won) return <strong className="duel-reward">{starText('+' + stars + ' ★')}</strong>;
  return (
    <p className="duel-stakes-outcome" data-loss={won === false}>
      {won === null ? 'Ставка возвращена' : starText('−' + stars + ' ★')}
    </p>
  );
}
