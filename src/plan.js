import { posix } from 'node:path';
import { humanize, listJoin, plural, wordsDuration, seeded, shuffle, truncate } from './util.js';
import { CONCEPTS } from './concepts.js';
import { isTestPath } from './analyze.js';

const COMMON_LANGS = ['Python', 'JavaScript', 'TypeScript', 'Go', 'Rust', 'Java', 'C++', 'Ruby', 'C#', 'PHP', 'Kotlin', 'Swift'];

function cap(s) { return String(s).charAt(0).toUpperCase() + String(s).slice(1); }
function sentence(s) { s = String(s || '').trim(); if (!s) return ''; return /[.!?]$/.test(s) ? cap(s) : cap(s) + '.'; }
function shortDoc(doc) {
  if (!doc) return '';
  doc = doc.replace(/:\w+:`~?\.?([^`]+)`/g, '$1').replace(/``([^`]+)``/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\{@\w+\s+([^}]+)\}/g, '$1');
  const first = doc.split(/(?<=[.!?])\s/)[0];
  return truncate(first.replace(/^(returns?|gets?|creates?)\b/i, (m) => m.toLowerCase()), 140);
}
function fmtNum(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')} thousand`;
  return String(n);
}

export class Planner {
  constructor(a) {
    this.a = a;
    this.fileBy = new Map(a.files.map((f) => [f.path, f]));
    this.texts = a._texts;
    this.modBy = new Map(a.modules.map((m) => [m.id, m]));
  }

  lines(path) {
    const t = this.texts.get(path);
    return t == null ? null : t.split('\n');
  }

  excerpt(path, start, end, max = 22) {
    const ls = this.lines(path);
    if (!ls) return null;
    start = Math.max(1, start || 1);
    end = Math.min(ls.length, end || start + max - 1);
    if (end - start + 1 > max) end = start + max - 1;
    while (end > start && !ls[end - 1].trim()) end--;
    const f = this.fileBy.get(path);
    const body = ls.slice(start - 1, end);
    const minIndent = Math.min(...body.filter((l) => l.trim()).map((l) => (l.match(/^[ \t]*/) || [''])[0].replace(/\t/g, '    ').length));
    return { file: path, start, end, lang: f?.lang || '', lines: body.map((l) => l.replace(/\t/g, '    ').slice(Number.isFinite(minIndent) ? minIndent : 0).slice(0, 140)) };
  }

  symbolExcerpt(path, sym, max = 22) {
    const ex = this.excerpt(path, sym.line, sym.end, max);
    if (!ex) return null;
    const n = ex.end - ex.start + 1;
    const hl = [{ from: 0, to: 0, at: 0 }];
    if (n > 4) hl.push({ from: 1, to: Math.min(n - 1, Math.max(1, Math.floor(n * 0.45))), at: 0.3 });
    if (n > 8) hl.push({ from: Math.floor(n * 0.5), to: n - 1, at: 0.65 });
    ex.highlights = hl;
    return ex;
  }

  usages(name, exceptPath, limit = 3000) {
    if (!name || name.length < 4) return [];
    const re = new RegExp(`\\b${name.replace(/[$]/g, '\\$')}\\b`);
    const out = [];
    let n = 0;
    for (const [p, t] of this.texts) {
      if (p === exceptPath || /\.(md|rst|txt|adoc|markdown)$/i.test(p) || /(^|\/)CHANGE/i.test(p)) continue;
      if (++n > limit) break;
      if (re.test(t)) out.push(p);
    }
    return out.sort((x, y) => (isTestPath(x) ? 1 : 0) - (isTestPath(y) ? 1 : 0));
  }

