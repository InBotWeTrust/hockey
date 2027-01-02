import { useQuery } from '@tanstack/react-query';
import {
  closeAmateurFormDay,
  effectiveAmateurSkill,
  keeperDimensions,
  keeperSummary,
  type AmateurForm,
  type ClassicTeam,
} from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch.js';
import { readSetup } from '../practice/keeperApi.js';
import { progress, skillNumber } from '../gym/model.js';
import type { ShotStats } from '../components/ProfileShotStats.js';
import type { ProfileData } from '../screens/profileTypes.js';
import { AthleteProfile, type AthleteView, type ProfileMetricView } from './AthleteProfile.js';

type Athlete = {
  fatigue: { total: number };
  skills: { units: number; form: AmateurForm; load: number; workoutQuality: number }[];
};
type Career = { player: Athlete; goalie: Athlete | null };
const labels = {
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
function athleteView(a: Athlete, role: keyof Career): AthleteView {
  const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
  return {
    fatigue: a.fatigue.total,
    form: mean(a.skills.map((s) => s.form.percent)),
    forecast: mean(
      a.skills.map((s) => closeAmateurFormDay(s.form, s.load, s.workoutQuality).percent),
    ),
    skills: labels[role].map(([id, label], i) => {
      const s = a.skills[i]!;
      const { current, level, earned, next } = progress(s.units);
      return {
        id,
        label,
        base: current,
        form: s.form.percent,
        effective: effectiveAmateurSkill(current, s.form.percent),
        progress: level === 100 ? 100 : earned * 100,
        nextLevel:
          level === 100
            ? 'Максимальный уровень'
            : 'До уровня ' + next + ' осталось ' + skillNumber(next - current),
      };
    }),
  };
}
function zones(team: ClassicTeam) {
  const g = team.goalie;
  const view = ({ width, maxGap }: { width: number; maxGap: number }) => ({ width, gap: maxGap });
  return {
    now: view(keeperSummary(team)),
    bare: view(keeperDimensions(effectiveAmateurSkill(g.levels[1]!, g.forms[1]!), g.fatigue)),
    max: view(keeperDimensions(100, 0, 1)),
  };
}
function metrics(s: ShotStats): ProfileMetricView[] {
  const result: ProfileMetricView[] = [
    {
      kind: 'accuracy',
      label: 'Точность',
      value: s.recentShots ? (100 * s.recentGoals) / s.recentShots : null,
      suffix: '%',
      details: 'Доля голов за последние 1 000 бросков.',
    },
    {
      kind: 'aim',
      label: 'Меткость',
      value: s.aimShots ? s.aim : null,
      suffix: '%',
      details: 'Зависит от сложности бросков и точных попаданий по краям ворот.',
    },
    {
      kind: 'rate',
      label: 'Скорострельность',
      value: s.perMinute,
      suffix: ' гол/мин',
      details:
        'Сколько голов ты забиваешь за минуту активной игры. Паузы и перерывы не учитываются.',
    },
    {
      kind: 'rhythm',
      label: 'Ритм',
      value: s.rhythmPercent,
      suffix: '%',
      details: 'Доля голов в сериях от четырёх подряд. Быстрые серии дают вдвое больше.',
    },
    {
      kind: 'enduranceIndex',
      label: 'Индекс выносливости',
      value: s.index,
      details: 'Учитываем голы и темп во второй половине игры. Берём до десяти игр от трёх минут.',
    },
  ];
  if (s.discipline != null)
    result.push({
      label: 'Дисциплина',
      value: s.discipline,
      suffix: '%',
      details: s.disciplineDetails
        ? `За ${s.disciplineDetails.days} дней ты набрал ${s.disciplineDetails.points} из ${s.disciplineDetails.target} баллов. Сегодня — ${s.disciplineDetails.today} из 3.`
        : 'Учитываем игры и тренировки за последние 28 дней.',
    });
  return result;
}
function status(query: { isError: boolean; refetch: () => Promise<unknown> }) {
  return query.isError ? (
    <div role="alert">
      Не удалось загрузить показатели.{' '}
      <button className="btn btn--ghost" onClick={() => void query.refetch()}>
        Повторить
      </button>
    </div>
  ) : (
    <p role="status">Загружаем показатели…</p>
  );
}
export function CareerProfile({
  profile,
  onOpenRating,
}: {
  profile: ProfileData;
  onOpenRating: (rating: 'goals' | 'accuracy' | 'streak') => void;
}) {
  const owner = profile.id;
  const career = useQuery({
    queryKey: ['career', owner],
    queryFn: ({ signal }) => apiFetch<Career>('/me/career', { signal }),
    refetchOnMount: 'always',
    retry: false,
  });
  const shots = useQuery({
    queryKey: ['profile', owner, 'shot-statistics'],
    queryFn: ({ signal }) => apiFetch<ShotStats>('/me/shot-statistics', { signal }),
    retry: false,
  });
  const goalie = profile.competitionLevel !== 'beginner' ? career.data?.goalie : null;
  const setup = useQuery({
    queryKey: ['keeper-practice', owner, 'locker'],
    queryFn: () => readSetup({}),
    enabled: !!goalie,
    refetchOnMount: 'always',
    retry: false,
  });
  if (!career.data) return status(career);
  const { stats } = profile;
  const statistics: ProfileMetricView[] = [
    { label: 'Броски', value: stats.shots, details: 'Все учтённые броски.' },
    { label: 'Голы', value: stats.goals, rating: 'goals', details: 'Все заброшенные шайбы.' },
    {
      label: 'Реализация',
      value: stats.accuracy,
      suffix: '%',
      rating: 'accuracy',
      details: 'Доля голов за всё время.',
    },
    {
      label: 'Дней подряд',
      value: stats.playStreakDays,
      rating: 'streak',
      details: 'Твоя лучшая серия — ' + (stats.bestPlayStreakDays ?? stats.playStreakDays) + '.',
    },
  ];
  return (
    <AthleteProfile
      onOpenRating={onOpenRating}
      statsStatus={!shots.data ? status(shots) : null}
      zoneStatus={goalie && !setup.data ? status(setup) : null}
      data={{
        player: athleteView(career.data.player, 'player'),
        goalie: goalie
          ? { ...athleteView(goalie, 'goalie'), zones: setup.data ? zones(setup.data.team) : null }
          : null,
        metrics: shots.data ? metrics(shots.data) : [],
        statistics,
        ...(profile.competitionLevel === 'beginner' && profile.amateurQualifyingGoals != null
          ? {
              beginnerProgress: {
                goals: profile.amateurQualifyingGoals,
                required: profile.amateurUnlockGoalsRequired,
              },
            }
          : {}),
      }}
    />
  );
}
