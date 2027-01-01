import { TaskExample } from './Setup';
import { ExerciseGuide, FirstGuide, exerciseTitle, type GuideId } from '../gym/ExerciseGuide';
import { OPEN_ENDURANCE_TIERS } from '@hockey/game-core';
import { useEffect, useState, type ReactNode } from 'react';
import { Info, ArrowLeft, Shield, Goal, GraduationCap, CalendarDays } from 'lucide-react';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { GymDialog } from '../gym/GymDialog';

import { IceStats, IceProgress, type Stats, type KeeperStats } from './IceStats';
import { IceHistory, type HistoryRow } from './IceHistory';
import '../components/section-panorama.css';
import '../gym/gym.css';
export type { HistoryRow } from './IceHistory';
type Role = 'player' | 'goalie';
export type NavProps = { role: Role; switchRole: (() => void) | undefined };

export function TrainingNavigation({
  role,
  switchRole,
  onBack,
  course,
  daily,
}: NavProps & {
  onBack: () => void;
  course?: (() => void) | undefined;
  daily?: (() => void) | undefined;
}) {
  return (
    <section className="section-scene__panel" aria-label="Навигация">
      <div className="section-scene__navigation">
        <button
          className="section-scene__exit"
          data-section-back=""
          type="button"
          aria-label="Назад"
          onClick={onBack}
        >
          <span>
            <ArrowLeft size={22} />
          </span>
          <small>Назад</small>
        </button>
        <div className="section-scene__dock" role="tablist" aria-label="Вид тренировки">
          {daily && (
            <button type="button" role="tab" aria-selected={false} onClick={daily}>
              <span className="section-scene__icon">
                <CalendarDays />
              </span>
              <span>Ежедневная</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={role === 'player'}
            onClick={role === 'goalie' ? switchRole : undefined}
          >
            <span className="section-scene__icon">
              <Goal />
            </span>
            <span>Тренировка</span>
          </button>
          {(role === 'goalie' || switchRole) && (
            <button
              type="button"
              role="tab"
              aria-selected={role === 'goalie'}
              onClick={role === 'player' ? switchRole : undefined}
            >
              <span className="section-scene__icon">
                <Shield />
              </span>
              <span>Вратарь</span>
            </button>
          )}
          {course && (
            <button type="button" role="tab" aria-selected={false} title="Начальное обучение" onClick={course}>
              <span className="section-scene__icon">
                <GraduationCap />
              </span>
              <span>Начальное обучение</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function TrainingPage({
  guide, owner,
  role,
  navigation,
  theme,
  enter,
  history,
  historyContent,
  novice,
  children,
  settings,
  stats,
  skillSelect,
  keeperSelect,
  keeperStats,
  shotLimit,
}: NavProps & {
  guide: GuideId;
  owner?: string | undefined;
  enter: (() => void) | undefined;
  history: HistoryRow[];
  historyContent?: ReactNode;
  novice?: boolean;
  children: ReactNode;
  navigation?: ReactNode;
  theme?: ReactNode;
  settings?: ReactNode;
  stats: Stats;
  skillSelect?: ReactNode;
  keeperSelect?: ReactNode;
  keeperStats?: KeeperStats | undefined;
  shotLimit?: number;
}) {
  const [tab, select] = useState<'today' | 'history'>('today');
  const [demo, display] = useState(false);
  const [help, show] = useState(false);
  const goalie = role === 'goalie';
  const selected = keeperStats?.active ? keeperStats : stats;
  const title = goalie ? 'Тренировка вратаря' : 'Открытая тренировка';
  useEffect(() => {
    const previous = document.title;
    document.title = title + ' · Ультимейт Хоккей';
    return () => {
      document.title = previous;
    };
  }, [title]);
  const infoButton = tab === 'today' && (
    <button
      type="button"
      className="section-info-btn"
      id="runHelp"
      aria-label="Как играть"
      aria-haspopup="dialog"
      onClick={() => display(true)}
    >
      <Info size={12} />
    </button>
  );
  const startButton = (
    <button
      type="button"
      id="runStart"
      className="btn btn--cta training-start"
      disabled={!enter}
      onClick={enter}
    >
      На лёд
    </button>
  );
  return (
    <div className="gym-screen ice-page" data-role={role}>
      <main className="screen section-scene venue-scene" id="menu" data-exercise="run">
        <div className="section-scene__panorama" aria-hidden="true" />
        <div className="section-scene__shade" />
        <div className="section-scene__page">
          <div className="section-scene__scroll" key={tab}>
            <div>
              <section className="screen mode-shell mode-shell--section-hub">
                <header className="bonus-games-catalog__header">
                  <div className="bonus-games-catalog__heading">
                    <h1 className="bonus-games-catalog__title screen-title-on-arena">{title}</h1>
                    {!goalie && infoButton}
                  </div>
                  {theme && <div className="ice-actions">{theme}</div>}
                </header>
                <div className="exercise-hint-anchor">
                  <SegmentedTabs
                    ariaLabel="Раздел тренировки"
                    items={[
                      { id: 'today', label: 'Тренировка' },
                      { id: 'history', label: 'История' },
                    ]}
                    activeTab={tab}
                    onChange={select}
                  />
                  {tab === 'today' && skillSelect}
                  {tab === 'today' && goalie && (
                    <div className="ice-task">
                      <TaskExample guide={guide} />
                      <strong>{exerciseTitle(guide)}</strong>
                      {infoButton}
                    </div>
                  )}
                  {owner && tab === 'today' && !help && !demo && (
                    <FirstGuide key={owner + guide + (novice ? ':novice' : ':team')} id={guide} owner={owner} partner={!novice} />
                  )}
                </div>
                {tab === 'history' ? (
                  (historyContent ?? <IceHistory history={history} open={!goalie} />)
                ) : (
                  <div className="duel-game-layout">
                    {keeperSelect}
                    <IceStats stats={stats} goalie={goalie} keeperStats={keeperStats} />
                    {settings && (
                      <div className="duel-section" id="runnerSetup">
                        <h2 className="section-label duel-section-title runTitle">
                          Настройки упражнения
                        </h2>
                        <section className="mode-setup-card training-config-card">
                          {settings}
                        </section>
                      </div>
                    )}
                    <div className="duel-section ice-rewards">
                      <h2 className="section-label duel-section-title runTitle">
                        {goalie ? 'Прогресс за полное выполнение' : 'Прогресс за выполнение'}
                      </h2>
                      <section className="mode-setup-card training-config-card">
                        {'forms' in selected && (
                          <IceProgress
                            stats={selected}
                            goalie={goalie || !!keeperStats?.active}
                            joint={!!keeperStats}
                          />
                        )}
                        {children}
                      </section>
                      {startButton}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
        {navigation}
      </main>
      {demo && <ExerciseGuide id={guide} partner={!novice} close={() => display(false)}
        rules={() => { display(false); show(true); }} />}
      {help && (
        <GymDialog title="Как играть" close={() => show(false)}>
          {goalie ? (
            <>
              <p className="modal-copy">
                Чтобы развить скорость, сбивай фишки или проходи слалом. В «Последнем рубеже»
                развивай защиту. Двигай вратаря ползунком и отбивай броски. В упражнении на выносливость бросаешь ты.
                Подгадай момент, чтобы вратарь отбил как можно больше шайб за выбранное время.
              </p>
              <p className="modal-copy">
                Хоккеист отдыхает. Устаёт только вратарь, изнашивается только его экипировка.
                Чем выше нагрузка, тем быстрее он устанет.
              </p>
              <p className="modal-copy">
                Попыток сколько угодно. За день ты можешь набрать до 13 очков на каждый навык.
                Очки за фишки и слалом идут в один лимит по скорости.
              </p>
            </>
          ) : (
            <p className="modal-copy">
              У тебя {shotLimit} бросков в день. Можешь уйти со льда и вернуться позже.{' '}
              {novice
                ? 'Бросай по воротам с клубным вратарём.'
                : 'Перед выходом на лёд выбери вратаря и инвентарь. Со случайным вратарём тренируется только хоккеист. Если выберешь своего, оба получат очки и устанут. Запас спортпитания у них общий.'}
            </p>
          )}
          {!goalie && (
            <p className="modal-copy">
              Чем больше бросков сделаешь, не уходя со льда, тем быстрее растёт выносливость.{' '}
              {OPEN_ENDURANCE_TIERS.map(
                ({ shots, percent }, i) => `${i === 0 ? 'С' : shots === 100 ? 'со' : 'с'} ${shots}-го броска на ${percent}%`,
              ).join(', ')}
              . Бонус действует на все броски серии. На льду можно передохнуть. Если уйдёшь со льда,
              серия прервётся, а прогресс сохранится.
            </p>
          )}
          <p className="modal-copy">
            В прогнозе видно, как вырастет базовый уровень навыка, если выполнишь всё задание.
            В игре на навык влияет и спортивная форма.
          </p>
          <p className="modal-copy">
            Нажми «На лёд», затем «Начать».{' '}
            {goalie
              ? 'Если закончишь раньше, получишь награду за то, что успел сделать.'
              : 'Каждый бросок развивает навыки. Сделай все броски за день, чтобы получить 1 звезду и 1 очко опыта.'}
          </p>
        </GymDialog>
      )}
    </div>
  );
}
