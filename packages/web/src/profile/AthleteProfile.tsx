import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { resolveCosmeticAppearance } from '../game/cosmeticAppearance.js';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { useAthleteSprite } from '../gym/AthleteCondition.js';
import { Info, X } from 'lucide-react';

import { GOALIE_Y, GOAL_OPENING } from '@hockey/game-core';
import {
  PERSPECTIVE_PLAYER_OPTIONS as player,
  PERSPECTIVE_GOAL_OPTIONS as net,
  PERSPECTIVE_GOALIE_OPTIONS as keeper,
} from '../game/perspectiveActors.js';
import { goalkeeperSpriteLayout } from '../game/goalkeeperSpriteLayout.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import './athlete-profile.css';

export interface AthleteSkillView {
  id: 'shot' | 'speed' | 'endurance' | 'defense';
  label: string;
  base: number;
  form: number;
  effective: number;
  progress: number;
  nextLevel: string;
}
export interface AthleteView {
  form: number;
  forecast: number;
  fatigue: number;

  skills: AthleteSkillView[];
}
export interface ProfileMetricView {
  kind?: 'rate' | 'enduranceIndex' | 'accuracy' | 'aim' | 'rhythm';
  label: string;
  value: number | null;
  suffix?: string;
  details: string;
  rating?: 'goals' | 'accuracy' | 'streak';
}
export interface ProtectionZoneView {
  width: number;
  gap: number;
}
export interface AthleteProfileView {
  player: AthleteView;
  goalie:
    | (AthleteView & {
        zones: Record<'now' | 'bare' | 'max', ProtectionZoneView> | null;
      })
    | null;
  metrics: ProfileMetricView[];
  statistics: ProfileMetricView[];
  beginnerProgress?: { goals: number; required: number };
}
const number = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const percent = (value: number) => `${number(value)}%`;
const bounded = (value: number) => Math.max(0, Math.min(100, value));
// Visual thresholds only. Never rescale the displayed value.
const bands = {
  standard: [40, 60, 80, 90],
  accuracy: [30, 50, 70, 85],
  aim: [10, 20, 35, 50],
  rhythm: [20, 40, 60, 80],
} as const;

function barTone(value: number, kind?: ProfileMetricView['kind']) {
  const [orange, gold, green, emerald] =
    bands[kind === 'accuracy' || kind === 'aim' || kind === 'rhythm' ? kind : 'standard'];
  if (value >= emerald) return 'emerald';
  if (value >= green) return 'green';
  if (value >= gold) return 'gold';
  if (value >= orange) return 'orange';
  return 'red';
}

function ProfileInfo({
  title,
  label = title,
  children,
}: {
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="icon-btn athlete-profile__info"
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Info size={15} strokeWidth={1.4} aria-hidden="true" />
      </button>
      {open && (
        <AccessibleModal
          title={title}
          onRequestClose={() => setOpen(false)}
          backdropStyle={{ zIndex: 250 }}
          cardStyle={{ maxWidth: 320 }}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть подсказку"
              onClick={() => setOpen(false)}
            >
              <X size={15} />
            </button>
          }
        >
          <div className="athlete-profile__help">{children}</div>
        </AccessibleModal>
      )}
    </>
  );
}

const skillDescriptions: Record<AthleteSkillView['id'], string> = {
  shot: 'Определяет скорость полёта шайбы после броска.',
  speed: 'Определяет, как быстро спортсмен перемещается от борта до борта.',
  defense: 'Чем выше уровень, тем большую часть ворот перекрывает вратарь.',
  endurance: 'Чем выше уровень, тем дольше спортсмен сохраняет скорость в периоде.',
};

