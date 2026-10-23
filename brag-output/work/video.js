// lore launch video. Every frame is a pure function of t (seconds): window.renderFrame(t).
import { STAGE_DEFS, backdrop, stillFrame } from '/web/scenes.js';

export const DUR = 26.4;
export const T = { s1: [0, 2.8], s2: [2.8, 6.8], s3: [6.8, 11.0], s4: [11.0, 15.8], s5: [15.8, 20.2], s6: [20.2, 23.6], s7: [23.6, 26.4] };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const prog = (t, a, d) => clamp((t - a) / d, 0, 1);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const back = (x) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const $ = (s) => document.querySelector(s);

let course, tui, upd, codeText, thumbs = [], hotIndex = -1, hotOld = '', hotNew = '';
const stage = document.getElementById('stage');
const bg = document.getElementById('bg');

// ───────── terminal rows (captured from real lore runs) ─────────
const PATH_RE = /\/tmp\/claude-0\/[^ ]*\/(code\/)?flask/;
function rowHTML(runs, opts = {}) {
  let s = '';
  for (const r of runs) {
    let t = r.t.replace(PATH_RE, '~/code/flask');
    if (opts.cut && t.includes(opts.cut)) t = t.slice(0, t.indexOf(opts.cut) + opts.cut.length);
    const cls = [`c-${r.fg}`, r.b ? 'b' : '', r.x || opts.strike ? 'x' : ''].filter(Boolean).join(' ');
    s += `<span class="${cls}">${esc(t)}</span>`;
  }
  return s || ' ';
}
const rowText = (runs) => runs.map((r) => r.t).join('');

// ───────── scene helpers ─────────
function sceneAlpha(t, [a, b], { fin = 0.38, fout = 0.3, first = false, last = false } = {}) {
  if (t < a || t > b) return 0;
  const i = first ? prog(t, 0, 0.25) : easeOut(prog(t, a, fin));
  const o = last ? 1 : 1 - easeInOut(prog(t, b - fout, fout));
  return Math.min(i, o);
}
function place(el, t, range, opts = {}) {
  const k = sceneAlpha(t, range, opts);
  el.style.opacity = k.toFixed(3);
  el.style.display = k > 0.001 ? 'block' : 'none';
  const enter = easeOut(prog(t, range[0], 0.6));
  el.style.transform = `scale(${(1.025 - 0.025 * enter).toFixed(4)})`;
  return k;
}
function headline(el, text, t, start) {
  if (!el.dataset.built) {
    el.innerHTML = `<span class="bar"></span>` + text.split(' ').map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
    el.dataset.built = '1';
  }
  const ws = el.querySelectorAll('.w');
  ws.forEach((w, i) => {
    const k = easeOut(prog(t, start + i * 0.045, 0.45));
    w.style.opacity = k.toFixed(3);
    w.style.transform = `translateY(${((1 - k) * 22).toFixed(1)}px)`;
  });
  const bk = easeOut(prog(t, start - 0.1, 0.5));
  el.querySelector('.bar').style.width = `${(44 * bk).toFixed(1)}px`;
}
function termShell(x, y, w, h, title) {
  return `<div class="term" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><div class="tb"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i><span>${esc(title)}</span></div><div class="body"></div></div>`;
}

