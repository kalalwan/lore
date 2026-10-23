import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STOP = new Set('a an the and or of to in on for is are was be it this that with as by at from how what where why when which who do does did can i we you my our me use used using code file files function functions there their its into than then them these those about'.split(' '));

export function tokenize(s) {
  return String(s || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

export class Index {
  constructor() { this.docs = []; this.df = new Map(); this.avg = 0; }
  add(doc) {
    const toks = tokenize(doc.text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.docs.push({ ...doc, tf, len: toks.length || 1 });
  }
  finish() { this.avg = this.docs.reduce((a, d) => a + d.len, 0) / (this.docs.length || 1); return this; }
  search(q, k = 8) {
    const qt = [...new Set(tokenize(q))];
    const N = this.docs.length;
    const k1 = 1.3, b = 0.72;
    const scored = [];
    for (const d of this.docs) {
      let s = 0;
      for (const t of qt) {
        const f = d.tf.get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
        s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / this.avg)));
      }
      if (s > 0) scored.push({ d, s: s * (d.boost || 1) });
    }
    scored.sort((x, y) => y.s - x.s);
    const out = [];
    const perFile = new Map();
    for (const { d, s } of scored) {
      const key = d.path || d.lesson;
      if ((perFile.get(key) || 0) >= 2) continue;
      perFile.set(key, (perFile.get(key) || 0) + 1);
      out.push({ ...d, score: s, tf: undefined });
      if (out.length >= k) break;
    }
    return out;
  }
}

export function buildIndex(root, course, files) {
  const idx = new Index();
  for (const l of course.lessons) {
    idx.add({ type: 'lesson', lesson: l.id, title: l.title, text: `${l.title} ${l.title} ${l.summary} ${l.transcript}`, boost: 1.1 });
  }
  let budget = 60000;
  const code = files.filter((f) => f.symbols?.length || /\.(md|rst)$/i.test(f.path)).sort((a, b) => (a.test ? 1 : 0) - (b.test ? 1 : 0));
  for (const f of code) {
    if (budget <= 0) break;
    for (const s of f.symbols || []) {
      idx.add({ type: 'symbol', path: f.path, start: s.line, end: Math.min(s.end, s.line + 40), title: s.name, text: `${s.name} ${s.name} ${s.doc || ''} ${s.sig || ''} ${f.path}`, boost: f.test ? 0.6 : 1.25 });
      budget--;
    }
    if (f.loc > 4000) continue;
    let text;
    try { text = readFileSync(join(root, f.path), 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 50) {
      idx.add({ type: 'chunk', path: f.path, start: i + 1, end: Math.min(lines.length, i + 60), title: f.path, text: `${f.path} ${lines.slice(i, i + 60).join('\n')}`, boost: f.test ? 0.5 : /\.(md|rst)$/i.test(f.path) ? 0.8 : 1 });
      budget--;
    }
  }
  return idx.finish();
}

export function snippet(root, path, start, end, max = 30) {
  try {
    const lines = readFileSync(join(root, path), 'utf8').split('\n');
    const s = Math.max(1, start);
    const e = Math.min(lines.length, end, s + max - 1);
    return { start: s, end: e, lines: lines.slice(s - 1, e) };
  } catch {
    return null;
  }
}
