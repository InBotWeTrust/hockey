import { usePlayLayout } from '../game/usePlayLayout';
import { ornamentStory } from './Ornaments';
import { victoryDuration } from './victory.js';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/apiFetch';
import lights from './garland.json';
import './style.css';
import '../game/challengeFinale.css';
import { Check, Home, VolumeX, Star, TrendingUp, Target, X } from 'lucide-react';
import { FittedNotice } from '../game/FittedNotice';
import { ResultModal } from '../components/ResultModal';
import { SHOT_RESULT_PAUSE_MS } from '../game/shotTiming';
import { AccessibleModal } from '../components/AccessibleModal';
import { GameScoreboard, buildGameScoreboardModel } from '../components/ScoreBoard';
import { qualificationProgress } from '../game/bonusGameQualification';
import { rewardColor } from '../app/rewardColors';
import {
  actors,
  playerFrozen,
  playerFreezeDuration,
  entranceFrame,
  freezeDuration,
  snowmanRecovery,
  scatteredDuration,
  cupRulesVersion,
  createGame,
  advanceToTick,
  ticksPerSecond,
  shoot,
  storm,
  fatigue,
  duration,
  target,
} from '@hockey/game-core/newYear';
import { renderer } from './scene.js';
const images = {};
const artwork = [
  'arena-v3.webp',
  'bulb-off.webp',
  'bulb-on.webp',
  'ded-moroz-frozen.webp',
  'ded-moroz-ready.webp',
  'ded-moroz-save.webp',
  'ded-moroz-win.webp',
  'player-frozen.webp',
  'sack-closed.webp',
  'sack-open.webp',
  'snegurochka-cast.webp',
  'snegurochka-idle.webp',
  'snegurochka-raise.webp',
  'snegurochka-win.webp',
  'snowflake.webp',
  'snowman-break-1.webp',
  'snowman-break-2.webp',
  'snowman-break-3.webp',
  'snowman-break-4.webp',
  'snowman-frozen.webp',
  'snowman-hit.webp',
  'snowman-left.webp',
  'snowman-right.webp',
  'ustyug-cover.webp',
  'ustyug-loss-1.webp',
  'ustyug-loss-2.webp',
  'ustyug-win-1.webp',
  'ustyug-win-2.webp',
  'wire.webp',
];
async function loadArt() {
  const sources = [
    ...artwork.map((file) => '/new-year/' + file + '?v=2'),
    ...[
      'test-goal-clean',
      'ultimate-player-right',
      'ultimate-player-right-shoot',
      'player-rest',
    ].map((name) => '/sprites/' + name + '.webp'),
  ];
  await Promise.all(
    sources.map(async (src) => {
      const key = src.split('/').pop().split('.')[0];
      if (images[key]) return;
      const image = new Image();
      image.src = src;
      await image.decode();
      images[key] = image;
    }),
  );
}
const rewardFor = (level) => ({ stars: level * 5, experience: level * 5 });