  pickSymbols(paths, n = 3) {
    const cands = [];
    for (const p of paths) {
      const f = this.fileBy.get(p);
      if (!f) continue;
      for (const s of f.symbols) {
        const len = s.end - s.line;
        if (len < 2) continue;
        let score = (s.doc ? 4 : 0) + (s.exported ? 3 : 0) + Math.min(len, 40) / 8 + f.fanIn * 0.3;
        if (/^(test|_|__)/.test(s.name) || /^(constructor|init|toString|__init__|main)$/.test(s.name)) score -= 3;
        if (/^(class|type|struct|interface)$/.test(s.kind) && len > 60) score -= 2;
        cands.push({ file: p, ...s, score });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const out = [];
    const seenFiles = new Map();
    for (const c of cands) {
      if (out.some((o) => o.name === c.name)) continue;
      if ((seenFiles.get(c.file) || 0) >= 2) continue;
      out.push(c);
      seenFiles.set(c.file, (seenFiles.get(c.file) || 0) + 1);
      if (out.length >= n) break;
    }
    return out;
  }

  codeScene(sym, lead) {
    const ex = this.symbolExcerpt(sym.file, sym);
    if (!ex) return null;
    const uses = this.usages(sym.name, sym.file);
    const kind = sym.kind === 'method' ? 'method' : sym.kind === 'function' ? 'function' : sym.kind;
    const parts = [];
    parts.push(lead || `Here is ${sym.name}, a ${kind} in ${posix.basename(sym.file)}.`);
    if (sym.doc) parts.push(sentence(shortDoc(sym.doc)));
    else parts.push(`Read the first line for its inputs, then follow the highlighted lines to see what it does with them.`);
    if (uses.length) parts.push(`It is referenced from ${plural(uses.length, 'other file')}${uses.length <= 3 ? `: ${listJoin(uses.map((u) => posix.basename(u)))}` : `, including ${listJoin(uses.slice(0, 2).map((u) => posix.basename(u)))}`}.`);
    const narration = parts.join(' ');
    return { kind: 'code', title: sym.name, narration, data: { ...ex, symbol: sym.name, symbolKind: kind, uses: uses.slice(0, 8) } };
  }

  deps(paths) {
    return [...new Set(paths)].filter((p) => this.fileBy.has(p)).map((p) => ({ path: p, hash: this.fileBy.get(p).hash }));
  }

  finalize(lesson) {
    lesson.scenes = lesson.scenes.filter(Boolean).map((s, i) => ({ id: `${lesson.id}#${i}`, ...s, dur: s.kind === 'figure' ? Math.max(14, wordsDuration(s.narration)) : s.dur || wordsDuration(s.narration, s.kind === 'title' ? 4 : 5) }));
    lesson.duration = Math.round(lesson.scenes.reduce((a, s) => a + s.dur, 0));
    lesson.generatedBy = 'lore-heuristic';
    lesson.transcript = lesson.scenes.map((s) => s.narration).join(' ');
    return lesson;
  }

  quizItem(rnd, q, correct, distractors, explain) {
    const opts = [...new Set([correct, ...distractors.filter((d) => d && d !== correct)])].slice(0, 4);
    if (opts.length < 2) return null;
    const shuffled = shuffle(opts, rnd);
    return { q, options: shuffled, answer: shuffled.indexOf(correct), explain };
  }

  overview() {
    const a = this.a;
    const rnd = seeded('overview' + a.name);
    const main = a.languages[0];
    const mods = a.modules.filter((m) => !m.test && m.id !== '__other__');
    const top = [...mods].sort((x, y) => y.fanIn - x.fanIn)[0];
    const entry = a.entries[0];
    const scenes = [];
    scenes.push({ kind: 'title', title: a.name, narration: `Welcome to ${a.name}. ${sentence((a.description || '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ')) || `This course walks you through how it is built.`}`, data: { eyebrow: 'Overview', subtitle: a.description } });
    const langs = a.languages.slice(0, 4);
    scenes.push({ kind: 'stats', title: 'What you are looking at', narration: `The codebase is about ${fmtNum(a.totals.loc)} lines of code across ${plural(a.totals.codeFiles, 'source file')}. ${main ? `${main.lang} makes up ${Math.round(main.share * 100)} percent of it` : ''}${langs.length > 1 ? `, with ${listJoin(langs.slice(1).map((l) => l.lang))} alongside` : ''}.`, data: { totals: a.totals, languages: langs, git: a.git } });
    if (mods.length) {
      scenes.push({ kind: 'arch', title: 'The big pieces', narration: `The code splits into ${plural(mods.length, 'main part')}: ${listJoin(mods.slice(0, 5).map((m) => m.name))}${mods.length > 5 ? ', and a few smaller ones' : ''}. ${top && top.fanIn ? `${cap(top.name)} is the part everything else leans on most.` : ''}`, data: { focus: mods.slice(0, 3).map((m) => m.id) } });
    }
    if (entry) {
      const f = this.fileBy.get(entry.path);
      let mainSym = f?.symbols.find((s) => /^(main|run|start|create_?app|createApp|bootstrap|cli)$/i.test(s.name) && s.end - s.line >= 4);
      if (!mainSym) mainSym = this.pickSymbols([entry.path], 1)[0] || f?.symbols[0];
      const ex = mainSym ? this.symbolExcerpt(entry.path, mainSym, 18) : this.excerpt(entry.path, 1, 18);
      if (ex) {
        if (!ex.highlights) ex.highlights = [{ from: 0, to: Math.min(3, ex.lines.length - 1), at: 0 }];
        scenes.push({ kind: 'code', title: 'Where it starts', narration: `A good place to start reading is ${entry.path}. It ${listJoin(entry.why.slice(0, 2))}${mainSym ? `, and ${mainSym.name} is the first thing worth following` : ''}.`, data: ex });
      }
    }
    const conceptNames = a.concepts.slice(0, 4).map((c) => c.title.toLowerCase());
    scenes.push({ kind: 'bullets', title: 'Your route through this course', narration: `Next, you will set it up and run it, then tour the architecture${conceptNames.length ? `, and see how ${listJoin(conceptNames.slice(0, 3))} work as moving parts` : ''}. Each lesson links straight to the code it explains.`, data: { items: ['Get it running', 'Tour the architecture', ...a.concepts.slice(0, 3).map((c) => c.title), 'Deep dives into each module'] } });

    const quiz = [];
    if (main) quiz.push(this.quizItem(rnd, 'Which language makes up most of this codebase?', main.lang, shuffle(COMMON_LANGS.filter((l) => l !== main.lang), rnd).slice(0, 3), `${main.lang} accounts for about ${Math.round(main.share * 100)}% of the source lines.`));
    if (entry) quiz.push(this.quizItem(rnd, 'Which file is the best place to start reading?', entry.path, shuffle(a.files.filter((f) => !f.test && f.path !== entry.path && f.symbols.length).map((f) => f.path), rnd).slice(0, 3), `${entry.path} ${listJoin(entry.why)}.`));
    if (top && top.fanIn) quiz.push(this.quizItem(rnd, 'Which part of the code do the other parts depend on most?', top.name, shuffle(mods.filter((m) => m !== top).map((m) => m.name), rnd).slice(0, 3), `${top.name} is imported ${plural(top.fanIn, 'time')} from other parts.`));

    return this.finalize({
      id: 'overview', track: 'start', kind: 'overview', title: `What ${a.name} is`, summary: a.description || `A first look at ${a.name}: its size, its main parts and where to start reading.`,
      objectives: ['Know what the project does', 'Recognize its main parts by name', 'Know which file to open first'],
      keyPoints: [a.description && truncate(a.description, 160), main && `${main.lang} · ${fmtNum(a.totals.loc)} lines`, entry && `Start reading at ${entry.path}`].filter(Boolean),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([a.readme.path, entry?.path, 'package.json', 'pyproject.toml', 'go.mod', 'Cargo.toml'].filter(Boolean)),
    });
  }

  setup() {
    const a = this.a;
    const rnd = seeded('setup' + a.name);
    const steps = a.setup;
    if (!steps.length) return null;
    const scenes = [];
    scenes.push({ kind: 'title', title: 'Get it running', narration: `Before reading code, get ${a.name} running on your machine. It takes ${plural(steps.length, 'command')}.`, data: { eyebrow: 'Setup', subtitle: `${plural(steps.length, 'step')} from a fresh clone` } });
    const chunks = [];
    for (let i = 0; i < steps.length; i += 3) chunks.push(steps.slice(i, i + 3));
    chunks.forEach((ch, ci) => {
      scenes.push({ kind: 'terminal', title: ci === 0 ? 'First commands' : 'Then', narration: ch.map((s) => `${cap(s.label.replace(/\.$/, ''))} with ${s.cmd.split('\n')[0]}${s.source && !/README/.test(s.source) ? `, which comes from ${s.source.split(' →')[0]}` : ''}.`).join(' '), data: { steps: ch } });
    });
    const manPath = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'Makefile', 'Gemfile', 'mix.exs', 'composer.json'].find((p) => this.fileBy.has(p));
    if (manPath) {
      const ls = this.lines(manPath) || [];
      let start = 1;
      const si = ls.findIndex((l) => /"scripts"|\[project\.scripts\]|\[dependencies\]|^require|^\w[\w-]*:/.test(l));
      if (si >= 0) start = si + 1;
      const ex = this.excerpt(manPath, start, start + 15, 16);
      if (ex) { ex.highlights = [{ from: 0, to: Math.min(4, ex.lines.length - 1), at: 0 }]; scenes.push({ kind: 'code', title: manPath, narration: `Those commands are defined in ${manPath}. When something changes, like a new script or dependency, this is the file to check first.`, data: ex }); }
    }
    const ci = a.files.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f.path) || /^\.gitlab-ci\.yml$|^\.circleci\//.test(f.path)).map((f) => f.path).sort((x, y) => (/test|ci|build|check/i.test(posix.basename(y)) ? 1 : 0) - (/test|ci|build|check/i.test(posix.basename(x)) ? 1 : 0));
    const env = a.files.filter((f) => !f.test && /(^|\/)\.env(\.example|\.sample|\.template)?$|config\.(example|sample)/.test(f.path)).map((f) => f.path);
    const testDirs = [...new Set(a.files.filter((f) => f.test && f.path.includes('/')).map((f) => f.path.split('/')[0]).filter((d) => /test|spec/i.test(d) && !/testdata|fixture/i.test(d)))].slice(0, 3);
    const colocated = !testDirs.length && a.files.some((f) => f.test && /_test\.|\.test\.|\.spec\./.test(f.path));
    const items = [];
    if (testDirs.length) items.push(`Tests live in ${listJoin(testDirs.map((d) => d + '/'))}`);
    else if (colocated) items.push('Tests sit right next to the code they test');
    if (ci.length) items.push(`CI runs ${posix.basename(ci[0])}${ci.length > 1 ? ` and ${ci.length - 1} more workflows` : ''}`);
    if (env.length) items.push(`Copy ${env[0]} to set local config`);
    if (a.manifest.kinds.includes('docker')) items.push('A Dockerfile is available for a containerized run');
    if (items.length) scenes.push({ kind: 'bullets', title: 'Good to know', narration: items.map(sentence).join(' '), data: { items } });
    const test = steps.find((s) => /test/i.test(s.label));
    const quiz = [];
    if (test) quiz.push(this.quizItem(rnd, 'Which command runs the tests?', test.cmd.split('\n')[0], steps.filter((s) => s !== test).map((s) => s.cmd.split('\n')[0]).concat(['make check', 'npm run verify']).slice(0, 3), `It comes from ${test.source}.`));
    const install = steps[0];
    quiz.push(this.quizItem(rnd, 'What is the first thing to run after cloning?', install.cmd.split('\n')[0], steps.slice(1).map((s) => s.cmd.split('\n')[0]).concat(['git submodule update', './configure']).slice(0, 3), `${install.label} before anything else.`));
    if (ci.length) quiz.push(this.quizItem(rnd, 'Where do the CI checks live?', posix.dirname(ci[0]) + '/', ['scripts/', 'docs/', '.config/'], `The workflows are in ${posix.dirname(ci[0])}/.`));
    return this.finalize({
      id: 'setup', track: 'start', kind: 'setup', title: 'Get it running', summary: `The commands that take ${a.name} from a fresh clone to a running, tested build.`,
      objectives: ['Install dependencies', 'Run it locally', 'Run the tests'],
      keyPoints: steps.slice(0, 4).map((s) => `${s.label}: ${s.cmd.split('\n')[0]}`),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([manPath, a.readme.path, ...ci].filter(Boolean)),
    });
  }

