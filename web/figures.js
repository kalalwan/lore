// Mechanism figures. Each is a small deterministic model drawn in isometric SVG:
// frame(t) depends only on t, so any moment can be rendered (or exported) exactly.
import { esc } from './hl.js';

const C30 = Math.cos(Math.PI / 6);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const prog = (t, a, d) => clamp((t - a) / d, 0, 1);
const lerp = (a, b, k) => a + (b - a) * k;
const L3 = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];

function hex(c) { c = c.replace('#', ''); if (c.length === 3) c = [...c].map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); }
export function shade(c, k) {
  const [r, g, b] = hex(c);
  const t = k > 0 ? 255 : 0;
  const a = Math.abs(k);
  return `rgb(${Math.round(r + (t - r) * a)},${Math.round(g + (t - g) * a)},${Math.round(b + (t - b) * a)})`;
}

export class Iso {
  constructor(ox, oy, s, pal) { this.ox = ox; this.oy = oy; this.s = s; this.pal = pal; }
  p(x, y, z = 0) { return [this.ox + (x - y) * C30 * this.s, this.oy + (x + y) * 0.5 * this.s - z * this.s]; }
  pts(arr) { return arr.map((q) => this.p(...q).map((v) => v.toFixed(1)).join(',')).join(' '); }
  box(x, y, z, w, d, h, color, o = {}) {
    const P = (a, b, c) => [x + a * w, y + b * d, z + c * h];
    const stroke = o.stroke || this.pal.line;
    const op = o.opacity != null ? ` opacity="${o.opacity}"` : '';
    const sw = o.sw || 1;
    const top = this.pts([P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)]);
    const left = this.pts([P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)]);
    const right = this.pts([P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)]);
    const bright = o.glow || (!this.pal.light && [this.pal.hl, this.pal.ok, this.pal.bad, this.pal.req].includes(color));
    const dark = !this.pal.light;
    const topFill = shade(color, dark ? 0.18 : 0.28);
    const edge = dark ? (bright ? shade(color, 0.45) : 'rgba(160,190,250,0.28)') : stroke;
    return `<g${op}${bright ? ' filter="url(#glow)"' : ''}><polygon points="${left}" fill="${color}" stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round"/><polygon points="${right}" fill="${shade(color, dark ? -0.35 : -0.2)}" stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round"/><polygon points="${top}" fill="${topFill}" stroke="${dark ? shade(color, 0.5) : stroke}" stroke-width="${dark ? 1.3 : sw}" stroke-linejoin="round"/></g>`;
  }
  plate(x, y, z, w, d, color, o = {}) {
    let g = '';
    if (!this.pal.light && !o.dash && w > 3 && d > 2) {
      for (let i = 1; i < w; i += 1) g += this.line([x + i, y, z], [x + i, y + d, z], { color: 'rgba(120,160,240,0.07)', w: 1 });
      for (let j = 1; j < d; j += 1) g += this.line([x, y + j, z], [x + w, y + j, z], { color: 'rgba(120,160,240,0.07)', w: 1 });
    }
    return `<polygon points="${this.pts([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]])}" fill="${color === this.pal.floor && !this.pal.light ? '#0D1630' : color}" stroke="${o.stroke || this.pal.line}" stroke-width="${o.sw || 1}" ${o.dash ? `stroke-dasharray="${o.dash}"` : ''} opacity="${o.opacity ?? 1}"/>${g}`;
  }
  line(a, b, o = {}) {
    const [x1, y1] = this.p(...a); const [x2, y2] = this.p(...b);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${o.color || this.pal.line}" stroke-width="${o.w || 1.5}" ${o.dash ? `stroke-dasharray="${o.dash}"` : ''} stroke-linecap="round" opacity="${o.opacity ?? 1}"/>`;
  }
  text(x, y, z, s, o = {}) {
    const [px, py] = this.p(x, y, z);
    return `<text x="${(px + (o.dx || 0)).toFixed(1)}" y="${(py + (o.dy || 0)).toFixed(1)}" text-anchor="${o.anchor || 'middle'}" class="${o.cls || 'fig-label'}" ${o.fill ? `fill="${o.fill}"` : ''} opacity="${o.opacity ?? 1}">${esc(s)}</text>`;
  }
  callout(x, y, z, s, dx, dy, o = {}) {
    const [px, py] = this.p(x, y, z);
    const tx = px + dx; const ty = py + dy;
    return `<g class="callout" opacity="${o.opacity ?? 1}"><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.5" fill="${this.pal.ink}"/><polyline points="${px.toFixed(1)},${py.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)} ${(tx + (dx < 0 ? -14 : 14)).toFixed(1)},${ty.toFixed(1)}" fill="none" stroke="${this.pal.ink}" stroke-width="1" opacity=".55"/><text x="${(tx + (dx < 0 ? -18 : 18)).toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="${dx < 0 ? 'end' : 'start'}" class="fig-callout">${esc(s)}</text></g>`;
  }
  ellipse(x, y, z, r, o = {}) {
    const [px, py] = this.p(x, y, z);
    return `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="${(r * C30 * this.s * 1.41).toFixed(1)}" ry="${(r * 0.5 * this.s * 1.41).toFixed(1)}" fill="${o.fill || 'none'}" stroke="${o.stroke || this.pal.line}" stroke-width="${o.w || 1.5}" opacity="${o.opacity ?? 1}" ${o.dash ? `stroke-dasharray="${o.dash}"` : ''}/>`;
  }
}

function readout(pal, rows, x = 952, y = 92) {
  const h = 46 + rows.length * 32;
  let s = `<!--RO--><g class="readout"><g filter="url(#softShadow)"><rect x="${x}" y="${y}" width="284" height="${h}" rx="14" fill="${pal.light ? pal.card : 'url(#glassGrad)'}" stroke="${pal.light ? pal.rule : 'rgba(150,180,240,.22)'}"/></g><rect x="${x + 20}" y="${y}" width="244" height="3" rx="1.5" fill="${pal.hl}"/><text x="${x + 18}" y="${y + 27}" class="ro-title">Live readout</text><circle cx="${x + 266}" cy="${y + 21}" r="4" fill="${pal.ok}"/>`;
  rows.forEach(([k, v, hl], i) => {
    const yy = y + 56 + i * 32;
    s += `<text x="${x + 18}" y="${yy}" class="ro-k">${esc(k)}</text><text x="${x + 266}" y="${yy}" text-anchor="end" class="ro-v" ${hl ? `fill="${hl}"` : ''}>${esc(v)}</text>`;
  });
  return s + '</g>';
}

