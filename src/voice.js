// Voice-over: records narration to audio files on this machine.
// Narration is recorded with Kokoro, a neural voice that runs locally (one-time install). There is no
// robotic fallback on purpose: a course is either narrated by the studio voice or captions only.
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { cpus, freemem } from 'node:os';
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { sha1, LORE_HOME, readJSON, writeJSON } from './util.js';

export const KOKORO_DIR = join(LORE_HOME, 'engines', 'kokoro');
const KOKORO_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
// Only voices rated B- or better in Kokoro's own table (hexgrad/Kokoro-82M, VOICES.md) are offered:
// the lower-rated ones, which include every male voice, sound noticeably synthetic.
export const KOKORO_VOICES = [
  ['af_heart', 'Heart · warm, American (rated A)'],
  ['af_bella', 'Bella · bright, American (A-)'],
  ['bf_emma', 'Emma · clear, British (B-)'],
  ['af_nicole', 'Nicole · soft, close, American (B-)'],
];

const has = (bin) => spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' }).status === 0;

// Two ways to run Kokoro locally. Preferred: the ONNX model files from the kokoro-onnx GitHub release,
// run by a small Python worker (no Hugging Face access needed). Fallback: kokoro-js, which fetches from Hugging Face.
export const KOKORO_ONNX_DIR = join(KOKORO_DIR, 'onnx');
const ONNX_FILES = {
  'kokoro-v1.0.onnx': 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx',
  'voices-v1.0.bin': 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin',
};
const systemPython = process.platform === 'win32' ? 'python' : 'python3';
const venv=join(KOKORO_DIR,'venv');
const localPython=join(venv,process.platform==='win32'?'Scripts/python.exe':'bin/python');
const python=()=>existsSync(localPython)?localPython:systemPython;
let onnxOk = null;
function kokoroOnnxReady() {
  if (onnxOk !== null) return onnxOk;
  onnxOk = Object.keys(ONNX_FILES).every((f) => existsSync(join(KOKORO_ONNX_DIR, f))) && spawnSync(python(), ['-c', 'import kokoro_onnx, soundfile'], { stdio: 'ignore' }).status === 0;
  return onnxOk;
}
function kokoroJsInstalled() { return existsSync(join(KOKORO_DIR, 'node_modules', 'kokoro-js', 'dist', 'kokoro.js')); }
/** Whether scenes can be recorded side by side (only the studio voice's worker processes can). */
export function voiceParallel(cfg) { return cfg?.engine === 'kokoro' && kokoroOnnxReady() ? voiceWorkers() : 1; }
export function kokoroInstalled() { return kokoroOnnxReady() || kokoroJsInstalled(); }

export function detectVoiceEngines() {
  return [{ id: 'kokoro', name: 'Studio voice (Kokoro, neural)', installed: kokoroInstalled(), voices: KOKORO_VOICES.map(([id, label]) => ({ id, label })), note: kokoroInstalled() ? 'natural, conversational' : 'one-time download, about 380 MB' }];
}

async function download(url, dest) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`download failed (${r.status}) for ${url}`);
  writeFileSync(dest + '.part', Buffer.from(await r.arrayBuffer()));
  const { renameSync } = await import('node:fs');
  renameSync(dest + '.part', dest);
}

/** Install the studio voice: ONNX model files from GitHub + the kokoro-onnx Python package; kokoro-js if that fails. */
export async function installKokoro(onLine = () => {}) {
  try {
    mkdirSync(KOKORO_ONNX_DIR, { recursive: true });
    if (spawnSync(python(), ['-c', 'import kokoro_onnx, soundfile'], { stdio: 'ignore' }).status !== 0) {
      onLine('installing kokoro-onnx');
      // Leave the user's Python installation alone. Prefer the existing Lore
      // environment, including environments installed with uv.
      const run=(bin,args)=>spawnSync(bin,args,{stdio:'ignore'}).status===0;
      const uv=has('uv');
      if (!existsSync(localPython)) {
        const created=(uv && run('uv',['venv','--python','3.13',venv])) ||
          run(systemPython,['-m','venv',venv]);
        if (!created) throw Error('Could not create the local Python environment');
      }
      const packages=['kokoro-onnx','soundfile'];
      if (!(uv && run('uv',['pip','install','--python',localPython,...packages])) &&
          !run(localPython,['-m','pip','install','--quiet',...packages]))
        throw Error('Could not install the Python voice packages');
    }
    for (const [f, url] of Object.entries(ONNX_FILES)) if (!existsSync(join(KOKORO_ONNX_DIR, f))) { onLine(`downloading ${f}`); await download(url, join(KOKORO_ONNX_DIR, f)); }
    onnxOk = null;
    if (kokoroOnnxReady()) { onLine('installed'); return true; }
  } catch (e) { onLine(`onnx route failed: ${e.message}`); }
  return installKokoroJs(onLine);
}

