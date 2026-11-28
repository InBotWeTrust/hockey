import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AchievementDetailsContent } from './AchievementDetailsContent.js';
const achievement = {
  title: 'Первая шайба',
  photoUrl: '/goal.webp',
  description: 'Первый гол всегда самый громкий.',
  requirement: 'Забросить первую шайбу в игре.',
  rewardStars: 1,
  rewardExperience: 1,
};
describe('shared achievement modal format', () => {
  it('renders old one-off descriptions, a separate task and rewards in order', () => {
    const { container } = render(<AchievementDetailsContent achievement={achievement} />);
    expect(screen.getByRole('img', { name: 'Первая шайба' })).toBeInTheDocument();
    expect(screen.getByText(achievement.description)).toBeInTheDocument();
    expect(screen.getByText('Задание')).toBeInTheDocument();
    expect(screen.getByText(achievement.requirement)).toBeInTheDocument();
    expect(screen.getByLabelText('Награда')).toHaveTextContent('1');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    const text = container.textContent!;
    expect(text.indexOf(achievement.description)).toBeLessThan(text.indexOf('Задание'));
    expect(text.indexOf('Задание')).toBeLessThan(text.indexOf(achievement.requirement));
  });
  it('labels the current chain level and keeps its progress', () => {
    render(
      <AchievementDetailsContent
        achievement={{
          ...achievement,
          stage: {
            current: 3,
            total: 8,
            requirement: 'Забить 60 подряд',
            progressValue: 25,
            targetValue: 60,
            history: [],
          },
        }}
      />,
    );
    expect(screen.getByText('Задание для уровня 3')).toBeInTheDocument();
    expect(screen.getByText('Забить 60 подряд')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  });
});