// ───────── build static DOM ─────────
function build() {
  stage.innerHTML = `
  <div class="scene" id="s1"><div class="code c1" style="left:60px"></div><div class="code c2" style="left:700px"></div><div class="code c3" style="left:1340px"></div>
    <div class="num">0</div><div class="l1">lines of Flask.</div><div class="l2">Day one. Where do you start?</div></div>
  <div class="scene" id="s2"><div class="headline"></div>${termShell(210, 214, 1500, 820, 'flask — zsh')}</div>
  <div class="scene" id="s3"><div class="headline"></div>${termShell(210, 200, 1500, 862, 'flask — lore')}</div>
  <div class="scene" id="s4"><div class="headline"></div><div class="player"><svg viewBox="0 0 1280 720"></svg><div class="cap"></div>
    <div class="bar"><div class="pl"></div><div class="tm">0:00 / 1:00</div><div class="track"><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div></div><div class="ico">1×</div><div class="ico">CC</div></div></div></div>
  <div class="scene" id="s5"><div class="headline"></div>
    <div class="card diffcard" style="left:120px;top:268px;width:760px;height:300px"><div class="tb">src/flask/sansio/app.py</div><div class="diff"></div></div>
    <div class="card updcard" style="left:120px;top:600px;width:760px;height:380px"><div class="tb">~/code/flask — zsh</div><div class="body" style="padding:18px 24px;font:400 18px/1.62 var(--mono);white-space:pre"></div></div>
    <div class="tiles"></div><div class="gridlabel"></div></div>
  <div class="scene" id="s6"><div class="shot sa" style="width:820px;height:512px"><img src="img/map.png"></div><div class="shot sc" style="width:820px;height:512px"><img src="img/search.png"></div><div class="shot sb" style="width:900px;height:562px"><img src="img/course.png"></div><div class="chips"></div></div>
  <div class="scene" id="s7"><div class="mark"><svg viewBox="0 0 32 32"><path d="M16 4 28 11 16 18 4 11z" fill="#F7C04A" stroke="#0A1020" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 11v9l12 7V18z" fill="#2A3B62" stroke="#0A1020" stroke-width="1.2" stroke-linejoin="round"/><path d="M28 11v9l-12 7V18z" fill="#18233F" stroke="#0A1020" stroke-width="1.2" stroke-linejoin="round"/></svg><div class="word">lore<div class="under"></div></div></div>
    <div class="tag">Learn any codebase.</div><div class="cmd"><span class="p">$ </span>cd your-repo &amp;&amp; lore</div><div class="local">Runs 100% on your machine.</div></div>`;

  // s1 code texture
  const lines = codeText.split('\n');
  ['c1', 'c2', 'c3'].forEach((c, i) => { $(`#s1 .${c}`).textContent = lines.slice(i * 40, i * 40 + 40).join('\n'); });

  // s5 tiles
  $('#s5 .tiles').innerHTML = thumbs.map((src, i) => `<div class="tile" data-i="${i}"><img src="${i === hotIndex ? hotOld : src}"><span class="ok"></span></div>`).join('');
  // s6 chips
  $('#s6 .chips').innerHTML = ['Architecture map', '⌘K search', 'Ask the code', 'Quizzes', 'Git hook'].map((c) => `<div class="chip">${esc(c)}</div>`).join('');
}

// ───────── per-scene frames ─────────
function s1(t) {
  const el = $('#s1');
  if (!place(el, t, T.s1, { first: true })) return;
  const n = Math.round(18472 * easeOut(prog(t, 0.2, 0.9)));
  const num = el.querySelector('.num');
  num.textContent = n.toLocaleString('en-US');
  const kn = easeOut(prog(t, 0.1, 0.5));
  num.style.opacity = kn; num.style.transform = `scale(${(0.94 + 0.06 * kn).toFixed(3)})`;
  const k1 = easeOut(prog(t, 0.55, 0.5)); const l1 = el.querySelector('.l1'); l1.style.opacity = k1; l1.style.transform = `translateY(${(1 - k1) * 24}px)`;
  const k2 = easeOut(prog(t, 0.95, 0.5)); const l2 = el.querySelector('.l2'); l2.style.opacity = k2; l2.style.transform = `translateY(${(1 - k2) * 18}px)`;
  ['c1', 'c2', 'c3'].forEach((c, i) => { el.querySelector(`.${c}`).style.transform = `translateY(${(-40 - t * (18 + i * 7)).toFixed(1)}px)`; });
}

