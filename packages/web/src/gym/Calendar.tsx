import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { treadmill, type GymConfig } from '@hockey/game-core';
import { GymDialog, Tiles } from './GymDialog.js';
import {
  dateKey,
  fmt,
  gainLabel,
  skillNumber,
  type State,
  type RecordEntry,
  type Totals,
} from './model.js';

const pretty = (key: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(key + 'T12:00Z')
    .toLocaleDateString('ru-RU', { ...opts, timeZone: 'Europe/Moscow' })
    .replace(' г.', '');
function summarize(list: RecordEntry[]): Totals {
  return list.reduce<Totals>(
    (t, r) => ({
      count: t.count + 1,
      levelGain: t.levelGain == null || r.levelGain == null ? null : t.levelGain + r.levelGain,
      volume: t.volume + Math.floor(r.workout.volume),
      units: t.units + (r.units?.[r.exercise === 'run' ? 2 : 0] ?? 0),
    }),
    { count: 0, volume: 0, units: 0, levelGain: 0 },
  );
}
export function Calendar({
  data,
  exercise,
  month,
  change,
}: {
  data: State;
  exercise: GymConfig['exercise'];
  month: string;
  change: (m: string) => void;
}) {
  const [day, set] = useState('');
  const first = new Date(month + '-01T00:00Z');
  const shift = (n: number) =>
    new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1))
      .toISOString()
      .slice(0, 7);
  const count = new Date(Date.parse(shift(1) + '-01') - 86400000).getUTCDate();
  const lifting = exercise === 'barbell';
  const skill = lifting ? 'Сила броска' : 'Выносливость';
  const growth = (t: Totals) =>
    t.levelGain ? '+' + skillNumber(t.levelGain) : t.count && t.levelGain == null ? '—' : '0';
  const list = data.history.filter((r) => r.exercise === exercise);
  const days = new Map<string, RecordEntry[]>();
  for (const r of list) {
    const key = dateKey(r.at);
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(r);
  }
  const selected = days.get(day);
  const show = (title: string, t: Totals) => (
    <article className="glass daily-history-summary" aria-label={title}>
      <div className="training-history-summary__header">
        <h2>{title}</h2>
      </div>
      <Tiles
        items={[
          ['Тренировки', t.count],
          [lifting ? 'Жимы' : 'Метры', fmt(t.volume)],
          [skill, growth(t)],
        ]}
      />
    </article>
  );
  const close = () => set('');
  return (
    <section id="log" className="training-history">
      {data.totals && show('За всё время', data.totals[exercise])}
      {show('За ' + pretty(month + '-01', { month: 'long' }), summarize(list))}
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
            disabled={month >= data.today.slice(0, 7)}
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
            const status = rows?.some((r) => r.workout.completed)
              ? 'completed'
              : rows
                ? 'incomplete'
                : 'neutral';
            const cls =
              'daily-calendar__day daily-calendar__day--' +
              status +
              (data.today === key ? ' today' : '');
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
                  skill +
                  ' ' +
                  growth(summarize(rows))
                }
              >
                {num}
                <span className="daily-calendar__goal-count">{growth(summarize(rows))}</span>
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
            ? 'В углу показан прирост ' +
              (lifting ? 'силы' : 'выносливости') +
              ' за день. Прочерк означает, что прирост не записан. Нажми на дату, чтобы посмотреть ' +
              (lifting ? 'жимы.' : 'забеги.')
            : 'В этом месяце тренировок нет.'}
        </div>
      </section>
      {selected && (
        <GymDialog
          title={pretty(day, { day: 'numeric', month: 'long', year: 'numeric' })}
          close={close}
          primary="К календарю"
        >
          <div className="dayTotal">
            {skill} {growth(summarize(selected))}
          </div>
          {selected.map(({ at, workout: w, levelGain }, i) => (
            <section className="entry" key={at + i}>
              <div>
                <b>
                  {new Date(at).toLocaleTimeString('ru-RU', {
                    timeZone: 'Europe/Moscow',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {w.config?.exercise === 'barbell' ? ' · ' + w.config.weight + ' кг' : ''}
                </b>
                <span className={w.completed ? 'complete' : 'partial'}>
                  {w.completed ? 'Завершена' : 'Цель не достигнута'}
                </span>
              </div>
              {w.config?.exercise === 'run' && (
                <div>
                  {treadmill.routines[w.config.program]?.name} · {w.config.seconds} с ·{' '}
                  {w.config.pace} км/ч
                </div>
              )}
              <div>
                {lifting ? 'Жимы' : 'Бег'} {Math.floor(w.volume)} из {w.targetVolume}
                {lifting ? '' : ' м'}
              </div>
              {w.local != null && (
                <div>
                  {lifting ? 'От штанги' : 'На дорожке'} +{fmt(w.local)}%
                </div>
              )}
              {levelGain != null && (
                <b>
                  {skill} {gainLabel(levelGain)}
                </b>
              )}
            </section>
          ))}
        </GymDialog>
      )}
    </section>
  );
}
