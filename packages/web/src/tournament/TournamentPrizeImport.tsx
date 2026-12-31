import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import { GlassSelect } from '../components/GlassSelect.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import { FundingSummary, type Plan, type Tour, type Amount } from '../admin/TournamentBudget.js';

type Approval = { revision: number; tour: Tour; plans: Plan[] };
type Reward = Amount & { place: number; experience: number };

export function replaceAmounts(current: Reward[], prizes: Amount[]) {
  const rows = prizes.map(({ coins, stars }, i) => ({
    place: i + 1,
    coins,
    stars,
    experience: current.find((row) => row.place === i + 1)?.experience ?? 0,
  }));
  for (const row of current) {
    if (row.place > prizes.length && row.experience) rows.push({ ...row, coins: 0, stars: 0 });
  }
  return rows;
}

type Props = {
  limit: number;
  fee: number;
  size: number;
  wins: number[];
  headToHead: boolean;
  games: number;
  disabled: boolean;
  onApply: (regular: Amount[], playoff: Amount[]) => void;
};
export function TournamentPrizeImport(props: Props) {
  const [open, setOpen] = useState(false);
  const [revision, pick] = useState('');
  const [selection, select] = useState<string>();
  const query = useQuery({
    queryKey: ['admin', 'economy', 'tournament-approvals'],
    queryFn: () => apiFetch<{ approvals: Approval[] }>('/admin/economy/tournament-approvals'),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const list = query.data?.approvals ?? [];
  const approved = list.find((a) => String(a.revision) === revision) ?? list[0];
  const tour = approved?.tour;
  const series = selection ?? (tour?.fullPath ? '2' : '1');
  const plan = approved?.plans[Number(series)];
  const regular = plan?.stages.find((s) => s.key === 'regular')?.prizes;
  const playoff = plan?.stages.find((s) => s.key === 'playoff')?.prizes;
  if (!open)
    return (
      <button
        type="button"
        className="admin-compact-btn"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        Из утверждённого расчёта
      </button>
    );
  return (
    <div className="tournament-admin-note tour-import">
      <strong>Утверждённые расчёты</strong>
      {query.isFetching ? (
        <span>Загрузка…</span>
      ) : query.isError ? (
        <>
          <span role="alert">Не удалось загрузить расчёты.</span>
          <button type="button" className="admin-compact-btn" onClick={() => void query.refetch()}>
            Повторить загрузку
          </button>
        </>
      ) : !approved || !tour || !plan || !regular || !playoff ? (
        <span>Утверди расчёт в разделе «Экономика карьеры» → «Турнир».</span>
      ) : (
        <>
          <GlassSelect
            ariaLabel="Утверждённый расчёт"
            value={String(approved.revision)}
            onChange={(value) => {
              pick(value);
              select(undefined);
            }}
            options={list.map((a) => ({
              value: String(a.revision),
              label: '№' + a.revision + ' · ' + a.tour.title,
            }))}
          />
          <SegmentedTabs
            ariaLabel="Длина серии"
            activeTab={series}
            onChange={select}
            items={['Короткая', 'Обычная', 'Длинная'].map((label, i) => ({ label, id: String(i) }))}
          />
          <span>
            Игр в серии · {plan.length}. Фонд · {plan.coins.toLocaleString('ru-RU')} монет и{' '}
            {plan.stars.toLocaleString('ru-RU')} ★
          </span>
          {tour.cover && (
            <small>
              {tour.fullPath ? 'Покрытие за весь турнир' : 'Покрытие по этапам'} ·{' '}
              {tour.cover.join(' / ')}%
            </small>
          )}
          <FundingSummary limit={props.limit} fee={props.fee} {...plan} />
          {tour.fee !== props.fee && (
            <span role="alert">
              Взнос в расчёте {tour.fee}, в черновике {props.fee} монет.
            </span>
          )}
          {(tour.participantLimit !== props.limit ||
            tour.rounds !== Math.log2(props.size) ||
            props.wins.some((n) => n !== tour.wins) ||
            tour.days !== props.games ||
            !!tour.headToHead !== props.headToHead ||
            tour.daily ||
            (!tour.bronze && props.size >= 4)) && (
            <span role="alert">
              Условия отличаются. Лимит в расчёте · {tour.participantLimit ?? '—'},{' '}
              {tour.daily
                ? 'зачёт ежедневки'
                : tour.headToHead
                  ? 'очная регулярка'
                  : 'отдельная Классика'}
              , игр · {tour.days}. Раундов · {tour.rounds}, до {tour.wins} побед. Бронза ·{' '}
              {tour.bronze && tour.rounds > 1 ? 'да' : 'нет'}.
            </span>
          )}
          <details>
            <summary>Призы по местам</summary>
            {plan.stages.map((stage) => (
              <div key={stage.key}>
                <b>{stage.key === 'regular' ? 'Регулярка' : 'Плей-офф'}</b>
                {stage.prizes.map((p, i) => (
                  <div key={i}>
                    {i + 1}-е · {p.coins} монет и {p.stars} ★
                  </div>
                ))}
              </div>
            ))}
          </details>
          <span>
            Монеты и звёзды обоих этапов заменятся. Для мест вне расчёта они обнулятся. Опыт и взнос
            сохранятся. Черновик сохраняется автоматически.
          </span>
          {regular.length > props.limit || playoff.length > props.size ? (
            <span role="alert">Призовых мест больше, чем участников или мест в сетке.</span>
          ) : (
            <button
              type="button"
              className="admin-compact-btn admin-compact-btn--primary"
              disabled={props.disabled}
              onClick={() => {
                props.onApply(regular, playoff);
                setOpen(false);
              }}
            >
              Перенести в черновик
            </button>
          )}
        </>
      )}
      <button type="button" className="admin-compact-btn" onClick={() => setOpen(false)}>
        Закрыть расчёты
      </button>
    </div>
  );
}
