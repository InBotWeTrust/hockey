export function impactShake(surface: Element | null, kind: 'helmet' | 'snowman' = 'helmet') {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const snowman = kind === 'snowman';
  const offsets = snowman ? [0, -5, 4, -3, 2, -1, 0] : [0, -1.6, 1.2, -0.7, 0];
  surface?.animate?.(
    offsets.map((x) => ({ transform: `translateX(${x}px)` })),
    snowman ? 200 : 135,
  );
}