function Condition({ athlete, goalie }: { athlete: AthleteView; goalie: GoalieView | null }) {
  const playerSprite = useAthleteSprite(false);
  const [mode, setMode] = useState<ZoneMode>('now');
  return (
    <section aria-label={`Состояние ${goalie ? 'вратаря' : 'хоккеиста'}`}>
      <div className="athlete-profile__condition">
        <div>
          <span>Форма</span>
          <strong>{percent(athlete.form)}</strong>
          <progress
            aria-label="Спортивная форма"
            max={100}
            data-tone={barTone(athlete.form)}
            value={bounded(athlete.form)}
          />
        </div>
        <div>
          <span>Усталость</span>
          <strong>{percent(athlete.fatigue)}</strong>
          <progress
            aria-label="Усталость"
            max={100}
            data-tone={barTone(100 - athlete.fatigue)}
            value={bounded(athlete.fatigue)}
          />
        </div>
      </div>
      <div className="athlete-profile__lineup">
        {goalie ? (
          <GoalieDiagram goalie={goalie} mode={mode} />
        ) : (
          <img
            src={playerSprite.src}
            onError={(e) => {
              if (e.currentTarget.getAttribute('src') !== playerSprite.fallback)
                e.currentTarget.src = playerSprite.fallback;
            }}
            alt="Хоккеист"
          />
        )}
        <table
          className="athlete-profile__skills"
          aria-label={`Навыки ${goalie ? 'вратаря' : 'хоккеиста'}`}
        >
          <thead>
            <tr>
              <th>Навык</th>
              <th>База</th>
              <th>С формой</th>
            </tr>
          </thead>
          <tbody>
            {athlete.skills.map((skill) => (
              <tr key={skill.id}>
                <th scope="row">{skill.label}</th>
                <td>{number(skill.base)}</td>
                <td>
                  {number(skill.effective)}
                  <progress
                    aria-label={skill.label + ' с учётом формы'}
                    max={100}
                    data-tone={barTone(skill.effective)}
                    value={bounded(skill.effective)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {goalie && <ProtectionZone goalie={goalie} mode={mode} setMode={setMode} />}
      <ProfileInfo title="Состояние и развитие">
        <p>Форма к концу дня — {percent(athlete.forecast)}.</p>
        <p>
          Форма влияет на действующий уровень каждого навыка. Игра поддерживает её до 90%,
          профильные занятия помогают набрать оставшиеся 10 п. п. Усталость уменьшается во время
          отдыха. Восстановление снимает усталость выбранного спортсмена, сохраняя форму и
          накопленное развитие.
        </p>

        <p>
          «База» — уровень, накопленный за занятия. «С формой» — уровень с поправкой на текущую
          форму конкретного навыка.
        </p>
        <div className="athlete-profile__growth">
          {athlete.skills.map((skill) => (
            <div key={skill.id}>
              <strong>
                {skill.label} · Форма {percent(skill.form)}
              </strong>
              <span>{skillDescriptions[skill.id]}</span>
              <progress
                aria-label={`Прогресс: ${skill.label}`}
                max={100}
                data-tone={barTone(skill.progress)}
                value={bounded(skill.progress)}
              />
              <span>{skill.nextLevel}</span>
            </div>
          ))}
        </div>
        {goalie && (
          <>
            <h3>Зона защиты</h3>{' '}
            <p>
              <strong>Ширина защиты.</strong> Чем шире зона, тем больше ворот перекрывает вратарь.
              Голубая рамка показывает створ ворот, зелёные зоны — где вратарь может остановить
              шайбу.
            </p>
            <p>
              <strong>Просвет между щитками.</strong> Жёлтым показан максимальный зазор, через
              который может пройти шайба. Чем он меньше, тем лучше.
            </p>
            <p>
              Обе шкалы заполняются по мере приближения к цели. Для ширины делим значение на цель,
              для просвета — цель на значение. Полная шкала соответствует вкладке «Максимум».
            </p>
            <p>
              Развивай защиту вратаря, поддерживай форму и следи за усталостью. Сравни «Сейчас» и
              «Без экипировки», чтобы увидеть вклад вещей.
            </p>
          </>
        )}
      </ProfileInfo>
    </section>
  );
}
function Metrics({
  title,
  items,
  onOpenRating,
}: {
  title: string;
  items: ProfileMetricView[];
  onOpenRating?: ((metric: 'goals' | 'accuracy' | 'streak') => void) | undefined;
}) {
  return (
    <section className="athlete-profile__metrics-section">
      <h2>{title}</h2>
      <dl className="athlete-profile__metrics">
        {items.map((item) => (
          <div key={item.label} data-metric={item.kind}>
            <dt>
              {item.label}
              {item.suffix === '%' && item.value !== null && (
                <progress
                  aria-label={item.label}
                  max={100}
                  data-tone={barTone(item.value, item.kind)}
                  value={bounded(item.value)}
                />
              )}
            </dt>
            <dd>
              {item.rating && onOpenRating ? (
                <button
                  type="button"
                  className="athlete-profile__rating"
                  aria-label={`Открыть рейтинг: ${item.label}`}
                  onClick={() => onOpenRating(item.rating!)}
                >
                  {number(item.value)}
                  {item.value !== null && item.suffix}
                  <span aria-hidden="true">›</span>
                </button>
              ) : (
                <>
                  {number(item.value)}
                  {item.value !== null && item.suffix}
                  {item.kind === 'rate' && item.value !== null && item.value > 0 && (
                    <span> · {number(60 / item.value)} сек/гол</span>
                  )}
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <ProfileInfo title={title} label={title + ': пояснения'}>
        {items.map((item) => (
          <p key={item.label}>
            <strong>{item.label}.</strong> {item.details}
          </p>
        ))}
      </ProfileInfo>
    </section>
  );
}
function ZoneScale({
  label,
  value,
  target,
  smaller = false,
}: {
  label: string;
  value: number;
  target: number;
  smaller?: boolean;
}) {
  const distance = Number((smaller ? value - target : target - value).toFixed(2));
  const progress =
    distance <= 0 ? 100 : bounded(smaller ? (100 * target) / value : (100 * value) / target);
  return (
    <div className="athlete-profile__scale">
      <dt>{label}</dt>
      <dd aria-label={label}>{number(value)}</dd>
      <dd className="athlete-profile__track">
        <progress
          aria-label={smaller ? 'Прогресс сужения просвета' : 'Прогресс ширины защиты'}
          max={100}
          value={progress}
          data-tone={barTone(progress)}
        />
      </dd>
      {distance > 0 && (
        <dd className="athlete-profile__target">
          <span>{(smaller ? 'Сузить на ' : 'Расширить на ') + number(distance)}</span>
          <span>Цель {number(target)}</span>
        </dd>
      )}
    </div>
  );
}
// Keep the preview in rink units, centered on the goal line.
const netWidth = net.gateWidth!;
const netHeight = netWidth / net.gateAspect!;
const netTop = -netHeight * net.spriteAnchorY!;
const goalLine = GOAL_OPENING.y * net.visualYScale! + net.visualYOffset!;
const keeperY = GOALIE_Y * keeper.visualYScale! + keeper.visualYOffset! - goalLine;

// IDLE_SIZE in game/renderer/Goalie.ts
const idleSize = 69 * keeper.idleSizeScale! * keeper.sizeScale!;
type GoalieView = NonNullable<AthleteProfileView['goalie']>;
type ZoneMode = keyof NonNullable<GoalieView['zones']>;

function GoalieDiagram({ goalie, mode }: { goalie: GoalieView; mode: ZoneMode }) {
  const owner = useAuthStore((state) => state.user?.id);
  const cosmetics = useCosmeticsStore((state) => (state.ownerId === owner ? state.data : null));
  useEffect(() => {
    if (owner) void useCosmeticsStore.getState().load(owner);
  }, [owner]);
  const sprites =
    cosmetics?.products.find((item) => item.id === cosmetics.selectedUniformId)?.sprites ?? null;
  const selected = resolveCosmeticAppearance(player, keeper, undefined, sprites).goalie
    .idleSpriteUrl;
  const [failed, setFailed] = useState<string>();
  const url = selected && selected !== failed ? selected : keeper.idleSpriteUrl!;
  const layout = goalkeeperSpriteLayout(url);
  const zone = goalie.zones![mode];
  const spriteSize = idleSize * layout.scale;
  const spriteTop = keeperY + idleSize * layout.offsetY - spriteSize / 2;
  const top = Math.min(netTop, spriteTop) - 2;
  const opening = GOAL_OPENING.xMax - GOAL_OPENING.xMin;
  const contactY = keeperY + idleSize * 0.235;
  const bottom = Math.max(0, spriteTop + spriteSize, contactY + 10) + 2;

  const halfFrame =
    Math.max(netWidth, spriteSize, ...Object.values(goalie.zones!).map((z) => z.width)) / 2 + 3;
  const halfWidth = zone.width / 2;
  const halfGap = Math.min(halfWidth, zone.gap / 2);
  return (
    <svg
      className="athlete-profile__zone"
      viewBox={`${-halfFrame} ${top} ${2 * halfFrame} ${bottom - top}`}
      role="img"
      aria-label={`Ворота. Ширина защиты ${number(zone.width)}, просвет ${number(zone.gap)}`}
    >
      <image
        href={net.spriteUrl}
        x={-netWidth / 2}
        y={netTop}
        width={netWidth}
        height={netHeight}
        preserveAspectRatio="none"
      />
      <image
        href={url}
        onError={() => setFailed(url)}
        x={idleSize * layout.offsetX - spriteSize / 2}
        y={spriteTop}
        width={spriteSize}
        height={spriteSize}
        preserveAspectRatio="none"
      />
      <rect
        data-zone="opening"
        x={-opening / 2}
        y={-14}
        width={opening}
        height={28}
        fill="#399fea"
        fillOpacity=".14"
        stroke="#6bd4ff"
        strokeWidth="1.5"
      />
      {[-opening / 2, opening / 2].map((x) => (
        <path
          key={x}
          d={`M${x} 14 V${contactY + 12}`}
          stroke="#6bd4ff"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      ))}
      <g transform={`translate(0 ${contactY - 9})`}>
        {[-halfWidth, halfGap].map((x, i) => (
          <g key={i}>
            <rect
              x={x}
              data-zone="pad"
              width={halfWidth - halfGap}
              height={19}
              rx={1}
              fill="#1eab79"
              fillOpacity=".42"
              stroke="#3af1ad"
              strokeWidth="1.2"
            />
            <rect x={x} y={16} width={halfWidth - halfGap} height={3} fill="#29ad83" />
          </g>
        ))}
        <rect x={-halfGap} width={2 * halfGap} height={19} fill="#ffbc60" />
      </g>
    </svg>
  );
}
function ProtectionZone({
  goalie,
  mode,
  setMode,
}: {
  goalie: GoalieView;
  mode: ZoneMode;
  setMode: (mode: ZoneMode) => void;
}) {
  const zone = goalie.zones![mode];
  const { max } = goalie.zones!;
  return (
    <section className="athlete-profile__protection" aria-label="Зона защиты">
      <h2>Зона защиты</h2>
      <SegmentedTabs
        ariaLabel="Сравнение защиты"
        activeTab={mode}
        onChange={setMode}
        items={[
          { id: 'now', label: 'Сейчас' },
          { id: 'bare', label: 'Без экипировки' },
          { id: 'max', label: 'Максимум' },
        ]}
      />

      <dl className="athlete-profile__zone-values">
        <ZoneScale label="Ширина защиты" value={zone.width} target={max.width} />
        <ZoneScale
          label="Максимальный просвет между щитками"
          value={zone.gap}
          target={max.gap}
          smaller
        />
      </dl>
      <p className="athlete-profile__note">
        {mode === 'now'
          ? 'С учётом текущей формы, усталости и экипировки.'
          : mode === 'bare'
            ? 'Текущая форма и усталость, без бонусов экипировки.'
            : 'Максимальное развитие, полная форма и лучшая экипировка.'}
      </p>
    </section>
  );
}
export function AthleteProfile({
  data,
  onOpenRating,
  zoneStatus,
  statsStatus,
}: {
  zoneStatus?: ReactNode;
  statsStatus?: ReactNode;
  data: AthleteProfileView;
  onOpenRating?: ((metric: 'goals' | 'accuracy' | 'streak') => void) | undefined;
}) {
  const [choice, setChoice] = useState<'player' | 'goalie'>('player');
  const role = choice === 'goalie' && data.goalie ? 'goalie' : 'player';
  const athlete = role === 'goalie' ? data.goalie! : data.player;
  return (
    <div className="apartment-athletes" data-no-section-swipe>
      {data.goalie && (
        <SegmentedTabs
          ariaLabel="Спортсмен"
          items={[
            { id: 'player', label: 'Хоккеист' },
            { id: 'goalie', label: 'Вратарь' },
          ]}
          activeTab={role}
          onChange={setChoice}
        />
      )}
      {data.beginnerProgress && (
        <section className="athlete-profile__card athlete-profile__novice glass">
          <p>
            {number(data.beginnerProgress.goals)} из {number(data.beginnerProgress.required)}{' '}
            зачётных шайб до любителя
          </p>
          <progress
            aria-label="Прогресс до любителя"
            max={data.beginnerProgress.required}
            value={data.beginnerProgress.goals}
          />
        </section>
      )}
      <div className="athlete-profile__card glass">
        {role === 'goalie' && zoneStatus ? (
          zoneStatus
        ) : (
          <Condition key={role} athlete={athlete} goalie={role === 'goalie' ? data.goalie : null} />
        )}

        {role === 'player' && (
          <>
            {statsStatus ?? (
              <Metrics
                title="Игровые показатели"
                items={data.metrics}
                onOpenRating={onOpenRating}
              />
            )}
            <Metrics title="Общая статистика" items={data.statistics} onOpenRating={onOpenRating} />
          </>
        )}
      </div>
    </div>
  );
}
