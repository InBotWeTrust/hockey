import { useState, useEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  amateurSkillLevel,
  treadmill,
  type GymConfig,
  type RunConfig,
  type PressConfig,
} from '@hockey/game-core';
import { drawPreview, plates } from './press.js';
import { fmt, progress, points, forecast, type State } from './model.js';
import { GymDialog, Pair } from './GymDialog.js';

function Countdown({ today }: { today: string }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const ms = Math.max(0, Date.parse(today + 'T21:00:00Z') - now);
  return (
    <strong id="recovery" role="timer">
      {new Date(ms).toISOString().slice(11, 19)}
    </strong>
  );
}
function Meter({ value, form = false, label }: { value: number; form?: boolean; label?: string }) {
  const t = value / 100;
  return (
    <span
      className="conditionTrack"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Number(value.toFixed(2))}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span
        id={form ? 'formFill' : undefined}
        style={{
          width: value + '%',
          backgroundColor: form ? undefined : `hsl(${48 * (1 - t)} 92% ${51 - 23 * t ** 3}%)`,
        }}
      />
    </span>
  );
}
function Preview({ weight }: { weight: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => drawPreview(ref.current!, weight), [weight]);
  return (
    <div className="rack">
      <canvas id="preview" ref={ref} width={1200} height={336} aria-hidden="true" />
    </div>
  );
}
function Filter({
  disabled,
  caption,
  id,
  items,
  choose,
  value,
}: {
  disabled: boolean;
  caption: string;
  id: string;
  items: string[];
  choose: (i: number) => void;
  value: number;
}) {
  return (
    <div
      className="segmented-tabs weekly-challenge-filters"
      id={id}
      role="group"
      aria-label={caption}
    >
      {items.map((name, i) => (
        <button
          type="button"
          className={
            'segmented-tabs__item weekly-challenge-filter' +
            (i === value ? ' segmented-tabs__item--active' : '')
          }
          disabled={disabled}
          key={name}
          onClick={() => choose(i)}
          aria-pressed={i === value}
        >
          {name === 'Затяжной подъём' ? 'Затяжной\nподъём' : name}
        </button>
      ))}
    </div>
  );
}
const durations = [15, 30, 45, 60];
export function Setup({
  data,
  config,
  setPress,
  setRun,
  play,
  busy,
  error,
}: {
  data: State;
  config: GymConfig;
  setPress: (c: PressConfig) => void;
  setRun: (c: RunConfig) => void;
  play: () => void;
  busy: boolean;
  error: string;
}) {
  const [details, show] = useState<'form' | 'fatigue'>();
  const {
    lifting,
    skill,
    form,
    condition,
    effective,
    athlete,
    capacity,
    plan,
    reward,
    units,
    cost,
    boost,
  } = forecast(data, config);
  const { local, fatigue } = athlete;
  const { level, earned, total, left } = progress(units);
  const ready = local < 90;
  const label = lifting ? 'Усталость от штанги за сегодня' : 'Усталость на дорожке за сегодня';
  const capacityState =
    capacity < plan.target ? 'short' : capacity < plan.target * 1.15 ? 'close' : 'spare';
  const slider = lifting ? 'repGoal' : 'runPace';
  const projection = (before: number, gain: number) =>
    fmt(before) + '% → ' + fmt(Math.min(100, before + gain)) + '%';
  const support = condition
    ? Math.min(
        10,
        condition.form.recentSupport.slice(-6).reduce((a, b) => a + b, 0) +
          Math.min(10, condition.workoutQuality * 5),
      )
    : 0;
  const close = () => show(undefined);
  return (
    <>
      <h2 className="section-label runTitle" id="statsTitle">
        Показатели
      </h2>
      <section
        className="mode-info-card training-info-card"
        id={lifting ? 'info' : 'runnerInfo'}
        aria-labelledby="statsTitle"
      >
        <div className="heroGoal">
          <img src={lifting ? '/gym/bar-club.webp' : '/gym/run-club.webp'} alt="" />
          <div className="enduranceSummary">
            <div className="goalTitle">
              <b>{skill} в игре</b>
              <strong id="powerStat">{fmt(effective)}</strong>
            </div>
            <div>
              {level === 100 ? (
                <div className="caption">Максимальный уровень</div>
              ) : (
                <>
                  <div className="meter">
                    <div
                      className="track"
                      role="progressbar"
                      aria-label="Очки до следующего уровня"
                      aria-valuenow={earned}
                      aria-valuemax={total}
                    >
                      <div style={{ width: (100 * earned) / total + '%' }} />
                    </div>
                    <span>
                      {fmt(earned)} из {fmt(total)} {total === 1 ? 'очка' : 'очков'}
                    </span>
                  </div>
                  <div className="caption">До следующего уровня {points(left)}</div>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="conditionRows">
          <button
            className="conditionRow"
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => show('form')}
          >
            <span>Спортивная форма</span>
            <Meter value={form} form label="Спортивная форма" />
            <strong>{fmt(form)}%</strong>
            <span>
              <ChevronRight />
            </span>
          </button>
          <button
            className="conditionRow"
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => show('fatigue')}
          >
            <span>Усталость</span>
            <Meter value={fatigue} label="Общая усталость" />
            <strong>{fmt(fatigue)}%</strong>
            <span>
              <ChevronRight />
            </span>
          </button>
        </div>
        <section className="fatigueGroup" aria-labelledby="fatigueTitle">
          <div className="goalTitle">
            <h2 id="fatigueTitle">{label}</h2>
            <strong>{fmt(local)}%</strong>
          </div>
          <div id={lifting ? 'barMeter' : 'runningMeter'}>
            <Meter value={local} label={label} />
          </div>
          {local > 0 && (
            <div className="recoveryRow" id="recoveryRow">
              <span>Обнулится через</span>
              <Countdown today={data.today} />
            </div>
          )}
        </section>
      </section>
      <div className="training-settings" id={lifting ? 'setup' : 'runnerSetup'}>
        <h2 className="section-label runTitle">Настройки тренировки</h2>
        <section className="mode-setup-card training-config-card">
          {config.exercise === 'barbell' ? (
            <>
              <Preview weight={config.weight} />
              <div id="weightSelector">
                <button
                  className="icon-btn"
                  aria-label="Уменьшить вес на 5 кг"
                  disabled={busy || config.weight <= 40}
                  onClick={() => setPress({ ...config, weight: config.weight - 5 })}
                >
                  −
                </button>
                <div>
                  <strong>{config.weight} кг</strong>
                  <small>На сторону · {plates(config.weight).map(fmt).join(' + ')} кг</small>
                </div>
                <button
                  className="icon-btn"
                  aria-label="Увеличить вес на 5 кг"
                  disabled={busy || config.weight >= 120}
                  onClick={() => setPress({ ...config, weight: config.weight + 5 })}
                >
                  +
                </button>
              </div>
            </>
          ) : (
            <>
              <Filter
                disabled={busy}
                id="chooseRun"
                caption="Программа бега"
                items={treadmill.routines.map((r) => r.name)}
                value={config.program}
                choose={(program) => setRun({ ...config, program })}
              />
              <div id="programSummary" aria-live="polite">
                <div className="runNorm">
                  Норматив{' '}
                  <strong>
                    {plan.target} м за {config.seconds} с
                  </strong>
                </div>
                <div className="explain">{treadmill.routines[config.program]!.description}</div>
              </div>
              <Filter
                disabled={busy}
                id="runDuration"
                caption="Длительность забега"
                items={durations.map((n) => n + ' с')}
                value={durations.indexOf(config.seconds)}
                choose={(i) => setRun({ ...config, seconds: durations[i]! })}
              />
            </>
          )}
          <div className="paceControl">
            <label htmlFor={slider}>
              {lifting ? 'Количество жимов' : 'Скорость'}{' '}
              <strong>{config.exercise === 'barbell' ? config.goal : config.pace + ' км/ч'}</strong>
            </label>
            <div className="paceTrack">
              <input
                type="range"
                id={slider}
                min={lifting ? 1 : 8}
                max={lifting ? 12 : 24}
                step="1"
                disabled={busy}
                value={config.exercise === 'barbell' ? config.goal : config.pace}
                onChange={(e) =>
                  config.exercise === 'barbell'
                    ? setPress({ ...config, goal: +e.target.value })
                    : setRun({ ...config, pace: +e.target.value })
                }
              />
            </div>
            <div className="paceScale">
              <span>{lifting ? '1' : '8 км/ч'}</span>
              <strong data-capacity={ready ? capacityState : ''}>
                {ready
                  ? { short: 'Не хватит сил', close: 'На пределе', spare: 'Есть запас сил' }[
                      capacityState
                    ]
                  : 'До завтра'}
              </strong>
              <span>{lifting ? '12' : '24 км/ч'}</span>
            </div>
          </div>
          {ready && (
            <div id="capacityDetail" className="explain" aria-live="polite">
              {!lifting
                ? 'Расчётный предел за это время — ' + capacity + ' м.'
                : capacity
                  ? 'При таком весе твой предел — ' +
                    capacity +
                    ' ' +
                    (capacity === 1 ? 'жим' : capacity <= 4 ? 'жима' : 'жимов') +
                    '.'
                  : 'Сейчас ты не поднимешь этот вес даже один раз.'}
            </div>
          )}
          <div id="forecast" aria-live="polite">
            {ready ? (
              <>
                <section>
                  <h3>{lifting ? 'Награда за тренировку' : 'Награда за забег'}</h3>
                  <div>
                    <span>{skill}</span>
                    <strong>
                      {level === 100
                        ? 'Максимум'
                        : reward
                          ? 'до +' + fmt(reward) + (reward === 1 ? ' очка' : ' очков')
                          : 'Без очков'}
                    </strong>
                  </div>
                  <div>
                    <span>Спортивная форма</span>
                    <strong>
                      {form === 100
                        ? 'Поддержание'
                        : !condition
                          ? 'Итог дня'
                          : boost
                            ? 'до +' + fmt(boost) + '%'
                            : 'Без изменений'}
                    </strong>
                  </div>
                  {reward > 0 && plan.local > 0 && (
                    <div className="rewardRate">
                      <span>Очки за 10% усталости {lifting ? 'от штанги' : 'на дорожке'}</span>
                      <strong>{fmt((10 * reward) / plan.local)}</strong>
                    </div>
                  )}
                </section>
                <section>
                  <h3>{lifting ? 'Усталость после тренировки' : 'Усталость после забега'}</h3>
                  <div>
                    <span>Общая</span>
                    <strong>{projection(fatigue, cost)}</strong>
                  </div>
                  <div>
                    <span>{lifting ? 'От штанги' : 'На дорожке'}</span>
                    <strong>{projection(local, plan.local)}</strong>
                  </div>
                </section>
              </>
            ) : (
              <section>
                <h3>{lifting ? 'Штанга на сегодня закрыта' : 'Пора отдохнуть от бега'}</h3>
                <span>Отдохни до 00:00 по Москве.</span>
              </section>
            )}
          </div>
          {ready && local + plan.local >= 90 && (
            <div id="loadNote" className="explain">
              После тренировки упражнение закроется до завтра.
            </div>
          )}
          {error && <span role="alert">{error}</span>}
          <button
            id={lifting ? 'start' : 'runStart'}
            className="btn btn--cta"
            disabled={busy || !ready}
            onClick={play}
          >
            {ready
              ? 'Начать тренировку'
              : lifting
                ? 'Штанга недоступна до 00:00 МСК'
                : 'Дорожка недоступна'}
          </button>
        </section>
      </div>
      {details === 'form' && (
        <GymDialog title="Спортивная форма" close={close}>
          <section id="formDetails">
            <Pair label="Текущая форма">{fmt(form)}%</Pair>
            <Pair label={skill + ' в игре'}>{fmt(effective)}</Pair>
            <Pair label="При максимальной форме">{fmt(amateurSkillLevel(units))}</Pair>
            <h3>Поддержание формы</h3>
            {condition && (
              <>
                <div
                  className="conditionTrack"
                  role="progressbar"
                  aria-label="Пункты формы за последние 7 дней"
                  aria-valuemin={0}
                  aria-valuemax={10}
                  aria-valuenow={support}
                >
                  <span style={{ width: support * 10 + '%' }} />
                </div>
                <strong>{fmt(support)} из 10 пунктов за 7 дней</strong>
              </>
            )}
            <p className="modal-copy">
              Форма обновляется по итогам дня. Чтобы поддерживать её на 100%, набирай 10 пунктов за
              7 дней.
            </p>
            <p className="modal-copy">
              Если пропускать тренировки, форма постепенно снизится. Уровень навыка сохранится.
            </p>
          </section>
        </GymDialog>
      )}
      {details === 'fatigue' && (
        <GymDialog title="Общая усталость" close={close}>
          <section id="dailyDetails">
            <div className="dailyMeter">
              <Meter value={fatigue} label="Усталость" />
              <strong>{fmt(fatigue)}%</strong>
            </div>
            <h3>Нагрузка за сегодня</h3>
            <Pair label="Усталость на дорожке">{fmt(data.run.local)}%</Pair>
            <Pair label="Усталость от штанги">{fmt(data.barbell.local)}%</Pair>
            <p className="modal-copy">
              {lifting
                ? 'Чем сильнее ты устал, тем меньше вес сможешь поднять. После 40% придётся ещё и быстрее нажимать.'
                : 'Общая усталость повышает пульс на старте. От усталости на дорожке пульс растёт быстрее.'}
            </p>
            <p className="modal-copy">
              У каждого упражнения своя шкала. При 90% оно закроется до полуночи по Москве. Общая
              усталость снижается во время отдыха.
            </p>
            <div className="dailyReset">
              До сброса шкал упражнений <Countdown today={data.today} />
            </div>
          </section>
        </GymDialog>
      )}
    </>
  );
}
