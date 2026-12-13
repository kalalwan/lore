// lore's isometric drawing kit: solid, shaded machine parts drawn as SVG, live in the browser.
// The craft rules follow Anatomy (github.com/wheresryan22/anatomy, MIT): solids not wireframes,
// four-tone shading, one lit accent, lines that end on something, calm eased motion. The code is lore's own.
//
// World units are about one screen px of the real thing; x and y lie on the floor, z points up.
// Every part is a convex polyhedron (or a smooth cylinder), so its fill is its projected hull and
// parts paint back to front by depth.

export const V3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  unit: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const { add, sub, mul, dot, cross, unit } = V3;
const r1 = (n) => Math.round(n * 10) / 10;

// ───────── camera ─────────
export function camera({ azimuth = 45, elevation = 30, scale = 1, origin = [0, 0] } = {}) {
  const a = (azimuth * Math.PI) / 180, e = (elevation * Math.PI) / 180;
  const view = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  const right = [-Math.sin(a), Math.cos(a), 0];
  const up = cross(right, view).map((v) => -v);
  // light from above, over the viewer's left shoulder
  const light = unit(add(add(mul(view, 0.55), mul(right, -0.55)), [0, 0, 0.9]));
  const C = { azimuth, elevation, scale, origin, view, right, up, light };
  C.p = (pt) => [origin[0] + dot(pt, right) * scale, origin[1] - dot(pt, up) * scale];
  C.depth = (pt) => dot(pt, view);
  return C;
}

/** A camera that fits these world points into a w × h box. */
export function fit(points, w, h, { pad = 30, azimuth = 45, elevation = 30, top = 0 } = {}) {
  const C0 = camera({ azimuth, elevation });
  const s = points.map(C0.p);
  const xs = s.map((p) => p[0]), ys = s.map((p) => p[1]);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2 - top) / bh);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  return camera({ azimuth, elevation, scale, origin: [w / 2 - cx * scale, top + (h - top) / 2 - cy * scale] });
}

// ───────── geometry helpers ─────────
export function roundRect(x, y, w, d, r = 0, steps = 4) {
  r = Math.max(0, Math.min(r, w / 2, d / 2));
  if (!r) return [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  const pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= steps; i++) { const a = a0 + (i / steps) * (Math.PI / 2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + d - r, 0); corner(x + r, y + d - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return pts;
}
export const circle = (cx, cy, r, n = 32) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * r, cy + Math.sin((i / n) * 2 * Math.PI) * r]);

function hull(points) {
  const p = points.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && c(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && c(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
const pathOf = (pts, close = true) => (pts.length ? `M${pts.map((q) => `${r1(q[0])} ${r1(q[1])}`).join('L')}${close ? 'Z' : ''}` : '');

// ───────── a pose: where a part sits, and how it is turned ─────────
// pose = { at: [x,y,z], rot: { axis: [ax,ay,az], angle, about: [x,y,z] } } applied to local vertices
export function placer(pose) {
  if (!pose) return (p) => p;
  const at = pose.at || [0, 0, 0];
  const rots = (pose.rot ? [pose.rot] : []).concat(pose.rots || []).filter((r) => r && r.angle);
  return (p) => {
    let q = p;
    for (const r of rots) {
      const k = unit(r.axis), c = Math.cos(r.angle), s = Math.sin(r.angle), o = r.about || [0, 0, 0];
      const v = sub(q, o);
      q = add(o, add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))));
    }
    return add(q, at);
  };
}

// ───────── solids ─────────
// A polyhedron: vertices + faces (index lists, counter-clockwise seen from outside).
function polySolid(verts, faces, C) {
  const centre = mul(verts.reduce((a, b) => add(a, b), [0, 0, 0]), 1 / verts.length);
  const fs = faces.map((f) => {
    const a = verts[f[0]], b = verts[f[1]], c = verts[f[2]];
    let n = unit(cross(sub(b, a), sub(c, a)));
    const fc = mul(f.reduce((acc, i) => add(acc, verts[i]), [0, 0, 0]), 1 / f.length);
    if (dot(n, sub(fc, centre)) < 0) n = mul(n, -1);
    return { f, n, vis: dot(n, C.view) > 1e-4 };
  });
  const scr = verts.map(C.p);
  const out = { fill: pathOf(hull(scr)), shades: ['', '', '', ''], top: '', crease: '', depth: C.depth(centre), centre, screen: scr };
  const creases = [];
  fs.forEach((F, i) => {
    if (!F.vis) return;
    const d = pathOf(F.f.map((j) => scr[j]));
    if (F.n[2] > 0.92) { out.top += d; }
    else {
      const l = dot(F.n, C.light);
      const k = l > 0.45 ? 3 : l > 0.15 ? 2 : l > -0.15 ? 1 : 0;
      out.shades[k] += d;
    }
    // crease: edges shared by two visible faces that meet at an angle
    for (let e = 0; e < F.f.length; e++) {
      const u = F.f[e], v = F.f[(e + 1) % F.f.length];
      fs.forEach((G, j) => {
        if (j <= i || !G.vis || dot(F.n, G.n) > 0.985) return;
        const gi = G.f.indexOf(u), gj = G.f.indexOf(v);
        if (gi >= 0 && gj >= 0) creases.push([scr[u], scr[v]]);
      });
    }
  });
  out.crease = creases.map(([a, b]) => `M${r1(a[0])} ${r1(a[1])}L${r1(b[0])} ${r1(b[1])}`).join('');
  return out;
}

