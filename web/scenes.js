// Cinematic scene renderers. Each scene is { static, frame(t) }; frame depends only on local time t,
// so any moment can be rendered exactly (seeking, thumbnails, future video export).
import { esc, tokenizeLine, familyOf } from './hl.js';
import { Iso, makeFigure, clamp, ease, prog } from './figures.js';
import { makeFigure as makeMachine } from './machine/figure.js';

const W = 1280, H = 720;

// The stage is always "night drafting table", whatever the app theme.
export const STAGE = {
  ink: '#EAF0FA', ink2: '#A3B1CC', ink3: '#62708C', rule: 'rgba(140,170,230,0.22)', card: 'rgba(14,22,40,0.86)',
  hl: '#F7C04A', signal: '#5CE1E6', ok: '#5BE49B', bad: '#FF6B9A', violet: '#9B8CFF',
  metal: '#2A3B62', metalDark: '#18233F', floor: '#0E1730', slot: '#1C2947', item: '#4A6AB3', req: '#5CE1E6',
  line: 'rgba(150,185,245,0.38)', code: '#0A1020', paper: '#070C18', glass: 'rgba(17,27,48,0.78)', glassStroke: 'rgba(150,180,240,0.20)',
};

export function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n).trim() || d);
  return {
    ink: v('--ink', '#1b2433'), ink2: v('--ink-2', '#556274'), ink3: v('--ink-3', '#7d899a'), rule: v('--rule', '#cdd4dd'), card: v('--sheet', '#f8f9fb'), paper: v('--paper', '#edf0f3'),
    hl: v('--hl', '#f2c14e'), signal: v('--signal', '#2b5fd9'), ok: v('--ok', '#2e8b57'), bad: v('--bad', '#c2410c'),
    metal: v('--fig-metal', '#c9d1db'), metalDark: v('--fig-metal-dark', '#8e9aab'), floor: v('--fig-floor', '#e3e8ee'), slot: v('--fig-slot', '#dfe4ea'),
    item: v('--fig-item', '#9fb4d9'), req: v('--fig-req', '#5b7fc7'), line: v('--fig-line', 'rgba(27,36,51,.55)'), code: v('--code-bg', '#1d2533'), light: true,
  };
}

export const STAGE_DEFS = `
<radialGradient id="bgGrad" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#14203C"/><stop offset=".55" stop-color="#0A1226"/><stop offset="1" stop-color="#050913"/></radialGradient>
<radialGradient id="vignette" cx="50%" cy="50%" r="72%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
<radialGradient id="auroraA" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#3B5BDB" stop-opacity=".38"/><stop offset="1" stop-color="#3B5BDB" stop-opacity="0"/></radialGradient>
<radialGradient id="auroraB" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#F7C04A" stop-opacity=".16"/><stop offset="1" stop-color="#F7C04A" stop-opacity="0"/></radialGradient>
<radialGradient id="auroraC" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#5CE1E6" stop-opacity=".18"/><stop offset="1" stop-color="#5CE1E6" stop-opacity="0"/></radialGradient>
<linearGradient id="hlBar" x1="0" x2="1"><stop offset="0" stop-color="#F7C04A" stop-opacity=".38"/><stop offset="1" stop-color="#F7C04A" stop-opacity=".06"/></linearGradient>
<linearGradient id="glassGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A2848" stop-opacity=".92"/><stop offset="1" stop-color="#0D1528" stop-opacity=".92"/></linearGradient>
<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="bigGlow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="16" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="softShadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#000" flood-opacity=".55"/></filter>
<pattern id="dotGrid" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1.1" fill="#6F86B8" opacity=".22"/></pattern>`;

const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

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

// Seeded dust motes and slow aurora, drawn behind every scene.
const motes = Array.from({ length: 46 }, (_, i) => {
  const r = (n) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x); };
  return { x: r(1) * W, y: r(2) * H, s: 0.6 + r(3) * 1.8, v: 4 + r(4) * 12, ph: r(5) * 6.28, o: 0.15 + r(6) * 0.45 };
});
export function backdrop(T) {
  let s = `<rect width="${W}" height="${H}" fill="url(#bgGrad)"/><rect width="${W}" height="${H}" fill="url(#dotGrid)" opacity=".55"/>`;
  s += `<ellipse cx="${300 + Math.sin(T * 0.07) * 120}" cy="${210 + Math.cos(T * 0.05) * 60}" rx="520" ry="300" fill="url(#auroraA)"/>`;
  s += `<ellipse cx="${1000 + Math.cos(T * 0.06) * 140}" cy="${520 + Math.sin(T * 0.08) * 70}" rx="460" ry="280" fill="url(#auroraC)"/>`;
  s += `<ellipse cx="${760 + Math.sin(T * 0.045) * 200}" cy="${120 + Math.sin(T * 0.09) * 40}" rx="380" ry="200" fill="url(#auroraB)"/>`;
  for (const m of motes) {
    const y = (m.y - T * m.v + H * 10) % H;
    const x = m.x + Math.sin(T * 0.3 + m.ph) * 14;
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${m.s}" fill="#BFD3FF" opacity="${(m.o * (0.6 + 0.4 * Math.sin(T * 0.8 + m.ph))).toFixed(2)}"/>`;
  }
  return s;
}

