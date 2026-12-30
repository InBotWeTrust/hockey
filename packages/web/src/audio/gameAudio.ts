export class GameAudio<Key extends string> {
  protected ctx = new AudioContext();
  private master = this.ctx.createGain();
  private music = this.ctx.createGain();
  private voices = this.ctx.createGain();
  private dishes = this.ctx.createGain();
  private effects = this.ctx.createGain();
  private clips = new Map<Key, AudioBuffer[]>();
  private last = new Map<Key, number>();
  private sources = new Set<AudioBufferSourceNode>();
  constructor(
    private variants: Partial<Record<Key, number>>,
    private theme: Key,
  ) {
    const limiter = this.ctx.createDynamicsCompressor();
    this.voices.connect(this.master);
    this.dishes.connect(this.master);
    this.effects.connect(this.master);
    this.music.connect(this.master);
    this.master.connect(limiter).connect(this.ctx.destination);
    this.master.gain.value = 0.78;
  }
  async start() {
    await this.ctx.resume();
    await Promise.all(
      (Object.keys(this.variants) as Key[]).map(async (key) => {
        const buffers = await Promise.all(
          Array.from({ length: this.variants[key]! }, async (_, i) => {
            const response = await fetch('/audio/bar/' + key + '-' + i + '.mp3');
            if (!response.ok) throw Error(key);
            return this.ctx.decodeAudioData(await response.arrayBuffer());
          }),
        );
        this.clips.set(key, buffers);
      }),
    );
  }
  mix(game: number, music: number, muted: boolean, voices = 0, dishes = 0) {
    const time = this.ctx.currentTime;
    this.voices.gain.setTargetAtTime(voices, time, 0.05);
    this.dishes.gain.setTargetAtTime(dishes, time, 0.05);
    this.effects.gain.setTargetAtTime(game, time, 0.02);
    this.music.gain.setTargetAtTime(music, time, 0.05);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.78, time, 0.015);
  }
  protected play(key: Key, level: number, x = 0.5, loop = false, index?: number, delay = 0) {
    const buffers = this.clips.get(key)!;
    let i = index ?? Math.floor(Math.random() * buffers.length);
    if (index === undefined && i === this.last.get(key)) i = (i + 1) % buffers.length;
    this.last.set(key, i);
    const source = this.ctx.createBufferSource(),
      gain = this.ctx.createGain(),
      stereo = this.ctx.createStereoPanner();
    source.buffer = buffers[i]!;
    source.loop = loop;
    gain.gain.value = level;
    stereo.pan.value = Math.max(-1, Math.min(1, (x - 0.5) * 1.6));
    source
      .connect(gain)
      .connect(stereo)
      .connect(
        key === this.theme
          ? this.music
          : key === 'murmur'
            ? this.voices
            : key === 'dishes'
              ? this.dishes
              : this.effects,
      );
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
    };
    source.start(this.ctx.currentTime + delay);
    return { source, gain, stereo };
  }
  open() {
    this.play(this.theme, 1, 0.5, true);
  }
  pause(hidden: boolean) {
    return hidden ? this.ctx.suspend() : this.ctx.resume();
  }
  reset() {
    for (const s of this.sources) s.stop();
    this.sources.clear();
  }
  close() {
    this.reset();
    void this.ctx.close();
  }
}