const VOICE_ROWS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 21, 23, 24, 25];
function s2(t) {
  const el = $('#s2');
  if (!place(el, t, T.s2)) return;
  headline(el.querySelector('.headline'), 'lore turns any repo into a course.', t, 3.05);
  const body = el.querySelector('.body');
  body.style.font = '400 26px/1.5 var(--mono)';
  const typed = 'lore'.slice(0, Math.floor(prog(t, 3.35, 0.32) * 4 + 1e-6));
  const entered = t >= 3.78;
  let html = `<span class="row"><span class="prompt">~/code/flask <b>❯</b></span> <span class="c-default b">${typed}</span>${entered ? '' : (Math.floor(t * 2.5) % 2 === 0 || t < 3.7 ? '<span class="caret"></span>' : '')}</span>`;
  if (entered) {
    VOICE_ROWS.forEach((ri, j) => {
      const at = 3.85 + (j < 13 ? j * 0.045 : 0.75 + (j - 13) * 0.06);
      if (t < at) return;
      const k = easeOut(prog(t, at, 0.18));
      html += `<span class="row" style="opacity:${k.toFixed(2)}">${rowHTML(tui.voice[ri], { cut: 'not installed' })}</span>`;
    });
  }
  body.innerHTML = html;
}

const PLAN_A = 29, PLAN_B = 64;
function s3(t) {
  const el = $('#s3');
  if (!place(el, t, T.s3)) return;
  headline(el.querySelector('.headline'), 'Direct it in plain words.', t, 7.05);
  const body = el.querySelector('.body');
  body.style.font = '400 21.5px/1.4 var(--mono)';
  const instr = 'skip deep dives, add a lesson on how blueprints are registered';
  const tt = 7.55, te = 9.05;
  const nTyped = Math.floor(prog(t, tt, te - tt) * instr.length + 1e-6);
  const applied = t >= 9.3;
  const kApply = (i) => easeOut(prog(t, 9.3 + i * 0.05, 0.25));
  let html = '';
  // header row
  html += `<span class="row">${rowHTML(applied ? tui.applied[PLAN_B] : tui.plan[PLAN_A])}</span>`;
  for (let i = 1; i <= 11; i++) html += `<span class="row">${rowHTML(tui.plan[PLAN_A + i])}</span>`; // Day one .. Deep dives header
  for (let i = 12; i <= 19; i++) {
    const k = kApply(i - 12);
    const runs = k > 0.5 ? tui.applied[PLAN_B + i] : tui.plan[PLAN_A + i];
    html += `<span class="row" style="opacity:${(1 - 0.5 * k).toFixed(2)}">${rowHTML(runs)}</span>`;
  }
  // new rows: Your topics + lesson 17
  const kn = easeOut(prog(t, 9.75, 0.35));
  const rowH = 21.5 * 1.4;
  html += `<span class="row" style="height:${(rowH * 2 * kn).toFixed(1)}px;opacity:${kn.toFixed(2)}"><span class="row">${rowHTML(tui.applied[PLAN_B + 20])}</span><span class="row" style="width:fit-content;padding-right:14px;border-radius:6px;background:rgba(91,228,155,${(0.16 * (1 - prog(t, 10.4, 0.6))).toFixed(3)})">${rowHTML(tui.applied[PLAN_B + 21])}</span></span>`;
  html += `<span class="row">${rowHTML(tui.plan[PLAN_A + 20])}</span>`;
  html += `<span class="row">${rowHTML(tui.plan[PLAN_A + 21])}</span>`;
  // prompt row
  const caretOn = Math.floor(t * 2.5) % 2 === 0 || (t > tt && t < te);
  if (!applied) {
    const shown = nTyped ? `<span class="c-brown">›</span> <span class="c-default">${esc(instr.slice(0, nTyped))}</span>` : `<span class="c-brown">›</span> <span class="c-brightblack">enter to approve, or type an instruction</span>`;
    html += `<span class="row"><span class="c-brightblack">│</span>  ${shown}${t < 9.15 && caretOn ? '<span class="caret"></span>' : ''}</span>`;
  } else {
    html += `<span class="row">${rowHTML(tui.applied[PLAN_B + 24])}</span>`;
  }
  html += `<span class="row">${rowHTML(tui.plan[PLAN_A + 23])}</span>`;
  body.innerHTML = html;
}

