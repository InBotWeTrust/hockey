import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AchievementLevelBadge, AchievementStageDetails } from './AchievementStageDetails.js';

const stage = {
  current: 1,
  total: 1,
  requirement: 'Complete the task',
  progressValue: 0,
  targetValue: 1,
  history: [],
};
describe('one-off achievement details across all entry points', () => {
  it.each(['locked', 'completed_unclaimed', 'claimed'] as const)(
    'has no levels or progress when %s',
    (status) => {
      render(
        <>
          <AchievementLevelBadge stage={stage} status={status} />
          <AchievementStageDetails stage={stage} status={status} />
        </>,
      );
      expect(screen.getByText('Complete the task')).toBeInTheDocument();
      expect(screen.getByText('Задание')).toBeInTheDocument();
      expect(screen.queryByText(/уровень|уровня/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    },
  );
  it('keeps level and progress for a chain', () => {
    render(
      <>
        <AchievementLevelBadge stage={{ ...stage, total: 4 }} status="locked" />
        <AchievementStageDetails stage={{ ...stage, total: 4 }} status="locked" />
      </>,
    );
    expect(screen.getByText('Задание для уровня 1')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });
});
