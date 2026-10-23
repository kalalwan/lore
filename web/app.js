import { Player, store } from './player.js';
import { esc, lineHTML, familyOf } from './hl.js';
import { archSVG, palette, fitTransform, stillFrame } from './scenes.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const api = async (p, o) => { const r = await fetch(p, o); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; };

const state = { courses: null, course: null, files: null, player: null, askHistory: [] };

// ───────────── utilities ─────────────
const fmtDur = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const icon = (name) => ({
  play: '<svg viewBox="0 0 24 24" class="ic"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  map: '<svg viewBox="0 0 24 24" class="ic"><path d="M12 3l8 4.5-8 4.5-8-4.5z M4 12l8 4.5 8-4.5 M4 16.5L12 21l8-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  code: '<svg viewBox="0 0 24 24" class="ic"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  home: '<svg viewBox="0 0 24 24" class="ic"><path d="M4 11l8-6 8 6v8h-5v-5H9v5H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  ask: '<svg viewBox="0 0 24 24" class="ic"><path d="M5 5h14v10H10l-5 4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" class="ic"><path d="M19 8a8 8 0 1 0 1 6M19 3v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" class="ic"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ext: '<svg viewBox="0 0 24 24" class="ic"><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}[name] || '');

function progress(cid) { return store.get(`progress.${cid}`, {}); }
function setProgress(cid, lid, patch) { const p = progress(cid); p[lid] = { ...(p[lid] || {}), ...patch }; store.set(`progress.${cid}`, p); }
function lessonState(course, l) {
  const p = progress(course.id)[l.id];
  if (p?.done && p.rev && l.revision > p.rev) return { key: 'changed', label: 'Changed since you watched' };
  if (p?.done) return { key: 'done', label: 'Done' };
  if (p?.at > 2) return { key: 'started', label: 'In progress' };
  if (l.status === 'new' || l.status === 'updated') return { key: l.status, label: l.status === 'new' ? 'New' : 'Updated' };
  return { key: 'todo', label: '' };
}
function nextLesson(course) {
  const order = course.tracks.flatMap((t) => t.lessons);
  const p = progress(course.id);
  return order.map((id) => course.lessons.find((l) => l.id === id)).find((l) => l && (!p[l.id]?.done || l.revision > (p[l.id]?.rev || 0))) || null;
}
function toast(msg, action) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.remove(); };
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), action ? 9000 : 3600);
  setTimeout(() => t.remove(), action ? 9600 : 4200);
}
function editorLink(course, path, line) {
  const pref = store.get('editor', 'vscode');
  const abs = `${course.root}/${path}`;
  if (pref === 'cursor') return `cursor://file${abs}:${line || 1}`;
  if (pref === 'idea') return `idea://open?file=${encodeURIComponent(abs)}&line=${line || 1}`;
  return `vscode://file${abs}:${line || 1}`;
}

// ───────────── data ─────────────
async function loadCourses() { state.courses = await api('/api/projects'); return state.courses; }
async function loadCourse(id, force) {
  if (!force && state.course?.id === id) return state.course;
  state.course = await api(`/api/projects/${id}`);
  state.files = null;
  return state.course;
}
async function loadFiles() {
  if (!state.files) state.files = await api(`/api/projects/${state.course.id}/files`);
  return state.files;
}

// ───────────── shell ─────────────
function renderRail(route) {
  const rail = $('#rail');
  const c = state.course;
  if (!c) { rail.innerHTML = ''; document.body.classList.add('no-rail'); return; }
  document.body.classList.remove('no-rail');
  const p = progress(c.id);
  const done = c.lessons.filter((l) => p[l.id]?.done).length;
  const pct = Math.round((done / c.lessons.length) * 100);
  rail.innerHTML = `
    <a class="rail-project" href="#/p/${c.id}">
      <span class="rail-name">${esc(c.name)}</span>
      <span class="rail-meter"><span style="width:${pct}%"></span></span>
      <span class="rail-sub">${done} of ${c.lessons.length} lessons done</span>
    </a>
    <nav class="rail-links">
      <a href="#/p/${c.id}" class="${route.name === 'course' ? 'on' : ''}">${icon('home')}Course</a>
      <a href="#/p/${c.id}/map" class="${route.name === 'map' ? 'on' : ''}">${icon('map')}Architecture map</a>
      <a href="#/p/${c.id}/code" class="${route.name === 'code' ? 'on' : ''}">${icon('code')}Code</a>
    </nav>
    ${c.tracks.map((t) => `
      <section class="route">
        <h3>${esc(t.title)}</h3>
        <ol>${t.lessons.map((id) => c.lessons.find((l) => l.id === id)).filter(Boolean).map((l) => {
          const s = lessonState(c, l);
          return `<li class="stop ${s.key}${route.lesson === l.id ? ' here' : ''}"><a href="#/p/${c.id}/l/${l.id}"><i></i><span>${esc(l.title)}</span>${s.key === 'changed' || s.key === 'updated' || s.key === 'new' ? `<em>${esc(s.key === 'changed' ? 'changed' : s.label.toLowerCase())}</em>` : ''}</a></li>`;
        }).join('')}</ol>
      </section>`).join('')}`;
}

function parseRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const q = new URLSearchParams(qs || '');
  let m;
  if ((m = path.match(/^\/p\/([^/]+)\/l\/(.+)$/))) return { name: 'lesson', id: m[1], lesson: decodeURIComponent(m[2]), q };
  if ((m = path.match(/^\/p\/([^/]+)\/map$/))) return { name: 'map', id: m[1], q };
  if ((m = path.match(/^\/p\/([^/]+)\/code$/))) return { name: 'code', id: m[1], q };
  if ((m = path.match(/^\/p\/([^/]+)\/?$/))) return { name: 'course', id: m[1], q };
  return { name: 'home', q };
}

async function route() {
  const r = parseRoute();
  state.player?.destroy();
  state.player = null;
  try {
    if (r.id) await loadCourse(r.id);
    else state.course = null;
    renderRail(r);
    $('#crumb').innerHTML = state.course ? `<a href="#/">Courses</a><span>/</span><a href="#/p/${state.course.id}">${esc(state.course.name)}</a>` : '';
    document.title = state.course ? `${state.course.name} · lore` : 'lore';
    if (r.name === 'home') await viewHome();
    else if (r.name === 'course') viewCourse();
    else if (r.name === 'lesson') viewLesson(r.lesson, r.q);
    else if (r.name === 'map') viewMap(r.q);
    else if (r.name === 'code') await viewCode(r.q);
    view.focus({ preventScroll: true });
    if (!r.q.get('t') && !r.q.get('line')) window.scrollTo(0, 0);
  } catch (e) {
    view.innerHTML = `<div class="empty"><h1>That page didn't load</h1><p>${esc(e.message)}</p><p><a class="btn" href="#/">Back to courses</a></p></div>`;
  }
}

// ───────────── home ─────────────
async function viewHome() {
  const list = await loadCourses();
  if (!list.length) {
    view.innerHTML = `<div class="empty">
      <h1>No courses yet</h1>
      <p>Open a terminal in any repository and run <code>lore</code>. It reads the code, builds the lessons, and they appear here.</p>
      <pre class="cmd"><span>$</span> git clone https://github.com/pallets/flask && cd flask
<span>$</span> lore</pre></div>`;
    return;
  }
  view.innerHTML = `<div class="home">
    <h1 class="page-title">Your courses</h1>
    <p class="lede">Each one was built from a repository on this machine and updates as that code changes.</p>
    <div class="course-grid">${list.map((c) => {
      const p = progress(c.id);
      const done = Object.values(p).filter((x) => x.done).length;
      const behind = c.head && c.git?.short && c.head !== c.git.short;
      return `<a class="course-card" href="#/p/${c.id}">
        <span class="cc-name">${esc(c.name)}</span>
        <span class="cc-desc">${esc(c.description || c.root)}</span>
        <span class="cc-langs">${c.languages.map((l) => `<span><i style="width:${Math.max(6, l.share * 100)}%"></i>${esc(l.lang)}</span>`).join('')}</span>
        <span class="cc-meta"><b>${c.lessons}</b> lessons · ${c.minutes} min · ${done ? `${done} done` : 'not started'}</span>
        <span class="cc-fresh ${behind ? 'behind' : ''}">${behind ? `New commits since ${esc(c.git.short)}` : `Up to date with ${esc(c.git?.short || 'working tree')}`} · ${ago(c.updatedAt)}</span>
      </a>`;
    }).join('')}</div>
    <p class="hint">Add another: <code>cd path/to/repo && lore</code></p>
  </div>`;
}

// ───────────── course ─────────────
const voiceName = (v) => (!v || v.engine === 'none' ? 'no voice-over' : v.engine === 'kokoro' ? `studio voice ${esc(v.voice || '')}` : v.engine === 'say' ? `voice: ${esc(v.voice || 'macOS')}` : `voice: ${esc(v.engine)}`);
function dirLine(c) {
  const d = c.curriculum?.direction || {};
  const parts = [d.audience && `for ${d.audience}`, d.focus && `focused on ${d.focus}`, d.tone && `tone: ${d.tone}`].filter(Boolean);
  return parts.length ? `Curriculum ${parts.join(', ')}` : '';
}
function figureThumb(lesson, course) {
  const sc = lesson.scenes.find((s) => s.kind === 'figure') || lesson.scenes.find((s) => s.kind === 'hook') || lesson.scenes[0];
  try { return stillFrame(sc, course, sc.kind === 'figure' ? 3.2 : Math.min(sc.dur * 0.8, 4.5)).replace('class="still"', 'class="still thumb"'); } catch { return ''; }
}