function pick(params, re, d, lo, hi) {
  for (const [k, v] of Object.entries(params || {})) if (re.test(k)) return clamp(Math.round(v), lo, hi);
  return d;
}
function pickRaw(params, re) {
  for (const [k, v] of Object.entries(params || {})) if (re.test(k)) return [k, v];
  return null;
}

function along(pts, times, t) {
  if (t <= times[0]) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    if (t <= times[i]) return L3(pts[i - 1], pts[i], ease((t - times[i - 1]) / (times[i] - times[i - 1])));
  }
  return pts[pts.length - 1];
}

function cube(iso, at, color, label, size = 0.62, o = {}) {
  const h = size / 2;
  let s = iso.box(at[0] - h, at[1] - h, at[2], size, size, size, color, o);
  if (label) s += iso.text(at[0], at[1], at[2] + size, label, { dy: -8, cls: 'fig-tag', opacity: o.opacity });
  return s;
}

// ───────────────────────── cache ─────────────────────────
function cache({ iso, pal, params }) {
  const N = pick(params, /size|capacity|max|entries/i, 4, 3, 6);
  const ttl = pickRaw(params, /ttl|expir/i);
  const keys = 'ABACBDAEBAFCAB'.split('');
  const events = [];
  let shelf = new Array(N).fill(null);
  const order = [];
  let t = 0.6, hits = 0, misses = 0;
  for (const k of keys) {
    const before = shelf.slice();
    const idx = shelf.indexOf(k);
    if (idx >= 0) {
      hits++;
      order.splice(order.indexOf(k), 1); order.push(k);
      events.push({ k, hit: true, slot: idx, t0: t, dur: 2, before, after: shelf.slice(), hits, misses });
      t += 2.1;
    } else {
      misses++;
      let slot = shelf.indexOf(null);
      let evicted = null;
      if (slot < 0) { evicted = order.shift(); slot = shelf.indexOf(evicted); }
      shelf[slot] = k; order.push(k);
      events.push({ k, hit: false, slot, evicted, t0: t, dur: 4, before, after: shelf.slice(), hits, misses });
      t += 4.1;
    }
  }
  const period = t + 1;
  const slotPos = (i) => [i * 1.1 + 0.55, 0.55, 0.32];
  const src = [N * 1.1 + 2.2, -0.4];
  const req = [-3.2, 0.55, 0];
  const stat = [
    iso.plate(-4.5, -1.5, 0, N * 1.1 + 9.5, 4, pal.floor, { opacity: 0.7 }),
    iso.box(-0.15, 0, 0, N * 1.1 + 0.3, 1.1, 0.3, pal.metal),
    ...Array.from({ length: N }, (_, i) => iso.plate(i * 1.1 + 0.12, 0.12, 0.31, 0.86, 0.86, pal.slot, { dash: '3 3' })),
    iso.box(src[0], src[1], 0, 2.4, 1.9, 2.6, pal.metalDark),
    iso.box(req[0] - 0.6, req[1] - 0.6, 0, 1.2, 1.2, 0.5, pal.metal),
    iso.callout(src[0] + 2.4, src[1] + 0.2, 2.2, 'slow source', 60, -40),
    iso.callout(0, 1.1, 0.3, `cache · ${N} slots`, -60, 50),
    iso.callout(req[0], req[1] + 0.6, 0.5, 'caller', -60, 40),
  ].join('');
  return {
    period,
    static: stat,
    frame(tt) {
      const tl = tt % period;
      let ev = events[0];
      for (const e of events) if (tl >= e.t0) ev = e;
      const lt = tl - ev.t0;
      let s = '';
      const done = lt > ev.dur;
      const contents = (ev.hit || lt > 2.6) ? ev.after : ev.before;
      contents.forEach((k, i) => {
        if (!k) return;
        if (!ev.hit && i === ev.slot && lt < 3.2 && !done) return;
        const flash = ev.hit && i === ev.slot && lt > 0.7 && lt < 1.4;
        s += cube(iso, slotPos(i), flash ? pal.ok : pal.item, k);
      });
      if (!ev.hit && ev.evicted && lt > 2.2 && lt < 3.4) {
        const k = prog(lt, 2.2, 1.2);
        const p = slotPos(ev.slot);
        s += cube(iso, [p[0], p[1] + k * 1.6, p[2] - k * 0.8], pal.bad, ev.evicted, 0.62, { opacity: (1 - k).toFixed(2) });
      }
      if (!done) {
        let pos;
        if (ev.hit) pos = along([req, slotPos(ev.slot), slotPos(ev.slot), req], [0, 0.7, 1.3, 2], lt);
        else pos = along([req, [slotPos(ev.slot)[0], 1.8, 0], [src[0] + 1.2, 1.8, 0], [src[0] + 1.2, 1.8, 0], slotPos(ev.slot), slotPos(ev.slot), req], [0, 0.6, 1.5, 2.0, 3.0, 3.3, 4], lt);
        const col = ev.hit ? (lt > 0.7 ? pal.ok : pal.req) : lt > 2.0 ? pal.ok : lt > 0.6 ? pal.bad : pal.req;
        s += cube(iso, pos, col, ev.k, 0.5);
        const [lx, ly] = iso.p(...slotPos(ev.slot), 1.4);
        if (lt > 0.5 && lt < 1.6) s += `<text x="${lx}" y="${ly - 20}" text-anchor="middle" class="fig-big" fill="${ev.hit ? pal.ok : pal.bad}">${ev.hit ? 'hit' : 'miss'}</text>`;
      }
      const rate = ev.hits + ev.misses ? Math.round((ev.hits / (ev.hits + ev.misses)) * 100) : 0;
      s += readout(pal, [['request', `get("${ev.k}")`], ['result', ev.hit ? 'hit' : 'miss', ev.hit ? pal.ok : pal.bad], ['hits / misses', `${ev.hits} / ${ev.misses}`], ['hit rate', `${rate}%`], ...(ttl ? [[ttl[0], String(ttl[1])]] : [])]);
      return s;
    },
  };
}

