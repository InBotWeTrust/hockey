import { useAuthStore } from '../auth/authStore.js';
import { canAccessAndroidRelease } from '../mobileUpdate/access.js';

import { isNativeAndroid } from '../platform/runtime.js';

export function AndroidReleaseAccess({ children }: { children: JSX.Element }): JSX.Element | null {
  const allowed = useAuthStore((state) => canAccessAndroidRelease(state.user?.role));
  return allowed && (isNativeAndroid() || /Android/i.test(navigator.userAgent)) ? children : null;
}
