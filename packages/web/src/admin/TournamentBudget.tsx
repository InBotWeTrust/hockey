import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import { formatRussianCount } from '../lib/russianPlural.js';
import { GlassSelect } from '../components/GlassSelect.js';
import './tournamentBudget.css';

export type Amount = { coins: number; stars: number };
export type Stage = {
  key: string;
  games: number;
  cost: number;
  wear: number;
  tiers?: Amount[];
  prizes: (Amount & { coverage: number | null })[];
};
export type Plan = Amount & { length: number; stages: Stage[] };
export type Tour = {
  title: string;
  fee: number;
  participantLimit?: number;
  headToHead?: boolean;
  days: number;
  rounds: number;
  wins: number;
  shots: number;
  playShots: number;
  daily: boolean;
  bronze: boolean;
  fullPath?: boolean;
  cover: number[];
  regular: number[];
  playoff: number[];
};
export type Receipt = {
  id: string;
  title: string;
  participants: number;
  paid: number;
  coins: number;
};
const number = (n: number) => n.toLocaleString('ru-RU');
const fundValue = (coins: number, stars: number) => coins + stars * 50;
const none = { coins: 0, stars: 0 };
const add = (a: Amount, b: Amount) => ({ coins: a.coins + b.coins, stars: a.stars + b.stars });

// Stars can replace only the consumed gear. They cannot reimburse a coin-only fee.
export function coverage(fee: number, wear: Amount, prize: Amount) {
  const cost = fee + wear.coins;
  const covered =
    prize.coins + (wear.stars ? Math.min(1, prize.stars / wear.stars) * wear.coins : 0);
  const short = Math.max(0, Math.ceil(cost - covered - 1e-8));
  if (!cost) return { percent: null, short };
  const percent = Math.round((covered * 100) / cost);
  return { percent: short ? Math.min(percent, 99) : percent, short };
}

export function FundBalance({ collected, coins, stars }: Amount & { collected: number }) {
  const remaining = collected - coins;
  const net = collected - fundValue(coins, stars);
  return (
    <div className="tour-balance">
      <div data-deficit={remaining < 0}>
        <span>{remaining < 0 ? 'Дефицит монет' : 'Остаток монет'}</span>
        <b>{number(Math.abs(remaining))}</b>
      </div>
      <div data-deficit={net < 0}>
        <span>{net < 0 ? 'Дефицит' : 'Остаток'} с учётом звёзд</span>
        <b>{number(Math.abs(net))}</b>
      </div>
      <small>Для оценки фонда 1 ★ = 50 монет</small>
    </div>
  );
}

export function FundingSummary({
  limit,
  fee,
  coins,
  stars,
}: Amount & { limit: number; fee: number }) {
  const collected = limit * fee;
  const total = fundValue(coins, stars);
  const required = fee > 0 ? Math.ceil(total / fee) : null;
  return (
    <>
      <span>
        Взносы при полном наборе ({number(limit)} чел.) · {number(collected)} монет
      </span>
      <FundBalance collected={collected} coins={coins} stars={stars} />
      {total > 0 && (
        <small>
          {required === null
            ? 'Бесплатный вход · весь фонд за счёт организатора'
            : 'Для покрытия фонда · ' + formatRussianCount(required, 'взнос', 'взноса', 'взносов')}
        </small>
      )}
    </>
  );
}

