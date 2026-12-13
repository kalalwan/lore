// Renders a machine design (see src/teach/machine.js for the format) as a live isometric figure.
// A design lists parts, each resting on another, rigs that move them, and beats that drive the rigs
// along the lesson's timeline. Everything is a pure function of time, so any moment can be drawn
// exactly: seeking, chapters, thumbnails.
import * as K from './kit.js';

const W = 1280, H = 720;
const CARD = { x: 36, y: 28, w: 1208, h: 572 };
const { add, sub, mul, dot, unit, lerp } = K.V3;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ───────── text that reads left to right on a face ─────────
function readingAxes(C, normal) {
  const cands = normal[2] > 0.5 ? [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] : [unit(K.V3.cross([0, 0, 1], normal)), mul(unit(K.V3.cross([0, 0, 1], normal)), -1)];
  let best = cands[0], bx = -Infinity;
  for (const c of cands) { const s = sub(C.p(c), C.p([0, 0, 0])); if (s[0] > bx) { bx = s[0]; best = c; } }
  let v = normal[2] > 0.5 ? unit(K.V3.cross(normal, best)) : [0, 0, -1];
  if (normal[2] > 0.5) { const sv = sub(C.p(v), C.p([0, 0, 0])); if (sv[1] < 0) v = mul(v, -1); }
  return { u: best, v };
}
function faceText(C, at, normal, text, { size = 5, tone = 'mid', anchor = 'middle', weight = 600, maxW = 0 } = {}) {
  const { u, v } = readingAxes(C, normal);
  let t = String(text ?? '');
  if (maxW && t.length * size * 0.6 > maxW) t = t.slice(0, Math.max(3, Math.floor(maxW / (size * 0.6)) - 1)) + '…';
  return K.textOn(K.planeMatrix(at, u, v, C), t, { size, tone, anchor, weight, y: size * 0.35 });
}

