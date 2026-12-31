import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AthleteCondition, AthleteSprite, Meter } from '../gym/AthleteCondition';
import { formatHms } from '../city/GameHub';
import { useTrainingSessionStore } from '../stores/trainingSessionStore';
import { FoldHorizontal, UnfoldHorizontal } from 'lucide-react';
import { amateurSkillLevel, effectiveAmateurSkill, keeperDimensions } from '@hockey/game-core';
import { GymDialog, Pair } from '../gym/GymDialog';
import { ProgressCell, SkillProgress, SkillTable } from '../gym/SkillProgress';
import { fmt, levels, skillNumber } from '../gym/model';
import { fatiguePercent } from './fatigue';
import { keeperRewardHint, openSkills } from '../screens/TrainingReward';

type SingleSkill = { skill: string; units: number; form: number };
type OpenSkills = {
  gains?: readonly (number | undefined)[];
  units: readonly number[];
  forms: readonly number[];
};
type Condition = {
  keeper?: { protectionBonus?: number | undefined; fatigueAfter: number };
  fatigue: number;
  gear?: ReactNode;
};
export type Stats = Condition & (SingleSkill | OpenSkills);
export type KeeperStats = Condition &
  OpenSkills & { active: boolean; select: (goalie: boolean) => void };

export function IceStats({
  stats,
  goalie,
  keeperStats,
}: {
  stats: Stats;
  goalie: boolean;
  keeperStats?: KeeperStats | undefined;
}) {
  const drag = useRef<{ id: number; x: number; y: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  const keeper = keeperStats?.active ?? false;
  const labels = ['Показатели хоккеиста', 'Показатели вратаря'] as const;
  return (
    <section className="duel-section ice-stats" aria-labelledby="statsTitle">
      <div className="ice-stats-heading">
        <h2
          className="section-label duel-section-title runTitle"
          id="statsTitle"
          aria-live="polite"
        >
          {keeperStats ? labels[keeper ? 1 : 0] : 'Показатели'}
        </h2>
        {keeperStats && (
          <div className="ice-athlete-dots" role="group" aria-label="Чьи показатели">
            {labels.map((label, index) => (
              <button
                type="button"
                key={label}
                aria-label={label}
                aria-pressed={keeper === (index === 1)}
                onClick={() => keeperStats.select(index === 1)}
              />
            ))}
          </div>
        )}
      </div>
      {keeperStats ? (
        <div
          className="ice-swipe"
          data-athlete={keeper ? 'goalie' : 'player'}
          onDragStart={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (
              !event.isPrimary ||
              event.button !== 0 ||
              !event.currentTarget.contains(event.target as Node)
            )
              return;
            suppressClick.current = false;
            drag.current = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              horizontal: false,
            };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (!start.horizontal) {
              if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
                drag.current = null;
                return;
              }
              if (Math.abs(dx) < 10 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
              start.horizontal = true;
              suppressClick.current = true;
              event.currentTarget.setPointerCapture?.(start.id);
            }
            const towardNext = keeper ? dx > 0 : dx < 0;
            const shift = Math.min(64, Math.abs(dx) * (towardNext ? 0.55 : 0.12));
            event.currentTarget.style.setProperty('--swipe-x', Math.sign(dx) * shift + 'px');
          }}
          onPointerUp={(event) => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            drag.current = null;
            event.currentTarget.style.removeProperty('--swipe-x');
            const dx = event.clientX - start.x;
            if (
              start.horizontal &&
              Math.abs(dx) >= 40 &&
              Math.abs(dx) > Math.abs(event.clientY - start.y)
            )
              keeperStats.select(dx < 0);
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.id !== event.pointerId) return;
            drag.current = null;
            event.currentTarget.style.removeProperty('--swipe-x');
          }}
          onPointerCancel={(event) => {
            drag.current = null;
            event.currentTarget.style.removeProperty('--swipe-x');
          }}
          onClickCapture={(event) => {
            if (suppressClick.current && event.detail !== 0) {
              suppressClick.current = false;
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <AthleteStats
            key={keeper ? 'goalie' : 'player'}
            stats={keeper ? keeperStats : stats}
            goalie={keeper}
            joint
          />
        </div>
      ) : (
        <AthleteStats stats={stats} goalie={goalie} joint={false} />
      )}
    </section>
  );
}

function ResetTimer({ resetAt }: { resetAt: string }) {
  const deadline = Date.parse(resetAt);
  const [now, setNow] = useState(Date.now);
  const refresh = useTrainingSessionStore((state) => state.refresh);
  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) {
        window.clearInterval(id);
        void refresh();
      }
    };
    const id = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(id);
  }, [deadline, refresh]);
  return (
    <strong role="timer" aria-label="До обновления">
      {formatHms(deadline - now)}
    </strong>
  );
}

