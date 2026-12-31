import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { amateurSkillLevel, effectiveAmateurSkill } from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch';
import { AthleteSprite } from '../gym/AthleteCondition';
import { skillNumber } from '../gym/model';
import { ProfileZone } from '../components/KeeperZone';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { SkillIcon } from '../screens/TrainingReward';
import './athlete-card.css';

type Athlete = {
  fatigue: { total: number };
  skills: { units: number; form: { percent: number } }[];
};
type Career = { player: Athlete; goalie: Athlete | null };
const roles = [
  { id: 'player', label: 'Хоккеист' },
  { id: 'goalie', label: 'Вратарь' },
] as const;
const skills = {
  player: [
    ['shot', 'Сила броска'],
    ['speed', 'Скорость'],
    ['endurance', 'Выносливость'],
  ],
  goalie: [
    ['speed', 'Скорость'],
    ['defense', 'Защита'],
    ['endurance', 'Выносливость'],
  ],
} as const;

export function AthleteCard({
  owner,
  children,
}: {
  owner: string;
  children: ReactNode;
}) {
  const [choice, select] = useState('player');
  const query = useQuery({
    queryKey: ['career', owner],
    queryFn: ({ signal }) => apiFetch<Career>('/me/career', { signal }),
    refetchOnMount: 'always',
  });
  const team = query.data;
  if (!team)
    return (
      <section className="profile-detail-card glass">
        {query.isError ? (
          <>
            <p role="alert">Не удалось загрузить показатели.</p>
            <button className="btn btn--ghost" onClick={() => void query.refetch()}>
              Повторить
            </button>
          </>
        ) : (
          <p role="status">Загружаем показатели…</p>
        )}
      </section>
    );
  const role = choice === 'goalie' && team.goalie ? 'goalie' : 'player';
  const athlete = team[role]!;
  const form = athlete.skills.reduce((sum, s) => sum + s.form.percent, 0) / athlete.skills.length;
  const fatigue = athlete.fatigue.total;
  return (
    <>
      {team.goalie && (
        <SegmentedTabs
          ariaLabel="Спортсмен"
          items={[...roles]}
          activeTab={role}
          onChange={select}
        />
      )}
      <section
        className="profile-detail-card glass athlete-card"
        aria-label={role === 'goalie' ? 'Показатели вратаря' : 'Показатели хоккеиста'}
      >
        <div className="athlete-card__condition">
          <AthleteSprite goalie={role === 'goalie'} />
          <div>
            {(
              [
                ['Спортивная форма', form],
                ['Усталость', fatigue],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{skillNumber(value)}%</b>
                <div className="athlete-card__track">
                  <i style={{ width: value + '%' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <table aria-label="Навыки">
          <thead>
            <tr>
              <th>Навык</th>
              <th>
                Базовый
                <br />
                уровень
              </th>
              <th>Форма</th>
              <th>
                С учётом
                <br />
                формы
              </th>
            </tr>
          </thead>
          <tbody>
            {skills[role].map(([id, name], i) => {
              const skill = athlete.skills[i]!;
              const level = amateurSkillLevel(skill.units);
              return (
                <tr key={id}>
                  <th scope="row">
                    <SkillIcon skill={id} />
                    {name}
                  </th>
                  <td>{skillNumber(level)}</td>
                  <td>{skillNumber(skill.form.percent)}%</td>
                  <td>{skillNumber(effectiveAmateurSkill(level, skill.form.percent))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {role === 'goalie' ? <ProfileZone owner={owner} /> : children}
    </>
  );
}
