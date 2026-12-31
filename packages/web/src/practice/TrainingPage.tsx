import { OPEN_ENDURANCE_TIERS } from '@hockey/game-core';
import { useEffect, useState, type ReactNode } from 'react';
import { Info, ArrowLeft, Shield, Shirt, GraduationCap, CalendarDays } from 'lucide-react';
import { useGameMenu } from '../city/GameMenuContext';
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
  const { setShortcutHost } = useGameMenu();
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
              <Shirt />
            </span>
            <span>Открытая</span>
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
            <button type="button" role="tab" aria-selected={false} onClick={course}>
              <span className="section-scene__icon">
                <GraduationCap />
              </span>
              <span>Начальные</span>
            </button>
          )}
        </div>
        <div className="shortcut-dock" ref={setShortcutHost} />
      </div>
    </section>
  );
}

export function TrainingPage({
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
  inventory,
  shotLimit,
}: NavProps & {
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
  inventory?: ReactNode;
  shotLimit?: number;
}) {
  const [tab, select] = useState<'today' | 'history'>('today');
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
                  </div>
                  <div className="ice-actions">
                    {theme}
                    <button
                      type="button"
                      className="section-info-btn"
                      id="runHelp"
                      aria-label="Как играть"
                      aria-haspopup="dialog"
                      disabled={tab === 'history'}
                      onClick={() => show(true)}
                    >
                      <Info size={12} />
                    </button>
                  </div>
                </header>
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
                      {!inventory && startButton}
                    </div>
                    {inventory && (
                      <div className="duel-section">
                        <h2 className="section-label duel-section-title runTitle">Инвентарь</h2>
                        {inventory}
                        {startButton}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
        {navigation}
      </main>
      {help && (
        <GymDialog title="Как играть" close={() => show(false)}>
          {goalie ? (
            <>
              <p className="modal-copy">
                Выбери навык и задание. На скорости сбивай фишки или проходи слалом. В защите
                перекрывай ворота. На выносливости отбей как можно больше шайб за выбранное время.
              </p>
              <p className="modal-copy">
                Твой хоккеист отдыхает. Только вратарь устаёт и расходует инвентарь. За день можно
                заработать до 13 очков на каждый навык. У фишек и слалома общий лимит скорости.
                Количество попыток не ограничено. Чем выше нагрузка, тем быстрее устаёт вратарь. Если выполнишь часть задания, получишь часть награды.
              </p>
            </>
          ) : (
            <p className="modal-copy">
              На день даётся {shotLimit} бросков. Можно уйти со льда и вернуться позже.{' '}
              {novice
                ? 'Бросай по воротам с клубным вратарём.'
                : 'Перед тренировкой можно сменить вратаря и инвентарь. Если выберешь случайного вратаря, твой отдохнёт. Со своим вратарём тренируются и устают оба. Запас питания общий.'}
            </p>
          )}
          {!goalie && (
            <p className="modal-copy">
              Чем больше бросков сделаешь, не уходя со льда, тем быстрее растёт выносливость.{' '}
              {OPEN_ENDURANCE_TIERS.map(
                ({ shots, percent }, i) => `${i === 0 ? 'С' : 'с'} ${shots}-го броска +${percent}%`,
              ).join(', ')}
              . Бонус действует на все броски серии. На льду можно передохнуть. Если уйдёшь со льда,
              серия прервётся, а прогресс сохранится.
            </p>
          )}
          <p className="modal-copy">
            В награде видно, каким станет базовый уровень, если выполнишь всё задание. В игре навык
            зависит ещё и от спортивной формы.
          </p>
          <p className="modal-copy">
            Нажми «На лёд», затем «Начать».{' '}
            {goalie
              ? 'Если закончишь раньше, засчитаем выполненную часть.'
              : 'Каждый бросок развивает навыки. За весь дневной лимит получишь 1 звезду и 1 очко опыта.'}
          </p>
        </GymDialog>
      )}
    </div>
  );
}
