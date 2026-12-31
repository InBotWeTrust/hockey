import { useEffect } from 'react';
import { ChevronRight } from 'lucide-react';
import { fmt } from './model';
import { useAuthStore } from '../auth/authStore';
import { useCosmeticsStore } from '../stores/cosmeticsStore';
import { PERSPECTIVE_PLAYER_OPTIONS, TRAINING_AMATEUR_GOALIE_OPTIONS } from '../game/perspectiveActors';

export function Meter({
  value,
  form = false,
  label,
}: {
  value: number;
  form?: boolean;
  label?: string;
}) {
  const t = value / 100;
  return (
    <span
      className="conditionTrack"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Number(value.toFixed(2))}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span
        id={form ? 'formFill' : undefined}
        style={{
          width: value + '%',
          backgroundColor: form ? undefined : `hsl(${48 * (1 - t)} 92% ${51 - 23 * t ** 3}%)`,
        }}
      />
    </span>
  );
}

export function useAthleteSprite(goalie: boolean) {
  const owner = useAuthStore((s) => s.user?.id);
  const grip = useAuthStore((s) => s.user?.grip ?? 'right');
  const catalog = useCosmeticsStore((s) => (s.ownerId === owner ? s.data : null));
  useEffect(() => {
    if (owner) void useCosmeticsStore.getState().load(owner);
  }, [owner]);
  const uniform = catalog?.products.find(
    (item) => item.id === catalog.selectedUniformId && item.kind === 'uniform' && item.owned,
  );
  const fallback = goalie
    ? TRAINING_AMATEUR_GOALIE_OPTIONS.idleSpriteUrl!
    : PERSPECTIVE_PLAYER_OPTIONS.spriteUrls![grip]!;
  const src = uniform?.sprites[goalie ? 'goalie-ready' : 'ultimate-player-' + grip] || fallback;
  return { src, fallback };
}

export function AthleteSprite({ goalie }: { goalie: boolean }) {
  const { src, fallback } = useAthleteSprite(goalie);
  return (
    <img
      key={src}
      src={src}
      alt=""
      draggable={false}
      onError={({ currentTarget }) => {
        if (currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback;
      }}
    />
  );
}

export function AthleteCondition({
  goalie = false,
  form,
  highest = form,
  fatigue,
  fatigueLabel,
  show,
  busy = false,
  showSprite = true,
}: {
  goalie?: boolean;
  form: number;
  highest?: number;
  fatigue: number;
  fatigueLabel: string;
  show: (detail: 'form' | 'fatigue') => void;
  busy?: boolean;
  showSprite?: boolean;
}) {
  return (
    <div className="athlete-condition">
      {showSprite && <AthleteSprite goalie={goalie} />}
      <div className="conditionRows">
        <button
          type="button"
          className="conditionRow"
          disabled={busy}
          aria-haspopup="dialog"
          onClick={() => show('form')}
        >
          <span>Спортивная форма</span>
          <strong>{form === highest ? fmt(form) : fmt(form) + '–' + fmt(highest)}%</strong>
          <ChevronRight aria-hidden="true" />
          <Meter
            value={form}
            form
            label={form === highest ? 'Спортивная форма' : 'Минимальная форма'}
          />
        </button>
        <button
          type="button"
          className="conditionRow"
          disabled={busy}
          aria-haspopup="dialog"
          onClick={() => show('fatigue')}
        >
          <span>Усталость</span>
          <strong>{fatigueLabel}</strong>
          <ChevronRight aria-hidden="true" />
          <Meter value={fatigue} label="Общая усталость" />
        </button>
      </div>
    </div>
  );
}
