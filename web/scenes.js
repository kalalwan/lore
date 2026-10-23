// Scene renderers. Every scene is { static, frame(t) } where frame depends only on local time t.
import { esc, tokenizeLine, familyOf } from './hl.js';
import { Iso, makeFigure, clamp, ease, prog, shade } from './figures.js';

const W = 1280, H = 720;

export function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n).trim() || d);
  return {
    ink: v('--ink', '#1b2433'), ink2: v('--ink-2', '#556274'), rule: v('--rule', '#cdd4dd'), card: v('--sheet', '#f8f9fb'), paper: v('--paper', '#edf0f3'),
    hl: v('--hl', '#f2c14e'), signal: v('--signal', '#2b5fd9'), ok: v('--ok', '#2e8b57'), bad: v('--bad', '#c2410c'),
    metal: v('--fig-metal', '#c9d1db'), metalDark: v('--fig-metal-dark', '#8e9aab'), floor: v('--fig-floor', '#e3e8ee'), slot: v('--fig-slot', '#dfe4ea'),
    item: v('--fig-item', '#9fb4d9'), req: v('--fig-req', '#5b7fc7'), line: v('--fig-line', 'rgba(27,36,51,.55)'), code: v('--code-bg', '#1d2533'),
  };
}

export function wrap(text, max) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

function heading(scene, sub) {
  return `<text x="72" y="92" class="st-eyebrow">${esc(sub || '')}</text><text x="72" y="138" class="st-h2">${esc(scene.title || '')}</text>`;
}

// ───────────── title ─────────────
function title(scene) {
  const t1 = wrap(scene.title, 26);
  const sub = wrap(scene.data?.subtitle || '', 62).slice(0, 3);
  const y0 = 300 - (t1.length - 1) * 44;
  return {
    static: `<text x="96" y="${y0 - 70}" class="st-eyebrow">${esc(scene.data?.eyebrow || '')}</text>` +
      t1.map((l, i) => `<text x="96" y="${y0 + i * 88}" class="st-h1">${esc(l)}</text>`).join('') +
      sub.map((l, i) => `<text x="98" y="${y0 + t1.length * 88 + i * 38}" class="st-sub">${esc(l)}</text>`).join(''),
    frame(t) {
      const k = ease(prog(t, 0.3, 0.9));
      const lastW = Math.min(1080, (t1[t1.length - 1] || '').length * 40);
      return `<rect x="90" y="${y0 + (t1.length - 1) * 88 + 14}" width="${(lastW * k).toFixed(1)}" height="22" rx="3" class="hl-swipe"/>`;
    },
    under: true,
  };
}

// ───────────── stats ─────────────
function stats(scene, ctx) {
  const d = scene.data;
  const pal = ctx.pal;
  const iso = new Iso(820, 470, 46, pal);
  const langs = d.languages || [];
  return {
    static: heading(scene, 'By the numbers') + iso.plate(-1, -1, 0, langs.length * 1.9 + 1, 3, pal.floor, { opacity: 0.7 }),
    frame(t) {
      const k = ease(prog(t, 0.2, 1.8));
      let s = '';
      const rows = [[fmt(Math.round(d.totals.loc * k)), 'lines of code'], [fmt(Math.round(d.totals.codeFiles * k)), 'source files'], [fmt(Math.round(d.totals.symbols * k)), 'functions, classes and types']];
      rows.forEach(([v, l], i) => { s += `<text x="72" y="${280 + i * 120}" class="st-num">${v}</text><text x="76" y="${312 + i * 120}" class="st-cap">${esc(l)}</text>`; });
      if (d.git) s += `<text x="72" y="660" class="st-cap">${esc(`${d.git.branch || ''} @ ${d.git.short}${d.git.commits ? ` · ${d.git.commits.toLocaleString()} commits` : ''}`)}</text>`;
      langs.forEach((l, i) => {
        const h = Math.max(0.15, l.share * 5.2) * ease(prog(t, 0.4 + i * 0.25, 1.2));
        s += iso.box(i * 1.9, 0, 0, 1.2, 1.2, h, i === 0 ? pal.hl : pal.metal);
        const [x, y] = iso.p(i * 1.9 + 0.6, 1.2, 0);
        s += `<text x="${x}" y="${y + 40}" text-anchor="middle" class="st-cap">${esc(l.lang)}</text><text x="${x}" y="${y + 66}" text-anchor="middle" class="st-small">${Math.round(l.share * 100)}%</text>`;
      });
      return s;
    },
  };
}

