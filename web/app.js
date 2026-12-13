import { agentRequest } from './directed.js';
import { circuit } from './film.js';
import { Player, store } from './player.js';
import { esc, lineHTML, familyOf } from './hl.js';
import { archSVG, palette, fitTransform, stillFrame, STAGE } from './scenes.js';
import { plotSeason, standing, dayOf, repairScenes } from './season.js';
import { Index } from './search-core.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
// Static mode: an exported site (lore export) has no server. The same calls are answered from JSON files,
// search runs in the browser, and everything that would change the course is hidden.
const STATIC = window.LORE_STATIC || null;
const getJSON = async (p) => { const r = await fetch(p); if (!r.ok) throw new Error(r.status === 404 ? 'Not included in this export.' : r.statusText); return r.json(); };
async function staticApi(p, o = {}) {
  const D = STATIC.data;
  const u = new URL(p, 'http://x');
  const m = u.pathname.match(/^\/api\/projects(?:\/([^/]+)(\/.*)?)?$/);
  if (!m) throw new Error('This is a read-only copy of the course.');
  const [, id, sub = ''] = m;
  if (!id) return getJSON(`${D}projects.json`);
  if (!sub) return getJSON(`${D}${id}/course.json`);
  if (sub === '/files') return getJSON(`${D}${id}/files.json`);
  if (sub === '/file') {
    const path = u.searchParams.get('path') || '';
    try { return await getJSON(`${D}${id}/src/${path.split('/').map(encodeURIComponent).join('/')}.json`); }
    catch { throw new Error('The source of this file is not included in this copy of the course.'); }
  }
  if (sub === '/ask' && o.method === 'POST') return staticAsk(id, JSON.parse(o.body || '{}').question || '');
  throw new Error('This is a read-only copy of the course.');
}
let staticIndex = null;
async function staticAsk(id, question) {
  if (!question.trim()) throw new Error('Ask a question about the code.');
  if (!staticIndex) {
    const { docs } = await getJSON(`${STATIC.data}${id}/search.json`);
    staticIndex = new Index();
    for (const d of docs) staticIndex.add(d.type === 'chunk' ? { ...d, text: `${d.path} ${d.lines.join('\n')}` } : d);
    staticIndex.finish();
  }
  const hits = staticIndex.search(question, 8);
  const sources = await Promise.all(hits.map(async (h) => {
    if (h.type === 'lesson') return { type: 'lesson', lesson: h.lesson, title: h.title };
    if (h.type === 'chunk') return { type: h.type, path: h.path, title: h.title, start: h.start, end: Math.min(h.end, h.start + 23), lines: h.lines.slice(0, 24) };
    try {
      const f = await staticApi(`/api/projects/${id}/file?path=${encodeURIComponent(h.path)}`);
      const lines = f.text.split('\n');
      return { type: h.type, path: h.path, title: h.title, start: h.start, end: Math.min(lines.length, h.start + 23), lines: lines.slice(h.start - 1, h.start + 23) };
    } catch { return { type: h.type, path: h.path, title: h.title, start: h.start, end: h.end, lines: [] }; }
  }));
  return { mode: 'search', sources };
}
const api = async (p, o) => {
  if (STATIC) return staticApi(p, o);
  const r = await fetch(p.replace(/^\//, ''), o); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
};
const post = (p, body) => api(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const state = { courses: null, course: null, files: null, player: null, askHistory: [] };
const SKINS = [
  { id: 'studio', name: 'Studio' },
  { id: 'ledger', name: 'Ledger', note: 'Light, framed, for long working sessions' },
  { id: 'theater', name: 'Theater', note: 'Dark, built around the lessons' },
  { id: 'reading', name: 'Reading room', note: 'Light and editorial, one column' },
];
const skin = () => document.documentElement.dataset.skin || 'ledger';
const pal = () => (skin() === 'theater' ? { ...STAGE } : palette());

// ───────────── utilities ─────────────
const fmtDur = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const plural = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function dayPart() { const h = new Date().getHours(); return h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening'; }
const icon = (name) => ({
  play: '<svg viewBox="0 0 24 24" class="ic"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  map: '<svg viewBox="0 0 24 24" class="ic"><path d="M12 3l8 4.5-8 4.5-8-4.5z M4 12l8 4.5 8-4.5 M4 16.5L12 21l8-4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  code: '<svg viewBox="0 0 24 24" class="ic"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  home: '<svg viewBox="0 0 24 24" class="ic"><path d="M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  books: '<svg viewBox="0 0 24 24" class="ic"><path d="M4 5h5v14H4z M10 5h5v14h-5z M16 6l4 1-3 13-4-1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  ask: '<svg viewBox="0 0 24 24" class="ic"><path d="M5 5h14v10H10l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" class="ic"><path d="M19 8a8 8 0 1 0 1 6M19 3v5h-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" class="ic"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ext: '<svg viewBox="0 0 24 24" class="ic"><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24" class="ic"><path d="M8 8h11v11H8z M5 16V5h11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  chev: '<svg viewBox="0 0 24 24" class="ic"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}[name] || '');
const MARK = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4 28 11 16 18 4 11z" class="b-top"/><path d="M4 11v9l12 7V18z" class="b-l"/><path d="M28 11v9l-12 7V18z" class="b-r"/></svg>';

function progress(cid) { return store.get(`progress.${cid}`, {}); }
function setProgress(cid, lid, patch) { const p = progress(cid); p[lid] = { ...(p[lid] || {}), ...patch }; store.set(`progress.${cid}`, p); }
function lessonState(course, l) {
  const p = progress(course.id)[l.id];
  if (p?.done && p.rev && l.revision > p.rev) return { key: 'changed', label: 'Changed since you watched' };
  if (p?.done) return { key: 'done', label: 'Watched' };
  if (p?.at > 2) return { key: 'started', label: 'In progress' };
  if (l.status === 'new') return { key: 'new', label: 'New' };
  if (l.status === 'updated') return { key: 'updated', label: 'Updated' };
  return { key: 'todo', label: '' };
}
const ordered = (c) => c.tracks.flatMap((t) => t.lessons).map((id) => c.lessons.find((l) => l.id === id)).filter(Boolean);
// This learner's season, re-plotted around their constraint (web/season.js).
const seasonOf = (c) => plotSeason(c, progress(c.id), ordered(c));
function nextLesson(course) {
  const p = progress(course.id);
  const all = ordered(course);
  const changed = all.find((l) => p[l.id]?.done && l.revision > (p[l.id]?.rev || 0));
  if (changed) return changed;
  if (course.lessons.some((l) => l.beat)) return seasonOf(course).constraint;
  return all.find((l) => !p[l.id]?.done) || null;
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
  if (STATIC) { const base = course.exported?.repoUrl; const sha = course.analysis?.git?.head; return base && sha ? `${base}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}#L${line || 1}` : null; }
  const pref = store.get('editor', 'vscode');
  const abs = `${course.root}/${path}`;
  if (pref === 'cursor') return `cursor://file${abs}:${line || 1}`;
  if (pref === 'idea') return `idea://open?file=${encodeURIComponent(abs)}&line=${line || 1}`;
  return `vscode://file${abs}:${line || 1}`;
}

// The signature element: a lesson drawn as its scenes, each as wide as its share of the running time.
// Watched scenes are ink, scenes re-rendered in the latest update carry the accent, the rest are track.
function sceneStrip(c, l, { big = false } = {}) {
  const p = progress(c.id)[l.id] || {};
  const scenes = telling(c, l).scenes;
  const total = scenes.reduce((a, s) => a + s.dur, 0) || 1;
  let t = 0;
  const watchedTo = p.done && !(l.revision > (p.rev || 0)) ? total : p.frac != null ? p.frac * total : p.at || 0;
  const cells = scenes.map((s) => {
    const t0 = t; t += s.dur;
    const fresh = (l.revision || 1) > 1 && s.rev === l.revision && l.revision > (p.rev || 0) && (p.done || l.status === 'updated');
    const seen = t <= watchedTo + 0.5;
    return `<i style="flex:${s.dur.toFixed(2)}" class="${fresh ? 'fresh' : seen ? 'seen' : ''}" title="${esc(sceneName(s))} · ${clock(t0)}"></i>`;
  }).join('');
  return `<span class="strip${big ? ' big' : ''}" aria-label="${scenes.length} scenes">${cells}</span>`;
}
const sceneName = (s) => (s.kind === 'code' ? s.data?.symbol || s.title : s.kind === 'episode' ? `Episode ${s.data?.n}` : s.title || s.kind);
const fresh = (c) => {
  const behind = c.head && c.analysis.git?.short && c.head !== c.analysis.git.short;
  return { behind, text: behind ? `Repo at ${c.head}, lessons describe ${c.analysis.git.short}` : `Lessons match ${c.analysis.git?.short || 'the working tree'}` };
};

// How lessons are told: a narrated explainer, or a story with a recurring cast. Both are always built;
// the course sets the default and each viewer can switch.
// Story mode is paused: lessons are told as explainers, whatever an older course.json says.
const STORIES = false;
const styleOf = (c) => (STORIES && c?.storyBible && store.get(`style.${c.id}`, c.style || 'explainer') === 'story' ? 'story' : 'explainer');
function telling(c, l, { repair = false } = {}) {
  let T;
  if (styleOf(c) === 'story' && l.story?.scenes?.length) {
    // the episode number and day follow this learner's season, not the build's order
    const S = c.lessons.some((x) => x.beat) ? seasonOf(c) : null;
    const ep = S?.episodes.find((e) => e.lesson.id === l.id);
    const episode = ep ? { ...l.story.episode, n: ep.n, day: dayOf(ep.n, S.episodes.length) } : l.story.episode;
    const scenes = ep ? l.story.scenes.map((s) => (s.kind === 'episode' ? { ...s, title: `Episode ${episode.n}`, data: { ...s.data, n: episode.n, day: episode.day } } : s)) : l.story.scenes;
    T = { scenes, duration: l.story.duration, story: true, episode, review: l.review?.story };
  } else T = { scenes: l.scenes, duration: l.duration, story: false, review: l.review?.explainer };
  if (repair) { const sc = repairScenes(T.scenes); if (sc.length) T = { ...T, scenes: sc, duration: Math.round(sc.reduce((x, s) => x + s.dur, 0)), repair: true }; }
  return T;
}
function styleToggle(c) {
  if (!STORIES || !c.storyBible) return '';
  const st = styleOf(c);
  return `<div class="seg" role="radiogroup" aria-label="How lessons are told">${[['explainer', 'Explainer'], ['story', 'Story']].map(([id, label]) => `<button role="radio" data-style="${id}" aria-checked="${st === id}">${label}</button>`).join('')}</div>`;
}
function wireStyleToggle(c) {
  $$('.seg [data-style]').forEach((b) => (b.onclick = () => { if (styleOf(c) === b.dataset.style) return; store.set(`style.${c.id}`, b.dataset.style); route(); }));
}
const castOf = (c) => c.storyBible?.cast || null;
function face(p, size = 32) {
  return `<span class="face" style="--c:${esc(p.color)};width:${size}px;height:${size}px" aria-hidden="true"><svg viewBox="0 0 32 32"><circle cx="16" cy="12.5" r="5" /><path d="M7 27a9 8 0 0 1 18 0z"/></svg></span>`;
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
function skinPicker() {
  return `<label class="skin-pick"><span>Look</span><select id="skin-select" aria-label="Interface look">${SKINS.map((s) => `<option value="${s.id}" ${s.id === skin() ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>`;
}
function renderShell(route) {
  const c = state.course;
  const side = $('#side');
  const links = c ? [
    ['course', `#/p/${c.id}`, 'home', 'Lessons'],
    ['map', `#/p/${c.id}/map`, 'map', 'Map'],
    ['code', `#/p/${c.id}/code`, 'code', 'Code'],
  ] : [['home', '#/', 'books', 'Courses']];
  const nav = links.map(([n, h, ic, label]) => `<a href="${h}" class="${route.name === n ? 'on' : ''}">${icon(ic)}<span>${label}</span></a>`).join('');
  let syllabus = '';
  if (c) {
    const p = progress(c.id);
    syllabus = c.tracks.map((t) => `<section class="syl"><h3>${esc(t.title)}</h3><ol>${t.lessons.map((id) => c.lessons.find((l) => l.id === id)).filter(Boolean).map((l) => {
      const s = lessonState(c, l);
      return `<li class="${s.key}${route.lesson === l.id ? ' here' : ''}"><a href="#/p/${c.id}/l/${l.id}"><i class="dot"></i><span>${esc(l.title)}</span>${s.key === 'changed' || s.key === 'updated' || s.key === 'new' ? `<em>${esc(s.key === 'changed' ? 'Changed' : s.label)}</em>` : ''}</a></li>`;
    }).join('')}</ol></section>`).join('');
    void p;
  }
  const done = c ? c.lessons.filter((l) => progress(c.id)[l.id]?.done).length : 0;
  side.innerHTML = `
    <a class="brand" href="#/" aria-label="lore home">${MARK}<span>lore</span></a>
    ${c ? `<a class="scope" href="#/" title="All courses"><span class="scope-k">Course</span><span class="scope-name">${esc(c.name)}</span><span class="scope-sub">${done} of ${c.lessons.length} lessons watched</span><span class="plan"><span style="width:${Math.round((done / c.lessons.length) * 100)}%"></span></span></a>` : ''}
    <nav class="nav">${nav}</nav>
    ${syllabus ? `<div class="syllabus">${syllabus}</div>` : ''}
    <div class="side-foot">${skinPicker()}</div>`;
  $('#bar-nav').innerHTML = (c ? links : []).map(([n, h, , label]) => `<a href="${h}" class="${route.name === n ? 'on' : ''}">${label}</a>`).join('');
  $('#bar-skin').innerHTML = skinPicker();
  if (skin() === 'studio') {
    $('.bar-brand').innerHTML = '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M8 3h23l-5 7H3zm0 10h23l-5 7H3zm0 10h23l-5 7H3z"/></svg>lore';
    $('#bar-nav').innerHTML = nav;
    if (route.name === 'lesson') $('#bar-nav a')?.classList.add('on');
    $('#crumb').innerHTML = c ? `<a href="#/p/${c.id}">${esc(c.name)}</a>` : '';
  }
  if (skin() !== 'studio') $('#crumb').innerHTML = c ? `<a href="#/">Courses</a><span class="sep">/</span><a href="#/p/${c.id}">${esc(c.name)}</a>${route.name === 'lesson' ? `<span class="sep">/</span><span>${esc(c.lessons.find((l) => l.id === route.lesson)?.title || '')}</span>` : route.name === 'map' ? '<span class="sep">/</span><span>Map</span>' : route.name === 'code' ? '<span class="sep">/</span><span>Code</span>' : ''}` : '<span>Courses</span>';
  $$('#skin-select').forEach((s) => (s.onchange = () => setSkin(s.value)));
}
function setSkin(id) {
  document.documentElement.dataset.skin = id;
  try { localStorage.setItem('lore.skin', id); } catch {}
  route();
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
  document.body.classList.remove('nav-open');
  try {
    if (r.id) await loadCourse(r.id);
    else state.course = null;
    document.body.dataset.route = r.name;
    renderShell(r);
    document.title = state.course ? `${state.course.name} · lore` : 'lore';
    if (r.name === 'home') await viewHome();
    else if (r.name === 'course') viewCourse();
    else if (r.name === 'lesson') viewLesson(r.lesson, r.q);
    else if (r.name === 'map') viewMap(r.q);
    else if (r.name === 'code') await viewCode(r.q);
    view.focus({ preventScroll: true });
    if (!r.q.get('line')) window.scrollTo(0, 0);
  } catch (e) {
    view.innerHTML = `<div class="page"><div class="empty-block"><h1>That page didn't load</h1><p>${esc(e.message)}</p><p><a class="btn" href="#/">Back to courses</a></p></div></div>`;
  }
}

// ───────────── home ─────────────
async function viewHome() {
  // an exported site holds one course: its home is that course
  if (STATIC?.course) { location.replace(`#/p/${STATIC.course}`); return; }
  const list = await loadCourses();
  if (!list.length) {
    view.innerHTML = `<div class="page home"><header class="title-row"><div><h1>Courses</h1><p class="finding">No courses on this machine yet.</p></div></header>
      <section class="panel first-run"><h2>Make your first course</h2><p>Open a terminal in any repository and run <code>lore</code>. It reads the code, proposes a course you can direct in plain words, and the lessons appear here.</p>
      <pre class="cmd"><span>$</span> git clone https://github.com/honojs/hono &amp;&amp; cd hono
<span>$</span> lore</pre></section></div>`;
    return;
  }
  const behind = list.filter((c) => c.head && c.git?.short && c.head !== c.git.short);
  const watching = list.filter((c) => Object.values(progress(c.id)).some((x) => x.done || x.at > 2));
  const finding = behind.length ? `${plural(behind.length, 'course')} ${behind.length === 1 ? 'has' : 'have'} new commits since ${behind.length === 1 ? 'its' : 'their'} lessons were made.` : `All ${plural(list.length, 'course')} match their code.`;
  const h1 = skin() === 'reading' ? `${dayPart()}. ${watching.length ? `Pick up ${esc(watching[0].name)} where you left off.` : 'What will you learn today?'}` : 'Courses';
  const cont = [];
  for (const w of watching.slice(0, 2)) {
    try { const full = await api(`/api/projects/${w.id}`); const nx = nextLesson(full); if (nx) cont.push({ c: full, l: nx, s: lessonState(full, nx) }); } catch {}
  }
  view.innerHTML = `<div class="page home">
    <header class="title-row"><div><h1 class="${skin() === 'reading' ? 'greet' : ''}">${h1}</h1><p class="finding">${esc(finding)}</p></div>
      <div class="title-actions"><span class="stamp">${plural(list.length, 'course')} on this machine</span></div></header>
    ${cont.length ? `<section class="continue-row">${cont.map(({ c, l, s: st }) => `<a class="panel cont" href="#/p/${c.id}/l/${l.id}"><span class="cont-media">${thumbFor(l, c)}</span><span class="cont-body"><span class="un-k">${esc(c.name)} · ${st.key === 'changed' ? 'changed since you watched' : 'up next'}</span><span class="cont-title">${esc(l.title)}</span>${sceneStrip(c, l)}<span class="un-meta"><span>${fmtDur(telling(c, l).duration)}</span><span>${plural(telling(c, l).scenes.length, 'scene')}</span></span></span><span class="btn primary">${icon('play')}${st.key === 'changed' ? 'Watch what changed' : 'Continue'}</span></a>`).join('')}</section>` : ''}
    <section class="panel course-table" aria-label="Courses">
      <div class="ct-head"><span>Course</span><span>Languages</span><span class="num">Lessons</span><span>Progress</span><span>Freshness</span></div>
      <ol>${list.map((c) => {
        const p = progress(c.id);
        const done = Object.values(p).filter((x) => x.done).length;
        const isBehind = c.head && c.git?.short && c.head !== c.git.short;
        return `<li><a class="ct-row" href="#/p/${c.id}">
          <span class="ct-name"><span class="mono-mark" aria-hidden="true">${esc(c.name.slice(0, 1).toUpperCase())}</span><span><b>${esc(c.name)}</b><small>${esc((c.description || '').slice(0, 90))}${(c.description || '').length > 90 ? '…' : ''}</small></span></span>
          <span class="ct-langs">${c.languages.slice(0, 3).map((l) => `<span>${esc(l.lang)}<small> ${Math.round(l.share * 100)}%</small></span>`).join('')}</span>
          <span class="ct-num num">${c.lessons}<small>${c.minutes} min</small></span>
          <span class="ct-prog"><span class="plan"><span style="width:${Math.round((done / Math.max(1, c.lessons)) * 100)}%"></span></span><small>${done ? `${done} of ${c.lessons} watched` : 'Not started'}</small></span>
          <span class="ct-fresh ${isBehind ? 'behind' : ''}">${isBehind ? `<span class="pill warn">New commits</span>` : `<span class="muted">Matches <code>${esc(c.git?.short || 'tree')}</code></span>`}<small>${ago(c.updatedAt)}</small></span>
        </a></li>`;
      }).join('')}</ol>
    </section>
    <section class="add-row"><div><h2>Add a repository</h2><p class="muted">Run lore inside any repo. Your lead can direct the curriculum in plain words before it builds.</p></div><pre class="cmd"><span>$</span> cd path/to/repo &amp;&amp; lore</pre></section>
  </div>`;
}

// ───────────── course ─────────────
const voiceName = (v) => (!v || v.engine === 'none' ? 'captions only' : `studio voice (${esc(v.voice || 'af_heart')})`);
const CLOUD_NAMES = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini', openrouter: 'OpenRouter', custom: 'API' };
function writerName(cfg) {
  if (!cfg?.model || cfg.provider === 'none') return 'Built-in writer';
  return CLOUD_NAMES[cfg.provider] ? `${esc(cfg.model)} <span class="muted">via ${esc(String(cfg.name || CLOUD_NAMES[cfg.provider]).replace(/ API$/, ''))} API</span>` : `${esc(cfg.model)} <span class="muted">on this machine</span>`;
}
function dirLine(c) {
  const d = c.curriculum?.direction || {};
  return [d.audience && `For ${d.audience}`, d.focus && `focused on ${d.focus}`, d.tone && `tone: ${d.tone}`].filter(Boolean).join(', ');
}
function thumbFor(lesson, course) {
  const T = telling(course, lesson);
  const sc = T.story ? T.scenes[0] : lesson.scenes.find((s) => s.kind === 'machine') || lesson.scenes.find((s) => s.kind === 'figure') || lesson.scenes.find((s) => s.kind === 'code') || lesson.scenes[0];
  if (!sc) return '';
  if (T.story) { try { return stillFrame(sc, course, 3).replace('class="still"', 'class="still thumb fill" preserveAspectRatio="xMidYMid slice"'); } catch { return ''; } }
  if (sc.kind === 'machine') { try { return stillFrame(sc, course, sc.dur * 0.72).replace('class="still paper"', 'class="still paper thumb"'); } catch { return ''; } }
  try { return stillFrame(sc, course, sc.kind === 'figure' ? 6 : Math.min(sc.dur * 0.6, 5)).replace('class="still"', 'class="still thumb" preserveAspectRatio="xMidYMid slice"'); } catch { return ''; }
}
function viewCourse() {
  const c = state.course, a = c.analysis, p = progress(c.id);
  const lessons = ordered(c);
  const done = lessons.filter(l => p[l.id]?.done).length;
  const next = lessons.find(l => lessonState(c,l).key === 'changed') ||
    lessons.find(l => !p[l.id]?.done && p[l.id]?.at > 2) || lessons.find(l => !p[l.id]?.done) || lessons[0];
  if (!next) {
    view.innerHTML = '<div class="page">No lessons selected. Run <code>lore plan</code> to choose what to include.</div>';
    return;
  }
  const base = '#/p/' + c.id;
  const route = next.scenes[0].data?.route;
  const resume = lessonState(c,next).key === 'started';
  const label = resume ? 'Resume' : done === lessons.length ? 'Replay' : done ? 'Continue' : 'Start lesson';
  const percent = Math.round(100*done/lessons.length);
  const tabs = [{title:'All lessons',id:''},...c.tracks];
  const links = route || next.scenes.filter(s=>s.source || s.kind==='code').map(s=>{
    const d=s.source||s.data;
    return {name:s.title,file:d.file,line:d.focus||d.start};
  }).filter((s,i,all)=>all.findIndex(x=>x.file===s.file&&x.line===s.line)===i);
  view.innerHTML = `<div class="page studio">
    <div class="repo-heading"><h1>${esc(c.name)}</h1>
      <span>${esc(a.languages[0]?.lang)} <i>·</i> ${plural(a.totals.codeFiles,'file')} <i>·</i> ${esc(a.git?.short || 'local')}</span>
      ${labLink(c)}
      ${STATIC?'':`<button class="btn" id="refresh">${icon('refresh')}${fresh(c).behind?'Update lessons':'Check for changes'}</button>`}
    </div>
    <p class="refresh-log" id="refresh-log" aria-live="polite"></p>
    <section class="feature">
      <canvas width="1440" height="800" aria-hidden="true"></canvas>
      <div><div class="overline"><b></b>${resume?'CONTINUE WATCHING':done?'UP NEXT':'START HERE'} &nbsp; / &nbsp; LESSON ${String(lessons.indexOf(next)+1).padStart(2,'0')}</div>
        <h2>${esc(next.title)}</h2>
        <p>${esc(next.summary)}</p>
        <div class="launch"><a class="btn primary" href="${base}/l/${next.id}?play=1${resume?'&t='+Math.floor(p[next.id].at):''}">${icon('play')}${label}</a>
          <span>${clock(next.duration)} &nbsp; · &nbsp; ${plural(next.scenes.length,'scene')}</span></div>
      </div>
    </section>
    <div class="workbench">
      <section class="library">
        <div class="lib-title"><h2>Lessons</h2><span>${lessons.length} lessons &nbsp; · &nbsp; ${fmtDur(lessons.reduce((sum,l)=>sum+l.duration,0))}</span></div>
        <div class="filters">${tabs.map((t,i)=>`<button data-filter="${esc(t.id)}" aria-pressed="${i===0}">${esc(t.title)}</button>`).join('')}</div>
        ${lessons.map((l,i)=>{
          const st=lessonState(c,l), trace=l.scenes[0].data?.route;
          const t=trace ? trace.map(n=>n.name).join(' → ') : l.summary;
          const color=['#bef48a','#8ddbee','#baabff','#ffbb8f'][i%4];
          return `<a class="episode" data-track="${esc(l.track)}" href="${base}/l/${l.id}${st.key==='started'?'?t='+Math.floor(p[l.id].at):''}">
            <small>${st.key==='done'?icon('check'):String(i+1).padStart(2,'0')}</small>
            <svg class="wave" viewBox="0 0 108 60" fill="none" style="color:${color}" aria-hidden="true">
              ${Array.from({length:18},(_,j)=>`<path d="M -4 ${12+j*2} Q ${20+i%5*9} ${-38+4*j} 54 ${30+Math.sin(i+j/7)*18} T 112 ${8+j*2}" stroke="currentColor" opacity="${.3+j*.035}"/>`).join('')}
            </svg>
            <div><strong>${esc(l.title)}</strong><span>${st.key==='updated'||st.key==='changed'?'Updated · ':st.key==='started'?'In progress · ':''}${esc(t)}</span></div>
            <time>${clock(l.duration)}</time>${icon('chev')}
          </a>`;
        }).join('')}
      </section>
      <aside class="bench">
        <section><div class="lib-title"><h2>Your progress</h2><strong>${percent}%</strong></div>
          <div class="segments">${lessons.map(l=>`<a href="${base}/l/${l.id}" aria-label="${esc(l.title)}" title="${esc(l.title)}"><b style="width:${100*(p[l.id]?.frac||0)}%"></b></a>`).join('')}</div>
          <span>${done} of ${lessons.length} completed</span>
        </section>
        ${links.length?`<section><h2>${route?'Call path':'Lesson files'}</h2><p>${route?'Jump to a definition in this lesson.':'Open the source for this lesson.'}</p>
          ${links.slice(0,6).map(n=>`<a class="jump" href="${base}/code?path=${encodeURIComponent(n.file)}&line=${n.line}"><i></i><div>${esc(n.name)}<span>${esc(n.file)}:${n.line}</span></div>${icon('ext')}</a>`).join('')}</section>`:''}
        ${a.setup.length?`<section class="setup"><h2>Quick start</h2><ol>${a.setup.slice(0,4).map(s=>`<li><span>${esc(s.label)}</span><button class="cmd-copy copy" title="Copy"><code>${esc(s.cmd.split('\n')[0])}</code>${icon('copy')}</button></li>`).join('')}</ol></section>`:''}
        <section><h2>Course details</h2><p>${writerName(c.config)} · ${voiceName(c.config?.voice)}</p>
        ${STATIC?'':'<button class="btn" id="writer-open">Change writer</button>'}
        <p>Updated ${ago(c.updatedAt)}</p>
        ${c.history.slice(0,3).map(h=>`<p>${esc(h.commit)} ${esc(h.subject || (h.initial?'Course created':'Course updated'))}</p>`).join('')}</section>
      </aside>
    </div>
  </div>`;
  if (skin() === 'studio') $('.bench section:last-child').append($('#bar-skin .skin-pick'));
  const canvas = $('.feature canvas'), ctx = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function paint(time) {
    if (!canvas.isConnected) return;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,1440,800);
    ctx.setTransform(1.37,0,0,1.37,739,402);
    circuit(ctx,time/1000);
    if (!motion.matches) requestAnimationFrame(paint);
  }
  paint(0);
  const buttons=$$('.filters button');
  for(const b of buttons) b.onclick=()=>{
    buttons.forEach(x=>x.setAttribute('aria-pressed',x===b));
    for(const row of $$('.episode')) row.hidden=!!b.dataset.filter && row.dataset.track!==b.dataset.filter;
  };
  if ($('#refresh')) $('#refresh').onclick = () => refresh();
  if ($('#writer-open')) $('#writer-open').onclick = () => openWriter();
  $$('.copy').forEach(el => el.onclick = async () => {
    try { await navigator.clipboard.writeText(el.textContent.trim()); toast('Copied'); }
    catch { toast('Clipboard unavailable. Select the command to copy it.'); }
  });
}

function refresh(full = false) {
  const btn = $('#refresh');
  const log = $('#refresh-log');
  if (btn) btn.disabled = true;
  const say = (s) => { if (log) log.textContent = s; };
  say('Reading the code…');
  const es = new EventSource(`api/projects/${state.course.id}/refresh${full ? '?full=1' : ''}`);
  es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (e.type === 'phase') say({ analyze: 'Reading the code…', plan: 'Comparing scenes with the last version…', imagine: 'Imagining machines…', beats: 'Checking the beat sheet…', enrich: `Rewriting changed scenes with ${e.model}…`, voice: 'Checking voice-over…', write: 'Saving…' }[e.phase] || '');
    if (e.type === 'enrich') say(`Writing ${e.title} (${plural(e.scenes, 'scene')}, ${e.i} of ${e.n})`);
    if (e.type === 'enriched' && !e.ok) say(`The model failed on a lesson: ${e.error}`);
    if (e.type === 'voice') say(`Recording voice-over: ${e.title}`);
    if (e.type === 'error') { say(e.message); es.close(); if (btn) btn.disabled = false; }
    if (e.type === 'done') {
      es.close();
      const st = e.status;
      const n = st.updated.length + st.added.length + st.removed.length;
      if (e.status.enrichErrors) toast(`The model failed on ${plural(e.status.enrichErrors, 'lesson')}; those kept the built-in narration.`);
      await loadCourse(state.course.id, true);
      toast(n ? `${plural(n, 'lesson')} updated · ${st.scenes.rewritten} of ${st.scenes.total} scenes re-rendered` : 'Everything is already up to date');
      route();
    }
  };
  es.onerror = () => { es.close(); say('Lost connection to lore. Is it still running?'); if (btn) btn.disabled = false; };
}

// ───────────── who writes the lessons ─────────────
const OLLAMA_STEPS = `<ol class="wr-steps"><li>Install Ollama from <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a> and open it.</li><li>In a terminal: <code>ollama pull qwen2.5-coder:7b</code> (about 4.7 GB).</li><li>Come back here and press <b>Check again</b>.</li></ol>`;
async function openWriter() {
  const c = state.course;
  const dlg = $('#writer');
  const list = $('#wr-list'), detail = $('#wr-detail'), note = $('#wr-note'), apply = $('#wr-apply');
  let data = null, sel = null, model = null;
  const cur = c.config || {};
  const say = (t, bad) => { note.textContent = t || ''; note.classList.toggle('bad', !!bad); };
  const load = async () => {
    list.innerHTML = '<p class="muted">Looking for models…</p>';
    data = await api('/api/writers');
    if (!sel) { sel = cur.model && cur.provider !== 'none' ? cur.provider : 'none'; model = cur.model || null; }
    draw();
  };
  const prov = (id) => (id === 'none' ? { id: 'none', name: 'Built-in writer', kind: 'none', connected: true, models: [] } : data.providers.find((p) => p.id === id) || data.providers.find((p) => p.name === cur.name));
  const draw = () => {
    const rows = [{ id: 'none', name: 'Built-in writer', kind: 'none', connected: true }, ...data.providers];
    list.innerHTML = rows.map((p) => {
      const status = p.kind === 'none' ? 'No model, fastest' : p.kind === 'local' ? (p.connected ? `On this machine · ${plural(p.models.length, 'model')}` : 'Not running') : p.connected ? `Connected · ${esc(p.keyMask || '')}` : p.error ? 'Key not accepted' : 'Not connected';
      return `<button type="button" role="radio" aria-checked="${p.id === sel}" data-id="${esc(p.id)}" data-name="${esc(p.name)}" class="wr-row"><span class="wr-name">${esc(p.name)}</span><span class="wr-status ${p.connected ? 'on' : ''}">${status}</span></button>`;
    }).join('');
    $$('.wr-row', list).forEach((b) => (b.onclick = () => { sel = b.dataset.id; const p = prov(sel); model = p?.models?.[0] || null; if (sel === cur.provider && cur.model) model = cur.model; say(''); draw(); }));
    const p = prov(sel);
    apply.disabled = !(sel === 'none' || (p?.connected && model));
    apply.textContent = sel === 'none' ? 'Use the built-in writer' : 'Rewrite lessons';
    if (!p) { detail.innerHTML = ''; return; }
    if (p.kind === 'none') { detail.innerHTML = `<h3>Built-in writer</h3><p>Narration is assembled from the code itself: names, doc comments and call sites, plus lore's written teaching notes. Accurate and private, but plainer. Ask the code shows matching code instead of written answers.</p>`; return; }
    if (p.kind === 'local' && !p.connected) { detail.innerHTML = `<h3>Ollama</h3><p>Free, and nothing leaves this machine. A 7B coding model needs about 8 GB of memory.</p>${OLLAMA_STEPS}<button type="button" class="btn" id="wr-recheck">Check again</button>`; $('#wr-recheck').onclick = load; return; }
    const modelSel = p.models.length ? `<label class="wr-field"><span>Model</span><select id="wr-model">${p.models.slice(0, 40).map((m, i) => `<option value="${esc(m)}" ${m === model ? 'selected' : ''}>${esc(m)}${i === 0 ? ' (recommended)' : ''}</option>`).join('')}</select></label>` : '';
    if (p.kind === 'local') {
      detail.innerHTML = `<h3>${esc(p.name)}</h3><p>Runs on this machine. Nothing is sent anywhere.</p>${modelSel}`;
    } else if (p.connected) {
      detail.innerHTML = `<h3>${esc(p.name)}</h3><p class="muted">Key from ${esc(p.keySource || 'this machine')}.${p.fromEnv ? '' : ' <button type="button" class="link" id="wr-disc">Remove key</button>'}</p>${modelSel}<p class="wr-privacy">Writing and updating lessons sends ${esc(p.name)} the code excerpts each lesson shows and its draft narration. Ask the code sends your question and the matching excerpts. Watching lessons sends nothing.</p>`;
      $('#wr-disc')?.addEventListener('click', async () => { await post('/api/writers/disconnect', { provider: p.id }); toast(`Removed the ${p.name} key`); await load(); });
    } else {
      detail.innerHTML = `<h3>${esc(p.name)}</h3>${p.error ? `<p class="bad">${esc(p.error)}</p>` : ''}
        ${p.needsBase ? `<label class="wr-field"><span>Base URL</span><input id="wr-base" type="url" placeholder="https://api.groq.com/openai/v1" value="${esc(p.base || '')}" autocomplete="off"></label>` : ''}
        <label class="wr-field"><span>API key</span><input id="wr-key" type="password" placeholder="${esc(p.keyHint || '')}" autocomplete="off" spellcheck="false"></label>
        <p class="muted small">${p.keyUrl ? `Get one at <a href="${esc(p.keyUrl)}" target="_blank" rel="noopener">${esc(p.keyUrl.replace(/^https:\/\//, ''))}</a>. ` : ''}The key is saved on this machine only (in your Keychain on a Mac), never in a course or a repo.</p>
        <button type="button" class="btn" id="wr-connect">Connect</button>
        <p class="wr-privacy">Writing and updating lessons sends ${esc(p.name)} the code excerpts each lesson shows. Watching lessons sends nothing.</p>`;
      $('#wr-connect').onclick = async () => {
        const btn = $('#wr-connect'); btn.disabled = true; say(`Checking the key with ${p.name}…`);
        try { const r = await post('/api/writers/connect', { provider: p.id, key: $('#wr-key').value, base: $('#wr-base')?.value }); say(`Connected. Saved to ${r.savedTo || 'this machine'}.`); model = r.models[0]; await load(); }
        catch (e) { say(e.message, true); btn.disabled = false; }
      };
      $('#wr-key').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#wr-connect').click(); } };
    }
    $('#wr-model')?.addEventListener('change', (e) => { model = e.target.value; });
  };
  apply.onclick = async (e) => {
    e.preventDefault();
    const p = prov(sel);
    try {
      await post(`/api/projects/${c.id}/writer`, sel === 'none' ? { provider: 'none' } : { provider: p.id, model, base: p.base, name: p.name });
      dlg.close();
      await loadCourse(c.id, true);
      route();
      setTimeout(() => refresh(), 200);
    } catch (err) { say(err.message, true); }
  };
  say('');
  dlg.showModal();
  try { await load(); } catch (e) { list.innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}

// ───────────── lesson ─────────────
const MOVE_LABEL = { motivate: 'Motivate', predict: 'Predict', contrast: 'Contrast', mechanism: 'Mechanism', evidence: 'Evidence', consequence: 'Consequence', check: 'Check' };
function teachingPanel(c, l, T) {
  const r = T.review;
  if (!r) return '<p class="muted">This lesson was made before the teaching engine. Run <code>lore update</code> to rebuild it.</p>';
  let t = 0;
  const moves = T.scenes.map((s, i) => { const t0 = t; t += s.dur; return `<li class="mv-${esc(s.move || 'mechanism')}"><button data-i="${i}" title="${esc(sceneName(s))}"><span class="num">${clock(t0)}</span>${esc(MOVE_LABEL[s.move] || s.move || '')}</button></li>`; }).join('');
  const target = r.classroom.learners.find((x) => x.id === r.classroom.target);
  const lostLine = (x) => `<li><button class="tl-t num" data-i="${x.i}">${clock(x.t)}</button>${esc(x.note)}</li>`;
  return `<p class="tp-lead">Every scene does one teaching job. ${r.rules.every((x) => x.ok) ? 'This telling passes all the teaching rules.' : `${plural(r.rules.filter((x) => !x.ok).length, 'rule')} not met.`}</p>
    <ol class="moves" aria-label="Teaching moves">${moves}</ol>
    <h3>Rules</h3><ul class="rules">${r.rules.map((x) => `<li class="${x.ok ? 'ok' : 'miss'}"><span class="mk" aria-hidden="true">${x.ok ? icon('check') : '!'}</span><span>${esc(x.text)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span></li>`).join('')}</ul>
    <h3>Simulated classroom</h3><p class="muted small">Three learners watch the lesson scene by scene and note where they would get lost. It is a check on wording and order, run on this machine.</p>
    <ul class="learners">${r.classroom.learners.map((x) => `<li class="${x.id === r.classroom.target ? 'target' : ''}"><div class="ln-top"><b>${esc(x.name)}</b>${x.id === r.classroom.target ? '<span class="pill neutral">audience</span>' : ''}<span class="num">${x.lost.length ? plural(x.lost.length, 'snag') : 'Followed it all'}</span></div><small class="muted">${esc(x.about)}</small>${x.lost.length ? `<ul class="lost">${x.lost.map(lostLine).join('')}</ul>` : ''}</li>`).join('')}</ul>
    ${l.beat ? beatSection(c, l) : ''}
    ${STORIES && l.story?.tableRead ? tableReadSection(l.story.tableRead) : ''}
    ${l.machine ? machineSection(l.machine, T) : ''}
    ${r.fixes?.length ? `<h3>Fixed automatically</h3><ul class="fixes">${r.fixes.map((f) => `<li>${esc(f.note)}</li>`).join('')}</ul>` : ''}
    ${target ? '' : ''}`;
}
// The table read: the story's lines checked against the writers' guide before they were recorded.
const READ_RULE = { signposting: 'Announces instead of saying', sycophantic: 'Sounds like a chatbot', 'AI vocabulary': 'Sounds generated', filler: 'Filler', 'breaks the fourth wall': 'Breaks the fourth wall', 'template stiffness': 'Stiff', 'code comment leaked into speech': 'Code comment read aloud', monologue: 'Monologue', lecture: 'Lecture', stiff: 'No contractions', repeat: 'Said before this season', 'tells-first': 'Tells before asking' };
function tableReadSection(r) {
  return `<h3>Table read</h3><p class="muted small">The story's ${r.lines} lines, read against the writers' guide: she thinks in short lines, she wonders before she explains, nothing is said twice in a season, and no phrase sounds generated.</p>
    ${r.total ? `<ul class="rules">${r.notes.map((n) => `<li class="miss"><span class="mk" aria-hidden="true">!</span><span><b>${esc(READ_RULE[n.rule] || n.rule)}.</b> “${esc(n.text)}”</span></li>`).join('')}</ul>${r.total > r.notes.length ? `<p class="muted small">And ${r.total - r.notes.length} more.</p>` : ''}` : `<ul class="rules"><li class="ok"><span class="mk" aria-hidden="true">${icon('check')}</span><span>Every line passed.</span></li></ul>`}`;
}

// The beat: this lesson seen from every side at once, and whether the sides agree.
const RULE_NAME = { idea: 'Idea', crisis: 'Crisis', 'machine-in-world': 'Machine in the world', 'proof-tests-idea': 'Check needs the idea', 'proof-diagnoses': 'Wrong answer says why', 'repair-ready': 'Repair scene', 'needs-first': 'Order', 'proof-present': 'Check' };
function beatSection(c, l) {
  const b = l.beat;
  const name = (id) => c.lessons.find((x) => x.id === id)?.title || id;
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  return `<h3>The beat</h3><p class="muted small">Curriculum, story, world and check, written as one row. The critic only passes it when they agree.</p>
    <dl class="beat">
      ${row('Idea', esc(b.idea))}
      ${row('Wrong idea', b.misconception ? esc(b.misconception) : '')}
      ${row('Crisis', esc(b.crisis))}
      ${row('Mentor asks', b.asks ? esc(b.asks) : '')}
      ${row('Where', b.set ? `${esc(b.set)}${b.machine ? `, ${esc(b.machine.object.charAt(0).toLowerCase() + b.machine.object.slice(1))}` : ''}` : '')}
      ${row('Proof', b.proof ? `${esc(b.proof.q)}<small>Right: ${esc(b.proof.right)}${b.proof.wrong ? `<br>The common guess: ${esc(b.proof.wrong)}` : ''}</small>` : '')}
      ${row('Needs', b.needs.length ? b.needs.map((n) => `<a href="#/p/${c.id}/l/${n}">${esc(name(n))}</a>`).join(', ') : '')}
    </dl>
    <ul class="rules">${b.rules.map((x) => `<li class="${x.ok ? 'ok' : 'miss'}"><span class="mk" aria-hidden="true">${x.ok ? icon('check') : '!'}</span><span><b>${esc(RULE_NAME[x.rule] || x.rule)}.</b> ${esc(x.note)}</span></li>`).join('')}</ul>
    ${b.fixes?.length ? `<p class="muted small">Fixed by the critic: ${esc(b.fixes.join(' '))}</p>` : ''}`;
}

// The machine the lesson was drawn as: what object it is, and which part stands for which idea.
function machineSection(m, T) {
  const i = T.scenes.findIndex((s) => s.kind === 'machine');
  return `<h3>The machine</h3><p class="tp-machine">${esc(m.object)}.${i >= 0 ? ` <button class="linkish" data-i="${i}">Watch it</button>` : ''}</p>
    <p class="muted small">${esc(m.moves || '')}</p>
    <table class="mapping"><thead><tr><th>In the code</th><th>In the machine</th></tr></thead><tbody>${(m.mapping || []).map((x) => `<tr><td>${esc(x.idea)}</td><td>${esc(x.part)}</td></tr>`).join('')}</tbody></table>
    <p class="muted small">${m.by === 'lore' ? 'A machine lore already knows, filled in with names from this code.' : `Imagined by ${esc(m.by || 'the writer')}, then checked by the critic.`}</p>`;
}
function transcriptHTML(c, T) {
  // one person thinking: her name once is enough, not on every line
  const solo = T.scenes.every((s) => !s.lines || s.lines.every((ln) => ln.who === 'hero'));
  const cast = castOf(c);
  let time=0;
  const stamps=T.scenes.map(s=>{const stamp=clock(time);time+=s.dur;return stamp;});
  return T.scenes.map((s, i) => `<div data-i="${i}" class="tr"><button class="tr-t" data-i="${i}"><time>${stamps[i]}</time>${esc(sceneName(s))}</button>${s.lines && cast ? s.lines.map((ln) => solo ? `<p class="tr-line">${esc(ln.text)}</p>` : `<p class="tr-line"><b style="--c:${esc(cast[ln.who]?.color || '#888')}">${esc(cast[ln.who]?.name || ln.who)}</b> ${esc(ln.text)}</p>`).join('') : `<p>${esc(s.narration)}</p>`}</div>`).join('');
}

function labLink(c,film=c.lab?.directed?'guided-'+c.lab.directed.lessons[0].id:'likes'){
  const url=location.protocol==='file:' ? window.LORE_LAB : 'studio.html?project='+encodeURIComponent(c.id)+(STATIC?'&static=1':'');
  if(!url)return '';
  return `<a class="btn" href="${esc(url)}#${film}" target="_blank" rel="noopener">Visual lab</a>`;
}

function agentNotes(lesson, scenes) {
  const refs=[...new Set(scenes.filter(s=>s.source).map(({source:d})=>d.file+':'+(d.focus||d.start)))];
  const context=refs.length?'Start by checking '+refs.slice(0,5).join(', ')+'. Confirm which pieces matter. ':'Find an example related to this idea in my project, if one exists. ';
  const model=scenes[0]?.data?.model;
  const brief=model?.type==='directed'?agentRequest(model):'I want to understand “'+lesson.title+'”. '+context+'Explain a real example in everyday language. Show what changes, what should stay the same and how I could check the result. Wait for me before editing.';
  return `<div class="path-notes"><h3>Ask your coding agent</h3><p>Edit this question and take it to your agent.</p><textarea id="request-text" aria-label="Agent request" rows="9">${esc(brief)}</textarea><button id="copy-request" class="btn">Copy request</button>
    ${scenes.map((s,i)=>s.source?`<div><button class="btn" data-i="${i}">${icon('play')}${esc(s.title)}</button><span>${esc(s.source.file)}</span></div>`:'').join('')}</div>`;
}

function pathNotes(c, scenes) {
  return `<div class="path-notes"><h3>Verify this path</h3>
    <p>Lore matched call sites to definitions in the source. Branches and callbacks can change which calls run.</p>
    <p>Set a breakpoint on each line below, run your own input and compare the call stack.</p>
    ${scenes.map(({kind,data:d},i) => kind !== 'code' ? '' : `<div><button class="btn" data-i="${i}">${icon('play')}${esc(d.symbol)}</button>
    <a href="#/p/${c.id}/code?path=${encodeURIComponent(d.file)}&line=${d.focus}">${esc(d.file)}:${d.focus}</a></div>`).join('')}</div>`;
}

function viewLesson(lid, q) {
  const c = state.course;
  const l = c.lessons.find((x) => x.id === lid);
  if (!l) { view.innerHTML = `<div class="page"><div class="empty-block"><h1>This lesson is gone</h1><p>The code it covered was removed or reorganized.</p><a class="btn" href="#/p/${c.id}">Back to the course</a></div></div>`; return; }
  const repairing = q.get('repair') === '1';
  const T = telling(c, l, { repair: repairing });
  const scenes = T.scenes;
  const track = c.tracks.find((t) => t.id === l.track);
  const order = ordered(c);
  const idx = order.indexOf(l);

  const next = order[idx + 1];
  const st = l.beat ? standing(l, progress(c.id)[l.id]) : null;
  const prev = progress(c.id)[l.id];
  const changedSince = prev?.done && prev.rev && l.revision > prev.rev;
  const sourceAt = i => scenes[i]?.source || (scenes[i]?.kind === 'code' ? scenes[i].data : null);
  const hasCode = scenes.some((s,i) => sourceAt(i));
  let tStart = 0;
  view.innerHTML = `<div class="page lesson">
    <header class="title-row">
      <div><p class="where"><a href="#/p/${c.id}">${esc(c.name)}</a> &nbsp; / &nbsp; ${esc(track?.title || '')} &nbsp; / &nbsp; Lesson ${idx+1} of ${order.length}</p><h1>${esc(l.title)}</h1></div>
      <div class="title-actions">${styleToggle(c)}${l.id.startsWith('guided-')||l.track==='lab'||l.id==='overview'||l.id==='impact'?labLink(c,l.id==='impact'?'ripple':l.id.replace(/^lab-/,'')):''}<span class="stamp">${fmtDur(T.duration)} · ${plural(scenes.length, 'scene')}</span>${next ? `<a class="btn" href="#/p/${c.id}/l/${next.id}">Next lesson ${icon('chev')}</a>` : ''}</div>
    </header>
    ${repairing ? `<div class="notice repair"><b>Review.</b> ${esc(st?.picked ? `You picked "${st.picked}". ` : '')}${plural(scenes.length, 'scene')}: revisit the evidence and try the check again. <a href="#/p/${c.id}/l/${l.id}">Watch the whole lesson</a></div>` : st?.key === 'repair' ? `<div class="notice repair"><b>Try again.</b> You picked "${esc(st.picked)}"${st.misconception ? ', the most common first guess' : ''}. <a href="#/p/${c.id}/l/${l.id}?repair=1">Review scenes</a> (${fmtDur(repairScenes(telling(c, l).scenes).reduce((x, s2) => x + s2.dur, 0))})</div>` : ''}
    ${l.change && (changedSince || l.status === 'updated') ? `<div class="notice"><b>${changedSince ? 'Changed since you watched.' : 'Updated.'}</b> ${esc(l.change.text)}${l.change.scenes ? `. ${l.change.scenes.changed} of ${l.change.scenes.total} scenes were re-rendered; they're marked below the player` : ''}${l.change.commit ? ` <code>${esc(l.change.commit)}</code>` : ''}</div>` : ''}
    <div class="lesson-grid">
      <div class="lesson-main">
        <div class="player" id="player"></div>
        <div id="now-source"></div>
        <ol class="chapters">${scenes.map((s, i) => { const t0 = tStart; tStart += s.dur; const fr = (l.revision || 1) > 1 && s.rev === l.revision; return `<li style="flex:${Math.max(s.dur, 6).toFixed(1)}" class="${fr ? 'fresh' : ''}"><button data-i="${i}"${fr ? ' title="Re-rendered in the latest update"' : ''}><span class="ch-t num">${clock(t0)}</span><span class="ch-n">${esc(sceneName(s))}</span></button></li>`; }).join('')}</ol>
      </div>
      <aside class="lesson-side panel">
        <div class="tabs" role="tablist">
          <button role="tab" aria-selected="true" data-tab="transcript" aria-controls="tab-transcript">Transcript</button>
          <button role="tab" aria-selected="false" data-tab="code" aria-controls="tab-code" ${hasCode ? '' : 'disabled'}>Code</button>
          <button role="tab" aria-selected="false" data-tab="teaching" aria-controls="tab-teaching">Notes</button>
        </div>
        <div class="tab-panel" role="tabpanel" id="tab-transcript">${transcriptHTML(c, T)}</div>
        <div class="tab-panel" role="tabpanel" id="tab-code" hidden><p class="muted">Choose a scene to explore the related source.</p></div>
        <div class="tab-panel" role="tabpanel" id="tab-teaching" hidden>${scenes.some(s=>s.kind==='motion') ? agentNotes(l, scenes) : scenes.some(s => s.data?.route) ? pathNotes(c, scenes) : teachingPanel(c, l, T)}</div>
      </aside>
    </div>
    <div class="lesson-below">
      <section class="panel kp"><h2>Key points</h2><ul>${l.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
        ${l.deps.length?'<h2>Files in this lesson</h2>':''}<ul class="srcs">${l.deps.slice(0, 8).map((d) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(d.path)}"><code>${esc(d.path)}</code></a></li>`).join('')}</ul></section>
      <section class="panel quiz" id="quiz"></section>
    </div>
  </div>`;
  wireStyleToggle(c);

  if ($('#copy-request')) $('#copy-request').onclick=async()=>{
    const field=$('#request-text');
    try { await navigator.clipboard.writeText(field.value);toast('Request copied'); }
    catch { field.select();toast('Selected. Press ⌘C or Ctrl+C to copy.'); }
  };
  let codeFor = -1;
  const transcript = $('#tab-transcript');
  const showCode = async (i) => {
    const s = {data:sourceAt(i)};
    if (!s.data || codeFor === i) return;
    codeFor = i;
    const panel = $('#tab-code');
    try {
      const f = await api(`/api/projects/${c.id}/file?path=${encodeURIComponent(s.data.file)}`);
      if (codeFor !== i) return;
      const fam = familyOf(f.lang);
      const lines = f.text.split('\n');
      const a = Math.max(1, s.data.start - 8), b = Math.min(lines.length, s.data.end + 30);
      panel.innerHTML = `<div class="code-file"><a href="#/p/${c.id}/code?path=${encodeURIComponent(f.path)}&line=${s.data.focus || s.data.start}"><code>${esc(f.path)}</code></a>${editorLink(c, f.path, s.data.start) ? `<a class="open-ed" href="${editorLink(c, f.path, s.data.start)}" ${STATIC ? 'target="_blank" rel="noopener"' : ''} title="${STATIC ? 'Open in the repository' : 'Open in your editor'}" aria-label="${STATIC ? 'Open in the repository' : 'Open in your editor'}">${icon('ext')}</a>` : ''}</div><pre class="code small">${lines.slice(a - 1, b).map((ln, j) => `<span class="ln${a + j >= (s.data.focus || s.data.start) && a + j <= (s.data.focus || s.data.end) ? ' in' : ''}"><i>${a + j}</i>${lineHTML(ln, fam) || ' '}</span>`).join('')}</pre>`;
      const inl = panel.querySelector('.ln.in');
      if (inl) panel.scrollTop = Math.max(0, inl.offsetTop - 40);
    } catch (e) {
      if (codeFor !== i) return;
      const d = s.data;
      panel.innerHTML = `<p class="muted">${esc(d.file)} · Lesson excerpt</p><pre class="code small">${d.lines.map((ln,j) => `<span class="ln${d.start+j===d.focus?' in':''}"><i>${d.start+j}</i>${lineHTML(ln,familyOf(d.lang))}</span>`).join('')}</pre><p class="muted">${esc(e.message)}</p>`;
    }
  };
  const selectTab = (name) => {
    $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
    for (const t of ['transcript', 'code', 'teaching']) $(`#tab-${t}`).hidden = name !== t;
  };
  $$('.tabs [role=tab]').forEach((b) => (b.onclick = () => { selectTab(b.dataset.tab); if (b.dataset.tab === 'code') { state.player?.pause(); const i = state.player?.cur ?? 0; const ci = sourceAt(i) ? i : scenes.findIndex((s,j) => sourceAt(j)); codeFor = -1; showCode(ci); } }));
  $('.tabs').onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const tabs = $$('.tabs [role=tab]:not([disabled])');
    const i = tabs.indexOf(document.activeElement);
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    n.focus(); n.click();
  };

  let lastSaved = 0;
  const saved = progress(c.id)[l.id] || {};
  const player = new Player($('#player'), l, c, {
    scenes, cast: T.story ? castOf(c) : null, answers: (() => { const a = { ...(saved.answers || {}) }; const ck = l.scenes.find((x) => x.kind === 'check')?.data; if (repairing && ck) delete a[ck.quiz]; return a; })(),
    onScene(i) {
      $$('.chapters button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
      $$('.moves button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
      $$('.tr', transcript).forEach((p) => p.classList.toggle('on', Number(p.dataset.i) === i));
      const on = transcript.querySelector('.tr.on');
      if (on && !transcript.hidden) transcript.scrollTo({ top: Math.max(0, on.offsetTop - 12), behavior: 'smooth' });
      const scene = scenes[i], d = sourceAt(i);
      const line = d?.focus || d?.start;
      $('#now-source').innerHTML = d && scene.kind!=='motion'
        ? `<a href="#/p/${c.id}/code?path=${encodeURIComponent(d.file)}&line=${line}">${icon('code')} ${esc(d.file)}:${line} ${icon('ext')}</a><button class="btn" id="inspect">Inspect code</button>`
        : `<span>${esc(sceneName(scene))}</span><small>[ &nbsp; ] &nbsp; Jump between scenes</small>`;
      if (d) {
        if (!$('#tab-code').hidden) showCode(i);
        if ($('#inspect')) $('#inspect').onclick = () => {state.player.pause(); selectTab('code'); panelIntoView();};
      }
      function panelIntoView() { if (innerWidth<1080) $('.lesson-side').scrollIntoView({block:'nearest'}); }
    },
    onTime(t) {
      if (Math.abs(t - lastSaved) > 3) { lastSaved = t; const p = progress(c.id)[l.id] || {}; const frac = t / T.duration; setProgress(c.id, l.id, { at: t, frac: Math.max(p.frac || 0, Math.min(1, frac)) }); }
    },
    onAnswer(qi, o) {
      const p = progress(c.id)[l.id] || {};
      setProgress(c.id, l.id, { answers: { ...(p.answers || {}), [qi]: o } });
      renderQuiz(l);
      // the check is the proof: a right answer moves the season on, a wrong one queues the repair
      const ck = l.scenes.find((x) => x.kind === 'check')?.data;
      if (!l.beat || !ck || ck.quiz !== qi) return;
      if (o === ck.answer) { const nx = next; toast(nx ? `Correct. Up next, ${nx.title}.` : 'Correct. You finished the last check.', nx ? { label: 'Go', run: () => (location.hash = `#/p/${c.id}/l/${nx.id}`) } : null); }
      else toast(o === ck.misconception ? "That's the most common first guess. Review the key scenes and try again." : 'Not quite. Review the key scenes and try again.', { label: 'Review scenes', run: () => (location.hash = `#/p/${c.id}/l/${l.id}?repair=1`) });
    },
    onEnd() {
      setProgress(c.id, l.id, { done: true, rev: l.revision || 1, at: T.duration, frac: 1 });
      renderShell(parseRoute());
      $('#quiz')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  });
  state.player = player;
  $$('.chapters button').forEach((b) => (b.onclick = () => { player.seekScene(Number(b.dataset.i)); }));
  $$('.tr-t', transcript).forEach((b) => (b.onclick = () => { player.seekScene(Number(b.dataset.i)); if (!player.playing) player.play(); }));
  $$('#tab-teaching [data-i]').forEach((b) => (b.onclick = () => { player.seekScene(Number(b.dataset.i)); }));
  if (q.get('t') && Number.isFinite(Number(q.get('t')))) player.seek(Number(q.get('t')));
  if (q.get('play') === '1') player.play();
  renderQuiz(l);
}

function renderQuiz(l) {
  const c = state.course;
  const box = $('#quiz');
  if (!l.quiz?.length) { box.innerHTML = `<h2>Check yourself</h2><p class="muted">This lesson has no questions yet. A local model adds them when it writes the narration.</p>`; return; }
  const answers = { ...(progress(c.id)[l.id]?.answers || {}) };
  const draw = () => {
    const n = Object.keys(answers).length;
    const right = l.quiz.filter((q, i) => answers[i] === q.answer).length;
    box.innerHTML = `<h2>Check yourself</h2>${n === l.quiz.length ? `<p class="quiz-score">${right} of ${l.quiz.length} right${right === l.quiz.length ? '. Nicely done.' : '. The explanations show where to look.'}</p>` : `<p class="muted">${plural(l.quiz.length, 'question')}, built from this code.</p>`}
      ${l.quiz.map((q, i) => {
        const a = answers[i];
        return `<fieldset class="q ${a == null ? '' : a === q.answer ? 'right' : 'wrong'}"><legend>${esc(q.q)}</legend>
          ${q.options.map((o, j) => `<button data-q="${i}" data-o="${j}" class="opt ${a == null ? '' : j === q.answer ? 'is-answer' : j === a ? 'is-picked' : ''}" ${a != null ? 'disabled' : ''}>${esc(o)}</button>`).join('')}
          ${a != null ? `<p class="explain">${a === q.answer ? 'Right. ' : 'Not quite. '}${esc(q.explain || '')}</p>` : ''}</fieldset>`;
      }).join('')}
      ${n ? '<button class="btn" id="quiz-reset">Try again</button>' : ''}`;
    $$('.opt', box).forEach((b) => (b.onclick = () => { answers[b.dataset.q] = Number(b.dataset.o); setProgress(c.id, l.id, { answers }); if (state.player) { state.player.answers[b.dataset.q] = Number(b.dataset.o); state.player.checkFor = null; } draw(); }));
    $('#quiz-reset', box)?.addEventListener('click', () => { for (const k in answers) delete answers[k]; setProgress(c.id, l.id, { answers: {} }); if (state.player) { state.player.answers = {}; state.player.checkFor = null; } draw(); });
  };
  draw();
}

// ───────────── map ─────────────
function viewMap(q) {
  const c = state.course;
  const mods = c.analysis.modules.filter((m) => !m.test);
  const indeg = (id) => c.analysis.moduleEdges.filter((e) => e.to === id && e.from !== id).length;
  const hub = [...mods].sort((x, y) => indeg(y.id) - indeg(x.id))[0];
  let sel = q.get('m') || null;
  view.innerHTML = `<div class="page map-page">
    <header class="title-row"><div><h1>Architecture map</h1><p class="finding">${plural(mods.length, 'part')}. ${hub ? `${esc(hub.name)} is the hub: ${indeg(hub.id)} other parts import it.` : ''} Height is size; arrows point to what a part imports.</p></div></header>
    <div class="map-grid"><div class="panel map-canvas"><svg viewBox="0 0 1280 720" id="map-svg" role="img" aria-label="Architecture map"></svg></div><aside class="panel map-side" id="map-side"></aside></div></div>`;
  const draw = () => {
    const p = pal();
    const inner = archSVG({ pal: p, course: c }, sel ? [sel] : [], 1);
    const T = fitTransform(archSVG({ pal: p, course: c }, [], 1), { x: 30, y: 30, w: 1220, h: 660 });
    $('#map-svg').innerHTML = `<g transform="${T}">${inner}</g>`;
    $$('#map-svg .arch-mod').forEach((g) => { g.style.cursor = 'pointer'; g.onclick = () => { sel = g.dataset.mod; history.replaceState(null, '', `#/p/${c.id}/map?m=${encodeURIComponent(sel)}`); draw(); }; });
    const m = mods.find((x) => x.id === sel);
    const side = $('#map-side');
    const lessonsFor = (mm) => c.lessons.filter((l) => l.module === mm.id || l.deps.some((d) => mm.files?.includes(d.path)));
    if (!m) {
      side.innerHTML = `<header><h2>Parts</h2><span class="muted">lines</span></header><ol class="mod-list">${[...mods].sort((x, y) => y.loc - x.loc).map((x) => `<li><button data-m="${esc(x.id)}"><span>${esc(x.name)}${x === hub ? '<span class="pill neutral">hub</span>' : ''}</span><span class="num">${x.loc.toLocaleString()}</span></button></li>`).join('')}</ol>`;
    } else {
      const lessons = lessonsFor(m);
      const ins = c.analysis.moduleEdges.filter((e) => e.to === m.id).map((e) => mods.find((x) => x.id === e.from)).filter(Boolean);
      const outs = c.analysis.moduleEdges.filter((e) => e.from === m.id).map((e) => mods.find((x) => x.id === e.to)).filter(Boolean);
      side.innerHTML = `<button class="link-back" data-m="">${icon('chev')}All parts</button><h2>${esc(m.name)}</h2><p class="muted"><code>${esc(m.path)}</code></p>
        <dl class="kv"><div><dt>Lines</dt><dd class="num">${m.loc.toLocaleString()}</dd></div><div><dt>Files</dt><dd class="num">${m.fileCount}</dd></div><div><dt>Used by</dt><dd class="num">${ins.length}</dd></div></dl>
        ${ins.length ? `<h3>Used by</h3><p class="chips">${ins.map((x) => `<button class="chip" data-m="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</p>` : ''}
        ${outs.length ? `<h3>Relies on</h3><p class="chips">${outs.map((x) => `<button class="chip" data-m="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</p>` : ''}
        <h3>Key files</h3><ul class="srcs">${m.keyFiles.map((f) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(f)}"><code>${esc(f)}</code></a></li>`).join('')}</ul>
        ${lessons.length ? `<h3>Lessons</h3><ul class="srcs plain">${lessons.map((l) => `<li><a href="#/p/${c.id}/l/${l.id}">${icon('play')}${esc(l.title)}</a></li>`).join('')}</ul>` : ''}`;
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
  view.innerHTML = `<div class="page code-page">
    <aside class="panel file-tree"><input type="search" placeholder="Filter files" id="ff" aria-label="Filter files">
      <div id="ft">${order.map((k) => `<details ${path && groups.get(k).some((f) => f.path === path) ? 'open' : ''}${!path && k === order[0] ? ' open' : ''}><summary><span>${esc(gname(k))}</span><span class="num muted">${groups.get(k).length}</span></summary><ul>${groups.get(k).sort((a, b) => a.path.localeCompare(b.path)).map((f) => `<li><a href="#/p/${c.id}/code?path=${encodeURIComponent(f.path)}" class="${f.path === path ? 'on' : ''}" data-p="${esc(f.path)}">${esc(f.path.split('/').pop())}<small>${esc(f.path.split('/').slice(0, -1).join('/'))}</small></a></li>`).join('')}</ul></details>`).join('')}</div></aside>
    <section class="file-view" id="fv">${path ? '<p class="muted">Loading…</p>' : `<header class="title-row"><div><h1>Code</h1><p class="finding">${files.length.toLocaleString()} files, grouped by the part of the code they belong to. Lessons link here whenever they mention a file.</p></div></header>`}</section></div>`;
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
  $('#fv').innerHTML = `<header class="title-row"><div><h1 class="path">${esc(path.split('/').pop())}</h1><p class="finding"><code>${esc(path)}</code> · ${esc(f.lang)} · ${lines.length.toLocaleString()} lines${f.fanIn ? ` · imported by ${plural(f.fanIn, 'file')}` : ''}</p></div>
      <div class="title-actions">${editorLink(c, path, line || 1) ? `<a class="btn" href="${editorLink(c, path, line || 1)}" ${STATIC ? 'target="_blank" rel="noopener"' : ''}>${icon('ext')}${STATIC ? 'Open in repository' : 'Open in editor'}</a>` : ''}<button class="btn" id="ask-file">${icon('ask')}Ask about this file</button></div></header>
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
    const r = await post(`/api/projects/${c.id}/ask`, { question: qtext, history: state.askHistory });
    state.askHistory.push({ role: 'user', content: qtext });
    const pend = log.querySelector('.pending');
    const codeSrc = r.sources.filter((s) => s.lines?.length);
    const lessonSrc = r.sources.filter((s) => s.type === 'lesson');
    let body = '';
    if (r.mode === 'model') {
      state.askHistory.push({ role: 'assistant', content: r.answer });
      body += `<div class="answer">${esc(r.answer).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[(\d+)\]/g, (m, n) => `<a class="cite" data-n="${n}">${n}</a>`).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div><span class="badge">Answered by ${esc(r.model)}</span>`;
    } else {
      body += `<p>${r.note ? esc(r.note) : codeSrc.length ? (STATIC ? 'These are the places in the code that match best.' : 'These are the places in the code that match best. Connect a model (Writer, on the course page) to get answers written out in sentences.') : 'Nothing in the code matched that. Try the names of functions, files or concepts.'}</p>`;
    }
    if (lessonSrc.length) body += `<p class="lesson-links">${lessonSrc.slice(0, 3).map((s) => `<a href="#/p/${c.id}/l/${s.lesson}">${icon('play')}${esc(s.title)}</a>`).join('')}</p>`;
    body += codeSrc.slice(0, r.mode === 'model' ? 6 : 4).map((s, i) => `<details class="src" ${r.mode !== 'model' && i < 2 ? 'open' : ''} id="src-${i + 1}"><summary><b>${i + 1}</b> <code>${esc(s.path)}:${s.start}</code>${s.type === 'symbol' ? ` ${esc(s.title)}` : ''}</summary><pre class="code small">${s.lines.slice(0, 14).map((ln, j) => `<span class="ln"><i>${s.start + j}</i>${lineHTML(ln, 'c') || ' '}</span>`).join('')}</pre><a href="#/p/${c.id}/code?path=${encodeURIComponent(s.path)}&line=${s.start}">Open in code view ${icon('chev')}</a></details>`).join('');
    pend.classList.remove('pending');
    pend.innerHTML = body;
    $$('.cite', pend).forEach((a) => (a.onclick = () => { const d = $(`#src-${a.dataset.n}`, pend); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }));
    $$('a[href^="#"]', pend).forEach((a) => a.addEventListener('click', () => { if (innerWidth < 900) closeAsk(); }));
  } catch (e) {
    log.querySelector('.pending').outerHTML = `<div class="msg bot error">${esc(e.message)}</div>`;
  }
  // keep the question just asked at the top of the view, with its answer below it
  const mine = [...log.querySelectorAll('.msg.me')].pop();
  if (mine) log.scrollTop = Math.max(0, mine.offsetTop - log.offsetTop - 8);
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
      for (const s of f.symbols.slice(0, 40)) if (s.name.length > 2) items.push({ k: s.kind[0].toUpperCase() + s.kind.slice(1), label: s.name, sub: `${f.path}:${s.line}`, href: `#/p/${c.id}/code?path=${encodeURIComponent(f.path)}&line=${s.line}`, text: s.name, sym: true });
    }
  } else for (const x of state.courses || await loadCourses()) items.push({ k: 'Course', label: x.name, sub: x.description || '', href: `#/p/${x.id}`, text: x.name });
  let sel = 0, shown = [];
  const score = (it, v) => {
    const t = it.text.toLowerCase();
    if (!v) return it.k === 'Lesson' || it.k === 'Course' ? 1 : 0;
    const lbl = it.label.toLowerCase();
    if (lbl === v) return 100;
    if (lbl.startsWith(v)) return 60 - lbl.length * 0.1 + (it.k === 'Lesson' ? 20 : 0);
    if (t.includes(v)) return 30 - (it.sym ? 0 : 5) - t.length * 0.01 + (it.k === 'Lesson' ? 25 : 0);
    let i = 0; for (const ch of lbl) if (ch === v[i]) i++;
    return i === v.length ? 10 - lbl.length * 0.05 : 0;
  };
  const draw = () => {
    const v = input.value.trim().toLowerCase();
    shown = items.map((it) => ({ it, s: score(it, v) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 10).map((x) => x.it);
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
function boot() {
  $('#search').onclick = openPalette;
  $('#ask-open').onclick = () => openAsk();
  $('#ask-close').onclick = closeAsk;
  $('#menu').onclick = () => document.body.classList.toggle('nav-open');
  if (STATIC) { const e = $('.ask-empty p'); if (e) e.textContent = "Ask how something works, where it lives, or what a function is for. Answers come from searching this repo's code, right in your browser."; }
  $('#ask-form').onsubmit = (e) => { e.preventDefault(); send(); };
  $('#ask-input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('#palette').onclick = (e) => { if (e.target.id === 'palette') closePalette(); };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    else if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); openAsk(); }
    else if (e.key === 'Escape') { closePalette(); closeAsk(); document.body.classList.remove('nav-open'); }
  });
  const es = STATIC ? null : new EventSource('api/events');
  if (es) es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (!state.course || e.id !== state.course.id) return;
    if (e.type === 'new-commits') toast(`New commit ${e.head} in ${state.course.name}`, { label: 'Update lessons', run: () => { location.hash = `#/p/${state.course.id}`; setTimeout(() => refresh(), 300); } });
    if (e.type === 'course-updated') { await loadCourse(state.course.id, true); toast('Lessons were updated in the background', { label: 'Show', run: () => { location.hash = `#/p/${state.course.id}`; route(); } }); renderShell(parseRoute()); }
  };
  window.addEventListener('hashchange', route);
  route();
}
boot();
