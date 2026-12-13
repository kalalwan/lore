// Static reading paths. Only consider bare calls with one matching function in
// scope (this file or a resolved import). Never run the repository.
const bareCall = /(?<![.\w$])([a-zA-Z_$][\w$]*)\s*\(/g;

// Build tools and diagnostics can be large, deeply connected subprojects.
export const auxiliary = path => /(^|\/)(?:rubocops?|lint|eslint|fixtures?|examples?|benchmarks?|debughelpers|diagnostics?|help|Makefile|__tests__)(?:[./]|$)/i.test(path);

function callGraph(a) {
  const defs = new Map();
  for (const f of a.files) {
    if (f.test || auxiliary(f.path) || !f.symbols.length || !a._texts.has(f.path)) continue;
    const lines = a._texts.get(f.path).split('\n');
    const nodes = f.symbols.filter(s => s.kind === 'function' && !/^(_*test|describe|it$)/.test(s.name))
      .map(s => ({ ...s, end: /=>\s*[^{].*;\s*$/.test(s.sig) && !/=>\s*\{/.test(s.sig) ? s.line : s.end, file: f.path, lines, edges: [] }));
    if (nodes.length) defs.set(f.path, nodes);
  }
  for (const f of a.files) {
    const locals = defs.get(f.path);
    if (!locals) continue;
    const scope = new Map();
    // A file import alone doesn't bring all its exports into scope.
    const imported = new Set();
    if (f.family === 'js' || f.family === 'py') {
      const pattern = f.family === 'js' ? /^\s*import\s*\{([^}]+)\}\s*from/gm : /^\s*from\s+[.\w]+\s+import\s+(.+)$/gm;
      for (const match of a._texts.get(f.path).matchAll(pattern)) {
        for (const item of match[1].split(',')) imported.add(item.trim());
      }
    }
    for (const path of [f.path, ...f.imports]) {
      for (const n of defs.get(path) || []) {
        if (path !== f.path && ['js','py'].includes(f.family) && !imported.has(n.name)) continue;
        scope.set(n.name, scope.has(n.name) ? null : n);
      }
    }
    // Attribute nested calls to the innermost definition. Ignore strings and
    // comments so a log message or sample isn't presented as a call site.
    const owners = new Map();
    for (const n of locals) {
      for (let i = n.line; i <= Math.min(n.end, n.line + 350); i++) owners.set(i, n);
    }
    let comment = false, template = false, triple = '';
    const lines = locals[0].lines;
    for (let i = 0; i < lines.length; i++) {
      const n = owners.get(i + 1);

      const line = lines[i];
      let clean = '', quote = '';
      for (let j = 0; j < line.length; j++) {
        const ch = line[j], pair = line.slice(j, j + 2);
        if (triple) { if (line.startsWith(triple,j)) { triple=''; j+=2; } continue; }
        if (comment) { if (pair === '*/') { comment = false; j++; } continue; }
        if (template || quote) {
          if (ch === '\\') j++;
          else if (template && ch === '`') template = false;
          else if (ch === quote) quote = '';
          continue;
        }
        if (f.family === 'py' && (ch === '"' || ch === "'") && line.startsWith(ch.repeat(3),j)) {
          triple=ch.repeat(3);j+=2;continue;
        }
        if (pair === '//' || ch === '#') break;
        if (pair === '/*') { comment = true; j++; }
        else if (ch === '`') template = true;
        else if (ch === '"' || ch === "'") quote = ch;
        else clean += ch;
      }
      if (!n) continue;
      for (const m of clean.matchAll(bareCall)) {
        const to = scope.get(m[1]);
        if (!to || to === n || (to.line === i + 1 && to.file === n.file)) continue;
        const column = line.indexOf(m[0]);
        if (column < 0 || column + m[0].length > 120 || n.edges.some(e => e.to === to)) continue;
        if (to.file !== f.path && f.family === 'js' && !to.exported) continue;
        n.edges.push({ to, at: i + 1 });
      }
    }
  }
  return [...defs.values()].flat();
}

export function readingPaths(a) {
  const nodes = callGraph(a);
  const entries = a.entries.slice(0, 6).map(e => e.path);
  const roots = nodes.filter(n => n.edges.length).sort((x,y) => priority(y) - priority(x));
  function priority(n) {
    const rank = entries.indexOf(n.file);
    const support = /exception|traceback|dotenv|indent|debug|diagnostic|usage|^cmdNames/i.test(n.name);
    return (support ? -28 : 0) + (rank < 0 ? 0 : 20 - rank * 3) + (n.name === 'main' ? 20 : n.exported ? 3 : 0) + Math.min(n.edges.length, 5);
  }
  const paths = [];
  for (const root of roots.slice(0, 180)) {
    let best = null, budget = 300;
    function visit(path, score) {
      if (--budget < 0) return;
      const n = path.at(-1).node;
      if (path.length > 1 && (!best || best.score < score)) best = { path, score };
      if (path.length >= 5) return;
      for (const {to, at} of n.edges) {
        if (path.some(p => p.node === to)) continue;
        const value = (n === root && to.file !== n.file ? 8 : 0) + (/^\s*(?:const|let|return|var)\b/.test(n.lines[at-1]) ? 4 : 0) + (to.file === n.file ? 1 : 6) + Math.min(4, (to.end - to.line) / 6) + (at - n.line <= 10 ? 3 : 0);
        visit([...path.slice(0,-1), { node: n, at }, { node: to }], score + value);
      }
    }
    visit([{ node: root }], priority(root));
    if (best) paths.push(best);
  }
  const used = new Set(), out = [];
  for (const {path} of paths.sort((a,b) => b.score - a.score)) {
    if (path.some(({node}) => used.has(node))) continue;
    path.forEach(({node}) => used.add(node));
    out.push(path);
    if (out.length === 4) break;
  }
  return out;
}