// ───────────────────────── queue ─────────────────────────
function queue({ iso, pal, params, labels }) {
  const W = pick(params, /worker|concurren|thread|parallel/i, 2, 1, 4);
  const jobs = [];
  const arrivals = [0.4, 1.0, 1.5, 1.9, 2.2, 2.5, 4.5, 6.8, 7.2, 7.5, 7.8, 8.1, 10.5, 12.2];
  const workFree = new Array(W).fill(0);
  const travel = 2.4;
  arrivals.forEach((a, i) => {
    const ready = a + travel;
    let w = 0;
    for (let j = 1; j < W; j++) if (workFree[j] < workFree[w]) w = j;
    const start = Math.max(ready, workFree[w]);
    const dur = 2.2 + ((i * 7) % 5) * 0.35;
    workFree[w] = start + dur;
    jobs.push({ i, a, ready, start, end: start + dur, w, label: labels?.[i % (labels.length || 1)] || `job ${i + 1}` });
  });
  const period = Math.max(...jobs.map((j) => j.end)) + 1.5;
  const beltLen = 7;
  const wy = (w) => -0.2 + w * (2.6 / Math.max(1, W - 1 || 1)) - (W === 1 ? -1 : 0);
  const stat = [
    iso.plate(-4, -2, 0, 16, 6, pal.floor, { opacity: 0.7 }),
    iso.box(-3.5, 0.6, 0, 2, 1.6, 1.8, pal.metalDark),
    iso.box(-1.5, 0.9, 0, beltLen, 1, 0.45, pal.metal),
    ...Array.from({ length: 14 }, (_, i) => iso.line([-1.5 + i * 0.5, 0.9, 0.46], [-1.5 + i * 0.5, 1.9, 0.46], { opacity: 0.35, w: 1 })),
    ...Array.from({ length: W }, (_, w) => iso.box(beltLen + 0.5, wy(w) + 0.4, 0, 1.6, 1.4, 1.2, pal.metal)),
    iso.callout(-3.5, 1.4, 1.8, 'producers add jobs', -50, -50),
    iso.callout(2, 1.9, 0.45, 'the queue', -40, 60),
    iso.callout(beltLen + 2.1, wy(0) + 0.4, 1.2, `${W} worker${W > 1 ? 's' : ''}`, 60, -50),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      let s = '';
      const waiting = jobs.filter((j) => j.a <= t && j.start > t);
      const busy = jobs.filter((j) => j.start <= t && j.end > t);
      const done = jobs.filter((j) => j.end <= t).length;
      waiting.sort((a, b) => a.a - b.a).forEach((j, qi) => {
        const along_ = Math.min(prog(t, j.a, travel) * (beltLen - 0.6), beltLen - 0.6 - (waiting.filter((x) => x.a < j.a && t >= x.ready).length) * 0.75);
        const x = -1.2 + Math.max(0, along_);
        s += cube(iso, [x + 0.3, 1.4, 0.46], pal.item, null, 0.55);
      });
      for (let w = 0; w < W; w++) {
        const j = busy.find((x) => x.w === w);
        const lit = !!j;
        s += iso.box(beltLen + 0.8, wy(w) + 0.7, 1.2, 1, 0.8, 0.12, lit ? pal.hl : pal.slot);
        if (j) {
          const k = prog(t, j.start, j.end - j.start);
          s += cube(iso, [beltLen + 1.3, wy(w) + 1.1, 1.32], pal.req, null, 0.5);
          const [px, py] = iso.p(beltLen + 1.3, wy(w) + 1.1, 2.3);
          s += `<rect x="${px - 26}" y="${py - 16}" width="52" height="5" rx="2.5" fill="${pal.slot}"/><rect x="${px - 26}" y="${py - 16}" width="${(52 * k).toFixed(1)}" height="5" rx="2.5" fill="${pal.ok}"/>`;
        }
      }
      s += readout(pal, [['waiting', String(waiting.length), waiting.length > 3 ? pal.bad : null], ['in progress', `${busy.length} / ${W}`], ['done', String(done), pal.ok]]);
      return s;
    },
  };
}

// ─────────────────────── rate limit ───────────────────────
function ratelimit({ iso, pal, params }) {
  const cap = pick(params, /capacity|burst|limit|max|size/i, 6, 3, 10);
  const rate = pick(params, /rate|refill|per/i, 1, 1, 4);
  const arrivals = [1, 2.2, 3, 5, 5.25, 5.5, 5.75, 6, 6.25, 6.5, 6.75, 7, 7.25, 10.5, 12, 13.5];
  const period = 16;
  const sim = (t) => {
    let tokens = cap, last = 0, ok = 0, rej = 0;
    const res = [];
    for (const a of arrivals) {
      if (a > t) break;
      tokens = Math.min(cap, tokens + (a - last) * rate * 0.5); last = a;
      if (tokens >= 1) { tokens -= 1; ok++; res.push({ a, ok: true }); } else { rej++; res.push({ a, ok: false }); }
    }
    tokens = Math.min(cap, tokens + (t - last) * rate * 0.5);
    return { tokens, ok, rej, res };
  };
  const stat = [
    iso.plate(-4, -2, 0, 13, 6, pal.floor, { opacity: 0.7 }),
    iso.box(0, 0, 0, 2.2, 2.2, 0.25, pal.metal),
    iso.box(0, 0, 0.25, 2.2, 0.15, 1.9, pal.metal, { opacity: 0.55 }),
    iso.box(0, 0, 0.25, 0.15, 2.2, 1.9, pal.metal, { opacity: 0.55 }),
    iso.box(0.7, 0.7, 3.4, 0.8, 0.8, 0.6, pal.metalDark),
    iso.box(4.5, 0.6, 0, 1.6, 1.4, 1.6, pal.metal),
    iso.callout(1.1, 1.1, 4, `refills ${rate} per tick`, 70, -30),
    iso.callout(2.2, 2.2, 1.2, `bucket · ${cap} tokens`, 70, 40),
    iso.callout(6.1, 1.3, 1.6, 'handler', 60, -20),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const st = sim(t);
      let s = '';
      const whole = Math.floor(st.tokens);
      for (let i = 0; i < whole; i++) s += iso.box(0.25 + (i % 3) * 0.6, 0.25 + Math.floor(i / 3 % 3) * 0.6, 0.25 + Math.floor(i / 9) * 0.5, 0.5, 0.5, 0.45, pal.hl);
      const drip = (t * rate * 0.5) % 1;
      s += cube(iso, [1.1, 1.1, 3.3 - drip * 2.4], pal.hl, null, 0.3, { opacity: (1 - drip * 0.6).toFixed(2) });
      for (const r of st.res) {
        const lt = t - r.a;
        if (lt > 1.6) continue;
        let pos;
        if (r.ok) pos = along([[-3, 1.1, 0], [1.1, 2.6, 0], [5.3, 1.3, 0]], [0, 0.6, 1.6], lt);
        else pos = along([[-3, 1.1, 0], [0.4, 2.8, 0], [-2.6, 3.4, 0]], [0, 0.6, 1.6], lt);
        s += cube(iso, pos, r.ok ? pal.ok : pal.bad, r.ok ? null : '429', 0.42, { opacity: lt > 1.2 ? (1 - (lt - 1.2) / 0.4).toFixed(2) : 1 });
      }
      s += readout(pal, [['tokens', `${st.tokens.toFixed(1)} / ${cap}`], ['allowed', String(st.ok), pal.ok], ['rejected', String(st.rej), st.rej ? pal.bad : null]]);
      return s;
    },
  };
}

