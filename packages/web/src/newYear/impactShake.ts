export function impactShake(surface: Element | null) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  surface?.animate?.(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-1.6px)' },
      { transform: 'translateX(1.2px)' },
      { transform: 'translateX(-0.7px)' },
      { transform: 'translateX(0)' },
    ],
    135,
  );
}