// ── shared building blocks ──
function eyebrow(text, t, x = 72, y = 86) {
  const k = ease(prog(t, 0.05, 0.6));
  return `<g opacity="${k}" transform="translate(${(1 - k) * -16} 0)"><rect x="${x}" y="${y - 15}" width="22" height="3" rx="1.5" fill="${STAGE.hl}" filter="url(#glow)"/><text x="${x + 34}" y="${y - 6}" class="sx-eyebrow">${esc(text || '')}</text></g>`;
}
function headline(text, t, x = 72, y = 136, cls = 'sx-h2', max = 40, start = 0.15) {
  return wrap(text, max).slice(0, 2).map((l, i) => {
    const k = ease(prog(t, start + i * 0.12, 0.7));
    return `<text x="${x}" y="${y + i * 50}" class="${cls}" opacity="${k}" transform="translate(0 ${((1 - k) * 18).toFixed(1)})">${esc(l)}</text>`;
  }).join('');
}
function pill(cx, cy, label, t, o = {}) {
  const size = o.size || 22;
  const w = Math.max(120, label.length * size * 0.62 + 56);
  const h = size + 30;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
  const c = o.color || STAGE.hl;
  return `<g transform="translate(${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)})"><rect x="-6" y="-6" width="${w + 12}" height="${h + 12}" rx="${(h + 12) / 2}" fill="${c}" opacity="${(0.10 + pulse * 0.12).toFixed(2)}" filter="url(#bigGlow)"/><rect width="${w}" height="${h}" rx="${h / 2}" fill="#0B1326" stroke="${c}" stroke-width="2"/><circle cx="${h / 2}" cy="${h / 2}" r="6" fill="${c}" filter="url(#glow)"/><text x="${w / 2 + 10}" y="${h / 2 + size * 0.36}" text-anchor="middle" class="sx-token" style="font-size:${size}px">${esc(label)}</text></g>`;
}
function glassCard(x, y, w, h, o = {}) {
  return `<g filter="url(#softShadow)"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r || 18}" fill="url(#glassGrad)" stroke="${o.stroke || STAGE.glassStroke}" stroke-width="${o.sw || 1.2}"/></g>${o.accent ? `<rect x="${x + 22}" y="${y}" width="${w - 44}" height="3" rx="1.5" fill="${o.accent}" filter="url(#glow)"/>` : ''}`;
}

// ───────────── hook ─────────────
function hook(scene) {
  const d = scene.data || {};
  const q = wrap(d.question || scene.title, 34).slice(0, 4);
  const tokenY = 250;
  const qY = 380 - (q.length - 1) * 4;
  return {
    static: '',
    frame(t) {
      let s = eyebrow(d.eyebrow || scene.title, t, 72, 92);
      const k = ease(prog(t, 0.2, 0.9));
      for (let r = 0; r < 3; r++) {
        const ph = (t * 18 + r * 30) % 46;
        const rr = 70 + r * 46 + ph;
        s += `<ellipse cx="640" cy="${tokenY}" rx="${(rr * 2.1).toFixed(1)}" ry="${(rr * 0.62).toFixed(1)}" fill="none" stroke="${STAGE.hl}" stroke-opacity="${(0.22 * k * (1 - ph / 46)).toFixed(3)}" stroke-width="1.5"/>`;
      }
      if (d.hero) s += `<g opacity="${k}" transform="translate(0 ${((1 - k) * 20).toFixed(1)})">${pill(640, tokenY, d.hero, t, { size: d.hero.length > 22 ? 22 : 28 })}</g>`;
      q.forEach((l, i) => {
        const kk = ease(prog(t, 0.7 + i * 0.22, 0.8));
        s += `<text x="640" y="${qY + i * 62}" text-anchor="middle" class="sx-question" opacity="${kk}" transform="translate(0 ${((1 - kk) * 24).toFixed(1)})">${esc(l)}</text>`;
      });
      if (d.subtitle) {
        const kk = ease(prog(t, 1.6 + q.length * 0.2, 0.8));
        // the subtitle stays above the captions; a long question leaves no room for it
        wrap(d.subtitle, 78).slice(0, 2).filter((_, i) => qY + q.length * 62 + 26 + i * 32 <= 545).forEach((l, i) => { s += `<text x="640" y="${qY + q.length * 62 + 26 + i * 32}" text-anchor="middle" class="sx-sub" opacity="${(kk * 0.9).toFixed(2)}">${esc(l)}</text>`; });
      }
      return s;
    },
  };
}

// ───────────── stats ─────────────
function stats(scene, ctx) {
  const d = scene.data;
  const iso = new Iso(880, 470, 50, STAGE);
  const langs = d.languages || [];
  return {
    static: '',
    frame(t) {
      let s = eyebrow('By the numbers', t) + headline(scene.title, t);
      const rows = [[d.totals.loc, 'lines of code', STAGE.hl], [d.totals.codeFiles, 'source files', STAGE.signal], [d.totals.symbols, 'functions, classes & types', STAGE.violet]];
      rows.forEach(([v, l, c], i) => {
        const k = ease(prog(t, 0.4 + i * 0.35, 1.6));
        const y = 270 + i * 128;
        s += `<g opacity="${ease(prog(t, 0.3 + i * 0.35, 0.5))}"><text x="72" y="${y}" class="sx-num">${fmt(Math.round(v * k))}</text><rect x="74" y="${y + 18}" width="${(220 * k).toFixed(1)}" height="4" rx="2" fill="${c}" filter="url(#glow)"/><text x="74" y="${y + 50}" class="sx-cap">${esc(l)}</text></g>`;
      });
      s += iso.plate(-1.2, -1.2, 0, langs.length * 2 + 1.4, 3.4, '#0F1A33', { opacity: 0.9, stroke: STAGE.rule });
      langs.forEach((l, i) => {
        const h = Math.max(0.15, l.share * 5.6) * ease(prog(t, 0.8 + i * 0.3, 1.4));
        s += iso.box(i * 2, 0, 0, 1.25, 1.25, h, i === 0 ? STAGE.hl : [STAGE.signal, STAGE.violet, STAGE.item][i % 3], { glow: true });
        const [x, y] = iso.p(i * 2 + 0.62, 1.25, 0);
        s += `<text x="${x}" y="${y + 44}" text-anchor="middle" class="sx-cap">${esc(l.lang)}</text><text x="${x}" y="${y + 70}" text-anchor="middle" class="sx-small">${Math.round(l.share * 100)}%</text>`;
      });
      if (d.git) s += `<text x="72" y="668" class="sx-small">${esc(`${d.git.branch || ''} @ ${d.git.short}${d.git.commits ? ` · ${d.git.commits.toLocaleString()} commits` : ''}`)}</text>`;
      return s;
    },
  };
}

