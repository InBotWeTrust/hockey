import { useEffect, useRef, useState } from 'react';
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
type Config = {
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
  scenarios: { duels: number; days: number; regularStars: number; free: Cost; tiers: Cost[] }[];
  funds: { scope: string; half: Award }[];
};
type State = {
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
      if (action === 'check') select('report');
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
              { id: 'report', label: 'Расчёт' },
              { id: 'history', label: 'Журнал' },
            ]}
            activeTab={tab}
            onChange={select}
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
            {report && !month && (
              <button
                className="btn btn--cta"
                disabled={busy}
                onClick={() => (confirm ? void send('publish') : ask(true))}
              >
                {confirm ? 'Подтвердить публикацию' : 'Опубликовать на следующий месяц'}
              </button>
            )}
            {confirm && (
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
                    Доход оценочный, без призов и начислений от тестов и администраторов. Вариант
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
                        {r.orders} покупок · {format(r.stars)} ★ или {format(r.coins)} монет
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
