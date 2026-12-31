import { duelFormatLabel } from './scoredDuel.js';
import { useState } from 'react';
import { X } from 'lucide-react';
import { teamZone, ZoneGraphic } from '../KeeperZone';
import { keeperSummary, type ClassicTeam, type DuelTotals } from '@hockey/game-core';
import type { AmateurDuelMatchState, DuelComparison } from '../../api/amateurDuel.js';
import { resolveCosmeticAppearance } from '../../game/cosmeticAppearance.js';
import {
  PERSPECTIVE_GOALIE_OPTIONS,
  PERSPECTIVE_PLAYER_OPTIONS,
} from '../../game/perspectiveActors.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import { AccessibleModal } from '../AccessibleModal.js';
import './career-comparison.css';

type Role = 'player' | 'goalie';
const roles = { player: 'Хоккеист', goalie: 'Вратарь' };
const labels = {
  player: ['Сила', 'Скорость', 'Выносливость'],
  goalie: ['Скорость', 'Защита', 'Выносливость'],
};
const resultLabel = { win: 'Победа', draw: 'Ничья', loss: 'Поражение' };
const format = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const rate = (s: DuelTotals) => (s.activeMs ? (s.goals * 60000) / s.activeMs : 0);
const accuracy = (s: DuelTotals) => (s.shots ? (100 * s.goals) / s.shots : 0);

function Metric({
  label,
  a,
  b,
  unit = '',
  max,
  forms,
}: {
  label: string;
  a: number;
  b: number;
  unit?: string;
  max?: number;
  forms?: [number, number];
}) {
  const scale = max ?? (Math.max(a, b) || 1);
  return (
    <div className="career-vs__metric">
      <div>
        <b>
          {format(a)}
          {unit}
        </b>
        <span>{label}</span>
        <b>
          {format(b)}
          {unit}
        </b>
      </div>
      <div className="career-vs__bars" data-fatigue={label === 'Усталость'}>
        {[a, b].map((n, i) => (
          <span key={i}>
            <i style={{ width: Math.min(100, (n * 100) / scale) + '%' }} />
          </span>
        ))}
      </div>
      {forms && (
        <div className="career-vs__form">
          <span>{format(forms[0])}%</span>Форма<span>{format(forms[1])}%</span>
        </div>
      )}
    </div>
  );
}

