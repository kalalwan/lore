import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Index } from '../web/search-core.js';
export { tokenize, Index } from '../web/search-core.js';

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
