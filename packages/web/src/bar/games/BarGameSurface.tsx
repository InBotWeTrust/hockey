import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {useNavigate} from 'react-router-dom';
import {SectionLoading} from '../../components/SectionLoading.js';
import {gameInteractionProps} from '../../game/gameInteraction.js';

export function BarGameLoading({error, retry}: {error?: string | null; retry?: () => void}) {
  const navigate = useNavigate();
  return <div className="bar-scene-loading">
    {!error ? <SectionLoading message="Загружаем партию…" /> : <>
      {retry ? <SectionLoading message={error} retry={retry} /> : <p role="alert">{error}</p>}
      <button className="btn btn--ghost" onClick={() => navigate('/bar', {replace: true})}>
        Вернуться в бар
      </button>
    </>}
  </div>;
}

// Read the actual character/online background selected by CSS. Only local game art
// belongs to the first frame; a remote player avatar must never block a turn.
function sceneImages(root: HTMLElement) {
  const images = new Map<string, HTMLImageElement>();
  function add(url: string) {
    if (!url || images.has(url)) return;
    const image = new Image();
    image.src = url;
    images.set(url, image);
  }
  for (const element of [root, ...root.querySelectorAll('.bar-checkers-surround')]) {
    const background = getComputedStyle(element).backgroundImage;
    for (const match of background.matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(match[1]!);
  }
  if (root.classList.contains('durak-screen')) add('/bar/cards/table-foreground-mask.svg');
  for (const svg of root.querySelectorAll('svg image')) add(svg.getAttribute('href') ?? '');
  for (const image of root.querySelectorAll<HTMLImageElement>('img[src^="/bar/cards/"],img[src^="/bar/games/"]')) {
    images.set(image.src, image);
  }
  return images;
}

export function BarGameSurface({children, className, ...attrs}: {
  children: ReactNode;
  className: string;
  'data-game'?: string;
  'data-character'?: string | null;
}) {
  const root = useRef<HTMLElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useLayoutEffect(() => {
    const scene = root.current;
    if (!scene || typeof HTMLImageElement.prototype.decode !== 'function') {
      setStatus('ready');
      return;
    }
    let active = true;
    let frame = 0;
    const finish = (result: 'ready' | 'failed') => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      setStatus(result);
    };
    const timer = setTimeout(() => finish('failed'), 12000);
    const images = sceneImages(scene);
    const decode = async () => {
      await Promise.all([...images.values()].map(image => image.decode()));
      if (!active) return;
      // The SVG table shares the decoded resource but paints in its own frame.
      frame = requestAnimationFrame(() => finish('ready'));
    };
    void decode().catch(() => finish('failed'));
    return () => {active = false; clearTimeout(timer); cancelAnimationFrame(frame);};
  }, [attempt]);

  const busy = status !== 'ready';
  return <>
    {/* A failed SVG image keeps its error even when a separate preload later succeeds. */}
    <main key={attempt} {...gameInteractionProps} {...attrs} className={className} ref={root}
      aria-busy={busy} style={busy ? {visibility:'hidden', pointerEvents:'none'} : undefined}>
      {children}
    </main>
    {busy && (status === 'failed'
      ? <BarGameLoading error="Не удалось загрузить игровое поле." retry={() => {
          setStatus('loading');
          setAttempt(n => n + 1);
        }}/>
      : <BarGameLoading />)}
  </>;
}
