// The score in the live player: composed in the background when a lesson opens, then played in step
// with the lesson clock (start, pause, seek, speed). The narration plays from its own files.
import { renderMusic } from './score.js';

let ctx = null;
export function audioContext() {
  if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC({ latencyHint: 'interactive' }); }
  if (ctx?.state === 'suspended') ctx.resume();
  return ctx;
}

export class LiveScore {
  constructor(scenes, total) {
    this.buffer = null;
    this.src = null;
    this.ready = renderMusic(scenes, { total }).then((b) => { this.buffer = b; return b; }).catch((e) => { console.warn('lore: score failed', e); });
  }
  /** Start from lesson time t at the given speed; restarts if already playing. */
  play(t, speed = 1) {
    this.stop();
    const c = audioContext();
    if (!c || !this.buffer || t >= this.buffer.duration) return;
    const src = c.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = speed;
    const g = c.createGain();
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.linearRampToValueAtTime(1, c.currentTime + 0.25);
    src.connect(g).connect(c.destination);
    src.start(0, t);
    this.src = src; this.gain = g;
    this.at = c.currentTime; this.from = t; this.speed = speed;
  }
  stop() {
    if (!this.src) return;
    const c = audioContext();
    const { src, gain } = this;
    try { gain.gain.setTargetAtTime(0, c.currentTime, 0.05); src.stop(c.currentTime + 0.2); } catch {}
    this.src = null;
  }
  get playing() { return !!this.src; }
  /** Where the music is now, in lesson seconds. */
  position() { return this.src ? this.from + (audioContext().currentTime - this.at) * this.speed : null; }
}
