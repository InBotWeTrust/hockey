import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { build, defaults } from './drills';
import { KeeperIce } from './KeeperIce';
import { contactY, keeperY } from './geometry';

it.each(['stick', 'glove', 'pads', 'balanced'] as const)(
  'replays the legacy %s contact zone on the moving keeper',
  (focus) => {
    const plan = { ...build('defense', defaults), focus };
    plan.team.goalie.style = { bias: 1, pads: 0 };
    plan.team.goalieFirst = 0;
    plan.team.slowLoss = 1;
    const { container } = render(
      <KeeperIce
        plan={plan}
        seed="test"
        clock={{ current: 0 }}
        fatigue={{ current: null }}
        paused
        update={vi.fn()}
      />,
    );
    const band = container.querySelector('.keeper-pose rect');
    if (focus === 'balanced') {
      expect(band).toBeNull();
      return;
    }
    expect(band).toBeTruthy();
    const width = plan.team.width - 1;
    const a =
      focus === 'stick' ? (-width * 0.7) / 3 : focus === 'pads' ? -width * 0.1 : width * 0.1;
    const b =
      focus === 'stick' ? -width * 0.1 : focus === 'pads' ? width * 0.1 : (width * 0.7 * 2) / 3;
    const n = (key: string) => Number(band!.getAttribute(key));
    expect(n('x')).toBeCloseTo(a);
    expect(n('width')).toBeCloseTo(b - a);
    expect(n('y') + n('height') / 2).toBeCloseTo(contactY - keeperY);
    expect(n('fill-opacity')).toBeGreaterThan(0);
    expect(n('fill-opacity')).toBeLessThan(1);
    expect(band!.parentElement?.getAttribute('transform')).toContain('translate');
  },
);

it.each(['stick', 'glove', 'pads', 'balanced'] as const)(
  'only adds sway to balanced steering: %s',
  (focus) => {
    const plan = { ...build('defense', defaults), focus };
    const moves: [number, number, number][] = [];
    let frame!: FrameRequestCallback;
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const animation = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => {
      frame = fn;
      return 1;
    });
    try {
      const view = render(
        <KeeperIce
          plan={plan}
          moves={{ current: moves }}
          seed="test"
          clock={{ current: 0 }}
          fatigue={{ current: null }}
          paused={false}
          update={vi.fn()}
        />,
      );
      act(() => frame(250));
      expect(moves.at(-1)?.[0]).toBe(250);
      if (focus === 'balanced') expect(moves.at(-1)?.[1]).not.toBe(0.5);
      else expect(moves.at(-1)?.[1]).toBe(0.5);
      view.unmount();
    } finally {
      now.mockRestore();
      animation.mockRestore();
    }
  },
);
