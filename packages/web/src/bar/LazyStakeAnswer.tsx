import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { InvitationToast } from '../components/InvitationToast.js';

const Answer = lazy(() => import('./DuelActions.js').then((m) => ({ default: m.StakeAnswer })));

type Props = Omit<ComponentProps<typeof Answer>, 'renderToast'> & {
  toast?: ComponentProps<typeof InvitationToast>;
};

export function LazyStakeAnswer({ toast, ...props }: Props) {
  const loading = <small>Загружаем условия…</small>;
  if (!toast)
    return (
      <Suspense fallback={loading}>
        <Answer {...props} />
      </Suspense>
    );

  const renderToast = (actions: ReactNode, detail?: ReactNode) => (
    <InvitationToast {...toast} detail={detail}>
      {toast.children}
      {actions}
    </InvitationToast>
  );
  return (
    <Suspense fallback={renderToast(loading)}>
      <Answer {...props} renderToast={renderToast} />
    </Suspense>
  );
}