function viewCourse() {
  const c = state.course;
  const a = c.analysis;
  const nx = nextLesson(c);
  const behind = c.head && a.git?.short && c.head !== a.git.short;
  const p = progress(c.id);
  view.innerHTML = `<div class="course">
    <header class="course-head">
      <div>
        <h1 class="page-title">${esc(c.name)}</h1>
        ${c.description ? `<p class="lede">${esc(c.description)}</p>` : ''}
        <ul class="facts">
          <li><b>${a.totals.loc.toLocaleString()}</b> lines</li>
          <li><b>${a.totals.codeFiles.toLocaleString()}</b> source files</li>
          <li>${a.languages.slice(0, 3).map((l) => esc(l.lang)).join(', ')}</li>
          <li>${c.lessons.length} lessons · ${fmtDur(c.lessons.reduce((x, l) => x + l.duration, 0))}</li>
        </ul>
      </div>
      <div class="fresh-box ${behind ? 'behind' : ''}">
        <span class="fresh-state">${behind ? `The repo is at ${esc(c.head)}, lessons describe ${esc(a.git.short)}` : `Lessons match ${esc(a.git?.short || 'the working tree')}`}</span>
        <span class="fresh-sub">Last updated ${ago(c.updatedAt)} · script by ${c.config?.model ? esc(c.config.model) : 'the built-in writer'} · ${voiceName(c.config?.voice)}</span>
        ${dirLine(c) ? `<span class="fresh-dir">${esc(dirLine(c))}</span>` : ''}
        <button class="btn ${behind ? 'primary' : ''}" id="refresh">${icon('refresh')}${behind ? 'Update lessons' : 'Check for changes'}</button>
        <span class="refresh-log" id="refresh-log"></span>
      </div>
    </header>

    ${nx ? `<a class="continue" href="#/p/${c.id}/l/${nx.id}">
      ${figureThumb(nx, c)}
      <span class="continue-body">
        <span class="continue-k">${p[nx.id]?.done ? 'Watch again: this lesson changed' : Object.keys(p).length ? 'Continue' : 'Start here'}</span>
        <span class="continue-title">${esc(nx.title)}</span>
        <span class="continue-sum">${esc(nx.summary)}</span>
        <span class="btn primary">${icon('play')}Play · ${fmtDur(nx.duration)}</span>
      </span></a>` : `<div class="continue done-all"><span class="continue-title">You've finished every lesson.</span><span class="continue-sum">They'll update when the code changes. Try the architecture map or ask a question.</span></div>`}

    <div class="course-cols">
      <div class="tracks">
        ${c.tracks.map((t) => `<section class="track">
          <h2>${esc(t.title)}</h2><p class="track-desc">${esc(t.description)}</p>
          <ol class="lesson-list">${t.lessons.map((id) => c.lessons.find((l) => l.id === id)).filter(Boolean).map((l) => {
            const s = lessonState(c, l);
            return `<li class="lesson-row ${s.key}"><a href="#/p/${c.id}/l/${l.id}">
              <span class="lr-mark">${s.key === 'done' ? icon('check') : ''}</span>
              <span class="lr-body"><span class="lr-title">${esc(l.title)}</span><span class="lr-sum">${esc(l.summary)}</span>
              ${l.change && (s.key === 'updated' || s.key === 'changed' || s.key === 'new') ? `<span class="lr-change">${esc(l.change.text)}${l.change.scenes ? ` · ${l.change.scenes.changed} of ${l.change.scenes.total} scenes re-rendered` : ''}${l.change.commit ? ` · ${esc(l.change.commit)}` : ''}</span>` : ''}</span>
              <span class="lr-side">${s.label ? `<span class="pill ${s.key}">${esc(s.label)}</span>` : ''}<span class="lr-dur">${fmtDur(l.duration)}</span></span>
            </a></li>`;
          }).join('')}</ol></section>`).join('')}
      </div>
      <aside class="side">
        <section class="side-card">
          <h2>Get it running</h2>
          ${a.setup.length ? `<ol class="setup">${a.setup.slice(0, 5).map((s) => `<li><span>${esc(s.label)}</span><code class="copy" title="Copy">${esc(s.cmd.split('\n')[0])}</code></li>`).join('')}</ol>` : '<p class="muted">No setup commands found in the manifests or README.</p>'}
        </section>
        <section class="side-card">
          <h2>What changed</h2>
          <ol class="changes">${c.history.slice(0, 8).map((h) => `<li>
            <span class="ch-when">${ago(h.at)}${h.commit ? ` · <code>${esc(h.commit)}</code>` : ''}</span>
            <span class="ch-what">${h.initial ? `Course created${h.subject ? ` at <q>${esc(h.subject)}</q>` : ''}` : (h.changedFiles ? `${h.changedFiles} file${h.changedFiles === 1 ? '' : 's'} changed${h.subject ? ` · <q>${esc(h.subject)}</q>` : ''}` : 'Rebuilt for a new curriculum, writer or voice')}</span>
            ${h.scenes && h.scenes.total ? `<span class="ch-cost"><i style="width:${Math.max(2, Math.round((h.scenes.rewritten / h.scenes.total) * 100))}%"></i></span><span class="ch-cost-t">${h.initial ? `${h.scenes.total} scenes rendered` : h.scenes.rewritten ? `Re-rendered ${h.scenes.rewritten} of ${h.scenes.total} scenes` : `All ${h.scenes.total} scenes reused`}${h.audio && (h.audio.recorded || !h.initial) ? ` · ${h.audio.recorded ? `${h.audio.recorded} voice line${h.audio.recorded === 1 ? '' : 's'} recorded` : 'no new voice-over'}` : ''}</span>` : ''}
            ${!h.initial ? `<span class="ch-lessons">${[...h.updated.map((id) => ['↻', id]), ...h.added.map((id) => ['+', id]), ...h.removed.map((id) => ['−', id])].slice(0, 6).map(([k, id]) => { const l = c.lessons.find((x) => x.id === id); return `<span>${k} ${l ? `<a href="#/p/${c.id}/l/${id}">${esc(l.title)}</a>` : esc(id)}</span>`; }).join('') || '<span class="muted">No lessons needed changes</span>'}</span>` : ''}
          </li>`).join('')}</ol>
        </section>
        <section class="side-card map-card"><h2>Architecture</h2><a href="#/p/${c.id}/map" class="map-thumb"><svg viewBox="0 0 1280 720"><g transform="${fitTransform(archSVG({ pal: palette(), course: c }, [], 1), { x: 20, y: 20, w: 1240, h: 680 })}">${archSVG({ pal: palette(), course: c }, [], 1)}</g></svg></a></section>
      </aside>
    </div>
  </div>`;
  $('#refresh').onclick = () => refresh();
  $$('.copy').forEach((el) => (el.onclick = () => { navigator.clipboard?.writeText(el.textContent); toast('Copied'); }));
}

