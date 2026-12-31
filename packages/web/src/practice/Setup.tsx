import { formatRussianCount } from '../lib/russianPlural';
import { ConeExample } from './Cone';
import { DefenseExample } from './DefenseActors';
import { formatMs } from '../game/formatTime';
import { fullReward } from './rewards';
import { type Plan, type Settings } from './drills';

function Stopwatch() {
  return (
    <svg viewBox="0 0 48 48" width="100%" aria-hidden="true">
      <g transform="rotate(12 24 27)">
        <path d="M24 5v7m10 3 5-6" stroke="#273344" strokeWidth="5" />
        <rect x="17" y="1" width="14" height="6" rx="2" fill="#24344a" />
        <path d="M19 3h10" stroke="#8495ae" strokeWidth="1.5" />
        <path d="m36 6 6 5" stroke="#e64329" strokeWidth="5" strokeLinecap="round" />
        <circle cx="24" cy="27" r="19.5" fill="#19273b" />
        <circle cx="24" cy="26" r="17" fill="#f3f8ff" stroke="#92abc5" strokeWidth="2" />
        <path d="M24 26V11a15 15 0 0 1 13 22Z" fill="#afdafc" />
        <circle
          cx="24"
          cy="26"
          r="13.75"
          fill="none"
          stroke="#31435d"
          strokeWidth="3"
          strokeDasharray="2 5.2"
        />
        <path d="m21 30 10-13" stroke="#e13826" strokeWidth="3" strokeLinecap="round" />
        <circle cx="24" cy="26" r="3" fill="#17283c" />
      </g>
    </svg>
  );
}

function taskTitle(plan: Plan) {
  switch (plan.skill) {
    case 'speed':
      return plan.chase ? 'Сбей фишки' : 'Вратарский слалом';
    case 'defense':
      return 'Последний рубеж';
    case 'endurance':
      return 'Финишный рывок';
  }
}
const controls = {
  exercise: ['Упражнение', ['Фишки', 'Слалом']],
  route: ['Трасса', ['Змейка', 'Восьмёрка', 'Случайная']],
  gap: ['Ширина прохода', ['Широкая', 'Средняя', 'Узкая']],
  puck: ['Скорость шайбы', ['Низкая', 'Средняя', 'Высокая']],
  laps: ['Круги', [1, 2, 3]],
  shooters: ['Бросающие', [2, 3, 4, 5]],
  seconds: ['Время, сек', [15, 30, 45]],
  intensity: ['Темп тренера', ['Низкий', 'Средний', 'Высокий']],
} as const;
const fields = {
  speed: ['exercise', 'route', 'gap', 'laps'],
  chase: ['exercise', 'seconds'],
  defense: ['shooters', 'puck'],
  endurance: ['intensity'],
} as const;

function countControl(plan: Plan) {
  if (plan.load)
    return {
      key: 'cones',
      label: 'Количество фишек',
      min: 1,
      max: plan.load.max,
      step: 1,
      value: plan.target,
    } as const;
  if (plan.skill === 'defense')
    return {
      key: 'shots',
      label: 'Броски',
      min: 10,
      max: 30,
      step: 1,
      value: plan.count,
    } as const;
  if (plan.skill === 'endurance')
    return {
      key: 'seconds',
      label: 'Длительность',
      min: 30,
      max: 360,
      step: 30,
      value: plan.duration / 1000,
    } as const;
  return null;
}

