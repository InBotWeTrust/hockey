import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  keeperDimensions,
  keeperSummary,
  effectiveAmateurSkill,
  zoneFor,
  type ClassicTeam,
} from '@hockey/game-core';
import { goalkeeperSpriteLayout } from '../game/goalkeeperSpriteLayout';
import {
  PERSPECTIVE_GOAL_OPTIONS as net,
  PERSPECTIVE_GOALIE_OPTIONS,
} from '../game/perspectiveActors';
import { netWidth, netHeight, goalLine, idleSize, keeperY, contactY } from '../practice/geometry';
import { useAthleteSprite } from '../gym/AthleteCondition';
import { readSetup } from '../practice/keeperApi';
import { SegmentedTabs } from './SegmentedTabs';
import './keeper-zone.css';

export const zoneNumber = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
export function teamZone(team: ClassicTeam) {
  return { ...zoneFor(team.width, 0, team.goalie.style), maxGap: keeperSummary(team).maxGap };
}
type Zone = ReturnType<typeof zoneFor>;
export function ZoneGraphic({
  zone,
  sprite,
  fallback = PERSPECTIVE_GOALIE_OPTIONS.idleSpriteUrl!,
}: {
  zone: Zone;
  sprite?: string | undefined;
  fallback?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const url = sprite && failed !== sprite ? sprite : fallback;
  const layout = goalkeeperSpriteLayout(url);
  const size = idleSize * layout.scale;
  const top = Math.min(goalLine - netHeight, keeperY - idleSize / 2) - 4;
  const bandY = contactY - 9;
  const labelY = keeperY + idleSize / 2 + 11;
  const { left, right, maxGap } = zone;
  const half = maxGap / 2;
  return (
    <div
      className="kz-rink"
      role="img"
      aria-label={`Ширина защиты ${zoneNumber(zone.width)}, максимальный просвет ${zoneNumber(maxGap)}`}
    >
      <svg viewBox={`-90 ${top} 180 ${labelY + 6 - top}`} aria-hidden="true">
        <image
          href={net.spriteUrl}
          width={netWidth}
          height={netHeight}
          x={-netWidth / 2}
          y={goalLine - netHeight * net.spriteAnchorY!}
          preserveAspectRatio="none"
        />
        <path
          d={`M-44 ${goalLine}V${labelY} M44 ${goalLine}V${labelY}`}
          stroke="#ac2838"
          strokeWidth="0.85"
          strokeDasharray="2 2"
        />
        <image
          key={url}
          href={url}
          width={size}
          height={size}
          x={idleSize * layout.offsetX - size / 2}
          y={keeperY + idleSize * layout.offsetY - size / 2}
          preserveAspectRatio="none"
          onError={() => setFailed(url)}
        />
        <path
          d={`M0 ${bandY}V${bandY + 19}`}
          stroke="#263956"
          strokeWidth=".55"
          strokeDasharray="1 2"
        />
        {[-1, 1].map((side) => {
          const start = side === -1 ? -left : half;
          const span = (side === -1 ? left : right) - half;
          return (
            <g key={side}>
              <rect
                x={start}
                y={bandY}
                width={span}
                height={19}
                rx={1.2}
                fill="#1081cb"
                fillOpacity=".25"
                stroke="#0669aa"
                strokeWidth=".7"
              />
              <rect x={start} y={bandY + 16} width={span} height={3} rx={0.6} fill="#065996" />
            </g>
          );
        })}
        <text x={0} y={labelY} textAnchor="middle" fill="#103454" fontSize="7" fontWeight="650">
          {zoneNumber(zone.width)}
        </text>
      </svg>
    </div>
  );
}
const modes = [
  { id: 'now', label: 'Сейчас' },
  { id: 'bare', label: 'Без экипировки' },
  { id: 'max', label: 'Максимум' },
];
export function ZonePanel({ team }: { team: ClassicTeam }) {
  const [mode, setMode] = useState('now');
  const { goalie } = team;
  const { src, fallback } = useAthleteSprite(true);
  const base =
    mode === 'max'
      ? keeperDimensions(100, 0, 1)
      : keeperDimensions(
          effectiveAmateurSkill(goalie.levels[1]!, goalie.forms[1]!),
          goalie.fatigue,
        );
  const current = teamZone(team);
  const zone = mode === 'now' ? current : zoneFor(base.width, base.maxGap);
  return (
    <div className="kz-panel">
      <SegmentedTabs items={modes} ariaLabel="Условия" activeTab={mode} onChange={setMode} />
      <ZoneGraphic zone={zone} sprite={src} fallback={fallback} />
      <div className="kz-values">
        {(
          [
            ['Ширина защиты', 'width'],
            ['Макс. просвет', 'maxGap'],
          ] as const
        ).map(([label, key]) => (
          <div key={key}>
            <span>{label}</span>
            <b>
              {mode !== 'now' && current[key] !== zone[key] && (
                <small>{zoneNumber(current[key])} → </small>
              )}
              {zoneNumber(zone[key])}
            </b>
          </div>
        ))}
      </div>
      <p>
        {mode === 'max' ? 'Защита 100, полная форма и лучшая экипировка. ' : ''}
        Максимальный просвет показан для соперника с меткостью 100.
      </p>
    </div>
  );
}
export function ProfileZone({ owner }: { owner: string }) {
  const setup = useQuery({
    queryKey: ['keeper-practice', owner, 'locker'],
    queryFn: () => readSetup({}),
    refetchOnMount: 'always',
    retry: false,
    staleTime: 0,
  });
  return (
    <section className="profile-detail-card glass athlete-zone">
      <h2>Зона защиты</h2>
      {setup.isError ? (
        <button className="btn btn--ghost" onClick={() => void setup.refetch()}>
          Загрузить ещё раз
        </button>
      ) : setup.data ? (
        <ZonePanel team={setup.data.team} />
      ) : (
        <p>Загрузка…</p>
      )}
    </section>
  );
}
