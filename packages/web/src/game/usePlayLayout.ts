import { useLayoutEffect, useRef, useState } from 'react';

function outerBlockHeight(el: HTMLElement | null): number {
  if (!el) return 0;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return rect.height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
}

// The embedded scoreboard already sits inside the rink. Centering also contributes
// half the spare height, so reserve only the missing clearance on compact displays.
export function iceTopInset(statusBar: number, spare: number): number {
  const minimum = Math.max(0, statusBar - 14);
  return Math.min(minimum, Math.max(0, 2 * minimum - spare));
}

export function usePlayLayout(rinkRatio: number, { active = true, reserveNav = true, adaptIceTop = false } = {}) {
  const playRootRef = useRef<HTMLElement | null>(null);
  const scoreboardShellRef = useRef<HTMLDivElement | null>(null);
  const rinkAreaRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const [playLayout, setPlayLayout] = useState<{
    rinkWidth: number;
    rinkHeight: number;
    rinkSlotHeight: number;
    bottomSpace: number;
  } | null>(null);
  useLayoutEffect(() => {
    const root = playRootRef.current;
    const node = rinkAreaRef.current;
    const scoreboard = scoreboardShellRef.current;
    const controls = controlsRef.current;
    if (!active || !root || !node || !controls) return undefined;

    const updatePlayLayout = (): void => {
      const rootRect = root.getBoundingClientRect();
      const rinkAreaRect = node.getBoundingClientRect();
      const style = window.getComputedStyle(node);
      const paddingX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const maxWidth = Math.max(0, rinkAreaRect.width - paddingX);
      if (maxWidth <= 0 || rootRect.height <= 0) return;

      const nav = reserveNav ? document.querySelector<HTMLElement>('.bottom-nav-shell nav') : null;
      const navReserve = nav ? Math.max(54, rootRect.bottom - nav.getBoundingClientRect().top) : 0;
      const minBottomSpace = navReserve + 6;
      const preferredBottomSpace = navReserve + (navReserve > 0 ? 24 : 14);
      const fixedHeight = outerBlockHeight(scoreboard) + outerBlockHeight(controls);
      const availableForRinkAndBottom = Math.max(0, rootRect.height - fixedHeight);
      const fullWidthRinkHeight = maxWidth / rinkRatio;
      // Only use reclaimed status bar space for positioning. Size the ice
      // against the same unobstructed viewport as the standalone PWA.
      let reclaimedTop = 0;
      if (adaptIceTop && document.documentElement.classList.contains('app-native-android')) {
        const rootStyle = getComputedStyle(root);
        const statusBar = parseFloat(rootStyle.getPropertyValue('--android-safe-top'));
        const current = parseFloat(rootStyle.top) - 6;
        if (Number.isFinite(statusBar) && Number.isFinite(current)) {
          reclaimedTop = Math.max(0, statusBar - current);
          const spareAfterFullRink = availableForRinkAndBottom - fullWidthRinkHeight;
          const inset = Math.ceil(iceTopInset(statusBar, spareAfterFullRink + current - preferredBottomSpace));
          if (Math.abs(current - inset) > 0.5) root.style.setProperty('--app-safe-top', inset + 'px');
        }
      }
      const usableHeight = availableForRinkAndBottom - reclaimedTop;
      const bottomSpace = Math.min(
        preferredBottomSpace,
        Math.max(minBottomSpace, usableHeight - fullWidthRinkHeight),
      );
      const rinkSlotHeight = Math.max(0, availableForRinkAndBottom - bottomSpace);
      const rinkWidth = Math.min(maxWidth, Math.max(0, usableHeight - bottomSpace) * rinkRatio);
      const rinkHeight = rinkWidth / rinkRatio;

      setPlayLayout((prev) => {
        if (
          prev &&
          Math.abs(prev.rinkWidth - rinkWidth) < 0.5 &&
          Math.abs(prev.rinkHeight - rinkHeight) < 0.5 &&
          Math.abs(prev.rinkSlotHeight - rinkSlotHeight) < 0.5 &&
          Math.abs(prev.bottomSpace - bottomSpace) < 0.5
        ) {
          return prev;
        }
        return { rinkWidth, rinkHeight, rinkSlotHeight, bottomSpace };
      });
    };

    updatePlayLayout();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updatePlayLayout);
      observer.observe(root);
      observer.observe(node);
      if (scoreboard) observer.observe(scoreboard);
      observer.observe(controls);
    }
    // A changed status bar can arrive after resize, even when the rink already uses zero top padding.
    const insetObserver = adaptIceTop && document.documentElement.classList.contains('app-native-android')
      ? new MutationObserver(updatePlayLayout)
      : null;
    insetObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', updatePlayLayout);
    window.visualViewport?.addEventListener('resize', updatePlayLayout);
    return () => {
      observer?.disconnect();
      insetObserver?.disconnect();
      if (adaptIceTop) root.style.removeProperty('--app-safe-top');
      window.removeEventListener('resize', updatePlayLayout);
      window.visualViewport?.removeEventListener('resize', updatePlayLayout);
    };
  }, [rinkRatio, active, reserveNav, adaptIceTop]);

  return { playRootRef, scoreboardShellRef, rinkAreaRef, controlsRef, playLayout };
}