function refresh(full = false) {
  const btn = $('#refresh');
  const log = $('#refresh-log');
  if (btn) btn.disabled = true;
  const say = (s) => { if (log) log.textContent = s; };
  say('Reading the code…');
  const es = new EventSource(`/api/projects/${state.course.id}/refresh${full ? '?full=1' : ''}`);
  es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (e.type === 'phase') say({ analyze: 'Reading the code…', plan: 'Comparing scenes with the last version…', enrich: `Rewriting changed scenes with ${e.model}…`, voice: 'Checking voice-over…', write: 'Saving…' }[e.phase] || '');
    if (e.type === 'enrich') say(`Rewriting ${e.title} (${e.scenes} scene${e.scenes === 1 ? '' : 's'})`);
    if (e.type === 'voice') say(`Recording voice-over: ${e.title}`);
    if (e.type === 'error') { say(e.message); es.close(); if (btn) btn.disabled = false; }
    if (e.type === 'done') {
      es.close();
      const st = e.status;
      const n = st.updated.length + st.added.length + st.removed.length;
      await loadCourse(state.course.id, true);
      toast(n ? `${n} lesson${n === 1 ? '' : 's'} updated · ${st.scenes.rewritten} of ${st.scenes.total} scenes re-rendered` : 'Everything is already up to date');
      route();
    }
  };
  es.onerror = () => { es.close(); say('Lost connection to lore. Is it still running?'); if (btn) btn.disabled = false; };
}

