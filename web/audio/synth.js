// Procedural instruments. No sample files: everything is synthesised from numbers. Each instrument is a
// JS generator that writes into Float32Arrays a slice at a time and yields, so a time-sliced scheduler
// can run a whole score without freezing the page. All randomness comes from a seeded RNG.

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const SLICE = 4096;

/** Run generators in slices of ~8 ms, yielding to the page in between. */
export async function schedule(gens, { budget = 8 } = {}) {
  const live = [...gens];
  while (live.length) {
    const t0 = performance.now();
    while (live.length && performance.now() - t0 < budget) {
      const g = live[0];
      if (g.next().done) live.shift();
    }
    await new Promise((r) => setTimeout(r, 0));
  }
}

// ── FFT (iterative radix-2, in place) ──
export function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/**
 * PADsynth (Nasca): a seamless loop whose harmonics are smeared into Gaussian bands with random phases,
 * built in the frequency domain and brought back with an inverse FFT. The note's pitch is in the table.
 */
export function* padsynth(out, f, sr, r, { N = 1 << 17, bw = 38, harmonics = 24, bright = 0.8 } = {}) {
  const re = new Float64Array(N), im = new Float64Array(N);
  const amp = new Float64Array(N / 2);
  for (let h = 1; h <= harmonics; h++) {
    const a = Math.pow(h, -1.05 - (1 - bright)) * (h % 2 ? 1 : 0.6);
    const bwHz = (Math.pow(2, bw / 1200) - 1) * f * Math.pow(h, 0.9);
    const bwi = bwHz / (2 * sr), fi = (f * h) / sr;
    if (fi > 0.45) break;
    const lo = Math.max(0, Math.floor((fi - bwi * 4) * N)), hi = Math.min(N / 2, Math.ceil((fi + bwi * 4) * N));
    for (let i = lo; i < hi; i++) { const x = (i / N - fi) / bwi; amp[i] += (Math.exp(-x * x) / bwi) * a; }
  }
  yield;
  for (let i = 0; i < N / 2; i++) { const ph = r() * 2 * Math.PI; re[i] = amp[i] * Math.cos(ph); im[i] = amp[i] * Math.sin(ph); }
  yield;
  fft(re, im, true);
  yield;
  let m = 0;
  for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(re[i]));
  for (let i = 0; i < N; i++) out[i] = re[i] / (m || 1);
}

/** Karplus–Strong pluck: a noise burst in a delay line, averaged and damped as it circulates. */
export function* pluck(out, start, f, sr, r, { dur = 2.4, gain = 0.2, damp = 0.996, bright = 0.5 } = {}) {
  const P = Math.max(2, Math.round(sr / f));
  const buf = new Float32Array(P);
  for (let i = 0; i < P; i++) buf[i] = r() * 2 - 1;
  // soften the attack: one pass of lowpass over the burst
  for (let i = 1; i < P; i++) buf[i] = buf[i] * bright + buf[i - 1] * (1 - bright);
  const n = Math.min(out.length - start, Math.round(dur * sr));
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const a = buf[idx], b = buf[(idx + 1) % P];
    const y = damp * 0.5 * (a + b);
    buf[idx] = y;
    idx = (idx + 1) % P;
    const env = Math.min(1, i / 64) * (i > n - 2000 ? (n - i) / 2000 : 1);
    out[start + i] += a * gain * env;
    if (i % SLICE === 0) yield;
  }
}

/**
 * Modal resonators: a bank of two-pole filters (one per mode of a struck bar or bell) rung by an impulse.
 * modes: [[ratio, decaySeconds, amp], ...] relative to f.
 */
export function* modal(out, start, f, sr, modes, { gain = 0.2, dur = 4 } = {}) {
  const bank = modes.filter(([k]) => f * k < sr * 0.45).map(([k, tau, a]) => {
    const w = (2 * Math.PI * f * k) / sr;
    const rr = Math.exp(-1 / (tau * sr));
    return { c1: 2 * rr * Math.cos(w), c2: -rr * rr, a, y1: 0, y2: 0 };
  });
  const n = Math.min(out.length - start, Math.round(dur * sr));
  for (let i = 0; i < n; i++) {
    const x = i === 0 ? 1 : 0;
    let s = 0;
    for (const m of bank) { const y = m.c1 * m.y1 + m.c2 * m.y2 + x; m.y2 = m.y1; m.y1 = y; s += y * m.a; }
    out[start + i] += s * gain * 0.02;
    if (i % SLICE === 0) yield;
  }
}
export const BELL = [[1, 2.6, 1], [2.76, 1.4, 0.55], [5.4, 0.7, 0.3], [8.93, 0.35, 0.18], [13.34, 0.2, 0.1]];
export const MARIMBA = [[1, 0.9, 1], [3.93, 0.25, 0.35], [9.2, 0.08, 0.12]];

/** White noise through a state-variable filter whose cutoff follows env(t) (0..1): air, whooshes, risers. */
export function* svfNoise(out, start, dur, sr, r, { lo = 200, hi = 5000, q = 1.4, gain = 0.1, mode = 'band', env = (k) => Math.sin(Math.PI * k) } = {}) {
  let low = 0, band = 0;
  const n = Math.min(out.length - start, Math.round(dur * sr));
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const e = env(k);
    const fc = lo * Math.pow(hi / lo, e);
    const F = 2 * Math.sin((Math.PI * Math.min(fc, sr * 0.2)) / sr);
    const x = r() * 2 - 1;
    low += F * band;
    const high = x - low - band / q;
    band += F * high;
    out[start + i] += (mode === 'low' ? low : mode === 'high' ? high : band) * gain * e;
    if (i % SLICE === 0) yield;
  }
}

/** A generated impulse response: stereo noise with an exponential tail that darkens as it decays. */
export function impulse(ctx, r, { seconds = 3.2, decay = 2.8 } = {}) {
  const len = Math.round(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const a = 0.9 - k * 0.75; // the lowpass closes as the tail goes on
      lp = lp * (1 - a) + (r() * 2 - 1) * a;
      d[i] = lp * Math.pow(1 - k, decay) * (i < 40 ? i / 40 : 1);
    }
  }
  return buf;
}

/** tanh soft clip, as a WaveShaper curve. */
export function softClip(drive = 1.3, n = 2048) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / Math.tanh(drive); }
  return c;
}