  architecture() {
    const a = this.a;
    const rnd = seeded('arch' + a.name);
    const mods = a.modules.filter((m) => !m.test && m.id !== '__other__');
    if (mods.length < 2) return null;
    const scenes = [];
    scenes.push({ kind: 'title', title: 'The architecture', narration: `Let's map ${a.name}. ${plural(mods.length, 'part')}, how they connect, and what each one is for.`, data: { eyebrow: 'Architecture', subtitle: `${plural(mods.length, 'part')} · ${plural(a.moduleEdges.length, 'connection')}` } });
    for (let i = 0; i < Math.min(mods.length, 9); i += 3) {
      const group = mods.slice(i, i + 3);
      const narr = group.map((m) => {
        const kf0 = m.keyFiles.slice(0, 2);
        const kf = kf0.map((p) => (kf0.filter((q) => posix.basename(q) === posix.basename(p)).length > 1 ? p.split('/').slice(-2).join('/') : posix.basename(p)));
        const outs = a.moduleEdges.filter((e) => e.from === m.id).map((e) => this.modBy.get(e.to)?.name).filter(Boolean).slice(0, 2);
        const sym = this.pickSymbols(m.keyFiles.slice(0, 3), 1)[0];
        let s = `${cap(m.name)} holds ${fmtNum(m.loc)} lines${m.single ? '' : kf.length ? `, mostly in ${listJoin(kf)}` : ''}.`;
        if (sym?.doc) s += ` Look for ${sym.name}: ${sentence(shortDoc(sym.doc)).replace(/^[A-Z]/, (x) => x.toLowerCase())}`;
        if (outs.length) s += ` It relies on ${listJoin(outs)}.`;
        return s;
      }).join(' ');
      scenes.push({ kind: 'arch', title: group.map((m) => m.name).join(', '), narration: narr, data: { focus: group.map((m) => m.id) } });
    }
    scenes.push({ kind: 'tree', title: 'On disk', narration: `On disk, ${a.base ? `the main code lives under ${a.base}/` : 'the main code sits at the top level'}. Tests are kept apart from the source, so you can read one without wading through the other.`, data: { root: a.base || '.', files: a.files.filter((f) => !f.test && f.module && f.module !== '__tests__' && (a.base ? f.path.startsWith(a.base + '/') || !f.path.includes('/') : true)).sort((x, y) => y.loc - x.loc).slice(0, 18).map((f) => ({ path: f.path, loc: f.loc, module: f.module })) } });
    const hub = [...mods].sort((x, y) => y.fanIn - x.fanIn)[0];
    const leaves = mods.filter((m) => m.fanOut === 0 && m.fanIn > 0).slice(0, 3);
    const items = [];
    if (hub?.fanIn) items.push(`${hub.name} is the hub: ${plural(hub.fanIn, 'import')} point at it`);
    if (leaves.length) items.push(`${listJoin(leaves.map((l) => l.name))} depend on nothing else internal, so they are easy to read first`);
    const busiest = [...mods].sort((x, y) => y.fanOut - x.fanOut)[0];
    if (busiest?.fanOut && busiest !== hub) items.push(`${busiest.name} pulls the most pieces together`);
    if (items.length) scenes.push({ kind: 'bullets', title: 'Reading order', narration: items.map(sentence).join(' '), data: { items } });
    const quiz = [];
    if (hub?.fanIn) quiz.push(this.quizItem(rnd, 'Which part is the hub that most other parts import?', hub.name, mods.filter((m) => m !== hub).map((m) => m.name).slice(0, 3), `${hub.name} has the most incoming imports (${hub.fanIn}).`));
    const big = [...mods].sort((x, y) => y.loc - x.loc)[0];
    quiz.push(this.quizItem(rnd, 'Which part has the most code?', big.name, shuffle(mods.filter((m) => m !== big).map((m) => m.name), rnd).slice(0, 3), `${big.name} has about ${fmtNum(big.loc)} lines.`));
    if (leaves[0]) quiz.push(this.quizItem(rnd, 'Which part is a good one to read first because it depends on nothing else internal?', leaves[0].name, mods.filter((m) => m.fanOut > 0).map((m) => m.name).slice(0, 3), `${leaves[0].name} has no outgoing internal imports.`));
    return this.finalize({
      id: 'architecture', track: 'start', kind: 'architecture', title: 'The architecture', summary: `A map of ${a.name}'s main parts and how they depend on each other.`,
      objectives: ['Name every main part', 'Know which part is the hub', 'Pick a sensible reading order'],
      keyPoints: mods.slice(0, 6).map((m) => `${m.name} — ${fmtNum(m.loc)} lines`),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps(mods.flatMap((m) => m.keyFiles.slice(0, 3))),
    });
  }