export function TournamentReceipts({
  onSelect,
}: {
  onSelect: (value: Receipt | undefined) => void;
}) {
  const [id, select] = useState('');
  const query = useQuery({
    queryKey: ['admin', 'economy', 'tournament-fees'],
    queryFn: () => apiFetch<{ tournaments: Receipt[] }>('/admin/economy/tournament-fees'),
    retry: false,
    enabled: false,
  });
  const rows = query.data?.tournaments;
  async function refresh() {
    onSelect(undefined);
    const result = await query.refetch();
    const selected = result.isError ? undefined : result.data?.tournaments.find((t) => t.id === id);
    if (!selected) select('');
    onSelect(selected);
  }
  return (
    <div className="glass">
      <strong>Фактические взносы</strong>
      <p>
        Сравни фонд с оплатами выбранного турнира после возвратов. Сравнение не сохраняется в
        расчёте.
      </p>
      {query.isFetching ? null : query.isError ? (
        <p role="alert">Не удалось загрузить взносы.</p>
      ) : (
        rows &&
        (rows.length ? (
          <GlassSelect
            ariaLabel="Турнир для сравнения"
            value={id}
            options={[
              { value: '', label: 'Только прогноз' },
              ...rows.map((t) => ({
                value: t.id,
                label: t.title + ' · ' + number(t.coins) + ' монет',
              })),
            ]}
            onChange={(value) => {
              select(value);
              onSelect(rows.find((t) => t.id === value));
            }}
          />
        ) : (
          <p>Нет турниров для сравнения.</p>
        ))
      )}
      <button className="btn btn--ghost" disabled={query.isFetching} onClick={() => void refresh()}>
        {query.isFetching
          ? 'Загрузка…'
          : query.isError
            ? 'Повторить загрузку'
            : rows
              ? 'Обновить взносы'
              : 'Загрузить взносы'}
      </button>
    </div>
  );
}

export function TournamentBreakdown({
  plan,
  tour,
  receipt,
}: {
  plan: Plan;
  tour: Tour;
  receipt?: Receipt | undefined;
}) {
  const [regular, playoff] = plan.stages;
  const [seed, setSeed] = useState('');
  if (!regular?.tiers || !playoff?.tiers || !tour.participantLimit)
    return <p>Архивный расчёт. Сохрани новую версию для сравнения классов.</p>;
  const limit = tour.participantLimit,
    bracket = 2 ** tour.rounds;
  const rank = Number(seed) || bracket;
  const prior = regular.prizes[rank - 1] ?? none;
  const options = Array.from({ length: Math.min(regular.prizes.length, bracket) }, (_, i) => ({
    value: String(i + 1),
    label: i + 1 + '-е место',
  }));
  if (bracket > regular.prizes.length)
    options.push({ value: String(bracket), label: 'Без приза за регулярку' });
  const costs = regular.tiers.map((r, i) => add(r, playoff.tiers![i]!));
  return (
    <div className="tour-breakdown">
      <FundingSummary limit={limit} fee={tour.fee} {...plan} />
      {receipt && (
        <>
          <strong>{receipt.title} · фактические взносы</strong>
          <span>
            Участников {number(receipt.participants)} · оплатили {number(receipt.paid)} ·{' '}
            {number(receipt.coins)} монет
          </span>
          <FundBalance collected={receipt.coins} {...plan} />
        </>
      )}
      <details>
        <summary>Покрытие за регулярку</summary>
        <CoverageTable fee={tour.fee} costs={regular.tiers} prizes={regular.prizes} />
      </details>
      <strong>Весь турнир · взнос и износ</strong>
      <span>Место после регулярки</span>
      <GlassSelect
        ariaLabel="Место после регулярки"
        value={String(rank)}
        options={options}
        onChange={setSeed}
      />
      <span>
        За регулярку · {number(prior.coins)} монет и {number(prior.stars)} ★
      </span>
      <CoverageTable
        fee={tour.fee}
        costs={costs}
        prizes={playoff.prizes.map((p) => add(p, prior))}
      />
      <small>
        В строках указано место в плей-офф. Под процентом показано, сколько монет не хватает. Звёзды
        покрывают только износ.
      </small>
    </div>
  );
}

function CoverageTable({ fee, costs, prizes }: { fee: number; costs: Amount[]; prizes: Amount[] }) {
  return (
    <table className="tour-coverage">
      <thead>
        <tr>
          <th>Место</th>
          <th>Обычный</th>
          <th>Улучшенный</th>
          <th>Элитный</th>
        </tr>
      </thead>
      <tbody>
        {prizes.map((p, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}-е</th>
            {costs.map((w, j) => {
              const { percent, short } = coverage(fee, w, p);
              return (
                <td key={j} data-deficit={short > 0}>
                  {percent === null ? '—' : percent + '%'}
                  {short > 0 && <small>−{number(short)}</small>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