// ───────── parts ─────────
// Each recipe returns drawables: { z: depth, svg }. `P` is the part's pose (rigs move it).
const plan = (p) => { const [x, y, w, d] = p.plan; return { x, y, w, d }; };
const RECIPES = {
  plate(p, C, pose) {
    const { x, y, w, d } = plan(p), z = p.z ?? 0, h = p.h ?? 8, r = p.r ?? 6;
    const ring = K.roundRect(x, y, w, d, r, 6);
    const out = [];
    out.push({ z: -1e6, svg: `<path class="mk-halo" d="${K.halo(ring, z - (p.feet ? 5 : 0), C, 16)}"/>` });
    if (p.feet !== false) {
      const inset = Math.min(w, d) * 0.1 + 6;
      for (const [fx, fy] of [[x + inset, y + inset], [x + w - inset, y + inset], [x + w - inset, y + d - inset], [x + inset, y + d - inset]]) {
        const S = K.cylinder([fx, fy, z - 5], [0, 0, 1], 5, 4.2, C, { n: 24, pose });
        out.push({ z: -1e5 + S.depth, svg: K.solidSvg(S, { tone: 'lo' }) });
      }
    }
    const S = K.prism(ring, z, h, C, pose);
    const top = z + h;
    let inner = '';
    inner += K.lineSvg(K.poly(K.roundRect(x + 5, y + 5, w - 10, d - 10, Math.max(1, r - 3), 6).map(([a, b]) => [a, b, top]), C, true), 'faint');
    const sc = [[x + 9, y + 9], [x + w - 9, y + 9], [x + w - 9, y + d - 9], [x + 9, y + d - 9]].map(([a, b]) => [a, b, top]);
    inner += K.dotsSvg(sc, C, { r: 0.7, tone: 'mid' });
    if (p.ruler) {
      const ry = p.ruler.y ?? y + d - 16, rx0 = p.ruler.from ?? x + 20, rx1 = p.ruler.to ?? x + w - 20;
      const strip = K.box(rx0, ry, top, rx1 - rx0, 7, 0.8, C, { r: 1 });
      const t = K.ticks(rx0 + 4, rx1 - 4, 4, 5, ry + 0.6, top + 0.8, [2, 3.8], C);
      inner += K.solidSvg(strip, { tone: 'lo' }).replace('<g class="mk-solid"', '<g class="mk-solid mk-inline"') + K.lineSvg(t.minor, 'lo') + K.lineSvg(t.major, 'mid');
    }
    if (p.label) {
      const lx = p.label.at?.[0] ?? x + w - 70, ly = p.label.at?.[1] ?? y + 14;
      const L = K.box(lx, ly, top, 52, 18, 0.8, C, { r: 1.5 });
      inner += K.solidSvg(L, { tone: 'lo' }) + faceText(C, [lx + 26, ly + 9, top + 0.9], [0, 0, 1], p.label.text || '', { size: 5.2, tone: 'mid', maxW: 46 });
    }
    out.push({ z: -9e4, svg: K.solidSvg(S, { tone: p.tone || 'mid', inner }) });
    return out;
  },
  block(p, C, pose) {
    const { x, y, w, d } = plan(p), z = p.z ?? 0, h = p.h ?? 10;
    const S = K.box(x, y, z, w, d, h, C, { r: p.r ?? 1.5, pose });
    let inner = '';
    if (p.screws) inner += K.dotsSvg([[x + 3, y + 3, z + h], [x + w - 3, y + 3, z + h], [x + w - 3, y + d - 3, z + h], [x + 3, y + d - 3, z + h]].map(K.placer(pose)), C, { r: 0.5 });
    if (p.engrave) inner += faceText(C, K.placer(pose)([x + w / 2, y + d / 2, z + h + 0.1]), [0, 0, 1], p.engrave, { size: p.textSize || 5, tone: 'mid', maxW: Math.max(w, d) - 6 });
    if (p.sign) {
      const f = p.sign.face || 'near';
      const n = f === 'front' ? [1, 0, 0] : f === 'right' ? [0, 1, 0] : [0, -1, 0];
      const at = f === 'front' ? [x + w + 0.2, y + d / 2, z + h * 0.55] : f === 'right' ? [x + w / 2, y + d + 0.2, z + h * 0.55] : [x + w / 2, y - 0.2, z + h * 0.55];
      inner += faceText(C, K.placer(pose)(at), n, p.sign.text, { size: p.sign.size || 5, tone: p.sign.tone || 'hi', maxW: (f === 'front' ? d : w) - 4 });
    }
    return [{ z: S.depth, svg: K.solidSvg(S, { tone: p.tone || 'mid', lit: !!p.lit, inner, id: p.id }) }];
  },
  post(p, C, pose) {
    const [x, y] = p.at, z = p.z ?? 0, h = p.h ?? 40, r = p.r ?? 3;
    const out = [];
    const col = K.cylinder([x, y, z], [0, 0, 1], 4, r + 2, C, { pose });
    out.push({ z: col.depth, svg: K.solidSvg(col, { tone: 'mid' }) });
    const S = K.cylinder([x, y, z + 4], [0, 0, 1], h - 4, r, C, { pose });
    out.push({ z: S.depth + 0.01, svg: K.solidSvg(S, { tone: p.tone || 'mid', lit: !!p.lit }) });
    if (p.cap) { const c = K.cylinder([x, y, z + h], [0, 0, 1], 3, r + 1.2, C, { pose }); out.push({ z: c.depth + 0.02, svg: K.solidSvg(c, { tone: 'hi' }) }); }
    return out;
  },
  cylinder(p, C, pose) {
    const S = K.cylinder(p.o, p.axis || [0, 0, 1], p.len ?? 10, p.r ?? 4, C, { pose });
    return [{ z: S.depth, svg: K.solidSvg(S, { tone: p.tone || 'mid', lit: !!p.lit, id: p.id }) }];
  },
  // two rails on sleepers between floor points `from` and `to`
  track(p, C, pose) {
    const z = p.z ?? 0, g = p.gauge ?? 10;
    const a = [p.from[0], p.from[1], z], b = [p.to[0], p.to[1], z];
    const dir = unit(sub(b, a)), n = [-dir[1], dir[0], 0], len = K.V3.len(sub(b, a));
    const out = [];
    const quad = (c, along, across, h0, h) => { const pts = [add(add(c, mul(dir, -along / 2)), mul(n, -across / 2)), add(add(c, mul(dir, along / 2)), mul(n, -across / 2)), add(add(c, mul(dir, along / 2)), mul(n, across / 2)), add(add(c, mul(dir, -along / 2)), mul(n, across / 2))]; return K.prism(pts.map((q) => [q[0], q[1]]), h0, h, C, pose); };
    const step = p.sleeperEvery ?? 7;
    for (let s = step / 2; s < len; s += step) { const S = quad(add(a, mul(dir, s)), 2.6, g + 7, z, 1.2); out.push({ z: S.depth - 50, svg: K.solidSvg(S, { tone: 'lo' }) }); }
    for (const side of [-1, 1]) { const S = quad(add(add(a, mul(dir, len / 2)), mul(n, (side * g) / 2)), len, 1.4, z + 1.2, 1.6); out.push({ z: S.depth - 40, svg: K.solidSvg(S, { tone: p.lit ? 'hi' : 'mid' }) }); }
    return out;
  },
  // a lever on a pivot block: the handle turns about the y axis through the pivot
  lever(p, C, pose) {
    const [x, y] = p.at, z = p.z ?? 0, len = p.len ?? 34;
    const out = [];
    const base = K.box(x - 6, y - 3, z, 12, 6, 4, C, { r: 1 });
    out.push({ z: base.depth, svg: K.solidSvg(base, { tone: 'mid' }) });
    const angle = (p.angle ?? 0.35) + (pose?.extraAngle || 0);
    const rot = { axis: [0, 1, 0], angle, about: [x, y, z + 4] };
    const handle = K.box(x - 1, y - 1, z + 4, 2, 2, len, C, { r: 0.6, pose: { rot } });
    const knob = K.cylinder([x, y, z + 4 + len], [0, 0, 1], 5, 2.4, C, { pose: { rot } });
    out.push({ z: handle.depth + 0.1, svg: K.solidSvg(handle, { tone: p.lit ? 'hi' : 'mid', lit: !!p.lit, id: p.id }) });
    out.push({ z: handle.depth + 0.2, svg: K.solidSvg(knob, { tone: 'hi', lit: !!p.lit }) });
    if (p.plate) out.push({ z: base.depth + 0.05, svg: faceText(C, [x + 6.2, y, z + 2], [1, 0, 0], p.plate, { size: 2.6, tone: 'mid', maxW: 6 }) });
    return out;
  },
  // a wagon running along x: chassis, body, wheels, buffers, and a label plate on its side
  wagon(p, C, pose) {
    const [x, y, z] = p.at, L = p.len ?? 26, Wd = p.width ?? 12;
    const out = [];
    for (const wx of [x + 5, x + L - 5]) for (const wy of [y - 1, y + Wd + 1 - 2]) {
      const S = K.cylinder([wx, wy, z + 3.4], [0, 1, 0], 2, 3.4, C, { n: 24, pose });
      out.push({ z: S.depth, svg: K.solidSvg(S, { tone: 'lo' }) });
    }
    const ch = K.box(x, y, z + 3, L, Wd, 3, C, { r: 1, pose });
    out.push({ z: ch.depth + 0.1, svg: K.solidSvg(ch, { tone: 'mid' }) });
    const body = K.box(x + 1.5, y + 0.5, z + 6, L - 3, Wd - 1, p.h ?? 11, C, { r: 1.6, pose });
    let inner = '';
    const top = z + 6 + (p.h ?? 11);
    inner += K.lineSvg(K.seg(K.placer(pose)([x + 3, y + 1.5, top]), K.placer(pose)([x + L - 3, y + 1.5, top]), C), 'faint');
    if (p.label) inner += faceText(C, K.placer(pose)([x + L / 2, y + Wd - 0.3, z + 6 + (p.h ?? 11) * 0.5]), [0, 1, 0], p.label, { size: p.labelSize || 3.4, tone: 'hi', maxW: L - 4 });
    out.push({ z: body.depth + 0.2, svg: K.solidSvg(body, { tone: 'hi', lit: !!p.lit, inner, id: p.id }) });
    for (const by of [y + 2.5, y + Wd - 2.5]) { const S = K.cylinder([x + L, by, z + 6.5], [1, 0, 0], 2.2, 1.3, C, { n: 16, pose }); out.push({ z: S.depth + 0.15, svg: K.solidSvg(S, { tone: 'mid' }) }); }
    return out;
  },
  // a buffer stop at the end of a siding, with a nameplate facing the viewer
  stop(p, C, pose) {
    const [x, y] = p.at, z = p.z ?? 0, g = p.gauge ?? 10;
    const out = [];
    const frame = K.box(x, y - g / 2 - 3, z, 6, g + 6, 12, C, { r: 1.2, pose });
    let inner = '';
    if (p.label) inner += faceText(C, [x + 3, y, z + 12.1], [0, 0, 1], p.label, { size: p.labelSize || 3, tone: p.lit ? 'hi' : 'mid', maxW: 40 });
    out.push({ z: frame.depth, svg: K.solidSvg(frame, { tone: p.lit ? 'hi' : 'mid', lit: !!p.lit, inner, id: p.id }) });
    for (const by of [y - g / 2 + 1, y + g / 2 - 1]) { const S = K.cylinder([x - 3, by, z + 8], [1, 0, 0], 3, 1.6, C, { n: 16, pose }); out.push({ z: frame.depth - 0.1, svg: K.solidSvg(S, { tone: 'mid' }) }); }
    return out;
  },
  // an upright nameplate on two short posts, its text facing the viewer: a route, a drawer, a slot
  plaque(p, C, pose) {
    const [x, y] = p.at, z = p.z ?? 0, w = p.w ?? 36, h = p.h ?? 8, lift = p.lift ?? 3;
    const face = p.face || 'front'; // 'front' = the -y side, 'side' = the +x side
    const out = [];
    const legs = face === 'front' ? [[x + 3, y], [x + w - 3, y]] : [[x, y + 3], [x, y + w - 3]];
    for (const [lx, ly] of legs) { const S = K.box(lx - 0.8, ly - 0.8, z, 1.6, 1.6, lift, C, { r: 0.4, pose }); out.push({ z: S.depth - 0.2, svg: K.solidSvg(S, { tone: 'mid' }) }); }
    const plate = face === 'front' ? K.box(x, y - 0.8, z + lift, w, 1.6, h, C, { r: 0.5, pose }) : K.box(x - 0.8, y, z + lift, 1.6, w, h, C, { r: 0.5, pose });
    const at = face === 'front' ? [x + w / 2, y - 0.9, z + lift + h / 2] : [x + 0.9, y + w / 2, z + lift + h / 2];
    const inner = faceText(C, K.placer(pose)(at), face === 'front' ? [0, -1, 0] : [1, 0, 0], p.text, { size: p.size || 5, tone: p.lit ? 'hi' : 'mid', maxW: w - 3 });
    out.push({ z: plate.depth, svg: K.solidSvg(plate, { tone: p.lit ? 'hi' : 'mid', lit: !!p.lit, inner, id: p.id }) });
    return out;
  },
  // a cabin (signal box): walls, a window band and a roof slab
  cabin(p, C, pose) {
    const { x, y, w, d } = plan(p), z = p.z ?? 0, h = p.h ?? 30;
    const out = [];
    const walls = K.box(x, y, z, w, d, h, C, { r: 1.2, pose });
    let inner = '';
    inner += K.lineSvg(K.poly([[x + w + 0.1, y + 3, z + h - 10], [x + w + 0.1, y + d - 3, z + h - 10], [x + w + 0.1, y + d - 3, z + h - 3], [x + w + 0.1, y + 3, z + h - 3]], C, true), 'lo');
    for (let k = 1; k < 5; k++) inner += K.lineSvg(K.seg([x + w + 0.1, y + 3 + ((d - 6) * k) / 5, z + h - 10], [x + w + 0.1, y + 3 + ((d - 6) * k) / 5, z + h - 3], C), 'faint');
    if (p.sign) inner += faceText(C, [x + w / 2, y + d + 0.1, z + h - 6], [0, 1, 0], p.sign, { size: 3.4, tone: 'mid', maxW: w - 4 });
    out.push({ z: walls.depth, svg: K.solidSvg(walls, { tone: 'mid', inner }) });
    const roof = K.box(x - 3, y - 3, z + h, w + 6, d + 6, 3, C, { r: 1.5, pose });
    out.push({ z: walls.depth + 1, svg: K.solidSvg(roof, { tone: 'lo' }) });
    return out;
  },
  // a thin rod between two points (rodding, a link, an arm)
  rod(p, C, pose) {
    const a = p.from, b = p.to, dir = unit(sub(b, a)), len = K.V3.len(sub(b, a));
    const S = K.cylinder(a, dir, len, p.r ?? 0.8, C, { n: 12, pose });
    return [{ z: S.depth + (p.bias || 0), svg: K.solidSvg(S, { tone: p.tone || 'mid', lit: !!p.lit }) }];
  },
  spring(p, C) {
    const c = K.coil(p.from, p.to, p.y, p.z, p.r ?? 3, p.turns ?? 6, C);
    const d = C.depth([(p.from + p.to) / 2, p.y, p.z]);
    return [{ z: d - 0.5, svg: K.lineSvg(c.back, 'lo') }, { z: d + 0.5, svg: K.lineSvg(c.front, 'mid') }];
  },
  // a drum with pins or holes in rows: a player-piano roll, a music box, a cam timer
  drum(p, C, pose) {
    const [x, y, z] = p.at, len = p.len ?? 60, r = p.r ?? 10;
    const out = [];
    const S = K.cylinder([x, y, z], [1, 0, 0], len, r, C, { n: 56, pose });
    let inner = '';
    const turn = pose?.spin || 0;
    (p.marks || []).forEach((m) => {
      const ang = m.angle + turn;
      const nrm = [0, Math.cos(ang), Math.sin(ang)];
      if (dot(nrm, C.view) < 0.15) return;
      const at = [x + m.s, y + Math.cos(ang) * (r + 0.2), z + Math.sin(ang) * (r + 0.2)];
      const s = C.p(at);
      inner += `<ellipse class="mk-hole${m.on ? ' on' : ''}" cx="${s[0].toFixed(1)}" cy="${s[1].toFixed(1)}" rx="${(1.5 * C.scale).toFixed(1)}" ry="${(1.5 * C.scale * Math.max(0.25, dot(nrm, C.view))).toFixed(1)}"/>`;
    });
    out.push({ z: S.depth, svg: K.solidSvg(S, { tone: 'hi', lit: !!p.lit, inner, id: p.id }) });
    for (const ex of [x - 3, x + len]) { const E = K.cylinder([ex, y, z], [1, 0, 0], 3, r + 1.5, C, { n: 40, pose }); out.push({ z: E.depth + (ex < x ? -0.1 : 0.1), svg: K.solidSvg(E, { tone: 'mid' }) }); }
    return out;
  },
  // a sheet lying on a face: paper, a card, a ticket. Text lines are drawn as rule lines unless given.
  sheet(p, C, pose) {
    const { x, y, w, d } = plan(p), z = p.z ?? 0;
    const S = K.box(x, y, z, w, d, 0.6, C, { r: 0.6, pose });
    let inner = '';
    const fs = p.size || 4.4;
    (p.lines || []).forEach((t, i) => { inner += faceText(C, K.placer(pose)([x + w / 2, y + d - fs * 1.4 - i * fs * 1.7, z + 0.7]), [0, 0, 1], t, { size: fs, tone: i === p.hot ? 'hi' : 'mid', maxW: w - 6 }); });
    return [{ z: S.depth, svg: K.solidSvg(S, { tone: 'hi', lit: !!p.lit, inner, id: p.id }) }];
  },
};
export const PART_KINDS = Object.keys(RECIPES);

