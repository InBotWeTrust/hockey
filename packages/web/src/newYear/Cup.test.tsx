import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Cup from './Cup.jsx';
import { readFileSync } from 'node:fs';
const styles = readFileSync('src/newYear/style.css', 'utf8');
const system = readFileSync('src/app/design-system.css', 'utf8');
import { apiFetch } from '../api/apiFetch';

vi.mock('../api/apiFetch', () => ({ apiFetch: vi.fn() }));
vi.mock('./scene.js', () => ({ renderer: () => ({ round: vi.fn() }) }));

it('shows the exit dialog above the rink and charges only when starting', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  try {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ cleared: [], remaining: 100, limit: 100 })
      .mockResolvedValueOnce({ cleared: [], remaining: 99, limit: 100, id: crypto.randomUUID() });
    render(<Cup close={vi.fn()} />);
    await screen.findByText('К игре');
    expect(screen.queryByText(/За каждую победу/)).toBeNull();
    fireEvent.click(await screen.findByText('К игре'));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('НАЧАТЬ'));
    await screen.findByText('НАЧИНАЕМ...');
    expect(apiFetch).toHaveBeenCalledWith(
      '/new-year/start',
      expect.objectContaining({ method: 'POST' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'На карту' }));
    await screen.findByText('Выйти на карту?');
    const layer = (css: string, selector: string) =>
      Number(
        css
          .split(selector + ' {')[1]
          ?.split('}')[0]
          ?.match(/z-index:\s*(\d+)/)?.[1],
      );
    expect(layer(styles, '.ny-page')).toBeLessThan(layer(system, '.modal-backdrop'));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('fits freeze messages like other bonus challenge scoreboard notices', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  const core = await import('@hockey/game-core/newYear');
  const frozen = vi.spyOn(core, 'playerFrozen').mockReturnValue(true);
  try {
    vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1], remaining: 100, limit: 100 });
    render(<Cup close={vi.fn()} />);
    fireEvent.click(await screen.findByText('К игре'));
    const message = await screen.findByText(/Ты замёрз!/);
    expect(message.closest('[role="status"]')).toHaveClass('fitted-scoreboard-notice');
    expect(message).toHaveStyle({ fontSize: '12px' });
  } finally {
    frozen.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('uses the gameplay background and keeps the controls below the flexible rink slot', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [], remaining: 100, limit: 100 });
  const bounds = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, 390, this.matches('.play-controls') ? 68 : 838);
    });
  const css = document.createElement('style');
  css.textContent = styles + ' .play-controls { margin: 0 auto }';
  document.head.append(css);
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  try {
    render(<Cup close={vi.fn()} />);
    fireEvent.click(await screen.findByText('К игре'));
    const controls = screen.getByText('НАЧАТЬ').parentElement!;
    expect(controls.closest('.app-shell--gameplay')).toBeTruthy();
    expect(controls.previousElementSibling).toHaveStyle({ height: '756px' });
    expect(controls.previousElementSibling?.querySelector('.ny-ice')).toHaveStyle({
      width: '362px',
    });
  } finally {
    bounds.mockRestore();
    css.remove();
    vi.unstubAllGlobals();
  }
});

it('uses one notice for overlapping weather, fatigue and frozen player states', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  const core = await import('@hockey/game-core/newYear');
  const game = core.createGame(3);
  game.t = 13;
  const create = vi.spyOn(core, 'createGame').mockReturnValue(game);
  try {
    vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1, 2], remaining: 100, limit: 100 });
    const close = vi.fn();
    const view = render(<Cup close={close} />);
    fireEvent.click(await screen.findByText('К игре'));
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Ветер');
    game.t = 15;
    view.rerender(<Cup close={close} />);
    expect(screen.getByRole('status')).toBe(notice);
    expect(notice).toHaveTextContent('Усталость');
    game.t = 37;
    view.rerender(<Cup close={close} />);
    expect(screen.getByRole('status')).toHaveTextContent('Передышка');
    Object.assign(game, { result: 'counter', flash: 36, next: 40 });
    view.rerender(<Cup close={close} />);
    expect(screen.getByRole('status')).toHaveTextContent('Ты замёрз!');
  } finally {
    create.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('does not offer a home rink in any level preview', async () => {
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  try {
    vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1, 2], remaining: 100, limit: 100 });
    render(<Cup close={vi.fn()} />);
    await screen.findByText('К игре');
    for (const n of [1, 2, 3]) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp('Уровень ' + n) }));
      const summary = screen.getByText('Правила игры');
      expect(summary.closest('details')).not.toHaveAttribute('open');
      fireEvent.click(summary);
      expect(summary.closest('details')).toHaveAttribute('open');
      expect(summary.closest('details')).toHaveTextContent('Шайба запутается в шарфе');
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/домашн|на кону|получишь площадку/i);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it('celebrates the final ornament without promising an arena', async () => {
  const { ornamentStory } = await import('./Ornaments');
  expect(ornamentStory(3, true)).toContain('Золотой шар');
  expect(ornamentStory(3, true)).not.toMatch(/каток|площадк/i);
});

it.each(['won', 'lost'])('returns a %s match directly to the tree', async (status) => {
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.resolve();
      }
    },
  );
  const core = await import('@hockey/game-core/newYear');
  const game = core.createGame(1);
  const create = vi.spyOn(core, 'createGame').mockReturnValue(game);
  const step = vi.spyOn(core, 'advanceToTick').mockImplementation(() => {
    Object.assign(game, { status, goals: status === 'won' ? 27 : 4 });
  });
  const entry = vi.spyOn(core, 'entranceFrame').mockReturnValue(core.entranceFrame(30000));
  let t = performance.now();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
    setTimeout(() => cb((t += 10000)), 10),
  );
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const initial = { cleared: [1, 2, 3], ornaments: [1, 2, 3], remaining: 4, limit: 5 };
  const onFinish = vi.fn();
  try {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce({ ...initial, id: crypto.randomUUID() });
    if (status === 'won')
      vi.mocked(apiFetch).mockResolvedValueOnce({
        ...initial,
        ornaments: [1, 2, 3, 1],
        firstClear: false,
      });
    render(<Cup close={vi.fn()} onFinish={onFinish} />);
    fireEvent.click(await screen.findByText('К игре'));
    fireEvent.click(screen.getByText('НАЧАТЬ'));
    fireEvent.click(await screen.findByRole('button', { name: 'На ёлку' }));
    expect(onFinish).toHaveBeenCalledWith(
      status === 'won' ? [1, 2, 3, 1] : [1, 2, 3],
      status === 'won' ? 1 : null,
    );
  } finally {
    create.mockRestore();
    step.mockRestore();
    entry.mockRestore();
    vi.unstubAllGlobals();
  }
});
