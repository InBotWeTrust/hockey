import {
  subscribe,
  volume,
  channelOf,
  isInterface,
  eventRoom,
  enabled,
  type Room,
} from './preferences';
import { useCallback, useEffect, useRef } from 'react';
import clips from './clips.json';

export type Cue = keyof typeof clips;
export type Layer = [Cue, number, number?];
let context: AudioContext | undefined, bus: GainNode | undefined;
const cache = new Map<string, Promise<AudioBuffer>>();
const recent = new Map<Cue, number>();
const lastTake = new Map<Cue, number>();
const scenes = new Map<symbol, () => () => void>();
let current: Room = 'hockey';
let stopScene: (() => void) | undefined;
let epoch = 0;
const playing = new Set<AudioBufferSourceNode>();

function refresh() {
  stopScene?.();
  stopScene = undefined;
  current = 'hockey';
  if (context?.state === 'running' && !document.hidden)
    stopScene = Array.from(scenes.values()).at(-1)?.();
}
export function sharedOutput() {
  if (!context || !bus) {
    context = new AudioContext();
    bus = context.createGain();
    bus.gain.value = 0.62;
    bus.connect(context.createDynamicsCompressor()).connect(context.destination);
  }
  return { context, bus };
}

export function installAudio() {
  if (typeof AudioContext === 'undefined') return;
  const unlock = async () => {
    if (document.hidden || context?.state === 'running') return;
    try {
      const output = sharedOutput();
      if (output.context.state !== 'running') await output.context.resume();
      if (!stopScene) refresh();
    } catch {
      /* Retry on the next gesture. */
    }
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('pointerup', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      epoch++;
      for (const source of playing) source.stop();
      playing.clear();
      recent.clear();
      refresh();
      void context?.suspend().catch(() => {});
    } else if (context) void unlock();
  });
}

function buffer(ctx: AudioContext, key: Cue, take: number) {
  const url = '/audio/' + clips[key][0] + '/' + key + '-' + take + '.mp3' + (key === 'boards' ? '?v=2' : '');
  let value = cache.get(url);
  if (!value) {
    value = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw Error(key);
        return ctx.decodeAudioData(await response.arrayBuffer());
      })
      .catch((e) => {
        cache.delete(url);
        throw e;
      });
    cache.set(url, value);
    if (cache.size > 22) cache.delete(cache.keys().next().value!);
  }
  return value;
}
function play([key, level, index]: Layer, pan: number, loop: boolean, room = current) {
  const ctx = context,
    output = bus;
  if (!ctx || !output || document.hidden || ctx.state !== 'running') return;
  const getLevel = () => level * volume(room, channelOf(key, loop), isInterface(key));
  if (!loop && !getLevel()) return;
  const count = Number(clips[key][1]);
  let take = index ?? Math.floor(Math.random() * count);
  if (index === undefined && lastTake.get(key) === take) take = (take + 1) % count;
  lastTake.set(key, take);
  const generation = epoch,
    start = performance.now();
  let source: AudioBufferSourceNode | undefined,
    cancelled = false;
  void buffer(ctx, key, take)
    .then((data) => {
      if (
        cancelled ||
        generation !== epoch ||
        document.hidden ||
        ctx.state !== 'running' ||
        (!loop && performance.now() - start > 350)
      )
        return;
      source = ctx.createBufferSource();
      source.buffer = data;
      source.loop = loop;
      const gain = ctx.createGain(),
        stereo = ctx.createStereoPanner();
      stereo.pan.value = Math.max(-1, Math.min(1, pan));
      gain.gain.value = loop ? 0 : getLevel();
      if (loop) gain.gain.linearRampToValueAtTime(getLevel(), ctx.currentTime + 0.45);
      const unsubscribe = subscribe(() => {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(getLevel(), ctx.currentTime, 0.012);
      });
      source.connect(gain).connect(stereo).connect(output);
      playing.add(source);
      source.onended = () => {
        unsubscribe();
        if (source) playing.delete(source);
        source?.disconnect();
        gain.disconnect();
        stereo.disconnect();
      };
      source.start();
    })
    .catch(() => {});
  return () => {
    cancelled = true;
    source?.stop();
  };
}
export function sound(
  key: Cue,
  level = 0.52,
  pan = 0,
  cooldown = 85,
  room = eventRoom(key, current),
) {
  if (!context || context.state !== 'running' || document.hidden) return;
  if (!enabled(room)) return;
  const now = performance.now();
  if (now - (recent.get(key) ?? -Infinity) < cooldown) return;
  recent.set(key, now);
  return play([key, level], pan, false, room);
}
export function useScene(
  layers: Layer[],
  extras: Cue[] = [],
  active = true,
  room: Room = 'hockey',
) {
  const live = useRef<Map<Cue, () => void> | null>(null);
  const setLoop = useCallback((key: Cue, level: number, running: boolean) => {
    const loops = live.current;
    if (!loops || loops.has(key) === running) return;
    if (running) {
      const stop = play([key, level], 0, true, room);
      if (stop) loops.set(key, stop);
    } else {
      loops.get(key)?.();
      loops.delete(key);
    }
  }, [room]);
  const config = JSON.stringify([layers, extras]);
  useEffect(() => {
    if (!active) return;
    const id = Symbol();
    const [tracks, details] = JSON.parse(config) as [Layer[], Cue[]];
    scenes.set(id, () => {
      current = room;
      live.current = new Map();
      const stops = tracks.map((layer) => play(layer, 0, true));
      let timer: number | undefined,
        previous: Cue | undefined,
        stopDetail: (() => void) | undefined;
      function schedule() {
        if (!details.length) return;
        timer = window.setTimeout(
          () => {
            const pool = details.filter((k) => k !== previous || details.length === 1);
            const key = pool[Math.floor(Math.random() * pool.length)]!;
            previous = key;
            stopDetail = sound(key, key === 'organ' ? 0.24 : 0.13, Math.random() - 0.5);
            schedule();
          },
          (details.includes('organ') ? 26000 : 8500) * (1 + Math.random()),
        );
      }
      schedule();
      return () => {
        live.current?.forEach((stop) => stop());
        live.current = null;
        window.clearTimeout(timer);
        stopDetail?.();
        for (const stop of stops) stop?.();
      };
    });
    refresh();
    return () => {
      const top = Array.from(scenes.keys()).at(-1) === id;
      scenes.delete(id);
      if (top) refresh();
    };
  }, [config, active, room]);
  return setLoop;
}
export function useChangeSound(value: unknown, key: Cue, enabled = true) {
  const prev = useRef(value);
  useEffect(() => {
    if (enabled && prev.current !== value) sound(key);
    prev.current = value;
  }, [value, key, enabled]);
}
export function useArrival(key: Cue | null) {
  useEffect(() => {
    if (key) sound(key, 0.46, 0, 700);
  }, [key]);
}
