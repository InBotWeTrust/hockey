import { expect, it, vi, beforeEach } from 'vitest';
import { sound } from './world';
import { trainingAudio } from './training';
vi.mock('./world', () => ({ sound: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
});
const cues = () => vi.mocked(sound).mock.calls.map(([key]) => key);
it('waits for keeper contact and never adds a rebound on a catch', () => {
  const audio = trainingAudio();
  const f = { release: 380, impact: 610, result: 'save' };
  for (const t of [0, 102, 384, 600, 609]) audio.keeper(t, f, 'glove');
  expect(cues()).toEqual(['shot']);
  for (const t of [610, 615, 700]) audio.keeper(t, f, 'glove');
  expect(cues()).toEqual(['shot', 'glove', 'keeperMove']);
});
it('does not repeat cone or fall sounds on subsequent frames', () => {
  const audio = trainingAudio();
  for (const ms of [100, 116, 132]) audio.slalom(ms, 0, true, 99, 100);
  expect(cues()).toEqual(['boards', 'cone', 'tumble', 'iceFall']);
});
it('uses actual step timestamps and press phases', () => {
  const audio = trainingAudio();
  for (const t of [-5, 0, 0, 0.4, 0.4]) audio.step(t);
  for (const p of ['ready', 'lift', 'lift', 'lower', 'lower', 'done']) audio.press(p);
  expect(cues()).toEqual(['footstep', 'footstep', 'lift', 'plates', 'exhale', 'rack']);
});