// ───────────────────────── pool ─────────────────────────
function pool({ iso, pal, params }) {
  const N = pick(params, /pool|size|max|conn/i, 4, 2, 6);
  const arrivals = [0.5, 1.2, 1.6, 2.0, 2.3, 2.6, 2.9, 5.5, 6, 8.5, 9, 9.3, 9.6, 9.9];
  const free = new Array(N).fill(0);
  const reqs = arrivals.map((a, i) => {
    let p = 0; for (let j = 1; j < N; j++) if (free[j] < free[p]) p = j;
    const start = Math.max(a + 0.8, free[p]);
    const dur = 2.2 + (i % 3) * 0.6;
    free[p] = start + dur + 0.6;
    return { a, start, end: start + dur, p, i };
  });
  const period = Math.max(...reqs.map((r) => r.end)) + 2;
  const plugX = (p) => p * 1.2;
  const stat = [
    iso.plate(-4.5, -2, 0, 15, 6.5, pal.floor, { opacity: 0.7 }),
    iso.box(-0.3, 0, 0, N * 1.2 + 0.2, 1.4, 0.8, pal.metal),
    iso.box(-0.3, -3, 0, N * 1.2 + 0.2, 1.2, 2.2, pal.metalDark),
    ...Array.from({ length: N }, (_, p) => iso.line([plugX(p) + 0.3, 0.7, 0.8], [plugX(p) + 0.3, -1.8, 1.2], { opacity: 0.4, dash: '4 4' })),
    iso.callout(N * 1.2, 1.4, 0.8, `${N} open connections`, 70, 50),
    iso.callout(N * 1.2, -2.4, 2.2, 'database', 70, -40),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      let s = '';
      const waiting = reqs.filter((r) => r.a <= t && r.start > t);
      const busy = reqs.filter((r) => r.start <= t && r.end > t);
      for (let p = 0; p < N; p++) {
        const r = busy.find((x) => x.p === p);
        s += iso.box(plugX(p), 0.25, 0.8, 0.6, 0.6, 0.5, r ? pal.hl : pal.slot);
        if (r) s += iso.line([plugX(p) + 0.3, 0.55, 1.3], [plugX(p) + 0.3, -1.8, 1.9], { color: pal.hl, w: 3 });
      }
      waiting.forEach((r, i) => s += cube(iso, [-2.2 - i * 0.7, 2.8, 0], pal.req, null, 0.5));
      busy.forEach((r) => s += cube(iso, [plugX(r.p) + 0.3, 1.9, 0], pal.ok, null, 0.45));
      s += readout(pal, [['in use', `${busy.length} / ${N}`, busy.length === N ? pal.bad : null], ['waiting', String(waiting.length), waiting.length ? pal.bad : null], ['served', String(reqs.filter((r) => r.end <= t).length), pal.ok]]);
      return s;
    },
  };
}

// ─────────────────────── pipeline ───────────────────────
function pipeline({ iso, pal, labels }) {
  const names = (labels?.length ? labels.slice(0, 4) : ['logger', 'auth', 'parse body']).map((l) => l.replace(/^(app|router|this)\./, '').slice(0, 14));
  const stations = [...names, 'handler'];
  const n = stations.length;
  const gap = 2.7;
  const reqs = [0, 1, 2].map((i) => ({ i, t0: 0.5 + i * (n * 1.6 + 1.5), stop: i === 1 ? Math.min(1, n - 2) : null }));
  const per = n * 1.6 + 1.5;
  const period = reqs.length * per + 0.5;
  const sx = (k) => k * gap;
  const stat = [
    iso.plate(-3, -1.5, 0, n * gap + 5, 5, pal.floor, { opacity: 0.7 }),
    iso.box(-2, 0.9, 0, n * gap + 2.5, 0.6, 0.2, pal.metal),
    ...stations.map((nm, k) => iso.box(sx(k), 0, 0, 1.4, 1.4, k === n - 1 ? 1.8 : 1.2, k === n - 1 ? pal.metalDark : pal.metal)),
    ...stations.map((nm, k) => iso.text(sx(k) + 0.7, 0.7, (k === n - 1 ? 1.8 : 1.2) + 0.2, nm, { dy: -14, cls: 'fig-label' })),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      let s = '';
      const r = reqs.filter((x) => t >= x.t0).pop() || reqs[0];
      const lt = t - r.t0;
      const stopAt = r.stop;
      let pos, phase = 'in', at = 0;
      const legIn = 0.8;
      const inEnd = (stopAt != null ? stopAt + 1 : n) * legIn;
      if (lt < inEnd) { at = Math.min(n - 1, Math.floor(lt / legIn)); pos = [sx(at) + 0.7 - (1 - (lt % legIn) / legIn) * (at === 0 ? 2 : gap) * (lt % legIn < legIn ? 1 : 0), 1.2, 0.2]; phase = 'in'; pos[0] = lerp(at === 0 ? -1.5 : sx(at - 1) + 0.7, sx(at) + 0.7, ease((lt % legIn) / legIn)); }
      else if (stopAt != null) { const k = prog(lt, inEnd, 1.2); pos = [lerp(sx(stopAt) + 0.7, -1.8, ease(k)), 1.2 + k * 1.4, 0.2]; phase = 'stopped'; at = stopAt; }
      else { const lt2 = lt - inEnd; const k = Math.min(n - 1, Math.floor(lt2 / 0.5)); at = n - 1 - k; pos = [lerp(sx(Math.max(0, at)) + 0.7, at === 0 ? -1.8 : sx(at - 1) + 0.7, ease((lt2 % 0.5) / 0.5)), 1.2, 0.2]; phase = 'out'; }
      if (lt >= 0 && lt < per - 0.3) {
        s += iso.box(sx(at) + 0.2, 0.2, (at === n - 1 ? 1.8 : 1.2), 1, 1, 0.1, phase === 'stopped' ? pal.bad : pal.hl);
        s += cube(iso, pos, phase === 'out' ? pal.ok : phase === 'stopped' ? pal.bad : pal.req, phase === 'out' ? 'res' : 'req', 0.5);
      }
      s += readout(pal, [['request', `#${r.i + 1}`], ['at', stations[clamp(at, 0, n - 1)]], ['direction', phase === 'out' ? 'response ←' : phase === 'stopped' ? 'rejected' : 'request →', phase === 'stopped' ? pal.bad : phase === 'out' ? pal.ok : null]]);
      return s;
    },
  };
}

