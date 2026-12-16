import { useEffect, useState } from 'react';
import { apiFetch } from '../api/apiFetch';

export function useNewYearMode(owner?: string) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    setEnabled(false);
    if (!owner) return;
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const mode = await apiFetch<{ enabled: boolean }>('/new-year/mode');
        if (active) setEnabled(mode.enabled === true);
      } catch {
        // Keep the last known state during a transient connection failure.
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner]);
  return enabled;
}