/** A rounded prism: a floor outline `ring` extruded from z to z+h, then placed by `pose`. */
export function prism(ring, z, h, C, pose = null) {
  const P = placer(pose);
  const n = ring.length;
  const verts = [...ring.map(([x, y]) => P([x, y, z])), ...ring.map(([x, y]) => P([x, y, z + h]))];
  const faces = [Array.from({ length: n }, (_, i) => n - 1 - i), Array.from({ length: n }, (_, i) => n + i)];
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return polySolid(verts, faces, C);
}
export const box = (x, y, z, w, d, h, C, { r = 0, steps = 3, pose } = {}) => prism(roundRect(x, y, w, d, r, steps), z, h, C, pose);

/**
 * A smooth cylinder along any axis: base centre `o`, axis `a` (unit), length `len`, radius `r`.
 * The side is one polygon shaded with a gradient across it, so it never shows a tone staircase.
 */
export function cylinder(o, a, len, r, C, { n = 40, pose } = {}) {
  const P = placer(pose);
  a = unit(a);
  const helper = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross(a, helper)), v = cross(a, u);
  const ring = (s) => Array.from({ length: n }, (_, i) => { const t = (i / n) * 2 * Math.PI; return P(add(add(o, mul(a, s)), add(mul(u, Math.cos(t) * r), mul(v, Math.sin(t) * r)))); });
  const b = ring(0), t = ring(len);
  const A = unit(sub(P(add(o, a)), P(o)));
  const scrB = b.map(C.p), scrT = t.map(C.p);
  const all = scrB.concat(scrT);
  const centre = P(add(o, mul(a, len / 2)));
  const out = { fill: pathOf(hull(all)), shades: ['', '', '', ''], top: '', crease: '', depth: C.depth(centre), centre, screen: all };
  // which end faces the viewer
  const capEnd = dot(A, C.view) > 0 ? scrT : dot(A, C.view) < 0 ? scrB : null;
  const capN = dot(A, C.view) > 0 ? A : mul(A, -1);
  // side gradient: sample facing across the silhouette
  const radial = (ang) => { const w = add(mul(u, Math.cos(ang)), mul(v, Math.sin(ang))); return unit(sub(P(add(o, w)), P(o))); };
  const mid = add(o, mul(a, len / 2));
  const stops = [];
  for (let i = 0; i <= 48; i++) {
    const ang = (i / 48) * 2 * Math.PI;
    const w = add(mul(u, Math.cos(ang)), mul(v, Math.sin(ang)));
    const nrm = unit(sub(P(add(o, w)), P(o)));
    if (dot(nrm, C.view) <= 0) continue;
    stops.push({ ang, l: dot(nrm, C.light), s: C.p(P(add(mid, mul(w, r)))) });
  }
  out.side = { hull: pathOf(hull(all)), stops, axisScreen: [C.p(P(o)), C.p(P(add(o, mul(a, len))))] };
  if (capEnd) {
    const capTone = dot(capN, C.light);
    const cap = pathOf(capEnd);
    if (capN[2] > 0.92) out.top = cap;
    else out.shades[capTone > 0.45 ? 3 : capTone > 0.15 ? 2 : capTone > -0.15 ? 1 : 0] = cap;
    out.crease = cap;
  }
  return out;
}