// ───────────────────────── router ─────────────────────────
function router({ iso, pal, labels }) {
  const routes = (labels || []).filter((l) => /^\/|^[A-Z]+ /.test(l)).slice(0, 4);
  const R = routes.length >= 2 ? routes : ['/', '/users/:id', '/login', '/health'].slice(0, Math.max(3, routes.length));
  const n = R.length;
  const seq = [1, 0, 2, 1, n - 1, 0, 2 % n];
  const per = 2.4;
  const period = seq.length * per;
  const ty = (k) => -1.8 + k * (4.4 / (n - 1));
  const stat = [
    iso.plate(-5, -3, 0, 15, 8, pal.floor, { opacity: 0.7 }),
    iso.box(-4.5, 0.85, 0, 4.2, 0.5, 0.12, pal.metal),
    iso.box(-0.5, 0.4, 0, 1.4, 1.4, 0.7, pal.metalDark),
    ...R.map((r, k) => iso.box(1.5, ty(k) + 0.85, 0, 4.2, 0.5, 0.12, pal.metal)),
    ...R.map((r, k) => iso.box(5.9, ty(k) + 0.5, 0, 1.3, 1.2, 1, pal.metal)),
    ...R.map((r, k) => iso.text(7.4, ty(k) + 1.1, 0.5, r, { anchor: 'start', dx: 14, cls: 'fig-code' })),
    iso.callout(0.2, 1.1, 0.7, 'router matches the path', -40, -70),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const k = seq[i] % n;
      const lt = t - i * per;
      let s = '';
      const [a, b] = [iso.p(0.2, 1.1, 0.72), iso.p(1.5, ty(k) + 1.1, 0.12)];
      s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${pal.hl}" stroke-width="5" stroke-linecap="round" opacity="${lt > 0.6 ? 1 : 0.3}"/>`;
      const pos = along([[-4.4, 1.1, 0.12], [0.2, 1.1, 0.75], [0.2, 1.1, 0.75], [1.6, ty(k) + 1.1, 0.12], [5.6, ty(k) + 1.1, 0.12]], [0, 0.7, 0.9, 1.3, 2.1], lt);
      s += cube(iso, pos, lt > 0.9 ? pal.ok : pal.req, R[k], 0.48);
      if (lt > 1.9) s += iso.box(6.1, ty(k) + 0.7, 1, 0.9, 0.8, 0.1, pal.hl);
      s += readout(pal, [['incoming', R[k]], ['matched', `route ${k + 1} of ${n}`, pal.ok], ['handled', String(i + (lt > 2 ? 1 : 0))]]);
      return s;
    },
  };
}

// ───────────────────────── pubsub ─────────────────────────
function pubsub({ iso, pal, labels }) {
  const evs = (labels?.length ? labels : ['created', 'updated', 'deleted']).slice(0, 3);
  const subs = [
    { x: -3.6, y: -1.2, on: [0, 1] }, { x: 3.8, y: -1.6, on: [0] }, { x: 4.2, y: 2.8, on: [1, 2] }, { x: -3, y: 3.4, on: [0, 2] }, { x: 0.8, y: 4.6, on: [2] },
  ].map((s) => ({ ...s, on: s.on.filter((i) => i < evs.length) }));
  const per = 3.2;
  const period = evs.length * per * 2;
  const stat = [
    iso.plate(-5.5, -3.5, 0, 12.5, 10, pal.floor, { opacity: 0.7 }),
    iso.box(-0.6, 0.4, 0, 1.6, 1.6, 0.4, pal.metalDark),
    iso.box(-0.15, 0.85, 0.4, 0.7, 0.7, 2.2, pal.metal),
    ...subs.map((sb) => iso.box(sb.x, sb.y, 0, 1.3, 1.3, 0.9, pal.metal)),
    ...subs.map((sb, i) => iso.text(sb.x + 0.65, sb.y + 0.65, 0.9, `on(${sb.on.map((k) => evs[k]).join(', ')})`, { dy: -12, cls: 'fig-code' })),
    iso.callout(0.2, 1.2, 2.6, 'emit(event)', -40, -60),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const e = i % evs.length;
      const lt = t - i * per;
      let s = '';
      for (let r = 0; r < 3; r++) {
        const k = ((lt - r * 0.35) / 1.6);
        if (k > 0 && k < 1) s += iso.ellipse(0.2, 1.2, 2.6 - k * 2.4, 0.4 + k * 5.5, { stroke: pal.hl, w: 3 * (1 - k) + 0.5, opacity: (1 - k).toFixed(2) });
      }
      let n = 0;
      subs.forEach((sb) => {
        const hit = sb.on.includes(e);
        const lit = hit && lt > 0.9 && lt < 2.8;
        if (lit) { n++; s += iso.box(sb.x + 0.25, sb.y + 0.25, 0.9, 0.8, 0.8, 0.12, pal.hl); }
      });
      const [x, y] = iso.p(0.2, 1.2, 3.4);
      s += `<text x="${x}" y="${y - 6}" text-anchor="middle" class="fig-big" fill="${pal.hl}" opacity="${lt < 2 ? 1 : 0.3}">"${esc(evs[e])}"</text>`;
      s += readout(pal, [['event', evs[e]], ['listeners reacting', String(subs.filter((sb) => sb.on.includes(e)).length), pal.ok], ['listeners ignoring', String(subs.filter((sb) => !sb.on.includes(e)).length)]]);
      return s;
    },
  };
}