// ───────────── architecture ─────────────
function layoutModules(mods) {
  const n = mods.length;
  const cols = Math.ceil(Math.sqrt(n));
  const order = [...mods].sort((a, b) => b.fanIn + b.fanOut - (a.fanIn + a.fanOut));
  const cells = [];
  for (let r = 0; r < cols + 1; r++) for (let c = 0; c < cols; c++) cells.push([c, r]);
  const cx = (cols - 1) / 2, cy = (Math.ceil(n / cols) - 1) / 2;
  cells.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
  const pos = new Map();
  order.forEach((m, i) => pos.set(m.id, [cells[i][0] * 3.1, cells[i][1] * 3.1]));
  return { pos, cols, rows: Math.ceil(n / cols) };
}

export function archSVG(ctx, focus = [], k = 1, opts = {}) {
  const pal = ctx.pal;
  const mods = ctx.course.analysis.modules.filter((m) => !m.test).slice(0, 14);
  const edges = ctx.course.analysis.moduleEdges.filter((e) => mods.some((m) => m.id === e.from) && mods.some((m) => m.id === e.to));
  const { pos, cols, rows } = layoutModules(mods);
  const span = Math.max(cols, rows) * 3.1;
  const scale = Math.min(52, 520 / span);
  const iso = new Iso(opts.ox ?? 700, opts.oy ?? (200 + (5 - Math.min(5, rows)) * 10), scale, pal);
  const maxLoc = Math.max(...mods.map((m) => m.loc), 1);
  const h = (m) => 0.3 + Math.sqrt(m.loc / maxLoc) * 2.4;
  let s = iso.plate(-1, -1, 0, cols * 3.1 + 0.6, rows * 3.1 + 0.6, pal.floor, { opacity: 0.6 });
  for (const e of edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    const on = focus.includes(e.from) || focus.includes(e.to);
    s += iso.line([a[0] + 0.6, a[1] + 0.6, 0.02], [b[0] + 0.6, b[1] + 0.6, 0.02], { color: on ? pal.signal : pal.line, w: on ? 2.5 : Math.min(3, 0.8 + Math.log2(1 + e.weight) * 0.4), opacity: focus.length && !on ? 0.25 : 0.7 });
    const [bx, by] = iso.p(b[0] + 0.6, b[1] + 0.6, 0.02);
    const [ax, ay] = iso.p(a[0] + 0.6, a[1] + 0.6, 0.02);
    const ang = Math.atan2(by - ay, bx - ax);
    const tx = bx - Math.cos(ang) * 26, ty = by - Math.sin(ang) * 26;
    s += `<polygon points="${tx},${ty} ${tx - Math.cos(ang - 0.4) * 10},${ty - Math.sin(ang - 0.4) * 10} ${tx - Math.cos(ang + 0.4) * 10},${ty - Math.sin(ang + 0.4) * 10}" fill="${on ? pal.signal : pal.line}" opacity="${focus.length && !on ? 0.25 : 0.8}"/>`;
  }
  const drawOrder = [...mods].sort((a, b) => (pos.get(a.id)[0] + pos.get(a.id)[1]) - (pos.get(b.id)[0] + pos.get(b.id)[1]));
  for (const m of drawOrder) {
    const [x, y] = pos.get(m.id);
    const on = focus.includes(m.id);
    const hh = h(m) * (on ? 1 : 1) * (opts.grow ? ease(clamp(k, 0, 1)) : 1);
    s += `<g data-mod="${esc(m.id)}" class="arch-mod${on ? ' on' : ''}">${iso.box(x, y, 0, 1.2, 1.2, Math.max(0.05, hh), on ? pal.hl : pal.metal, { opacity: focus.length && !on ? 0.45 : 1 })}`;
    s += iso.text(x + 0.6, y + 0.6, hh, m.name.length > 18 ? m.name.slice(0, 17) + '…' : m.name, { dy: -12, cls: on ? 'fig-label strong' : 'fig-small', opacity: focus.length && !on ? 0.55 : 1 }) + '</g>';
  }
  return s;
}