// three real lore scenes, played inside a player frame
let S4 = null;
function s4(t) {
  const el = $('#s4');
  if (!place(el, t, T.s4)) return;
  headline(el.querySelector('.headline'), 'Story-driven lessons, voiced on your machine.', t, 11.2);
  const segs = S4;
  const i = segs.findIndex((s) => t >= s.a && t < s.b);
  const seg = segs[i < 0 ? (t < segs[0].a ? 0 : segs.length - 1) : i];
  const lt = seg.t0 + (t - seg.a) * seg.rate;
  const svg = el.querySelector('.player svg');
  const sv = stillFrame(seg.scene, course, lt);
  svg.innerHTML = sv.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  // dip between segments
  const kin = easeOut(prog(t, seg.a, 0.18)), kout = 1 - prog(t, seg.b - 0.14, 0.14);
  svg.style.opacity = (seg === segs[0] ? 1 : kin) * (seg === segs[segs.length - 1] ? 1 : kout);
  // karaoke caption
  const words = seg.cap.split(' ');
  const said = Math.floor(prog(t, seg.a + 0.15, (seg.b - seg.a) * 0.62) * words.length + 1e-6);
  const cap = el.querySelector('.cap');
  cap.innerHTML = words.map((w, j) => `<span style="margin-right:.26em" class="${j < said ? 'said' : ''} ${j === said - 1 ? 'now' : ''}">${esc(w)}</span>`).join('');
  cap.style.opacity = kin;
  // controls
  const segIdx = segs.indexOf(seg);
  el.querySelectorAll('.seg i').forEach((b, j) => { b.style.width = `${j < segIdx ? 100 : j === segIdx ? (prog(t, seg.a, seg.b - seg.a) * 100).toFixed(1) : 0}%`; });
  const secs = Math.floor(seg.clock + (t - seg.a));
  el.querySelector('.tm').textContent = `0:${String(secs).padStart(2, '0')} / ${seg.total}`;
}

