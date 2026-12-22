import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { treadmill, type GymConfig, type GymResult } from '@hockey/game-core';
export type RecordEntry = {
  at: string;
  exercise: GymConfig['exercise'];
  units: number[];
  workout: GymResult & { config?: GymConfig };
};
const date = (d: Date) => d.toISOString().slice(0, 10);
export function Calendar({
  today,
  history,
  month,
  change,
}: {
  today: string;
  history: RecordEntry[];
  month: string;
  change: (m: string) => void;
}) {
  const [filter, set] = useState('');
  const first = new Date(month + '-01T00:00Z');
  const shift = (n: number) =>
    date(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1))).slice(0, 7);
  const count = new Date(Date.parse(shift(1) + '-01') - 86400000).getUTCDate();
  const days = history.map((r) => date(new Date(Date.parse(r.at) + 10800000)));
  const next = (n: number) => {
    set('');
    change(shift(n));
  };
  return (
    <>
      <div className="gym-row">
        <button
          aria-label="Предыдущий месяц"
          disabled={month === '2000-01'}
          onClick={() => next(-1)}
        >
          <ChevronLeft />
        </button>
        <b>
          {first.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
        </b>
        <button
          aria-label="Следующий месяц"
          disabled={month >= today.slice(0, 7)}
          onClick={() => next(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="gym-calendar">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
          <span key={d}>{d}</span>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const key = month + '-' + String(i + 1).padStart(2, '0');
          return (
            <button
              key={key}
              style={i === 0 ? { gridColumn: ((first.getUTCDay() + 6) % 7) + 1 } : undefined}
              disabled={!days.includes(key)}
              aria-pressed={filter === key}
              onClick={() => set(filter === key ? '' : key)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      {!history.length && <p>В этом месяце тренировок пока нет.</p>}
      {history.map(({ at, exercise, workout: w, units }, i) =>
        filter && filter !== days[i] ? null : (
          <div className="gym-log" key={at + i}>
            <small>
              {new Date(at).toLocaleString('ru-RU', {
                timeZone: 'Europe/Moscow',
                day: 'numeric',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              МСК
            </small>
            {w.config?.exercise === 'run' && (
              <small>
                {treadmill.routines[w.config.program]?.name} · {w.config.seconds} с ·{' '}
                {w.config.pace} км/ч
              </small>
            )}
            <div className="gym-row">
              <b>
                {exercise === 'run'
                  ? 'Бег'
                  : w.config?.exercise === 'barbell'
                    ? 'Жим ' + w.config.weight + ' кг'
                    : 'Жим'}{' '}
                · {Math.floor(w.volume)} из {w.targetVolume}
                {exercise === 'run' ? ' м' : ''}
              </b>
              <span>
                +
                {Number(
                  ((units?.[exercise === 'run' ? 2 : 0] ?? 0) / 300).toFixed(2),
                ).toLocaleString('ru-RU')}{' '}
                очк.
              </span>
            </div>
          </div>
        ),
      )}
    </>
  );
}
