import { useLayoutEffect, useRef, useState } from 'react';

/** Decode the mounted artwork once per entry. Mood and lighting changes stay live. */
export function useBarSceneReady() {
  const scene = useRef<HTMLElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const room = scene.current;
    if (!room || typeof HTMLImageElement.prototype.decode !== 'function') {
      setStatus('ready');
      return;
    }
    const images = Array.from(room.querySelectorAll<HTMLImageElement>('.bar-map-world img, .bar-avatar-dock img'));
    let active = true;
    const finish = (result: 'ready' | 'failed') => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      setStatus(result);
    };
    const timer = setTimeout(() => finish('failed'), 12000);
    const decoded = images.map(async image => {
      if (attempt && !image.naturalWidth) image.src = image.currentSrc || image.src;
      const src = image.src;
      try {
        await image.decode();
      } catch {
        // A character can switch to a fallback or another expression while decoding.
        if (image.src !== src) await image.decode();
        else if (image.hasAttribute('data-bar-map-background')) throw new Error('Missing bar background');
      }
    });
    void Promise.all(decoded).then(() => finish('ready'), () => finish('failed'));
    return () => { active = false; clearTimeout(timer); };
  }, [attempt]);

  return { scene, status, retry: () => { setStatus('loading'); setAttempt(n => n + 1); } };
}
