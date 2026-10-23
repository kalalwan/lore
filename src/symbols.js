import { dirname, posix } from 'node:path';

const KW_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'new', 'sizeof', 'do', 'try', 'with', 'elif', 'match', 'case', 'when', 'unless', 'until', 'loop', 'defer', 'go', 'select', 'foreach', 'using', 'lock', 'synchronized']);

const PATTERNS = {
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/, 'function'],
    [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, 'class'],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/, 'function'],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function/, 'function'],
    [/^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/, 'interface'],
    [/^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*=/, 'type'],
    [/^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, 'enum'],
    [/^\s{2,4}(?:public\s+|private\s+|protected\s+|static\s+|async\s+|readonly\s+|override\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$/, 'method'],
  ],
  py: [
    [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/, 'function'],
    [/^\s*class\s+([A-Za-z_]\w*)\s*[(:]/, 'class'],
  ],
  go: [
    [/^func\s+\([^)]*\)\s*([A-Za-z_]\w*)\s*[(\[]/, 'method'],
    [/^func\s+([A-Za-z_]\w*)\s*[(\[]/, 'function'],
    [/^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/, 'type'],
  ],
  rs: [
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|union)\s+([A-Za-z_]\w*)/, 'type', 2],
    [/^\s*impl(?:<[^>]*>)?\s+(?:[\w:<>]+\s+for\s+)?([A-Za-z_][\w:]*)/, 'impl'],
  ],
  jvm: [
    [/^\s*(?:@\w+\s+)*(?:public|private|protected|internal|open|sealed|abstract|final|static|data|partial|\s)*\s*(class|interface|enum|record|object|struct)\s+([A-Za-z_]\w*)/, 'class', 2],
    [/^\s*(?:public|private|protected|internal|override|open|static|final|abstract|async|virtual|suspend|synchronized|\s)+[\w<>\[\],.? ]+?\s+([A-Za-z_]\w*)\s*\([^;]*$/, 'method'],
    [/^\s*(?:override\s+|private\s+|public\s+|internal\s+|suspend\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*\(/, 'function'],
    [/^\s*def\s+([A-Za-z_]\w*)/, 'function'],
  ],
  c: [
    [/^\s*(?:typedef\s+)?(struct|class|enum|union|namespace)\s+([A-Za-z_]\w*)\s*(?:final\s*)?(?::[^{]*)?\{?\s*$/, 'type', 2],
    [/^(?!\s)(?:static\s+|inline\s+|extern\s+|const\s+|virtual\s+|unsigned\s+|signed\s+|struct\s+)*[A-Za-z_][\w:<>,]*[\s*&]+\**([A-Za-z_][\w:~]*)\s*\([^;]*$/, 'function'],
  ],
  rb: [
    [/^\s*def\s+(?:self\.)?([A-Za-z_]\w*[!?=]?)/, 'function'],
    [/^\s*(class|module)\s+([A-Z][\w:]*)/, 'class', 2],
  ],
  php: [
    [/^\s*(?:public|private|protected|static|final|abstract|\s)*function\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:abstract\s+|final\s+)?(class|interface|trait|enum)\s+([A-Za-z_]\w*)/, 'class', 2],
  ],
  swift: [
    [/^\s*(?:@\w+\s+)*(?:public\s+|private\s+|internal\s+|fileprivate\s+|open\s+|static\s+|override\s+|final\s+|mutating\s+)*func\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:public\s+|private\s+|internal\s+|open\s+|final\s+)*(class|struct|enum|protocol|actor|extension)\s+([A-Za-z_]\w*)/, 'class', 2],
  ],
  ex: [
    [/^\s*defmodule\s+([A-Z][\w.]*)/, 'class'],
    [/^\s*defp?\s+([a-z_]\w*[!?]?)/, 'function'],
    [/^([a-z_]\w*)\s*\([^)]*\)\s*->/, 'function'],
  ],
  ml: [
    [/^(?:let|and)\s+(?:rec\s+)?([a-z_][\w']*)/, 'function'],
    [/^([a-z_][\w']*)\s*::/, 'function'],
    [/^(?:type|data|newtype|module)\s+([A-Za-z_][\w']*)/, 'type'],
  ],
  lisp: [[/^\s*\((?:defn-?|defun|defmacro|define|def)\s+\(?([^\s()]+)/, 'function']],
  lua: [[/^\s*(?:local\s+)?function\s+([\w.:]+)/, 'function']],
  sh: [[/^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{?/, 'function'], [/^([A-Za-z_][\w-]*):(?:[^=]|$)/, 'target']],
  sql: [[/^\s*create\s+(?:or\s+replace\s+)?(table|view|function|procedure|index|trigger)\s+(?:if\s+not\s+exists\s+)?([\w."]+)/i, 'table', 2]],
  other: [[/^\s*(?:sub|function|def|fn|func|proc)\s+([A-Za-z_]\w*)/, 'function']],
};

const BRACE_FAMILIES = new Set(['js', 'go', 'rs', 'jvm', 'c', 'php', 'swift', 'sh', 'other']);

function blockEnd(lines, start, family) {
  const max = Math.min(lines.length - 1, start + 160);
  if (BRACE_FAMILIES.has(family)) {
    let depth = 0, opened = false;
    for (let i = start; i <= max; i++) {
      const l = lines[i].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '').replace(/\/\/.*$/, '');
      for (const ch of l) {
        if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--;
      }
      if (opened && depth <= 0) return i;
      if (!opened && i > start + 3) return start;
    }
    return opened ? max : start;
  }
  if (family === 'py' || family === 'ml' || family === 'ex' || family === 'rb' || family === 'lua') {
    const indent = (lines[start].match(/^\s*/) || [''])[0].length;
    let last = start;
    for (let i = start + 1; i <= max; i++) {
      const l = lines[i];
      if (!l.trim()) continue;
      const ind = (l.match(/^\s*/) || [''])[0].length;
      if (ind <= indent && !/^\s*(\)|\]|\}|end\b|else|elif|except|finally|rescue)/.test(l)) break;
      last = i;
    }
    if (family === 'rb' || family === 'ex' || family === 'lua') {
      for (let i = last + 1; i <= Math.min(max, last + 2); i++) if (/^\s*end\b/.test(lines[i])) return i;
    }
    return last;
  }
  return Math.min(max, start + 12);
}

function docAbove(lines, i, family) {
  const doc = [];
  for (let j = i - 1; j >= 0 && j >= i - 25; j--) {
    const l = lines[j].trim();
    if (/^(\/\/\/?|#(?!\[|!|include|define|if|endif|pragma)|--|;;|\*|\/\*\*?|\*\/|%)/.test(l)) {
      if (/^@\w+/.test(l)) continue;
      doc.unshift(l.replace(/^(\/\*\*?|\*\/|\/\/\/?|#+|--|;;+|\*|%)\s?/, '').replace(/\*\/$/, '').trim());
    } else if (/^@[\w.]+(\(.*\))?$/.test(l) || /^#\[.*\]$/.test(l)) {
      continue;
    } else break;
  }
  if (family === 'py' || family === 'ex') {
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const m = lines[j].match(/^\s*(?:@doc\s+)?(?:r|u)?("""|''')(.*)$/);
      if (m) {
        const out = [m[2].replace(m[1], '')];
        if (!m[2].includes(m[1])) {
          for (let k = j + 1; k < Math.min(lines.length, j + 15); k++) {
            if (lines[k].includes(m[1])) { out.push(lines[k].split(m[1])[0]); break; }
            out.push(lines[k].trim());
          }
        }
        return clean(out.join(' '));
      }
    }
  }
  return clean(doc.join(' '));
}

function clean(s) {
  return s.replace(/\s+/g, ' ').replace(/@(param|return|returns|throws)\b.*$/i, '').replace(/^[-=*\s]+|[-=*\s]+$/g, '').trim().slice(0, 300);
}

export function extractSymbols(file) {
  if (!file.text) return [];
  const pats = PATTERNS[file.family];
  if (!pats) return [];
  const lines = file.text.split('\n');
  const out = [];
  const seen = new Set();
  for (let i = 0; i < lines.length && out.length < 400; i++) {
    const line = lines[i];
    if (line.length > 400) continue;
    for (const [re, kind, grp] of pats) {
      const m = line.match(re);
      if (!m) continue;
      let name = m[grp || 1];
      let k = kind;
      if (grp === 2) { k = m[1].toLowerCase(); }
      if (!name || KW_SKIP.has(name) || name.length < 2) continue;
      if (kind === 'method' && /^\s*(return|throw|await|else|new)\b/.test(line)) continue;
      const key = `${name}:${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const end = blockEnd(lines, i, file.family);
      out.push({ name, kind: k, line: i + 1, end: end + 1, exported: /\bexport\b|\bpub\b|\bpublic\b|^[A-Z]/.test(line.trim()) || (file.family === 'go' && /^[A-Z]/.test(name)), doc: docAbove(lines, i, file.family), sig: line.trim().slice(0, 160) });
      break;
    }
  }
  return out;
}

const IMPORT_PATTERNS = {
  js: [/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g, /import\s*\(?\s*['"]([^'"]+)['"]/g, /require\(\s*['"]([^'"]+)['"]\s*\)/g],
  py: [/^\s*from\s+([.\w]+)\s+import/gm, /^\s*import\s+([\w.]+)/gm],
  go: [/^\s*(?:import\s+)?(?:\w+\s+)?"([^"]+)"\s*$/gm],
  rs: [/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm, /^\s*use\s+(crate::[\w:]+)/gm],
  jvm: [/^\s*import\s+(?:static\s+)?([\w.]+)/gm, /^\s*using\s+([\w.]+)\s*;/gm],
  c: [/^\s*#\s*include\s*"([^"]+)"/gm],
  rb: [/require_relative\s+['"]([^'"]+)['"]/g, /require\s+['"]([^'"]+)['"]/g],
  php: [/(?:require|include)(?:_once)?\s*\(?\s*[^'"]*['"]([^'"]+)['"]/g, /^\s*use\s+([\w\\]+)/gm],
  swift: [],
  ex: [/^\s*(?:alias|import|use)\s+([A-Z][\w.]*)/gm],
  lua: [/require\s*\(?\s*['"]([^'"]+)['"]/g],
};

export function extractImports(file) {
  if (!file.text) return [];
  const pats = IMPORT_PATTERNS[file.family] || [];
  const out = new Set();
  const text = file.text.length > 200000 ? file.text.slice(0, 200000) : file.text;
  for (const re of pats) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) out.add(m[1]);
  }
  return [...out];
}

export function buildResolver(files, root) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const byBase = new Map();
  const bySuffix = new Map();
  for (const f of files) {
    const b = f.path.split('/').pop();
    if (!byBase.has(b)) byBase.set(b, []);
    byBase.get(b).push(f.path);
  }
  const dirs = new Map();
  for (const f of files) {
    const d = posix.dirname(f.path);
    if (!dirs.has(d)) dirs.set(d, []);
    dirs.get(d).push(f.path);
  }
  let goModule = null;
  const gomod = byPath.get('go.mod');
  if (gomod?.text) goModule = (gomod.text.match(/^module\s+(\S+)/m) || [])[1];
  const goMods = files.filter((f) => f.path.endsWith('/go.mod') && f.text).map((f) => ({ dir: posix.dirname(f.path), mod: (f.text.match(/^module\s+(\S+)/m) || [])[1] })).filter((x) => x.mod);

  const jsExt = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'];
  const tryJS = (base) => {
    for (const e of jsExt) {
      const p = posix.normalize(base + e);
      if (byPath.has(p)) return p;
    }
    const noExt = base.replace(/\.(js|mjs|cjs|jsx)$/, '');
    if (noExt !== base) return tryJS(noExt);
    return null;
  };
  const aliasRoots = ['src', 'app', 'lib', ''];

  return function resolve(from, spec, family) {
    const dir = posix.dirname(from);
    if (family === 'js') {
      if (spec.startsWith('.')) return tryJS(posix.join(dir, spec));
      if (/^[@~#]\//.test(spec)) {
        for (const r of aliasRoots) { const p = tryJS(posix.join(r, spec.slice(2))); if (p) return p; }
      }
      if (spec.startsWith('/')) return tryJS(spec.slice(1));
      for (const r of ['src', '']) { const p = !spec.startsWith('@') || spec.split('/').length > 2 ? tryJS(posix.join(r, spec)) : null; if (p && !p.startsWith('node_modules')) return p; }
      return null;
    }
    if (family === 'py') {
      let s = spec;
      let base = '';
      if (s.startsWith('.')) {
        const dots = s.match(/^\.+/)[0].length;
        base = dir;
        for (let i = 1; i < dots; i++) base = posix.dirname(base);
        s = s.slice(dots);
      }
      const rel = s.replace(/\./g, '/');
      const cands = [];
      const join = (a, b) => (a && a !== '.' ? `${a}/${b}` : b);
      for (const r of base ? [base] : ['', 'src', dir, ...new Set(files.filter((f) => f.path.endsWith('/__init__.py')).map((f) => posix.dirname(posix.dirname(f.path))).filter((d) => d !== '.').slice(0, 5))]) {
        if (!rel) { cands.push(join(r, '__init__.py')); continue; }
        cands.push(join(r, `${rel}.py`), join(r, `${rel}/__init__.py`));
        const parent = rel.split('/').slice(0, -1).join('/');
        if (parent) cands.push(join(r, `${parent}.py`), join(r, `${parent}/__init__.py`));
      }
      for (const c of cands) if (byPath.has(posix.normalize(c))) return posix.normalize(c);
      return null;
    }
    if (family === 'go') {
      const mods = goMods.length ? goMods : goModule ? [{ dir: '.', mod: goModule }] : [];
      for (const m of mods) {
        if (spec === m.mod || spec.startsWith(m.mod + '/')) {
          const sub = spec.slice(m.mod.length).replace(/^\//, '');
          const d = posix.normalize(m.dir === '.' ? sub || '.' : posix.join(m.dir, sub));
          const list = dirs.get(d);
          if (list) return list.find((p) => p.endsWith('.go') && !p.endsWith('_test.go')) || list[0];
        }
      }
      return null;
    }
    if (family === 'rs') {
      if (spec.startsWith('crate::')) {
        const parts = spec.slice(7).split('::');
        const srcDir = from.includes('/src/') ? from.slice(0, from.indexOf('/src/') + 4) : 'src';
        for (let n = parts.length; n > 0; n--) {
          const p = parts.slice(0, n).join('/');
          for (const c of [`${srcDir}/${p}.rs`, `${srcDir}/${p}/mod.rs`]) if (byPath.has(c)) return c;
        }
        return null;
      }
      for (const c of [`${dir}/${spec}.rs`, `${dir}/${spec}/mod.rs`]) if (byPath.has(c)) return c;
      return null;
    }
    if (family === 'jvm' || family === 'ex') {
      const parts = spec.split('.');
      const cls = parts[parts.length - 1];
      const relPath = parts.join('/');
      for (const ext of ['.java', '.kt', '.scala', '.cs', '.groovy', '.ex']) {
        const cands = byBase.get(cls + ext) || byBase.get(cls.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase() + ext);
        if (cands) return cands.find((p) => p.includes(relPath)) || cands[0];
      }
      return null;
    }
    if (family === 'c') {
      const p = posix.normalize(posix.join(dir, spec));
      if (byPath.has(p)) return p;
      const cands = byBase.get(spec.split('/').pop());
      if (cands) return cands.find((c) => c.endsWith(spec)) || cands[0];
      return null;
    }
    if (family === 'rb' || family === 'lua' || family === 'php') {
      const s = spec.replace(/\\/g, '/');
      for (const c of [posix.join(dir, s), posix.join(dir, s + '.rb'), s + '.rb', 'lib/' + s + '.rb', s.replace(/\./g, '/') + '.lua', posix.join(dir, s + '.php'), s + '.php']) {
        const p = posix.normalize(c);
        if (byPath.has(p)) return p;
      }
      const cands = byBase.get(s.split('/').pop() + '.php');
      return cands ? cands[0] : null;
    }
    return null;
  };
}

export function fileDoc(file) {
  if (!file.text) return '';
  const head = file.text.slice(0, 4000).replace(/^#![^\n]*\n/, '').replace(/^\s*(?:(?:\/\/|#)\s*-\*-.*\n|(?:\/\/|#)\s*(?:Copyright|SPDX|@license|eslint|prettier|type:|noqa|pylint).*\n)*/i, '');
  let m;
  if ((m = head.match(/^\s*(?:r|u)?("""|\'\'\')([\s\S]*?)\1/))) return clean(m[2]);
  if ((m = head.match(/^\s*\/\*\*?([\s\S]*?)\*\//))) { const t = clean(m[1].replace(/^\s*\*\s?/gm, '')); if (!/copyright|license/i.test(t)) return t; }
  const lines = [];
  for (const l of head.split('\n')) {
    const t = l.trim();
    if (/^(\/\/[\/!]?|#(?!include|define|if|\[|!)|--)/.test(t)) { lines.push(t.replace(/^(\/\/[\/!]?|#|--)\s?/, '')); continue; }
    if (!t && !lines.length) continue;
    break;
  }
  const t = clean(lines.join(' '));
  return /copyright|license|generated|do not edit/i.test(t) ? '' : t;
}
