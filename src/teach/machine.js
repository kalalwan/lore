// Machine designs: the format, the parts catalogue the imaginer may use, and the critic that checks a
// design before it is rendered. Designs are plain JSON so a model can write them and the browser can
// draw them (web/machine/figure.js).
//
// A design:
// {
//   kind: 'machine', version: 1, fig, title,
//   concept: 'what idea this explains',
//   object: 'the real physical thing it is (one line)',
//   moves: 'what moves, and what that motion means (one sentence)',
//   mapping: [{ idea, part }],              // every important idea maps to a physical part
//   narration: 'optional voice-over for the scene, 2 to 4 sentences, describing the machine working',
//   camera: { azimuth, elevation },
//   parts: [{ id, kind, on, ...kind fields }], // see CATALOGUE; every part rests on another except the base
//   rigs:  [{ id, parts: [ids], path | slide | turn | rotate | spin | light | appear, keys: [{ t, v }] }],
//   beats: [{ t, readout, hint }],           // t is a fraction of the scene, readouts are short and true
// }

export const CATALOGUE = {
  plate: 'The base everything stands on. { plan: [x, y, w, d], z: 0, h: 8, r, ruler?: { y, from, to }, label?: { text, at: [x, y] } }',
  block: 'A box: a case, a frame, a carriage, a table, a drawer front. { plan: [x, y, w, d], z, h, r?, screws?, engrave?: text on top, sign?: { text, size?, face: "near" (toward the viewer) | "front" | "right" }, tone?, lit? }',
  post: 'A round post with a collar. { at: [x, y], z, h, r, cap? }',
  cylinder: 'A round part on any axis: a drum, a roller, a pipe stub, a knob. { o: [x, y, z], axis: [ax, ay, az], len, r, tone?, lit? }',
  rod: 'A thin bar between two points: a link, an arm, rodding, a blade. { from: [x, y, z], to: [x, y, z], r?, tone? }',
  track: 'Two rails on sleepers between floor points. { from: [x, y], to: [x, y], z, gauge? }',
  lever: 'A lever on a pivot block; rig "turn" swings it. { at: [x, y], z, len, angle, plate?: short text }',
  wagon: 'A wagon or cart that runs along x, with a label on its side; rig "path" moves it. { at: [x, y, z], len, width, h, label, lit? }',
  stop: 'A buffer stop at the end of a track. { at: [x, y], z }',
  plaque: 'An upright nameplate facing the viewer: the name of a route, a slot, a drawer. { at: [x, y], z, w, h, text, size?, face?: "front" | "side" }',
  cabin: 'A small building with a window band and a roof: a tower, a booth, an office. { plan: [x, y, w, d], z, h, sign? }',
  spring: 'A coil spring along x. { from: x0, to: x1, y, z, r, turns }',
  drum: 'A drum along x with marks on it (pins, holes, notes); rig "spin" turns it. { at: [x, y, z], len, r, marks: [{ s, angle, on? }] }',
  sheet: 'A flat card or paper lying on a face, with short lines of text. { plan: [x, y, w, d], z, lines: [text], hot?: index of the line to highlight }',
};
export const RIG_KINDS = {
  path: 'path: [[x, y, z], ...] moves the parts along these points (they start at the first point)',
  slide: 'slide: [dx, dy, dz] moves the parts by this much at v = 1',
  turn: 'turn: radians, swings a lever by this much at v = 1',
  rotate: 'rotate: { axis, about, angle } turns parts about an axis through a point',
  spin: 'spin: radians, turns a drum',
  light: 'light: true makes the parts the lit accent while v > 0.5',
  appear: 'appear: true hides the parts until v > 0',
  onto: 'onto: part id, on a path or slide rig: once the move finishes, the parts rest on that part (so they draw above it)',
};

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isVec = (v, n) => Array.isArray(v) && v.length === n && v.every(isNum);

