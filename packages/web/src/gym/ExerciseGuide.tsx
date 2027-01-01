import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { GymDialog } from './GymDialog';
import type { ShotResult } from '@hockey/game-core';
import { ResultModal } from '../components/ResultModal';
import { drawGuide, guideHand, guideResultMs } from './guideScene';
import { Info } from 'lucide-react';
import { CityHint } from '../city/CityHint';
import './guide.css';

const guides = {
  run: [
    'Бег на дорожке',
    'Начни с любого следа и чередуй ноги. Если шкала пульса пожелтела, сбавь темп. Не пропускай следы. Дождись зелёного кольца и нажми на след.',
  ],
  barbell: [
    'Жим штанги',
    'У тебя 2,5 секунды на жим. Быстро нажимай «Жать», чтобы поднять гриф до пунктира. В оранжевой зоне жми чаще.',
  ],
  open: [
    'Открытая тренировка',
    'Следи за вратарём. Нажми «Бросок», когда откроется угол ворот. Пока шайба летит, вратарь успеет сдвинуться.',
  ],
  cones: [
    'Сбей фишки',
    'Коснись льда и веди пальцем в нужную сторону. Направляй вратаря прямо на фишки, чтобы сбить их.',
  ],
  slalom: [
    'Вратарский слалом',
    'Веди пальцем по льду, чтобы вратарь проехал между фишками. Сразу поворачивай к следующим воротам.',
  ],
  defense: [
    'Последний рубеж',
    'Хоккеисты бросают по очереди. Следи за шайбой и двигай ползунок влево или вправо, чтобы вратарь отбил бросок.',
  ],
  endurance: [
    'Броски на время',
    'Чем больше шайб отобьёт вратарь, тем лучше. Нажми «Бросок», когда вратарь окажется на пути шайбы. Как только исчезнет надпись «Отдых», бросай снова.',
  ],
} as const;
export type GuideId = keyof typeof guides;
export const exerciseTitle = (id: GuideId) => guides[id][0];
const steps = [
  ['Шаги', guides.run[1]],
  [
    'Рывок',
    'Для обычного бега нажми на белый след. Для рывка выбери золотой и не пропусти следующие шесть шагов.',
  ],
  ['Подъём', 'Потяни след со стрелкой вниз. Повтори на следующем шаге.'],
  ['Прыжок', 'Когда следы соединятся, нажми на оба сразу двумя пальцами.'],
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
  const [result, setResult] = useState<ShotResult | null>(null);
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
    setResult(null);
    clock.current.elapsed = clock.current.paused ? 1.56 : 0;
    const canvas = ref.current!;
    if (typeof CanvasRenderingContext2D === 'undefined') return;
    return drawGuide(canvas, action.current, id, step, clock.current, setResult);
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
          {result && (
            <div className="guide-result" aria-hidden="true" data-pair={id === 'defense'} data-paused={paused}>
              <ResultModal
                contained
                result={result}
                title={result.type === 'goal' ? 'Гол' : 'Сейв'}
                durationMs={guideResultMs}
              />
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
          <p>
            <strong>«Свой»</strong>. Ты тренируешь и хоккеиста, и вратаря.
            <br />
            <strong>«Случайный»</strong>. Ты тренируешь только хоккеиста, а твой вратарь отдыхает.
          </p>
        )}
      </div>
    </GymDialog>
  );
}

const introductions: Record<GuideId, string> = {
  run: 'Тренируй выносливость хоккеиста. Нажимай на следы в ритме бега.',
  barbell: 'Чтобы увеличить силу броска, выбери вес штанги и число жимов. На каждый жим у тебя 2,5 секунды.',
  open: 'Тренируй хоккеиста бросками по воротам. Следи за вратарём и бросай, когда откроется угол.',
  cones: 'Развивай скорость вратаря. Веди пальцем по льду и сбивай фишки.',
  slalom: 'Развивай скорость вратаря. Проведи его через все ворота до конца отсчёта.',
  defense: 'Тренируй защиту. Двигай вратаря ползунком и отбивай броски.',
  endurance: 'Тренируй выносливость вратаря. Бросай так, чтобы он успел отбить как можно больше шайб.',
};

export function ExerciseHint({ id, partner, close }: {
  id: GuideId;
  partner?: boolean;
  close: () => void;
}) {
  const hint = useRef<HTMLElement>(null);
  useEffect(() => {
    const scroll = hint.current?.closest('.section-scene__scroll');
    if (!scroll) return;
    const dismissOnScroll = () => {
      if (scroll.scrollTop > 24) close();
    };
    scroll.addEventListener('scroll', dismissOnScroll, { passive: true });
    return () => scroll.removeEventListener('scroll', dismissOnScroll);
  }, [close]);
  useLayoutEffect(() => {
    const card = hint.current;
    const anchor = card?.closest('.exercise-hint-anchor');
    const tab = anchor?.querySelector('[role="tab"][aria-selected="true"]');
    const targetButton = anchor?.querySelector('.ice-task .section-info-btn') ?? tab;
    if (!card || !anchor || !targetButton) return;
    const align = () => {
      const bounds = card.getBoundingClientRect();
      const target = targetButton.getBoundingClientRect();
      const offset = target.left + target.width / 2 - bounds.left;
      card.style.setProperty('--tip-offset', Math.max(24, Math.min(bounds.width - 24, offset)) + 'px');
    };
    align();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(align);
    observer.observe(anchor);
    observer.observe(targetButton);
    observer.observe(card);
    return () => observer.disconnect();
  }, [id]);
  return (
    <CityHint
      cardRef={hint}
      className="exercise-hint"
      tip="top"
      label={guides[id][0]}
      title={id === 'open' ? 'Как бросать по воротам' : guides[id][0]}
      actions={<button type="button" onClick={close}>Понятно</button>}
    >
      {introductions[id]}
      {id === 'open' && partner && ' Выбери «Свой», чтобы вратарь тоже получал очки.'}
      {' '}Нажми <Info size={14} aria-label="Как играть" />, чтобы увидеть пример.
    </CityHint>
  );
}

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
  useEffect(() => {
    if (seen) return;
    try {
      localStorage.setItem(key, '1');
    } catch {
      // The hint can still be dismissed when storage is disabled.
    }
  }, [key, seen]);
  if (seen) return null;
  return <ExerciseHint id={id} partner={!!partner} close={() => setSeen(true)} />;
}
