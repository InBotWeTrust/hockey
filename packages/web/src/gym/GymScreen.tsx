import { useGameMenu } from '../city/GameMenuContext.js';
import { drawPreview } from './press.js';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, X, Footprints, Dumbbell } from 'lucide-react';
import {
  gymPlan,
  treadmill,
  amateurSkillLevel,
  amateurActivity,
  applyAmateurLoad,
  initialAmateurFatigue,
  type GymConfig,
  type GymAttempt,
  type AthleteInput,
  type GymTouch,
  type GymResult,
  type PressConfig,
  type RunConfig,
} from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch.js';
import { useAuthStore } from '../auth/authStore.js';
import { Calendar, type RecordEntry } from './Calendar.js';
import { Exercise } from './Exercise.js';
import '../screens/career-locker-room.css';
import './gym.css';

type State = {
  player: Omit<AthleteInput, 'local' | 'attempts'> & {
    form: { strength: number; endurance: number };
  };
  units: number[];
  history: RecordEntry[];
  today: string;
} & Record<'run' | 'barbell', Pick<AthleteInput, 'local' | 'attempts'>>;
type Started = GymAttempt & { id: string };
type Receipt = { workout: GymResult | null; gainedUnits: number[] };
const fmt = (n: number) => Number(n.toFixed(2)).toLocaleString('ru-RU');
function Track({
  label,
  value,
  fatigue = false,
}: {
  label: string;
  value: number;
  fatigue?: boolean;
}) {
  return (
    <div>
      <div className="gym-row">
        {label}
        <b>
          {fmt(value)}
          {fatigue ? '%' : ''}
        </b>
      </div>
      <div
        className="career-track"
        role="progressbar"
        aria-label={label}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuemin={0}
        aria-valuemax={100}
        data-tone={fatigue ? 'fatigue' : 'skill'}
      >
        <i style={{ width: value + '%' }} />
      </div>
    </div>
  );
}
function Preview({ weight }: { weight: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => drawPreview(ref.current!, weight), [weight]);
  return <canvas width={800} height={224} ref={ref} style={{ width: '100%', minWidth: 0 }} />;
}
export default function GymScreen() {
  const navigate = useNavigate();
  const { setShortcutHost } = useGameMenu();
  const client = useQueryClient();
  const owner = useAuthStore((s) => s.user?.id);
  const [month, change] = useState('');
  const [calendar, setCalendar] = useState(false);
  const [run, setRun] = useState<RunConfig>({ exercise: 'run', program: 0, seconds: 60, pace: 12 });
  const [press, setPress] = useState<PressConfig>({ exercise: 'barbell', goal: 5, weight: 40 });
  const [lifting, select] = useState(false);
  const config: GymConfig = lifting ? press : run;
  const [attempt, start] = useState<Started>();
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [retry, save] = useState<GymTouch[]>();
  const [receipt, show] = useState<Receipt>();
  const state = useQuery({
    queryKey: ['gym', owner, month],
    queryFn: () => apiFetch<State>('/gym' + (month ? '?month=' + month : '')),
    enabled: !attempt,
    retry: false,
    refetchInterval: 60000,
  });
  async function play(touches?: GymTouch[]) {
    wait(true);
    warn('');
    try {
      if (touches && attempt) {
        const res = await apiFetch<Receipt>('/gym/finish', {
          method: 'POST',
          body: JSON.stringify({ id: attempt.id, touches }),
        });
        save(undefined);
        show(res);
        start(undefined);
        change('');
        void client.invalidateQueries({ queryKey: ['gym', owner] });
        void client.invalidateQueries({ queryKey: ['career', owner] });
      } else {
        const data = await apiFetch<Started>('/gym/start', {
          method: 'POST',
          body: JSON.stringify(config),
        });
        start(data);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Ошибка связи');
      save(touches);
      if (!touches) void state.refetch();
    } finally {
      wait(false);
    }
  }
  const data = state.data;
  const close = () => {
    warn('');
    if (attempt || receipt) {
      start(undefined);
      save(undefined);
      show(undefined);
    } else if (calendar) {
      setCalendar(false);
      change('');
    } else navigate('/sections');
  };
  const index = lifting ? 0 : 2,
    skill = lifting ? 'Сила' : 'Выносливость';
  function setup(data: State) {
    const { player, units } = data;
    const athlete = { ...player, ...data[config.exercise] };
    const plan = gymPlan({ config, athlete, seed: 0 });
    const local = athlete.local;
    const preview = amateurActivity({
      kind: 'gym',
      exercise: config.exercise,
      quality: plan.quality,
    });
    const points = Math.min(preview.skills[index]!.units, 624000 - units[index]!) / 300;
    const cost = plan.capacity
      ? applyAmateurLoad(
          initialAmateurFatigue(),
          preview.player,
          Math.round(20 + 0.8 * player.endurance),
        ).total
      : 0;
    return (
      <>
        <Track
          label={
            skill + ' · форма ' + fmt(lifting ? player.form.strength : player.form.endurance) + '%'
          }
          value={amateurSkillLevel(units[index]!)}
        />
        {lifting ? (
          <>
            <Preview weight={press.weight} />
            <div className="gym-row">
              <button
                aria-label="Уменьшить вес"
                disabled={press.weight === 40}
                onClick={() => setPress({ ...press, weight: press.weight - 5 })}
              >
                −5 кг
              </button>
              <b>{press.weight} кг</b>
              <button
                aria-label="Увеличить вес"
                disabled={press.weight === 120}
                onClick={() => setPress({ ...press, weight: press.weight + 5 })}
              >
                +5 кг
              </button>
            </div>
            <label>
              <div className="gym-row">
                Повторений за серию<b>{press.goal}</b>
              </div>
              <input
                aria-label="Повторения"
                type="range"
                min="1"
                max="12"
                value={press.goal}
                onChange={(e) => setPress({ ...press, goal: +e.target.value })}
              />
            </label>
            <small className={plan.capacity < plan.target ? 'gym-note' : ''}>
              {plan.capacity === 0
                ? 'Сейчас этот вес слишком большой.'
                : plan.capacity < plan.target
                  ? 'Сейчас получится до ' + plan.capacity + ' из ' + press.goal + '.'
                  : 'На каждый жим даётся 2,5 секунды. В оранжевой зоне жать тяжелее.'}
            </small>
          </>
        ) : (
          <>
            <div className="gym-options">
              {treadmill.routines.map(({ name }, program) => (
                <button
                  key={program}
                  aria-pressed={run.program === program}
                  onClick={() => setRun({ ...run, program })}
                >
                  {name}
                </button>
              ))}
            </div>
            <small>{treadmill.routines[run.program]!.description}</small>
            <div className="gym-options">
              {[15, 30, 45, 60].map((seconds) => (
                <button
                  key={seconds}
                  aria-pressed={run.seconds === seconds}
                  onClick={() => setRun({ ...run, seconds })}
                >
                  {seconds} с
                </button>
              ))}
            </div>
            <label>
              <div className="gym-row">
                Скорость<b>{run.pace} км/ч</b>
              </div>
              <input
                aria-label="Скорость"
                type="range"
                min="8"
                max="24"
                value={run.pace}
                onChange={(e) => setRun({ ...run, pace: +e.target.value })}
              />
            </label>
            <div className="gym-row">
              Цель
              <b>
                {plan.target} м за {run.seconds} с
              </b>
            </div>
            {plan.capacity < plan.target && (
              <small className="gym-note">
                Сейчас доступно до {plan.capacity} м. Снизь скорость или время.
              </small>
            )}
          </>
        )}
        <div className="gym-row">
          Награда за тренировку<b>{points ? 'до +' + fmt(points) + ' очк.' : 'Без очков'}</b>
        </div>
        <Track fatigue label="Общая усталость" value={player.fatigue} />
        <Track fatigue label={lifting ? 'Усталость от жима' : 'Усталость от бега'} value={local} />
        {local >= 90 ? (
          <p>Отдохни до 00:00 по Москве.</p>
        ) : (
          <>
            <small>
              После тренировки общая усталость до {fmt(Math.min(100, player.fatigue + cost))}%, от
              упражнения до {fmt(Math.min(100, local + plan.local))}%. При 90% упражнение закроется
              до полуночи по Москве.
            </small>
            <button className="gym-go" disabled={busy} onClick={() => play()}>
              Начать тренировку
            </button>
          </>
        )}
      </>
    );
  }
  return (
    <main className="gym-screen">
      <div className="gym-shell">
        <header className="glass gym-row">
          <button aria-label="Закрыть" disabled={busy} onClick={close}>
            <X size={20} />
          </button>
          <b>{calendar ? 'История тренировок' : 'Спортзал'}</b>
          <div className="shortcut-dock" ref={setShortcutHost} />
          <button
            aria-label="Календарь"
            disabled={busy || !!attempt || !!receipt}
            onClick={() => {
              change('');
              setCalendar(!calendar);
            }}
          >
            <CalendarDays size={20} />
          </button>
        </header>
        {attempt && !retry && !busy ? (
          <Exercise attempt={attempt} finish={play} />
        ) : (
          <section className="glass gym-card">
            {error && <span role="alert">{error}</span>}
            {retry ? (
              <button disabled={busy} onClick={() => play(retry)}>
                Повторить отправку
              </button>
            ) : attempt ? (
              'Сохраняем результат…'
            ) : receipt ? (
              <>
                <h2>{receipt.workout?.completed ? 'Цель достигнута' : 'Тренировка окончена'}</h2>
                {receipt.workout ? (
                  <>
                    <strong>
                      {Math.floor(receipt.workout.volume)} из {receipt.workout.targetVolume}
                      {lifting ? '' : ' м'}
                    </strong>
                    <span>
                      {skill} +{fmt(receipt.gainedUnits[index]! / 300)} очк.
                    </span>
                  </>
                ) : (
                  <span>Нет выполненных движений. Нагрузка не начислена.</span>
                )}
                <button className="gym-go" onClick={close}>
                  Готово
                </button>
              </>
            ) : !data ? (
              state.error ? (
                <>
                  <p>{state.error.message}</p>
                  <button onClick={() => state.refetch()}>Повторить</button>
                </>
              ) : (
                'Загрузка…'
              )
            ) : calendar ? (
              <Calendar
                today={data.today}
                month={month || data.today.slice(0, 7)}
                change={change}
                history={data.history}
              />
            ) : (
              <>
                <div className="gym-options">
                  <button disabled={busy} onClick={() => select(false)} aria-pressed={!lifting}>
                    <Footprints size={18} />
                    Бег
                  </button>
                  <button disabled={busy} onClick={() => select(true)} aria-pressed={lifting}>
                    <Dumbbell size={18} />
                    Жим
                  </button>
                </div>
                {setup(data)}
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
