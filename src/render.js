// `lore render`: lessons as video files. lore serves the course, opens the render page in headless
// Chrome, and the page draws every frame at a fixed rate (WebCodecs H.264, or PNG frames when the
// browser can't encode) with its soundtrack rendered offline. ffmpeg puts picture and sound together.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, appendFileSync, rmSync, mkdtempSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, platform } from 'node:os';
import { randomBytes } from 'node:crypto';
import { startServer, renderJobs } from './server.js';
import { loadCourse } from './pipeline.js';
import { LoreError } from './util.js';

const has = (bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;

/** Chrome, Chromium or Edge on this machine. LORE_CHROME overrides. */
export function findChrome() {
  const env = process.env.LORE_CHROME || process.env.CHROME_PATH;
  if (env && existsSync(env)) return env;
  const os = platform();
  const paths = os === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary']
    : os === 'win32'
      ? [`${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`]
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
  return paths.find((p) => p && existsSync(p)) || null;
}

export function checkTools() {
  const chrome = findChrome();
  if (!chrome) throw new LoreError('lore render draws the video in Chrome. Install Google Chrome or Chromium, or point LORE_CHROME at it.');
  if (!has('ffmpeg')) throw new LoreError('lore render needs ffmpeg to put picture and sound together. Install it (brew install ffmpeg, apt install ffmpeg, or ffmpeg.org) and try again.');
  return { chrome };
}

/**
 * Render lessons to MP4. o: { lessons: [ids] (default all), out, fps, width, height, captions, music,
 * stillsOnly, onEvent }. Returns [{ id, file, seconds }].
 */
export async function renderLessons(root, { lessons = null, out, fps = 60, width = 1920, height = 1080, captions = true, music = true, stillsOnly = false, onEvent = () => {} } = {}) {
  const course = loadCourse(root);
  if (!course) throw new LoreError(`There is no course in ${root} yet. Run lore build first.`);
  const { chrome } = checkTools();
  const pick = lessons?.length ? lessons.map((id) => { const l = course.lessons.find((x) => x.id === id || x.id.endsWith(id)); if (!l) throw new LoreError(`No lesson "${id}". lore list shows the course; lesson ids are like ${course.lessons[0].id}.`); return l; }) : course.lessons;
  mkdirSync(out, { recursive: true });
  const { server, url } = await startServer({ port: 0 });
  const results = [];
  try {
    for (const [n, l] of pick.entries()) {
      const idx = course.lessons.indexOf(l) + 1;
      const base = `${String(idx).padStart(2, '0')}-${l.id}`;
      onEvent({ type: 'lesson', i: n + 1, n: pick.length, title: l.title });
      const r = await renderOne({ chrome, url, course, lesson: l, out, base, fps, width, height, captions, music, stillsOnly, onEvent });
      results.push({ id: l.id, ...r });
    }
  } finally {
    server.close();
  }
  return results;
}

async function renderOne({ chrome, url, course, lesson, out, base, fps, width, height, captions, music, stillsOnly, onEvent }) {
  const work = mkdtempSync(join(tmpdir(), 'lore-render-'));
  const token = randomBytes(16).toString('hex');
  const video = join(work, 'video.h264');
  const audio = join(work, 'score.wav');
  const stills = [];
  let meta = null, mode = null, finished, failed;
  const done = new Promise((res, rej) => { finished = res; failed = rej; });
  let last = Date.now();
  renderJobs.set(token, {
    async receive(what, body) {
      last = Date.now();
      if (what === 'meta') { meta = JSON.parse(body.toString()); onEvent({ type: 'meta', ...meta }); }
      else if (what === 'audio') writeFileSync(audio, body);
      else if (what === 'mode') mode = body.toString();
      else if (what === 'video') appendFileSync(video, body);
      else if (what.startsWith('frame/')) writeFileSync(join(work, `frame_${String(what.slice(6)).padStart(5, '0')}.png`), body);
      else if (what.startsWith('still/')) {
        const f = join(out, `${base}.still-${what.slice(6)}.png`);
        writeFileSync(f, body);
        stills.push(f);
        // a blank or broken frame compresses to almost nothing: stop before rendering the whole lesson
        if (body.length < 20000) failed(new LoreError(`The still at a key moment of "${lesson.title}" came out blank (${f}). The browser may not support WebGL2 here.`));
      } else if (what === 'progress') onEvent({ type: 'progress', ...JSON.parse(body.toString()) });
      else if (what === 'error') failed(new LoreError(`The render page failed: ${body.toString().split('\n')[0]}`));
      else if (what === 'done') finished();
    },
  });
  const q = new URLSearchParams({ project: course.id, lesson: lesson.id, job: token, fps: String(fps), w: String(width), h: String(height), captions: captions ? '1' : '0', music: music ? '1' : '0' });
  if (stillsOnly) q.set('stills', '1');
  const profile = mkdtempSync(join(tmpdir(), 'lore-chrome-'));
  const args = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars', `--window-size=${width},${height}`, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', `--user-data-dir=${profile}`];
  if (process.getuid?.() === 0) args.push('--no-sandbox');
  if (process.env.LORE_RENDER_SOFTWARE) args.push('--use-angle=swiftshader');
  const proc = spawn(chrome, [...args, `${url}/render.html?headless&${q}`], { stdio: 'ignore' });
  const watch = setInterval(() => { if (Date.now() - last > 180000) failed(new LoreError('The render page stopped answering for three minutes.')); }, 5000);
  proc.on('exit', (code) => { if (code && code !== 0) failed(new LoreError(`Chrome exited (code ${code}) before the video was finished.`)); });
  const t0 = Date.now();
  try {
    await done;
  } finally {
    clearInterval(watch);
    renderJobs.delete(token);
    proc.kill();
    setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} }, 1500);
  }
  if (stillsOnly) { rmSync(work, { recursive: true, force: true }); return { stills, seconds: (Date.now() - t0) / 1000 }; }
  const file = join(out, `${base}.mp4`);
  const ff = mode === 'h264'
    ? ['-y', '-loglevel', 'error', '-r', String(fps), '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file]
    : ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(work, 'frame_%05d.png'), '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file];
  const r = spawnSync('ffmpeg', ff, { encoding: 'utf8' });
  rmSync(work, { recursive: true, force: true });
  if (r.status !== 0) throw new LoreError(`ffmpeg could not write ${file}: ${(r.stderr || '').trim().split('\n').pop()}`);
  return { file, stills, mode, bytes: statSync(file).size, frames: meta?.frames, seconds: (Date.now() - t0) / 1000 };
}