export function CareerComparison({
  match,
  actions,
  onClose,
}: {
  match: DuelComparison & {
    status: AmateurDuelMatchState['status'];
    rules?: AmateurDuelMatchState['rules'];
  };
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  const [role, setRole] = useState<Role | null>(null);
  const a = match.me.classic ?? match.me.team,
    b = match.opponent.classic ?? match.opponent.team;
  const pair = match.head_to_head;
  if (!a || !b || !pair) return null;
  const { me, opponent } = pair;
  return (
    <AccessibleModal
      title={match.rules ? 'Дуэль · ' + duelFormatLabel(match.rules) : 'Сравнение составов'}
      backdropStyle={{ zIndex: 950 }}
      cardClassName={actions ? 'career-vs career-vs--invite' : 'career-vs'}
      onClose={onClose}
      headerAction={
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Закрыть">
          <X size={18} />
        </button>
      }
    >
      <div className="career-vs__content">
        <div className="career-vs__teams">
          {[match.me, match.opponent].map((side, i) => {
            const { player, goalie } = resolveCosmeticAppearance(
              PERSPECTIVE_PLAYER_OPTIONS,
              PERSPECTIVE_GOALIE_OPTIONS,
              side.home_arena_artwork_url ?? undefined,
              side.uniform_sprites ?? null,
            );
            return (
              <div className="career-vs__side" key={i}>
                <div className="career-vs__name">
                  <UserAvatar avatarUrl={side.avatar_url} name={side.display_name} size={24} />
                  <strong>{side.display_name}</strong>
                </div>
                <div className="career-vs__kit">
                  {(['player', 'goalie'] as const).map((r) => (
                    <button
                      type="button"
                      key={r}
                      aria-label={roles[r] + ' · ' + side.display_name}
                      aria-pressed={role === r}
                      onClick={() => setRole(r)}
                    >
                      <img
                        alt=""
                        src={
                          r === 'player'
                            ? player.spriteUrls?.[i ? 'left' : 'right']
                            : goalie.idleSpriteUrl
                        }
                      />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {role === null ? (
          <div className="career-vs__section">
            <strong>Личные встречи{me.played ? ' · ' + me.played : ''}</strong>
            {!me.played ? (
              <span>Первая встреча</span>
            ) : (
              <>
                <div className="career-vs__recent" aria-label="Ваши последние результаты">
                  {me.recent.slice(-10).map((outcome, i) => (
                    <span
                      key={i}
                      role="img"
                      aria-label={resultLabel[outcome]}
                      className={
                        'daily-calendar__duel-result daily-calendar__duel-result--' + outcome
                      }
                    />
                  ))}
                </div>
                <Metric label="Победы" a={me.wins} b={opponent.wins} />
                <Metric label="Голы" a={me.goals} b={opponent.goals} />

                <Metric
                  label="Точность"
                  unit="%"
                  a={accuracy(me)}
                  b={accuracy(opponent)}
                  max={100}
                />
                <Metric label="Скорострельность" a={rate(me)} b={rate(opponent)} />
                <Metric label="Сейвы вратаря" a={me.saves} b={opponent.saves} />
                <span>Ничьи · {me.draws}</span>
              </>
            )}
          </div>
        ) : (
          <div className="career-vs__section">
            <strong>{roles[role]}</strong>
            <span>
              {match.status === 'ready_check' || match.status === 'invited'
                ? 'Без бонусов экипировки'
                : 'С учётом экипировки'}
            </span>
            {role === 'goalie' && (
              <div className="kz-pair">
                {[match.me, match.opponent].map((side,i) => {
                  const zone = teamZone(i ? b : a);
                  const { goalie } = resolveCosmeticAppearance(
                    PERSPECTIVE_PLAYER_OPTIONS, PERSPECTIVE_GOALIE_OPTIONS,
                    side.home_arena_artwork_url ?? undefined, side.uniform_sprites ?? null,
                  );
                  return <div key={i}>
                    <ZoneGraphic zone={zone} sprite={goalie.idleSpriteUrl} />
                  </div>;
                })}
              </div>
            )}
            {labels[role].map((label, i) => (
              <Metric
                key={label}
                label={label}
                max={100}
                a={a[role].levels[i]!}
                b={b[role].levels[i]!}
                forms={[a[role].forms[i]!, b[role].forms[i]!]}
              />
            ))}
            <Metric label="Усталость" max={100} unit="%" a={a[role].fatigue} b={b[role].fatigue} />
            {role === 'player' ? (
              <>
                <Metric label="Движение, Гц" a={a.shooterHz} b={b.shooterHz} />
                <Metric label="Скорость шайбы" a={a.puck} b={b.puck} />
                <Metric label="Пауза, мс" a={a.resultMs} b={b.resultMs} />
              </>
            ) : (
              <>
                <Metric label="Движение, Гц" a={a.keeperHz} b={b.keeperHz} />
                <Metric label="Ширина защиты" a={a.width} b={b.width} />
                <Metric
                  label="Максимальный просвет"
                  a={keeperSummary(a).maxGap}
                  b={keeperSummary(b).maxGap}
                />
              </>
            )}
          </div>
        )}
        {(!actions || role) && (
          <button
            type="button"
            className="career-vs__action btn btn--ghost"
            onClick={role ? () => setRole(null) : onClose}
          >
            {role ? 'Личные встречи' : match.status === 'invited' ? 'Назад' : 'На лёд'}
          </button>
        )}
      </div>
      {actions && <div className="career-vs__replies">{actions}</div>}
    </AccessibleModal>
  );
}

export function CareerPassport({ classic, stats }: { classic: ClassicTeam; stats: DuelTotals }) {
  return (
    <details className="career-passport">
      <summary>Дуэли и характеристики</summary>
      <div>
        <span>Дуэли</span>
        <b>{stats.played}</b>
      </div>
      <div>
        <span>Победы / ничьи / поражения</span>
        <b>
          {stats.wins} / {stats.draws} / {stats.played - stats.wins - stats.draws}
        </b>
      </div>
      <div>
        <span>Голы / броски</span>
        <b>
          {stats.goals} / {stats.shots}
        </b>
      </div>
      <div>
        <span>Голы в минуту</span>
        <b>{format(rate(stats))}</b>
      </div>
      {(['player', 'goalie'] as const).map((r) => (
        <section key={r}>
          <strong>{roles[r]}</strong>
          {labels[r].map((label, i) => (
            <div key={label}>
              <span>{label}</span>
              <b>
                {format(classic[r].levels[i]!)} · форма {format(classic[r].forms[i]!)}%
              </b>
            </div>
          ))}
          {r === 'goalie' && (
            <>
              <div>
                <span>Ширина защиты</span>
                <b>{format(classic.width)}</b>
              </div>
              <div>
                <span>Максимальный просвет</span>
                <b>{format(keeperSummary(classic).maxGap)}</b>
              </div>
            </>
          )}
          <div>
            <span>Усталость</span>
            <b>{format(classic[r].fatigue)}%</b>
          </div>
        </section>
      ))}
    </details>
  );
}