// ───────────── cast ─────────────
function cast(scene, ctx) {
  const members = (scene.data?.members || []).slice(0, 5);
  const n = members.length || 1;
  const gap = 22;
  const cw = Math.min(300, (W - 144 - gap * (n - 1)) / n);
  const x0 = (W - (cw * n + gap * (n - 1))) / 2;
  const maxLoc = Math.max(...members.map((m) => m.loc), 1);
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      const per = (dur - 0.6) / n;
      const idx = Math.min(n - 1, Math.max(0, Math.floor((t - 0.6) / per)));
      let s = eyebrow(scene.data?.map ? 'The map' : 'Meet the cast', t) + headline(scene.title, t, 72, 136, 'sx-h2', 48);
      members.forEach((m, i) => {
        const k = ease(prog(t, 0.3 + i * 0.12, 0.7));
        const on = i === idx;
        const sc = on ? 1.04 : 1;
        const x = x0 + i * (cw + gap);
        const y = 230;
        const h = 340;
        s += `<g opacity="${(k * (on ? 1 : 0.55)).toFixed(2)}" transform="translate(${x + cw / 2} ${y + h / 2 + (1 - k) * 30}) scale(${sc}) translate(${-(x + cw / 2)} ${-(y + h / 2)})">`;
        s += glassCard(x, y, cw, h, { accent: on ? STAGE.hl : STAGE.ink3, stroke: on ? 'rgba(247,192,74,.55)' : STAGE.glassStroke });
        const bh = 18 + (m.loc / maxLoc) * 74;
        s += `<rect x="${x + 24}" y="${y + 120 - bh}" width="12" height="${bh}" rx="3" fill="${on ? STAGE.hl : STAGE.item}" ${on ? 'filter="url(#glow)"' : ''}/>`;
        s += `<text x="${x + 48}" y="${y + 118}" class="sx-small">${fmt(m.loc)} lines${m.hub ? ' · hub' : ''}</text>`;
        wrap(m.name, Math.floor(cw / 15)).slice(0, 2).forEach((l, j) => { s += `<text x="${x + 24}" y="${y + 172 + j * 36}" class="sx-card-title">${esc(l)}</text>`; });
        wrap(m.role, Math.floor(cw / 10.5)).slice(0, 4).forEach((l, j) => { s += `<text x="${x + 24}" y="${y + 240 + j * 26}" class="sx-card-body">${esc(l)}</text>`; });
        s += '</g>';
      });
      return s;
    },
  };
}

// ───────────── journey ─────────────
function journey(scene, ctx) {
  const stops = (scene.data?.stops || []).slice(0, 6);
  const n = stops.length;
  const pts = stops.map((_, i) => [150 + (i * (W - 300)) / Math.max(1, n - 1), 430 + Math.sin((i / Math.max(1, n - 1)) * Math.PI * 1.6) * 70]);
  let d = n ? `M ${pts[0][0]} ${pts[0][1]}` : '';
  for (let i = 1; i < n; i++) { const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; const mx = (x0 + x1) / 2; d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`; }
  const at = (u) => {
    const seg = Math.min(n - 2, Math.floor(u * (n - 1)));
    const lt = u * (n - 1) - seg;
    const [x0, y0] = pts[seg]; const [x1, y1] = pts[seg + 1]; const mx = (x0 + x1) / 2;
    const b = (a, c1, c2, e, k) => (1 - k) ** 3 * a + 3 * (1 - k) ** 2 * k * c1 + 3 * (1 - k) * k * k * c2 + k ** 3 * e;
    return [b(x0, mx, mx, x1, lt), b(y0, y0, y1, y1, lt)];
  };
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      let s = eyebrow('The route', t) + headline(scene.title, t);
      if (n < 2) return s;
      const u = ease(clamp((t - 1.2) / Math.max(2, dur - 2.6), 0, 1));
      s += `<path d="${d}" fill="none" stroke="${STAGE.rule}" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round"/>`;
      s += `<path d="${d}" fill="none" stroke="${STAGE.hl}" stroke-width="3.5" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${(1 - u).toFixed(4)}" filter="url(#glow)"/>`;
      stops.forEach((st, i) => {
        const [x, y] = pts[i];
        const reached = u >= i / (n - 1) - 0.001;
        const k = ease(prog(t, 0.3 + i * 0.15, 0.6));
        const r = reached ? 15 : 11;
        s += `<g opacity="${k}">${reached ? `<circle cx="${x}" cy="${y}" r="${r + 14}" fill="${STAGE.hl}" opacity=".16" filter="url(#bigGlow)"/>` : ''}<circle cx="${x}" cy="${y}" r="${r}" fill="${reached ? STAGE.hl : '#0E1730'}" stroke="${reached ? STAGE.hl : STAGE.ink3}" stroke-width="2.5" ${reached ? 'filter="url(#glow)"' : ''}/>`;
        const above = i % 2 === 0;
        const ly = above ? y - 44 : y + 56;
        s += `<text x="${x}" y="${ly}" text-anchor="middle" class="${reached ? 'sx-stop on' : 'sx-stop'}">${esc(st.label.length > 22 ? st.label.slice(0, 21) + '…' : st.label)}</text>`;
        if (st.sub) s += `<text x="${x}" y="${ly + (above ? -28 : 28)}" text-anchor="middle" class="sx-small">${esc(st.sub.length > 30 ? st.sub.slice(0, 29) + '…' : st.sub)}</text>`;
        s += '</g>';
      });
      if (scene.data?.token) {
        const [tx, ty] = at(u);
        s += `<g transform="translate(0 -48)">${pill(tx, ty, scene.data.token, t, { size: 17, color: STAGE.signal })}</g><circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="7" fill="${STAGE.signal}" filter="url(#glow)"/>`;
      }
      return s;
    },
  };
}

