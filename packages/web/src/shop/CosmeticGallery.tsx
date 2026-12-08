import { useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import type { CosmeticProduct } from '../api/cosmetics.js';
import { StoryProgress } from '../onboarding/StoryProgress.js';
import { StoryReplayNavigation } from '../onboarding/StoryReplayNavigation.js';

export function CosmeticGallery({ product }: { product: CosmeticProduct }): JSX.Element {
  const [slide, setSlide] = useState(0);
  const x = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const gesture = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null } | null>(null);
  const suppressClick = useRef(false);
  const images = product.kind === 'arena' ? [{ src: product.cover, label: product.title }]
    : product.images.filter(image => !/\/(?:ultimate-player-right(?:-shoot)?|player-(?:falling|rest))\.webp$/.test(image.src.split(/[?#]/)[0] ?? ''));
  const current = images[slide] ?? { src: product.cover, label: product.title };
  const canSwipe = product.kind === 'uniform' && images.length > 1;
  const change = (next: number) => setSlide(Math.max(0, Math.min(images.length - 1, next)));
  const settle = () => {
    x.stop();
    if (reduceMotion) x.set(0);
    else void animate(x, 0, { type: 'spring', bounce: 0, duration: 0.2 });
  };
  const cancel = () => { gesture.current = null; settle(); };

  return <div className="cosmetic-gallery" data-no-section-swipe="true"
    onPointerDown={event => {
      suppressClick.current = false;
      if (!canSwipe || !event.isPrimary || event.button !== 0) { cancel(); return; }
      if ((event.target as Element).closest('button')) return;
      x.stop();
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: null };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={event => {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (start.axis === null && Math.hypot(dx, dy) >= 8) start.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
      if (start.axis !== 'x') return;
      const atEdge = (dx > 0 && slide === 0) || (dx < 0 && slide === images.length - 1);
      x.set(atEdge ? dx * 0.2 : dx);
    }}
    onPointerUp={event => {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      gesture.current = null;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (start.axis === 'x' && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        suppressClick.current = true;
        change(slide + (dx < 0 ? 1 : -1));
      }
      settle();
    }}
    onPointerCancel={cancel}
    onLostPointerCapture={() => { if (gesture.current) cancel(); }}
    onClickCapture={event => {
      if (suppressClick.current && event.detail > 0) { event.preventDefault(); event.stopPropagation(); }
      suppressClick.current = false;
    }}
  >
    <motion.img className="cosmetic-gallery__image" src={current.src} alt={current.label} draggable={false}
      style={{ x, objectFit: product.kind === 'arena' || slide === 0 ? 'cover' : 'contain' }} />
    {canSwipe && <>
      <StoryProgress index={slide} count={images.length} />
      <StoryReplayNavigation previousDisabled={slide === 0} nextDisabled={slide === images.length - 1}
        onPrevious={() => change(slide - 1)} onNext={() => change(slide + 1)} />
    </>}
  </div>;
}
