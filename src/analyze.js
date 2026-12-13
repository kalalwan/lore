import { LoreError } from './util.js';
import { posix, basename } from 'node:path';
import { scan, languageStats, gitInfo, CODE_FAMILIES } from './scan.js';
import { extractSymbols, extractImports, buildResolver, fileDoc } from './symbols.js';
import { detectConcepts } from './concepts.js';
import { humanize } from './util.js';

const CONTAINERS = new Set(['packages', 'apps', 'services', 'crates', 'libs', 'modules', 'cmd', 'internal', 'pkg', 'plugins', 'components', 'projects', 'extensions', 'tools']);
const TEST_RE = /(^|\/)(tests?|__tests__|spec|specs|testing|e2e|fixtures?|testdata|benchmarks?|examples?|samples?|demo|docs?)(\/|$)|[._-](test|spec)\.[a-z]+$|_test\.go$|^test_.*\.py$|\/test_[^/]*\.py$/i;

export function isTestPath(p) { return TEST_RE.test(p); }

function chooseModules(code) {
  const locUnder = (prefix) => code.filter((f) => (prefix ? f.path.startsWith(prefix + '/') : true)).reduce((a, f) => a + f.loc, 0);
  const childDirs = (prefix) => {
    const m = new Map();
    for (const f of code) {
      if (prefix && !f.path.startsWith(prefix + '/')) continue;
      const rest = prefix ? f.path.slice(prefix.length + 1) : f.path;
      const parts = rest.split('/');
      if (parts.length < 2) continue;
      const d = prefix ? `${prefix}/${parts[0]}` : parts[0];
      m.set(d, (m.get(d) || 0) + f.loc);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  let base = '';
  for (let guard = 0; guard < 6; guard++) {
    const total = locUnder(base);
    const kids = childDirs(base).filter(([d]) => !TEST_RE.test(d + '/'));
    if (kids.length === 0) break;
    const [top, loc] = kids[0];
    const name = top.split('/').pop();
    if (loc / (total || 1) >= 0.72 && !CONTAINERS.has(name)) { base = top; continue; }
    break;
  }
  const modules = [];
  const baseTotal = locUnder(base) || 1;
  const loose = code.filter((f) => posix.dirname(f.path) === (base || '.')).sort((a, b) => b.loc - a.loc);
  const looseLoc = loose.reduce((a, f) => a + f.loc, 0);
  if (looseLoc / baseTotal > 0.4) {
    for (const f of loose.slice(0, 10)) if (f.loc / baseTotal >= 0.025) modules.push('file:' + f.path);
  }
  for (const [dir] of childDirs(base)) {
    const name = dir.split('/').pop();
    const subs = childDirs(dir);
    if (CONTAINERS.has(name) && subs.length >= 2) {
      for (const [sub] of subs) modules.push(sub);
      const loose = code.some((f) => posix.dirname(f.path) === dir);
      if (loose) modules.push(dir + '/*');
    } else modules.push(dir);
  }
  return { base, prefixes: modules };
}

function moduleOf(path, prefixes, base) {
  let best = null;
  if (prefixes.includes('file:' + path)) return 'file:' + path;
  if (base && !path.startsWith(base + '/')) return '*';
  for (const p of prefixes) {
    if (p.startsWith('file:')) continue;
    if (p.endsWith('/*')) { if (posix.dirname(path) === p.slice(0, -2)) return p; continue; }
    if (path.startsWith(p + '/') && (!best || p.length > best.length)) best = p;
  }
  return best || (base ? `${base}/*` : '*');
}

function readmeInfo(files) {
  const f = files.find((x) => /^readme(\.(md|rst|txt|markdown))?$/i.test(x.path)) || files.find((x) => /(^|\/)readme\.md$/i.test(x.path));
  if (!f?.text) return { path: null, title: null, summary: '', sections: [], codeBlocks: [] };
  const text = f.text.replace(/<!--[\s\S]*?-->/g, '');
  const lines = text.split('\n');
  const title = (lines.find((l) => /^#\s+/.test(l)) || '').replace(/^#\s+/, '').replace(/<[^>]+>/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
  const paras = [];
  let cur = [];
  let inCode = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) { inCode = !inCode; if (cur.length) { paras.push(cur.join(' ')); cur = []; } continue; }
    if (inCode) continue;
    if (!l.trim() || /^#/.test(l) || /^\s*[-*|>]/.test(l) || /^\s*\d+\./.test(l)) { if (cur.length) { paras.push(cur.join(' ')); cur = []; } continue; }
    cur.push(l.trim());
  }
  if (cur.length) paras.push(cur.join(' '));
  const cleanMd = (s) => s.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[\s*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/[`*_]{1,3}/g, '').replace(/\s+/g, ' ').trim();
  const good = paras.map(cleanMd).filter((p) => p.length > 40 && /[a-z]/.test(p) && !/^\[|^\(|^https?:/.test(p) && p.split(' ').length > 6 && !/badge|shields\.io/i.test(p));
  const tname = (title || '').split(/\s/)[0].toLowerCase();
  const score = (p, i) => (/\b(is|are) an? \b/i.test(p.slice(0, 160)) ? 4 : 0) + (tname && p.toLowerCase().startsWith(tname) ? 3 : 0) + (/release|announce|sponsor|thank|star|we're excited|discord|twitter/i.test(p) ? -5 : 0) + (/:$/.test(p) ? -4 : 0) - i * 0.3;
  const summary = good.map((p, i) => ({ p, s: score(p, i) })).sort((a, b) => b.s - a.s)[0]?.p || '';
  const sections = lines.filter((l) => /^#{2,3}\s/.test(l)).map((l) => l.replace(/^#+\s*/, '').replace(/[`*_]/g, '').trim()).slice(0, 30);
  const codeBlocks = [];
  const re = /```(\w*)\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text)) && codeBlocks.length < 40) {
    const before = text.slice(Math.max(0, m.index - 300), m.index);
    const heading = (before.match(/#+\s*([^\n]+)\n[^#]*$/) || [])[1] || '';
    codeBlocks.push({ lang: m[1], code: m[2].trim(), heading: heading.trim() });
  }
  return { path: f.path, title, summary: summary.slice(0, 600), sections, codeBlocks };
}

function manifests(files) {
  const get = (p) => files.find((f) => f.path === p)?.text;
  const out = { name: null, description: null, kinds: [], scripts: {}, deps: [] };
  const pkg = get('package.json');
  if (pkg) {
    try {
      const j = JSON.parse(pkg);
      out.name = j.name; out.description = j.description; out.kinds.push('npm');
      out.scripts = j.scripts || {};
      out.deps = Object.keys({ ...(j.dependencies || {}), ...(j.peerDependencies || {}) });
      out.devDeps = Object.keys(j.devDependencies || {});
      out.bin = typeof j.bin === 'string' ? { [j.name]: j.bin } : j.bin || null;
      out.main = j.main || j.module || (j.exports && typeof j.exports === 'string' ? j.exports : null);
      out.workspaces = Array.isArray(j.workspaces) ? j.workspaces : j.workspaces?.packages || null;
      out.packageManager = files.some((f) => f.path === 'pnpm-workspace.yaml') || /pnpm/.test(j.packageManager || '') ? 'pnpm' : /yarn/.test(j.packageManager || '') ? 'yarn' : /bun/.test(j.packageManager || '') ? 'bun' : 'npm';
    } catch {}
  }
  const py = get('pyproject.toml');
  if (py) {
    out.kinds.push('python');
    out.name ||= (py.match(/^name\s*=\s*"([^"]+)"/m) || [])[1];
    out.description ||= (py.match(/^description\s*=\s*"([^"]+)"/m) || [])[1];
    const scr = py.match(/\[project\.scripts\]([\s\S]*?)(\n\[|$)/);
    if (scr) for (const m of scr[1].matchAll(/^([\w-]+)\s*=\s*"([^"]+)"/gm)) out.scripts[m[1]] = m[2];
    const deps = py.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
    if (deps) out.deps.push(...[...deps[1].matchAll(/"([A-Za-z0-9_.-]+)/g)].map((m) => m[1]));
  }
  if (get('setup.py')) out.kinds.push('python');
  const req = get('requirements.txt');
  if (req) { out.kinds.push('python'); out.deps.push(...req.split('\n').map((l) => l.split(/[=<>~!;\[ ]/)[0].trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('-'))); }
  const gomod = get('go.mod');
  if (gomod) { out.kinds.push('go'); out.name ||= (gomod.match(/^module\s+(\S+)/m) || [])[1]?.split('/').pop(); out.deps.push(...[...gomod.matchAll(/^\s+([\w./-]+)\s+v/gm)].map((m) => m[1].split('/').slice(-1)[0])); }
  const cargo = get('Cargo.toml');
  if (cargo) {
    out.kinds.push('rust');
    out.name ||= (cargo.match(/^name\s*=\s*"([^"]+)"/m) || [])[1];
    out.description ||= (cargo.match(/^description\s*=\s*"([^"]+)"/m) || [])[1];
    const deps = cargo.match(/\[dependencies\]([\s\S]*?)(\n\[|$)/);
    if (deps) out.deps.push(...[...deps[1].matchAll(/^([\w-]+)\s*=/gm)].map((m) => m[1]));
  }
  if (get('pom.xml')) out.kinds.push('maven');
  if (files.some((f) => /^build\.gradle(\.kts)?$/.test(f.path))) out.kinds.push('gradle');
  if (get('Gemfile')) out.kinds.push('ruby');
  if (get('composer.json')) out.kinds.push('php');
  if (get('mix.exs')) out.kinds.push('elixir');
  if (files.some((f) => f.path.endsWith('.csproj') || f.path.endsWith('.sln'))) out.kinds.push('dotnet');
  if (get('Package.swift')) out.kinds.push('swift');
  if (get('CMakeLists.txt')) out.kinds.push('cmake');
  if (get('Makefile')) { out.kinds.push('make'); out.makeTargets = [...get('Makefile').matchAll(/^([a-zA-Z][\w-]*):(?!=)/gm)].map((m) => m[1]).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20); }
  if (files.some((f) => /(^|\/)Dockerfile$/.test(f.path))) out.kinds.push('docker');
  if (files.some((f) => /^(docker-)?compose\.ya?ml$/.test(f.path))) out.kinds.push('compose');
  out.deps = [...new Set(out.deps)].slice(0, 60);
  out.kinds = [...new Set(out.kinds)];
  return out;
}

function setupSteps(man, readme, files) {
  const steps = [];
  const add = (label, cmd, source) => { if (cmd && !steps.some((s) => s.cmd === cmd)) steps.push({ label, cmd, source }); };
  const pm = man.packageManager || 'npm';
  if (man.kinds.includes('npm')) {
    add('Install dependencies', `${pm} install`, 'package.json');
    const s = man.scripts || {};
    for (const k of ['dev', 'start', 'build', 'test', 'lint']) if (s[k]) add({ dev: 'Run in development', start: 'Start it', build: 'Build', test: 'Run the tests', lint: 'Lint' }[k], `${pm}${pm === 'npm' && !['start', 'test'].includes(k) ? ' run' : ''} ${k}`, `package.json → "${s[k]}"`);
  }
  if (man.kinds.includes('python')) {
    if (files.some((f) => f.path === 'pyproject.toml')) add('Install in editable mode', 'pip install -e .', 'pyproject.toml');
    else if (files.some((f) => f.path === 'requirements.txt')) add('Install dependencies', 'pip install -r requirements.txt', 'requirements.txt');
    if (files.some((f) => /^tests?\//.test(f.path))) add('Run the tests', 'pytest', 'tests/');
  }
  if (man.kinds.includes('go')) { add('Build everything', 'go build ./...', 'go.mod'); add('Run the tests', 'go test ./...', 'go.mod'); }
  if (man.kinds.includes('rust')) { add('Build', 'cargo build', 'Cargo.toml'); add('Run the tests', 'cargo test', 'Cargo.toml'); }
  if (man.kinds.includes('maven')) add('Build and test', 'mvn verify', 'pom.xml');
  if (man.kinds.includes('gradle')) add('Build and test', './gradlew build', 'build.gradle');
  if (man.kinds.includes('ruby')) add('Install gems', 'bundle install', 'Gemfile');
  if (man.kinds.includes('elixir')) { add('Fetch deps', 'mix deps.get', 'mix.exs'); add('Run the tests', 'mix test', 'mix.exs'); }
  if (man.kinds.includes('dotnet')) { add('Build', 'dotnet build', '.csproj'); add('Run the tests', 'dotnet test', '.csproj'); }
  if (man.kinds.includes('cmake')) add('Configure and build', 'cmake -B build && cmake --build build', 'CMakeLists.txt');
  if (man.kinds.includes('make') && man.makeTargets?.length) for (const t of man.makeTargets.filter((t) => /^(install|setup|build|test|run|dev|all)$/.test(t)).slice(0, 3)) add(`make ${t}`, `make ${t}`, 'Makefile');
  if (man.kinds.includes('compose')) add('Start the services', 'docker compose up', 'compose file');
  const shellish = readme.codeBlocks.filter((b) => /^(sh|bash|shell|console|zsh|)$/.test(b.lang) && /(install|clone|run|build|start|test|make|cargo|go |npm|pnpm|yarn|pip|uv |poetry|docker)/i.test(b.code) && b.code.split('\n').length <= 8);
  for (const b of shellish.slice(0, 4)) {
    const raw = b.code.split('\n');
    const prompted = raw.some((l) => /^\s*[$>]\s/.test(l));
    const cmd = raw.filter((l) => (prompted ? /^\s*[$>]\s/.test(l) : !/^\s/.test(l))).map((l) => l.replace(/^\s*[$>]\s?/, '')).filter((l) => l.trim() && !l.trim().startsWith('#')).slice(0, 3).join('\n');
    if (/^[\w./-]+(?:\s|$)/.test(cmd) && cmd.length < 200) add(/install/i.test(cmd) ? 'Install' : /test/i.test(cmd) ? 'Run the tests' : 'Try it', cmd, 'README');
  }
  return steps.slice(0, 9);
}

const ENTRY_NAME = /^(main|index|app|server|cli|__main__|manage|wsgi|asgi|run|start|program|bootstrap|entry)\.[a-z]+$/i;

function entryPoints(code, man, symbolsByFile) {
  const scored = [];
  const binTargets = new Set(Object.values(man.bin || {}).map((p) => String(p).replace(/^\.\//, '')));
  const mainTarget = man.main ? String(man.main).replace(/^\.\//, '') : null;
  for (const f of code) {
    if (isTestPath(f.path)) continue;
    let s = 0;
    const why = [];
    const b = basename(f.path);
    const depth = f.path.split('/').length;
    if (binTargets.has(f.path)) { s += 10; why.push('is declared as a command in package.json'); }
    if (mainTarget && (f.path === mainTarget || f.path.replace(/\.[jt]sx?$/, '') === mainTarget.replace(/\.[jt]sx?$/, '').replace(/^dist\//, 'src/'))) { s += 8; why.push("is the package's main entry"); }
    if (ENTRY_NAME.test(b)) { s += 4; why.push('has a conventional entry-point name'); }
    if (/^cmd\/[^/]+\/main\.go$/.test(f.path)) { s += 6; why.push('is a Go command'); }
    const t = f.text || '';
    if (/if\s+__name__\s*==\s*['"]__main__['"]/.test(t)) { s += 5; why.push('runs as a script'); }
    if (/^func\s+main\s*\(\)/m.test(t) && f.family === 'go') { s += 5; why.push('defines func main'); }
    if (/^\s*(pub\s+)?(async\s+)?fn\s+main\s*\(/m.test(t) && f.family === 'rs') { s += 5; why.push('defines fn main'); }
    if (/static\s+(async\s+)?(void|int|Task)\s+Main\s*\(|public\s+static\s+void\s+main\s*\(/.test(t)) { s += 5; why.push('defines a static main'); }
    if (/\.listen\(\s*\d+|app\.run\(|uvicorn\.run|http\.ListenAndServe|createServer\(|serve\(/.test(t)) { s += 3; why.push('starts a server'); }
    if (f.family === 'js' && /^#!.*node/.test(t)) { s += 4; why.push('is a Node executable'); }
    if (s <= 0) continue;
    s -= depth * 0.4;
    scored.push({ path: f.path, score: s, why: [...new Set(why)], symbols: (symbolsByFile.get(f.path) || []).length });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 6);
}

export function analyze(root, opts = {}) {
  const progress = opts.onProgress || (() => {});
  progress('scan', 0, 1);
  const files = scan(root, { onProgress: (i, n) => progress('scan', i, n) });
  const languages = languageStats(files);
  const code = files.filter((f) => CODE_FAMILIES.has(f.family) && f.known);
  const resolve = buildResolver(files, root);

  const symbolsByFile = new Map();
  const edges = new Map();
  let n = 0;
  for (const f of code) {
    n++;
    if (n % 100 === 0) progress('parse', n, code.length);
    const syms = extractSymbols(f);
    symbolsByFile.set(f.path, syms);
    const imps = extractImports(f);
    const out = new Set();
    for (const spec of imps) {
      const r = resolve(f.path, spec, f.family);
      if (r && r !== f.path) out.add(r);
    }
    edges.set(f.path, out);
  }
  progress('parse', code.length, code.length);

  const indeg = new Map();
  for (const [, outs] of edges) for (const t of outs) indeg.set(t, (indeg.get(t) || 0) + 1);

  const srcCode = code.filter((f) => !isTestPath(f.path));
  const { base, prefixes } = chooseModules(srcCode.length ? srcCode : code);
  const modMap = new Map();
  const modName = (id) => {
    if (id === '*') return 'Top-level files';
    if (id.startsWith('file:')) return id.slice(5).split('/').pop().replace(/\.[^.]+$/, '');
    if (id.endsWith('/*')) return `${id.slice(0, -2).split('/').pop()} core`;
    return id.split('/').slice(-1)[0];
  };
  for (const f of code) {
    const id = isTestPath(f.path) ? '__tests__' : moduleOf(f.path, prefixes, base);
    if (!modMap.has(id)) modMap.set(id, { id, name: id === '__tests__' ? 'Tests' : modName(id), path: id.startsWith('file:') ? id.slice(5) : id.replace(/\/?\*$/, '') || '.', single: id.startsWith('file:'), files: [], loc: 0, langs: {}, symbols: 0, test: id === '__tests__' });
    const m = modMap.get(id);
    m.files.push(f.path);
    m.loc += f.loc;
    m.langs[f.lang] = (m.langs[f.lang] || 0) + f.loc;
    m.symbols += (symbolsByFile.get(f.path) || []).length;
  }
  const fileMod = new Map();
  for (const m of modMap.values()) for (const p of m.files) fileMod.set(p, m.id);

  const modEdges = new Map();
  for (const [from, outs] of edges) {
    const a = fileMod.get(from);
    for (const to of outs) {
      const b = fileMod.get(to);
      if (!a || !b || a === b) continue;
      const k = `${a}→${b}`;
      modEdges.set(k, (modEdges.get(k) || 0) + 1);
    }
  }

  let modules = [...modMap.values()].map((m) => {
    const ins = [...modEdges.entries()].filter(([k]) => k.endsWith('→' + m.id)).reduce((a, [, v]) => a + v, 0);
    const outs = [...modEdges.entries()].filter(([k]) => k.startsWith(m.id + '→')).reduce((a, [, v]) => a + v, 0);
    const keyFiles = m.files
      .filter((p) => !isTestPath(p))
      .map((p) => ({ p, s: (indeg.get(p) || 0) * 3 + (symbolsByFile.get(p) || []).length + Math.log2(1 + (files.find((f) => f.path === p)?.loc || 1)) }))
      .sort((a, b) => b.s - a.s).slice(0, 6).map((x) => x.p);
    const lang = Object.entries(m.langs).sort((a, b) => b[1] - a[1])[0]?.[0];
    return { ...m, lang, fanIn: ins, fanOut: outs, keyFiles, importance: m.loc / 200 + ins * 2 + m.symbols / 10 };
  });
  modules.sort((a, b) => b.importance - a.importance);
  if (modules.filter((m) => !m.test).length > 14) {
    const keep = modules.filter((m) => !m.test).slice(0, 13);
    const rest = modules.filter((m) => !m.test && !keep.includes(m));
    const other = { id: '__other__', name: 'Everything else', path: '.', files: rest.flatMap((m) => m.files), loc: rest.reduce((a, m) => a + m.loc, 0), langs: {}, symbols: rest.reduce((a, m) => a + m.symbols, 0), fanIn: 0, fanOut: 0, keyFiles: [], importance: 0, merged: rest.map((m) => m.id), lang: null };
    for (const m of rest) for (const p of m.files) fileMod.set(p, '__other__');
    modules = [...keep, other, ...modules.filter((m) => m.test)];
  }
  const modIds = new Set(modules.map((m) => m.id));
  const remap = (id) => (modIds.has(id) ? id : fileMod.get(modMap.get(id)?.files[0]) || '__other__');
  const mEdges = new Map();
  for (const [k, v] of modEdges) {
    const [a, b] = k.split('→').map(remap);
    if (a === b) continue;
    mEdges.set(`${a}→${b}`, (mEdges.get(`${a}→${b}`) || 0) + v);
  }

  const man = manifests(files);
  const readme = readmeInfo(files);
  const entries = entryPoints(code, man, symbolsByFile);
  const setup = setupSteps(man, readme, files);
  progress('concepts', 0, 1);
  const concepts = detectConcepts(srcCode.length ? srcCode : code, symbolsByFile);
  progress('concepts', 1, 1);

  const fileIndex = files.map((f) => ({
    path: f.path, lang: f.lang, family: f.family, loc: f.loc, size: f.size, hash: f.hash,
    module: fileMod.get(f.path) || null, test: isTestPath(f.path), fanIn: indeg.get(f.path) || 0,
    imports: [...(edges.get(f.path) || [])],
    doc: f.text && CODE_FAMILIES.has(f.family) ? fileDoc(f).slice(0, 240) : '',
    symbols: (symbolsByFile.get(f.path) || []).map((s) => ({ name: s.name, kind: s.kind, line: s.line, end: s.end, doc: s.doc, sig: s.sig, exported: s.exported })),
  }));

  const name = man.name || readme.title || basename(root);
  if (!code.length) throw new LoreError(`No source code found in ${root}. Run lore inside a repository, or point it at one with --dir.`);
  return {
    root,
    // a package name like "hono" reads as a title once capitalised; names with dashes stay as written
    name: String(name).replace(/^@[^/]+\//, '').replace(/^[a-z][a-z0-9]*$/, (w) => w[0].toUpperCase() + w.slice(1)),
    description: man.description || readme.summary || '',
    git: gitInfo(root),
    totals: { files: files.length, codeFiles: code.length, loc: code.reduce((a, f) => a + f.loc, 0), symbols: [...symbolsByFile.values()].reduce((a, s) => a + s.length, 0) },
    languages,
    manifest: man,
    readme,
    setup,
    entries,
    base,
    modules: modules.map(({ files: fl, langs, ...m }) => ({ ...m, fileCount: fl.length, files: fl.slice(0, 400) })),
    moduleEdges: [...mEdges.entries()].map(([k, w]) => { const [from, to] = k.split('→'); return { from, to, weight: w }; }).sort((a, b) => b.weight - a.weight),
    concepts,
    files: fileIndex,
    _texts: new Map(files.filter((f) => f.text != null).map((f) => [f.path, f.text])),
  };
}