// ───────────── code ─────────────
function code(scene, ctx) {
  const d = scene.data;
  const fam = familyOf(d.lang);
  const lines = d.lines || [];
  const LH = 30, max = 13;
  const hl = d.highlights?.length ? d.highlights : [{ from: 0, to: 0, at: 0 }];
  const notes = d.notes || [];
  const x0 = 72, y0 = 168, w = 800, hgt = max * LH + 70;
  const lineSVG = (l) => tokenizeLine(l, fam).map(([tt, v]) => (tt === 'ws' ? esc(v) : `<tspan class="c-${tt}">${esc(v)}</tspan>`)).join('');
  const clip = (l) => (l.length > 64 ? l.slice(0, 63) + '…' : l);
  const body = lines.map((l, i) => `<text x="${x0 + 70}" y="${i * LH}" class="sx-code" xml:space="preserve">${lineSVG(clip(l))}</text><text x="${x0 + 50}" y="${i * LH}" text-anchor="end" class="sx-ln">${d.start + i}</text>`).join('');
  const file = d.file.split('/').slice(-2).join('/');
  const cid = `cc${Math.random().toString(36).slice(2, 8)}`;
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      let cur = hl[0], ci = 0;
      hl.forEach((h, i) => { if (t >= h.at * dur) { cur = h; ci = i; } });
      const center = (cur.from + cur.to) / 2;
      const target = clamp(center - max / 2 + 1, 0, Math.max(0, lines.length - max));
      const prevH = hl[Math.max(0, ci - 1)];
      const prevT = clamp((prevH.from + prevH.to) / 2 - max / 2 + 1, 0, Math.max(0, lines.length - max));
      const off = prevT + (target - prevT) * ease(prog(t, cur.at * dur, 0.9));
      const enter = ease(prog(t, 0.1, 0.8));
      const zoom = 1 + 0.03 * ease(prog(t, 0.6, dur));
      let s = eyebrow(d.symbolKind || 'code', t) + `<text x="72" y="136" class="sx-h2 mono" opacity="${ease(prog(t, 0.15, 0.7))}">${esc(d.symbol || scene.title)}</text>`;
      s += `<g opacity="${enter}" transform="translate(${x0 + w / 2} ${y0 + hgt / 2}) scale(${(zoom * (0.97 + 0.03 * enter)).toFixed(4)}) translate(${-(x0 + w / 2)} ${(-(y0 + hgt / 2) + (1 - enter) * 24).toFixed(1)})">`;
      s += `<g filter="url(#softShadow)"><rect x="${x0}" y="${y0}" width="${w}" height="${hgt}" rx="16" fill="${STAGE.code}" stroke="${STAGE.glassStroke}"/></g>`;
      s += `<path d="M${x0 + 16} ${y0} h${w - 32} a16 16 0 0 1 16 16 v28 h-${w} v-28 a16 16 0 0 1 16 -16z" fill="#111A30"/>`;
      s += ['#FF6B9A', '#F7C04A', '#5BE49B'].map((c, i) => `<circle cx="${x0 + 26 + i * 20}" cy="${y0 + 22}" r="6" fill="${c}" opacity=".85"/>`).join('');
      s += `<rect x="${x0 + 96}" y="${y0 + 8}" width="${Math.min(380, file.length * 9.5 + 40)}" height="36" rx="8" fill="${STAGE.code}"/><text x="${x0 + 116}" y="${y0 + 31}" class="sx-file">${esc(file)}</text>`;
      s += `<clipPath id="${cid}"><rect x="${x0}" y="${y0 + 46}" width="${w}" height="${hgt - 52}"/></clipPath><g clip-path="url(#${cid})"><g transform="translate(0 ${(y0 + 80 - off * LH).toFixed(1)})">`;
      const sweep = ease(prog(t, cur.at * dur, 0.55));
      for (let i = cur.from; i <= cur.to; i++) s += `<rect x="${x0 + 60}" y="${i * LH - 21}" width="${((w - 76) * sweep).toFixed(1)}" height="${LH - 3}" rx="5" fill="url(#hlBar)"/><rect x="${x0 + 60}" y="${i * LH - 21}" width="3" height="${LH - 3}" fill="${STAGE.hl}" opacity="${sweep}"/>`;
      s += body + '</g></g></g>';
      const note = notes.filter((n) => t >= n.at * dur + 0.3).pop();
      if (note) {
        const nk = ease(prog(t, note.at * dur + 0.3, 0.6));
        const ly = clamp(y0 + 80 + (note.line - off) * LH - 8, y0 + 70, y0 + hgt - 40);
        const nx = x0 + w + 36;
        const lines2 = wrap(note.text, 22).slice(0, 3);
        s += `<g opacity="${nk}" transform="translate(${((1 - nk) * 20).toFixed(1)} 0)"><path d="M ${x0 + w - 6} ${ly} L ${nx - 4} ${ly}" stroke="${STAGE.hl}" stroke-width="2" stroke-dasharray="4 5"/><circle cx="${x0 + w - 6}" cy="${ly}" r="5" fill="${STAGE.hl}" filter="url(#glow)"/>${glassCard(nx, ly - 30, 290, 28 + lines2.length * 30, { accent: STAGE.hl, r: 12 })}${lines2.map((l, i) => `<text x="${nx + 20}" y="${ly + 6 + i * 30}" class="sx-note">${esc(l)}</text>`).join('')}</g>`;
      } else if (d.uses?.length) {
        const k = ease(prog(t, 1, 0.6));
        s += `<g opacity="${k}"><text x="${x0 + w + 36}" y="${y0 + 30}" class="sx-small">Used from</text>${d.uses.slice(0, 6).map((u, i) => `<text x="${x0 + w + 36}" y="${y0 + 66 + i * 34}" class="sx-mono-sm">${esc(u.split('/').pop())}</text>`).join('')}</g>`;
      }
      return s;
    },
  };
}

// ───────────── terminal ─────────────
function terminal(scene, ctx) {
  const steps = scene.data?.steps || [];
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      const per = (dur - 0.8) / Math.max(1, steps.length);
      const enter = ease(prog(t, 0.1, 0.7));
      let s = eyebrow('In your terminal', t) + headline(scene.title, t);
      s += `<g opacity="${enter}" transform="translate(0 ${((1 - enter) * 24).toFixed(1)})"><g filter="url(#softShadow)"><rect x="140" y="180" width="1000" height="470" rx="16" fill="${STAGE.code}" stroke="${STAGE.glassStroke}"/></g>`;
      s += ['#FF6B9A', '#F7C04A', '#5BE49B'].map((c, i) => `<circle cx="${168 + i * 20}" cy="204" r="6" fill="${c}" opacity=".85"/>`).join('') + `<text x="640" y="210" text-anchor="middle" class="sx-small">terminal</text>`;
      let y = 266;
      steps.forEach((st, i) => {
        const lt = t - 0.5 - i * per;
        if (lt < 0) return;
        s += `<text x="180" y="${y}" class="sx-code c-com" opacity="${ease(prog(lt, 0, 0.4))}">${esc('# ' + st.label)}</text>`;
        y += 38;
        const line = st.cmd.split('\n')[0];
        const k = prog(lt, 0.35, Math.max(0.6, line.length * 0.035));
        const typing = k < 1;
        s += `<text x="180" y="${y}" class="sx-code-lg" xml:space="preserve"><tspan fill="${STAGE.hl}">❯ </tspan>${esc(line.slice(0, Math.floor(k * line.length)))}${typing || Math.floor(t * 2) % 2 ? `<tspan fill="${STAGE.hl}">▍</tspan>` : ''}</text>`;
        if (!typing) s += `<text x="1100" y="${y}" text-anchor="end" fill="${STAGE.ok}" class="sx-code" opacity="${ease(prog(lt, 0.55 + line.length * 0.035, 0.4))}" filter="url(#glow)">✓</text>`;
        y += 56;
      });
      return s + '</g>';
    },
  };
}

