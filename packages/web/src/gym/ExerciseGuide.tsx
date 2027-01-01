import { useEffect, useRef, useState } from 'react';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { GymDialog } from './GymDialog';
import { drawGuide, guideHand } from './guideScene';
import './guide.css';

const guides = {
  run: [
    'Бег на дорожке',
    'Чередуйте следы. Когда пульс подсветится жёлтым, сбавьте темп. Когда кольцо станет зелёным, нажмите на след.',
  ],
  barbell: [
    'Жим штанги',
    'Быстро нажимайте «Жать», пока гриф не достигнет пунктирной линии. В оранжевой зоне нажимайте чаще. На жим даётся 2,5 секунды.',
  ],
  open: [
    'Открытая тренировка',
    'Нажмите «Бросок», когда перед шайбой откроется свободный угол. Учитывайте, куда сместится вратарь за время полёта.',
  ],
  cones: [
    'Сбей фишки',
    'Коснитесь льда и, не отрывая палец, тяните в нужную сторону. Направляйте вратаря прямо на фишки.',
  ],
  slalom: [
    'Вратарский слалом',
    'Ведите пальцем по льду. Направляйте вратаря между фишками и поворачивайте к следующим воротам.',
  ],
  defense: [
    'Последний рубеж',
    'Следите за шайбой. Двигайте палец по льду влево и вправо, чтобы поставить вратаря на пути броска.',
  ],
  endurance: [
    'Финишный рывок',
    'Здесь вы бросаете в своего вратаря. Нажмите «Бросок» так, чтобы он отбил шайбу. Дождитесь конца отдыха и повторите.',
  ],
} as const;
export type GuideId = keyof typeof guides;
const steps = [
  ['Шаги', guides.run[1]],
  [
    'Рывок',
    'Белый след сохраняет обычный бег. Для рывка выберите золотой и нажмите на шесть следующих следов подряд.',
  ],
  ['Подъём', 'Коснитесь следа со стрелкой и потяните вниз. Повторите движение на следующем следе.'],
  ['Прыжок', 'Когда следы соединены, нажмите на оба одновременно двумя пальцами.'],
] as const;

export function ExerciseGuide({
  id,
  close,
  rules,
  partner = false,
}: {
  id: GuideId;
  close: () => void;
  rules?: () => void;
  partner?: boolean;
}) {
  const action = useRef<HTMLSpanElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const [step, select] = useState(0);
  const [paused, pause] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );
  const clock = useRef({ paused, elapsed: 0 });
  useEffect(() => {
    clock.current.paused = paused;
  }, [paused]);
  useEffect(() => {
    clock.current.elapsed = clock.current.paused ? 1.56 : 0;
    const canvas = ref.current!;
    if (typeof CanvasRenderingContext2D === 'undefined') return;
    return drawGuide(canvas, action.current, id, step, clock.current);
  }, [id, step]);
  return (
    <GymDialog
      title={guides[id][0]}
      close={close}
      secondary={rules ? 'Правила' : undefined}
      other={rules ?? close}
    >
      <div className="exercise-guide">
        {id === 'run' && (
          <div className="exercise-guide-steps">
            <SegmentedTabs
              ariaLabel="Управление на дорожке"
              items={steps.map(([label], index) => ({ id: String(index), label }))}
              activeTab={String(step)}
              onChange={(value) => select(Number(value))}
            />
          </div>
        )}
        <div className="exercise-guide-scene">
          <canvas width="800" height="840" aria-hidden="true" ref={ref} />
          {(id === 'barbell' || id === 'open' || id === 'endurance') && (
            <div className="guide-action" aria-hidden="true">
              <span ref={action} className="btn btn--cta" />
              <svg viewBox="-25 -24 80 96">
                <circle r="19" fill="none" stroke="#15e3ff" strokeWidth="3" />
                <path d={guideHand} fill="white" stroke="#123251" strokeWidth="3" />
              </svg>
            </div>
          )}
          <button
            onClick={() => pause(!paused)}
            aria-label={paused ? 'Запустить показ' : 'Приостановить показ'}
          >
            {paused ? '▶' : 'Ⅱ'}
          </button>
        </div>
        <p>{id === 'run' ? steps[step]![1] : guides[id][1]}</p>
        {partner && id === 'open' && (
          <p>Выберите «Свой», чтобы тренировать обоих. Со случайным вратарём напарник отдыхает.</p>
        )}
      </div>
    </GymDialog>
  );
}

// Only an explicit dismissal marks this exercise as seen. Storage is per player and device.
export function FirstGuide({
  owner,
  id,
  partner,
}: {
  owner: string;
  id: GuideId;
  partner?: boolean;
}) {
  const key =
    'hockey.exercise-guide.v1:' + owner + ':' + id + (id === 'open' && partner ? ':team' : '');
  const [seen, setSeen] = useState(() => {
    try {
      return !!localStorage.getItem(key);
    } catch {
      return false;
    }
  });
  if (seen) return null;
  return (
    <ExerciseGuide
      id={id}
      partner={!!partner}
      close={() => {
        setSeen(true);
        try {
          localStorage.setItem(key, '1');
        } catch {
          /* Replay remains available. */
        }
      }}
    />
  );
}