export function DailyShots({
  taken,
  limit,
  goals,
  resetAt,
}: {
  taken: number;
  limit: number;
  goals: number;
  resetAt: string;
}) {
  const accuracy = taken ? (100 * goals) / taken : 0;
  return (
    <div className="ice-daily-shots">
      <div>
        <span>Броски</span>
        <strong>
          {taken} из {limit}
        </strong>
      </div>
      <div>
        <span>Точность</span>
        <strong>
          {taken ? accuracy.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%' : '—'}
        </strong>
      </div>
      <div>
        <span>До обновления</span>
        <ResetTimer resetAt={resetAt} />
      </div>
    </div>
  );
}

function KeeperDimensions({ stats }: { stats: Condition & OpenSkills }) {
  if (!stats.keeper) return null;
  const { protectionBonus, fatigueAfter } = stats.keeper;
  const { before, after } = levels(stats.units[1]!, stats.gains?.[1] ?? 0);
  const form = stats.forms[1]!;
  const base = keeperDimensions(before, 0);
  const future = keeperDimensions(after, 0);
  const current = keeperDimensions(
    effectiveAmateurSkill(before, form),
    stats.fatigue,
    protectionBonus,
  );
  const projected = keeperDimensions(
    effectiveAmateurSkill(after, form),
    fatigueAfter,
    protectionBonus,
  );
  return (
    <>
      <tr className="keeper-dimension">
        <th scope="row">
          <UnfoldHorizontal aria-hidden="true" />
          Ширина защиты
        </th>
        <ProgressCell before={base.width} after={future.width} />
        <ProgressCell before={current.width} after={projected.width} />
      </tr>
      <tr className="keeper-dimension">
        <th scope="row" aria-label="Максимальный просвет" title="Максимальный просвет">
          <FoldHorizontal aria-hidden="true" />
          Макс. просвет
        </th>
        <ProgressCell before={base.maxGap} after={future.maxGap} lowerIsBetter />
        <ProgressCell before={current.maxGap} after={projected.maxGap} lowerIsBetter />
      </tr>
    </>
  );
}

export function IceProgress({
  stats,
  goalie,
  joint = false,
}: {
  stats: Condition & OpenSkills;
  goalie: boolean;
  joint?: boolean;
}) {
  const offset = goalie ? 3 : 0;
  return (
    <section aria-live="polite" aria-label={goalie ? 'Награда вратаря' : 'Награда хоккеиста'}>
      <SkillTable
        label={goalie ? 'Навыки вратаря' : 'Навыки хоккеиста'}
        rows={openSkills.slice(offset, offset + 3).map(([id, name], index) => {
          const units = stats.units[index]!;
          return {
            id,
            name,
            units,
            gain: stats.gains?.[index],
            form: stats.forms[index]!,
          };
        })}
      >
        {goalie && <KeeperDimensions stats={stats} />}
      </SkillTable>
      {joint && goalie && stats.gains?.length ? (
        <p className="training-rink-hint">{keeperRewardHint}</p>
      ) : null}
    </section>
  );
}

function AthleteStats({ stats, goalie, joint }: { stats: Stats; goalie: boolean; joint: boolean }) {
  const name = goalie ? 'Вратарь' : 'Хоккеист';
  const [detail, show] = useState<'form' | 'fatigue'>();
  const { fatigue } = stats;
  const forms = 'forms' in stats ? stats.forms : [stats.form];
  const form = Math.min(...forms);
  const highest = Math.max(...forms);
  const offset = goalie ? 3 : 0;
  return (
    <>
      <div
        id="runnerInfo"
        role="group"
        aria-label={name}
        className="mode-info-card training-info-card ice-athlete"
      >
        {!('forms' in stats) && (
          <div className="heroGoal">
            <AthleteSprite goalie={goalie} />
            <div className="enduranceSummary">
              <div className="goalTitle">
                <b>{stats.skill} с учётом формы</b>
                <strong className="ice-power-stat">
                  {fmt(effectiveAmateurSkill(amateurSkillLevel(stats.units), form))}
                </strong>
              </div>
              <SkillProgress units={stats.units} />
            </div>
          </div>
        )}
        <AthleteCondition
          goalie={goalie}
          showSprite={'forms' in stats}
          form={form}
          highest={highest}
          fatigue={fatigue}
          fatigueLabel={fatiguePercent(fatigue)}
          show={show}
        />
        {stats.gear}
      </div>
      {detail === 'form' && (
        <GymDialog title="Спортивная форма" close={() => show(undefined)}>
          <section id="formDetails">
            {'forms' in stats ? (
              openSkills.slice(offset, offset + 3).map(([id, label], index) => (
                <Pair key={id} label={label}>
                  {fmt(stats.forms[index]!)}%
                </Pair>
              ))
            ) : (
              <>
                <Pair label="Текущая форма">{fmt(form)}%</Pair>
                <Pair label={stats.skill + ' с учётом формы'}>
                  {fmt(effectiveAmateurSkill(amateurSkillLevel(stats.units), form))}
                </Pair>
                <Pair label="При максимальной форме">
                  {skillNumber(amateurSkillLevel(stats.units))}
                </Pair>
              </>
            )}
            <p className="modal-copy">
              Форма обновляется по итогам дня. Уровень навыка сохраняется.
            </p>
          </section>
        </GymDialog>
      )}
      {detail === 'fatigue' && (
        <GymDialog title="Общая усталость" close={() => show(undefined)}>
          <section id="dailyDetails">
            <div className="dailyMeter">
              <Meter value={fatigue} label="Усталость" />
              <strong>{fatiguePercent(fatigue)}</strong>
            </div>
            <p className="modal-copy">
              {goalie && !joint
                ? 'На индивидуальной тренировке устаёт только вратарь.'
                : 'При игре со своим вратарём устают оба. Со случайным вратарём устаёт только хоккеист.'}{' '}
              Усталость снижается во время отдыха.
            </p>
          </section>
        </GymDialog>
      )}
    </>
  );
}
