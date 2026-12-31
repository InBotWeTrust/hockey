import {
  classicKeeperRemaining,
  classicKeeperSlowdown,
  classicStageRemaining,
  type ClassicSkater,
  type ClassicTeam,
} from '@hockey/game-core';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { HeartPulse, Shield, Shirt } from 'lucide-react';
import { iceGlass } from '../components/iceGlass.js';
import './ice-indicator.css';

type RingProps = {
  clockRef: Ref<(ms: number) => void>;
  initialMs: number;
} & (
  | { skater: ClassicSkater; slowdown: number; ownGoalie?: never }
  | { ownGoalie: ClassicTeam; skater?: never; slowdown?: never }
);

export function IceFatigueRing(props: RingProps) {
  const { ownGoalie, initialMs } = props;
  const [keeperLoss, setKeeperLoss] = useState(() =>
    ownGoalie ? classicKeeperSlowdown(ownGoalie, initialMs) : 0,
  );
  const remaining = (ms: number) => Math.round(100 * (ownGoalie
    ? classicKeeperRemaining(ownGoalie, ms)
    : classicStageRemaining(props.skater, ms)));
  const circle = useRef<SVGCircleElement>(null);
  const [initialFill] = useState(() => remaining(initialMs));
  const lastFill = useRef(initialFill);

  // The rink owns time, including shot pauses. Redraw only the arc between stage changes.
  useImperativeHandle(props.clockRef, () => (ms: number) => {
    if (ownGoalie) {
      const loss = classicKeeperSlowdown(ownGoalie, ms);
      if (loss !== keeperLoss) setKeeperLoss(loss);
    }
    const fill = remaining(ms);
    if (!circle.current || fill === lastFill.current) return;
    circle.current.setAttribute('stroke-dasharray', fill + ' 100');
    circle.current.setAttribute('stroke-linecap', fill ? 'round' : 'butt');
    lastFill.current = fill;
  });

  const athlete = ownGoalie ? ownGoalie.goalie : props.skater.player;
  const name = ownGoalie ? 'Вратарь' : 'Хоккеист';
  const slowdown = ownGoalie ? Math.round(keeperLoss * 100) : props.slowdown;
  const status = slowdown === 100 ? 'Передышка' : 'Замедление ' + slowdown + '%';
  return (
    <IceIndicator
      value={initialFill}
      circleRef={circle}
      tone={slowdown === 100 || !slowdown ? '#169557' : slowdown >= 35 ? '#d82d35' : '#df7b12'}
      goalie={!!ownGoalie}
      fatigue={{ start: Math.round(athlete.fatigue), slowdown }}
      label={name + '\nОбщая усталость на старте ' + Math.round(athlete.fatigue) + '%\n' + status}
    />
  );
}

export function IceIndicator({
  value,
  label,
  circleRef,
  tone,
  fatigue,
  gear = false,
  goalie = false,
}: {
  value: number;
  label: string;
  circleRef?: Ref<SVGCircleElement>;
  tone?: string;
  fatigue?: { start: number; slowdown: number };
  gear?: boolean;
  goalie?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isFatigue = !!fatigue;
  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => setOpen(false), isFatigue ? 3000 : 2400);
    return () => window.clearTimeout(timeout);
  }, [open, isFatigue]);
  const pct = Math.min(100, Math.max(0, value));
  const color = tone ?? (pct <= 10 ? '#d82d35' : '#087fc5');
  return (
    <button
      type="button"
      className="icon-btn career-ring"
      aria-label={label.replaceAll('\n', ' · ')}
      onBlur={() => setOpen(false)}
      aria-expanded={open}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        setOpen(current => !current);
      }}
      data-gear={gear || goalie}
    >
      <svg viewBox="0 0 40 40" width="40" height="40" fill="none" aria-hidden="true">
        <circle cx="20" cy="20" r="17" stroke="#1b345537" strokeWidth="2" />
        <circle
          ref={circleRef}
          cx="20"
          cy="20"
          r="17"
          stroke={color}
          strokeWidth="2"
          transform="rotate(-90 20 20)"
          pathLength="100"
          strokeDasharray={pct + ' 100'}
          strokeLinecap={pct ? 'round' : 'butt'}
        />
        {gear && (
          <path
            d="M27 11l-7 17h-8v-3h6l6-14"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        )}
      </svg>
      {!gear && <>
        <HeartPulse size={21} strokeWidth={1.35} aria-hidden="true" />
        <i className="career-ring-role" aria-hidden="true">
          {goalie ? <Shield size={12} /> : <Shirt size={12} />}
        </i>
      </>}
      {open && (
        <span className="career-ring-tip" style={fatigue ? iceGlass : undefined} aria-hidden="true">
          {fatigue ? <>
            <strong>{goalie ? 'Вратарь' : 'Хоккеист'}</strong>
            <span>Усталость на старте</span>{' '}<b>{fatigue.start}%</b>
            {fatigue.slowdown === 100 ? <strong>Передышка</strong> :
              <><span>Замедление</span>{' '}<b>{fatigue.slowdown}%</b></>}
          </> : label}
        </span>
      )}
    </button>
  );
}
