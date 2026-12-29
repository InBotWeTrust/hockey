import {createContext, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';
import {useLocation} from 'react-router-dom';
import {StartupSplash} from '../onboarding/StartupSplash.js';
import {opensCityMap} from '../app/GameEntryRoute.js';

interface Launch {
  background: (ready: boolean) => void;
  motion: (ready: boolean) => void;
  controls: (ready: boolean) => void;
  fail: () => void;
}
const Context = createContext<Launch | null>(null);
export const useInitialMap = () => useContext(Context);

// Only the first authenticated map owns the shield. Keep the route mounted underneath it
// so layout, the game menu portal and the actual map image can finish in parallel.
export function InitialMapGate({children, authenticated}: {children: ReactNode; authenticated: boolean}) {
  const {pathname, search} = useLocation();
  const onMap = authenticated && (pathname === '/sections' || (pathname === '/' && opensCityMap(search)));
  const [pending, setPending] = useState(onMap);
  const [background, setBackground] = useState(false);
  const [motion, setMotion] = useState(false);
  const [controls, setControls] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const launch = useMemo(() => ({
    background: setBackground, motion: setMotion, controls: setControls, fail: () => setFailed(true),
  }), []);
  const active = pending && onMap;
  useEffect(() => {
    if (!active) {
      setPending(false);
      return;
    }
    const timeout = window.setTimeout(launch.fail, 20000);
    return () => window.clearTimeout(timeout);
  }, [active, launch, attempt]);
  useEffect(() => {
    if (!active || !background || !motion || !controls) return;
    const frame = requestAnimationFrame(() => setPending(false));
    return () => cancelAnimationFrame(frame);
  }, [active, background, motion, controls]);

  function retry() {
    setFailed(false);
    setBackground(false);
    setMotion(false);
    setControls(false);
    setAttempt(n => n + 1);
  }

  return <Context.Provider key={attempt} value={active ? launch : null}>
    {children}
    {active && (failed
      ? <StartupSplash message="Не удалось загрузить карту. Проверьте соединение." retry={retry} />
      : <StartupSplash />)}
  </Context.Provider>;
}
