import { formatMs } from '../game/formatTime';
import { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'motion/react';
import { effectiveAmateurSkill, keeperDimensions, zoneFor } from '@hockey/game-core';
import { AccessibleModal } from '../components/AccessibleModal';
import { ZoneGraphic } from '../components/KeeperZone';
import { useAthleteSprite } from '../gym/AthleteCondition';
import { forecastValues, levels } from '../gym/model';
import { labels, seconds, type Plan, type Score } from './drills';
import type { Receipt } from './keeperApi';
import './keeper-result.css';

type Props = {
  plan: Plan;
  receipt: Receipt;
  stopped: boolean;
  protectionBonus?: number | undefined;
  reset: (repeat: boolean) => void;
};

function metrics(plan: Plan, s: Score): [string, string | number][] {
  if (plan.skill === 'defense' || plan.team.enduranceRampMs) {
    return [
      ['Сейвы', s.saves + '/' + s.shots],
      ['Время', plan.team.enduranceRampMs ? formatMs(s.ms) : seconds(s.ms)],
      ['Пропущено', s.shots - s.saves],
    ];
  }
  if (plan.skill === 'endurance')
    return [
      ['Очки', s.points + '/' + plan.target],
      ['Броски', s.shots],
      ['Сейвы', s.saves],
    ];
  return [
    [plan.chase ? 'Фишки' : 'Ворота', s.passed + '/' + plan.target],
    ['Время', seconds(s.ms)],
    plan.chase ? ['Пропущено', s.missed] : ['Удары', s.collisions],
  ];
}

function ProgressRow({
  label,
  before,
  after,
  lower = false,
}: {
  label: string;
  before: number;
  after: number;
  lower?: boolean;
}) {
  const [from, to] = forecastValues(before, after);
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{from}</td>
      <td data-change={!to ? 'same' : after > before !== lower ? 'better' : 'worse'}>
        {to ?? from}
      </td>
    </tr>
  );
}

type Zone = ReturnType<typeof zoneFor>;
function ZoneChange({ from, to }: { from: Zone; to: Zone }) {
  const { src, fallback } = useAthleteSprite(true);
  const reduce = useReducedMotion();
  const [t, setT] = useState(0);
  const changed = from.left !== to.left || from.right !== to.right || from.maxGap !== to.maxGap;
  useEffect(() => {
    if (reduce || !changed) return;
    const animation = animate(0, 1, {
      delay: 0.22,
      duration: 0.85,
      ease: 'easeOut',
      onUpdate: setT,
    });
    return () => animation.stop();
  }, [reduce, changed]);
  const mix = (a: number, b: number) => a + (b - a) * t;
  const zone =
    reduce || !changed
      ? to
      : {
          ...to,
          width: mix(from.width, to.width),
          left: mix(from.left, to.left),
          right: mix(from.right, to.right),
          maxGap: mix(from.maxGap, to.maxGap),
        };
  return (
    <div className="kr-zone">
      <ZoneGraphic zone={zone} sprite={src} fallback={fallback} />
    </div>
  );
}

export function KeeperResult({ plan, receipt, stopped, protectionBonus, reset }: Props) {
  const { score: s } = receipt;
  const { before, after } = levels(receipt.before, receipt.gain);
  const { skill, limit } = plan;
  const defense = skill === 'defense';
  const perfect = defense && s.shots > 0 && s.saves === s.shots;
  const reached =
    skill === 'endurance' ? (!plan.team.enduranceRampMs && s.points >= plan.target) : skill === 'speed' && s.passed >= plan.target;
  const title = stopped
    ? 'Итог тренировки'
    : perfect
      ? 'Отличная серия!'
      : reached
        ? 'Цель достигнута!'
        : defense
          ? 'Итог серии'
          : 'Итог тренировки';
  const { goalie } = plan.team;
  // Compare just the earned progress under identical starting conditions.
  const dimensions = (level: number) =>
    keeperDimensions(
      effectiveAmateurSkill(level, goalie.forms[1]!),
      goalie.fatigue,
      plan.team.protection === undefined ? protectionBonus : (plan.team.protection ?? undefined),
    );
  const from = defense ? zoneFor(plan.team.width, dimensions(before).maxGap, goalie.style) : null;
  const next = defense ? dimensions(after) : null;
  const to = next
    ? zoneFor(
        plan.team.width + (next.width - dimensions(before).width),
        next.maxGap,
        receipt.style ?? goalie.style,
      )
    : null;
  const capped = defense && !stopped && limit && limit.capacity < plan.target;
  const endedAtLimit =
    capped && (defense ? s.shots : skill === 'speed' ? s.passed : s.points) >= limit.capacity;
  return (
    <AccessibleModal title={title} onClose={() => reset(false)} cardClassName="keeper-result">
      <dl className="kr-metrics">
        {metrics(plan, s).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {from && to && <ZoneChange from={from} to={to} />}
      <section aria-label="Прогресс за тренировку" className="kr-progress">
        <h3>Прогресс за тренировку</h3>
        <table>
          <thead>
            <tr>
              <th scope="col">Показатель</th>
              <th scope="col">Было</th>
              <th scope="col">Стало</th>
            </tr>
          </thead>
          <tbody>
            <ProgressRow label={labels[skill]} before={before} after={after} />
            {from && to && (
              <>
                <ProgressRow label="Ширина защиты" before={from.width} after={to.width} />
                <ProgressRow label="Макс. просвет" before={from.maxGap} after={to.maxGap} lower />
              </>
            )}
          </tbody>
        </table>
      </section>
      {capped && !reached && (
        <p className="kr-note">
          {defense && endedAtLimit && `Вратарь выдержал ${s.shots} из ${plan.target} бросков. `}
          {limit.required > 100
            ? 'Снизь нагрузку или дай вратарю отдохнуть.'
            : (defense ? 'Для полной серии' : 'Для выполнения цели') +
              ' нужна ' +
              labels[skill].toLowerCase() +
              ' ' +
              limit.required +
              ' с учётом формы.'}
        </p>
      )}
      <div className="modal-actions">
        <button className="btn btn--cta" onClick={() => reset(true)}>
          Повторить
        </button>
        <button className="btn btn--ghost" onClick={() => reset(false)}>
          К настройкам
        </button>
      </div>
    </AccessibleModal>
  );
}