const rules = {
  type: 'goals_in_time',
  targetGoals: target,
  activeTimeMs: duration * 1000,
};
const stories = [
  'Дед Мороз встал в ворота и поспорил, что ты не зажжёшь всю гирлянду. За каждый гол загорается одна лампочка.',
  'Снегурочка взмахнула посохом. Успей попасть в снежинку, пока каток не замело!',
  'Дед Мороз позвал второго снеговика. Теперь придётся искать просвет между ними. На кону домашний каток в Великом Устюге.',
];
function Preview({ level, select, close, play, cleared, remaining, limit }) {
  const reward = rewardFor(level);
  return (
    <AccessibleModal
      title="Кубок Деда Мороза"
      ariaLabel="Описание игры «Кубок Деда Мороза»"
      copy={null}
      onRequestClose={close}
      cardClassName="bonus-game-preview-modal bonus-game-launch-modal"
      headerAction={
        <button className="icon-btn" aria-label="Закрыть" onClick={close}>
          <X size={15} />
        </button>
      }
    >
      <img
        className="bonus-game-preview-modal__artwork"
        src={images['ustyug-cover'].src}
        style={{ objectPosition: 'center top' }}
        alt="Великий Устюг и Дед Мороз"
      />
      <p className="modal-copy bonus-game-preview-modal__story">{stories[level - 1]}</p>
      <p className="bonus-game-preview-modal__condition">
        <Target size={20} className="bonus-game-preview-modal__condition-icon" />
        {'Забей 27 голов за 3 минуты'}
      </p>
      <p className="modal-copy">
        Попыток сегодня осталось: {remaining} из {limit}
      </p>
      <ul className="bonus-game-preview-modal__hints">
        <li>
          {level === 3
            ? 'Два снеговика помогают Деду Морозу защищать ворота.'
            : 'Снеговик помогает Деду Морозу защищать ворота.'}{' '}
          Первый удар превратит снеговика в кучу снега. Попади в неё ещё раз за {snowmanRecovery}{' '}
          секунд, и детали разлетятся по льду.
        </li>
        <li>
          Большой ком остановит шайбу, голова и средний ком изменят её курс. От шлема шайба резко
          отскочит вбок. Левая крага отобьёт её влево, правая — вправо. Морковка просто отлетит.
        </li>
        <li>
          Шайба запутается в шарфе и остановится. Попади в тот же шарф ещё раз, и он порвётся,
          а шайба полетит дальше. Снеговик соберётся через {scatteredDuration} секунд после того,
          как разлетелся на части.
        </li>
        {level > 1 && (
          <>
            <li>
              Если заденешь Снегурочку, Дед Мороз отобьёт шайбу в тебя. От удара ты замёрзнешь на{' '}
              {playerFreezeDuration} секунды.
            </li>
            <li>
              Если за {level === 2 ? '4 секунды' : '3 секунды'} не попадёшь в снежинку, Снегурочка
              поднимет метель. Ветер снесёт шайбу в сторону.
            </li>
            <li>
              Попадёшь в снежинку — заморозишь Деда Мороза и{' '}
              {level === 2 ? 'снеговика' : 'снеговиков'} на {freezeDuration} секунд.
            </li>
          </>
        )}
        {level === 3 && (
          <li>
            Сначала ты замедлишься на 15%, потом на 35%. На передышке 4 секунды нельзя бросать.
          </li>
        )}
      </ul>
      <div className="modal-actions">
        {!cleared.has(level) && (
          <div className="bonus-game-level-reward">
            <span style={{ color: rewardColor('star') }}>
              <Star fill="currentColor" />
              {reward.stars}
            </span>
            <span style={{ color: rewardColor('experience') }}>
              <TrendingUp />
              {reward.experience}
            </span>
          </div>
        )}
        <div className="bonus-game-levels__choices" role="group" aria-label="Уровень сложности">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              className={
                'btn btn--ghost bonus-game-level-choice--' +
                (cleared.has(n) ? 'completed' : 'available')
              }
              disabled={n > 1 && !cleared.has(n - 1)}
              aria-pressed={n === level}
              onClick={() => select(n)}
            >
              <span
                className="bonus-game-level-choice__check"
                data-selected={n === level}
                aria-hidden="true"
              >
                {n === level && <Check size={12} strokeWidth={3} />}
              </span>
              Уровень {n}
              <span className="bonus-game-levels__status">
                {cleared.has(n) ? 'Пройден' : n > 1 && !cleared.has(n - 1) ? 'Закрыт' : 'Доступен'}
              </span>
            </button>
          ))}
        </div>
        <button className="modal-primary btn btn--cta" onClick={play} disabled={!remaining}>
          К игре
        </button>
      </div>
    </AccessibleModal>
  );
}
function Board({ g, condition }) {
  const heavy = condition.fatigueLevel === 'heavy';
  const slowdown = Math.round((1 - condition.shooterSpeedMultiplier) * 100);
  const s = Math.ceil(duration - g.t);
  const timer = [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  const { flake } = actors(g);
  const message =
    (playerFrozen(g) && `Ты замёрз! · ${Math.ceil(g.next - g.t)} с`) ||
    (g.result === 'counter' && g.t < g.next && 'Ледяной удар Деда Мороза!') ||
    (g.result === 'scatter' && g.t - g.flash < 1.5 && 'Снеговик разлетелся!') ||
    (g.result === 'scarf' && !g.shot && g.t - g.flash < 1.2 && 'Шайба запуталась в шарфе!') ||
    (g.result === 'block' && g.t - g.flash < 1.2 && 'Шайба застряла в снегу!') ||
    (g.result === 'snow' && g.t - g.flash < 1.5 && 'Снеговик подбит!') ||
    (flake && `До метели · ${flake.left} с`) ||
    (g.freeze > g.t
      ? 'Заморозка · ' + Math.ceil(g.freeze - g.t) + ' с'
      : storm(g)
        ? storm(g) > 0
          ? 'Ветер вправо →'
          : '← Ветер влево'
        : null);
  return (
    <div className="game-scoreboard-overlay">
      <div className="game-scoreboard-stack">
        <GameScoreboard
          {...buildGameScoreboardModel({
            period: 1,
            periodsTotal: 1,
            timer,
            timerLabel: 'ВРЕМЯ',
            goals: g.goals,
            shots: g.shots,
            notice: qualificationProgress(rules, g),
          })}
        />
        {slowdown > 0 && g.status === 'playing' && (
          <FittedNotice
            fit
            className={
              'duel-fatigue-notice initial-training-feedback-notice--scoreboard bonus-challenge-environment-notice' +
              (!condition.canShoot
                ? ' duel-rest-notice'
                : heavy
                  ? ' duel-heavy-fatigue-notice'
                  : '')
            }
          >
            {condition.canShoot
              ? `${heavy ? 'Сильная усталость' : 'Усталость'} · замедление ${slowdown}%`
              : 'Передышка · бросок недоступен'}
          </FittedNotice>
        )}
        {g.status === 'playing' && message && (
          <FittedNotice
            fit
            role="status"
            aria-live="polite"
            className="initial-training-feedback-notice initial-training-feedback-notice--scoreboard bonus-challenge-environment-notice"
          >
            {message}
          </FittedNotice>
        )}
      </div>
    </div>
  );
}
function Finale({ g, final, levels }) {
  const won = g.status === 'won',
    reward = rewardFor(g.level);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setFrame(1), 2500);
    return () => clearTimeout(timer);
  }, []);
  const descriptions = won
    ? [
        'Шайба влетает в верхний угол ворот Деда Мороза',
        'Дед Мороз поздравляет игрока под залпами салюта',
      ]
    : ['Хоккеист опирается на клюшку после сирены', 'Снеговик протягивает хоккеисту шайбу'];
  const story = won
    ? ornamentStory(g.level, final)
    : 'Прозвучала сирена. Снеговик уже подобрал шайбу и протягивает её тебе. Сыграешь ещё раз?';
  const metrics = [
    ['Голы', g.goals],
    ['Броски', g.shots],
    ['Точность', (g.shots ? Math.round((g.goals * 100) / g.shots) : 0) + '%'],
  ];
  return (
    <AccessibleModal
      title={won ? 'Игра пройдена' : 'Попытка завершена'}
      closeBlocked={true}
      onClose={() => {}}
      cardClassName="bonus-game-result-modal"
      backdropStyle={{
        background: 'var(--liquid-inset-bg)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
    >
      <section className="challenge-result-story" aria-label="Финал истории">
        <div className="challenge-result-story__artwork">
          {descriptions.map((alt, i) => (
            <img
              key={i}
              className={
                'challenge-result-story__image' +
                (frame === i ? ' challenge-result-story__image--active' : '')
              }
              aria-hidden={frame !== i}
              alt={alt}
              src={images['ustyug-' + (won ? 'win' : 'loss') + '-' + (i + 1)].src}
            />
          ))}
        </div>
        <p className="modal-copy bonus-game-preview-modal__story">{story}</p>
      </section>
      <div className="bonus-game-result-metrics">
        {metrics.map(([label, value]) => (
          <div key={label} className="bonus-game-result-metric">
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {won && g.firstClear && (
        <div className="bonus-game-result-reward">
          <span className="bonus-game-result-reward-label">Награда</span>
          <div className="bonus-game-result-reward-values">
            <span className="bonus-game-result-reward-value" style={{ color: rewardColor('star') }}>
              <Star size={15} fill="currentColor" />
              {reward.stars}
            </span>
            <span
              className="bonus-game-result-reward-value"
              style={{ color: rewardColor('experience') }}
            >
              <TrendingUp size={15} />
              {reward.experience}
            </span>
          </div>
        </div>
      )}
      <div className="modal-actions bonus-game-result-actions">
        <button className="modal-primary btn btn--cta" onClick={levels}>
          К уровням
        </button>
      </div>
    </AccessibleModal>
  );
}
export default function Cup({ close, onProgress }) {
  const [data, update] = useState(null);
  useEffect(() => {
    if (data) onProgress?.(data.ornaments ?? data.cleared);
  }, [data, onProgress]);
  const [error, fail] = useState(false);
  const [retry, again] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/new-year'), loadArt()])
      .then(([state]) => {
        if (active) update(state);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [retry]);
  if (!data)
    return (
      <AccessibleModal
        title="Кубок Деда Мороза"
        onClose={close}
        copy={error ? 'Не удалось загрузить игру.' : 'Готовим площадку…'}
      >
        <div className="modal-actions">
          <button className="btn btn--ghost" onClick={close}>
            На карту
          </button>
          {error && (
            <button
              className="btn btn--cta modal-primary"
              onClick={() => {
                fail(false);
                again(retry + 1);
              }}
            >
              Повторить
            </button>
          )}
        </div>
      </AccessibleModal>
    );
  return <Game {...{ data, update, close }} />;
}

function Game({ data, update, close }) {
  const cleared = new Set(data.cleared);
  const [mode, set] = useState('preview'),
    [level, select] = useState(() => [1, 2, 3].find((n) => !cleared.has(n)) || 1),
    [exit, confirm] = useState(false),
    [sound, toast] = useState(false),
    [error, fail] = useState(null),
    [busy, wait] = useState(false);
  const game = useRef(null),
    requestId = useRef(null),
    canvas = useRef(),
    [, refresh] = useState(0);
  const city = mode === 'preview',
    idle = mode === 'idle',
    g = game.current,
    condition = g && fatigue(g);
  // The city dock stays mounted behind the portal and takes no space in the Cup.
  const { playRootRef, rinkAreaRef, controlsRef, playLayout } = usePlayLayout(1212 / 2000, {
    active: !city,
    reserveNav: false,
  });
  function play() {
    requestId.current = crypto.randomUUID();
    game.current = createGame(level, requestId.current);
    set('idle');
  }
  async function start() {
    wait(true);
    fail(null);
    try {
      const result = await apiFetch('/new-year/start', {
        method: 'POST',
        body: JSON.stringify({
          level,
          rulesVersion: cupRulesVersion,
          requestId: requestId.current,
        }),
      });
      game.current = Object.assign(createGame(level, result.id), { taps: [], elapsed: 0 });
      update(result);
      set('entry');
    } catch (e) {
      fail(e.message || 'Не удалось начать игру');
    } finally {
      wait(false);
    }
  }
  function launch() {
    if (idle) return start();
    if (mode === 'play' && shoot(g)) g.taps.push(Math.round(g.t * ticksPerSecond));
  }
  async function saveWin() {
    fail(null);
    wait(true);
    try {
      const result = await apiFetch('/new-year/finish', {
        method: 'POST',
        body: JSON.stringify({ id: g.seed, shots: g.taps }),
      });
      g.firstClear = result.firstClear;
      update(result);
      set('result');
    } catch (e) {
      fail(e.message || 'Не удалось сохранить результат');
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (mode === 'saving') void saveWin();
  }, [mode]);
  useEffect(() => {
    if (!sound) return;
    const id = setTimeout(() => toast(false), 1700);
    return () => clearTimeout(id);
  }, [sound]);
  useEffect(() => {
    if (city || mode === 'saving' || mode === 'result') return;
    const draw = renderer(canvas.current, images, lights);
    let frame,
      last = performance.now(),
      ending = null,
      stamp = '';
    function loop(now) {
      const t = now / 1000;
      {
        let entrance = null;
        if (mode === 'entry') {
          if (!exit) g.entryMs = (g.entryMs || 0) + Math.max(0, now - last);
          entrance = entranceFrame(g.entryMs || 0);
          if (entrance.done) set('play');
        }
        if (mode === 'play' && !exit) {
          g.elapsed += Math.max(0, now - last);
          advanceToTick(g, Math.floor((g.elapsed * ticksPerSecond) / 1000));
          if (g.status !== 'playing') {
            ending ??= t;
            if (t - ending > (g.status === 'won' ? victoryDuration : 0.35)) {
              set(g.status === 'won' ? 'saving' : 'result');
              return;
            }
          }
        }
        draw.round(t, g, ending ?? t, cleared, idle, entrance);
        const state = [Math.floor(g.t * 10), g.shots, g.goals, !!g.shot, g.next > g.t].join('/');
        if (stamp !== state) {
          refresh((n) => n + 1);
          stamp = state;
        }
      }
      last = now;
      frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [mode, level, exit]);
  function back() {
    close();
  }
  if (city)
    return (
      <Preview
        {...{ level, select, play, cleared, close, remaining: data.remaining, limit: data.limit }}
      />
    );
  return (
    <div className="ny-page app-shell app-shell--gameplay app-shell--unified-glass">
      <main ref={playRootRef} className="screen ny-play" data-game-interaction="">
        <div ref={rinkAreaRef} className="ny-rink-slot" style={{ height: playLayout?.rinkSlotHeight }}>
          <div
            className="ny-ice"
            style={{ width: playLayout?.rinkWidth, height: playLayout?.rinkHeight }}
          >
            <canvas ref={canvas} width="1212" height="2000" />
            <Board g={g} condition={condition} />
          </div>
        </div>
        {mode === 'play' && g.t < g.next && ['goal', 'save', 'miss'].includes(g.result) && (
          <ResultModal
            key={g.flash}
            result={{ type: g.result }}
            durationMs={SHOT_RESULT_PAUSE_MS}
          />
        )}
        <div ref={controlsRef} className="play-controls">
          <button
            className="icon-btn icon-btn--dark"
            aria-label="На карту"
            onClick={() => confirm(true)}
            disabled={busy || g.status !== 'playing'}
          >
            <Home size={22} />
          </button>
          <button
            className="btn btn--cta"
            disabled={
              busy ||
              !condition.canShoot ||
              mode === 'entry' ||
              !!g.shot ||
              g.next > g.t ||
              g.status !== 'playing'
            }
            onClick={launch}
          >
            {idle
              ? 'НАЧАТЬ'
              : g.status === 'playing'
                ? mode === 'entry'
                  ? 'НАЧИНАЕМ...'
                  : playerFrozen(g)
                    ? 'ЗАМОРОЗКА'
                    : condition.canShoot
                      ? 'БРОСОК'
                      : 'ОТДЫХ'
                : 'ИГРА ЗАВЕРШЕНА'}
          </button>
          <button
            className="icon-btn"
            aria-label="Звук в разработке"
            style={{ color: 'var(--muted)' }}
            onClick={() => toast(true)}
          >
            <VolumeX size={22} />
          </button>
        </div>
        {sound && (
          <div className="ny-sound" role="status">
            Звук в разработке
          </div>
        )}
      </main>
      {error && (
        <AccessibleModal title="Кубок Деда Мороза" copy={error} onClose={back}>
          <div className="modal-actions">
            <button className="btn btn--ghost" onClick={back}>
              На карту
            </button>
            <button className="btn btn--cta modal-primary" onClick={idle ? start : saveWin}>
              Повторить
            </button>
          </div>
        </AccessibleModal>
      )}
      {exit && (
        <AccessibleModal
          title="Выйти на карту?"
          copy="Если выйдешь сейчас, этот уровень придётся начать заново."
          onClose={() => confirm(false)}
        >
          <div className="modal-actions">
            <button className="btn btn--ghost" onClick={() => confirm(false)}>
              Остаться
            </button>
            <button className="modal-primary btn btn--cta" onClick={back}>
              Выйти
            </button>
          </div>
        </AccessibleModal>
      )}
      {mode === 'result' && (
        <Finale
          g={g}
          final={g.firstClear && cleared.size === 3}
          levels={() => {
            if (g.status === 'won') select([1, 2, 3].find((n) => !cleared.has(n)) || 1);
            set('preview');
          }}
        />
      )}
    </div>
  );
}