// ───────────── takeaways ─────────────
function takeaways(scene, ctx) {
  const lead = scene.data?.lead ? wrap(scene.data.lead, 62).slice(0, 3) : null;
  const items = (scene.data?.items || []).slice(0, lead ? 3 : 5);
  const top = lead ? 200 + lead.length * 40 + 60 : 200;
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 8;
      let s = eyebrow(lead ? 'What this explains' : 'Takeaways', t) + headline(scene.title, t);
      if (lead) {
        const k = ease(prog(t, 0.3, 0.7));
        s += `<g opacity="${k}"><rect x="72" y="190" width="4" height="${lead.length * 40 + 8}" rx="2" fill="${STAGE.hl}" filter="url(#glow)"/>${lead.map((l, i) => `<text x="100" y="${222 + i * 40}" class="sx-item" style="font-size:28px">${esc(l)}</text>`).join('')}</g>`;
      }
      const t0 = lead ? 1.6 : 0.5;
      const step = Math.min(1.4, (dur * 0.7 - (t0 - 0.5)) / Math.max(1, items.length));
      const curI = Math.floor((t - t0) / step);
      items.forEach((it, i) => {
        const k = ease(prog(t, t0 + i * step, 0.6));
        const y = top + i * 88;
        const on = i === curI;
        const lines = wrap(it, 58).slice(0, 2);
        s += `<g opacity="${k}" transform="translate(${((1 - k) * 40).toFixed(1)} 0)">${glassCard(72, y, 860, 72, { r: 14, stroke: on ? 'rgba(247,192,74,.5)' : undefined })}<circle cx="112" cy="${y + 36}" r="14" fill="${on ? STAGE.hl : '#1B2A4A'}" stroke="${STAGE.hl}" stroke-width="1.5" ${on ? 'filter="url(#glow)"' : ''}/><path d="M 105 ${y + 36} l 5 5 l 9 -10" fill="none" stroke="${on ? '#0B1326' : STAGE.hl}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>${lines.map((l, j) => `<text x="146" y="${y + (lines.length === 1 ? 44 : 32 + j * 28)}" class="sx-item">${esc(l)}</text>`).join('')}</g>`;
      });
      if (scene.data?.labels?.length) s += `<text x="990" y="226" class="sx-small">Search for</text>` + scene.data.labels.slice(0, 7).map((l, i) => `<text x="990" y="${262 + i * 34}" class="sx-mono-sm" opacity="${ease(prog(t, 1 + i * 0.15, 0.5))}">"${esc(l.length > 18 ? l.slice(0, 17) + '…' : l)}"</text>`).join('');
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
  const dark = !pal.light;
  const mods = ctx.course.analysis.modules.filter((m) => !m.test).slice(0, 14);
  const edges = ctx.course.analysis.moduleEdges.filter((e) => mods.some((m) => m.id === e.from) && mods.some((m) => m.id === e.to));
  const { pos, cols, rows } = layoutModules(mods);
  const span = Math.max(cols, rows) * 3.1;
  const scale = Math.min(52, 520 / span);
  const iso = new Iso(opts.ox ?? 700, opts.oy ?? (200 + (5 - Math.min(5, rows)) * 10), scale, pal);
  const maxLoc = Math.max(...mods.map((m) => m.loc), 1);
  const h = (m) => 0.3 + Math.sqrt(m.loc / maxLoc) * 2.4;
  const T = opts.t || 0;
  let s = iso.plate(-1, -1, 0, cols * 3.1 + 0.6, rows * 3.1 + 0.6, dark ? '#0E1730' : pal.floor, { opacity: dark ? 0.95 : 0.6, stroke: dark ? STAGE.rule : undefined });
  for (const e of edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    const on = focus.includes(e.from) || focus.includes(e.to);
    const col = on ? (dark ? STAGE.hl : pal.signal) : dark ? 'rgba(120,160,230,.35)' : pal.line;
    const [ax, ay] = iso.p(a[0] + 0.6, a[1] + 0.6, 0.02);
    const [bx, by] = iso.p(b[0] + 0.6, b[1] + 0.6, 0.02);
    const w = on ? 2.6 : Math.min(3, 0.9 + Math.log2(1 + e.weight) * 0.4);
    s += `<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${col}" stroke-width="${w}" opacity="${focus.length && !on ? 0.3 : 0.85}"/>`;
    if (dark) s += `<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${on ? STAGE.hl : STAGE.signal}" stroke-width="${w + 1}" stroke-dasharray="3 22" stroke-dashoffset="${(-T * 40).toFixed(1)}" stroke-linecap="round" opacity="${focus.length && !on ? 0.25 : 0.9}"/>`;
    const ang = Math.atan2(by - ay, bx - ax);
    const tx = bx - Math.cos(ang) * 24, ty = by - Math.sin(ang) * 24;
    s += `<polygon points="${tx.toFixed(1)},${ty.toFixed(1)} ${(tx - Math.cos(ang - 0.4) * 10).toFixed(1)},${(ty - Math.sin(ang - 0.4) * 10).toFixed(1)} ${(tx - Math.cos(ang + 0.4) * 10).toFixed(1)},${(ty - Math.sin(ang + 0.4) * 10).toFixed(1)}" fill="${col}" opacity="${focus.length && !on ? 0.3 : 0.9}"/>`;
  }
  const drawOrder = [...mods].sort((a, b) => (pos.get(a.id)[0] + pos.get(a.id)[1]) - (pos.get(b.id)[0] + pos.get(b.id)[1]));
  for (const m of drawOrder) {
    const [x, y] = pos.get(m.id);
    const on = focus.includes(m.id);
    const hh = h(m) * (opts.grow ? ease(clamp(k, 0, 1)) : 1);
    s += `<g data-mod="${esc(m.id)}" class="arch-mod${on ? ' on' : ''}">${iso.box(x, y, 0, 1.2, 1.2, Math.max(0.05, hh), on ? pal.hl : pal.metal, { opacity: focus.length && !on ? 0.5 : 1, glow: on && dark })}`;
    s += iso.text(x + 0.6, y + 0.6, hh, m.name.length > 18 ? m.name.slice(0, 17) + '…' : m.name, { dy: -12, cls: on ? 'fig-label strong' : 'fig-small', opacity: focus.length && !on ? 0.6 : 1 }) + '</g>';
  }
  return s;
}