// Use the same rounded rewards as the final result, including partial attempts.
function resultsToLimit(plan: Plan, units: number) {
  let low = 1;
  let high = plan.target;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (fullReward(plan, 0, mid) >= units) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function Setup({
  dailyLimit,
  plan,
  settings,
  change,
}: {
  dailyLimit?: number;
  plan: Plan;
  settings: Settings;
  change: (settings: Settings) => void;
}) {
  const { skill, load, limit } = plan;
  const count = countControl(plan);
  const capacity = limit?.capacity ?? plan.target;
  const short = capacity < plan.target * 0.9;
  const margin = (limit?.level ?? 0) - (limit?.required ?? 0);
  const rating = limit?.series?.difficulty;
  const state =
    skill === 'speed'
      ? short
        ? 'short'
        : (load ? capacity < plan.target * 1.15 : margin < 15)
          ? 'close'
          : 'spare'
      : rating
        ? rating === 'Лёгкая'
          ? 'spare'
          : rating === 'Средняя'
            ? 'close'
            : 'short'
        : margin > 15
          ? 'spare'
          : margin > -15
            ? 'close'
            : 'short';
  const status = { short: 'Может не хватить сил', close: 'На пределе', spare: 'Есть запас сил' }[
    state
  ];
  const badge = (
    <strong id="loadStatus" aria-live="polite" data-capacity={state}>
      {status}
    </strong>
  );
  const needed = dailyLimit ? resultsToLimit(plan, dailyLimit) : null;
  const detail = load
    ? ''
    : skill === 'speed'
      ? 'Цель — пройти ' + plan.target + ' ворот за ' + (limit?.slalomMs ?? 0) / 1000 + ' с.'
      : 'Цель — ' +
        formatRussianCount(plan.target, 'сейв', 'сейва', 'сейвов') +
        (skill === 'defense' ? ' из ' + plan.count + '.' : ' за ' + formatMs(plan.duration) + '.');
  const hint = !needed
    ? detail
    : skill === 'speed' && !load
      ? `${plan.target} ворот за ${(limit?.slalomMs ?? 0) / 1000} с. До лимита — ${needed}.`
      : 'До дневного лимита — ' +
        (load
          ? formatRussianCount(needed, 'фишка', 'фишки', 'фишек')
          : formatRussianCount(needed, 'сейв', 'сейва', 'сейвов')) +
        '.';
  const display = (value: number) => (count?.key === 'seconds' ? formatMs(value * 1000) : value);
  return (
    <section className="ice-setup" aria-label="Упражнения вратаря">
      <div className="training-setup-content">
        <div className="ice-task">
          <div className="ice-example" aria-hidden="true">
            {skill === 'defense' ? (
              <DefenseExample />
            ) : skill === 'endurance' ? (
              <Stopwatch />
            ) : (
              <ConeExample single={plan.chase} />
            )}
          </div>
          <strong>{taskTitle(plan)}</strong>
        </div>
        {fields[plan.chase ? 'chase' : skill].map((key) => {
          const [label, values] = controls[key];
          return (
            <div
              className="ice-setting"
              key={key}
              data-compact={key === 'gap' || key === 'laps' ? true : undefined}
            >
              <span>{label}</span>
              <div role="group" aria-label={label} className="segmented-tabs">
                {values.map((text, i) => {
                  const value = typeof text === 'number' ? text : i;
                  const picked = settings[key] === value;
                  return (
                    <button
                      type="button"
                      key={text}
                      aria-pressed={picked}
                      className={
                        'segmented-tabs__item' + (picked ? ' segmented-tabs__item--active' : '')
                      }
                      onClick={() =>
                        change({
                          ...settings,
                          cones: load?.target ?? settings.cones,
                          [key]: value,
                        })
                      }
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {count && (
          <div className="paceControl">
            <label htmlFor="drill-count">
              {count.label} <strong>{display(count.value)}</strong>
            </label>
            <div className="paceTrack">
              <input
                key={count.key}
                id="drill-count"
                aria-label={count.label}
                aria-describedby={detail || needed ? 'loadStatus capacityDetail' : 'loadStatus'}
                aria-valuetext={count.key === 'seconds' ? formatMs(count.value * 1000) : undefined}
                type="range"
                min={count.min}
                max={count.max}
                step={count.step}
                value={count.value}
                onChange={(e) =>
                  change({ ...settings, [count.key]: e.currentTarget.valueAsNumber })
                }
              />
            </div>
            <div className="paceScale">
              <span>{display(count.min)}</span>
              {badge}
              <span>{display(count.max)}</span>
            </div>
          </div>
        )}
        {!count && <div className="paceScale slalom-status">{badge}</div>}
        {hint && (
          <div id="capacityDetail" className="explain" aria-live="polite">
            {hint}
          </div>
        )}
      </div>
    </section>
  );
}