// ───────────────────────── retry ─────────────────────────
function retry({ iso, pal, params }) {
  const max = pick(params, /retr|attempt|max/i, 4, 2, 6);
  const base = 0.6;
  const attempts = [];
  let t = 0.5;
  for (let a = 0; a < max; a++) {
    const ok = a === max - 1;
    attempts.push({ a, t0: t, ok, wait: ok ? 0 : base * Math.pow(2, a) });
    t += 1.6 + (ok ? 0 : base * Math.pow(2, a));
  }
  const period = t + 2;
  const stat = [
    iso.plate(-5, -2, 0, 13, 6, pal.floor, { opacity: 0.7 }),
    iso.box(-4, 0.3, 0, 1.6, 1.6, 1.2, pal.metal),
    iso.box(4, 0.3, 0, 1.8, 1.8, 2, pal.metalDark),
    iso.callout(-3.2, 1.1, 1.2, 'caller', -40, -50),
    iso.callout(4.9, 1.2, 2, 'flaky service', 60, -50),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const tl = tt % period;
      let cur = attempts[0];
      for (const a of attempts) if (tl >= a.t0) cur = a;
      const lt = tl - cur.t0;
      let s = '';
      if (lt < 1.6) {
        const pos = along([[-2.2, 1.1, 0.2], [3.8, 1.1, 0.2], [-2.2, 1.1, 0.2]], [0, 0.8, 1.6], lt);
        s += cube(iso, pos, lt > 0.8 ? (cur.ok ? pal.ok : pal.bad) : pal.req, lt > 0.8 ? (cur.ok ? '200' : '503') : `try ${cur.a + 1}`, 0.5);
      }
      const [bx, by] = [300, 600];
      const total = attempts[attempts.length - 1].t0 + 1.6;
      const sc = 680 / total;
      s += `<g class="timeline"><line x1="${bx}" y1="${by}" x2="${bx + 680}" y2="${by}" stroke="${pal.rule}" stroke-width="2"/>`;
      attempts.forEach((a) => {
        const x = bx + a.t0 * sc;
        const seen = tl >= a.t0 + 0.8;
        s += `<rect x="${x}" y="${by - 12}" width="${1.6 * sc}" height="24" rx="5" fill="${seen ? (a.ok ? pal.ok : pal.bad) : pal.slot}" opacity="${tl >= a.t0 ? 1 : 0.4}"/>`;
        if (!a.ok) s += `<text x="${x + 1.6 * sc + (a.wait * sc) / 2}" y="${by + 36}" text-anchor="middle" class="fig-small" opacity="${tl >= a.t0 + 1.6 ? 1 : 0.35}">wait ${a.wait.toFixed(1)}s</text>`;
      });
      s += `<line x1="${bx + Math.min(tl, total) * sc}" y1="${by - 24}" x2="${bx + Math.min(tl, total) * sc}" y2="${by + 20}" stroke="${pal.ink}" stroke-width="2"/></g>`;
      s += readout(pal, [['attempt', `${cur.a + 1} of ${max}`], ['last result', lt > 0.8 ? (cur.ok ? 'success' : 'failed') : '…', lt > 0.8 ? (cur.ok ? pal.ok : pal.bad) : null], ['next wait', cur.ok ? '—' : `${cur.wait.toFixed(1)}s (doubles)`]]);
      return s;
    },
  };
}

// ─────────────────────── state machine ───────────────────────
function statemachine({ iso, pal, labels }) {
  const states = (labels?.length >= 3 ? labels.slice(0, 5) : ['idle', 'loading', 'ready', 'error']).map((x) => x.slice(0, 16));
  const n = states.length;
  const pos = states.map((_, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return [Math.cos(a) * 3.3 + 1, Math.sin(a) * 3.3 + 1]; });
  const path = [0, 1, 2, 1 % n, n - 1, 0, 1, 2 % n];
  const per = 2;
  const period = path.length * per;
  const stat = [
    iso.plate(-3.5, -3.5, 0, 9, 9, pal.floor, { opacity: 0.7 }),
    ...pos.map(([x, y], i) => iso.line([x, y, 0.05], [pos[(i + 1) % n][0], pos[(i + 1) % n][1], 0.05], { dash: '5 6', opacity: 0.5 })),
    ...pos.map(([x, y]) => iso.box(x - 0.7, y - 0.7, 0, 1.4, 1.4, 0.6, pal.metal)),
    ...pos.map(([x, y], i) => iso.text(x, y, 0.6, states[i], { dy: -14, cls: 'fig-label' })),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const from = path[i] % n;
      const to = path[(i + 1) % path.length] % n;
      const lt = t - i * per;
      let s = iso.box(pos[from][0] - 0.55, pos[from][1] - 0.55, 0.6, 1.1, 1.1, 0.1, lt < 1.2 ? pal.hl : pal.slot);
      if (lt > 1.2) {
        const k = ease(prog(lt, 1.2, 0.8));
        s += cube(iso, [lerp(pos[from][0], pos[to][0], k), lerp(pos[from][1], pos[to][1], k), 0.7 + Math.sin(k * Math.PI) * 1.2], pal.hl, null, 0.45);
      } else s += cube(iso, [pos[from][0], pos[from][1], 0.7], pal.hl, null, 0.45);
      s += readout(pal, [['current state', states[from], pal.ok], ['next', states[to]], ['transitions', String(i)]]);
      return s;
    },
  };
}

