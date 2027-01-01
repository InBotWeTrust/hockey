import { amateurActivity } from '@hockey/game-core';
import { createLucideIcon, Activity, HeartPulse, Shield, Zap } from 'lucide-react';
import { gainLabel, progress, skillGain, skillNumber, skillRange } from '../gym/model.js';
import './training-reward.css';

function rewardText(units: number | undefined, gain: number, preview = true) {
  if (preview && (units === 624000 || (units === undefined && gain === 0))) return 'Максимум';
  if (units === undefined) return gain ? '—' : 'Без изменений';
  return gainLabel(skillGain(units, gain));
}

export function TrainingReward({
  title = 'Награда за тренировку',
  rows,
  preview = true,
}: {
  title?: string;
  rows: { name: string; gain: number; units?: number | undefined }[];
  preview?: boolean;
}) {
  return (
    <section aria-label={title} aria-live="polite" className="training-reward">
      <h3>{title}</h3>
      {rows.map(({ name, gain, units }) => {
        const level = units === undefined ? null : progress(units);
        return (
          <div key={name}>
            <div className="training-reward-row">
              <span>{name}</span>
              <strong>{rewardText(units, gain, preview)}</strong>
            </div>
            {level && level.level < 100 && units !== undefined && (
              <div className="training-reward-level">
                <span>Уровень {skillRange(units, gain)}</span>
                <span className="training-reward-track" aria-hidden="true">
                  <i
                    style={{
                      width: Math.min(100, (level.earned + skillGain(units, gain)) * 100) + '%',
                    }}
                  />
                  <i style={{ width: level.earned * 100 + '%' }} />
                </span>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

const FlyingPuck = createLucideIcon('FlyingPuck', [
  ['path', { d: 'M2 12h3M3.5 16h3.8M7 20h4', key: 'trail' }],
  [
    'ellipse',
    { cx: '14.5', cy: '9', rx: '7', ry: '3.2', transform: 'rotate(-23 14.5 9)', key: 'top' },
  ],
  ['path', { d: 'm8.06 11.74 1.65 3.87a7 3.2 -23 0 0 12.88-5.48l-1.65-3.87', key: 'edge' }],
]);

const skillIcons = {
  shot: FlyingPuck,
  speed: Zap,
  endurance: HeartPulse,
  defense: Shield,
  form: Activity,
};
export type SkillId = keyof typeof skillIcons;
export function SkillIcon({ skill }: { skill: SkillId }) {
  const Icon = skillIcons[skill];
  return <Icon className="training-skill-icon" data-skill={skill} aria-hidden="true" size={22} />;
}
export const openSkills = [
  ['shot', 'Сила броска'],
  ['speed', 'Скорость'],
  ['endurance', 'Выносливость'],
  ['speed', 'Скорость'],
  ['defense', 'Защита'],
  ['endurance', 'Выносливость'],
] as const;

export function OpenGains({ levels }: { levels?: number[] | undefined }) {
  if (!levels) return null;
  return (
    <>
      {[0, 3].map((offset) => {
        if (offset && !levels.slice(offset).some(Boolean)) return null;
        const label = offset ? 'Прогресс вратаря' : 'Прогресс хоккеиста';
        return (
          <section key={offset} aria-label={label}>
            <p className="modal-copy">{label}</p>
            <div className="career-gains">
              {openSkills.slice(offset, offset + 3).map(([skill, name], i) => {
                const value = levels[offset + i] ?? 0;
                return (
                  <span key={skill}>
                    {name}
                    <b>{value ? '+' + skillNumber(value) : '0'}</b>
                  </span>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

export const keeperRewardHint =
  'В прогнозе вратарь отбивает все броски. Если забьёшь гол, вратарь получит половину очков за бросок. Если промахнёшься, он не получит очков.';

export function AthleteRewards({
  goalie,
  rows,
  joint = false,
}: {
  joint?: boolean;
  goalie: boolean;
  rows: { id: SkillId; name: string; current: number | undefined; gain?: number }[];
}) {
  return (
    <section
      className="open-reward"
      aria-live="polite"
      aria-label={goalie ? 'Награда вратаря' : 'Награда хоккеиста'}
    >
      <h3>{goalie ? 'Вратарь' : 'Хоккеист'}</h3>
      {joint && <p className="training-rink-hint">{keeperRewardHint}</p>}
      <div className="open-reward-skills">
        {rows.map(({ id, name, current, gain }) => (
          <div key={id} className={gain === undefined ? 'reward-unchanged' : undefined}>
            <SkillIcon skill={id} />
            <span>{name}</span>
            {gain === undefined ? (
              <>
                <span aria-label="Без изменений">—</span>
                {current !== undefined && <small>{skillRange(current, 0)}</small>}
              </>
            ) : (
              <>
                <strong>{rewardText(current, gain)}</strong>
                {current !== undefined && current < 624000 && gain > 0 && (
                  <small>{skillRange(current, gain)}</small>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function openRewardGains(
  shots: number,
  own: boolean,
  playerRewards?: number[],
  goalieRewards?: number[],
) {
  const { skills } = amateurActivity({
    kind: 'open',
    ownGoalie: own,
    shots,
    priorEntryShots: 0,
    activeMs: 1,
  });
  return skills.map((skill, i) =>
    Math.min(skill.units, (i < 3 ? playerRewards : goalieRewards)?.[i % 3] ?? Infinity),
  );
}

export function OpenRewards({
  shots,
  own,
  skillUnits,
  playerRewards,
  goalieRewards,
  focus,
}: {
  shots: number;
  own: boolean;
  skillUnits?: number[] | undefined;
  playerRewards?: number[] | undefined;
  goalieRewards?: number[] | undefined;
  focus?: 'player' | 'goalie';
}) {
  const gains = openRewardGains(shots, own, playerRewards, goalieRewards);
  const goalieOnly = own && focus === 'goalie';
  const athlete = (goalie: boolean) => {
    const offset = goalie ? 3 : 0;
    const rows = openSkills.slice(offset, offset + 3).map(([id, name], i) => ({
      id,
      name,
      current: skillUnits?.[offset + i],
      gain: gains[offset + i]!,
    }));
    return <AthleteRewards goalie={goalie} joint={goalie} rows={rows} />;
  };
  return (
    <div className="training-reward-group">
      {!goalieOnly && athlete(false)}
      {own && focus !== 'player' && athlete(true)}
    </div>
  );
}
