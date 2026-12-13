// The lesson's score, composed from its timeline. One chord per scene, PADsynth pads that cross-fade at
// every cut, sparse Karplus–Strong plucks, a bell when a lesson opens or asks a question, and a breath of
// filtered noise across each transition. It ducks under the narration. Everything is a pure function of
// the scene list and a seed, so the live player and the video get the same music.
//
// Signal chain (Web Audio): instrument buses → generated-IR convolver reverb → compressor → tanh soft clip.
import { rng, hz, schedule, padsynth, pluck, modal, svfNoise, impulse, softClip, BELL, MARIMBA } from './synth.js';

const SR = 48000;
// Am9, Fmaj7, Cmaj9, G6/B: open voicings, warm and unresolved
const CHORDS = [[45, 57, 60, 64, 71], [41, 57, 60, 64, 67], [36, 55, 59, 62, 64], [47, 55, 59, 62, 64]];
const seedOf = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

/** The parts of the score as stereo arrays: { pad, pluck, fx } each [L, R], plus the narration spans. */
export async function composeScore(scenes, { total, seed = 'lore' } = {}) {
  const n = Math.ceil(total * SR);
  const r = rng(seedOf(seed));
  const mk = () => [new Float32Array(n), new Float32Array(n)];
  const pad = mk(), pl = mk(), fx = mk();
  const starts = [];
  let acc = 0;
  for (const s of scenes) { starts.push(acc); acc += s.dur; }

  // PADsynth tables, one per distinct note
  const notes = [...new Set(CHORDS.flat())];
  const tables = new Map();
  const gens = [];
  for (const m of notes) { const t = new Float32Array(1 << 17); tables.set(m, t); gens.push(padsynth(t, hz(m), SR, r, { bright: m < 48 ? 0.45 : 0.75, bw: m < 48 ? 20 : 42 })); }
  await schedule(gens);

  // pads: each scene holds a chord; neighbours overlap by a cross-fade
  const XF = 2.2;
  function* pads() {
    for (let i = 0; i < scenes.length; i++) {
      const chord = CHORDS[i % CHORDS.length];
      const a = Math.max(0, starts[i] - XF / 2), b = Math.min(total, starts[i] + scenes[i].dur + XF / 2);
      for (const [vi, m] of chord.entries()) {
        const tab = tables.get(m);
        const off = Math.floor(r() * tab.length);
        const g = (m < 48 ? 0.11 : 0.05) * (scenes[i].kind === 'machine' ? 0.8 : 1);
        const pan = m < 48 ? 0 : ((vi % 2 ? 1 : -1) * 0.35);
        const gl = Math.cos((pan + 1) * Math.PI / 4) * g, gr = Math.sin((pan + 1) * Math.PI / 4) * g;
        const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR), L = i1 - i0;
        for (let k = 0; k < L; k++) {
          const tt = k / SR, rem = (L - k) / SR;
          const env = Math.min(1, tt / XF) * Math.min(1, rem / XF);
          const v = tab[(off + k) % tab.length] * env;
          pad[0][i0 + k] += v * gl; pad[1][i0 + k] += v * gr;
          if (k % 8192 === 0) yield;
        }
      }
    }
  }

  // plucks: a few notes of the chord, placed by the seeded RNG on a slow grid
  const pluckGens = [];
  const mono = new Float32Array(n);
  for (let i = 0; i < scenes.length; i++) {
    if (scenes[i].kind === 'check' || scenes[i].kind === 'machine') continue;
    const chord = CHORDS[i % CHORDS.length].slice(1);
    for (let t = starts[i] + 1.2; t < starts[i] + scenes[i].dur - 1; t += 1.6) {
      if (r() > 0.42) continue;
      const m = chord[Math.floor(r() * chord.length)] + 12;
      pluckGens.push(pluck(mono, Math.floor(t * SR), hz(m), SR, r, { gain: 0.05, dur: 2.6, damp: 0.9965, bright: 0.35 }));
    }
  }

  // bells: the lesson opens, and every check
  const bell = new Float32Array(n);
  const fxGens = [modal(bell, Math.floor(0.25 * SR), hz(76), SR, BELL, { gain: 0.14, dur: 4 })];
  scenes.forEach((s, i) => {
    if (s.kind === 'check') fxGens.push(modal(bell, Math.floor((starts[i] + 0.2) * SR), hz(79), SR, BELL, { gain: 0.1, dur: 3.5 }), modal(bell, Math.floor((starts[i] + 0.45) * SR), hz(84), SR, MARIMBA, { gain: 0.08, dur: 1.2 }));
    if (s.kind === 'predict') fxGens.push(modal(bell, Math.floor((starts[i] + s.dur - (s.pause || 2.5) - 0.3) * SR), hz(72), SR, MARIMBA, { gain: 0.07, dur: 1.4 }));
  });
  // a breath across every cut
  const air = new Float32Array(n);
  for (let i = 1; i < scenes.length; i++) {
    const t = Math.max(0, starts[i] - 0.55);
    fxGens.push(svfNoise(air, Math.floor(t * SR), 1.1, SR, r, { lo: 300, hi: 3800, q: 1.2, gain: 0.05, env: (k) => Math.pow(Math.sin(Math.PI * k), 2) }));
  }
  await schedule([pads(), ...pluckGens, ...fxGens]);

  // place the mono voices in the stereo field (slightly wide, deterministic)
  const D = Math.round(0.011 * SR);
  for (let i = 0; i < n; i++) {
    pl[0][i] = mono[i] * 0.9 + (i >= D ? mono[i - D] * 0.35 : 0);
    pl[1][i] = mono[i] * 0.6 + (i >= D ? mono[i - D] * 0.6 : 0);
    fx[0][i] = bell[i] + air[i] * 0.9;
    fx[1][i] = bell[i] * 0.9 + air[i];
  }

  // where the narrator is speaking, so the music can step back
  const speech = scenes.map((s, i) => (s.audio?.dur ? [starts[i] + (s.lead || 0), starts[i] + (s.lead || 0) + s.audio.dur] : null)).filter(Boolean);
  return { pad, pluck: pl, fx, speech, n };
}