function arch(scene, ctx) {
  const focus = scene.data?.focus || [];
  const mods = ctx.course.analysis.modules;
  const names = focus.map((id) => mods.find((m) => m.id === id)).filter(Boolean);
  return {
    static: heading(scene, 'Architecture'),
    frame(t) {
      const n = names.length || 1;
      const per = (ctx.dur || 10) / n;
      const idx = Math.min(n - 1, Math.floor(t / per));
      const cur = names.length ? [names[idx].id] : [];
      if (this.T === undefined) this.T = fitTransform(archSVG(ctx, [], 1), { x: 440, y: 160, w: 800, h: 500 });
      let s = `<g transform="${this.T}">${archSVG(ctx, cur, prog(t, 0, 1.2), { grow: true })}</g>`;
      names.forEach((m, i) => {
        const on = i === idx;
        s += `<g opacity="${on ? 1 : 0.45}"><rect x="72" y="${200 + i * 112}" width="6" height="84" rx="3" fill="${on ? ctx.pal.hl : ctx.pal.rule}"/><text x="98" y="${232 + i * 112}" class="st-item">${esc(m.name)}</text><text x="98" y="${264 + i * 112}" class="st-small">${esc(`${fmt(m.loc)} lines · ${m.fileCount} file${m.fileCount === 1 ? '' : 's'}${m.fanIn ? ` · imported ${m.fanIn}×` : ''}`)}</text></g>`;
      });
      return s;
    },
  };
}

// ───────────── tree ─────────────
function tree(scene, ctx) {
  const files = (scene.data?.files || []).slice(0, 13);
  const maxLoc = Math.max(...files.map((f) => f.loc), 1);
  const root = scene.data?.root || '.';
  return {
    static: heading(scene, root === '.' ? 'Files' : `${root}/`),
    frame(t) {
      let s = '';
      files.forEach((f, i) => {
        const k = ease(prog(t, 0.2 + i * 0.12, 0.6));
        const y = 196 + i * 38;
        const rel = root !== '.' && f.path.startsWith(root + '/') ? f.path.slice(root.length + 1) : f.path;
        s += `<g opacity="${k.toFixed(2)}"><text x="${72 + (1 - k) * 20}" y="${y}" class="st-mono${f.key ? ' key' : ''}">${esc(rel.length > 52 ? '…' + rel.slice(-51) : rel)}</text>`;
        s += `<rect x="800" y="${y - 16}" width="${(320 * (f.loc / maxLoc) * k).toFixed(1)}" height="18" rx="3" fill="${f.key ? ctx.pal.hl : ctx.pal.metal}"/><text x="1196" y="${y}" text-anchor="end" class="st-small">${fmt(f.loc)}</text></g>`;
      });
      return s;
    },
  };
}

// ───────────── code ─────────────
function code(scene, ctx) {
  const d = scene.data;
  const fam = familyOf(d.lang);
  const lines = d.lines || [];
  const LH = 29, max = 15;
  const hl = d.highlights?.length ? d.highlights : [{ from: 0, to: 0, at: 0 }];
  const x0 = 72, y0 = 186, w = d.uses?.length ? 860 : 1136;
  const pal = ctx.pal;
  const lineSVG = (l) => tokenizeLine(l, fam).map(([tt, v]) => (tt === 'ws' ? esc(v) : `<tspan class="c-${tt}">${esc(v)}</tspan>`)).join('');
  const body = lines.map((l, i) => `<text x="${x0 + 74}" y="${i * LH}" class="st-code" xml:space="preserve">${lineSVG(l.length > (w > 900 ? 84 : 62) ? l.slice(0, w > 900 ? 83 : 61) + '…' : l)}</text><text x="${x0 + 52}" y="${i * LH}" text-anchor="end" class="st-ln">${d.start + i}</text>`).join('');
  const usesSVG = d.uses?.length ? `<text x="972" y="${y0 + 24}" class="st-small">used from</text>` + d.uses.slice(0, 7).map((u, i) => `<text x="972" y="${y0 + 64 + i * 36}" class="st-mono-sm">${esc(u.split('/').pop())}</text>`).join('') : '';
  return {
    static: `<text x="72" y="92" class="st-eyebrow">${esc(`${d.file}:${d.start}`)}</text><text x="72" y="138" class="st-h2 mono">${esc(d.symbol || scene.title || '')}</text>` +
      `<rect x="${x0}" y="${y0}" width="${w}" height="${max * LH + 40}" rx="14" class="code-card"/>` + usesSVG +
      `<clipPath id="codeclip"><rect x="${x0}" y="${y0}" width="${w}" height="${max * LH + 40}" rx="14"/></clipPath>`,
    frame(t) {
      const dur = ctx.dur || 10;
      let cur = hl[0];
      for (const h of hl) if (t >= h.at * dur) cur = h;
      const center = (cur.from + cur.to) / 2;
      const off = clamp(center - max / 2 + 1, 0, Math.max(0, lines.length - max));
      const sweep = ease(prog(t, cur.at * dur, 0.6));
      let s = `<g clip-path="url(#codeclip)"><g transform="translate(0 ${y0 + 34 - off * LH})">`;
      for (let i = cur.from; i <= cur.to; i++) s += `<rect x="${x0 + 66}" y="${i * LH - 21}" width="${((w - 90) * sweep).toFixed(1)}" height="${LH - 2}" rx="4" class="code-hl"/>`;
      s += body + '</g></g>';
      return s;
    },
  };
}