// ───────────────────────── parser ─────────────────────────
function parser({ iso, pal }) {
  const toks = ['let', 'x', '=', '1', '+', '2'];
  const period = 12;
  const stat = [
    iso.plate(-5, -2, 0, 15, 7, pal.floor, { opacity: 0.7 }),
    iso.box(-4.5, 0.6, 0, 3.6, 1, 0.2, pal.metal),
    iso.box(-0.6, 0.2, 0, 1.6, 1.8, 1.8, pal.metalDark),
    iso.box(1.4, 0.8, 0, 3.6, 0.8, 0.2, pal.metal),
    iso.callout(-2.7, 1.1, 0.2, 'raw text', -40, 60),
    iso.callout(0.2, 1.1, 1.8, 'lexer', -30, -60),
    iso.callout(3.2, 1.2, 0.2, 'tokens', 20, 70),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      let s = '';
      const k1 = prog(t, 0.3, 2.2);
      const [tx, ty] = iso.p(-4.3 + k1 * 3, 1.1, 0.25);
      if (k1 < 1) s += `<text x="${tx}" y="${ty - 6}" class="fig-code" text-anchor="start" opacity="${1 - k1 * 0.6}">let x = 1 + 2</text>`;
      toks.forEach((tk, i) => {
        const appear = 2.5 + i * 0.45;
        if (t < appear) return;
        const k = ease(prog(t, appear, 0.6));
        const toTree = prog(t, 6, 2);
        const lane = [1.7 + i * 0.6, 1.2, 0.2];
        const treePos = [[7.2, -0.6, 2.4], [6.2, 0.6, 1.2], [8.3, -1.2, 1.2], [6.8, 1.9, 0], [7.8, 1.3, 0], [8.9, 0.6, 0]][i];
        const p = toTree > 0 ? L3(lane, treePos, ease(toTree)) : [lerp(0.4, lane[0], k), 1.2, 0.2];
        s += cube(iso, p, i === 2 || i === 4 ? pal.hl : pal.item, tk, 0.5);
      });
      if (t > 8) {
        const o = prog(t, 8, 0.8);
        const P = (q) => [q[0], q[1], q[2] + 0.25];
        const tp = [[7.2, -0.6, 2.4], [6.2, 0.6, 1.2], [8.3, -1.2, 1.2], [6.8, 1.9, 0], [7.8, 1.3, 0], [8.9, 0.6, 0]];
        for (const [a, b] of [[0, 1], [0, 2], [2, 3], [2, 4], [2, 5]]) s += iso.line(P(tp[a]), P(tp[b]), { opacity: o, w: 1.5 });
        s += iso.callout(8.3, -1.2, 1.7, 'syntax tree', 60, -40, { opacity: o });
      }
      s += readout(pal, [['stage', t < 2.5 ? 'reading text' : t < 6 ? 'making tokens' : 'building the tree'], ['tokens', String(toks.filter((_, i) => t >= 2.5 + i * 0.45).length)], ['tree nodes', t > 8 ? '6' : '0', t > 8 ? pal.ok : null]]);
      return s;
    },
  };
}

// ───────────────────────── auth ─────────────────────────
function auth({ iso, pal }) {
  const reqs = [{ ok: true, key: 'token' }, { ok: false, key: 'none' }, { ok: true, key: 'token' }, { ok: false, key: 'expired' }];
  const per = 3;
  const period = reqs.length * per;
  const stat = [
    iso.plate(-5, -2, 0, 14, 6, pal.floor, { opacity: 0.7 }),
    iso.box(0, -0.6, 0, 0.6, 0.6, 2.4, pal.metalDark),
    iso.box(0, 2.4, 0, 0.6, 0.6, 2.4, pal.metalDark),
    iso.box(0, -0.6, 2.4, 0.6, 3.6, 0.4, pal.metal),
    iso.box(4.5, 0.4, 0, 2, 1.6, 1.8, pal.metal),
    iso.callout(0.3, 1.2, 2.8, 'check credentials', -40, -60),
    iso.callout(5.5, 1.2, 1.8, 'protected code', 60, -40),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const r = reqs[i];
      const lt = t - i * per;
      const open = r.ok && lt > 1.1 && lt < 2.6;
      let s = iso.box(0.1, 0, 0, 0.4, 2.4, open ? 0.2 : 1.8, r.ok ? (lt > 1 ? pal.ok : pal.slot) : lt > 1 ? pal.bad : pal.slot, { opacity: 0.85 });
      const pos = r.ok ? along([[-4, 1.2, 0], [-0.8, 1.2, 0], [-0.8, 1.2, 0], [5.2, 1.2, 0]], [0, 0.9, 1.3, 2.4], lt) : along([[-4, 1.2, 0], [-0.8, 1.2, 0], [-0.8, 1.2, 0], [-4, 2.8, 0]], [0, 0.9, 1.4, 2.4], lt);
      s += cube(iso, pos, lt > 1 ? (r.ok ? pal.ok : pal.bad) : pal.req, r.key === 'token' ? 'key' : r.key, 0.55);
      s += readout(pal, [['credential', r.key], ['decision', lt > 1 ? (r.ok ? 'allowed' : 'rejected · 401') : 'checking…', lt > 1 ? (r.ok ? pal.ok : pal.bad) : null], ['let through', String(reqs.slice(0, i + (lt > 1.5 ? 1 : 0)).filter((x) => x.ok).length)]]);
      return s;
    },
  };
}

// ───────────────────────── storage ─────────────────────────
function storage({ iso, pal, labels }) {
  const tables = (labels?.length ? labels : ['users', 'orders', 'items', 'sessions']).slice(0, 4);
  const ops = [{ d: 0, op: 'read' }, { d: 2, op: 'write' }, { d: 1, op: 'read' }, { d: 3 % tables.length, op: 'write' }, { d: 0, op: 'write' }];
  const per = 2.6;
  const period = ops.length * per;
  const n = tables.length;
  const stat = [
    iso.plate(-4, -2, 0, 12, 6.5, pal.floor, { opacity: 0.7 }),
    iso.box(1, 0, 0, 2.6, 2.4, n * 0.9 + 0.2, pal.metalDark),
    ...tables.map((tb, k) => iso.text(3.6, 2.4, k * 0.9 + 0.55, tb, { anchor: 'start', dx: 18, cls: 'fig-code' })),
    iso.box(-3.2, 0.6, 0, 1.4, 1.4, 1, pal.metal),
    iso.callout(-2.5, 1.3, 1, 'your code', -40, -50),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const o = ops[i];
      const lt = t - i * per;
      let s = '';
      for (let k = 0; k < n; k++) {
        const out = k === o.d % n ? Math.sin(prog(lt, 0.6, 1.6) * Math.PI) * 1.1 : 0;
        s += iso.box(1.15, 0.1 + out, k * 0.9 + 0.15, 2.3, 2.3, 0.75, k === o.d % n && out > 0.1 ? pal.hl : pal.metal);
      }
      const dPos = [2.3, 2.6, (o.d % n) * 0.9 + 0.6];
      const pos = o.op === 'read' ? along([dPos, dPos, [-2.5, 1.3, 1.1]], [0, 1.2, 2.2], lt) : along([[-2.5, 1.3, 1.1], dPos, dPos], [0, 1, 2.2], lt);
      s += cube(iso, pos, o.op === 'read' ? pal.ok : pal.req, null, 0.4, { opacity: lt > 2.2 ? 0 : 1 });
      s += readout(pal, [['operation', o.op === 'read' ? 'SELECT' : 'INSERT / UPDATE'], ['table', tables[o.d % n], pal.ok], ['queries run', String(i + 1)]]);
      return s;
    },
  };
}