function arch(scene, ctx) {
  const focus = scene.data?.focus || [];
  const sctx = { ...ctx, pal: STAGE };
  let T = null;
  return {
    static: '',
    frame(t) {
      if (T === null) T = fitTransform(archSVG(sctx, [], 1), { x: 120, y: 170, w: 1040, h: 470 });
      return eyebrow('Architecture', t) + headline(scene.title, t) + `<g transform="${T}">${archSVG(sctx, focus, prog(t, 0.2, 1.4), { grow: true, t })}</g>`;
    },
  };
}

// ───────────── tree ─────────────
function tree(scene) {
  const files = (scene.data?.files || []).slice(0, 11);
  const maxLoc = Math.max(...files.map((f) => f.loc), 1);
  const root = scene.data?.root || '.';
  return {
    static: '',
    frame(t) {
      let s = eyebrow(root === '.' ? 'Files' : `${root}/`, t) + headline(scene.title, t);
      files.forEach((f, i) => {
        const k = ease(prog(t, 0.4 + i * 0.1, 0.6));
        const y = 214 + i * 42;
        const rel = root !== '.' && f.path.startsWith(root + '/') ? f.path.slice(root.length + 1) : f.path;
        s += `<g opacity="${k}" transform="translate(${((1 - k) * 24).toFixed(1)} 0)"><rect x="72" y="${y - 26}" width="1136" height="36" rx="8" fill="${f.key ? 'rgba(247,192,74,.07)' : 'rgba(255,255,255,.02)'}"/><text x="92" y="${y}" class="sx-mono${f.key ? ' key' : ''}">${esc(rel.length > 54 ? '…' + rel.slice(-53) : rel)}</text>`;
        s += `<rect x="760" y="${y - 15}" width="${(360 * (f.loc / maxLoc) * k).toFixed(1)}" height="12" rx="6" fill="${f.key ? STAGE.hl : STAGE.item}" ${f.key ? 'filter="url(#glow)"' : ''}/><text x="1190" y="${y}" text-anchor="end" class="sx-small">${fmt(f.loc)}</text></g>`;
      });
      return s;
    },
  };
}

