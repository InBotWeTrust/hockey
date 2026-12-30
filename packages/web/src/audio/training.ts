import { sound } from './world';

export function trainingAudio() {
  let moving = false,
    falling = false,
    wall = -1,
    cone = -1,
    lastStride = -Infinity,
    previous = -1,
    lastStep = -1,
    phase = 'ready';
  return {
    slalom(ms: number, speed: number, down: boolean, board?: number, strike?: number) {
      if (board !== undefined && board > wall) {
        wall = board;
        if (ms - board < 100) sound('boards');
      }
      if (strike !== undefined && strike > cone) {
        cone = strike;
        if (ms - strike < 100) {
          sound('cone');
          sound('tumble', 0.23);
        }
      }
      if (down && !falling) sound('iceFall');
      falling = down;
      if (!down && speed > 40) {
        if (!moving) sound('glide', 0.25);
        if (ms - lastStride > 550) {
          sound('stride', Math.min(0.4, speed / 560), 0, 440);
          lastStride = ms;
        }
        moving = true;
      } else if (moving) {
        moving = false;
        if (!down) sound('stop', 0.35);
      }
    },
    keeper(
      ms: number,
      f: { release: number; impact: number; result: string | null },
      pose: string,
    ) {
      const crossed = (t: number) => previous < t && ms >= t && ms - t < 180;
      if (crossed(f.release)) sound('shot');
      if (crossed(f.impact) && f.result) {
        if (f.result === 'save') {
          sound(pose === 'glove' ? 'glove' : pose === 'stick' ? 'stick' : 'pads');
          sound('keeperMove', 0.32);
        } else sound('net');
      }
      previous = ms;
    },
    press(next: string) {
      if (phase === next) return;
      phase = next;
      if (next === 'lift') sound('lift');
      if (next === 'lower') {
        sound('plates');
        sound('exhale', 0.3);
      }
      if (next === 'fall' || next === 'done') sound('rack', 0.54, 0, 1100);
    },
    step(t: number) {
      if (t >= 0 && lastStep < t) {
        lastStep = t;
        sound('footstep', 0.47);
        if (t > 3) sound('exhale', 0.22, 0, 3400);
      }
    },
  };
}