  flow() {
    const a = this.a;
    const entry = a.entries[0];
    if (!entry) return null;
    const imports = (p) => (this.fileBy.get(p)?.imports || []).filter((x) => !isTestPath(x));
    const chain = [entry.path];
    const seen = new Set(chain);
    let cur = entry.path;
    for (let d = 0; d < 4; d++) {
      const next = imports(cur).filter((p) => !seen.has(p)).sort((x, y) => (this.fileBy.get(y).symbols.length + this.fileBy.get(y).fanIn * 2) - (this.fileBy.get(x).symbols.length + this.fileBy.get(x).fanIn * 2))[0];
      if (!next) break;
      chain.push(next); seen.add(next); cur = next;
    }
    if (chain.length < 2) return null;
    const rnd = seeded('flow' + a.name);
    const scenes = [];
    scenes.push({ kind: 'title', title: 'Follow the code', narration: `Now let's follow the code. We'll start at ${posix.basename(entry.path)} and step through ${plural(chain.length - 1, 'file')} it calls into.`, data: { eyebrow: 'Walkthrough', subtitle: chain.map((p) => posix.basename(p)).join(' → ') } });
    const label = (p) => (chain.filter((q) => posix.basename(q) === posix.basename(p)).length > 1 ? p.split('/').slice(-2).join('/') : posix.basename(p));
    scenes.push({ kind: 'flow', title: 'The path', narration: `Here is the path: ${listJoin(chain.map(label))}. Each step imports the next one, so this is the order the code is wired together.`, data: { nodes: chain.map((p) => ({ path: p, label: label(p), symbols: this.fileBy.get(p).symbols.slice(0, 3).map((s) => s.name) })) } });
    chain.forEach((p, i) => {
      const sym = this.pickSymbols([p], 1)[0];
      if (!sym) return;
      const lead = i === 0 ? `It begins in ${posix.basename(p)} with ${sym.name}.` : `Next, ${posix.basename(chain[i - 1])} hands off to ${posix.basename(p)}, where ${sym.name} does the work.`;
      scenes.push(this.codeScene(sym, lead));
    });
    const quiz = [];
    quiz.push(this.quizItem(rnd, `Which file does ${posix.basename(chain[0])} hand off to first on this path?`, posix.basename(chain[1]), shuffle(a.files.filter((f) => !f.test && !chain.includes(f.path) && f.symbols.length).map((f) => posix.basename(f.path)), rnd).slice(0, 3), `${chain[0]} imports ${chain[1]}.`));
    const last = chain[chain.length - 1];
    quiz.push(this.quizItem(rnd, 'Where does this path end up?', posix.basename(last), chain.slice(0, -1).map((p) => posix.basename(p)).concat(['config file']).slice(0, 3), `The deepest file on the path is ${last}.`));
    return this.finalize({
      id: 'flow', track: 'start', kind: 'flow', title: 'Follow the code', summary: `Step from ${entry.path} through the files it calls, one hand-off at a time.`,
      objectives: ['Trace execution from the entry point', 'Recognize the hand-off between files'],
      keyPoints: chain.map((p) => p), scenes, quiz: quiz.filter(Boolean), deps: this.deps(chain),
    });
  }