export function installKokoroJs(onLine = () => {}) {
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
// ───────────── pronunciation ─────────────
// How code reads aloud. The TTS reads English well; it trips on identifiers, acronyms, file names,
// HTTP codes and times. Bump PRONOUNCE_VERSION when this changes, so lines are recorded again.
export const PRONOUNCE_VERSION = 3;
const LEXICON = [
  [/\bRegExp\b|\bregexp\b|\bregex\b|\bRegex\b/g, 'reg-ex'],
  [/\bJson\b/g, 'jay-son'],
  [/\bJSON\b/g, 'jay-son'], [/\bjson\b/g, 'jay-son'],
  [/\bJSX\b/g, 'J S X'], [/\bTSX\b/g, 'T S X'],
  [/\bOAuth\b/g, 'oh-auth'], [/\bJWT\b/g, 'J W T'], [/\bJWK\b/g, 'J W K'],
  [/\bSQL\b/g, 'sequel'], [/\bSQLite\b/gi, 'sequel-ite'], [/\bPostgres(QL)?\b/g, 'postgres'],
  [/\bnvmrc\b/g, 'N V M R C'], [/\bnvm\b/g, 'N V M'],
  [/\bnpm\b/g, 'N P M'], [/\bnpx\b/g, 'N P X'], [/\bpnpm\b/g, 'P N P M'],
  [/\basync\b/g, 'a-sync'], [/\bstdin\b/g, 'standard in'], [/\bstdout\b/g, 'standard out'], [/\bstderr\b/g, 'standard error'],
  [/\bctx\b/g, 'context'], [/\breq\b/g, 'request'], [/\bres\b/g, 'response'], [/\benv\b/g, 'env'], [/\bargs\b/g, 'args'],
  [/\bsrc\b/g, 'source'], [/\butils\b/g, 'utils'], [/\bconfig\b/g, 'config'], [/\bimpl\b/g, 'implementation'],
  [/\bUI\b/g, 'U I'], [/\bAPIs\b/g, 'A P Is'], [/\bURLs\b/g, 'U R Ls'], [/\bIDs\b/g, 'I Ds'],
  [/\bGUI\b/g, 'gooey'], [/\bCLI\b/g, 'C L I'], [/\bYAML\b/gi, 'yammel'], [/\bTOML\b/gi, 'tom-ul'],
  [/\bWebSocket(s?)\b/g, 'web socket$1'], [/\bGraphQL\b/g, 'graph Q L'], [/\bnginx\b/gi, 'engine X'], [/\bkubectl\b/g, 'cube control'],
];
let custom = []; // per-course pronunciations from .lore/story.json, e.g. { "Hono": "hoh-no" }
export function setPronunciations(map = {}) {
  custom = Object.entries(map || {}).filter(([k, v]) => k && typeof v === 'string').map(([k, v]) => [new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), v]);
}
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const tens = (n) => (n < 10 ? `oh ${NUM[n]}` : n < 13 ? NUM[n] : n < 20 ? ['thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'][n - 13] : `${['twenty', 'thirty', 'forty', 'fifty'][Math.floor(n / 10) - 2]}${n % 10 ? `-${NUM[n % 10]}` : ''}`);

