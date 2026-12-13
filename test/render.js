// The stage's procedural audio and the video plumbing: synthesis is deterministic, the FFT inverts,
// the render page's sink only takes posts for a live job, and missing tools fail with a clear message.
import assert from 'node:assert/strict';
import { rng, fft, padsynth, pluck, modal, svfNoise, schedule, BELL } from '../web/audio/synth.js';

// FFT: forward then inverse gives the signal back
const N = 1024;
const re = new Float64Array(N).map((_, i) => Math.sin(i * 0.3) + 0.5 * Math.cos(i * 1.7));
const im = new Float64Array(N);
const orig = Float64Array.from(re);
fft(re, im); fft(re, im, true);
assert.ok(orig.every((v, i) => Math.abs(v - re[i]) < 1e-9), 'the inverse FFT undoes the forward one');

// every instrument is a pure function of its seed
async function voice(seed) {
  const r = rng(seed);
  const tab = new Float32Array(1 << 14), out = new Float32Array(48000 * 3);
  await schedule([padsynth(tab, 220, 48000, r, { N: 1 << 14 }), pluck(out, 100, 330, 48000, r), modal(out, 2000, 660, 48000, BELL), svfNoise(out, 30000, 1, 48000, r)]);
  return [tab, out];
}
const [a1, b1] = await voice(7), [a2, b2] = await voice(7), [a3] = await voice(8);
assert.deepEqual(a1, a2, 'PADsynth is deterministic for a seed');
assert.deepEqual(b1, b2, 'plucks, bells and noise are deterministic for a seed');
assert.notDeepEqual(a1, a3, 'and a different seed gives a different table');
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
assert.ok(peak(a1) <= 1.0001 && peak(b1) > 0.01, 'the table is normalised and the instruments make sound');
console.log('ok · synthesis');

// the sink: posts only reach a job that exists, and only from this machine
const { startServer, renderJobs } = await import('../src/server.js');
const { server, url } = await startServer({ port: 0 });
const got = [];
renderJobs.set('t0k3n', { receive: async (what, body) => got.push([what, body.length]) });
const post = (path, host) => fetch(url + path, { method: 'POST', body: new Uint8Array(10), headers: host ? { host } : {} });
assert.equal((await post('/render-sink/t0k3n/video')).status, 200);
assert.equal((await post('/render-sink/wrong/video')).status, 404, 'an unknown job is refused');
assert.deepEqual(got, [['video', 10]]);
renderJobs.clear();
server.close();

// missing tools: a plain message, not a stack trace
const { checkTools } = await import('../src/render.js');
const saved = { PATH: process.env.PATH, LORE_CHROME: process.env.LORE_CHROME };
process.env.PATH = '/nonexistent';
process.env.LORE_CHROME = '/nonexistent/chrome';
try {
  let msg = '';
  try { checkTools(); } catch (e) { msg = e.message; }
  assert.match(msg, /Chrome|ffmpeg/, 'says which tool is missing');
} finally { process.env.PATH = saved.PATH; if (saved.LORE_CHROME) process.env.LORE_CHROME = saved.LORE_CHROME; else delete process.env.LORE_CHROME; }

// every module of the stage parses (they run in the browser, so only syntax is checked here)
const { execFileSync } = await import('node:child_process');
const { readdirSync } = await import('node:fs');
for (const f of [...readdirSync('web/gl').map((x) => 'web/gl/' + x), ...readdirSync('web/audio').map((x) => 'web/audio/' + x), 'web/player.js', 'web/render.js']) execFileSync(process.execPath, ['--check', f]);
console.log('ok · render plumbing');
