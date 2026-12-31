import { subscribe, volume, type Room } from './preferences';
export const rink = {
  shot: 'Бросок',
  post: 'Штанга',
  net: 'Сетка',
  glove: 'Ловушка',
  blocker: 'Блин',
  pads: 'Щитки',
  glide: 'Скольжение',
  stop: 'Торможение',
};
export type RinkCue = keyof typeof rink;

type Clip = string;

export class RinkAudio {
  constructor(
    private readonly output?: () => { context: AudioContext; bus: GainNode },
    private readonly room: Room = 'hockey',
  ) {}
  private context?: AudioContext;
  private gain?: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private sources = new Set<AudioBufferSourceNode>();
  private epoch = 0;
  private volume = 0.65;
  private recent = new Map<Clip, number>();

  setVolume(value: number) {
    this.volume = Math.min(1, Math.max(0, value));
    if (this.gain) this.gain.gain.setTargetAtTime(this.volume, this.gain.context.currentTime, 0.01);
  }

  async unlock() {
    if (!this.context) {
      const shared = this.output?.();
      const ctx = shared?.context ?? new AudioContext();
      this.context = ctx;

      this.gain = ctx.createGain();
      this.gain.gain.value = shared ? 1 : this.volume;
      if (shared) this.gain.connect(shared.bus);
      else this.gain.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    }
    if (this.context.state !== 'running') await this.context.resume();
  }

  private load(ctx: AudioContext, cue: Clip, take: number) {
    const url = '/audio/rink/' + cue + '-' + take + '.mp3';
    const cached = this.buffers.get(url);
    if (cached) return cached;
    const pending = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error('Audio unavailable');
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .catch((error) => {
        this.buffers.delete(url);
        throw error;
      });
    this.buffers.set(url, pending);
    return pending;
  }

  async prepare(cue: Clip, count: number) {
    const ctx = this.context;
    if (ctx) await Promise.all(Array.from({ length: count }, (_, i) => this.load(ctx, cue, i)));
  }

  close() {
    this.stop();
    this.gain?.disconnect();
    if (!this.output) void this.context?.close();
  }

  stop() {
    this.epoch++;
    this.recent.clear();
    for (const source of this.sources) source.stop();
    this.sources.clear();
  }

  async suspend() {
    this.stop();
    if (!this.output) await this.context?.suspend();
  }

  async play(cue: Clip, take: number, power = 1, pan = 0, loop = false) {
    const ctx = this.context;
    if (!ctx || !this.gain || ctx.state !== 'running') return;
    const epoch = this.epoch;
    const buffer = await this.load(ctx, cue, take);
    if (epoch !== this.epoch || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - (this.recent.get(cue) ?? -Infinity) < 0.055) return;
    this.recent.set(cue, now);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const level = ctx.createGain();
    const powerNow = () =>
      power *
      (this.output
        ? volume(this.room, cue === 'gust' || cue === 'slope' ? 'effects' : 'ambient')
        : 1);
    level.gain.value = powerNow();
    const unsubscribe = subscribe(() => {
      level.gain.cancelScheduledValues(ctx.currentTime);
      level.gain.setTargetAtTime(powerNow(), ctx.currentTime, 0.012);
    });
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = Math.min(1, Math.max(-1, pan));
    source.connect(level).connect(stereo).connect(this.gain);
    this.sources.add(source);
    return new Promise<void>((resolve) => {
      source.onended = () => {
        unsubscribe();
        this.sources.delete(source);
        source.disconnect();
        resolve();
      };
      if (loop) {
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(powerNow(), now + 0.45);
        source.start(now, Math.random() * buffer.duration);
      } else source.start();
    });
  }
}
