import { act, fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import versions from '../app/cosmetic-artwork-versions.json';
import { KeeperArtwork, savePose } from './KeeperFrames';
import { KeeperIce } from './KeeperIce';
import { SlalomIce } from './SlalomIce';
import { build, defaults } from './drills';
const uniform = vi.hoisted(() => ({
  src: '/shop/cosmetics/uniforms/amber/goalie-ready.webp?v=old',
  fallback: '/sprites/training-goalie-amateur.webp',
}));
vi.mock('../gym/AthleteCondition', () => ({ useAthleteSprite: () => uniform }));
const props = {
  paused: true,
  seed: 'kit',
  clock: { current: 0 },
  fatigue: { current: null },
  update: vi.fn(),
};
it('loads only the active keeper’s save frames and falls back when a pose is missing', () => {
  const { container } = render(<KeeperIce {...props} plan={build('defense', defaults)} />);
  const images = Array.from(container.querySelectorAll('.keeper-pose image'));
  expect(images).toHaveLength(4);
  for (const pose of ['ready', 'save', 'stick', 'glove']) {
    const image = container.querySelector('[data-pose="' + pose + '"]');
    expect(image?.getAttribute('href')).toMatch(
      new RegExp('^/shop/cosmetics/uniforms/amber/goalie-' + pose + '[.]webp[?]v=[a-f0-9]{12}$'),
    );
  }
  fireEvent.error(container.querySelector('[data-pose="stick"]')!);
  expect(container.querySelector('[data-pose="stick"]')?.getAttribute('href')).toContain(
    'amber/goalie-save.webp',
  );
});
it.each([0, 1])('loads only the active keeper’s skating frames for exercise %i', (exercise) => {
  const { container } = render(
    <SlalomIce
      {...props}
      setElapsed={vi.fn()}
      passed={0}
      plan={build('speed', { ...defaults, exercise })}
    />,
  );
  expect(container.querySelectorAll('[data-pose]')).toHaveLength(3);
  for (const pose of ['ready', 'impact', 'fall'])
    expect(container.querySelector('[data-pose="' + pose + '"]')?.getAttribute('href')).toContain(
      '/amber/goalie-' + pose + '.webp?v=',
    );
});

it.each([
  [-11, 'stick'],
  [-10, 'save'],
  [0, 'save'],
  [10, 'save'],
  [11, 'glove'],
] as const)('shows the corresponding pose at contact %i', (delta, pose) => {
  expect(savePose(delta, 10)).toBe(pose);
});

it.each([
  ['kit0', 'save'],
  ['kit5', 'stick'],
  ['kit16', 'glove'],
] as const)('plays %s with the actual contact frame %s and recovers', (seed, expected) => {
  let tick!: FrameRequestCallback;
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => {
    tick = fn;
    return 1;
  });
  try {
    const { container, unmount } = render(
      <KeeperIce {...props} seed={seed} paused={false} plan={build('defense', defaults)} />,
    );
    const active = () =>
      container.querySelector('[data-pose][visibility="visible"]')?.getAttribute('data-pose');
    expect(active()).toBe('ready');
    act(() => tick(2506));
    expect(active()).toBe(expected);
    const caught = () => container.querySelector('.keeper-pose [data-game-puck]');
    expect(!!caught()).toBe(expected === 'glove');
    if (expected === 'glove') {
      expect(container.querySelector('svg > g > [data-game-puck]')?.parentElement?.getAttribute('visibility')).toBe('hidden');
    }
    act(() => tick(2581));
    const spray = () => container.querySelector('.keeper-pose [data-spray]')?.getAttribute('d');
    expect(spray()).toContain('M');
    act(() => tick(3500));
    expect(spray()).toBeFalsy();
    expect(active()).toBe('ready');
    expect(caught()).toBeNull();
    unmount();
  } finally {
    frame.mockRestore();
    now.mockRestore();
  }
});

it.each(Object.keys(versions).filter((path) => path.endsWith('/goalie-ready.webp')))(
  'anchors side saves to the original butterfly canvas for %s',
  (src) => {
    const { container } = render(
      <svg>
        <KeeperArtwork skating={false} src={src} pose="save" />
      </svg>,
    );
    const frame = (action: string) => container.querySelector('[data-pose="' + action + '"]')!;
    for (const action of ['stick', 'glove'])
      for (const key of ['x', 'y', 'width', 'height']) {
        expect(Number(frame(action).getAttribute(key))).toBeCloseTo(
          Number(frame('save').getAttribute(key)),
          4,
        );
      }
  },
);