// ───────────── lesson ─────────────
function viewLesson(lid, q) {
  const c = state.course;
  const l = c.lessons.find((x) => x.id === lid);
  if (!l) { view.innerHTML = `<div class="empty"><h1>This lesson is gone</h1><p>The code it covered was removed or reorganized.</p><a class="btn" href="#/p/${c.id}">Back to the course</a></div>`; return; }
  const track = c.tracks.find((t) => t.id === l.track);
  const order = c.tracks.flatMap((t) => t.lessons);
  const next = c.lessons.find((x) => x.id === order[order.indexOf(l.id) + 1]);
  const prev = progress(c.id)[l.id];
  const changedSince = prev?.done && prev.rev && l.revision > prev.rev;
  const codeScenes = l.scenes.filter((s) => s.kind === 'code');
  let tStart = 0;
  view.innerHTML = `<div class="lesson">
    <header class="lesson-head">
      <span class="lh-track">${esc(track?.title || '')}</span>
      <h1 class="page-title">${esc(l.title)}</h1>
      <p class="lede">${esc(l.summary)}</p>
      <div class="lh-meta">
        <span>${fmtDur(l.duration)}</span>
        <span>${l.scenes.length} scenes</span>
        <span title="${esc(l.generatedBy || '')}">${/heuristic/.test(l.generatedBy || '') ? 'Built-in narration' : `Narrated with ${esc(l.generatedBy || '')}`}</span>
        <span>Revision ${l.revision || 1} · ${ago(l.updatedAt || c.updatedAt)}</span>
      </div>
      ${l.change && (changedSince || l.status === 'updated') ? `<div class="change-note"><b>${changedSince ? 'Changed since you watched' : 'Updated'}</b> ${esc(l.change.text)}${l.change.scenes ? `. ${l.change.scenes.changed} of ${l.change.scenes.total} scenes were re-rendered; they're marked in the chapter list` : ''}${l.change.commit ? ` <code>${esc(l.change.commit)}</code>` : ''}</div>` : ''}
    </header>
    <div class="lesson-grid">
      <div class="lesson-main">
        <div class="player" id="player"></div>
        <ol class="chapters">${l.scenes.map((s, i) => { const t0 = tStart; tStart += s.dur; return `<li class="${(l.revision || 1) > 1 && s.rev === l.revision ? 'fresh' : ''}"><button data-i="${i}"${(l.revision || 1) > 1 && s.rev === l.revision ? ' title="Re-rendered in the latest update"' : ''}><span class="ch-t">${Math.floor(t0 / 60)}:${String(Math.floor(t0 % 60)).padStart(2, '0')}</span><span class="ch-n">${esc(s.kind === 'code' ? s.data.symbol || s.title : s.title || s.kind)}</span></button></li>`; }).join('')}</ol>
      </div>
      <aside class="lesson-side">
        <div class="tabs" role="tablist">
          <button role="tab" aria-selected="true" data-tab="transcript">Transcript</button>
          <button role="tab" aria-selected="false" data-tab="code" ${codeScenes.length ? '' : 'disabled'}>Code</button>
        </div>
        <div class="tab-panel" id="tab-transcript">${l.scenes.map((s, i) => `<p data-i="${i}" class="tr"><button class="tr-t" data-i="${i}">${esc(s.title || '')}</button>${esc(s.narration)}</p>`).join('')}</div>
        <div class="tab-panel" id="tab-code" hidden><div class="code-hint muted">The code shown in the video appears here with its full file, so you can read around it.</div></div>
      </aside>
    </div>
    <div class="lesson-below">
      <section class="kp"><h2>Key points</h2><ul>${l.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
        <h2>Files this lesson covers</h2><ul class="srcs">${l.deps.slice(0, 10).map((d) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(d.path)}">${esc(d.path)}</a></li>`).join('')}</ul></section>
      <section class="quiz" id="quiz"></section>
    </div>
    <nav class="lesson-nav">${next ? `<a class="btn primary" href="#/p/${c.id}/l/${next.id}">Next: ${esc(next.title)}</a>` : `<a class="btn" href="#/p/${c.id}">Back to the course</a>`}</nav>
  </div>`;

  let codeFor = -1;
  const transcript = $('#tab-transcript');
  const showCode = async (i) => {
    const s = l.scenes[i];
    if (!s || s.kind !== 'code' || codeFor === i) return;
    codeFor = i;
    const panel = $('#tab-code');
    try {
      const f = await api(`/api/projects/${c.id}/file?path=${encodeURIComponent(s.data.file)}`);
      if (codeFor !== i) return;
      const fam = familyOf(f.lang);
      const lines = f.text.split('\n');
      const a = Math.max(1, s.data.start - 8), b = Math.min(lines.length, s.data.end + 30);
      panel.innerHTML = `<div class="code-file"><a href="#/p/${c.id}/code?path=${encodeURIComponent(f.path)}&line=${s.data.start}">${esc(f.path)}</a><a class="open-ed" href="${editorLink(c, f.path, s.data.start)}" title="Open in your editor">${icon('ext')}</a></div><pre class="code small">${lines.slice(a - 1, b).map((ln, j) => `<span class="ln${a + j >= s.data.start && a + j <= s.data.end ? ' in' : ''}"><i>${a + j}</i>${lineHTML(ln, fam) || ' '}</span>`).join('')}</pre>`;
      panel.querySelector('.ln.in')?.scrollIntoView({ block: 'nearest' });
    } catch (e) { panel.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  };
  const selectTab = (name) => {
    $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
    $('#tab-transcript').hidden = name !== 'transcript';
    $('#tab-code').hidden = name !== 'code';
  };
  $$('.tabs [role=tab]').forEach((b) => (b.onclick = () => { selectTab(b.dataset.tab); if (b.dataset.tab === 'code') { const i = state.player?.cur ?? 0; const ci = l.scenes[i]?.kind === 'code' ? i : l.scenes.findIndex((s) => s.kind === 'code'); showCode(ci); } }));

  let lastSaved = 0;
  const player = new Player($('#player'), l, c, {
    onScene(i) {
      $$('.chapters button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
      $$('.tr', transcript).forEach((p) => p.classList.toggle('on', Number(p.dataset.i) === i));
      const on = transcript.querySelector('.tr.on');
      if (on && !transcript.hidden) on.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (l.scenes[i].kind === 'code') { showCode(i); }
    },
    onTime(t) {
      if (Math.abs(t - lastSaved) > 3) { lastSaved = t; const p = progress(c.id)[l.id] || {}; setProgress(c.id, l.id, { at: Math.max(p.at || 0, t) }); }
    },
    onEnd() {
      setProgress(c.id, l.id, { done: true, rev: l.revision || 1, at: l.duration });
      renderRail(parseRoute());
      $('#quiz')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  });
  state.player = player;
  $$('.chapters button').forEach((b) => (b.onclick = () => { player.seekScene(Number(b.dataset.i)); }));
  $$('.tr-t', transcript).forEach((b) => (b.onclick = () => { player.seekScene(Number(b.dataset.i)); if (!player.playing) player.play(); }));
  if (q.get('t')) player.seek(Number(q.get('t')));
  renderQuiz(l);
}

function renderQuiz(l) {
  const c = state.course;
  const box = $('#quiz');
  if (!l.quiz?.length) { box.innerHTML = ''; return; }
  const saved = progress(c.id)[l.id]?.answers || {};
  const answers = { ...saved };
  const draw = () => {
    const n = Object.keys(answers).length;
    const right = l.quiz.filter((q, i) => answers[i] === q.answer).length;
    box.innerHTML = `<h2>Check yourself</h2>${n === l.quiz.length ? `<p class="quiz-score">${right} of ${l.quiz.length} right${right === l.quiz.length ? '. Nicely done.' : '. The explanations show where to look.'}</p>` : `<p class="muted">${l.quiz.length} questions, built from this code.</p>`}
      ${l.quiz.map((q, i) => {
        const a = answers[i];
        return `<fieldset class="q ${a == null ? '' : a === q.answer ? 'right' : 'wrong'}"><legend>${esc(q.q)}</legend>
          ${q.options.map((o, j) => `<button data-q="${i}" data-o="${j}" class="opt ${a == null ? '' : j === q.answer ? 'is-answer' : j === a ? 'is-picked' : ''}" ${a != null ? 'disabled' : ''}>${esc(o)}</button>`).join('')}
          ${a != null ? `<p class="explain">${a === q.answer ? 'Right. ' : 'Not quite. '}${esc(q.explain || '')}</p>` : ''}</fieldset>`;
      }).join('')}
      ${n ? '<button class="btn ghost" id="quiz-reset">Try again</button>' : ''}`;
    $$('.opt', box).forEach((b) => (b.onclick = () => { answers[b.dataset.q] = Number(b.dataset.o); setProgress(c.id, l.id, { answers }); draw(); }));
    $('#quiz-reset', box)?.addEventListener('click', () => { for (const k in answers) delete answers[k]; setProgress(c.id, l.id, { answers: {} }); draw(); });
  };
  draw();
}

// ───────────── map ─────────────
function viewMap(q) {
  const c = state.course;
  const mods = c.analysis.modules.filter((m) => !m.test);
  let sel = q.get('m') || null;
  view.innerHTML = `<div class="map-page">
    <header><h1 class="page-title">Architecture map</h1><p class="lede">Each block is a part of the code; height is size, arrows point from a part to what it imports. Select one to see inside.</p></header>
    <div class="map-grid"><div class="map-canvas"><svg viewBox="0 0 1280 720" id="map-svg"></svg></div><aside class="map-side" id="map-side"></aside></div></div>`;
  const draw = () => {
    const inner = archSVG({ pal: palette(), course: c }, sel ? [sel] : [], 1);
    const T = fitTransform(archSVG({ pal: palette(), course: c }, [], 1), { x: 30, y: 30, w: 1220, h: 660 });
    $('#map-svg').innerHTML = `<g transform="${T}">${inner}</g>`;
    $$('#map-svg .arch-mod').forEach((g) => { g.style.cursor = 'pointer'; g.onclick = () => { sel = g.dataset.mod; history.replaceState(null, '', `#/p/${c.id}/map?m=${encodeURIComponent(sel)}`); draw(); }; });
    const m = mods.find((x) => x.id === sel);
    const side = $('#map-side');
    if (!m) { side.innerHTML = `<h2>${mods.length} parts</h2><ol class="mod-list">${mods.map((x) => `<li><button data-m="${esc(x.id)}"><span>${esc(x.name)}</span><span class="muted">${x.loc.toLocaleString()} lines</span></button></li>`).join('')}</ol>`; }
    else {
      const lessons = c.lessons.filter((l) => l.module === m.id || l.deps.some((d) => m.files.includes(d.path)));
      const ins = c.analysis.moduleEdges.filter((e) => e.to === m.id).map((e) => mods.find((x) => x.id === e.from)).filter(Boolean);
      const outs = c.analysis.moduleEdges.filter((e) => e.from === m.id).map((e) => mods.find((x) => x.id === e.to)).filter(Boolean);
      side.innerHTML = `<button class="link-back" data-m="">All parts</button><h2>${esc(m.name)}</h2><p class="muted mono">${esc(m.path)}</p>
        <ul class="facts small"><li><b>${m.loc.toLocaleString()}</b> lines</li><li><b>${m.fileCount}</b> files</li><li>${esc(m.lang || '')}</li></ul>
        ${ins.length ? `<h3>Used by</h3><p>${ins.map((x) => `<button class="chip" data-m="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</p>` : ''}
        ${outs.length ? `<h3>Relies on</h3><p>${outs.map((x) => `<button class="chip" data-m="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</p>` : ''}
        <h3>Key files</h3><ul class="srcs">${m.keyFiles.map((p) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(p)}">${esc(p)}</a></li>`).join('')}</ul>
        ${lessons.length ? `<h3>Lessons</h3><ul class="srcs plain">${lessons.map((l) => `<li><a href="#/p/${c.id}/l/${l.id}">${esc(l.title)}</a></li>`).join('')}</ul>` : ''}`;
    }
    $$('[data-m]', side).forEach((b) => (b.onclick = () => { sel = b.dataset.m || null; history.replaceState(null, '', `#/p/${c.id}/map${sel ? `?m=${encodeURIComponent(sel)}` : ''}`); draw(); }));
  };
  draw();
}

// ───────────── code ─────────────
async function viewCode(q) {
  const c = state.course;
  const files = await loadFiles();
  const path = q.get('path');
  const line = Number(q.get('line')) || null;
  const mods = c.analysis.modules;
  const groups = new Map();
  for (const f of files) {
    if (!f.symbols.length && !/\.(md|json|ya?ml|toml)$/.test(f.path)) continue;
    const k = f.module || '__docs__';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  const gname = (k) => (k === '__docs__' ? 'Docs and config' : mods.find((m) => m.id === k)?.name || k);
  const order = [...groups.keys()].sort((a, b) => (a === '__tests__') - (b === '__tests__') || (a === '__docs__') - (b === '__docs__') || (mods.findIndex((m) => m.id === a) - mods.findIndex((m) => m.id === b)));
  view.innerHTML = `<div class="code-page">
    <aside class="file-tree"><input type="search" placeholder="Filter files" id="ff" aria-label="Filter files">
      <div id="ft">${order.map((k) => `<details ${path && groups.get(k).some((f) => f.path === path) ? 'open' : ''}${!path && k === order[0] ? ' open' : ''}><summary>${esc(gname(k))}<span class="muted">${groups.get(k).length}</span></summary><ul>${groups.get(k).sort((a, b) => a.path.localeCompare(b.path)).map((f) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(f.path)}" class="${f.path === path ? 'on' : ''}" data-p="${esc(f.path)}">${esc(f.path.split('/').pop())}<small>${esc(f.path.split('/').slice(0, -1).join('/'))}</small></a></li>`).join('')}</ul></details>`).join('')}</div></aside>
    <section class="file-view" id="fv">${path ? '<p class="muted">Loading…</p>' : `<div class="empty small"><h2>Pick a file</h2><p>Files are grouped by the part of the code they belong to. Lessons link here whenever they mention a file.</p></div>`}</section></div>`;
  $('#ff').oninput = (e) => {
    const v = e.target.value.toLowerCase();
    $$('#ft li').forEach((li) => (li.hidden = v && !li.querySelector('a').dataset.p.toLowerCase().includes(v)));
    $$('#ft details').forEach((d) => { if (v) d.open = true; });
  };
  if (!path) return;
  const f = await api(`/api/projects/${c.id}/file?path=${encodeURIComponent(path)}`);
  const fam = familyOf(f.lang);
  const lines = f.text.split('\n');
  const lessons = c.lessons.filter((l) => l.deps.some((d) => d.path === path));
  $('#fv').innerHTML = `<header class="fv-head"><div><h1 class="mono">${esc(path)}</h1><p class="muted">${esc(f.lang)} · ${lines.length.toLocaleString()} lines${f.fanIn ? ` · imported by ${f.fanIn} file${f.fanIn === 1 ? '' : 's'}` : ''}</p></div>
      <div class="fv-actions"><a class="btn ghost" href="${editorLink(c, path, line || 1)}">${icon('ext')}Open in editor</a><button class="btn ghost" id="ask-file">${icon('ask')}Ask about this file</button></div></header>
    ${lessons.length ? `<p class="explained">Explained in ${lessons.map((l) => `<a href="#/p/${c.id}/l/${l.id}">${esc(l.title)}</a>`).join(', ')}</p>` : ''}
    <div class="fv-body">${f.symbols.length ? `<nav class="outline"><h3>Outline</h3>${f.symbols.slice(0, 80).map((s) => `<a href="#L${s.line}" data-l="${s.line}" title="${esc(s.doc || s.sig)}"><i>${esc(s.kind[0])}</i>${esc(s.name)}</a>`).join('')}</nav>` : ''}
    <pre class="code">${lines.slice(0, 6000).map((ln, i) => `<span class="ln" id="L${i + 1}"><i>${i + 1}</i>${lineHTML(ln, fam) || ' '}</span>`).join('')}</pre></div>`;
  const jump = (n, flash = true) => { const el = $(`#L${n}`); if (!el) return; el.scrollIntoView({ block: 'center' }); if (flash) { $$('.ln.flash').forEach((x) => x.classList.remove('flash')); el.classList.add('flash'); } };
  $$('.outline a').forEach((a) => (a.onclick = (e) => { e.preventDefault(); jump(a.dataset.l); }));
  if (line) jump(line);
  $('#ask-file').onclick = () => openAsk(`What does ${path} do, and how does it fit into the rest of the code?`);
}

// ───────────── ask ─────────────
function openAsk(prefill) {
  if (!state.course) { toast('Open a course first, then ask about its code.'); return; }
  const d = $('#ask');
  d.hidden = false;
  document.body.classList.add('asking');
  $('#ask-title').textContent = `Ask about ${state.course.name}`;
  const input = $('#ask-input');
  if (prefill) { input.value = prefill; send(); }
  else input.focus();
}
function closeAsk() { $('#ask').hidden = true; document.body.classList.remove('asking'); }
async function send() {
  const input = $('#ask-input');
  const qtext = input.value.trim();
  if (!qtext) return;
  input.value = '';
  const log = $('#ask-log');
  log.querySelector('.ask-empty')?.remove();
  log.insertAdjacentHTML('beforeend', `<div class="msg me">${esc(qtext)}</div><div class="msg bot pending"><span class="dots"><i></i><i></i><i></i></span></div>`);
  log.scrollTop = log.scrollHeight;
  const c = state.course;
  try {
    const r = await api(`/api/projects/${c.id}/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: qtext, history: state.askHistory }) });
    state.askHistory.push({ role: 'user', content: qtext });
    const pend = log.querySelector('.pending');
    const codeSrc = r.sources.filter((s) => s.lines?.length);
    const lessonSrc = r.sources.filter((s) => s.type === 'lesson');
    let body = '';
    if (r.mode === 'model') {
      state.askHistory.push({ role: 'assistant', content: r.answer });
      body += `<div class="answer">${esc(r.answer).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[(\d+)\]/g, (m, n) => `<a class="cite" data-n="${n}">${n}</a>`).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div><span class="badge">Answered by ${esc(r.model)} on this machine</span>`;
    } else {
      body += `<p>${r.note ? esc(r.note) : codeSrc.length ? 'Here are the places in the code that match best. Connect a local model (Ollama) to get answers written out in sentences.' : 'Nothing in the code matched that. Try the names of functions, files or concepts.'}</p>`;
    }
    if (lessonSrc.length) body += `<p class="lesson-links">${lessonSrc.slice(0, 3).map((s) => `<a href="#/p/${c.id}/l/${s.lesson}">${icon('play')}${esc(s.title)}</a>`).join('')}</p>`;
    body += codeSrc.slice(0, r.mode === 'model' ? 6 : 4).map((s, i) => `<details class="src" ${r.mode !== 'model' && i < 2 ? 'open' : ''} id="src-${i + 1}"><summary><b>${i + 1}</b> ${esc(s.path)}:${s.start}${s.type === 'symbol' ? ` · ${esc(s.title)}` : ''}</summary><pre class="code small">${s.lines.slice(0, 18).map((ln, j) => `<span class="ln"><i>${s.start + j}</i>${lineHTML(ln, 'c') || ' '}</span>`).join('')}</pre><a href="#/p/${c.id}/code?path=${encodeURIComponent(s.path)}&line=${s.start}">Open in code view</a></details>`).join('');
    pend.classList.remove('pending');
    pend.innerHTML = body;
    $$('.cite', pend).forEach((a) => (a.onclick = () => { const d = $(`#src-${a.dataset.n}`, pend); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }));
    $$('a[href^="#"]', pend).forEach((a) => a.addEventListener('click', () => { if (innerWidth < 900) closeAsk(); }));
  } catch (e) {
    log.querySelector('.pending').outerHTML = `<div class="msg bot error">${esc(e.message)}</div>`;
  }
  log.scrollTop = log.scrollHeight;
}

// ───────────── command palette ─────────────
async function openPalette() {
  const pal = $('#palette');
  pal.hidden = false;
  const input = $('#pal-input');
  input.value = '';
  input.focus();
  const c = state.course;
  const files = c ? await loadFiles().catch(() => []) : [];
  const items = [];
  if (c) {
    for (const l of c.lessons) items.push({ k: 'Lesson', label: l.title, sub: l.summary, href: `#/p/${c.id}/l/${l.id}`, text: `${l.title} ${l.summary}` });
    for (const m of c.analysis.modules.filter((x) => !x.test)) items.push({ k: 'Part', label: m.name, sub: m.path, href: `#/p/${c.id}/map?m=${encodeURIComponent(m.id)}`, text: `${m.name} ${m.path}` });
    for (const f of files) {
      items.push({ k: 'File', label: f.path.split('/').pop(), sub: f.path, href: `#/p/${c.id}/code?path=${encodeURIComponent(f.path)}`, text: f.path });
      for (const s of f.symbols.slice(0, 40)) if (s.name.length > 2) items.push({ k: s.kind, label: s.name, sub: `${f.path}:${s.line}`, href: `#/p/${c.id}/code?path=${encodeURIComponent(f.path)}&line=${s.line}`, text: s.name, sym: true });
    }
  } else for (const x of state.courses || await loadCourses()) items.push({ k: 'Course', label: x.name, sub: x.root, href: `#/p/${x.id}`, text: x.name });
  let sel = 0, shown = [];
  const score = (it, v) => {
    const t = it.text.toLowerCase();
    if (!v) return it.k === 'Lesson' || it.k === 'Course' ? 1 : 0;
    const lbl = it.label.toLowerCase();
    if (lbl === v) return 100;
    if (lbl.startsWith(v)) return 60 - lbl.length * 0.1;
    if (t.includes(v)) return 30 - (it.sym ? 0 : 5) - t.length * 0.01;
    let i = 0; for (const ch of lbl) if (ch === v[i]) i++;
    return i === v.length ? 10 - lbl.length * 0.05 : 0;
  };
  const draw = () => {
    const v = input.value.trim().toLowerCase();
    shown = items.map((it) => ({ it, s: score(it, v) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.it);
    if (v && c) shown.push({ k: 'Ask', label: `Ask: ${input.value.trim()}`, sub: 'Answer from the code', ask: input.value.trim() });
    sel = Math.min(sel, shown.length - 1);
    $('#pal-list').innerHTML = shown.map((it, i) => `<li class="${i === sel ? 'on' : ''}" data-i="${i}"><span class="pk">${esc(it.k)}</span><span class="pl">${esc(it.label)}</span><span class="ps">${esc(it.sub || '')}</span></li>`).join('') || '<li class="muted">No matches</li>';
    $$('#pal-list li[data-i]').forEach((li) => (li.onclick = () => { sel = Number(li.dataset.i); go(); }));
  };
  const go = () => { const it = shown[sel]; if (!it) return; closePalette(); if (it.ask) openAsk(it.ask); else location.hash = it.href; };
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') go();
    else if (e.key === 'Escape') closePalette();
  };
  draw();
}
function closePalette() { $('#palette').hidden = true; }

// ───────────── boot ─────────────
function setTheme(t) {
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  store.set('theme', t);
  window.dispatchEvent(new Event('lore-theme'));
}

function boot() {
  setTheme(store.get('theme', 'auto'));
  $('#theme').onclick = () => { const cur = store.get('theme', 'auto'); const dark = cur === 'dark' || (cur === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches); setTheme(dark ? 'light' : 'dark'); if (parseRoute().name !== 'lesson') route(); };
  $('#search').onclick = openPalette;
  $('#ask-open').onclick = () => openAsk();
  $('#ask-close').onclick = closeAsk;
  $('#ask-form').onsubmit = (e) => { e.preventDefault(); send(); };
  $('#ask-input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('#palette').onclick = (e) => { if (e.target.id === 'palette') closePalette(); };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    else if (e.key === '/' && !e.target.closest('input, textarea')) { e.preventDefault(); openAsk(); }
    else if (e.key === 'Escape') { closePalette(); closeAsk(); }
  });
  const es = new EventSource('/api/events');
  es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (!state.course || e.id !== state.course.id) return;
    if (e.type === 'new-commits') toast(`New commit ${e.head} in ${state.course.name}`, { label: 'Update lessons', run: () => { location.hash = `#/p/${state.course.id}`; setTimeout(() => refresh(), 300); } });
    if (e.type === 'course-updated') { await loadCourse(state.course.id, true); toast('Lessons were updated in the background', { label: 'Show', run: () => { location.hash = `#/p/${state.course.id}`; route(); } }); renderRail(parseRoute()); }
  };
  window.addEventListener('hashchange', route);
  route();
}
boot();
