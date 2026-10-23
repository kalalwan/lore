// A quiet generative score and a few transition sounds, synthesized in the browser (no audio files).
let ctx = null, master = null, musicGain = null, sfxGain = null, reverb = null, timer = null, step = 0, ducked = false;

const CHORDS = [
  [57, 60, 64, 67], // Am7
  [53, 57, 60, 64], // Fmaj7
  [48, 52, 55, 59], // Cmaj7
  [55, 59, 62, 65], // G7sus-ish
];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

function impulse(c, seconds = 3.2, decay = 2.6) {
  const len = c.sampleRate * seconds;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  reverb = ctx.createConvolver(); reverb.buffer = impulse(ctx);
  const wet = ctx.createGain(); wet.gain.value = 0.55; reverb.connect(wet); wet.connect(master);
  musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(master); musicGain.connect(reverb);
  sfxGain = ctx.createGain(); sfxGain.gain.value = 0.5; sfxGain.connect(master); sfxGain.connect(reverb);
  return ctx;
}

function pad(chord, when, len) {
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.4;
  lp.frequency.setValueAtTime(600, when); lp.frequency.linearRampToValueAtTime(1300, when + len * 0.5); lp.frequency.linearRampToValueAtTime(700, when + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(0.06, when + 1.6); g.gain.setValueAtTime(0.06, when + len - 1.6); g.gain.linearRampToValueAtTime(0, when + len + 0.4);
  lp.connect(g); g.connect(musicGain);
  chord.forEach((m, i) => {
    for (const [type, det] of [['sine', 0], ['triangle', 6]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(m - 12 * (i === 0 ? 1 : 0)); o.detune.value = det * (i % 2 ? 1 : -1);
      o.connect(lp); o.start(when); o.stop(when + len + 0.6);
    }
  });
  // a soft high "glint" melody note
  const n = chord[(step * 3) % chord.length] + 12;
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(n);
  const gg = ctx.createGain(); gg.gain.setValueAtTime(0, when + 1.2); gg.gain.linearRampToValueAtTime(0.018, when + 1.4); gg.gain.exponentialRampToValueAtTime(0.0001, when + 4.5);
  o.connect(gg); gg.connect(musicGain); o.start(when + 1.2); o.stop(when + 4.6);
}

export function startMusic() {
  if (!ensureAudio() || timer) return;
  const len = 7.5;
  let next = ctx.currentTime + 0.1;
  const tick = () => {
    while (next < ctx.currentTime + 2) { pad(CHORDS[step % CHORDS.length], next, len); next += len; step++; }
  };
  tick();
  timer = setInterval(tick, 800);
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.linearRampToValueAtTime(ducked ? 0.45 : 1, ctx.currentTime + 2);
}

export function stopMusic() {
  if (!ctx || !timer) return;
  clearInterval(timer); timer = null;
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
}

export function duck(on) {
  ducked = on;
  if (!ctx || !timer) return;
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.linearRampToValueAtTime(on ? 0.45 : 1, ctx.currentTime + 0.6);
}

export function whoosh() {
  if (!ctx || ctx.state !== 'running') return;
  const len = 0.9;
  const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(300, ctx.currentTime); bp.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + len * 0.6); bp.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + len);
  const g = ctx.createGain(); g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(0.07, ctx.currentTime + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + len);
  src.connect(bp); bp.connect(g); g.connect(sfxGain); src.start();
}

export function chime(pitch = 76) {
  if (!ctx || ctx.state !== 'running') return;
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(pitch);
  const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = hz(pitch + 7);
  const g = ctx.createGain(); g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
  o.connect(g); o2.connect(g); g.connect(sfxGain); o.start(); o2.start(); o.stop(ctx.currentTime + 1.3); o2.stop(ctx.currentTime + 1.3);
}