// ───────────────────────── scheduler ─────────────────────────
function scheduler({ iso, pal, params }) {
  const iv = pickRaw(params, /interval|period|every|delay/i);
  const pins = [0.1, 0.35, 0.6, 0.85];
  const period = 12;
  const stat = [
    iso.plate(-4, -3, 0, 12, 9, pal.floor, { opacity: 0.7 }),
    iso.box(-2.6, -2.6, 0, 5.2, 5.2, 0.35, pal.metal),
    iso.ellipse(0, 0, 0.36, 2.3, { stroke: pal.line, w: 1.5 }),
    ...pins.map((p) => { const a = p * Math.PI * 2; return iso.box(Math.cos(a) * 2.3 - 0.15, Math.sin(a) * 2.3 - 0.15, 0.35, 0.3, 0.3, 0.4, pal.metalDark); }),
    iso.callout(2.3, 0, 0.7, 'jobs pinned to times', 70, -40),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const k = t / period;
      const a = k * Math.PI * 2;
      let s = iso.line([0, 0, 0.4], [Math.cos(a) * 2.2, Math.sin(a) * 2.2, 0.4], { color: pal.ink, w: 3 });
      let fired = 0;
      pins.forEach((p, i) => {
        const since = k - p;
        if (since >= 0) fired++;
        if (since >= 0 && since < 0.08) {
          const pa = p * Math.PI * 2;
          s += cube(iso, [Math.cos(pa) * 2.3, Math.sin(pa) * 2.3, 0.8 + (since / 0.08) * 1.6], pal.hl, `job ${i + 1}`, 0.4, { opacity: (1 - since / 0.08).toFixed(2) });
        }
      });
      s += readout(pal, [['clock', `${Math.floor(k * 60)}:00`], ['jobs fired', String(fired), pal.ok], ...(iv ? [[iv[0], String(iv[1])]] : [['triggered by', 'time, not requests']])]);
      return s;
    },
  };
}

// ───────────────────────── cli ─────────────────────────
function cli({ iso, pal, labels }) {
  const cmds = (labels || []).filter((l) => !l.startsWith('-')).slice(0, 4);
  const C = cmds.length >= 2 ? cmds : ['init', 'build', 'serve'];
  const flags = (labels || []).filter((l) => l.startsWith('-')).slice(0, 2);
  const n = C.length;
  const per = 3.4;
  const period = n * per;
  const stat = [
    iso.plate(-5, -2.5, 0, 14, 8, pal.floor, { opacity: 0.7 }),
    iso.box(-4.5, 0, 0, 2.6, 2, 1.6, pal.metalDark),
    iso.box(0, 0.2, 0, 1.6, 1.6, 1, pal.metal),
    ...C.map((c, k) => iso.box(4, -1.8 + k * (4.4 / Math.max(1, n - 1)), 0, 1.4, 1.2, 0.9, pal.metal)),
    ...C.map((c, k) => iso.text(5.4, -1.2 + k * (4.4 / Math.max(1, n - 1)), 0.45, c, { anchor: 'start', dx: 14, cls: 'fig-code' })),
    iso.callout(0.8, 1, 1, 'argument parser', -30, -70),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      const i = Math.floor(t / per);
      const lt = t - i * per;
      const line = `$ tool ${C[i]}${flags[i % (flags.length || 1)] ? ' ' + flags[i % flags.length] : ''}`;
      const shown = line.slice(0, Math.floor(prog(lt, 0.1, 1) * line.length));
      const [x, y] = iso.p(-3.2, 1, 1.6);
      let s = `<text x="${x}" y="${y - 30}" class="fig-code" text-anchor="middle">${esc(shown)}<tspan opacity="${lt % 0.6 < 0.3 ? 1 : 0}">▌</tspan></text>`;
      const ty_ = -1.8 + i * (4.4 / Math.max(1, n - 1));
      if (lt > 1.2) {
        const [a, b] = [iso.p(0.8, 1, 1), iso.p(4.7, ty_ + 0.6, 0.9)];
        s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${pal.hl}" stroke-width="4" stroke-linecap="round"/>`;
        s += iso.box(4.2, ty_ + 0.2, 0.9, 1, 0.8, 0.1, pal.hl);
      }
      s += readout(pal, [['typed', C[i]], ['dispatched to', lt > 1.2 ? `${C[i]} handler` : '…', lt > 1.2 ? pal.ok : null], ['commands known', String(n)]]);
      return s;
    },
  };
}

// ─────────────────────── concurrency ───────────────────────
function concurrency({ iso, pal, params }) {
  const L = pick(params, /worker|concurren|thread|parallel/i, 3, 2, 4);
  const period = 10;
  const stat = [
    iso.plate(-4, -2, 0, 14, 7, pal.floor, { opacity: 0.7 }),
    ...Array.from({ length: L }, (_, l) => iso.box(-3.5, -1 + l * 1.5, 0, 10, 1, 0.12, pal.metal)),
    iso.box(2.2, -1.4, 0, 1.2, L * 1.5 + 0.4, 1.4, pal.metalDark, { opacity: 0.8 }),
    iso.callout(2.8, -1.4, 1.4, 'shared resource · one at a time', 40, -60),
  ].join('');
  return {
    period, static: stat,
    frame(tt) {
      const t = tt % period;
      let s = '';
      let holder = Math.floor(t / (period / (L * 2))) % L;
      for (let l = 0; l < L; l++) {
        const phase = ((t / period) + l * 0.13) % 1;
        let x = -3 + phase * 9.5;
        const inLock = x > 1.6 && x < 3.8;
        if (inLock && l !== holder) x = 1.6;
        s += cube(iso, [x, -0.5 + l * 1.5, 0.12], inLock && l === holder ? pal.hl : pal.req, `#${l + 1}`, 0.5);
      }
      s += readout(pal, [['lanes', String(L)], ['holding the lock', `#${holder + 1}`, pal.ok], ['others', 'wait their turn']]);
      return s;
    },
  };
}

export const FIGURES = { cache, queue, ratelimit, pool, pipeline, router, pubsub, retry, statemachine, parser, auth, storage, scheduler, cli, concurrency };

export function makeFigure(kind, data, pal) {
  const iso = new Iso(560, 300, 44, pal);
  const f = (FIGURES[kind] || pipeline)({ iso, pal, params: data.params || {}, labels: data.labels || [] });
  return f;
}
