import { useEffect, useRef, useState } from 'react';
import { formatRussianCount } from '../lib/russianPlural.js';
import { apiFetch } from '../api/apiFetch.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import './careerEconomy.css';

const gearNames: Record<string, string> = {
  stick: 'Клюшка',
  skates: 'Коньки хоккеиста',
  goalie_skates: 'Коньки вратаря',
  goalie_protection: 'Защита вратаря',
  nutrition: 'Питание',
};
const bonusNames: Record<string, string> = {
  stick: 'Скорость шайбы, %',
  skates: 'Допуск у края',
  goalie_skates: 'Потеря ширины',
  goalie_protection: 'Прибавка к ширине',
  nutrition: 'Снижение усталости, %',
};
const titles: Record<string, string> = {
  overall: 'Общий зачёт',
  express: 'Экспресс',
  express_plus: 'Микс',
  classic: 'Классика',
  sniper: 'Снайпер',
  marathon: 'Марафон',
  rhythm: 'Ритм',
};
const tiers = ['Обычный', 'Улучшенный', 'Элитный'];
const currencies = { coins: 'Монеты', stars: 'Звёзды', tokens: 'Жетоны', experience: 'Опыт' };
type Award = Record<keyof typeof currencies, number>;
type Tour = {
  title: string;
  fee: number;
  days: number;
  rounds: number;
  wins: number;
  shots: number;
  playShots: number;
  daily: boolean;
  bronze: boolean;
  cover: number[];
  regular: number[];
  playoff: number[];
};
type Results = {
  length: number;
  coins: number;
  stars: number;
  stages: {
    key: string;
    games: number;
    cost: number;
    wear: number;
    prizes: { stars: number; coins: number; coverage: number | null }[];
  }[];
}[];
type Config = {
  tour: Tour;
  gear: Record<
    string,
    {
      resource: number;
      stars: number;
      coins: number;
      bonus: number;
      available: boolean;
      replacement: boolean;
    }[]
  >;
  funds: Record<string, { enabled: boolean; target: number; awards: Award[] }>;
};
type Cost = { coins: number; stars: number; orders: number; club: number; missingFood: number };
type Report = {
  tournament: Results;
  scenarios: { duels: number; days: number; regularStars: number; free: Cost; tiers: Cost[] }[];
  funds: { scope: string; half: Award }[];
};
type State = {
  approvals: { revision: number; snapshot: { tour: Tour; tournament: Results } }[];
  config: Config;
  id: number;
  report: Report | null;
  history: {
    id: number;
    created_at: string;
    checked_at: string | null;
    effective_month: string | null;
  }[];
};
const format = (n: number) => n.toLocaleString('ru-RU');
const endpoint = '/admin/economy';
function field(label: string, value: number, set: (n: number) => void) {
  return (
    <label key={label}>
      {label}
      <input
        type="number"
        step="any"
        min={0}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  );
}
function TournamentResults({ results }: { results: Results }) {
  return (
    <>
      {results.map((r, i) => (
        <details key={i} className="glass">
          <summary>
            {['Короткая', 'Обычная', 'Длинная'][i]} серия ·{' '}
            {formatRussianCount(r.length, 'игра', 'игры', 'игр')}
          </summary>
          <p>
            Общий фонд · {format(r.coins)} монет и {format(r.stars)} ★
          </p>
          {r.stages.map((stage) => (
            <div key={stage.key}>
              <strong>
                {stage.key === 'regular' ? 'Регулярный этап' : 'Плей-офф'} ·{' '}
                {formatRussianCount(stage.games, 'игра', 'игры', 'игр')}
              </strong>
              <p>
                Износ · {format(stage.wear)} монет
                <br />С учётом взноса · {format(stage.cost)} монет
              </p>
              {stage.prizes.map((prize, index) => (
                <p key={index}>
                  {index + 1}-е · {format(prize.coins)} монет и {format(prize.stars)} ★
                  {prize.coverage === null ? '' : ' · ' + format(prize.coverage) + '%'}
                </p>
              ))}
            </div>
          ))}
        </details>
      ))}
    </>
  );
}
export function CareerEconomy({ back }: { back: () => void }) {
  const [state, show] = useState<State | null>(null),
    [draft, setDraft] = useState<Config | null>(null),
    [tab, select] = useState('gear');
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [confirm, ask] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let live = true;
    void apiFetch<State>(endpoint)
      .then((s) => {
        if (live) show(s);
      })
      .catch(() => {
        if (live) fail('Не удалось загрузить параметры.');
      });
    return () => {
      live = false;
    };
  }, []);
  const cfg = draft ?? state?.config;
  const change = (fn: (c: Config) => void) => {
    if (!cfg || busy) return;
    const copy = structuredClone(cfg);
    fn(copy);
    setDraft(copy);
    ask(false);
    fail('');
  };
  async function send(action: string) {
    if (!state || lock.current) return;
    lock.current = true;
    wait(true);
    fail('');
    ask(false);
    try {
      await apiFetch(endpoint + '/' + action, {
        method: 'POST',
        body: JSON.stringify(
          action === 'draft' ? { base: state.id, config: cfg } : { id: state.id },
        ),
      });
      const next = await apiFetch<State>(endpoint);
      show(next);
      setDraft(null);
      if (action === 'check' && tab !== 'tour') select('report');
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Не удалось сохранить. Проверь версию.');
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const report = draft ? null : state?.report;
  const month = state?.history[0]?.effective_month;
  return (
    <section className="career-economy">
      <button type="button" className="chip" onClick={back} disabled={busy}>
        Назад
      </button>
      <div className="section-label">Экономика карьеры</div>
      {error && <p role="alert">{error}</p>}
      {!state && !error && <p>Загрузка…</p>}
      {cfg && state && (
        <>
          <SegmentedTabs
            ariaLabel="Параметры экономики"
            items={[
              { id: 'gear', label: 'Инвентарь' },
              { id: 'funds', label: 'Фонды' },
              { id: 'tour', label: 'Турнир' },
              { id: 'report', label: 'Расчёт' },
              { id: 'history', label: 'Журнал' },
            ]}
            activeTab={tab}
            onChange={(next) => {
              ask(false);
              select(next);
            }}
            scrollable
          />
          <div className="glass">
            <strong>
              {draft
                ? 'Несохранённые изменения'
                : month
                  ? 'Версия №' + state.id + ' · с ' + month
                  : state.id
                    ? 'Версия №' + state.id + (report ? ' · проверена' : ' · черновик')
                    : 'Базовые параметры'}
            </strong>
            <p>
              Публикация меняет магазин, замены, бонусы и призы с начала следующего месяца по
              Москве. До его начала можно опубликовать новую версию.
            </p>
            {(draft || !state.id) && (
              <button className="btn btn--cta" disabled={busy} onClick={() => void send('draft')}>
                Сохранить черновик
              </button>
            )}
            {!draft && state.id > 0 && !report && (
              <button className="btn btn--cta" disabled={busy} onClick={() => void send('check')}>
                Проверить расчёт
              </button>
            )}
            {report && !month && tab !== 'tour' && (
              <button
                className="btn btn--cta"
                disabled={busy}
                onClick={() => (confirm ? void send('publish') : ask(true))}
              >
                {confirm ? 'Подтвердить публикацию' : 'Опубликовать на следующий месяц'}
              </button>
            )}
            {confirm && tab !== 'tour' && (
              <button className="btn btn--ghost" onClick={() => ask(false)}>
                Отмена
              </button>
            )}
          </div>
          {tab === 'gear' &&
            Object.entries(gearNames).map(([slot, title]) => (
              <details key={slot} className="glass">
                <summary>{title}</summary>
                {cfg.gear[slot]!.map((item, i) => (
                  <fieldset key={i} disabled={busy}>
                    <legend>{tiers[i]}</legend>
                    {field(
                      slot === 'nutrition'
                        ? 'Ресурс, мин'
                        : slot === 'stick' || slot === 'goalie_protection'
                          ? 'Броски'
                          : 'Дистанция',
                      item.resource,
                      (n) => change((c) => (c.gear[slot]![i]!.resource = n)),
                    )}
                    {field(bonusNames[slot]!, item.bonus, (n) =>
                      change((c) => (c.gear[slot]![i]!.bonus = n)),
                    )}
                    {field('Звёзды', item.stars, (n) =>
                      change((c) => (c.gear[slot]![i]!.stars = n)),
                    )}
                    {field('Монеты', item.coins, (n) =>
                      change((c) => (c.gear[slot]![i]!.coins = n)),
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={item.available}
                        onChange={() =>
                          change((c) => (c.gear[slot]![i]!.available = !item.available))
                        }
                      />
                      В продаже
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={item.replacement}
                        onChange={() =>
                          change((c) => (c.gear[slot]![i]!.replacement = !item.replacement))
                        }
                      />
                      Автозамена
                    </label>
                  </fieldset>
                ))}
              </details>
            ))}
          {tab === 'funds' &&
            Object.entries(titles).map(([key, title]) => {
              const scale = cfg.funds[key]!;
              return (
                <details key={key} className="glass">
                  <summary>{title}</summary>
                  <fieldset disabled={busy}>
                    <label>
                      <input
                        type="checkbox"
                        checked={scale.enabled}
                        onChange={() => change((c) => (c.funds[key]!.enabled = !scale.enabled))}
                      />
                      Начислять
                    </label>
                    {field('Матчей до 100%', scale.target, (n) =>
                      change((c) => (c.funds[key]!.target = n)),
                    )}
                  </fieldset>
                  <p>
                    Максимумы по местам. Монеты кратны 100. Награда за следующее место не может быть
                    выше предыдущей.
                  </p>
                  {scale.awards.map((a, i) => (
                    <fieldset key={i} disabled={busy}>
                      <legend>{i + 1}-е место</legend>
                      {(Object.keys(currencies) as (keyof Award)[])
                        .filter((k) =>
                          key === 'overall'
                            ? k !== 'coins' || i < 3
                            : k === 'stars' || (k === 'experience' && i === 0),
                        )
                        .map((k) =>
                          field(currencies[k], a[k], (n) =>
                            change((c) => (c.funds[key]!.awards[i]![k] = n)),
                          ),
                        )}
                    </fieldset>
                  ))}
                </details>
              );
            })}
          {tab === 'tour' && (
            <>
              <div className="glass">
                <strong>Рекомендуемый призовой фонд</strong>
                <p>
                  Оценка по расходу элитного инвентаря. Взнос учитывается один раз в регулярном
                  этапе. Зачёт ежедневки повторно вещи не расходует. Стоимость призовых звёзд
                  вычитается из рекомендации в монетах.
                </p>
                <label>
                  Турнир
                  <input
                    type="text"
                    maxLength={90}
                    value={cfg.tour.title}
                    onChange={(e) => change((c) => (c.tour.title = e.target.value))}
                  />
                </label>
                <fieldset disabled={busy}>
                  {field('Взнос, монеты', cfg.tour.fee, (n) => change((c) => (c.tour.fee = n)))}
                  {field('Дней', cfg.tour.days, (n) => change((c) => (c.tour.days = n)))}
                  {field('Бросков в день', cfg.tour.shots, (n) =>
                    change((c) => (c.tour.shots = n)),
                  )}
                  {field('Бросков в дуэли', cfg.tour.playShots, (n) =>
                    change((c) => (c.tour.playShots = n)),
                  )}
                  {field('Раундов плей-офф', cfg.tour.rounds, (n) =>
                    change((c) => (c.tour.rounds = n)),
                  )}
                  {field('Побед в серии', cfg.tour.wins, (n) => change((c) => (c.tour.wins = n)))}
                  <label>
                    <input
                      type="checkbox"
                      checked={cfg.tour.daily}
                      onChange={() => change((c) => (c.tour.daily = !c.tour.daily))}
                    />
                    Зачёт ежедневки
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={cfg.tour.bronze}
                      onChange={() => change((c) => (c.tour.bronze = !c.tour.bronze))}
                    />
                    Матч за бронзу
                  </label>
                </fieldset>
                <p>Проценты покрытия расходов пока обсуждаются. Их можно менять для расчёта.</p>
                {(['cover', 'regular', 'playoff'] as const).map((key, i) => (
                  <fieldset key={key} disabled={busy}>
                    <legend>{['Покрытие, %', 'Регулярный этап, ★', 'Плей-офф, ★'][i]}</legend>
                    {cfg.tour[key].map((value, j) =>
                      key === 'playoff' && j === 3 && !cfg.tour.bronze
                        ? null
                        : field(j + 1 + '-е место', value, (n) =>
                            change((c) => (c.tour[key][j] = n)),
                          ),
                    )}
                  </fieldset>
                ))}
              </div>
              {!report ? (
                <p>Сохрани и проверь черновик, чтобы сравнить длину серий.</p>
              ) : (
                <>
                  <TournamentResults results={report.tournament} />
                  <div className="glass">
                    <p>Сохранение расчёта не меняет призы турнира и не публикует экономику.</p>
                    {state.approvals.some((r) => r.revision === state.id) ? (
                      <b>Расчёт утверждён</b>
                    ) : (
                      <button
                        className="btn btn--cta"
                        disabled={busy}
                        onClick={() => void send('approve-tournament')}
                      >
                        Утвердить расчёт
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {tab === 'report' &&
            (!report ? (
              <p>Сохрани и проверь черновик для расчёта.</p>
            ) : (
              <>
                <div className="glass">
                  <strong>Модель расходов на инвентарь</strong>
                  <p>
                    За 30 дней по 30 ежедневных, бонусных игр и тренировок обоих спортсменов.
                    Приблизительно 78 бросков за дуэль. Цены показаны отдельно для оплаты звёздами
                    или монетами. Остатки переходят на следующий месяц.
                  </p>
                  <p>
                    Оценка дохода учитывает 2 ★ за ежедневку, 1 ★ за открытую тренировку и в среднем
                    1 ★ за дуэль. Призы, тестовые и административные начисления исключены. Вариант
                    без покупок начинается с подарка. Клубная замена означает число видов вещей,
                    которые закончились.
                  </p>
                </div>
                {report.scenarios.map((s) => (
                  <details key={s.days + '-' + s.duels} className="glass">
                    <summary>
                      {s.duels} дуэлей в месяц · {s.days} дней
                    </summary>
                    <p>Доход · {format(s.regularStars)} ★</p>
                    {[s.free, ...s.tiers].map((r, i) => (
                      <p key={i}>
                        <b>{i ? tiers[i - 1] : 'Без покупок'}</b>
                        <br />
                        {formatRussianCount(r.orders, 'покупка', 'покупки', 'покупок')} ·{' '}
                        {format(r.stars)} ★ или {format(r.coins)} монет
                        <br />
                        Клубная замена · {r.club} из 4<br />
                        Дефицит питания · {format(r.missingFood)} мин
                      </p>
                    ))}
                  </details>
                ))}
                <details className="glass">
                  <summary>Первое место при половине шкалы</summary>
                  {report.funds.map((r) => (
                    <p key={r.scope}>
                      {titles[r.scope]} · {format(r.half.coins)} монет · {r.half.stars} ★ ·{' '}
                      {r.half.tokens} жет. · {r.half.experience} опыта
                    </p>
                  ))}
                </details>
              </>
            ))}
          {tab === 'history' && (
            <div className="glass">
              {state.approvals.map((a) => (
                <details key={a.revision}>
                  <summary>
                    {a.snapshot.tour.title} · расчёт №{a.revision}
                  </summary>
                  <p>
                    Взнос · {format(a.snapshot.tour.fee)} монет. Покрытие ·{' '}
                    {a.snapshot.tour.cover.join(' / ')}%
                  </p>
                  <TournamentResults results={a.snapshot.tournament} />
                </details>
              ))}
              {!state.history.length && 'Изменений пока нет'}
              {state.history.map((h) => (
                <p key={h.id}>
                  №{h.id} · {new Date(h.created_at).toLocaleString('ru-RU')}
                  <br />
                  {h.effective_month
                    ? 'Опубликована с ' + h.effective_month
                    : h.checked_at
                      ? 'Проверена'
                      : 'Черновик'}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