function hlPy(s) {
  return esc(s).replace(/(@\w+)/g, '<span class="dec">$1</span>').replace(/\b(def|self|None)\b/g, '<span class="kw">$1</span>').replace(/(register_blueprint)/, '<span class="fn">$1</span>').replace(/(&quot;&quot;&quot;|""").*/, (m) => `<span class="str">${m}</span>`);
}
const DIFF = [
  [570, '    @setupmethod'],
  [571, '    def register_blueprint(self, blueprint: Blueprint, **options):'],
  [572, '        # nested blueprints keep their own url prefix', true],
  [573, '        """Register a :class:`~flask.Blueprint` on the'],
  [574, '        application. Keyword arguments passed to this'],
];
function s5(t) {
  const el = $('#s5');
  if (!place(el, t, T.s5)) return;
  headline(el.querySelector('.headline'), 'Code changes. Only that scene re-renders.', t, 16.0);
  // diff card
  const ka = easeOut(prog(t, 16.35, 0.3));
  const addText = DIFF[2][1];
  const nAdd = Math.floor(prog(t, 16.5, 0.65) * addText.length + 1e-6);
  let dh = '';
  for (const [n, line, add] of DIFF) {
    if (add) {
      const h = (19 * 1.75 * ka).toFixed(1);
      dh += `<span class="dl add" style="height:${h}px;overflow:hidden;opacity:${ka.toFixed(2)}"><span class="ln">${n}</span><span class="cm">${esc(addText.slice(0, nAdd))}</span>${nAdd < addText.length && t > 16.5 ? '<span class="caret" style="background:#5BE49B"></span>' : ''}</span>`;
    } else {
      const nn = add === undefined && n > 571 ? n + (ka > 0.5 ? 0 : -1) : n;
      dh += `<span class="dl"><span class="ln">${nn}</span>${hlPy(line)}</span>`;
    }
  }
  el.querySelector('.diff').innerHTML = dh;
  // update terminal: real `lore update` output
  const cmd = 'lore update';
  const nc = Math.floor(prog(t, 17.15, 0.3) * cmd.length + 1e-6);
  let uh = `<span class="row"><span class="prompt">~/code/flask <b>❯</b></span> <span class="c-default b">${cmd.slice(0, nc)}</span>${t < 17.55 ? '<span class="caret"></span>' : ''}</span>`;
  const R = upd.update;
  const pick = [3, 5, 7, 11, 12, 13, 14];
  pick.forEach((ri, j) => {
    const at = 17.6 + j * 0.12 + (j >= 4 ? 0.25 : 0);
    if (t < at) return;
    const k = easeOut(prog(t, at, 0.2));
    const hot = rowText(R[ri]).includes('Re-rendered');
    const glow = hot ? easeOut(prog(t, at, 0.4)) : 0;
    uh += `<span class="row" style="opacity:${k.toFixed(2)};${hot ? `background:rgba(247,192,74,${(0.16 * glow).toFixed(3)});border-radius:6px;margin:0 -8px;padding:0 8px;` : ''}">${rowHTML(R[ri])}</span>`;
  });
  el.querySelector('.updcard .body').innerHTML = uh;
  // tiles: scan, then the one changed scene re-renders
  const tiles = el.querySelectorAll('.tile');
  const scanA = 17.75, scanD = 0.7;
  tiles.forEach((tile, i) => {
    const appear = easeOut(prog(t, 16.2 + i * 0.012, 0.35));
    const scanned = prog(t, scanA + (i / tiles.length) * scanD, 0.12);
    const hot = i === hotIndex;
    const ok = tile.querySelector('.ok');
    if (hot) {
      const kh = prog(t, 18.45, 0.35);
      const pop = kh > 0 ? back(kh) : 0;
      const settle = 1 - easeInOut(prog(t, 19.4, 0.5)) * 0.35;
      tile.classList.toggle('hot', kh > 0);
      tile.style.transform = `scale(${(1 + 0.75 * pop * settle).toFixed(3)})`;
      tile.querySelector('img').src = kh > 0.5 ? hotNew : hotOld;
      tile.style.opacity = appear;
      ok.style.opacity = 0;
    } else {
      tile.style.opacity = (appear * (1 - 0.45 * scanned)).toFixed(3);
      tile.style.transform = '';
      ok.style.opacity = (scanned * (1 - 0)).toFixed(2);
    }
  });
  const gl = el.querySelector('.gridlabel');
  const kg = easeOut(prog(t, 18.6, 0.4));
  gl.style.opacity = kg;
  gl.innerHTML = `<b>1 scene re-rendered</b> &nbsp;·&nbsp; 51 reused untouched`;
}

function s6(t) {
  const el = $('#s6');
  if (!place(el, t, T.s6)) return;
  const set = (sel, x, y, rot, at) => {
    const k = easeOut(prog(t, at, 0.6));
    const e = el.querySelector(sel);
    const drift = (t - T.s6[0]) * 8;
    e.style.left = `${x}px`; e.style.top = `${y}px`;
    e.style.opacity = k.toFixed(3);
    e.style.transform = `translateY(${((1 - k) * 80).toFixed(1)}px) translateX(${(rot < 0 ? -drift : rot > 0 ? drift : 0).toFixed(1)}px) perspective(2000px) rotateY(${rot}deg)`;
  };
  set('.sa', 110, 210, 14, 20.3);
  set('.sc', 990, 210, -14, 20.45);
  set('.sb', 510, 150, 0, 20.6);
  el.querySelectorAll('.chip').forEach((c, i) => {
    const k = prog(t, 20.85 + i * 0.09, 0.4);
    c.style.opacity = easeOut(k).toFixed(3);
    c.style.transform = `translateY(${((1 - easeOut(k)) * 26).toFixed(1)}px) scale(${(0.9 + 0.1 * back(k)).toFixed(3)})`;
  });
}

function s7(t) {
  const el = $('#s7');
  if (!place(el, t, T.s7, { last: true })) return;
  const km = easeOut(prog(t, 23.7, 0.55));
  const mark = el.querySelector('.mark');
  mark.style.opacity = km; mark.style.transform = `translateY(${((1 - km) * 30).toFixed(1)}px)`;
  el.querySelector('.under').style.width = `${(easeInOut(prog(t, 24.05, 0.45)) * 330).toFixed(1)}px`;
  [['.tag', 24.1], ['.cmd', 24.3], ['.local', 24.5]].forEach(([s, at]) => {
    const k = easeOut(prog(t, at, 0.45));
    const e = el.querySelector(s);
    e.style.opacity = k;
    e.style.transform = `${s === '.cmd' ? 'translateX(-50%) ' : ''}translateY(${((1 - k) * 20).toFixed(1)}px)`;
  });
  const fadeEnd = 1 - prog(t, DUR - 0.35, 0.35);
  el.style.opacity = (parseFloat(el.style.opacity) * fadeEnd).toFixed(3);
}

window.renderFrame = (t) => {
  bg.innerHTML = `<defs>${STAGE_DEFS}</defs>${backdrop(t + 40)}<rect width="1280" height="720" fill="url(#vignette)"/>`;
  bg.style.opacity = (prog(t, 0, 0.3) * (1 - prog(t, DUR - 0.35, 0.35))).toFixed(3);
  s1(t); s2(t); s3(t); s4(t); s5(t); s6(t); s7(t);
};

// ───────── load ─────────
async function svgToImg(svg) {
  const css = [...document.styleSheets[0].cssRules].filter((r) => /^\.(sx-|fig-|ro-|callout)/.test(r.selectorText || '')).map((r) => r.cssText).join('\n')
    .replace(/var\(--ui\)/g, 'Inter, sans-serif').replace(/var\(--mono\)/g, '"DejaVu Sans Mono", monospace');
  const s = svg.replace(/<svg([^>]*)>/, `<svg$1 width="1280" height="720"><style>${css}</style>`);
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  const img = new Image(); img.src = url; await img.decode().catch(() => {});
  // rasterize small so the grid is cheap to draw per frame
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  c.getContext('2d').drawImage(img, 0, 0, 320, 180);
  return c.toDataURL('image/png');
}

async function load() {
  [course, tui, upd, codeText] = await Promise.all([
    fetch('flask-course.json').then((r) => r.json()),
    fetch('tui.json').then((r) => r.json()),
    fetch('update.json').then((r) => r.json()),
    fetch('flask-code.txt').then((r) => r.text()),
  ]);
  const order = course.tracks.flatMap((tr) => tr.lessons).map((id) => course.lessons.find((l) => l.id === id));
  const all = order.flatMap((l) => l.scenes.map((s) => ({ l, s })));
  const settled = (s) => Math.min(s.dur * 0.55, s.kind === 'figure' ? 7 : 5);
  for (const { s } of all) thumbs.push(await svgToImg(stillFrame(s, course, settled(s))));
  const blue = course.lessons.find((l) => l.id === 'topic-how-blueprints-are-registered');
  const code = blue.scenes.find((s) => s.kind === 'code' && s.data.symbol === 'register_blueprint');
  hotIndex = all.findIndex((x) => x.s === code);
  hotNew = thumbs[hotIndex];
  const oldScene = JSON.parse(JSON.stringify(code));
  oldScene.data.lines = oldScene.data.lines.filter((l) => !l.includes('nested blueprints'));
  hotOld = await svgToImg(stillFrame(oldScene, course, settled(code)));
  window.__oldCode = oldScene;

  const ov = course.lessons.find((l) => l.id === 'overview').scenes[0];
  const fig = course.lessons.find((l) => l.id === 'concept-routing').scenes[1];
  S4 = [
    { a: 11.0, b: 12.6, scene: ov, t0: 2.4, rate: 1, cap: 'This is Flask.', clock: 2, total: '1:18' },
    { a: 12.6, b: 14.2, scene: fig, t0: 6.2, rate: 1, cap: 'Picture a rail yard.', clock: 14, total: '1:20' },
    { a: 14.2, b: 15.8, scene: oldScene, t0: 3.2, rate: 1, cap: 'It starts with register_blueprint, in app.py.', clock: 9, total: '1:00' },
  ];
  window.__info = { scenes: all.length, hotIndex };
  build();
  await document.fonts.ready;
  for (const f of ['400 20px IN', '500 20px IN', '600 20px IN', '700 20px IN', '600 20px IND', '700 20px IND', '400 20px JB', '500 20px JB', '700 20px JB']) await document.fonts.load(f);
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  window.renderFrame(0);
  window.__ready = true;
}
load();
