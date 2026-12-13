// BM25 search over lessons, symbols and code chunks. Shared by the local server (src/search.js) and by
// exported static sites, which search in the browser.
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
