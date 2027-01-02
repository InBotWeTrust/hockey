import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import './ProfileShotStats.css';

export interface ShotStats {
  recentShots: number;
  recentGoals: number;
  rhythmPercent: number | null;
  rateShots: number;
  rateGoals: number;
  rate: number | null;

  indexGames: number;
  bestIndex: number | null;
  disciplineDetails: { points: number; target: number; today: number; days: number } | null;
  aim: number;
  aimShots: number;
  shots: number;
  goals: number;
  edge: number;
  precise: number;
  best: number;
  rhythm: number;
  index: number | null;
  perMinute: number | null;
  discipline: number | null;
}

const format = (n: number | null) =>
  n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

export function ProfileShotStats({ userId, total }: { userId: string; total: number }) {
  const query = useQuery({
    queryKey: ['profile', userId, 'shot-statistics'],
    queryFn: () => apiFetch<ShotStats>('/me/shot-statistics'),
  });
  const stats = query.data;
  return (
    <>
      <section className="profile-detail-card glass profile-shot-stats">
        <h2>Броски в матчах</h2>
        {!stats &&
          (query.isError ? (
            <div role="alert">
              <p>Не удалось загрузить показатели.</p>
              <button type="button" className="btn btn--ghost" onClick={() => void query.refetch()}>
                Повторить
              </button>
            </div>
          ) : (
            <p>Загружаем показатели…</p>
          ))}
        {stats && (
          <>
            <p>
              Ежедневная игра, дуэли и турниры. Бонусные игры учитываем отдельно в скорострельности
              и индексе выносливости.
            </p>
            {!stats.shots &&
            !stats.aimShots &&
            !stats.recentShots &&
            !stats.rateShots &&
            !stats.indexGames ? (
              <p>Подробности появятся после первых учтённых бросков.</p>
            ) : (
              stats.shots > 0 &&
              stats.shots < total && (
                <p>
                  Броски с подробной статистикой — {format(stats.shots)} из {format(total)}.
                </p>
              )
            )}
            <dl>
              <div>
                <dt>Текущая точность</dt>
                <dd>
                  {stats.recentShots
                    ? format((100 * stats.recentGoals) / stats.recentShots) + '%'
                    : '—'}
                </dd>
                <small>
                  Голы за последние 1 000 бросков · {format(stats.recentGoals)} из{' '}
                  {format(stats.recentShots)}
                </small>
              </div>
              {stats.aimShots > 0 && (
                <div>
                  <dt>Меткость</dt>
                  <dd>{format(stats.aim)}%</dd>
                  <small>
                    Чем выше меткость, тем тоньше штанги. С 40% между щитками вратаря появляется
                    просвет.
                  </small>
                  <small>
                    Голы на 1,4, 1,6 и 1,7 дают по 1 баллу, на 1,8 и 2,0 — по 2. Учитываем сложность
                    режима и все броски. Последние броски влияют сильнее.
                  </small>
                  {stats.aimShots < 1000 && (
                    <small>
                      Учтено {format(stats.aimShots)} из 1 000 бросков. Пока что действует{' '}
                      {format(stats.aimShots / 10)}% от расчётной меткости.
                    </small>
                  )}
                </div>
              )}
              {stats.shots > 0 && (
                <>
                  <div className="profile-shot-stats__part">
                    <dt>Голы на 1,8</dt>
                    <dd>{format(stats.edge)}</dd>
                  </div>
                  <div className="profile-shot-stats__part">
                    <dt>Голы на 2,0</dt>
                    <dd>{format(stats.precise)}</dd>
                  </div>
                </>
              )}
              <div>
                <dt>Скорострельность</dt>
                <dd>{stats.perMinute == null ? '—' : format(stats.perMinute) + ' гол/мин'}</dd>
                <small>
                  Учтено бросков — {format(stats.rateShots)} из 1 000. Голов —{' '}
                  {format(stats.rateGoals)}.
                </small>
                <small>
                  Считаем активное время в матчах и бонусных играх «Скорость», «Выносливость» и
                  «Ритм». Паузы после бросков и перерывы не входят.
                </small>
                {stats.rate != null && (
                  <small>Оценка {format(stats.rate)} из 100. Максимум за 55 голов в минуту.</small>
                )}
              </div>
              <div>
                <dt>Голы подряд</dt>
                <dd>{format(stats.best)}</dd>
                <small>
                  Лучшая серия за один период. С ограничением до двух касаний борта между голами —{' '}
                  {stats.rhythm || '—'}.
                </small>
              </div>
              <div>
                <dt>Ритм</dt>
                <dd>{stats.rhythmPercent == null ? '—' : format(stats.rhythmPercent) + '%'}</dd>
                <small>
                  Считаем долю голов в сериях от четырёх подряд. Серии с двумя касаниями борта или
                  меньше между голами дают вдвое больше. Учтено бросков —{' '}
                  {format(stats.recentShots)}.
                </small>
              </div>
              <div>
                <dt>Индекс выносливости</dt>
                <dd>{format(stats.index)}</dd>
                <small>
                  Игры от трёх минут без перерыва, включая бонусную «Выносливость» ·{' '}
                  {stats.indexGames} из 10. Учитываем голы и сохранение темпа во второй половине.
                </small>
                {stats.bestIndex != null && (
                  <small>Лучший результат · {format(stats.bestIndex)}</small>
                )}
              </div>
            </dl>
          </>
        )}
      </section>
      {stats?.discipline != null && (
        <section className="profile-detail-card glass profile-shot-stats">
          <dl>
            <div>
              <dt>Дисциплина</dt>
              <dd>{format(stats.discipline)}%</dd>
              <small>Учитываем игры и тренировки за последние 28 дней.</small>
              {stats.disciplineDetails && (
                <small>
                  За {stats.disciplineDetails.days} дн. · {format(stats.disciplineDetails.points)}{' '}
                  из {format(stats.disciplineDetails.target)} · сегодня{' '}
                  {format(stats.disciplineDetails.today)} из 3
                </small>
              )}
            </div>
          </dl>
        </section>
      )}
    </>
  );
}