// ───────── lines and marks ─────────
export const seg = (a, b, C) => { const p = C.p(a), q = C.p(b); return `M${r1(p[0])} ${r1(p[1])}L${r1(q[0])} ${r1(q[1])}`; };
export const poly = (pts, C, close = false) => pathOf(pts.map(C.p), close);
/** Ruler ticks along x on a face at height z, rooted on the line y = edge, growing toward +y. */
export function ticks(x0, x1, step, every, edge, z, [minor, major], C) {
  let mi = '', ma = '';
  for (let i = 0, x = x0; x <= x1 + 1e-6; i++, x += step) {
    const big = i % every === 0;
    const d = seg([x, edge, z], [x, edge + (big ? major : minor), z], C);
    if (big) ma += d; else mi += d;
  }
  return { minor: mi, major: ma };
}
/** A coil spring along x from x0 to x1 around (y, z), split into back and front halves. */
export function coil(x0, x1, y, z, r, turns, C) {
  let back = '', front = '';
  const n = Math.ceil(turns * 24);
  let prev = null, prevFront = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, ang = t * turns * 2 * Math.PI;
    const p = [x0 + (x1 - x0) * t, y + Math.cos(ang) * r, z + Math.sin(ang) * r];
    const f = dot([0, Math.cos(ang), Math.sin(ang)], C.view) > 0;
    const s = C.p(p);
    if (prev) { const d = `M${r1(prev[0])} ${r1(prev[1])}L${r1(s[0])} ${r1(s[1])}`; if (f && prevFront) front += d; else back += d; }
    prev = s; prevFront = f;
  }
  return { back, front };
}
/** A 2D affine that lays a flat drawing (x right, y down, in world units) onto a plane through `o` spanned by u (right) and v (down). */
export function planeMatrix(o, u, v, C) {
  const O = C.p(o), U = C.p(add(o, u)), Vv = C.p(add(o, v));
  return `matrix(${r1((U[0] - O[0]) * 100) / 100} ${r1((U[1] - O[1]) * 100) / 100} ${r1((Vv[0] - O[0]) * 100) / 100} ${r1((Vv[1] - O[1]) * 100) / 100} ${r1(O[0])} ${r1(O[1])})`;
}
export const halo = (ring, z, C, grow = 10) => {
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return pathOf(hull(ring.map(([x, y]) => C.p([cx + (x - cx) * 1.04 + Math.sign(x - cx) * grow * 0.2, cy + (y - cy) * 1.06 + Math.sign(y - cy) * grow * 0.2, z]))));
};

// ───────── SVG ─────────
let gid = 0;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A solid's markup. tone: 'lo' | 'mid' | 'hi'; lit marks the one part to watch. */
export function solidSvg(S, { tone = 'mid', lit = false, inner = '', id = '' } = {}) {
  let side = '';
  if (S.side) {
    const g = `cyl${(gid = (gid + 1) % 1e6)}`;
    const st = [...S.side.stops].sort((a, b) => projectAlong(a.s, S.side) - projectAlong(b.s, S.side));
    const tok = (l) => (l > 0.45 ? 3 : l > 0.15 ? 2 : l > -0.15 ? 1 : 0);
    if (st.length >= 2) {
      const p0 = st[0].s, p1 = st[st.length - 1].s;
      const stopsSvg = st.filter((_, i) => i % 3 === 0 || i === st.length - 1).map((x) => `<stop offset="${(projectAlong(x.s, S.side) - projectAlong(p0, S.side)) / Math.max(1e-6, projectAlong(p1, S.side) - projectAlong(p0, S.side))}" style="stop-color:var(--mk-shade-${lit ? 'lit' : tok(x.l)})"/>`).join('');
      side = `<linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="${r1(p0[0])}" y1="${r1(p0[1])}" x2="${r1(p1[0])}" y2="${r1(p1[1])}">${stopsSvg}</linearGradient><path d="${S.side.hull}" fill="url(#${g})"/>`;
    }
  }
  return `<g class="mk-solid" data-tone="${tone}"${lit ? ' data-lit' : ''}${id ? ` data-part="${esc(id)}"` : ''}><path class="mk-fill" d="${S.fill}"/>${side}${S.shades.map((d, i) => (d ? `<path class="mk-shade" data-shade="${i}" d="${d}"/>` : '')).join('')}${S.top ? `<path class="mk-top" d="${S.top}"/>` : ''}${S.crease ? `<path class="mk-line mk-crease" d="${S.crease}"/>` : ''}${inner}<path class="mk-line mk-edge" d="${S.fill}"/></g>`;
}
function projectAlong(s, side) {
  const [a, b] = side.axisScreen;
  let nx = -(b[1] - a[1]), ny = b[0] - a[0];
  const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
  if (Math.abs(nx) < 1e-6 && Math.abs(ny) < 1e-6) { nx = 1; ny = 0; }
  return s[0] * nx + s[1] * ny;
}
export const lineSvg = (d, tone = 'lo', extra = '') => (d ? `<path class="mk-line" data-tone="${tone}" d="${d}"${extra}/>` : '');
export const dotsSvg = (pts, C, { r = 0.5, tone = 'mid' } = {}) => `<g class="mk-dots" data-tone="${tone}">${pts.map((p) => { const s = C.p(p); return `<circle cx="${r1(s[0])}" cy="${r1(s[1])}" r="${Math.max(0.6, r * C.scale)}"/>`; }).join('')}</g>`;
export const textOn = (matrix, text, { size = 6, tone = 'mid', anchor = 'start', x = 0, y = 0, weight = 500 } = {}) => `<g transform="${matrix}"><text class="mk-face-text" data-tone="${tone}" x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${esc(text)}</text></g>`;
