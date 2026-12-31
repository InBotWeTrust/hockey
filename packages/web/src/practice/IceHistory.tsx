import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { GymDialog, Tiles } from '../gym/GymDialog';
import { dateKey, gainLabel } from '../gym/model';
import { OpenGains } from '../screens/TrainingReward';
export type HistoryRow = {
  at: string;
  title: string;
  details: string;
  gain?: number;
  shots?: number;
  levels?: number[];
  complete: boolean;
};
const pretty = (key: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(key + 'T12:00Z')
    .toLocaleDateString('ru-RU', { ...opts, timeZone: 'Europe/Moscow' })
    .replace(' г.', '');

const shots = (rows: HistoryRow[]) => rows.reduce((s, r) => s + (r.shots ?? 0), 0);
export function IceHistory({ history, open = false }: { history: HistoryRow[]; open?: boolean }) {
  const today = dateKey(new Date().toISOString());
  const [month, change] = useState(today.slice(0, 7));
  const [day, set] = useState('');
  const first = new Date(month + '-01T00:00Z');
  const shift = (n: number) =>
    new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1))
      .toISOString()
      .slice(0, 7);
  const count = new Date(Date.parse(shift(1) + '-01') - 86400000).getUTCDate();

  const days = new Map<string, HistoryRow[]>();
  const list = history.filter((row) => dateKey(row.at).startsWith(month));
  for (const row of list) {
    const key = dateKey(row.at);
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  const selected = days.get(day);
  const show = (title: string, rows: HistoryRow[]) => (
    <article className="glass daily-history-summary" aria-label={title}>
      <div className="training-history-summary__header">
        <h2>{title}</h2>
      </div>
      <Tiles
        items={[
          [open ? 'Тренировки' : 'Подходы', rows.length],
          ['Выполнено', rows.filter((r) => r.complete).length],
          open ? ['Броски', shots(rows)] : ['Частично', rows.filter((r) => !r.complete).length],
        ]}
      />
    </article>
  );
  return (
    <section id="log" className="training-history">
      {show('За всё время', history)}
      {show('За ' + pretty(month + '-01', { month: 'long' }), list)}
      <section className="glass daily-calendar" aria-label="Календарь тренировок">
        <div className="daily-calendar__header">
          <button
            className="icon-btn daily-calendar__nav"
            aria-label="Предыдущий месяц"
            data-step="-1"
            disabled={month === '2000-01'}
            onClick={() => change(shift(-1))}
          >
            <ChevronRight size={18} />
          </button>
          <h2 className="daily-calendar__month">
            {pretty(month + '-01', { month: 'long', year: 'numeric' })}
          </h2>
          <button
            className="icon-btn daily-calendar__nav"
            aria-label="Следующий месяц"
            disabled={month >= today.slice(0, 7)}
            onClick={() => change(shift(1))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="daily-calendar__weekdays">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="daily-calendar__grid">
          {Array.from({ length: (first.getUTCDay() + 6) % 7 }, (_, i) => (
            <span className="daily-calendar__empty" key={i} />
          ))}
          {Array.from({ length: count }, (_, i) => {
            const key = month + '-' + String(i + 1).padStart(2, '0'),
              rows = days.get(key);
            const status = rows?.some((r) => r.complete)
              ? 'completed'
              : rows
                ? 'incomplete'
                : 'neutral';
            const cls =
              'daily-calendar__day daily-calendar__day--' +
              status +
              (today === key ? ' today' : '');
            const num = <span className="daily-calendar__day-number">{i + 1}</span>;
            return rows ? (
              <button
                key={key}
                className={cls}
                data-date={key}
                onClick={() => set(key)}
                aria-label={
                  pretty(key, { day: 'numeric', month: 'long' }) +
                  ', ' +
                  (open ? 'Броски ' + shots(rows) : 'Подходы ' + rows.length)
                }
              >
                {num}
                <span className="daily-calendar__goal-count">
                  {open ? shots(rows) : rows.length}
                </span>
              </button>
            ) : (
              <span key={key} className={cls}>
                {num}
              </span>
            );
          })}
        </div>
        <div className="daily-calendar__legend">
          <span>
            <i className="daily-calendar__dot daily-calendar__dot--completed" />
            Завершена
          </span>
          <span>
            <i className="daily-calendar__dot daily-calendar__dot--incomplete" />
            Начата
          </span>
        </div>

        <div className="explain">
          {list.length
            ? open
              ? 'Нажми на дату, чтобы посмотреть итоги дня.'
              : 'Нажми на дату, чтобы посмотреть подходы.'
            : open
              ? 'Бросков пока нет.'
              : 'Пока нет завершённых подходов.'}
        </div>
      </section>
      {selected && (
        <GymDialog
          title={pretty(day, { day: 'numeric', month: 'long', year: 'numeric' })}
          close={() => set('')}
          primary="К календарю"
        >
          {selected.map((row) => (
            <section className="entry" key={row.at}>
              <div>
                <b>{row.title}</b>
                <span className={row.complete ? 'complete' : 'partial'}>
                  {row.complete ? 'Выполнено' : 'Частично'}
                </span>
              </div>
              <div>{row.details}</div>
              {row.gain !== undefined && <b>{gainLabel(row.gain)}</b>}
              <OpenGains levels={row.levels} />
            </section>
          ))}
        </GymDialog>
      )}
    </section>
  );
}
