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
