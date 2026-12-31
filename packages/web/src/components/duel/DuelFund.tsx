import { useState } from 'react';
import { ChevronRight, CircleDollarSign, Star, Ticket, TrendingUp, Trophy, X } from 'lucide-react';
import type { AmateurDuelRatingResponse, FundReward } from '../../api/amateurDuel.js';
import { AccessibleModal } from '../AccessibleModal.js';
import { SegmentedTabs } from '../SegmentedTabs.js';
import './duelFund.css';

const currencies = [
  ['coins', 'Монеты', CircleDollarSign, 'coin'],
  ['stars', 'Звёзды', Star, 'star'],
  ['tokens', 'Жетоны', Ticket, 'token'],
  ['experience', 'Опыт', TrendingUp, 'experience'],
] as const;
function Amount({ value }: { value: FundReward }) {
  return (
    <span className="df-money">
      {currencies.map(([key, title, Icon, color]) =>
        value[key] > 0 ? (
          <span
            key={key}
            aria-label={title + ' ' + value[key]}
            style={{ color: 'var(--reward-' + color + ')' }}
          >
            <Icon size={15} fill={key === 'stars' ? 'currentColor' : 'none'} />
            {value[key].toLocaleString('ru-RU')}
          </span>
        ) : null,
      )}
      {Object.values(value).every((n) => !n) && '—'}
    </span>
  );
}

export function DuelFund({
  data,
  labels,
}: {
  data: AmateurDuelRatingResponse;
  labels: { id: string; label: string }[];
}) {
  const [view, setView] = useState<'now' | 'max' | 'mine' | null>(null);
  const { fund: f, me_rank: rank, rating } = data;
  if (!f) return null;
  const close = () => setView(null);
  const ratio = Math.min(1, f.matches / f.target);
  const mine = rank ? f.awards[rank - 1]?.current : null;
  const target = rank ? Math.min(rank - 1, f.awards.length) : 0;
  const gap =
    rank && target ? (rating[target - 1]?.points ?? 0) - (rating[rank - 1]?.points ?? 0) : null;
  const amounts = view === 'max' ? f.maxima : f.awards.map((a) => a.current);
  const name = (key: string) => labels.find((l) => l.id === key)?.label;
  return (
    <>
      <button
        className="df-prize"
        type="button"
        aria-label="Награды по местам"
        onClick={() => setView(f.enabled ? 'now' : 'mine')}
      >
        <span className="df-top">
          <Trophy size={17} />
          <b>Награды по местам</b>
          <span>{f.enabled ? Math.floor(ratio * 100) + '%' : 'Выключены'}</span>
          <ChevronRight size={17} />
        </span>
        {f.enabled && (
          <>
            <span className="df-track">
              <i style={{ width: 100 * ratio + '%' }} />
            </span>
            <span className="df-desc">
              {ratio === 1
                ? 'Фонд набран · ' + f.matches + ' дуэлей'
                : (data.scope === 'overall' ? 'В лиге' : 'В формате') +
                  ' · ' +
                  f.matches +
                  ' из ' +
                  f.target +
                  ' дуэлей'}
            </span>
          </>
        )}
        <span className="df-line df-current">
          <b>{rank ? (f.closed ? 'Итог · ' : 'Сейчас ') + rank + '-е место' : 'Вне зачёта'}</b>
          {mine ? <Amount value={mine} /> : <span>Вне призов</span>}
        </span>
        {f.enabled && !f.closed && gap !== null && (
          <span className="df-line df-next">
            {gap
              ? 'До равенства с ' + target + '-м местом · ' + gap + ' очк.'
              : 'С ' + target + '-м местом поровну очков'}
          </span>
        )}
      </button>
      {view && (
        <AccessibleModal
          title={'Награды · ' + name(data.scope ?? 'overall')}
          onRequestClose={close}
          cardClassName="duel-rating-info-modal df-modal"
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={close}>
              <X size={17} />
            </button>
          }
        >
          <SegmentedTabs
            ariaLabel="Просмотр наград"
            activeTab={view}
            items={[
              { id: 'now', label: f.closed ? 'Итоги' : 'Сейчас' },
              { id: 'max', label: 'Максимум' },
              { id: 'mine', label: 'Мои призы' },
            ]}
            onChange={setView}
          />
          <div key={view} className="df-scroll">
            {view === 'mine' ? (
              <>
                <p>{f.closed ? 'Начислено за месяц' : 'Прогноз по текущим местам'}</p>
                {f.personal.map((r) => (
                  <div key={r.scope} className="df-line">
                    <span>
                      {name(r.scope)} · {r.place}-е
                    </span>
                    <Amount value={r.value} />
                  </div>
                ))}
                <div className="df-line df-sum">
                  <b>Всего</b>
                  <Amount value={f.total} />
                </div>
              </>
            ) : !f.enabled ? (
              <p>В этом зачёте награды выключены.</p>
            ) : (
              <>
                <p>
                  {view === 'max'
                    ? 'Полный фонд за ' +
                      f.target +
                      ' дуэлей. ' +
                      (data.scope === 'overall' ? 'Все 50 мест доступны от 250 участников.' : '')
                    : f.closed
                      ? 'Итоговые суммы за месяц.'
                      : 'Если месяц завершится сейчас. Места ещё могут измениться.'}
                </p>
                <div className="df-line df-key">
                  <span>Место</span>
                  <span>Награда</span>
                </div>
                {amounts.map((v, i) => (
                  <div key={i} className={'df-line df-award' + (rank === i + 1 ? ' df-self' : '')}>
                    <span>
                      {i + 1}
                      {rank === i + 1 ? ' · Вы' : ''}
                    </span>
                    <Amount value={v} />
                  </div>
                ))}
                {!amounts.length && <p>Пока нет зачтённых матчей.</p>}
              </>
            )}
            <div className="df-legend">
              {currencies.map(([key, title, Icon, color]) => (
                <span key={key}>
                  <Icon size={14} color={'var(--reward-' + color + ')'} />
                  {title}
                </span>
              ))}
            </div>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