function toBuffer(ctx, [L, R]) {
  const b = ctx.createBuffer(2, L.length, SR);
  b.copyToChannel(L, 0); b.copyToChannel(R, 1);
  return b;
}

/**
 * Mix the score (and, for video, the narration) through the chain in an OfflineAudioContext.
 * narration: [{ buffer: AudioBuffer, at: seconds }]. Returns an AudioBuffer.
 */
export async function mix(parts, { total, narration = [], music = 1, seed = 'lore' } = {}) {
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
  const r = rng(seedOf(seed) ^ 0x9e3779b9);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.22;
  const clip = ctx.createWaveShaper();
  clip.curve = softClip(1.25);
  clip.oversample = '2x';
  // the master sits about -16 LUFS with a narrated lesson, the usual level for web video
  const master = ctx.createGain();
  master.gain.value = 0.7;
  comp.connect(clip).connect(master).connect(ctx.destination);
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, r, { seconds: 3.4, decay: 2.6 });
  const wet = ctx.createGain(); wet.gain.value = 0.42;
  verb.connect(wet).connect(comp);

  // the score sits well under the voice (about -29 LUFS on its own), and ducks further while the narrator speaks
  const level = music * 0.36;
  const musicBus = ctx.createGain();
  musicBus.gain.value = level;
  musicBus.connect(comp);
  const g = musicBus.gain;
  g.setValueAtTime(level, 0);
  for (const [a, b] of parts.speech) {
    g.setTargetAtTime(level * 0.55, Math.max(0, a - 0.15), 0.12);
    g.setTargetAtTime(level, b + 0.1, 0.35);
  }
  const bus = (stem, level, send) => {
    const src = ctx.createBufferSource();
    src.buffer = toBuffer(ctx, stem);
    const gn = ctx.createGain(); gn.gain.value = level;
    src.connect(gn).connect(musicBus);
    const s = ctx.createGain(); s.gain.value = send;
    gn.connect(s).connect(verb);
    src.start(0);
  };
  if (music > 0) {
    bus(parts.pad, 1, 0.55);
    bus(parts.pluck, 1, 0.8);
    bus(parts.fx, 1, 0.9);
  }
  const voice = ctx.createGain(); voice.gain.value = 1.0;
  voice.connect(comp);
  for (const v of narration) {
    const src = ctx.createBufferSource();
    src.buffer = v.buffer;
    src.connect(voice);
    src.start(v.at);
  }
  return ctx.startRendering();
}

/** 16-bit PCM WAV. */
export function wav(buffer) {
  const ch = buffer.numberOfChannels, len = buffer.length, sr = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true);
  out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

/** Video: the whole soundtrack (score and narration) as a WAV of exactly `total` seconds. */
export async function renderSoundtrack(scenes, { audioBase, total, music = true, seed } = {}) {
  const parts = await composeScore(scenes, { total, seed: seed || scenes.map((s) => s.title).join('|') });
  const dec = new OfflineAudioContext(2, SR, SR);
  const narration = [];
  let acc = 0;
  for (const s of scenes) {
    if (s.audio?.file) {
      try {
        const buf = await (await fetch(audioBase + encodeURIComponent(s.audio.file))).arrayBuffer();
        narration.push({ buffer: await dec.decodeAudioData(buf), at: acc + (s.lead || 0) });
      } catch (e) { console.warn('lore: narration missing for', s.title, e); }
    }
    acc += s.dur;
  }
  const out = await mix(parts, { total, narration, music: music ? 1 : 0, seed });
  return wav(out);
}

/** The live player: the score alone (the narration plays from its own files), as an AudioBuffer. */
export async function renderMusic(scenes, { total, seed } = {}) {
  const parts = await composeScore(scenes, { total, seed: seed || scenes.map((s) => s.title).join('|') });
  return mix(parts, { total, seed });
}
