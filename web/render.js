// The render page: draws a lesson frame by frame at a fixed rate, with no animation loop and no input,
// and hands the frames to whoever asked. `lore render` opens it in headless Chrome to make videos;
// window.lore also lets a script take stills at chosen moments.
//
//   render.html?headless&project=<id>&lesson=<id>&job=<token>&fps=60
import { Film } from './film.js';
import { captionAt } from './gl/captions.js';
import { renderSoundtrack } from './audio/score.js';

const q = new URLSearchParams(location.search);
const msg = (t) => { document.getElementById('msg').textContent = t; };

async function loadLesson(project, lessonId) {
  const course = await (await fetch(`api/projects/${encodeURIComponent(project)}`)).json();
  if (course.error) throw new Error(course.error);
  const lesson = course.lessons.find((l) => l.id === lessonId) || course.lessons[0];
  return { course, lesson };
}

async function makeStage({ width = 1920, height = 1080 } = {}) {
  const canvas = document.getElementById('c');
  canvas.width = width; canvas.height = height;
  const stage = await new Film(canvas, { width, height, capture: true, base: '' }).init();
  return stage;
}

/** For scripts: open a lesson and draw any moment. */
window.lore = {
  async open(project, lessonId, o = {}) {
    const { course, lesson } = await loadLesson(project, lessonId);
    this.stage = this.stage || await makeStage(o);
    this.stage.load(lesson.scenes, course);
    this.lesson = lesson;
    return { scenes: lesson.scenes.map((s, i) => ({ kind: s.kind, title: s.title, start: this.stage.starts[i], dur: s.dur })), total: this.stage.total };
  },
  /** Draw time t. */
  async still(t, { captions = true, warm = 0, fps = 60 } = {}) {
    const st = this.stage;

    for (let k = warm; k >= 0; k--) {
      const tt = Math.max(0, t - k / fps);
      await st.prepare(tt);
      const i = st.sceneAt(tt);
      st.frame(tt, { frame: Math.round(tt * fps), caption: captions ? captionAt(st.scenes[i], tt - st.starts[i]) : null });
    }
    return true;
  },
};

// ── video jobs from `lore render` ──
async function post(path, body) {
  for (let tries = 0; tries < 3; tries++) {
    try {
      const r = await fetch(`render-sink/${q.get('job')}/${path}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
      if (r.ok) return r;
    } catch {}
    await new Promise((res) => setTimeout(res, 400));
  }
  throw new Error(`could not send ${path}`);
}

/** Moments worth checking: the opening, the most visual scene, the code, and the question at the end. */
function keyTimes(scenes, starts) {
  const at = (i, k = 0.6) => starts[i] + scenes[i].dur * k;
  const pick = [0];
  const vis = scenes.findIndex((s) => ['machine', 'arch', 'stats', 'figure', 'journey'].includes(s.kind));
  if (vis > 0) pick.push(vis);
  const code = scenes.findIndex((s) => s.kind === 'code' || s.kind === 'terminal');
  if (code > 0 && !pick.includes(code)) pick.push(code);
  const last = scenes.length - 1;
  if (!pick.includes(last)) pick.push(last);
  return pick.slice(0, 4).map((i) => at(i));
}

async function job() {
  const fps = Number(q.get('fps') || 60);
  const width = Number(q.get('w') || 1920), height = Number(q.get('h') || 1080);
  const captions = q.get('captions') !== '0';
  const { course, lesson } = await loadLesson(q.get('project'), q.get('lesson'));
  const stage = await makeStage({ width, height });
  stage.load(lesson.scenes, course);
  const frames = Math.ceil(stage.total * fps);
  await post('meta', JSON.stringify({ frames, fps, width, height, total: stage.total, title: lesson.title }));

  // the soundtrack first: narration and score, rendered offline to the same length as the picture
  msg('soundtrack');
  const audioBase = `api/projects/${encodeURIComponent(course.id)}/audio/`;
  const wav = await renderSoundtrack(lesson.scenes, { audioBase, total: frames / fps, music: q.get('music') !== '0' });
  await post('audio', wav);

  // warm up the canvas before the first real frame
  await stage.prepare(0);
  stage.frame(0, { frame: 0 });


  // stills at the key beats first, so a broken frame stops the run before an hour of rendering
  const canvas0 = document.getElementById('c');
  const keyBeats = keyTimes(lesson.scenes, stage.starts);
  for (const [k, t] of keyBeats.entries()) {
    await window.lore.still.call({ stage }, t, { captions, fps });
    await post(`still/${k + 1}`, await new Promise((r) => canvas0.toBlob(r, 'image/png')));
  }
  if (q.has('stills')) { await post('done', '1'); msg('stills done'); return; }


  const codec = 'avc1.640033';
  const cfg = { codec, width, height, bitrate: Number(q.get('bitrate') || Math.round(16e6 * (width * height) / (1920 * 1080) * Math.min(1, fps / 60) + 2e6)), framerate: fps, avc: { format: 'annexb' }, latencyMode: 'quality' };
  const useCodecs = typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported(cfg).catch(() => ({}))).supported && q.get('png') === null;
  await post('mode', useCodecs ? 'h264' : 'png');
  let pending = [], pendingBytes = 0, sending = Promise.resolve();
  const flushChunks = () => {
    if (!pending.length) return;
    const blob = new Blob(pending);
    pending = []; pendingBytes = 0;
    sending = sending.then(() => post('video', blob));
  };
  let encoder = null;
  if (useCodecs) {
    encoder = new VideoEncoder({
      output: (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); pending.push(b); pendingBytes += b.length; if (pendingBytes > 4e6) flushChunks(); },
      error: (e) => { msg('encoder error: ' + e.message); post('error', e.message); },
    });
    encoder.configure(cfg);
  }
  const canvas = document.getElementById('c');
  const t0 = performance.now();
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    await stage.prepare(t);
    const i = stage.sceneAt(t);
    stage.frame(t, { frame: f, caption: captions ? captionAt(stage.scenes[i], t - stage.starts[i]) : null });
    if (encoder) {
      const vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(vf, { keyFrame: f % (fps * 2) === 0 });
      vf.close();
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 1));
    } else {
      const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      sending = sending.then(() => post(`frame/${f + 1}`, png));
      if (f % 8 === 0) await sending;
    }
    if (f % 30 === 0) {
      const el = (performance.now() - t0) / 1000;
      const p = JSON.stringify({ frame: f, frames, fps: f / Math.max(el, 1e-3) });
      msg(p);
      sending = sending.then(() => post('progress', p));
    }
  }
  if (encoder) { await encoder.flush(); encoder.close(); flushChunks(); }
  await sending;
  await post('done', '1');
  msg('done');
}

if (q.has('job')) job().catch((e) => { msg('failed: ' + e.message); post('error', String(e.stack || e.message)).catch(() => {}); });