// ───────── rigs and beats ─────────
function rigValue(rig, t, dur) {
  const keys = (rig.keys || []).map((k) => ({ t: (k.t ?? 0) * dur, v: k.v ?? 0 }));
  if (!keys.length) return 0;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) { const a = keys[i - 1], b = keys[i]; return a.v + (b.v - a.v) * ease((t - a.t) / Math.max(1e-6, b.t - a.t)); }
  return keys[keys.length - 1].v;
}
function pointAlong(pts, v) {
  if (pts.length < 2) return pts[0] || [0, 0, 0];
  const segs = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = K.V3.len(sub(pts[i], pts[i - 1])); segs.push(l); total += l; }
  let d = clamp(v, 0, 1) * total;
  for (let i = 0; i < segs.length; i++) { if (d <= segs[i]) return lerp(pts[i], pts[i + 1], d / segs[i]); d -= segs[i]; }
  return pts[pts.length - 1];
}
function posesAt(design, t, dur) {
  const poses = {};
  for (const rig of design.rigs || []) {
    const v = rigValue(rig, t, dur);
    for (const id of rig.parts || []) {
      const P = (poses[id] ||= { at: [0, 0, 0] });
      if (rig.path) P.at = add(P.at, sub(pointAlong(rig.path, v), rig.path[0]));
      if (rig.slide) P.at = add(P.at, mul(rig.slide, v));
      if (rig.turn) P.extraAngle = (P.extraAngle || 0) + rig.turn * v;
      if (rig.spin) P.spin = (P.spin || 0) + rig.spin * v;
      if (rig.rotate) P.rots = (P.rots || []).concat([{ axis: rig.rotate.axis, about: rig.rotate.about, angle: rig.rotate.angle * v }]);
      if (rig.light) P.lit = v > 0.5;
      if (rig.appear) P.hidden = v <= 0.001;
      if (rig.onto && v >= 0.999) P.on = rig.onto; // it now rests on another part
    }
  }
  return poses;
}
function beatAt(design, t, dur) {
  let b = null, hint = design.hint || '';
  for (const x of design.beats || []) if (t >= (x.t ?? 0) * dur) { b = x; if (x.hint) hint = x.hint; }
  return b ? { ...b, hint } : { hint };
}

