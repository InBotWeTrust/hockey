import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { WelcomePreview } from './WelcomePreview.js';

vi.mock('./AmateurStoryFlow.js', () => ({
  AmateurStoryFlow: ({
    onCompleted,
    invitation,
  }: {
    onCompleted: () => void;
    invitation?: boolean;
  }) => <button onClick={onCompleted}>{invitation ? 'В дуэли' : 'Забрать комплекты'}</button>,
}));

it('continues straight to duels after a long pause in the story, including on replay', () => {
  vi.useFakeTimers();
  try {
    render(
      <MemoryRouter>
        <WelcomePreview />
      </MemoryRouter>,
    );
    for (let run = 0; run < 2; run++) {
      if (run) fireEvent.click(screen.getByText('Повторить знакомство'));
      act(() => vi.advanceTimersByTime(6 * 60_000));
      fireEvent.click(screen.getByText('Забрать комплекты'));
      expect(screen.queryByText('Готовим раздевалку…')).toBeNull();
      fireEvent.click(screen.getByText('В дуэли'));
    }
  } finally {
    vi.useRealTimers();
  }
});
