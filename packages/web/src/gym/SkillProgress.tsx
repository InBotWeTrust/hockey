import type { ReactNode } from 'react';
import { SkillIcon, type SkillId } from '../screens/TrainingReward.js';
import { effectiveAmateurSkill } from '@hockey/game-core';
import { progress, skillNumber, forecastValues, levels } from './model.js';

export function SkillProgress({ units }: { units: number }) {
  const { level, current, next, earned } = progress(units);
  if (level === 100) return <div className="caption">Максимальный уровень · 100</div>;
  return (
    <div className="meter">
      <span>Базовый уровень {skillNumber(current)}</span>
      <div
        className="track"
        role="progressbar"
        aria-label="Базовый уровень"
        aria-valuemin={level}
        aria-valuemax={next}
        aria-valuenow={current}
      >
        <div style={{ width: earned * 100 + '%' }} />
      </div>
      <span>{next}</span>
    </div>
  );
}

type SkillRow = {
  id: SkillId;
  name: string;
  units: number;
  gain?: number | undefined;
  form: number;
};

export function ProgressCell({
  before,
  after,
  lowerIsBetter = false,
}: {
  before: number;
  after: number;
  lowerIsBetter?: boolean;
}) {
  const [current, future] = forecastValues(before, after);
  const worse = lowerIsBetter ? after > before : after < before;
  return (
    <td>
      <span>{current}</span>
      {future && (
        <>
          {' '}
          → <strong className={worse ? 'decrease' : undefined}>{future}</strong>
        </>
      )}
    </td>
  );
}

export function SkillTable({
  label,
  rows,
  children,
}: {
  label: string;
  rows: SkillRow[];
  children?: ReactNode;
}) {
  return (
    <table className="training-skills" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Навык</th>
          <th scope="col">{'Базовый\nуровень'}</th>
          <th scope="col">{'С учётом\nформы'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, name, units, gain = 0, form }) => {
          const { before, after } = levels(units, gain);
          return (
            <tr key={id}>
              <th scope="row">
                <SkillIcon skill={id} />
                {name}
              </th>
              <ProgressCell before={before} after={after} />
              <ProgressCell
                before={effectiveAmateurSkill(before, form)}
                after={effectiveAmateurSkill(after, form)}
              />
            </tr>
          );
        })}
        {children}
      </tbody>
    </table>
  );
}