// ───────── the figure ─────────
function boundsOf(design) {
  const pts = [];
  for (const p of design.parts) {
    if (p.plan) { const [x, y, w, d] = p.plan; const z = p.z ?? 0, h = p.kind === 'sheet' ? 1 : p.h ?? 10; for (const X of [x, x + w]) for (const Y of [y, y + d]) pts.push([X, Y, z], [X, Y, z + h]); }
    if (p.at) {
      const [x, y] = p.at, z = p.at[2] ?? p.z ?? 0;
      // how far each kind really reaches: a drum lies along x, a lever leans, a wagon is long and low
      if (p.kind === 'drum') pts.push([x, y - p.r, z - p.r], [x + p.len, y + p.r, z + p.r]);
      else if (p.kind === 'wagon') pts.push([x, y, z], [x + (p.len ?? 30), y + (p.width ?? 12), z + (p.h ?? 12)]);
      else if (p.kind === 'lever') pts.push([x, y, z], [x, y, z + (p.len ?? 20) * 0.9]);
      else if (p.kind === 'plaque') pts.push([x, y, z], [x + (p.face === 'side' ? 0 : p.w ?? 40), y + (p.face === 'side' ? p.w ?? 40 : 0), z + (p.h ?? 8) + (p.lift ?? 0)]);
      else pts.push([x, y, z], [x, y, z + (p.h ?? 20)]);
    }
    if (p.from && Array.isArray(p.from)) pts.push([p.from[0], p.from[1], p.from[2] ?? p.z ?? 0]);
    if (p.to && Array.isArray(p.to)) pts.push([p.to[0], p.to[1], p.to[2] ?? p.z ?? 0]);
    if (p.o) pts.push(p.o);
  }
  return pts;
}

