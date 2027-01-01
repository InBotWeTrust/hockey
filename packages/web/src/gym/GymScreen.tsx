import { ExerciseGuide, FirstGuide } from './ExerciseGuide';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Info, Dumbbell } from 'lucide-react';
import {
  type GymAttempt,
  type GymTouch,
  type GymResult,
  type PressConfig,
  type RunConfig,
} from '@hockey/game-core';
import { isGameRequestTimeout, withGameRequestTimeout } from '../api/requestTimeout.js';
import { apiFetch } from '../api/apiFetch.js';
import { useAuthStore } from '../auth/authStore.js';
import { useGameMenu } from '../city/GameMenuContext.js';
import { Calendar } from './Calendar.js';
import { Exercise } from './Exercise.js';
import { Setup } from './Setup.js';
import { GymDialog, Pair, Tiles } from './GymDialog.js';
import {
  forecast,
  fmt,
  progress,
  gainLabel,
  skillGain,
  skillRange,
  skillNumber,
  type State,
} from './model.js';
import '../components/section-panorama.css';
import './gym.css';

type Started = GymAttempt & { id: string };
type Receipt = { workout: GymResult | null; gainedUnits?: number[] };
type Result = { receipt: Receipt; before: State; attempt: Started };
function Results({
  result,
  home,
  repeat,
  busy,
  error,
}: {
  result: Result;
  home: () => void;
  repeat: () => void;
  busy: boolean;
  error: string;
}) {
  const {
    receipt: { workout: w, gainedUnits },
    before,
    attempt: { config },
  } = result;
  const { index, units, lifting, skill, form, athlete, cost } = forecast(
    before,
    config,
    w?.quality,
  );
  const delta = gainedUnits?.[index] ?? 0;
  const { level, current, earned, next } = progress(units + delta);
  const local = Math.min(100, athlete.local + (w?.local ?? 0));
  const max = level === 100;
  const target =
    config.exercise === 'barbell' ? config.goal : Math.round((config.seconds * config.pace) / 3.6);
  return (
    <GymDialog
      title={w?.completed ? 'Цель достигнута' : 'Тренировка завершена'}
      close={home}
      primary="К тренировке"
      secondary={local < 90 ? 'Повторить' : undefined}
      other={repeat}
      busy={busy}
    >
      <section className="win">
        <div className="resultGain">
          <div className="duel-result-card__compact-fact">
            <span>{skill}</span>
            <strong>{skillRange(units, delta)}</strong>
          </div>
          <b>{gainLabel(skillGain(units, delta))}</b>
        </div>
        <div
          className="achievement-card__stage-progress"
          role="progressbar"
          aria-label="Прогресс навыка"
          aria-valuemin={max ? 99 : level}
          aria-valuenow={current}
          aria-valuemax={next}
        >
          <span
            className="achievement-card__stage-progress-fill"
            style={{ width: (max ? 100 : 100 * earned) + '%' }}
          />
          <strong>{max ? 'Максимум' : skillNumber(current) + ' → ' + next}</strong>
        </div>
        <div className="resultGain fitnessGain">
          <div className="duel-result-card__compact-fact">
            <span>Форма</span>
            <strong>{fmt(form)}%</strong>
          </div>
          <b>Обновится по итогам дня</b>
        </div>
      </section>
      <Tiles
        items={
          config.exercise === 'barbell'
            ? [
                ['Вес', config.weight + ' кг'],
                ['Цель', target],
                ['Жимы', w?.volume ?? 0],
              ]
            : [
                ['Время', config.seconds + ' с'],
                ['Цель', target + ' м'],
                ['Дистанция', Math.floor(w?.volume ?? 0) + ' м'],
              ]
        }
      />
      <Pair label="Общая усталость">
        {fmt(athlete.fatigue)}% → {fmt(Math.min(100, athlete.fatigue + (w ? cost : 0)))}%
      </Pair>
      <Pair label={lifting ? 'От штанги' : 'На дорожке'}>
        {fmt(athlete.local)}% → {fmt(local)}%
      </Pair>
      <div className="coach">
        {!w
          ? 'Нет выполненных движений. Нагрузка не начислена.'
          : local >= 90
            ? 'Упражнение закрыто до полуночи по Москве.'
            : lifting
              ? w.completed
                ? 'Ты выполнил все жимы.'
                : 'Учтены только полные жимы.'
              : w.completed
                ? 'Норматив выполнен.'
                : 'За неполную дистанцию награда ниже.'}
      </div>
      <details className="math">
        <summary>Как рассчитана награда</summary>
        <p>
          {lifting
            ? 'Чем тяжелее штанга и чем больше полных жимов, тем выше награда. Если гриф проседает или мышцы устали, награда снижается.'
            : 'Награда зависит от программы, скорости, времени, пройденной дистанции, техники и усталости на дорожке.'}
        </p>
      </details>
      {error && <span role="alert">{error}</span>}
    </GymDialog>
  );
}
function Rules({ lifting, close }: { lifting: boolean; close: () => void }) {
  return (
    <GymDialog title="Как играть" close={close}>
      <p className="modal-copy">
        В прогнозе видно, как вырастет базовый уровень навыка, если выполнишь всё задание.
        В игре на навык влияет и спортивная форма. Чем выше нагрузка, тем быстрее ты устанешь.
      </p>
      {lifting ? (
        <>
          <p className="modal-copy">
            Выбери вес и число жимов. На каждый жим есть 2,5 секунды. Отсчёт начнётся с первого
            нажатия.
          </p>
          <p className="modal-copy">
            Быстро нажимай «Жать», чтобы поднять гриф до линии. В оранжевой зоне жми чаще. Чем
            меньше проседает гриф, тем выше награда.
          </p>
          <p className="modal-copy">
            Если время выйдет или ты остановишься раньше, засчитаем только полные жимы.
            Общая усталость зависит от веса и цели. Усталость от штанги растёт с каждым полным жимом.
          </p>
          <p className="modal-copy">
            Сила определяет, какой вес ты поднимешь. Чем выше выносливость, тем больше раз ты его выжмешь.
            Общая усталость и усталость от штанги снижают твой предел. Если усталость от штанги
            достигнет 90%, вернуться к жиму сможешь после полуночи по Москве.
          </p>
        </>
      ) : (
        <>
          <p>
            Выбери программу, время и скорость. Чтобы получить полную награду, выполни норматив.
            Сравнивай программы по приросту выносливости за 10% усталости на дорожке.
          </p>
          <p>
            Начни с любого следа. Дальше чередуй левую и правую ногу. При 155 уд/мин шкала
            пожелтеет. Сбавь темп и нажимай на след, когда кольцо вокруг него станет зелёным.
            При 180 уд/мин начнётся одышка. Беги медленнее, пока пульс не опустится ниже 150.
          </p>
          <p>
            Когда появятся два разных следа, выбери белый для обычного бега или золотой для рывка на
            6 шагов.
          </p>
          <p>Если видишь стрелку, потяни след вниз. Для прыжка нажми на оба следа одновременно.</p>
          <p>
            С четвёртого забега за день ты получаешь меньше очков. Если усталость на дорожке
            достигнет 90%, бег снова откроется после полуночи по Москве.
          </p>
        </>
      )}
    </GymDialog>
  );
}
export default function GymScreen() {
  const navigate = useNavigate();
  const { setShortcutHost } = useGameMenu();
  const client = useQueryClient();
  const owner = useAuthStore((s) => s.user?.id);
  const [month, change] = useState('');
  const [demo, display] = useState(false);
  const [rules, help] = useState(false);
  const [run, setRun] = useState<RunConfig>({ exercise: 'run', program: 0, seconds: 60, pace: 12 });
  const [press, setPress] = useState<PressConfig>({ exercise: 'barbell', goal: 5, weight: 40 });
  const [lifting, select] = useState(true);
  const config = lifting ? press : run;
  const [attempt, start] = useState<Started>();
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const pending = useRef(false);
  const [retry, save] = useState<{ touches: GymTouch[]; expired: boolean }>();
  const [result, show] = useState<Result>();
  const scroll = useRef<HTMLDivElement>(null);
  const state = useQuery({
    queryKey: ['gym', owner, month],
    queryFn: () => apiFetch<State>('/gym' + (month ? '?month=' + month : '')),
    enabled: !attempt,
    retry: false,
    refetchInterval: month ? false : 60000,
  });
  const data = state.data;
  const home = () => {
    if (attempt && !pending.current) {
      // The server also expires attempts if the client loses connectivity.
      void apiFetch('/gym/cancel', {
        method: 'POST', body: JSON.stringify({ id: attempt.id }),
      }).catch(() => {});
    }
    warn('');
    start(undefined);
    save(undefined);
    show(undefined);
    change('');
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  async function play(touches?: GymTouch[]) {
    if (pending.current || !data) return;
    pending.current = true;
    wait(true);
    warn('');
    try {
      if (touches && attempt) {
        const receipt = await withGameRequestTimeout((signal) =>
          apiFetch<Receipt>('/gym/finish', {
            method: 'POST', signal, body: JSON.stringify({ id: attempt.id, touches }),
          }),
        );
        save(undefined);
        show({ receipt, before: data, attempt });
        start(undefined);
        void client.invalidateQueries({ queryKey: ['gym', owner] });
        void client.invalidateQueries({ queryKey: ['career', owner] });
      } else {
        const next = await withGameRequestTimeout((signal) =>
          apiFetch<Started>('/gym/start', { method: 'POST', signal, body: JSON.stringify(config) }),
        );
        show(undefined);
        start(next);
      }
    } catch (e) {
      warn(isGameRequestTimeout(e) ? 'Сервер не ответил. Попробуй ещё раз.' :
        e instanceof Error ? e.message : 'Ошибка связи');
      const expired = e instanceof Error && 'code' in e && e.code === 'gym_changed';
      save(touches ? { touches, expired } : undefined);
      if (!touches) void state.refetch();
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const choose = (bar: boolean) => {
    if (!pending.current) {
      home();
      select(bar);
    }
  };
  return (
    <div className="gym-screen">
      {attempt ? (
        <>
          {retry || busy ? (
            <GymDialog
              title={busy ? 'Сохраняем результат…' : 'Результат не сохранён'}
              close={home}
              busy={busy}
              primary={busy ? 'Сохраняем…' : retry?.expired ? 'К настройкам' : 'Повторить отправку'}
              confirm={retry?.expired ? home : () => void play(retry?.touches)}
            >
              <span role="alert">{error}</span>
            </GymDialog>
          ) : (
            <Exercise attempt={attempt} finish={play} cancel={home} />
          )}
          <div className="gym-closed-dock" ref={setShortcutHost} />
        </>
      ) : (
        <>
          <main
            id="menu"
            className="screen section-scene venue-scene"
            data-exercise={lifting ? 'press' : 'run'}
          >
            <div className="section-scene__panorama" style={{ width: '100%' }}>
              <img src="/gym/club.webp" alt="" draggable={false} />
            </div>
            <div className="section-scene__shade" />
            <div className="section-scene__page">
              <div className="section-scene__scroll" ref={scroll}>
                <div>
                  <section className="screen mode-shell mode-shell--section-hub">
                    <header className="bonus-games-catalog__header">
                      <div className="bonus-games-catalog__heading">
                        <h1 className="bonus-games-catalog__title screen-title-on-arena">
                          {lifting ? 'Жим штанги' : 'Бег на дорожке'}
                        </h1>
                        {!month && (
                          <button
                            type="button"
                            className="section-info-btn"
                            id={lifting ? 'rules' : 'runHelp'}
                            aria-label="Как играть"
                            aria-haspopup="dialog"
                            disabled={busy}
                            onClick={() => display(true)}
                          >
                            <Info size={12} />
                          </button>
                        )}
                      </div>
                    </header>
                    <div className="exercise-hint-anchor">
                      <div className="segmented-tabs" role="tablist" aria-label="Раздел спортзала">
                        {['Тренировка', 'История'].map((tab, i) => (
                          <button
                            role="tab"
                            className={
                              'segmented-tabs__item' +
                              (Boolean(month) === Boolean(i) ? ' segmented-tabs__item--active' : '')
                            }
                            key={tab}
                            disabled={busy || (!data && !!i)}
                            aria-selected={!!month === !!i}
                            onClick={() => {
                              if (i && data) change(data.today.slice(0, 7));
                              else home();
                              if (scroll.current) scroll.current.scrollTop = 0;
                            }}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>
                      {owner && data && !month && !result && !rules && !demo && (
                        <FirstGuide key={owner + config.exercise} owner={owner} id={config.exercise} />
                      )}
                    </div>
                    {!data ? (
                      state.error ? (
                        <section className="mode-info-card">
                          <p role="alert">{state.error.message}</p>
                          <button className="btn btn--cta" onClick={() => void state.refetch()}>
                            Повторить
                          </button>
                        </section>
                      ) : (
                        'Загрузка…'
                      )
                    ) : month ? (
                      <Calendar
                        key={month}
                        data={data}
                        exercise={config.exercise}
                        month={month}
                        change={change}
                      />
                    ) : (
                      <Setup
                        data={data}
                        config={config}
                        setPress={setPress}
                        setRun={setRun}
                        busy={busy}
                        play={() => void play()}
                        error={result ? '' : error}
                      />
                    )}
                  </section>
                </div>
              </div>
            </div>
            <section className="section-scene__panel" aria-label="Навигация">
              <div className="section-scene__navigation">
                <button
                  className="section-scene__exit"
                  data-section-back=""
                  aria-label="Выйти из зала"
                  disabled={busy}
                  onClick={() => navigate('/sections')}
                >
                  <span>
                    <ArrowLeft size={22} />
                  </span>
                  <small>Назад</small>
                </button>
                <div className="section-scene__dock" role="tablist" aria-label="Упражнение">
                  <button
                    role="tab"
                    disabled={busy}
                    onClick={() => choose(true)}
                    aria-selected={lifting}
                  >
                    <span className="section-scene__icon">
                      <Dumbbell size={24} strokeWidth={1.5} />
                    </span>
                    <span>Штанга</span>
                  </button>
                  <button
                    role="tab"
                    disabled={busy}
                    onClick={() => choose(false)}
                    aria-selected={!lifting}
                  >
                    <span className="section-scene__icon">
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="16" cy="4" r="2" />
                        <path d="M4 10l3-3 6 1 3 4h4M13 8l-3 6 5 2 1 5M10 14l-3 5H2" />
                      </svg>
                    </span>
                    <span>Бег</span>
                  </button>
                </div>
              </div>
            </section>
          </main>
          {demo && <ExerciseGuide id={config.exercise} close={() => display(false)}
            rules={() => { display(false); help(true); }} />}
          {rules && <Rules lifting={lifting} close={() => help(false)} />}
          {result && (
            <Results
              result={result}
              home={home}
              repeat={() => void play()}
              busy={busy}
              error={error}
            />
          )}
        </>
      )}
    </div>
  );
}