  concept(c) {
    const a = this.a;
    const rnd = seeded('concept' + c.id + a.name);
    const scenes = [];
    const def = CONCEPTS.find((d) => d.id === c.id);
    scenes.push({ kind: 'title', title: c.title, narration: `${c.title}: ${c.blurb}. Let's build it as a machine first, then find it in the code.`, data: { eyebrow: 'How it works', subtitle: sentence(c.blurb) } });
    const paramEntries = Object.entries(c.params).slice(0, 3);
    const paramText = paramEntries.length ? ` In ${a.name}, ${listJoin(paramEntries.map(([k, v]) => `${humanize(k)} is set to ${v}`))}.` : '';
    scenes.push({ kind: 'figure', title: c.title, narration: FIGURE_NARRATION[c.figure](c) + paramText, data: { figure: c.figure, params: c.params, labels: c.labels, concept: c.id } , dur: 0 });
    const syms = c.symbols.slice(0, 2);
    syms.forEach((s, i) => scenes.push(this.codeScene(s, i === 0 ? `In the code, this mechanism lives in ${posix.basename(s.file)}. Here is ${s.name}.` : `And ${s.name}, in ${posix.basename(s.file)}, is the other half.`)));
    scenes.push({ kind: 'bullets', title: 'Where to look', narration: `To dig deeper, open ${listJoin(c.files.slice(0, 3).map((p) => posix.basename(p)))}. ${c.labels.length ? `You will see names like ${listJoin(c.labels.slice(0, 3).map((l) => `"${l}"`))} throughout.` : ''}`, data: { items: c.files.slice(0, 4).map((p) => p), labels: c.labels.slice(0, 8) } });
    const quiz = [];
    quiz.push(this.quizItem(rnd, `Which mechanism is ${c.blurb}?`, c.title, shuffle(CONCEPTS.filter((d) => d.id !== c.id).map((d) => d.title), rnd).slice(0, 3), sentence(c.blurb)));
    quiz.push(this.quizItem(rnd, `Which file is the main home of ${c.title.toLowerCase()} here?`, c.files[0], shuffle(a.files.filter((f) => !f.test && !c.files.includes(f.path) && f.symbols.length).map((f) => f.path), rnd).slice(0, 3), `${c.files[0]} has the strongest signal for this mechanism.`));
    if (paramEntries[0]) {
      const [k, v] = paramEntries[0];
      quiz.push(this.quizItem(rnd, `What is ${k} set to?`, String(v), [v * 2, Math.max(1, Math.round(v / 2)), v + 10, v * 10].map(String), `${k} = ${v} in the source.`));
    } else if (syms[0]?.doc) {
      quiz.push(this.quizItem(rnd, `What does ${syms[0].name} do?`, shortDoc(syms[0].doc), shuffle(a.files.flatMap((f) => f.symbols.filter((s) => s.doc && s.name !== syms[0].name)).map((s) => shortDoc(s.doc)), rnd).slice(0, 3), `From its documentation in ${syms[0].file}.`));
    }
    return this.finalize({
      id: `concept-${c.id}`, track: 'mechanisms', kind: 'concept', title: c.title, summary: `${sentence(c.blurb)}${paramText}`, figure: c.figure,
      objectives: [`Explain ${c.title.toLowerCase()} in your own words`, `Find it in ${listJoin(c.files.slice(0, 2).map((p) => posix.basename(p)))}`],
      keyPoints: [sentence(c.blurb), ...paramEntries.map(([k, v]) => `${k} = ${v}`), ...c.files.slice(0, 2)],
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([...c.files, ...syms.map((s) => s.file)]), concept: { id: c.id, params: c.params, labels: c.labels, confidence: c.confidence },
    });
  }