// ───────────── terminal ─────────────
function terminal(scene, ctx) {
  const steps = scene.data?.steps || [];
  return {
    static: heading(scene, 'In your terminal') + `<rect x="72" y="186" width="1136" height="470" rx="14" class="code-card"/><circle cx="104" cy="214" r="7" class="dot"/><circle cx="128" cy="214" r="7" class="dot"/><circle cx="152" cy="214" r="7" class="dot"/>`,
    frame(t) {
      const dur = ctx.dur || 10;
      const per = dur / Math.max(1, steps.length);
      let s = '';
      let y = 276;
      steps.forEach((st, i) => {
        const lt = t - i * per;
        if (lt < 0) return;
        s += `<text x="108" y="${y}" class="st-code c-com">${esc('# ' + st.label)}</text>`;
        y += 40;
        for (const line of st.cmd.split('\n').slice(0, 3)) {
          const k = prog(lt, 0.3, Math.max(0.6, line.length * 0.04));
          const shown = line.slice(0, Math.floor(k * line.length));
          s += `<text x="108" y="${y}" class="st-code" xml:space="preserve"><tspan class="c-kw">$ </tspan>${esc(shown)}${k < 1 && i === Math.floor(t / per) ? '<tspan class="cursor">▌</tspan>' : ''}</text>`;
          y += 38;
        }
        y += 22;
      });
      return s;
    },
  };
}

// ───────────── bullets ─────────────
function bullets(scene, ctx) {
  const items = (scene.data?.items || []).slice(0, 6);
  return {
    static: heading(scene, ''),
    frame(t) {
      const dur = ctx.dur || 8;
      let s = '';
      let y = 230;
      items.forEach((it, i) => {
        const k = ease(prog(t, 0.2 + i * Math.min(1.2, (dur * 0.6) / items.length), 0.5));
        const lines = wrap(it, 62).slice(0, 2);
        s += `<g opacity="${k.toFixed(2)}" transform="translate(${((1 - k) * 24).toFixed(1)} 0)"><rect x="72" y="${y - 22}" width="14" height="14" rx="2" fill="${i === 0 ? ctx.pal.hl : ctx.pal.metalDark}"/>` + lines.map((l, j) => `<text x="110" y="${y + j * 38}" class="st-item">${esc(l)}</text>`).join('') + '</g>';
        y += lines.length * 38 + 34;
      });
      if (scene.data?.labels?.length) s += `<text x="72" y="${Math.min(660, y + 20)}" class="st-small">${esc(scene.data.labels.slice(0, 6).map((l) => `"${l}"`).join('   '))}</text>`;
      return s;
    },
  };
}

// ───────────── flow ─────────────
function flow(scene, ctx) {
  const nodes = scene.data?.nodes || [];
  const pal = ctx.pal;
  const n = nodes.length;
  const iso = new Iso(250, 250, 50, pal);
  const P = (i) => [i * 2.8, i * 0.2];
  return {
    static: heading(scene, 'The path through the code') + iso.plate(-1, -1, 0, n * 2.8 + 0.6, 3.6, pal.floor, { opacity: 0.6 }) +
      nodes.slice(0, -1).map((_, i) => iso.line([P(i)[0] + 1.5, P(i)[1] + 0.75, 0.05], [P(i + 1)[0], P(i + 1)[1] + 0.75, 0.05], { dash: '6 6', w: 2 })).join(''),
    frame(t) {
      const dur = ctx.dur || 10;
      const per = (dur - 1) / Math.max(1, n);
      const cur = Math.min(n - 1, Math.floor(t / per));
      let s = '';
      nodes.forEach((nd, i) => {
        const [x, y] = P(i);
        const on = i === cur;
        const seen = i <= cur;
        s += iso.box(x, y, 0, 1.5, 1.5, on ? 1.6 : 1.1, on ? pal.hl : seen ? pal.metal : pal.slot);
        s += iso.text(x + 0.75, y + 0.75, on ? 1.6 : 1.1, nd.label, { dy: -14, cls: on ? 'fig-label strong' : 'fig-small' });
        if (on && nd.symbols?.length) s += iso.text(x + 0.75, y + 1.5, 0, nd.symbols.slice(0, 2).join(', '), { dy: 44, cls: 'fig-code' });
      });
      const k = ((t % per) / per);
      if (cur < n - 1) {
        const a = P(cur), b = P(cur + 1);
        const kk = ease(clamp((k - 0.5) * 2, 0, 1));
        s += iso.box(a[0] + 1.5 + (b[0] - a[0] - 1.5) * kk - 0.2, a[1] + 0.55 + (b[1] - a[1]) * kk, 0.05, 0.4, 0.4, 0.4, pal.req);
      }
      s += `<text x="72" y="640" class="st-mono">${esc(nodes[cur]?.path || '')}</text>`;
      return s;
    },
  };
}