// ───────────── deps ─────────────
function deps(scene, ctx) {
  const d = scene.data;
  const center = ctx.course.analysis.modules.find((m) => m.id === d.center);
  const node = (x, y, label, on, o = 1) => `<g opacity="${o}">${glassCard(x, y, 270, 70, { accent: on ? STAGE.hl : null, stroke: on ? 'rgba(247,192,74,.6)' : STAGE.glassStroke, r: 14 })}<text x="${x + 135}" y="${y + 45}" text-anchor="middle" class="${on ? 'sx-card-title' : 'sx-item'}">${esc(label.length > 18 ? label.slice(0, 17) + '…' : label)}</text></g>`;
  return {
    static: '',
    frame(t) {
      let s = eyebrow('Connections', t) + headline(scene.title, t);
      const flow = (x1, y1, x2, y2, col, k, rev) => {
        const p = `M${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;
        return `<path d="${p}" fill="none" stroke="${col}" stroke-opacity=".35" stroke-width="2.5" opacity="${k}"/><path d="${p}" fill="none" stroke="${col}" stroke-width="3.5" stroke-dasharray="4 26" stroke-dashoffset="${((rev ? 1 : -1) * t * 50).toFixed(1)}" stroke-linecap="round" filter="url(#glow)" opacity="${k}"/>`;
      };
      const k1 = ease(prog(t, 0.4, 0.8)), k2 = ease(prog(t, 1.2, 0.8));
      (d.ins || []).forEach((m, i) => { const y = 200 + i * 92; s += flow(342, y + 35, 505, 420, STAGE.signal, k1) + node(72, y, m.name, false, k1); });
      (d.outs || []).forEach((m, i) => { const y = 200 + i * 92; s += flow(775, 420, 938, y + 35, STAGE.violet, k2) + node(938, y, m.name, false, k2); });
      s += node(505, 385, center?.name || d.center, true);
      s += `<text x="207" y="660" text-anchor="middle" class="sx-small" opacity="${k1}">calls in</text><text x="1073" y="660" text-anchor="middle" class="sx-small" opacity="${k2}">relies on</text>`;
      return s;
    },
  };
}

// ───────────── figure ─────────────
function figure(scene) {
  const f = makeFigure(scene.data.figure, scene.data, STAGE);
  const sample = [0.5, 2, 4, 6].map((t) => f.frame(t).split('<!--RO-->')[0]).join('');
  const T = fitTransform(f.static + sample, { x: 70, y: 180, w: 840, h: 430 });
  return {
    static: '',
    frame(t) {
      const [body, ro = ''] = f.frame(t).split('<!--RO-->');
      const k = ease(prog(t, 0.1, 0.9));
      return eyebrow('As a machine', t) + headline(scene.title, t) + `<g opacity="${k}" transform="translate(0 ${((1 - k) * 20).toFixed(1)})"><g class="fig" transform="${T}">${f.static}${body}</g></g><g opacity="${ease(prog(t, 0.8, 0.6))}">${ro}</g>`;
    },
  };
}

// Width of a line of stage text, measured with the font the stage actually uses.
let measureCtx = null;
function textWidth(text, font) {
  if (typeof document === 'undefined') return text.length * 11;
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const fam = getComputedStyle(document.documentElement).getPropertyValue('--ui').trim() || 'sans-serif';
  measureCtx.font = `${font} ${fam}`;
  return measureCtx.measureText(text).width;
}

// When does the correction land? With a cast, when the second voice starts. In a stream of thought,
// on the thought after the wrong guess is caught (the third line). Uses recorded timings when there are any.
function revealTime(scene, dur, fallback = 0.45) {
  const lead = scene.lead || 0;
  const lines = scene.lines;
  const solo = lines?.length && lines.every((l) => l.who === lines[0].who);
  const k = !lines?.length ? -1 : solo ? Math.min(2, lines.length - 1) : lines.findIndex((l) => l.who !== 'hero');
  const sents = scene.audio?.sentences;
  if (sents?.length) {
    const head = k > 0 ? lines[k].text.split(/\s+/).slice(0, 3).join(' ') : null;
    const s = head ? sents.find((x) => x.text.startsWith(head)) : !lines ? sents.find((x) => /^Not quite\b/.test(x.text)) : null;
    if (s) return lead + s.start;
  }
  if (lines?.length) {
    const words = lines.map((l) => l.text.split(/\s+/).length);
    const before = words.slice(0, Math.max(0, k)).reduce((a, b) => a + b, 0);
    return k > 0 ? (before / words.reduce((a, b) => a + b, 0)) * dur : dur * fallback;
  }
  const n = scene.narration || '';
  const i = n.indexOf('Not quite.');
  return i > 0 ? (i / n.length) * (dur - (scene.pause || 0)) : dur * fallback;
}

// ───────────── predict: a question, then time to think ─────────────
function predict(scene, ctx) {
  const d = scene.data || {};
  const q = wrap(d.question || scene.title, 34).slice(0, 3);
  const opts = (d.options || []).slice(0, 4);
  const pause = scene.pause || 2.5;
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      let s = eyebrow('Your guess', t);
      const qy = opts.length ? 230 : 300;
      q.forEach((l, i) => {
        const k = ease(prog(t, 0.2 + i * 0.18, 0.7));
        s += `<text x="640" y="${qy + i * 62}" text-anchor="middle" class="sx-question" opacity="${k}" transform="translate(0 ${((1 - k) * 22).toFixed(1)})">${esc(l)}</text>`;
      });
      if (opts.length) {
        const gap = 20, w = Math.min(270, (W - 144 - gap * (opts.length - 1)) / opts.length);
        const x0 = (W - (w * opts.length + gap * (opts.length - 1))) / 2;
        opts.forEach((o, i) => {
          const k = ease(prog(t, 0.9 + i * 0.15, 0.6));
          const x = x0 + i * (w + gap), y = qy + q.length * 62 + 40;
          const label = o.length > 22 ? o.slice(0, 21) + '…' : o;
          s += `<g opacity="${k}" transform="translate(0 ${((1 - k) * 18).toFixed(1)})">${glassCard(x, y, w, 76, { r: 14 })}<text x="${x + 22}" y="${y + 47}" class="sx-small">${String.fromCharCode(65 + i)}</text><text x="${x + 48}" y="${y + 47}" class="sx-item">${esc(label)}</text></g>`;
        });
      }
      // a ring that fills while the viewer thinks
      const start = Math.max(0.5, dur - pause - 0.4);
      const k = clamp((t - start) / pause, 0, 1);
      if (t > start - 0.4) {
        const r = 30, cx = 640, cy = opts.length ? 600 : 560, C = 2 * Math.PI * r;
        const o = ease(prog(t, start - 0.4, 0.4));
        s += `<g opacity="${o}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${STAGE.rule}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${STAGE.hl}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - k)).toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/><text x="${cx}" y="${cy + 7}" text-anchor="middle" class="sx-small" style="fill:${STAGE.ink}">think</text></g>`;
      }
      return s;
    },
  };
}

// ───────────── contrast: the common guess, struck through, and what really happens ─────────────
function contrast(scene, ctx) {
  const d = scene.data || {};
  const wrongL = wrap(d.wrong, 30).slice(0, 6);
  const rightL = wrap(d.right, 30).slice(0, 7);
  return {
    static: '',
    frame(t) {
      const dur = ctx.dur || 10;
      const at = Math.max(1.2, revealTime(scene, dur));
      let s = eyebrow('Before we go on', t) + headline(scene.title, t);
      const x1 = 72, x2 = 664, y = 196, w = 544, h = 330;
      const k1 = ease(prog(t, 0.3, 0.7));
      const strike = ease(prog(t, at - 0.2, 0.7));
      s += `<g opacity="${(k1 * (1 - strike * 0.45)).toFixed(2)}" transform="translate(0 ${((1 - k1) * 20).toFixed(1)})">${glassCard(x1, y, w, h, { r: 18 })}`;
      s += `<text x="${x1 + 32}" y="${y + 52}" class="sx-cap">The common guess</text>`;
      wrongL.forEach((l, i) => { s += `<text x="${x1 + 32}" y="${y + 112 + i * 40}" class="sx-item">${esc(l)}</text>`; });
      if (strike > 0) wrongL.forEach((l, i) => { const lw = Math.min(w - 64, textWidth(l, '600 25px')); s += `<rect x="${x1 + 32}" y="${y + 103 + i * 40}" width="${(lw * clamp(strike * wrongL.length - i, 0, 1)).toFixed(1)}" height="3" rx="1.5" fill="${STAGE.bad}"/>`; });
      s += `<g opacity="${strike}"><text x="${x1 + w - 32}" y="${y + 52}" text-anchor="end" class="sx-cap" style="fill:${STAGE.bad}">✕  Not quite</text></g></g>`;
      const k2 = ease(prog(t, at, 0.8));
      s += `<g opacity="${k2}" transform="translate(${((1 - k2) * 30).toFixed(1)} 0)">${glassCard(x2, y, w, h, { r: 18, accent: STAGE.hl, stroke: 'rgba(247,192,74,.5)' })}`;
      s += `<text x="${x2 + 32}" y="${y + 52}" class="sx-cap" style="fill:${STAGE.hl}">✓  What really happens</text>`;
      rightL.forEach((l, i) => { s += `<text x="${x2 + 32}" y="${y + 112 + i * 40}" class="sx-item">${esc(l)}</text>`; });
      return s + '</g>';
    },
  };
}

