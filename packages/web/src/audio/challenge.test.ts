import { expect, it, vi } from 'vitest';
import { challengeEvents } from './challenge';

it('plays once per visible gust or skid, without replaying missed events', () => {
  const play = vi.fn();
  const emit = challengeEvents(play);
  for (const target of ['player', 'goalie', 'goal'] as const) {
    for (const key of ['gust', 'slope'] as const) {
      play.mockClear();
      emit(key, target, 1000, 0, -0.2);
      emit(key, target, 1016, 16, -0.1);
      emit(key, target, 1610, 610, 0.1);
      expect(play).toHaveBeenCalledTimes(1);
      expect(play).toHaveBeenCalledWith(
        key,
        key === 'gust' ? 0 : ['player', 'goalie', 'goal'].indexOf(target),
        expect.any(Number),
        -0.2,
      );
      emit(key, target, 5500, 500, 0.1);
      expect(play).toHaveBeenCalledTimes(1);
      emit(key, target, 9000, 0, 0.1);
      expect(play).toHaveBeenCalledTimes(2);
    }
  }
});
