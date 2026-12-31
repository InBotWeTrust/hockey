import {SectionLoading} from '../components/SectionLoading.js';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { withGameRequestTimeout } from '../api/requestTimeout.js';
import { useNavigate } from 'react-router-dom';
import { fetchBarAccess, type BarAccess, type BarVisit } from './olegFightApi.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { X } from 'lucide-react';
import { BarReopeningCountdown } from './BarReopeningCountdown.js';
const OlegFightPanel = lazy(() => import('./OlegFightPanel.js').then(module => ({default:module.OlegFightPanel})));
import {useBarLighting} from './barLighting.js';
import {barStreet} from './barArtwork.js';
export function BarAccessGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<BarAccess | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [fightId, setFightId] = useState<string|null>(null);
  const lighting = useBarLighting('blocked', !!access?.blockedUntil && !fightId);
  const acknowledged = useRef(new Set<string>());
  const navigate = useNavigate();
  useEffect(() => {
    let pending: symbol | undefined;
    let requested = false;
    let online = navigator.onLine !== false;
    let pageActive = true;
    const invalidate = () => {
      pending = undefined;
      requested = false;
    };
    let visible = document.visibilityState === 'visible';
    let allowed = true;
    let supportsVisits = typeof globalThis.crypto?.randomUUID === 'function';
    let visit: { id: string; step: number; last: number } | null = null;
    const finish = () => {
      const current = visit;
      visit = null;
      if (current && Date.now() > current.last) {
        void fetchBarAccess({ visitId: current.id, step: current.step }, { keepalive: true }).catch(() => {});
      }
    };
    const read = async () => {
      if (!online || !pageActive) return;
      if (pending) {
        requested = true;
        return;
      }
      const check = Symbol();
      pending = check;
      try {
        // Piggyback on the existing access checks. Only the server measures rest.
        const now = Date.now();
        if (supportsVisits && allowed && visible && !visit) {
          visit = { id: crypto.randomUUID(), step: 0, last: now };
        }
        let pulse: BarVisit | undefined;
        if (visit && (visit.step === 0 || now - visit.last >= 30000)) {
          pulse = { visitId: visit.id, step: visit.step++ };
          visit.last = now;
        }
        const next = await withGameRequestTimeout(signal =>
          fetchBarAccess(pulse, { signal }).catch((error: unknown) => {
            const status = (error as { status?: number } | null)?.status;
            if (pending !== check || !pulse || (status !== 404 && status !== 405)) throw error;
            supportsVisits = false;
            visit = null;
            return fetchBarAccess(undefined, { signal });
          }),
        );
        if (pending === check) {
          const latest = next.fightId && acknowledged.current.has(next.fightId) ? {...next, fightId:null} : next;
          allowed = !latest.blockedUntil && !latest.fightId;
          if (!allowed) visit = null;
          setAccess(latest);
          if (latest.fightId) setFightId(latest.fightId);
          setError(false);
        }
      } catch {
        if (pending === check) {
          visit = null;
          setError(true);
        }
      } finally {
        if (pending === check) {
          pending = undefined;
          if (requested) {
            requested = false;
            void read();
          }
        }
      }
    };
    const offline = () => {
      online = false;
      visit = null;
      invalidate();
      setError(true);
    };
    const reconnect = () => {
      online = true;
      void read();
    };
    const hide = () => {
      pageActive = false;
      invalidate();
      finish();
    };
    const show = () => {
      if (pageActive) return;
      pageActive = true;
      visible = document.visibilityState === 'visible';
      online = navigator.onLine !== false;
      void read();
    };
    if (online) void read();
    else setError(true);
    const timer = setInterval(() => void read(), 5000);
    const changed = () => void read();
    const visibility = () => {
      visible = document.visibilityState === 'visible';
      if (visible) void read();
      else {
        invalidate();
        finish();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('bar-access-changed', changed);
    window.addEventListener('offline', offline);
    window.addEventListener('online', reconnect);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => {
      invalidate();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      finish();
      window.removeEventListener('bar-access-changed', changed);
    };
  }, [retry]);
  if (fightId)
    return <Suspense fallback={<SectionLoading />}><OlegFightPanel id={fightId} onDone={next=>{
      acknowledged.current.add(fightId);
      setFightId(null);setAccess(next);
      if (next.blockedUntil) navigate('/sections', {replace:true});
      else navigate('/bar', {replace:true});
    }}/></Suspense>;
  if (access?.blockedUntil) {
    const leave=()=>navigate('/sections', {replace:true});
    return <AccessibleModal title="«4-й период» закрыт для тебя" ariaLabel="Бар закрыт" onClose={leave}
      cardClassName="bar-oleg-result" headerAction={<button className="icon-btn" aria-label="Закрыть" onClick={leave}><X size={18}/></button>}>
      <img src={barStreet('oleg-blocked', lighting.phase)} alt="Олег стоит у входа и не пускает в бар"/>
      <p>Олег сегодня тебя больше не пустит.</p>
      <BarReopeningCountdown until={access.blockedUntil} onExpire={()=>window.dispatchEvent(new Event('bar-access-changed'))}/>
      <div className="modal-actions"><button className="btn btn--cta" onClick={leave}>Понятно</button></div>
    </AccessibleModal>;
  }
  if (error)
    return <SectionLoading message="Не удалось проверить доступ в бар." retry={() => setRetry(n => n + 1)} />;
  if (!access)
    return <SectionLoading />;
  return <>{children}</>;
}
