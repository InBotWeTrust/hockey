import { starText } from '../../components/starText.js';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BarGameId } from '@hockey/game-core';
import { apiFetch } from '../../api/apiFetch.js';
import { GAME_REQUEST_TIMEOUT_MS } from '../../api/requestTimeout.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { SectionLoading } from '../../components/SectionLoading.js';
import { gameNames } from './content.js';
import './opponent-stats.css';

type Side = { displayName: string; avatarUrl?: string | null | undefined };
type Match = { id: string; kind: 'game' | 'online' | 'maria' | 'room' };
type Props = {
  match: Match;
  game: BarGameId | 'durak';
  me: Side;
  opponent: Side;
  opponentId?: string;
  seconds: number | null;
  clockLabel: string;
  pause?:
    | { paused: boolean; change: (paused: boolean) => void; error?: string | null | undefined }
    | undefined;
};
type Stats = {
  stakes?:{played:number;won:number;lost:number};
  played: number;
  wins: number;
  opponentWins: number;
  draws: number;
  multi: number;
  recent: ('win' | 'loss' | 'draw')[];
};
const outcomes = { win: 'Победа', loss: 'Поражение', draw: 'Ничья' };

function Comparison({ stats }: { stats: Stats }) {
  if (!stats.played) return <p className="bar-vs__empty">Первая встреча</p>;
  const percent = (n: number) => Math.round((n * 100) / stats.played);
  return (
    <>
      <div className="bar-vs__summary">
        Партий · {stats.played} <span>Ничьи · {stats.draws}</span>
      </div>
      {stats.stakes&&<div className="bar-vs__stakes">
        <span>На звёзды · {stats.stakes.played}</span>
        <span>{starText(`Выиграно ${stats.stakes.won} ★ · Проиграно ${stats.stakes.lost} ★`)}</span>
        <strong data-loss={stats.stakes.won<stats.stakes.lost}>{starText(`Итого ${stats.stakes.won>stats.stakes.lost?'+':''}${stats.stakes.won-stats.stakes.lost} ★`)}</strong>
      </div>}
      <div className="bar-vs__rates">
        <b>{percent(stats.wins)}%</b>
        <span>Доля побед</span>
        <b>{percent(stats.opponentWins)}%</b>
      </div>
      <div className="bar-vs__bars" aria-hidden="true">
        {[stats.wins, stats.opponentWins].map((n, i) => (
          <div key={i}>
            <i style={{ width: percent(n) + '%' }} />
          </div>
        ))}
      </div>
      <div className="bar-vs__form">
        <span>Твои последние результаты</span>
        <div>
          {stats.recent.map((result, i) => (
            <span key={i} role="img" aria-label={outcomes[result]} data-result={result}>
              {result === 'win' ? 'В' : result === 'loss' ? 'П' : 'Н'}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

export function StatsModal({
  busy = false,
  url,
  me,
  opponent,
  title,
  close,
  seconds,
  clockLabel,
  pause,
}: Pick<Props, 'seconds' | 'clockLabel' | 'pause'> & {
  busy?: boolean;
  url: string;
  me: Side;
  opponent: Side;
  title: string;
  close: () => void;
}) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setFailed(true);
    }, GAME_REQUEST_TIMEOUT_MS);
    void apiFetch<Stats>(url, { signal: controller.signal, cache: 'no-store' })
      .then((data) => {
        if (!controller.signal.aborted) setStats(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, attempt]);
  const score = stats ? stats.wins + ':' + stats.opponentWins : '—';
  return (
    <AccessibleModal
      title="Личные встречи"
      cardClassName="bar-vs"
      closeBlocked={busy}
      onClose={close}
      headerAction={
        <button type="button" className="icon-btn" aria-label="Закрыть" disabled={busy} onClick={close}>
          <X size={18} />
        </button>
      }
    >
      <div className="bar-vs__banner">
        {[me, opponent].map((person, i) => (
          <div key={i} className="bar-vs__side">
            <UserAvatar name={person.displayName} avatarUrl={person.avatarUrl} size={60} />
            <strong>{person.displayName}</strong>
          </div>
        ))}
        <div className="bar-vs__total">
          <span>{title}</span>
          <strong data-long={score.length > 5} aria-label={'Счёт по победам ' + score}>
            {score}
          </strong>
          <span>Победы</span>
        </div>
      </div>
      {stats ? (
        <Comparison stats={stats} />
      ) : failed ? (
        <SectionLoading
          message="Не удалось загрузить статистику."
          retry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <SectionLoading message="Загружаем статистику…" />
      )}
      {pause ? (
        <div className="bar-vs__clock">
          <span>Игра на паузе</span>
          {pause.error && <span role="alert">{pause.error}</span>}
        </div>
      ) : seconds !== null ? (
        <div className="bar-vs__clock" role="timer" data-urgent={seconds <= 5}>
          <span>{clockLabel}</span>
          <strong>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </strong>
        </div>
      ) : (
        <div className="bar-vs__clock">Ждём соперника</div>
      )}
      <div className="modal-actions">
        <button type="button" className="modal-primary btn--cta" disabled={busy} onClick={close}>
          К игре
        </button>
      </div>
    </AccessibleModal>
  );
}

// This control overlays the existing avatar without moving the scoreboard or its reaction bubble.
export function OpponentStats(props: Props) {
  return (
    <StatsTrigger key={[props.match.kind, props.match.id, props.opponentId].join('/')} {...props} />
  );
}

function StatsTrigger({
  match,
  game,
  me,
  opponent,
  opponentId,
  seconds,
  clockLabel,
  pause,
}: Props) {
  const [localOpen, setLocalOpen] = useState(false);
  const opened = pause ? pause.paused : localOpen;
  const setOpened = pause ? pause.change : setLocalOpen;
  return (
    <>
      <button
        className="icon-btn bar-vs-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={'Личные встречи · ' + opponent.displayName}
        onClick={() => setOpened(true)}
      />
      {opened && (
        <StatsModal
          url={statsUrl(match, opponentId)}
          seconds={seconds}
          clockLabel={clockLabel}
          pause={pause}
          me={me}
          opponent={opponent}
          title={game === 'durak' ? 'Дурак' : gameNames[game]}
          close={() => setOpened(false)}
        />
      )}
    </>
  );
}

export function statsUrl(match: Match, opponentId?: string) {
  const params = new URLSearchParams({ source: match.kind });
  if (opponentId) params.set('opponentId', opponentId);
  return '/bar/games/stats/' + encodeURIComponent(match.id) + '?' + params;
}