// ───────────── check: one question that only understanding can answer ─────────────
function check(scene, ctx = {}) {
  const d = scene.data || {};
  const q = wrap(d.q || scene.title, 36).slice(0, 3);
  // In the player the options are real buttons laid over the stage; stills draw them.
  const opts = ctx.interactive ? [] : (d.options || []).slice(0, 4);
  return {
    static: '',
    frame(t) {
      let s = eyebrow('Check yourself', t);
      q.forEach((l, i) => {
        const k = ease(prog(t, 0.2 + i * 0.15, 0.7));
        s += `<text x="72" y="${170 + i * 58}" class="sx-question" style="font-size:44px" opacity="${k}">${esc(l)}</text>`;
      });
      opts.forEach((o, i) => {
        const k = ease(prog(t, 0.8 + i * 0.15, 0.6));
        const y = 170 + q.length * 58 + 30 + i * 84;
        const lines = wrap(o, 70).slice(0, 2);
        s += `<g opacity="${k}">${glassCard(72, y, 900, 68, { r: 14 })}<text x="104" y="${y + 43}" class="sx-cap" style="fill:${STAGE.hl}">${String.fromCharCode(65 + i)}</text>${lines.map((l, j) => `<text x="146" y="${y + (lines.length === 1 ? 43 : 30 + j * 26)}" class="sx-item" style="font-size:${lines.length === 1 ? 24 : 20}px">${esc(l)}</text>`).join('')}</g>`;
      });
      return s;
    },
  };
}

// ───────────── episode: the title card for a story episode ─────────────
export function portrait(cx, cy, r, person, { speaking = false, t = 0 } = {}) {
  const ring = speaking ? `<circle cx="${cx}" cy="${cy}" r="${r + 6 + Math.sin(t * 6) * 1.5}" fill="none" stroke="${person.color}" stroke-width="2.5" opacity=".9"/>` : '';
  return `${ring}<circle cx="${cx}" cy="${cy}" r="${r}" fill="#0B1326" stroke="${person.color}" stroke-width="2"/><circle cx="${cx}" cy="${cy - r * 0.22}" r="${r * 0.3}" fill="${person.color}" opacity=".85"/><path d="M ${cx - r * 0.56} ${cy + r * 0.62} a ${r * 0.56} ${r * 0.5} 0 0 1 ${r * 1.12} 0" fill="${person.color}" opacity=".85"/>`;
}
function episode(scene) {
  const d = scene.data || {};
  const title = wrap(d.title || '', 26).slice(0, 2);
  const cast = d.cast || [];
  return {
    static: '',
    frame(t) {
      let s = '';
      const k0 = ease(prog(t, 0.1, 0.7));
      s += `<text x="640" y="190" text-anchor="middle" class="sx-cap" opacity="${k0}">${esc(d.season || '')}</text>`;
      s += `<text x="640" y="236" text-anchor="middle" class="sx-eyebrow" opacity="${k0}">Episode ${d.n}</text>`;
      title.forEach((l, i) => { const k = ease(prog(t, 0.35 + i * 0.15, 0.8)); s += `<text x="640" y="${318 + i * 66}" text-anchor="middle" class="sx-question" style="font-size:60px" opacity="${k}" transform="translate(0 ${((1 - k) * 20).toFixed(1)})">${esc(l)}</text>`; });
      const k2 = ease(prog(t, 0.9, 0.7));
      s += `<text x="640" y="${318 + title.length * 66 + 10}" text-anchor="middle" class="sx-sub" opacity="${k2}">${esc(`${d.day || ''}, ${d.time || ''}${d.set ? ` · ${d.set}` : ''}`)}</text>`;
      const n = cast.length, gap = 300, x0 = 640 - ((n - 1) * gap) / 2;
      cast.forEach((p, i) => {
        const k = ease(prog(t, 1.2 + i * 0.15, 0.6));
        const x = x0 + i * gap, y = 560;
        s += `<g opacity="${k}">${portrait(x - 70, y, 26, p)}<text x="${x - 32}" y="${y - 2}" class="sx-item" style="font-size:21px">${esc(p.name)}</text><text x="${x - 32}" y="${y + 24}" class="sx-small" style="font-size:15px">${esc(p.role.length > 24 ? p.role.slice(0, 23) + '…' : p.role)}</text></g>`;
      });
      return s;
    },
  };
}

// ───────────── older course formats ─────────────
const title = (scene) => hook({ ...scene, data: { eyebrow: scene.data?.eyebrow, question: scene.title, subtitle: scene.data?.subtitle } });
function flow(scene, ctx) { return journey({ ...scene, data: { stops: (scene.data?.nodes || []).map((n) => ({ label: n.label, sub: (n.symbols || []).join(', '), path: n.path })) } }, ctx); }

// A machine: an imagined physical object drawn live from its design (see web/machine/figure.js).
function machine(scene, ctx) {
  const f = makeMachine(scene.data.machine, { dur: ctx.dur || scene.dur || 16, sceneTitle: scene.title, card: { x: 36, y: 22, w: 1208, h: 528 } });
  return { static: '', paper: true, frame: (t) => `<rect class="mk-page" width="${W}" height="${H}"/>${f.frame(t)}` };
}

export const SCENES = { hook, stats, cast, journey, code, terminal, takeaways, arch, tree, deps, figure, title, bullets: takeaways, flow, predict, contrast, check, episode, machine };

export function makeScene(scene, ctx) {
  return (SCENES[scene.kind] || takeaways)(scene, ctx);
}

/** A whole frame (background + scene) as one SVG string: used for thumbnails. */
export function stillFrame(scene, course, t) {
  const r = makeScene(scene, { pal: STAGE, course, dur: scene.dur });
  if (r.paper) return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="still paper" data-paper="${paperTheme()}">${r.frame(scene.dur ? scene.dur * 0.5 : 8)}</svg>`;
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="still"><defs>${STAGE_DEFS}</defs>${backdrop(t)}${r.static}${r.frame(t)}<rect width="${W}" height="${H}" fill="url(#vignette)"/></svg>`;
}
/** Machine figures follow the app's look: dark paper in the dark look, light paper otherwise. */
export const paperTheme = () => (typeof document !== 'undefined' && document.documentElement.dataset.skin === 'theater' ? 'dark' : 'light');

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

export { W, H };