  module(m) {
    const a = this.a;
    const rnd = seeded('mod' + m.id + a.name);
    const scenes = [];
    const files = m.files.filter((p) => !isTestPath(p));
    const outs = a.moduleEdges.filter((e) => e.from === m.id).map((e) => this.modBy.get(e.to)).filter(Boolean);
    const ins = a.moduleEdges.filter((e) => e.to === m.id).map((e) => this.modBy.get(e.from)).filter((x) => x && !x.test);
    scenes.push({ kind: 'title', title: m.name, narration: `A closer look at ${m.name}${m.single ? `, a single file` : `, ${plural(files.length, 'file')}`} with about ${fmtNum(m.loc)} lines of ${m.lang || 'code'}.`, data: { eyebrow: 'Deep dive', subtitle: m.path } });
    if (!m.single && files.length > 1) {
      scenes.push({ kind: 'tree', title: `Inside ${m.name}`, narration: `The files that matter most are ${listJoin(m.keyFiles.slice(0, 3).map((p) => posix.basename(p)))}. ${m.keyFiles[0] ? `Start with ${posix.basename(m.keyFiles[0])}: other code depends on it the most.` : ''}`, data: { root: m.path, files: files.map((p) => this.fileBy.get(p)).filter(Boolean).sort((x, y) => y.loc - x.loc).slice(0, 16).map((f) => ({ path: f.path, loc: f.loc, module: m.id, key: m.keyFiles.includes(f.path) })) } });
    }
    const syms = this.pickSymbols(m.keyFiles.length ? m.keyFiles : files.slice(0, 5), 3);
    syms.forEach((s, i) => scenes.push(this.codeScene(s, i === 0 ? null : `Next, ${s.name}${s.file !== syms[0].file ? `, in ${posix.basename(s.file)}` : ''}.`)));
    if (ins.length || outs.length) {
      scenes.push({ kind: 'deps', title: 'Connections', narration: `${ins.length ? `${cap(listJoin(ins.slice(0, 3).map((x) => x.name)))} call into ${m.name}.` : `Nothing else inside the project imports ${m.name} directly.`} ${outs.length ? `In turn, ${m.name} relies on ${listJoin(outs.slice(0, 3).map((x) => x.name))}.` : `It doesn't depend on any other internal part.`}`, data: { center: m.id, ins: ins.slice(0, 5).map((x) => ({ id: x.id, name: x.name })), outs: outs.slice(0, 5).map((x) => ({ id: x.id, name: x.name })) } });
    }
    const quiz = [];
    if (syms[0]) {
      const other = a.files.filter((f) => !m.files.includes(f.path) && !f.test && f.symbols.length).map((f) => posix.basename(f.path));
      quiz.push(this.quizItem(rnd, `Which file defines ${syms[0].name}?`, posix.basename(syms[0].file), shuffle(other, rnd).slice(0, 3), `${syms[0].name} is at ${syms[0].file}:${syms[0].line}.`));
    }
    const withDoc = syms.find((s) => s.doc);
    if (withDoc) quiz.push(this.quizItem(rnd, `What does ${withDoc.name} do?`, shortDoc(withDoc.doc), shuffle(a.files.flatMap((f) => f.symbols.filter((s) => s.doc && s.name !== withDoc.name).map((s) => shortDoc(s.doc))), rnd).slice(0, 3), `From the doc comment in ${posix.basename(withDoc.file)}.`));
    if (outs[0]) quiz.push(this.quizItem(rnd, `Which part does ${m.name} rely on?`, outs[0].name, a.modules.filter((x) => x.id !== m.id && !outs.includes(x) && !x.test).map((x) => x.name).slice(0, 3), `${m.name} imports from ${outs[0].name}.`));
    else if (ins[0]) quiz.push(this.quizItem(rnd, `Which part calls into ${m.name}?`, ins[0].name, a.modules.filter((x) => x.id !== m.id && !ins.includes(x) && !x.test).map((x) => x.name).slice(0, 3), `${ins[0].name} imports ${m.name}.`));
    return this.finalize({
      id: `module-${m.id.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'root'}`, track: 'modules', kind: 'module', title: m.name, summary: `${m.single ? 'One file' : plural(files.length, 'file')}, ${fmtNum(m.loc)} lines of ${m.lang || 'code'}${outs.length ? `. Relies on ${listJoin(outs.slice(0, 3).map((x) => x.name))}` : ''}.`,
      objectives: [`Know what ${m.name} is responsible for`, `Read its key ${syms.length === 1 ? 'function' : 'functions'}`],
      keyPoints: [...syms.map((s) => `${s.name} — ${s.doc ? shortDoc(s.doc) : `${s.kind} in ${posix.basename(s.file)}`}`)],
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([...m.keyFiles, ...syms.map((s) => s.file)]), module: m.id,
    });
  }

  plan() {
    const a = this.a;
    const lessons = [];
    const push = (l) => { if (l && l.scenes.length >= 2) lessons.push(l); };
    push(this.overview());
    push(this.setup());
    push(this.architecture());
    push(this.flow());
    for (const c of a.concepts) push(this.concept(c));
    const mods = a.modules.filter((m) => !m.test && m.id !== '__other__' && m.id !== '*' && m.loc >= 40).slice(0, 8);
    for (const m of mods) push(this.module(m));
    const tracks = [
      { id: 'start', title: 'Day one', description: 'What it is, how to run it, and how it fits together.' },
      { id: 'mechanisms', title: 'How it works', description: 'The mechanisms inside, built as working machines.' },
      { id: 'modules', title: 'Deep dives', description: 'One part at a time, down to the functions.' },
    ].map((t) => ({ ...t, lessons: lessons.filter((l) => l.track === t.id).map((l) => l.id) })).filter((t) => t.lessons.length);
    return { tracks, lessons };
  }

  replan(id) {
    if (id === 'overview') return this.overview();
    if (id === 'setup') return this.setup();
    if (id === 'architecture') return this.architecture();
    if (id === 'flow') return this.flow();
    if (id.startsWith('concept-')) { const c = this.a.concepts.find((x) => `concept-${x.id}` === id); return c ? this.concept(c) : null; }
    if (id.startsWith('module-')) { const m = this.a.modules.find((x) => `module-${x.id.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'root'}` === id); return m ? this.module(m) : null; }
    return null;
  }
}

export const FIGURE_NARRATION = {
  router: (c) => `Picture a rail yard. Every request rolls in on the same track, and the router reads its path and method, then throws the switch that sends it to exactly one handler.${c.labels.length ? ` Routes here look like ${listJoin(c.labels.filter((l) => l.startsWith('/')).slice(0, 2).map((l) => `"${l}"`)) || `"${c.labels[0]}"`}.` : ''}`,
  pipeline: (c) => `Think of an assembly line. A request moves through a row of stations, and each one can inspect it, change it, or stop it, then pass it on with next. The response travels back through the same stations in reverse.`,
  cache: () => `Think of a shelf next to a slow warehouse. When a request comes in, we check the shelf first. A hit is answered instantly. A miss goes to the warehouse, and the result is placed on the shelf for next time. When the shelf is full, the oldest item is pushed off.`,
  queue: () => `Picture a conveyor belt. Producers drop jobs on one end, and workers take them off the other, one at a time, at their own pace. If work arrives faster than it is processed, the belt fills up instead of anything breaking.`,
  ratelimit: () => `Picture a bucket of tokens. Every request takes one token. Tokens drip back in at a steady rate. When a burst empties the bucket, extra requests are turned away until it refills.`,
  pool: () => `Picture a rack of plugs. Opening a connection is expensive, so a fixed number stay open. A request borrows a plug, uses it, and hands it back. When every plug is busy, the next request waits its turn.`,
  pubsub: () => `Picture a radio tower. One part of the code broadcasts an event by name, and every listener tuned to that name reacts. The sender never needs to know who is listening.`,
  retry: () => `Picture someone knocking on a door. If nobody answers, they wait and knock again, and each wait is longer than the last. After a set number of tries, they give up and report the failure.`,
  statemachine: (c) => `Picture a board game. The system is always on exactly one square, and only certain moves take it to the next one.${c.labels.length ? ` Here the moves have names like ${listJoin(c.labels.slice(0, 3).map((l) => `"${l}"`))}.` : ''}`,
  parser: () => `Picture a sorting machine. Raw text goes in one end, gets chopped into tokens, and the tokens are fitted together into a tree. Everything after this stage works with the tree, not the text.`,
  auth: () => `Picture a gate with a guard. Each request shows a credential, the guard checks it, and only then does the gate open. A missing or bad credential is turned back before any real work happens.`,
  storage: (c) => `Picture a filing cabinet. Each drawer is a table or collection, each folder a record. Code asks for a folder by its key, or files a new one away.${c.labels.length ? ` The drawers here include ${listJoin(c.labels.slice(0, 3))}.` : ''}`,
  scheduler: () => `Picture a clock face with pins on it. As the hand sweeps past each pin, the job attached to it fires. Nothing calls these jobs; time does.`,
  cli: (c) => `Picture a switchboard. What you type is split into a command and its flags, and the switchboard connects it to the function that handles it.${c.labels.length ? ` Commands here include ${listJoin(c.labels.filter((l) => !l.startsWith('-')).slice(0, 3).map((l) => `"${l}"`)) || listJoin(c.labels.slice(0, 2))}.` : ''}`,
  concurrency: () => `Picture several lanes on a track. Work runs side by side in separate lanes, and where lanes share something, a gate lets only one through at a time so nothing gets corrupted.`,
};
