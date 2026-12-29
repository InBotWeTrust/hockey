import { lazy, Suspense, type ComponentProps } from 'react';
const Answer = lazy(() => import('./DuelActions.js').then((m) => ({ default: m.StakeAnswer })));
export function LazyStakeAnswer(props: ComponentProps<typeof Answer>) {
  return (
    <Suspense fallback={<small>Загружаем условия…</small>}>
      <Answer {...props} />
    </Suspense>
  );
}
