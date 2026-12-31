import type * as Images from './storyImages.js';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { it, expect, vi } from 'vitest';
import { readWelcome, saveWelcome } from './welcomeProgress.js';
import { getAmateurStoryScenes } from './amateurStory.js';
import { storyImageUrl } from './storyImages.js';
import AmateurWelcome from './AmateurWelcome.js';
import { OpenKeeperHint } from '../practice/OpenKeeperHint.js';

vi.mock('./storyImages.js', async (original) => ({
  ...(await original<typeof Images>()),
  storyImagesReady: () => true,
  prepareStoryImages: async () => {},
}));
it('introduces the goalkeeper and kit with revisioned artwork, then invites directly to duels', () => {
  const scenes = getAmateurStoryScenes(100, true);
  expect(scenes.slice(6).map((s) => s.id)).toEqual(['teammate', 'equipment-gift', 'invitation']);
  for (const scene of scenes.slice(6, 8))
    expect(storyImageUrl(scene.imageB)).toMatch(/\.webp\?v=[a-f0-9]{12}$/);
  expect(getAmateurStoryScenes(100, false)).toHaveLength(9);
});
function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
it('resumes the invitation for the right owner and goes to duels without a game', () => {
  saveWelcome('one', 'invitation');
  expect(readWelcome('one')).toBe('invitation');
  expect(readWelcome('two')).toBeNull();
  const done = vi.fn();
  render(
    <MemoryRouter>
      <AmateurWelcome owner="one" done={done} />
      <Location />
    </MemoryRouter>,
  );
  if (screen.getByText('В дуэли').closest('button')?.disabled)
    fireEvent.click(screen.getByRole('button', { name: 'Следующий экран' }));
  fireEvent.click(screen.getByText('В дуэли'));
  expect(done).toHaveBeenCalledTimes(1);
  expect(readWelcome('one')).toBeNull();
  expect(screen.getByText('/?view=amateur&section=duels')).toBeVisible();
});
it('explains the choice only on the first open practice per player', () => {
  const first = render(<OpenKeeperHint owner="a" own={false} />);
  expect(screen.getByText(/Выбери «Свой»/)).toBeVisible();
  first.rerender(<OpenKeeperHint owner="a" own />);
  expect(screen.getByText(/Запас питания общий/)).toBeVisible();
  first.unmount();
  render(<OpenKeeperHint owner="a" own={false} />);
  expect(screen.queryByText(/Выбери «Свой»/)).toBeNull();
  render(<OpenKeeperHint owner="b" own={false} />);
  expect(screen.getByText(/Выбери «Свой»/)).toBeVisible();
});