/**
 * makeFigure(design, { dur }) → { static, frame(t) } like every other scene.
 * The card (figure number, title, hint, readout) frames the drawing; words stay out of the drawing.
 */
export function makeFigure(design, { dur = 12, sceneTitle = '', lit: litOverride, card = CARD } = {}) {
  const cam = design.camera || {};
  const CARD_ = card;
  const C = K.fit(boundsOf(design), CARD_.w - 80, CARD_.h - 116, { pad: 8, azimuth: cam.azimuth ?? 45, elevation: cam.elevation ?? 30 });
  C.origin[0] += CARD_.x + 40; C.origin[1] += CARD_.y + 58;
  const Cf = K.camera({ azimuth: C.azimuth, elevation: C.elevation, scale: C.scale, origin: C.origin });
  const rigged = new Set((design.rigs || []).flatMap((r) => r.parts || []));
  // Painter's order: far before near (depth), except that a part is never drawn before the part it
  // rests on. The base plate and anything marked `under` (floor inlays, track beds) go first.
  const byId = new Map(design.parts.map((p) => [p.id, p]));
  const isBase = (p) => !p.on || !byId.has(p.on);
  const flat = (p) => p.under ?? p.kind === 'track';
  const layerOf = new Map(design.parts.map((p) => [p.id, isBase(p) ? 0 : flat(p) ? 1 : 2]));
  const floorCache = new Map();
  const floorOf = (p) => { if (!floorCache.has(p.id)) { const ds = (RECIPES[p.kind] || (() => []))(p, Cf, null); floorCache.set(p.id, Math.max(...ds.map((d) => d.z).filter((z) => z > -1e4), -Infinity)); } return floorCache.get(p.id); };
  const draw = (p, pose) => {
    const fn = RECIPES[p.kind];
    if (!fn) return [];
    if (pose?.hidden) return [];
    const lit = pose?.lit ?? p.lit;
    try {
      const ds = fn({ ...p, lit }, Cf, pose && (pose.at || pose.rots || pose.extraAngle || pose.spin) ? pose : null);
      const parent = byId.get(pose?.on || p.on);
      const floor = parent && !isBase(parent) ? floorOf(parent) : -Infinity;
      return ds.map((d) => ({ ...d, z: d.z < -1e4 ? d.z : Math.max(d.z, floor + 0.5), l: layerOf.get(p.id) || 0 }));
    } catch (e) { console.error('part', p.id, e); return []; }
  };
  const still = design.parts.filter((p) => !rigged.has(p.id)).flatMap((p) => draw(p, null));
  const chrome = (beat) => {
    const CARD = CARD_;
    const fig = esc(design.fig || 'Fig 1'), title = esc(design.title || sceneTitle || '');
    const readout = beat?.readout || design.readout || '';
    let hint = beat?.hint || design.hint || '';
    // the readout says what is happening, so it wins: the hint only shows when both fit on the line
    if (hint && hint.length * 10.8 + readout.length * 9.9 + 70 > CARD.w - 52) hint = '';
    return `<rect class="mk-card" x="${CARD.x}" y="${CARD.y}" width="${CARD.w}" height="${CARD.h}" rx="10"/>`
      + `<text class="mk-corner" x="${CARD.x + 26}" y="${CARD.y + 38}">${fig}</text>`
      + `<text class="mk-corner" x="${CARD.x + CARD.w - 26}" y="${CARD.y + 38}" text-anchor="end">${title}</text>`
      + `<text class="mk-corner mk-hint" x="${CARD.x + 26}" y="${CARD.y + CARD.h - 24}">${esc(hint)}</text>`
      + `<text class="mk-corner mk-readout" x="${CARD.x + CARD.w - 26}" y="${CARD.y + CARD.h - 24}" text-anchor="end">${esc(readout)}</text>`;
  };
  return {
    static: '',
    design,
    camera: Cf,
    frame(t) {
      const poses = posesAt(design, t, dur);
      const moving = design.parts.filter((p) => rigged.has(p.id)).flatMap((p) => draw(p, poses[p.id] || null));
      const items = still.concat(moving).sort((a, b) => a.l - b.l || a.z - b.z);
      // a child stays after its parent: parts on a part (levers on their frame) carry the frame's depth floor

      const beat = beatAt(design, t, dur);
      return `<g class="mk-figure">${chrome(beat)}${items.map((d) => d.svg).join('')}</g>`;
    },
  };
}