/** Structural checks: anything that would fail to render or break the rules. Returns a list of problems. */
export function validateMachine(d) {
  const out = [];
  if (!d || typeof d !== 'object') return ['not an object'];
  if (!Array.isArray(d.parts) || !d.parts.length) return ['no parts'];
  const ids = new Set();
  for (const p of d.parts) {
    if (!p || typeof p.id !== 'string') { out.push('a part has no id'); continue; }
    if (ids.has(p.id)) out.push(`duplicate part id ${p.id}`);
    ids.add(p.id);
    if (!CATALOGUE[p.kind]) out.push(`part ${p.id} has unknown kind ${p.kind}`);
    if (p.plan && !isVec(p.plan, 4)) out.push(`part ${p.id} plan must be [x, y, w, d]`);
    if (p.at && !(isVec(p.at, 2) || isVec(p.at, 3))) out.push(`part ${p.id} at must be [x, y] or [x, y, z]`);
  }
  const bases = d.parts.filter((p) => !p.on);
  if (bases.length !== 1) out.push(`exactly one part may stand on nothing (the base); found ${bases.length}`);
  for (const p of d.parts) if (p.on && !ids.has(p.on)) out.push(`part ${p.id} rests on missing part ${p.on}`);
  for (const r of d.rigs || []) {
    if (!Array.isArray(r.parts) || !r.parts.length) out.push(`rig ${r.id} moves no parts`);
    for (const id of r.parts || []) if (!ids.has(id)) out.push(`rig ${r.id} moves missing part ${id}`);
    if (!Array.isArray(r.keys) || !r.keys.length || r.keys.some((k) => !isNum(k.t) || !isNum(k.v) || k.t < 0 || k.t > 1)) out.push(`rig ${r.id} needs keys [{ t: 0..1, v }]`);
    if (r.path && (!Array.isArray(r.path) || r.path.length < 2 || !r.path.every((q) => isVec(q, 3)))) out.push(`rig ${r.id} path needs at least two [x, y, z] points`);
  }
  return out;
}

/**
 * The craft critic, after Anatomy's rules: a design should be a recognisable object with many small
 * parts, one lit accent, motion that means something, and readouts that say what is happening.
 * Returns { ok, issues: [{ rule, note }] }.
 */
export function critiqueMachine(d) {
  const issues = [];
  const add = (rule, note) => issues.push({ rule, note });
  for (const p of validateMachine(d)) add('valid', p);
  if (!issues.length) {
    if (d.parts.length < 14) add('detail', `Only ${d.parts.length} parts. A machine reads as real when it has many small parts that each do a job: aim for 20 or more.`);
    const lit = d.parts.filter((p) => p.lit);
    if (lit.length !== 1) add('one-accent', `Exactly one part should be lit at rest (the thing to watch); ${lit.length} are.`);
    if (!(d.rigs || []).length) add('moves', 'Nothing moves. The motion is the explanation.');
    if (!d.object || !d.moves) add('object', 'Say what the object is and what its motion means.');
    if (!Array.isArray(d.mapping) || d.mapping.length < 3) add('mapping', 'Map at least three ideas to physical parts.');
    if (!(d.beats || []).some((b) => b.readout)) add('readout', 'Give the card a live readout that says what is happening.');
    const words = d.parts.filter((p) => p.kind === 'plaque' || p.engrave || p.sign).length;
    if (words > 8) add('words', `${words} parts carry words. Keep words to names the code really uses; let the machine do the explaining.`);
    if (/\b(box|layer|stack|arrow|node)s?\b/i.test(d.object || '')) add('abstract', 'The object sounds abstract. Pick a real machine someone could build.');
  }
  return { ok: !issues.some((i) => i.rule === 'valid'), issues };
}

/** The design brief the imaginer gives a model: rules first, then the catalogue. */
export function catalogueText() {
  return `Part kinds:\n${Object.entries(CATALOGUE).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\nRig kinds (each rig has parts: [ids] and keys: [{ t: 0..1, v }], eased between keys):\n${Object.values(RIG_KINDS).map((v) => `- ${v}`).join('\n')}`;
}