// ───────────── deps ─────────────
function deps(scene, ctx) {
  const d = scene.data;
  const mods = ctx.course.analysis.modules;
  const center = mods.find((m) => m.id === d.center);
  const pal = ctx.pal;
  const box = (x, y, label, on) => `<rect x="${x}" y="${y}" width="260" height="64" rx="10" fill="${on ? pal.hl : pal.card}" stroke="${on ? pal.ink : pal.rule}"/><text x="${x + 130}" y="${y + 40}" text-anchor="middle" class="st-item-sm">${esc(label.length > 20 ? label.slice(0, 19) + '…' : label)}</text>`;
  return {
    static: heading(scene, 'Who talks to whom'),
    frame(t) {
      let s = box(510, 360, center?.name || d.center, true);
      const k = ease(prog(t, 0.3, 1));
      (d.ins || []).forEach((m, i) => {
        const y = 210 + i * 92;
        s += `<g opacity="${k}">${box(72, y, m.name, false)}<path d="M332 ${y + 32} C 420 ${y + 32}, 420 392, 506 392" fill="none" stroke="${pal.signal}" stroke-width="2.5"/><circle cx="506" cy="392" r="4" fill="${pal.signal}"/></g>`;
      });
      const k2 = ease(prog(t, 1.2, 1));
      (d.outs || []).forEach((m, i) => {
        const y = 210 + i * 92;
        s += `<g opacity="${k2}">${box(948, y, m.name, false)}<path d="M774 392 C 860 392, 860 ${y + 32}, 944 ${y + 32}" fill="none" stroke="${pal.ink2}" stroke-width="2.5" stroke-dasharray="6 5"/><circle cx="944" cy="${y + 32}" r="4" fill="${pal.ink2}"/></g>`;
      });
      s += `<text x="202" y="186" text-anchor="middle" class="st-small">calls in</text><text x="1078" y="186" text-anchor="middle" class="st-small">relies on</text>`;
      return s;
    },
  };
}

// ───────────── figure ─────────────
let measurer = null;
function bbox(svgInner) {
  if (typeof document === 'undefined') return null;
  if (!measurer) {
    measurer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    measurer.setAttribute('width', '1280'); measurer.setAttribute('height', '720');
    measurer.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
    document.body.appendChild(measurer);
  }
  measurer.innerHTML = `<g>${svgInner}</g>`;
  try { const b = measurer.firstChild.getBBox(); return b.width ? b : null; } catch { return null; }
}

export function fitTransform(inner, box) {
  const b = bbox(inner);
  if (!b) return '';
  const k = Math.min(box.w / b.width, box.h / b.height, 1.35);
  const tx = box.x + (box.w - b.width * k) / 2 - b.x * k;
  const ty = box.y + (box.h - b.height * k) / 2 - b.y * k;
  return `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${k.toFixed(3)})`;
}

function figure(scene, ctx) {
  const f = makeFigure(scene.data.figure, scene.data, ctx.pal);
  const sample = [0.5, 2, 4, 6].map((t) => f.frame(t).split('<!--RO-->')[0]).join('');
  const T = fitTransform(f.static + sample, { x: 60, y: 170, w: 860, h: 420 });
  return {
    static: `<text x="72" y="92" class="st-eyebrow">As a machine</text><text x="72" y="138" class="st-h2">${esc(scene.title)}</text>` + `<g class="fig" transform="${T}">${f.static}</g>`,
    frame(t) { const [body, ro = ''] = f.frame(t).split('<!--RO-->'); return `<g class="fig" transform="${T}">${body}</g>${ro}`; },
  };
}

export const SCENES = { title, stats, arch, tree, code, terminal, bullets, flow, deps, figure };

export function makeScene(scene, ctx) {
  const fn = SCENES[scene.kind] || bullets;
  return fn(scene, ctx);
}

export { W, H };