export function speakable(s) {
  // inside identifiers too: RegExpRouter is "reg-ex router", parseJSONBody is "parse jay-son body"
  let t = String(s || '').replace(/`/g, '').replace(/RegExp/g, 'Regex').replace(/([a-z])JSON/g, '$1Json');
  for (const [re, to] of custom) t = t.replace(re, to);
  return t
    .replace(/\be\.g\.\s?/gi, 'for example ')
    .replace(/\bi\.e\.\s?/gi, 'that is ')
    // times on the episode card: 9:40 is "nine forty", 2:05 is "two oh five"
    .replace(/\b(1[0-2]|[1-9]):([0-5]\d)\b/g, (m, h, mm) => `${NUM[+h]}${+mm ? ` ${tens(+mm)}` : " o'clock"}`)
    .replace(/\.nvmrc\b/g, 'dot nvmrc')
    // HTTP status codes read the way engineers say them
    .replace(/\b([345])0([0-9])\b/g, (m, a, b) => `${NUM[+a]} oh ${NUM[+b]}`)
    .replace(/(?:[\w.-]+\/)+([\w.-]+\.[a-z]{1,5})\b/gi, '$1')
    .replace(/\b_{1,2}([a-z]\w*?)_{1,2}\b/gi, '$1')
    .replace(/\b([A-Za-z]\w*)\.(py|js|ts|tsx|jsx|go|rs|rb|java|kt|cs|cpp|c|h|php|swift|md|json|yaml|yml|toml|mjs|cjs|mts|ex|exs|sql)\b/g, (m, a, b) => `${a} dot ${({ py: 'pie', js: 'J S', ts: 'T S', tsx: 'T S X', jsx: 'J S X', go: 'go', rs: 'R S', rb: 'R B', md: 'markdown', yml: 'yammel', yaml: 'yammel', json: 'jay-son', mjs: 'M J S', cjs: 'C J S', mts: 'M T S', cs: 'C sharp', h: 'H', c: 'C', cpp: 'C P P', sql: 'sequel' })[b] || b}`)
    // URL paths: "/posts/:id" is "slash posts slash id", "/" alone is "slash"
    .replace(/"(\/[^"]*)"/g, (m, p) => p.split('/').filter(Boolean).map((x) => x.replace(/^[:{<]|[}>]$/g, '')).join(' slash ').replace(/^/, 'slash ').trim())
    .replace(/(^|\s)(\/[\w:/{}<>.-]*)/g, (m, sp, p) => `${sp}${p === '/' ? 'slash' : `slash ${p.split('/').filter(Boolean).map((x) => x.replace(/^[:{<]|[}>]$/g, '')).join(' slash ')}`}`)
    .replace(/\b([a-z]+)_([a-z_]+)\b/g, (m) => m.replace(/_+/g, ' '))
    .replace(/\b([a-z]+)([A-Z][a-z]+)+\b/g, (m) => m.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .replace(/\b([A-Z][a-z]+)([A-Z][a-z]+)+\b/g, (m) => m.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .replace(/\b([A-Z]{2,})([A-Z][a-z]+)\b/g, '$1 $2')
    .replace(new RegExp(LEXICON.map(([re]) => re.source).join('|'), 'g'), (m) => { for (const [re, to] of LEXICON) { re.lastIndex = 0; if (new RegExp(`^(?:${re.source})$`).test(m)) return m.replace(new RegExp(re.source), to); } return m; })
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

// One long-lived Python process keeps the ONNX model loaded between sentences.
const WORKER = `
import sys, json
from kokoro_onnx import Kokoro
import soundfile as sf
k = Kokoro(sys.argv[1], sys.argv[2])
for line in sys.stdin:
    try:
        j = json.loads(line)
        a, sr = k.create(j['text'], voice=j.get('voice') or 'af_heart', speed=float(j.get('speed') or 1), lang='en-us')
        sf.write(j['out'], a, sr, subtype='PCM_16')
        print('ok', flush=True)
    except Exception as e:
        print('err ' + str(e).replace(chr(10), ' '), flush=True)
`;
// The model runs on one core per process, so several workers record scenes side by side. Each holds the
// model in memory (about 1 GB), so the pool is sized by both cores and free memory. LORE_VOICE_WORKERS overrides.
export function voiceWorkers() {
  const env = Number(process.env.LORE_VOICE_WORKERS);
  if (env >= 1) return Math.floor(env);
  return Math.max(1, Math.min(4, cpus().length - 1, Math.floor(freemem() / 1.2e9)));
}
const pool = [];
function spawnWorker() {
  const p = spawn(python(), ['-c', WORKER, join(KOKORO_ONNX_DIR, 'kokoro-v1.0.onnx'), join(KOKORO_ONNX_DIR, 'voices-v1.0.bin')], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const waiting = [];
  const w = { busy: 0, ask: (job) => new Promise((res) => { w.busy++; waiting.push((l) => { w.busy--; res(l); }); p.stdin.write(JSON.stringify(job) + '\n'); }), kill: () => p.kill() };
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); } });
  p.on('exit', () => { const k = pool.indexOf(w); if (k >= 0) pool.splice(k, 1); while (waiting.length) waiting.shift()('err worker exited'); });
  pool.push(w);
  return w;
}
function onnxWorker() {
  const idle = pool.find((w) => !w.busy);
  if (idle) return idle;
  if (pool.length < voiceWorkers()) return spawnWorker();
  return pool.reduce((a, b) => (b.busy < a.busy ? b : a));
}
export function stopVoiceWorker() { for (const w of [...pool]) w.kill(); pool.length = 0; }

async function synthSentence(engine, voice, text, rate) {
  const tmp = join(tmpdir(), `lore-${process.pid}-${sha1(text + Math.random()).slice(0, 8)}.wav`);
  try {
    if (engine === 'kokoro' && kokoroOnnxReady()) {
      const r = await onnxWorker().ask({ text, voice: voice || 'af_heart', speed: rate || 1, out: tmp });
      if (r !== 'ok') throw new Error(`studio voice failed: ${r}`);
      const w = readWav(tmp);
      return { sr: w.sr, samples: trimSilence(w.samples, w.sr) };
    }
    if (engine === 'kokoro') {
      const tts = await kokoroModel();
      const audio = await tts.generate(text, { voice: voice || 'af_heart', speed: rate || 1 });
      return { sr: audio.sampling_rate, samples: trimSilence(audio.audio, audio.sampling_rate) };
    }
    throw new Error(`unknown voice engine ${engine}`);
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

// ───────────── delivery ─────────────
// Each line is synthesized whole, so the voice carries its own rhythm across sentences instead of
// being stitched from fragments. Caption timings are placed at the quiet points nearest to where each
// sentence should end. Every line is brought to the same loudness, so a change of speaker never jumps.

const TARGET_RMS = 0.075; // about -22.5 dBFS of speech
function level(samples) {
  // loudness of the voiced part only (frames above a floor), then scale towards the target
  const frame = 480;
  let sum = 0, n = 0;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let e = 0;
    for (let j = i; j < i + frame; j++) e += samples[j] * samples[j];
    e /= frame;
    if (e > 1e-5) { sum += e; n++; }
  }
  const rms = n ? Math.sqrt(sum / n) : 0;
  if (!rms) return samples;
  let g = TARGET_RMS / rms;
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  g = Math.min(g, 0.95 / Math.max(peak, 1e-6));
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * g;
  return out;
}

// Short fades so lines never start or stop with a click.
function fade(samples, sr) {
  const n = Math.min(Math.floor(sr * 0.012), samples.length >> 1);
  for (let i = 0; i < n; i++) { const k = i / n; samples[i] *= k; samples[samples.length - 1 - i] *= k; }
  return samples;
}

/** Where each sentence ends: the expected point by length, moved to the quietest moment near it. */
function sentenceTimes(samples, sr, sentences) {
  const total = samples.length / sr;
  const weights = sentences.map((x) => Math.max(1, speakable(x).replace(/[^a-z0-9]/gi, '').length));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const win = Math.floor(sr * 0.03);
  const quietest = (t) => {
    let best = t, bestE = Infinity;
    for (let c = Math.max(0, t - 0.7); c <= Math.min(total, t + 0.7); c += 0.01) {
      const a = Math.floor(c * sr);
      let e = 0;
      for (let j = a; j < Math.min(samples.length, a + win); j++) e += samples[j] * samples[j];
      if (e < bestE) { bestE = e; best = c; }
    }
    return best;
  };
  const out = [];
  let acc = 0, prev = 0;
  sentences.forEach((x, i) => {
    acc += weights[i];
    const end = i === sentences.length - 1 ? total : Math.max(prev + 0.2, quietest((acc / sumW) * total));
    out.push({ text: x, start: Math.round(prev * 1000) / 1000, end: Math.round(end * 1000) / 1000 });
    prev = end;
  });
  return out;
}

export async function speakLine(cfg, voice, text, rate) {
  const spoken = speakable(text);
  if (!spoken) return null;
  const r = await synthSentence(cfg.engine, voice, spoken, rate);
  if (!r.samples.length || !r.samples.some(x=>Math.abs(x)>.001)) throw new Error('The narrator returned no audible speech.');
  return { sr: r.sr, samples: fade(level(r.samples), r.sr) };
}

// The silence before the next speaker. People answer a question after a beat, interject quickly, and
// leave a little air after the narrator. A small, repeatable variation keeps it from sounding metronomic.
function turnGap(prev, next, salt) {
  const jitter = ((parseInt(sha1(salt).slice(0, 4), 16) / 0xffff) - 0.5) * 0.08;
  const short = next.text.split(/\s+/).length <= 4;
  let g = 0.3;
  if (prev.who === next.who) {
    // one person thinking: a beat between thoughts, longer after a question she asks herself
    g = /\?$/.test(prev.text.trim()) ? 0.55 : short ? 0.3 : 0.4;
  } else if (prev.who === 'narrator' || next.who === 'narrator') g = 0.5;
  else if (/\?$/.test(prev.text.trim())) g = short ? 0.22 : 0.38;
  else if (short) g = 0.16;
  return Math.max(0.1, g + jitter);
}

/**
 * Record one narration. Returns { file, dur, sentences: [{ text, start, end }] }.
 * Cached by engine, voice, rate and text, so unchanged lines are never re-recorded.
 */
export async function record(dir, cfg, text) {
  const key = sha1(JSON.stringify([cfg.engine, cfg.voice || '', cfg.rate || 1, text, PRONOUNCE_VERSION, 6])).slice(0, 16);
  const metaPath = join(dir, `${key}.json`);
  const cached = readJSON(metaPath);
  if (cached && existsSync(join(dir, cached.file))) return { ...cached, cached: true };
  mkdirSync(dir, { recursive: true });
  const sentences = splitSentences(text).filter((x) => speakable(x));
  const r = await speakLine(cfg, cfg.voice, sentences.join(' '), cfg.rate);
  const sr = r?.sr || 24000;
  const all = r?.samples || new Float32Array(sr);
  const wav = join(dir, `${key}.wav`);
  writeWav(wav, all, sr);
  const file = encode(wav).split(/[\\/]/).pop();
  const meta = { file, dur: Math.round((all.length / sr) * 1000) / 1000, sentences: sentenceTimes(all, sr, sentences), engine: cfg.engine, voice: cfg.voice || null };
  writeJSON(metaPath, meta);
  return meta;
}

/**
 * Record a dialogue: each line in its speaker's voice, joined into one track with natural turn-taking.
 * `voices` maps a speaker id to a voice, or to { voice, rate }. Returns { file, dur, sentences: [{ text, start, end, who }] }.
 */
export async function recordDialogue(dir, cfg, lines, voices) {
  const vOf = (who) => (typeof voices[who] === 'object' && voices[who] ? voices[who] : { voice: voices[who] || cfg.voice, rate: cfg.rate || 1 });
  const key = sha1(JSON.stringify([cfg.engine, cfg.rate || 1, lines.map((l) => [vOf(l.who), l.text]), PRONOUNCE_VERSION, 7])).slice(0, 16);
  const metaPath = join(dir, `${key}.json`);
  const cached = readJSON(metaPath);
  if (cached && existsSync(join(dir, cached.file))) return { ...cached, cached: true };
  mkdirSync(dir, { recursive: true });
  const chunks = [];
  const parts = [];
  let sr = 24000, tpos = 0;
  for (let li = 0; li < lines.length; li++) {
    const ln = lines[li];
    const sents = splitSentences(ln.text).filter((x) => speakable(x));
    if (!sents.length) continue;
    const v = vOf(ln.who);
    const r = await speakLine(cfg, v.voice, sents.join(' '), v.rate);
    if (!r) continue;
    if (r.sr !== sr && chunks.length) throw new Error('voices recorded at different sample rates');
    sr = r.sr;
    for (const t of sentenceTimes(r.samples, sr, sents)) parts.push({ text: t.text, who: ln.who, start: Math.round((tpos + t.start) * 1000) / 1000, end: Math.round((tpos + t.end) * 1000) / 1000 });
    const d = r.samples.length / sr;
    const next = lines[li + 1];
    const gap = next ? turnGap(ln, next, ln.text + '|' + next.text) : 0.1;
    chunks.push(r.samples, new Float32Array(Math.floor(gap * sr)));
    tpos += d + gap;
  }
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const wav = join(dir, `${key}.wav`);
  writeWav(wav, all, sr);
  const file = encode(wav).split(/[\\/]/).pop();
  const meta = { file, dur: Math.round((all.length / sr) * 1000) / 1000, sentences: parts, engine: cfg.engine, dialogue: true };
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
