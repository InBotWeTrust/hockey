import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { DAILY_PERIOD_SPEED_PRESETS } from '@hockey/game-core';
import { PlayView } from '../game/PlayView.js';
import type * as ReactModule from 'react';
import { Goal } from '../game/renderer/Goal.js';

type PixiAppStub = {
  stage: { children: unknown[]; addChild: (child: unknown) => void };
  ticker: unknown;
};

const pixiHarness = vi.hoisted(() => ({
  app: null as PixiAppStub | null,
}));

vi.mock('../game/PixiStage.js', async () => {
  const React = await vi.importActual<typeof ReactModule>('react');
  return {
    PixiStage({
      onReady,
    }: {
      onReady: (
        app: PixiAppStub,
        scale: { factor: number; offsetX: number; offsetY: number },
      ) => void;
    }) {
      React.useEffect(() => {
        const app = {
          stage: {
            children: [] as unknown[],
            addChild(child: unknown) {
              this.children.push(child);
            },
          },
          ticker: {
            add: vi.fn(),
            remove: vi.fn(),
          },
        };
        pixiHarness.app = app;
        onReady(app, { factor: 1, offsetX: 0, offsetY: 0 });
      }, [onReady]);
      return <div data-testid="pixi-stage-stub" />;
    },
  };
});

vi.mock('../game/RinkSvg.js', () => ({
  RinkSvg: () => <div data-testid="rink-svg-stub" />,
}));

function rinkLayerChildren(): { visible: boolean }[] {
  const layer = pixiHarness.app?.stage.children[0] as
    | { children?: { visible: boolean }[] }
    | undefined;
  return layer?.children ?? [];
}

const noopSubmit = async () => null;

function renderPlayView(props: { showIceCar: boolean }) {
  return render(
    <PlayView
      suppressedByModal={true}
      showIceCar={props.showIceCar}
      onBack={() => undefined}
      active={false}
      seed={null}
      goalieId="rookie"
      periodNumber={1}
      periodSpeedPresets={[...DAILY_PERIOD_SPEED_PRESETS]}
      goals={0}
      shots={0}
      shotsTotal={30}
      inactiveAction={() => null}
      optimisticAddShot={() => undefined}
      submitShot={noopSubmit}
      applyState={() => undefined}
    />,
  );
}

describe('PlayView rink availability visuals', () => {
  beforeEach(() => {
    pixiHarness.app = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('replaces the ice car with the goal when an unavailable rink becomes available', async () => {
    const view = renderPlayView({ showIceCar: true });

    await waitFor(() => {
      expect(rinkLayerChildren().length).toBeGreaterThanOrEqual(5);
    });
    expect(rinkLayerChildren()[0]?.visible).toBe(true);
    expect(rinkLayerChildren()[1]?.visible).toBe(false);

    view.rerender(
      <PlayView
        suppressedByModal={true}
        showIceCar={false}
        onBack={() => undefined}
        active={false}
        seed={null}
        goalieId="rookie"
        periodNumber={1}
        periodSpeedPresets={[...DAILY_PERIOD_SPEED_PRESETS]}
        goals={0}
        shots={0}
        shotsTotal={30}
        inactiveAction={() => null}
        optimisticAddShot={() => undefined}
        submitShot={noopSubmit}
        applyState={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(rinkLayerChildren()[0]?.visible).toBe(false);
      expect(rinkLayerChildren()[1]?.visible).toBe(true);
    });
  });

  it('fits play controls inside the visual viewport with the platform-specific play inset', async () => {
    renderPlayView({ showIceCar: false });

    const root = await screen.findByRole('main');

    expect(root).toHaveStyle({
      bottom: 'auto',
      height:
        'calc(var(--app-viewport-height, 100dvh) - var(--app-safe-top) - 6px - var(--app-play-safe-bottom))',
    });
  });

  it('locks an inactive rink start immediately while keeping the visible goal in place', async () => {
    const goalUpdate = vi.spyOn(Goal.prototype, 'update');
    const inactiveAction = vi.fn(() => null);
    render(
      <PlayView
        suppressedByModal={true}
        showIceCar={false}
        onBack={() => undefined}
        active={false}
        seed={null}
        goalieId="rookie"
        periodNumber={1}
        periodSpeedPresets={[...DAILY_PERIOD_SPEED_PRESETS]}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotButtonLabel="НАЧАТЬ"
        inactiveAction={inactiveAction}
        entranceBeforeInactiveAction={true}
        optimisticAddShot={() => undefined}
        submitShot={noopSubmit}
        applyState={() => undefined}
      />,
    );

    await screen.findByRole('button', { name: 'НАЧАТЬ' });
    goalUpdate.mockClear();

    const startButton = screen.getByRole('button', { name: 'НАЧАТЬ' });
    fireEvent.click(startButton);

    await waitFor(() => expect(goalUpdate).toHaveBeenCalled());
    expect(startButton).toBeDisabled();
    expect(inactiveAction).not.toHaveBeenCalled();
    expect(goalUpdate).toHaveBeenCalledWith(expect.anything(), 0, 0);
    expect(goalUpdate).not.toHaveBeenCalledWith(expect.anything(), 0, -140);
  });

  it('keeps the players on the rink when starting the period fails', async () => {
    let now = 0;
    const animationFrames: FrameRequestCallback[] = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => {
      animationFrames.push(callback);
      return animationFrames.length;
    });
    const inactiveAction = vi.fn(async () => null);
    render(
      <PlayView
        suppressedByModal={true}
        showIceCar={false}
        onBack={() => undefined}
        active={false}
        seed={null}
        goalieId="rookie"
        periodNumber={1}
        periodSpeedPresets={[...DAILY_PERIOD_SPEED_PRESETS]}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotButtonLabel="НАЧАТЬ"
        inactiveAction={inactiveAction}
        entranceBeforeInactiveAction={true}
        optimisticAddShot={() => undefined}
        submitShot={noopSubmit}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'НАЧАТЬ' }));
    now = 1_400;
    await act(async () => {
      animationFrames.shift()?.(now);
      await Promise.resolve();
    });

    await waitFor(() => expect(inactiveAction).toHaveBeenCalledTimes(1));
    expect(rinkLayerChildren().slice(1, 5).map((child) => child.visible)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(screen.getByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
  });
});

it.each(['android', 'telegram', 'web'])('fires on completed tap only and keeps keyboard clicks in %s', async (platform) => {
  if (platform === 'android') vi.stubGlobal('__HOCKEY_NATIVE__', { platform });
  if (platform === 'telegram') vi.stubGlobal('Telegram', { WebApp: { initData: 'fixture' } });
  try {
    const action = vi.fn();
    render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined} active seed="seed" goalieId="rookie"
      periodNumber={1} periodSpeedPresets={[...DAILY_PERIOD_SPEED_PRESETS]}
      goals={0} shots={0} shotsTotal={30} optimisticAddShot={() => undefined}
      observationAction={action} submitShot={noopSubmit} applyState={() => undefined} />);
    const button = await screen.findByRole('button', {name:'БРОСОК'});
    const touch = () => fireEvent(button, Object.assign(
      new Event('pointerdown', { bubbles: true, cancelable: true }),
      { pointerType: 'touch', isPrimary: true, button: 0 },
    ));
    touch();
    expect(action).not.toHaveBeenCalled();
    fireEvent.pointerCancel(button);
    expect(action).not.toHaveBeenCalled();

    touch();
    fireEvent.pointerUp(button);
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 });
    expect(action).toHaveBeenCalledTimes(1);
    fireEvent.click(button, { detail: 0 });
    expect(action).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
