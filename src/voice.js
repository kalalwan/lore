// Voice-over: records narration to audio files on this machine.
// Engines, best first: Kokoro (neural, optional one-time install), macOS `say`, espeak-ng.
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { sha1, LORE_HOME, readJSON, writeJSON } from './util.js';

export const KOKORO_DIR = join(LORE_HOME, 'engines', 'kokoro');
const KOKORO_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const KOKORO_VOICES = [
  ['af_heart', 'Heart · warm, American'],
  ['am_michael', 'Michael · calm, American'],
  ['bf_emma', 'Emma · clear, British'],
  ['bm_george', 'George · deep, British'],
  ['af_bella', 'Bella · bright, American'],
  ['am_fenrir', 'Fenrir · energetic, American'],
];

const has = (bin) => spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' }).status === 0;

export function kokoroInstalled() {
  return existsSync(join(KOKORO_DIR, 'node_modules', 'kokoro-js', 'dist', 'kokoro.js'));
}

function sayVoices() {
  if (process.platform !== 'darwin' || !has('say')) return [];
  let out = '';
  try { out = execFileSync('say', ['-v', '?'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return []; }
  const voices = out.split('\n').map((l) => {
    const m = l.match(/^(.+?)\s{2,}([a-z]{2}[_-][A-Z]{2})\s/);
    return m ? { name: m[1].trim(), locale: m[2] } : null;
  }).filter((v) => v && /^en[_-]/.test(v.locale));
  const score = (v) => (/premium/i.test(v.name) ? 0 : /enhanced/i.test(v.name) ? 10 : 20) + (['Ava', 'Zoe', 'Evan', 'Nathan', 'Allison', 'Samantha', 'Tom', 'Susan', 'Daniel', 'Serena', 'Karen', 'Moira'].findIndex((n) => v.name.startsWith(n)) + 1 || 30);
  return voices.filter((v) => !/Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Whisper|Zarvox|Trinoids|Albert|Jester|Organ|Superstar|Hysterical|Good News|Junior|Ralph|Fred|Kathy|Rocko|Shelley|Grandma|Grandpa|Eddy|Flo|Reed|Sandy/.test(v.name)).sort((a, b) => score(a) - score(b));
}

export function detectVoiceEngines() {
  const engines = [];
  engines.push({ id: 'kokoro', name: 'Studio voice (Kokoro, neural)', installed: kokoroInstalled(), voices: KOKORO_VOICES.map(([id, label]) => ({ id, label })), note: kokoroInstalled() ? 'natural, expressive' : 'one-time download, about 800 MB including the model' });
  const sv = sayVoices();
  if (sv.length) engines.push({ id: 'say', name: 'macOS voice', installed: true, voices: sv.slice(0, 8).map((v) => ({ id: v.name, label: v.name })), note: /premium|enhanced/i.test(sv[0].name) ? `using ${sv[0].name}` : 'download an Enhanced or Premium voice in System Settings for better quality' });
  if (has('espeak-ng')) engines.push({ id: 'espeak', name: 'espeak-ng', installed: true, voices: [{ id: 'en-us', label: 'en-us' }], note: 'robotic, for testing' });
  return engines;
}

export function installKokoro(onLine = () => {}) {
  mkdirSync(KOKORO_DIR, { recursive: true });
  if (!existsSync(join(KOKORO_DIR, 'package.json'))) writeFileSync(join(KOKORO_DIR, 'package.json'), JSON.stringify({ name: 'lore-kokoro', private: true, type: 'module' }));
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return new Promise((resolve, reject) => {
    const p = spawn(npm, ['install', 'kokoro-js@1.2.1', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: KOKORO_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => reject(e));
    p.on('close', (code) => { if (code === 0) { onLine('installed'); resolve(true); } else reject(new Error(`Installing the studio voice failed: ${err.slice(-400)}`)); });
  });
}

// ───────────── text → speakable text ─────────────
export function speakable(s) {
  return String(s || '')
    .replace(/`/g, '')
    .replace(/\be\.g\.\s?/gi, 'for example ')
    .replace(/\bi\.e\.\s?/gi, 'that is ')
    .replace(/(?:[\w.-]+\/)+([\w.-]+\.[a-z]{1,5})\b/gi, '$1')
    .replace(/\b_{1,2}([a-z]\w*?)_{1,2}\b/gi, '$1')
    .replace(/\b([A-Za-z]\w*)\.(py|js|ts|tsx|jsx|go|rs|rb|java|kt|cs|cpp|c|h|php|swift|md|json|yaml|yml|toml|mjs|cjs|ex|exs|sql)\b/g, (m, a, b) => `${a} dot ${({ py: 'pie', js: 'J S', ts: 'T S', tsx: 'T S X', jsx: 'J S X', go: 'go', rs: 'R S', rb: 'R B', md: 'markdown', yml: 'yaml', mjs: 'M J S', cjs: 'C J S', cs: 'C sharp', h: 'H', c: 'C', cpp: 'C P P' })[b] || b}`)
    .replace(/"(\/[^"]*)"/g, (m, p) => p.split('/').filter(Boolean).map((x) => x.replace(/^[:{<]|[}>]$/g, '')).join(' slash ') || 'slash')
    .replace(/\b([a-z]+)_([a-z_]+)\b/g, (m) => m.replace(/_+/g, ' '))
    .replace(/\b([a-z]+)([A-Z][a-z]+)+\b/g, (m) => m.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .replace(/\b([A-Z][a-z]+)([A-Z][a-z]+)+\b/g, (m) => m.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .replace(/[→⇒]/g, ' to ')
    .replace(/[·•]/g, ',')
    .replace(/[()[\]{}<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSentences(text) {
  // Split only where a sentence really ends: punctuation followed by a space and a capital, quote or digit-free start.
  // "2.5 thousand", "app.py", "-e ., which" and "e.g. this" stay whole.
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  let start = 0;
  const re = /[.!?]+["')\]]?(?=\s+["'(\[]?[A-Z]|$)/g;
  let mm;
  while ((mm = re.exec(t))) {
    const end = mm.index + mm[0].length;
    const before = t.slice(Math.max(0, mm.index - 4), mm.index + 1);
    if (/\b(e\.g|i\.e|vs|etc|Mr|Dr)\.$/i.test(before)) continue;
    out.push(t.slice(start, end));
    start = end;
  }
  if (start < t.length) out.push(t.slice(start));
  const merged = [];
  for (const s of out.map((x) => x.trim()).filter(Boolean)) {
    if (merged.length && s.split(' ').length < 3) merged[merged.length - 1] += ' ' + s;
    else merged.push(s);
  }
  return merged;
}

// ───────────── WAV helpers ─────────────
function readWav(path) {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'RIFF') throw new Error('not a wav file');
  let off = 12, sr = 22050, bits = 16, ch = 1, fmt = 1, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') { fmt = b.readUInt16LE(off + 8); ch = b.readUInt16LE(off + 10); sr = b.readUInt32LE(off + 12); bits = b.readUInt16LE(off + 22); }
    if (id === 'data') { data = b.subarray(off + 8, off + 8 + Math.min(size, b.length - off - 8)); break; }
    off += 8 + size + (size % 2);
  }
  if (!data) throw new Error('wav has no data');
  const n = Math.floor(data.length / (bits / 8) / ch);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ch * (bits / 8);
    out[i] = fmt === 3 ? data.readFloatLE(p) : bits === 16 ? data.readInt16LE(p) / 32768 : bits === 8 ? (data[p] - 128) / 128 : data.readInt32LE(p) / 2147483648;
  }
  return { sr, samples: out };
}

function writeWav(path, samples, sr) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-1, Math.min(1, samples[i])) * 32767 | 0, 44 + i * 2);
  writeFileSync(path, buf);
}

function trimSilence(s, sr) {
  const thr = 0.012;
  let a = 0, b = s.length - 1;
  while (a < s.length && Math.abs(s[a]) < thr) a++;
  while (b > a && Math.abs(s[b]) < thr) b--;
  const pad = Math.floor(sr * 0.04);
  return s.subarray(Math.max(0, a - pad), Math.min(s.length, b + pad));
}

// ───────────── engines ─────────────
let kokoro = null;
async function kokoroModel() {
  if (kokoro) return kokoro;
  const mod = await import(pathToFileURL(join(KOKORO_DIR, 'node_modules', 'kokoro-js', 'dist', 'kokoro.js')).href);
  if (mod.env) { try { mod.env.cacheDir = join(KOKORO_DIR, 'models'); } catch {} }
  kokoro = await mod.KokoroTTS.from_pretrained(KOKORO_MODEL, { dtype: 'q8', device: 'cpu' });
  return kokoro;
}

async function synthSentence(engine, voice, text, rate) {
  const tmp = join(tmpdir(), `lore-${process.pid}-${sha1(text + Math.random()).slice(0, 8)}.wav`);
  try {
    if (engine === 'kokoro') {
      const tts = await kokoroModel();
      const audio = await tts.generate(text, { voice: voice || 'af_heart', speed: rate || 1 });
      return { sr: audio.sampling_rate, samples: trimSilence(audio.audio, audio.sampling_rate) };
    }
    if (engine === 'say') {
      const args = ['-o', tmp, '--file-format=WAVE', '--data-format=LEI16@24000', '-r', String(Math.round(178 * (rate || 1)))];
      if (voice) args.unshift('-v', voice);
      const r = spawnSync('say', [...args, text], { stdio: 'ignore' });
      if (r.status !== 0) throw new Error('say failed');
    } else if (engine === 'espeak') {
      const r = spawnSync('espeak-ng', ['-v', voice || 'en-us', '-s', String(Math.round(165 * (rate || 1))), '-w', tmp, text], { stdio: 'ignore' });
      if (r.status !== 0) throw new Error('espeak-ng failed');
    } else throw new Error(`unknown voice engine ${engine}`);
    const w = readWav(tmp);
    return { sr: w.sr, samples: trimSilence(w.samples, w.sr) };
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
}

function encode(wavPath) {
  const m4a = wavPath.replace(/\.wav$/, '.m4a');
  if (process.platform === 'darwin' && has('afconvert')) {
    const r = spawnSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '96000', wavPath, m4a], { stdio: 'ignore' });
    if (r.status === 0 && existsSync(m4a)) { try { unlinkSync(wavPath); } catch {} return m4a; }
  }
  if (has('ffmpeg')) {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-c:a', 'aac', '-b:a', '96k', m4a], { stdio: 'ignore' });
    if (r.status === 0 && existsSync(m4a)) { try { unlinkSync(wavPath); } catch {} return m4a; }
  }
  return wavPath;
}

/**
 * Record one narration. Returns { file, dur, sentences: [{ text, start, end }] }.
 * Cached by engine, voice, rate and text, so unchanged lines are never re-recorded.
 */
export async function record(dir, cfg, text) {
  const key = sha1(JSON.stringify([cfg.engine, cfg.voice || '', cfg.rate || 1, text, 4])).slice(0, 16);
  const metaPath = join(dir, `${key}.json`);
  const cached = readJSON(metaPath);
  if (cached && existsSync(join(dir, cached.file))) return { ...cached, cached: true };
  mkdirSync(dir, { recursive: true });
  const sentences = splitSentences(text);
  const chunks = [];
  let sr = 24000;
  const gap = 0.22;
  const parts = [];
  let tpos = 0;
  for (const s of sentences) {
    const spoken = speakable(s);
    if (!spoken) continue;
    const r = await synthSentence(cfg.engine, cfg.voice, spoken, cfg.rate);
    sr = r.sr;
    const d = r.samples.length / r.sr;
    parts.push({ text: s, start: Math.round(tpos * 1000) / 1000, end: Math.round((tpos + d) * 1000) / 1000 });
    chunks.push(r.samples, new Float32Array(Math.floor(gap * r.sr)));
    tpos += d + gap;
  }
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const wav = join(dir, `${key}.wav`);
  writeWav(wav, all, sr);
  const file = encode(wav).split(/[\\/]/).pop();
  const meta = { file, dur: Math.round((all.length / sr) * 1000) / 1000, sentences: parts, engine: cfg.engine, voice: cfg.voice || null };
  writeJSON(metaPath, meta);
  return meta;
}

export function pruneAudio(dir, keep) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const key = f.split('.')[0];
    if (!keep.has(key)) { try { unlinkSync(join(dir, f)); } catch {} }
  }
}
