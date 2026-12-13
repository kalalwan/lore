import { readingPaths } from './traces.js';
import { installedPlan } from './director.js';
import { directedLesson, projectLesson, impactLesson, journeyLesson, exampleLessons } from './visual.js';
import { posix } from 'node:path';
import { humanize, listJoin, plural, wordsDuration, seeded, shuffle, truncate, sha1, slug } from './util.js';
import { CONCEPTS } from './concepts.js';
import { isTestPath } from './analyze.js';
import { archetype, protagonist, bigQuestion, CONCEPT_STORY, lineNote, fileLabel } from './story.js';
import { tokenize } from './search.js';
import { KIND_MOVE, CONCEPT_TEACH } from './teach/taste.js';
import { review } from './teach/critic.js';

export function sceneDuration(sc) {
  if (sc.kind === 'motion') return sc.data.seconds;
  const base = sc.kind === 'figure' ? Math.max(14, wordsDuration(sc.narration)) : wordsDuration(sc.narration, sc.kind === 'hook' ? 5 : 4);
  return Math.round((base + (sc.pause || 0)) * 10) / 10;
}

const COMMON_LANGS = ['Python', 'JavaScript', 'TypeScript', 'Go', 'Rust', 'Java', 'C++', 'Ruby', 'C#', 'PHP', 'Kotlin', 'Swift'];

const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const sentence = (s) => { s = String(s || '').trim(); if (!s) return ''; return /[.!?]$/.test(s) ? cap(s) : cap(s) + '.'; };
// A doc comment worth saying out loud: prose, not a code sample, a lint directive or a tag list.
function speakableDoc(doc) {
  const d = String(doc || '').replace(/@(module|file|fileoverview|description|summary)\s+/gi, '').trim();
  if (!d || /^(eslint|ts-|@ts|prettier|istanbul|noqa|type:|pylint|deprecated)/i.test(d)) return '';
  const first = d.split(/(?<=[.!?])\s/)[0];
  if (/^@\w+/.test(first) || /(=>|[{};]|\(\)|\/\/|^ts\s|^js\s|^\$\s|const |import )/.test(first.slice(0, 80))) return '';
  if (first.split(/\s+/).length < 4 || /:\s*[\d'"`]/.test(first)) return '';
  return d;
}
function shortDoc(doc, n = 140) {
  doc = speakableDoc(doc);
  if (!doc) return '';
  const cut = (t) => { if (t.length <= n) return t; const c = t.slice(0, n); const i = Math.max(c.lastIndexOf(', '), c.lastIndexOf(' (')); return (i > n * 0.5 ? c.slice(0, i) : c.slice(0, c.lastIndexOf(' '))).replace(/[,;:(]$/, ''); };
  doc = doc.replace(/[~=*#_-]{3,}/g, ' ').replace(/\s{2,}/g, ' ').trim().replace(/:\w+:`~?\.?([^`]+)`/g, '$1').replace(/``([^`]+)``/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\{@\w+\s+([^}]+)\}/g, '$1');
  const first = doc.split(/(?<=[.!?])\s/)[0];
  return cut(first);
}
const lowerFirst = (s) => String(s).replace(/^[A-Z](?![A-Z])/, (x) => x.toLowerCase());
function fmtNum(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')} thousand`;
  return String(n >= 100 ? Math.round(n / 10) * 10 : n);
}
// A scene's fingerprint covers what the viewer sees and hears about, at the precision it's shown.
// Counts are rounded to two significant figures and commit metadata is ignored, so adding one
// line somewhere doesn't re-voice the "lay of the land" scene. Visuals still render from fresh data.
// start/end are where an excerpt sits in its file: shown in the gutter, refreshed from fresh data, never narrated.
// Without this, adding a line at the top of a file would re-voice every scene that shows code further down.
const VOLATILE = new Set(['head', 'short', 'sha', 'subject', 'date', 'author', 'at', 'updatedAt', 'start', 'end']);
const COUNTS = /^(loc|lines|files|codeFiles|symbols|bytes|commits|size|fanIn|fanOut|count)$/;
const round2 = (n) => { if (!Number.isFinite(n) || Math.abs(n) < 100) return n; const p = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1); return Math.round(n / p) * p; };
function stable(v, k) {
  if (Array.isArray(v)) return v.map((x) => stable(x));
  if (v && typeof v === 'object') { const o = {}; for (const key of Object.keys(v)) if (!VOLATILE.has(key)) o[key] = stable(v[key], key); return o; }
  if (typeof v === 'number' && k && COUNTS.test(k)) return round2(v);
  if (typeof v === 'number' && k === 'share') return Math.round(v * 50) / 50;
  return v;
}
// The built-in draft narration is included because it carries context the data doesn't, like a scene's
// position ("It starts with…" vs "Then…"). If the draft would change, the scene has changed.
export const fingerprint = (s) => sha1(JSON.stringify([s.kind, s.title, stable(s.data), s.narration || '', ...(s.source ? [stable(s.source)] : [])])).slice(0, 12);

export class Planner {
  constructor(a, curriculum = {}) {
    this.a = a;
    this.directed = installedPlan(a);
    this.cur = curriculum || {};
    this.fileBy = new Map(a.files.map((f) => [f.path, f]));
    this.texts = a._texts;
    this.modBy = new Map(a.modules.map((m) => [m.id, m]));
    this.arch = archetype(a);
    this.hero = protagonist(a, this.arch);
    this.question = bigQuestion(a, this.hero, this.arch);
  }

  lines(path) { const t = this.texts.get(path); return t == null ? null : t.split('\n'); }

  excerpt(path, start, end, max = 18) {
    const ls = this.lines(path);
    if (!ls) return null;
    start = Math.max(1, start || 1);
    end = Math.min(ls.length, end || start + max - 1);
    if (end - start + 1 > max) end = start + max - 1;
    while (end > start && !ls[end - 1].trim()) end--;
    const f = this.fileBy.get(path);
    const body = ls.slice(start - 1, end);
    const minIndent = Math.min(...body.filter((l) => l.trim()).map((l) => (l.match(/^[ \t]*/) || [''])[0].replace(/\t/g, '    ').length));
    return { file: path, start, end, lang: f?.lang || '', lines: body.map((l) => l.replace(/\t/g, '    ').slice(Number.isFinite(minIndent) ? minIndent : 0).slice(0, 120)) };
  }

  symbolExcerpt(path, sym, max = 18) {
    const ex = this.excerpt(path, sym.line, sym.end, max);
    if (!ex) return null;
    const n = ex.lines.length;
    const blocks = [{ from: 0, to: 0, at: 0 }];
    if (n > 4) blocks.push({ from: 1, to: Math.min(n - 1, Math.max(1, Math.floor(n * 0.45))), at: 0.33 });
    if (n > 8) blocks.push({ from: Math.floor(n * 0.5), to: n - 1, at: 0.66 });
    ex.highlights = blocks;
    ex.notes = blocks.map((b) => {
      for (let i = b.from; i <= b.to; i++) { const t = lineNote(ex.lines[i]); if (t) return { line: i, text: t, at: b.at }; }
      return null;
    }).filter(Boolean);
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
    const parts = [lead || `Meet ${sym.name}, a ${kind} in ${posix.basename(sym.file)}.`];
    const doc = shortDoc(sym.doc);
    if (doc) parts.push(/^(the|a|an|this|these|it|its)\b/i.test(doc) ? sentence(doc) : `Its job: ${lowerFirst(sentence(doc))}`);
    const firstNote = ex.notes[0]?.text;
    if (firstNote && /^takes/.test(firstNote)) parts.push(`It ${firstNote}.`);
    if (/^(class|struct|impl|trait|object)$/.test(sym.kind)) {
      // a class is read through its methods, not its first lines
      const methods = (this.fileBy.get(sym.file)?.symbols || []).filter((m) => m.kind === 'method' && m.line > sym.line && m.line <= sym.end && !/^(constructor|__init__|new|init)$/.test(m.name)).map((m) => m.name);
      const uniq = [...new Set(methods)];
      if (uniq.length) parts.push(`The methods to read are ${listJoin(uniq.slice(0, 3))}.`);
    } else {
      const later = ex.notes.slice(1).map((n) => n.text).filter((t) => /^(takes|hands|fails|guards|branches|repeats|prepares|handles|waits|opens|pulls|remembers|calls)\b/.test(t) && !/calls constructor/.test(t));
      const uniqLater = [...new Set(later)];
      if (uniqLater.length) parts.push(`Then it ${listJoin(uniqLater.slice(0, 2))}.`);
    }
    if (uses.length) parts.push(uses.length > 5 ? `${plural(uses.length, 'other file')} rely on it, so it's worth knowing well.` : `You'll see it again in ${listJoin(uses.slice(0, 2).map((u) => posix.basename(u)))}.`);
    return { kind: 'code', title: sym.name, narration: parts.join(' '), data: { ...ex, symbol: sym.name, symbolKind: kind, uses: uses.slice(0, 6) } };
  }

  deps(paths) {
    return [...new Set(paths)].filter((p) => this.fileBy.has(p)).map((p) => ({ path: p, hash: this.fileBy.get(p).hash }));
  }

  // ── teaching moves ──
  // A guess before the reveal. The next scene answers it, so the narration never gives it away.
  predict(question, { options = [], reveal = null, title = 'Your guess' } = {}) {
    const opts = [...new Set(options.filter(Boolean))].slice(0, 4);
    return { kind: 'predict', move: 'predict', title, narration: `${question} Take a second to guess.`, data: { question, options: opts, reveal }, pause: 2.5 };
  }
  // The wrong idea people really bring, corrected in the same breath.
  contrast(wrong, right, { title = 'A common wrong turn' } = {}) {
    if (!wrong || !right) return null;
    return { kind: 'contrast', move: 'contrast', title, narration: `A common first guess: ${lowerFirst(wrong)} Not quite. ${right}`, data: { wrong, right } };
  }
  checkScene(lesson, i = 0) {
    const q = lesson.quiz?.[i];
    if (!q) return null;
    return { kind: 'check', move: 'check', title: 'Check yourself', narration: `Before you go: ${lowerFirst(q.q)}`, data: { q: q.q, options: q.options, answer: q.answer, explain: q.explain, quiz: i }, pause: 1.5 };
  }

  finalize(lesson) {
    const pick = lesson.quiz?.[lesson.checkIndex ?? 0] || lesson.quiz?.find(Boolean);
    lesson.quiz = (lesson.quiz || []).filter(Boolean);
    let scenes = lesson.scenes.filter(Boolean);
    // Keep source material available for inspection outside the film.
    scenes = scenes.map(s => s.kind !== 'terminal' ? s : {
      ...s, narration:s.data.steps.map(step => step.label+'.').join(' ')+' You can find the exact commands on the course page.',
    });
    const examples = scenes.filter(s => s.kind === 'code');
    if (examples.length) {
      const steps = examples.map(s => {
        const name = humanize(s.data.symbol || 'instructions').slice(0,22);
        const body = s.data.lines.join('\n');
        if (/\b(?:for|while)\s*\(|\bfor\s+\w+\s+in\b/.test(body)) return {
          name, example:'repeat', concept:'One rule, many items',
          explanation:'Look at “'+name+'”. One instruction can repeat, like checking five orders one by one. Programmers call this a loop.',
        };
        if (/\bif\s*\(|\bif\s+.+:/.test(body)) return {
          name, example:'decision', concept:'A question with two answers',
          explanation:'Inside “'+name+'” there’s a choice. Like checking a ticket, a yes and a no can send someone down different paths.',
        };
        return {name, concept:'What goes in? What comes out?',
          explanation:'What does “'+name+'” receive? Predict what would happen if you gave it something unexpected. Ask your agent to check your guess.'};
      });
      scenes = scenes.map(s => {
        if(s.kind !== 'code') return s;
        const i=examples.indexOf(s);
        return {kind:'motion',move:'evidence',title:steps[i].name,source:s.data,narration:steps[i].explanation,
          data:{model:{type:'part',step:steps[i],part:i,total:steps.length},offset:0,seconds:8}};
      });
    }
    if (!scenes.some((s) => s.kind === 'check') && pick) scenes.push(this.checkScene(lesson, lesson.quiz.indexOf(pick)));
    lesson.scenes = scenes.filter(Boolean).map((s, i) => {
      const sc = { id: `${lesson.id}#${i}`, ...s, move: s.move || KIND_MOVE[s.kind] || 'mechanism' };
      sc.dur = sceneDuration(sc);
      return sc;
    });
    delete lesson.checkIndex;
    review(lesson, { a: this.a, arch: this.arch, audience: this.cur?.direction?.audience, durOf: sceneDuration });
    for (const sc of lesson.scenes) { sc.dur = sceneDuration(sc); sc.fp = fingerprint(sc); }
    lesson.duration = Math.round(lesson.scenes.reduce((a, s) => a + s.dur, 0));
    lesson.generatedBy = lesson.id.startsWith('guided-') ? 'lesson-plan' : 'lore-heuristic';
    lesson.transcript = lesson.scenes.map((s) => s.narration).join(' ');
    return lesson;
  }

  quizItem(rnd, q, correct, distractors, explain) {
    correct = String(correct ?? '').trim();
    if (!correct) return null;
    const alternatives = distractors.map(d => String(d ?? '').trim()).filter(Boolean);
    const opts = [...new Set([correct, ...alternatives])].slice(0, 4);
    if (opts.length < 2) return null;
    const shuffled = shuffle(opts, rnd);
    return { q, options: shuffled, answer: shuffled.indexOf(correct), explain };
  }

  docQuiz(rnd, symbols) {
    const subject = symbols.find(s => shortDoc(s.doc));
    if (!subject) return null;
    const alternatives = this.a.files.flatMap(f => f.symbols
      .filter(s => s.doc && s.name !== subject.name)
      .map(s => shortDoc(s.doc))).filter(Boolean);
    return this.quizItem(rnd, `What does ${subject.name} do?`, shortDoc(subject.doc),
      shuffle(alternatives, rnd), `From its documentation in ${subject.file}.`);
  }

  mods() { return this.a.modules.filter((m) => !m.test && m.id !== '__other__'); }

  role(m) {
    if (!this._roles) this._roles = new Map();
    if (this._roles.has(m.id)) return this._roles.get(m.id);
    const r = this._role(m);
    this._roles.set(m.id, r);
    return r;
  }

  _role(m) {
    if (m.files.length > 1 && m.keyFiles.length) return `${plural(m.files.length, 'file')}, including ${listJoin(m.keyFiles.slice(0,2).map(p => posix.basename(p)))}`;
    const docFiles = [...m.files.filter((p) => /(^|\/)(__init__\.py|index\.[jt]sx?|mod\.rs|lib\.rs|doc\.go|package-info\.java)$/.test(p)), ...m.keyFiles];
    for (const p of docFiles) {
      const d = this.fileBy.get(p)?.doc;
      if (shortDoc(d) && d.split(' ').length >= 4 && !/^(this file|todo|fixme|auto-?generated)/i.test(d)) return shortDoc(d.replace(/^Package \w+ /, ''), 100);
    }
    const sym = this.pickSymbols(m.keyFiles.slice(0, 3), 1)[0];
    if (shortDoc(sym?.doc) && /^(class|type|struct|interface|trait|module)$/.test(sym.kind) && shortDoc(sym.doc, 200).length <= 100) return shortDoc(sym.doc, 100);
    const kf = m.keyFiles.slice(0, 2).map((p) => posix.basename(p));
    return m.single ? `${fmtNum(m.loc)} lines in a single file${sym ? `, built around ${sym.name}` : ''}` : kf.length ? `${fmtNum(m.loc)} lines, centered on ${listJoin(kf)}` : `${fmtNum(m.loc)} lines`;
  }

  modulePath() {
    const entry = this.a.entries[0];
    const fm = entry && this.fileBy.get(entry.path)?.module;
    const edges = this.a.moduleEdges;
    const start = fm && this.modBy.get(fm) ? fm : this.mods()[0]?.id;
    if (!start) return [];
    const path = [start];
    let cur = start;
    for (let i = 0; i < 4; i++) {
      const next = edges.filter((e) => e.from === cur && !path.includes(e.to) && this.modBy.get(e.to) && !this.modBy.get(e.to).test).sort((x, y) => y.weight - x.weight)[0];
      if (!next) break;
      path.push(next.to);
      cur = next.to;
    }
    return path.map((id) => this.modBy.get(id)).filter(Boolean);
  }

  // ───────────── lessons ─────────────
  overview() {
    const a = this.a;
    const rnd = seeded('overview' + a.name);
    const main = a.languages[0];
    const mods = this.mods();
    const hub = [...mods].sort((x, y) => y.fanIn - x.fanIn)[0];
    const desc = (a.description || '').split(/(?<=[.!?])\s+/)[0].split(' ').slice(0, 28).join(' ');
    const scenes = [];
    scenes.push({ kind: 'hook', title: a.name, narration: `This is ${a.name}. ${sentence(desc)} Where should you start reading?`, data: { eyebrow: 'The big picture', question: 'Where should you start reading?', hero: a.name, subtitle: desc } });
    const langs = a.languages.slice(0, 4);
    scenes.push({ kind: 'stats', title: 'The lay of the land', narration: `First, the lay of the land. About ${fmtNum(a.totals.loc)} lines of ${main?.lang || 'code'}, spread over ${a.totals.codeFiles >= 100 ? `about ${fmtNum(a.totals.codeFiles)} files` : plural(a.totals.codeFiles, 'file')}. You won't read all of it, and you don't need to. You need a map.`, data: { totals: a.totals, languages: langs, git: a.git } });
    if (mods.length >= 2) {
      if (hub?.fanIn) scenes.push(this.predict(`In a project this size, one part usually holds the rest together. Which would you guess it is here?`, { options: shuffle([hub.name, ...mods.filter((m) => m !== hub).slice(0, 3).map((m) => m.name)], rnd), reveal: hub.name, title: 'Which part holds it together?' }));
      const cast = mods.slice(0, 5).map((m) => ({ id: m.id, name: m.name, role: this.role(m), loc: m.loc, hub: m === hub }));
      const lines = cast.map((c, i) => (c.hub && hub.fanIn ? `${cap(c.name)} is the hub that everything else leans on.` : i === 0 ? `${cap(c.name)}: ${lowerFirst(sentence(c.role))}` : `${cap(c.name)}: ${lowerFirst(sentence(c.role))}`));
      scenes.push({ kind: 'cast', title: 'Meet the cast', narration: `Meet the cast. ${lines.slice(0, 4).join(' ')}`, data: { members: cast } });
    }
    const path = this.modulePath();
    if (path.length >= 2) {
      scenes.push({ kind: 'journey', title: 'Module imports', narration: `Read these modules in dependency order. ${path.map(m=>m.name).join(' imports ')}.`, data: { token: 'Imports', stops: path.map((m) => ({ label: m.name, sub: `${fmtNum(m.loc)} lines`, path: m.path })) } });
    }
    const conceptNames = a.concepts.slice(0, 3).map((c) => c.title.toLowerCase());
    scenes.push({ kind: 'takeaways', title: 'Your route', narration: `Here's the route. Get it running. Learn the map. ${conceptNames.length ? `Then watch ${listJoin(conceptNames)} work as real machines. ` : ''}Finally, go deep on each part. Let's start.`, data: { items: ['Get it running', 'Learn the map', ...a.concepts.slice(0, 3).map((c) => c.title), 'Go deep, one part at a time'] } });

    const quiz = [];
    if (main) quiz.push(this.quizItem(rnd, 'Which language makes up most of this codebase?', main.lang, shuffle(COMMON_LANGS.filter((l) => l !== main.lang), rnd).slice(0, 3), `${main.lang} accounts for about ${Math.round(main.share * 100)}% of the source lines.`));
    if (a.entries[0]) quiz.push(this.quizItem(rnd, 'Which file is the best place to start reading?', a.entries[0].path, shuffle(a.files.filter((f) => !f.test && f.path !== a.entries[0].path && f.symbols.length).map((f) => f.path), rnd).slice(0, 3), `${a.entries[0].path} ${listJoin(a.entries[0].why)}.`));
    if (hub && hub.fanIn) quiz.push(this.quizItem(rnd, 'Which part do the others depend on most?', hub.name, shuffle(mods.filter((m) => m !== hub).map((m) => m.name), rnd).slice(0, 3), `${hub.name} is imported ${plural(hub.fanIn, 'time')} from other parts.`));
    return this.finalize({
      checkIndex: a.entries[0] ? 1 : 0,
      id: 'overview', track: 'start', kind: 'overview', title: 'The big picture', summary: a.description || `A first look at ${a.name}: its size, its main parts and where to start reading.`,
      objectives: ['Know what the project does', 'Name its main parts', 'Know which file to open first'],
      keyPoints: [desc && truncate(desc, 160), main && `${main.lang} · ${fmtNum(a.totals.loc)} lines`, a.entries[0] && `Start reading at ${a.entries[0].path}`].filter(Boolean),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([a.readme.path, a.entries[0]?.path, 'package.json', 'pyproject.toml', 'go.mod', 'Cargo.toml'].filter(Boolean)),
    });
  }

  setup() {
    const a = this.a;
    const rnd = seeded('setup' + a.name);
    const steps = a.setup;
    if (!steps.length) return null;
    const scenes = [];
    scenes.push({ kind: 'hook', title: 'Get it running', narration: `Reading code you can't run is like studying a map of a city you've never visited. So before anything else, let's get ${a.name} running. It takes ${plural(steps.length, 'command')}.`, data: { eyebrow: 'Setup', question: `Make it run first.`, hero: `$ ${steps[0].cmd.split('\n')[0]}`, subtitle: `${plural(steps.length, 'command')} from a fresh clone` } });
    const testStep = steps.find((s) => /test/i.test(s.label));
    if (testStep) scenes.push(this.contrast('Start reading the code, and run the tests once you have changed something.', `Run the tests first, before you touch anything. A clean run proves your setup works, so the first failure you see later is really yours.`, { title: 'Tests first, not last' }));
    for (let i = 0; i < steps.length; i += 3) {
      const ch = steps.slice(i, i + 3);
      const say = ch.map((s, j) => `${i + j === 0 ? 'Start with' : j === ch.length - 1 && i + j === steps.length - 1 ? 'And finally,' : 'Then'} ${s.cmd.split('\n')[0]}${/test/i.test(s.label) ? ', which runs the tests' : /install/i.test(s.label) ? ', which installs what it needs' : /dev|start|run|serve/i.test(s.label + s.cmd) ? ', which starts it up' : ''}.`);
      scenes.push({ kind: 'terminal', title: i === 0 ? 'In your terminal' : 'Then', narration: say.join(' '), data: { steps: ch } });
    }
    const manPath = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'Makefile', 'Gemfile', 'mix.exs', 'composer.json'].find((p) => this.fileBy.has(p));
    if (manPath) {
      const ls = this.lines(manPath) || [];
      const si = ls.findIndex((l) => /"scripts"|\[project\.scripts\]|\[dependencies\]|^require|^\w[\w-]*:/.test(l));
      const start = si >= 0 ? si + 1 : 1;
      const ex = this.excerpt(manPath, start, start + 13, 14);
      if (ex) { ex.highlights = [{ from: 0, to: Math.min(4, ex.lines.length - 1), at: 0 }]; ex.notes = [{ line: 0, text: 'where the commands come from', at: 0 }]; scenes.push({ kind: 'code', title: manPath, narration: `Where do those commands come from? ${manPath}. When a script or a dependency changes, this is the first file to check.`, data: ex }); }
    }
    const ci = a.files.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f.path) || /^\.gitlab-ci\.yml$|^\.circleci\//.test(f.path)).map((f) => f.path).sort((x, y) => (/test|ci|build|check/i.test(posix.basename(y)) ? 1 : 0) - (/test|ci|build|check/i.test(posix.basename(x)) ? 1 : 0));
    const env = a.files.filter((f) => !f.test && /(^|\/)\.env(\.example|\.sample|\.template)?$|config\.(example|sample)/.test(f.path)).map((f) => f.path);
    const testDirs = [...new Set(a.files.filter((f) => f.test && f.path.includes('/')).map((f) => f.path.split('/')[0]).filter((d) => /test|spec/i.test(d) && !/testdata|fixture/i.test(d)))].slice(0, 3);
    const colocated = !testDirs.length && a.files.some((f) => f.test && /_test\.|\.test\.|\.spec\./.test(f.path));
    const items = [];
    if (testDirs.length) items.push(`Tests live in ${listJoin(testDirs.map((d) => d + '/'))}`);
    else if (colocated) items.push('Tests sit right next to the code they test');
    if (ci.length) items.push(`CI runs ${posix.basename(ci[0])}${ci.length > 1 ? ` and ${ci.length - 1} more` : ''}`);
    if (env.length) items.push(`Copy ${env[0]} for local config`);
    if (a.manifest.kinds.includes('docker')) items.push('There is a Dockerfile if you prefer containers');
    if (items.length) scenes.push({ kind: 'takeaways', title: 'Good to know', narration: `A few things that will save you time. ${items.map(sentence).join(' ')}`, data: { items } });
    const test = steps.find((s) => /test/i.test(s.label));
    const quiz = [];
    if (test) quiz.push(this.quizItem(rnd, 'Which command runs the tests?', test.cmd.split('\n')[0], steps.filter((s) => s !== test).map((s) => s.cmd.split('\n')[0]).concat(['make check', 'npm run verify']).slice(0, 3), `It comes from ${test.source}.`));
    quiz.push(this.quizItem(rnd, 'What do you run first after cloning?', steps[0].cmd.split('\n')[0], steps.slice(1).map((s) => s.cmd.split('\n')[0]).concat(['git submodule update', './configure']).slice(0, 3), `${steps[0].label} before anything else.`));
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
    const mods = this.mods();
    if (mods.length < 2) return null;
    const hub = [...mods].sort((x, y) => y.fanIn - x.fanIn)[0];
    const leaves = mods.filter((m) => m.fanOut === 0 && m.fanIn > 0).slice(0, 3);
    const scenes = [];
    scenes.push({ kind: 'hook', title: 'The map', narration: `${cap(plural(mods.length, 'part'))}. Some matter more than others, and reading them in the wrong order is the fastest way to get lost. Let's draw the map.`, data: { eyebrow: 'Architecture', question: 'Which parts matter, and in what order should you read them?', hero: `${mods.length} parts`, subtitle: `${plural(a.moduleEdges.length, 'connection')} between them` } });
    if (hub?.fanIn) scenes.push(this.predict(`Before the map: which part do you think the others lean on most?`, { options: shuffle([hub.name, ...mods.filter((m) => m !== hub).slice(0, 3).map((m) => m.name)], rnd), reveal: hub.name, title: 'Which part do the others need?' }));
    for (let i = 0; i < Math.min(mods.length, 9); i += 3) {
      const group = mods.slice(i, i + 3);
      const narr = group.map((m) => {
        const outs = a.moduleEdges.filter((e) => e.from === m.id).map((e) => this.modBy.get(e.to)?.name).filter(Boolean).slice(0, 2);
        return `${m.name} contains ${plural(m.files.length,'file')}.${m.keyFiles.length ? ` Look at ${posix.basename(m.keyFiles[0])} first.` : ''}${outs.length ? ` It leans on ${listJoin(outs)}.` : ''}`;
      }).join(' ');
      scenes.push({ kind: 'cast', title: group.map((m) => m.name).join(', '), narration: narr, data: { members: group.map((m) => ({ id: m.id, name: m.name, role: this.role(m), loc: m.loc, hub: m === hub })), map: true } });
    }
    scenes.push({ kind: 'arch', title: 'All together', narration: `Zoom out and you can see the shape of it. ${hub?.fanIn ? `Arrows pour into ${hub.name}. ` : ''}${leaves.length ? `${cap(listJoin(leaves.map((l) => l.name)))} sit at the edges and depend on nothing else.` : ''}`, data: { focus: hub ? [hub.id] : [] } });
    const items = [];
    if (leaves.length) items.push(`Start with ${listJoin(leaves.map((l) => l.name))}: no internal dependencies`);
    if (hub?.fanIn) items.push(`Then ${hub.name}, the hub everything uses`);
    const busiest = [...mods].sort((x, y) => y.fanOut - x.fanOut)[0];
    if (busiest?.fanOut && busiest !== hub) items.push(`Finish with ${busiest.name}, which ties the pieces together`);
    const biggest = [...mods].sort((x, y) => y.loc - x.loc)[0];
    if (leaves.length && biggest && !leaves.includes(biggest)) scenes.push(this.contrast(`Start with the biggest part, ${biggest.name}, because that is where most of the code is.`, `Start at the edges. ${cap(leaves[0].name)} depends on nothing else, so you can understand it on its own, and everything you learn there carries inward.`, { title: 'Where not to start' }));
    if (items.length) scenes.push({ kind: 'takeaways', title: 'Reading order', narration: `So here's the reading order. ${items.map(sentence).join(' ')}`, data: { items } });
    const quiz = [];
    if (hub?.fanIn) quiz.push(this.quizItem(rnd, 'Which part is the hub most others import?', hub.name, mods.filter((m) => m !== hub).map((m) => m.name).slice(0, 3), `${hub.name} has the most incoming imports (${hub.fanIn}).`));
    const big = [...mods].sort((x, y) => y.loc - x.loc)[0];
    quiz.push(this.quizItem(rnd, 'Which part has the most code?', big.name, shuffle(mods.filter((m) => m !== big).map((m) => m.name), rnd).slice(0, 3), `${big.name} has about ${fmtNum(big.loc)} lines.`));
    if (leaves[0]) quiz.push(this.quizItem(rnd, 'Which part is easiest to read first?', leaves[0].name, mods.filter((m) => m.fanOut > 0).map((m) => m.name).slice(0, 3), `${leaves[0].name} has no outgoing internal imports.`));
    return this.finalize({
      id: 'architecture', track: 'start', kind: 'architecture', title: 'The map', summary: `${a.name}'s main parts, how they depend on each other, and the order to read them in.`,
      objectives: ['Name every main part', 'Know which part is the hub', 'Pick a reading order'],
      keyPoints: mods.slice(0, 6).map((m) => `${m.name} — ${this.role(m)}`),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps(mods.flatMap((m) => m.keyFiles.slice(0, 3))),
    });
  }

  flow() {
    const a = this.a;
    const entry = a.entries[0];
    if (!entry) return null;
    const imports = (p) => (this.fileBy.get(p)?.imports || []).filter((x) => !isTestPath(x));
    const chain = [entry.path];
    let cur = entry.path;
    for (let d = 0; d < 4; d++) {
      const next = imports(cur).filter((p) => !chain.includes(p)).sort((x, y) => (this.fileBy.get(y).symbols.length + this.fileBy.get(y).fanIn * 2) - (this.fileBy.get(x).symbols.length + this.fileBy.get(x).fanIn * 2))[0];
      if (!next) break;
      chain.push(next); cur = next;
    }
    if (chain.length < 2) return null;
    const rnd = seeded('flow' + a.name);
    const label = (p) => fileLabel(chain, p);
    const scenes = [];
    scenes.push({ kind: 'hook', title: `Follow ${this.hero.short}`, narration: `${this.question} Let's find out by following it, one file at a time.`, data: { eyebrow: 'Walkthrough', question: this.question, hero: this.hero.label, subtitle: chain.map(label).join('  →  ') } });
    const decoys = shuffle(a.files.filter((f) => !f.test && !chain.includes(f.path) && f.symbols.length && /\.(py|js|ts|go|rs|rb|java|kt|php|cs)$/.test(f.path)).map((f) => posix.basename(f.path)), rnd).filter((x) => x !== label(chain[1])).slice(0, 3);
    scenes.push(this.predict(`It starts in ${label(chain[0])}. Which file do you think it reaches next?`, { options: shuffle([label(chain[1]), ...decoys], rnd), reveal: label(chain[1]), title: 'Where does it go next?' }));
    scenes.push({ kind: 'journey', title: 'The route', narration: `Here's the route. ${listJoin(chain.map(label))}. ${chain.length} stops. Each one imports the next, so this is the order the code is wired together.`, data: { token: this.hero.label, stops: chain.map((p) => ({ label: label(p), sub: this.fileBy.get(p).symbols.slice(0, 2).map((s) => s.name).join(', '), path: p })) } });
    chain.forEach((p, i) => {
      const sym = this.pickSymbols([p], 1)[0];
      if (!sym) return;
      if (i === 2 && chain.length >= 4) scenes.push(this.predict(`Quick recall before the next stop: which file did ${this.hero.short} start in?`, { options: shuffle(chain.slice(0, 4).map(label), rnd), reveal: label(chain[0]), title: 'Quick recall' }));
      const lead = i === 0 ? `First stop, ${label(p)}. This is where ${this.hero.short} begins, in ${sym.name}.` : i === chain.length - 1 ? `Last stop, ${label(p)}, and ${sym.name}.` : `Next, ${this.hero.short} moves on to ${label(p)}, and ${sym.name}.`;
      scenes.push(this.codeScene(sym, lead));
    });
    scenes.push({ kind: 'takeaways', title: 'The route, recapped', narration: `So that's the journey. From ${label(chain[0])} to ${label(chain[chain.length - 1])}, in ${chain.length} hops. When something breaks, walk this route in the same order.`, data: { items: chain.map(label) } });
    const quiz = [];
    quiz.push(this.quizItem(rnd, `Where does ${label(chain[0])} hand off first?`, label(chain[1]), shuffle(a.files.filter((f) => !f.test && !chain.includes(f.path) && f.symbols.length).map((f) => posix.basename(f.path)), rnd).slice(0, 3), `${chain[0]} imports ${chain[1]}.`));
    quiz.push(this.quizItem(rnd, 'Where does the route end?', label(chain[chain.length - 1]), chain.slice(0, -1).map(label).concat(['a config file']).slice(0, 3), `The deepest file on the route is ${chain[chain.length - 1]}.`));
    return this.finalize({
      id: 'flow', track: 'start', kind: 'flow', title: `Follow ${this.hero.short}`, summary: `${this.question} Step from ${entry.path} through the files it calls.`,
      objectives: ['Trace execution from the entry point', 'Recognize the hand-offs between files'],
      keyPoints: chain, scenes, quiz: quiz.filter(Boolean), deps: this.deps(chain),
    });
  }

  concept(c) {
    const a = this.a;
    const rnd = seeded('concept' + c.id + a.name);
    const story = CONCEPT_STORY[c.id] || { hook: sentence(c.blurb), stakes: '' };
    const paramEntries = Object.entries(c.params).slice(0, 3);
    const paramText = paramEntries.length ? ` In ${a.name}, ${listJoin(paramEntries.map(([k, v]) => `${humanize(k)} is set to ${v}`))}.` : '';
    const scenes = [];
    const teach = CONCEPT_TEACH[c.id] || {};
    scenes.push({ kind: 'hook', title: c.title, narration: `${story.hook} ${story.stakes}`, data: { eyebrow: 'How it works', question: story.hook, hero: c.title, subtitle: sentence(c.blurb) } });
    if (teach.predict) scenes.push(this.predict(teach.predict, { title: 'What would you do?' }));
    if (teach.guess) scenes.push(this.contrast(teach.guess, teach.right));
    scenes.push({ kind: 'figure', title: c.title, narration: `Let's build it as a machine. ${FIGURE_NARRATION[c.figure](c)}${paramText}`, data: { figure: c.figure, params: c.params, labels: c.labels, concept: c.id } });
    const syms = c.symbols.slice(0, 2);
    syms.forEach((s, i) => scenes.push(this.codeScene(s, i === 0 ? `Now the real thing. In ${posix.basename(s.file)}, the machine is called ${s.name}.` : `And here's the other half, ${s.name}, in ${posix.basename(s.file)}.`)));
    scenes.push({ kind: 'takeaways', title: 'What this explains', narration: `${teach.consequence ? `${teach.consequence} ` : ''}When you need to change how ${c.title.toLowerCase()} works, start in ${listJoin(c.files.slice(0, 2).map((p) => fileLabel(c.files.slice(0, 2), p)))}.${c.labels.length ? ` Search for names like ${listJoin(c.labels.slice(0, 2).map((l) => `"${l}"`))} to find the rest.` : ''}`, data: { lead: teach.consequence || null, items: c.files.slice(0, 3), labels: c.labels.slice(0, 8) } });
    const quiz = [];
    quiz.push(this.quizItem(rnd, `Which part of the code explains ${c.blurb}?`, c.title, shuffle(CONCEPTS.filter((d) => d.id !== c.id).map((d) => d.title), rnd).slice(0, 3), sentence(c.blurb)));
    quiz.push(this.quizItem(rnd, `Where does ${c.title.toLowerCase()} mainly live?`, c.files[0], shuffle(a.files.filter((f) => !f.test && !c.files.includes(f.path) && f.symbols.length).map((f) => f.path), rnd).slice(0, 3), `${c.files[0]} has the strongest signal for this mechanism.`));
    if (paramEntries[0]) {
      const [k, v] = paramEntries[0];
      quiz.push(this.quizItem(rnd, `What is ${k} set to?`, String(v), [v * 2, Math.max(1, Math.round(v / 2)), v + 10, v * 10].map(String), `${k} = ${v} in the source.`));
    } else {
      quiz.push(this.docQuiz(rnd, syms));
    }
    return this.finalize({
      checkIndex: quiz.length > 2 ? 2 : 1,
      id: `concept-${c.id}`, track: 'mechanisms', kind: 'concept', title: c.title, summary: `${story.hook}${paramText}`, figure: c.figure,
      objectives: [`Explain ${c.title.toLowerCase()} in your own words`, `Find it in ${listJoin(c.files.slice(0, 2).map((p) => posix.basename(p)))}`],
      keyPoints: [sentence(c.blurb), CONCEPT_TEACH[c.id]?.right, ...paramEntries.map(([k, v]) => `${k} = ${v}`), c.symbols[0] && `Start reading at ${c.symbols[0].name} in ${c.symbols[0].file}`].filter(Boolean),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([...c.files, ...syms.map((s) => s.file)]), concept: { id: c.id, params: c.params, labels: c.labels, confidence: c.confidence },
    });
  }

  module(m) {
    const a = this.a;
    const rnd = seeded('mod' + m.id + a.name);
    const files = m.files.filter((p) => !isTestPath(p));
    const outs = a.moduleEdges.filter((e) => e.from === m.id).map((e) => this.modBy.get(e.to)).filter(Boolean);
    const ins = a.moduleEdges.filter((e) => e.to === m.id).map((e) => this.modBy.get(e.from)).filter((x) => x && !x.test);
    const scenes = [];
    const hookQ = ins.length ? `If ${m.name} disappeared tomorrow, ${listJoin(ins.slice(0, 3).map((x) => x.name))} would break. So what does it actually do?` : `${cap(m.name)} sits at the edge of the system. What is it for?`;
    scenes.push({ kind: 'hook', title: m.name, narration: `${hookQ} ${m.single ? 'It is one file' : `It is ${plural(files.length, 'file')}`}, about ${fmtNum(m.loc)} lines.`, data: { eyebrow: 'Deep dive', question: hookQ, hero: m.name, subtitle: m.path } });
    if (!m.single && files.length > 1) {
      const keyName = m.keyFiles[0] && posix.basename(m.keyFiles[0]);
      const others = files.filter((p) => p !== m.keyFiles[0] && !/(^|\/)(__init__\.py|index\.[jt]sx?|mod\.rs)$/.test(p)).map((p) => posix.basename(p));
      if (keyName && others.length >= 2) scenes.push(this.predict(`${cap(m.name)} has ${plural(files.length, 'file')}. Which one would you open first?`, { options: shuffle([keyName, ...shuffle(others, rnd).slice(0, 3)], rnd), reveal: keyName, title: 'Which file first?' }));
      const largest = files.map((p) => this.fileBy.get(p)).filter(Boolean).sort((x, y) => y.loc - x.loc)[0];
      if (keyName && largest && largest.path !== m.keyFiles[0] && !isTestPath(largest.path)) this._moduleContrast = this.contrast(`Open the biggest file, ${posix.basename(largest.path)}, and read it top to bottom.`, `Start with ${keyName}. The others in ${m.name} lean on it, so it explains them, and not the other way round.`, { title: 'Biggest is not first' });
      scenes.push({ kind: 'tree', title: `Inside ${m.name}`, narration: `Inside, ${m.keyFiles.length >= 3 ? 'three files' : m.keyFiles.length === 2 ? 'two files' : 'one file'} carry most of the weight: ${listJoin(m.keyFiles.slice(0, 3).map((p) => fileLabel(m.keyFiles.slice(0, 3), p)))}. ${m.keyFiles[0] ? `Start with ${fileLabel(m.keyFiles.slice(0, 3), m.keyFiles[0])}.` : ''}`, data: { root: m.path, files: files.map((p) => this.fileBy.get(p)).filter(Boolean).sort((x, y) => y.loc - x.loc).slice(0, 12).map((f) => ({ path: f.path, loc: f.loc, module: m.id, key: m.keyFiles.includes(f.path) })) } });
    }
    if (this._moduleContrast) { scenes.push(this._moduleContrast); this._moduleContrast = null; }
    const syms = this.pickSymbols(m.keyFiles.length ? m.keyFiles : files.slice(0, 5), 3);
    syms.forEach((s, i) => scenes.push(this.codeScene(s, i === 0 ? `Start with ${s.name}.` : `Next, ${s.name}${s.file !== syms[0].file ? `, over in ${posix.basename(s.file)}` : ''}.`)));
    if (ins.length || outs.length) {
      scenes.push({ kind: 'deps', move: 'consequence', title: 'Who talks to whom', narration: `${ins.length ? `${cap(listJoin(ins.slice(0, 3).map((x) => x.name)))} call in, so a change here can ripple into ${ins.length > 1 ? 'them' : 'it'}.` : `Nothing inside the project calls in directly.`} ${outs.length ? `${cap(m.name)} reaches out to ${listJoin(outs.slice(0, 3).map((x) => x.name))}.` : `And it depends on nothing else internal, which makes it easy to test.`}`, data: { center: m.id, ins: ins.slice(0, 5).map((x) => ({ id: x.id, name: x.name })), outs: outs.slice(0, 5).map((x) => ({ id: x.id, name: x.name })) } });
    }
    scenes.push({ kind: 'takeaways', title: `${m.name} in one breath`, narration: `${this.role(m) ? `${cap(m.name)} in one breath: ${lowerFirst(this.role(m)).replace(/\.$/, '')}.` : `That's ${m.name}.`}${syms[0] ? ` Remember ${syms[0].name}.` : ''}`, data: { items: [this.role(m), ...syms.map((s) => s.name)].slice(0, 4) } });
    const quiz = [];
    if (syms[0]) quiz.push(this.quizItem(rnd, `Which file defines ${syms[0].name}?`, posix.basename(syms[0].file), shuffle(a.files.filter((f) => !m.files.includes(f.path) && !f.test && f.symbols.length).map((f) => posix.basename(f.path)), rnd).slice(0, 3), `${syms[0].name} is at ${syms[0].file}:${syms[0].line}.`));
    quiz.push(this.docQuiz(rnd, syms));
    if (outs[0]) quiz.push(this.quizItem(rnd, `Which part does ${m.name} rely on?`, outs[0].name, a.modules.filter((x) => x.id !== m.id && !outs.includes(x) && !x.test).map((x) => x.name).slice(0, 3), `${m.name} imports from ${outs[0].name}.`));
    return this.finalize({
      id: `module-${m.id.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'root'}`, track: 'modules', kind: 'module', title: m.name, summary: `${this.role(m)}. ${m.single ? 'One file' : plural(files.length, 'file')}, ${fmtNum(m.loc)} lines.`,
      objectives: [`Know what ${m.name} is responsible for`, `Read its key functions`],
      keyPoints: syms.map((s) => `${s.name} — ${shortDoc(s.doc) || `${s.kind} in ${posix.basename(s.file)}`}`),
      scenes, quiz: quiz.filter(Boolean), deps: this.deps([...m.keyFiles, ...syms.map((s) => s.file)]), module: m.id,
    });
  }

  topic(t) {
    const a = this.a;
    const stem1 = (w) => (w.length > 4 ? w.replace(/(ations?|ings?|ed|er|es|s)$/, '') : w);
    const stem = (w) => stem1(stem1(w)).slice(0, 7) || w;
    const q = [...new Set(tokenize(`${t.title} ${t.query || ''}`).filter((w) => !/^(how|what|why|where|when|are|is|the|work|works|does|do|used|use|lesson|about)$/.test(w)).map(stem))];
    if (!q.length) return null;
    const hit = (text) => { const ts = new Set(tokenize(text).map(stem)); return q.filter((w) => ts.has(w)).length; };
    const scored = [];
    const symHits = [];
    for (const f of a.files) {
      if (f.test) continue;
      let s = hit(f.path) * 4;
      let best = 0;
      for (const sym of f.symbols) {
        const sc = hit(sym.name) * 3 + Math.min(2, hit(sym.doc || ''));
        if (sc > 0) { symHits.push({ ...sym, file: f.path, sc: sc + hit(f.path) + ((sym.end || sym.line) - sym.line >= 15 ? 0.5 : 0) }); best = Math.max(best, sc); }
        s += sc > 0 ? 0.5 : 0;
      }
      s += best * 2;
      if (s > 0) scored.push({ path: f.path, s });
    }
    scored.sort((x, y) => y.s - x.s);
    const files = scored.slice(0, 5).map((x) => x.path);
    if (!files.length) return null;
    symHits.sort((x, y) => y.sc - x.sc || (x.file + x.name).localeCompare(y.file + y.name));
    const seen = new Set();
    let syms = symHits.filter((x) => (x.end || x.line) - x.line >= 3 && !/^(var|const|let|field|property|variable|attr)/.test(x.kind || '') && !seen.has(x.name) && seen.add(x.name)).slice(0, 3);
    if (!syms.length) syms = this.pickSymbols(files, 3);
    const scenes = [];
    const rnd = seeded('topic' + t.title + a.name);
    const topicLc = lowerFirst(t.title);
    scenes.push({ kind: 'hook', title: t.title, narration: `You asked about ${topicLc}. Here's where it lives in ${a.name}, and how it works.`, data: { eyebrow: 'Your topic', question: t.title, hero: t.title, subtitle: files.slice(0, 3).map((p) => posix.basename(p)).join(' · ') } });
    const decoys = shuffle(a.files.filter((f) => !f.test && !files.includes(f.path) && f.symbols.length && /\.(py|js|ts|go|rs|rb|java|kt|php|cs)$/.test(f.path)).map((f) => posix.basename(f.path)), rnd).filter((x) => x !== posix.basename(files[0])).slice(0, 3);
    scenes.push(this.predict(`Before we look: which file would you expect to hold most of this?`, { options: shuffle([posix.basename(files[0]), ...decoys], rnd), reveal: posix.basename(files[0]), title: 'Where would it live?' }));
    if (syms.length >= 2) {
      const stops = syms.map((s) => ({ label: s.name, sub: posix.basename(s.file), path: s.file }));
      scenes.push({ kind: 'journey', move: 'mechanism', title: 'The shape of it', narration: `Here's the shape before the code. ${syms.length} pieces: ${listJoin(syms.map((s) => `${s.name}, in ${posix.basename(s.file)}`))}. Keep that order in mind; the code follows it.`, data: { token: t.title.length > 24 ? syms[0].name : t.title, stops } });
    }
    syms.forEach((s, i) => scenes.push(this.codeScene(s, i === 0 ? `It starts with ${s.name}, in ${posix.basename(s.file)}.` : `Then ${s.name}.`)));
    const consequence = syms[0] ? `Now, when ${syms[0].name} shows up in a stack trace or a code review, you know where it sits and what comes after it.` : '';
    scenes.push({ kind: 'takeaways', title: 'What this explains', narration: `${consequence} To go further on ${topicLc}, open ${listJoin(files.slice(0, 3).map((p) => fileLabel(files.slice(0, 3), p)))}.`.trim(), data: { lead: consequence || null, items: files.slice(0, 4) } });
    const quiz = [];
    if (syms[0]) quiz.push(this.quizItem(rnd, `Which file defines ${syms[0].name}?`, posix.basename(syms[0].file), decoys.concat(files.slice(1).map((p) => posix.basename(p))).filter((x) => x !== posix.basename(syms[0].file)).slice(0, 3), `${syms[0].name} is at ${syms[0].file}:${syms[0].line}.`));
    if (syms[1]) quiz.push(this.quizItem(rnd, `In this lesson, what comes right after ${syms[0].name}?`, syms[1].name, shuffle(a.files.flatMap((f) => f.symbols.filter((x) => x.kind !== 'variable' && x.name.length > 3).map((x) => x.name)), rnd).filter((x) => !syms.some((s) => s.name === x)).slice(0, 3), `The lesson follows ${listJoin(syms.map((s) => s.name))}, in that order.`));
    return this.finalize({
      id: `topic-${slug(t.title)}`, track: 'custom', kind: 'topic', title: t.title, summary: `A lesson you asked for: ${t.title}.`,
      objectives: [`Find ${topicLc} in the code`], keyPoints: syms.length ? syms.slice(0, 4).map((s) => `${s.name} — ${shortDoc(s.doc) || `${s.kind} in ${posix.basename(s.file)}`}`) : files, scenes, quiz, deps: this.deps([...files, ...syms.map((s) => s.file)]),
    });
  }

  plan({ includeSkipped = false } = {}) {
    const a = this.a;
    const cur = this.cur;
    let lessons = [];
    const push = (l) => { if (l && l.scenes.length >= 2) lessons.push(l); };
    for (const l of this.directed?.lessons || []) push(directedLesson(this, l));
    push(projectLesson(this));
    push(impactLesson(this));
    const paths = readingPaths(a);
    paths.slice(0, 3).forEach((path, i) => push(journeyLesson(this, path, i ? 'trace-' + slug(path[0].node.file + '-' + path[0].node.name) : 'flow')));
    push(this.architecture());
    push(this.setup());
    for (const lesson of exampleLessons(this)) push(lesson);
    for (const c of a.concepts) push(this.concept(c));
    const mods = a.modules.filter((m) => !m.test && m.id !== '__other__' && m.id !== '*' && m.loc >= 40).slice(0, 8);
    for (const m of mods) push(this.module(m));
    for (const t of cur.custom || []) push(this.topic(t));
    const o = cur.lessons || {};
    for (const l of lessons) {
      const ov = o[l.id];
      if (ov?.title) l.title = ov.title;
      if (ov?.note) l.note = ov.note;
    }
    if (includeSkipped) for (const l of lessons) l.skipped = !!o[l.id]?.skip;
    else lessons = lessons.filter((l) => !o[l.id]?.skip);
    const trackOrder = ['start', 'lab', 'mechanisms', 'modules', 'custom'];
    lessons.sort((x, y) => trackOrder.indexOf(x.track) - trackOrder.indexOf(y.track) || (o[x.id]?.order ?? 999) - (o[y.id]?.order ?? 999));
    const tracks = [
      { id: 'start', title: 'Day one', description: 'What it is, how to run it, and how it fits together.' },
      { id: 'lab', title: 'Everyday examples', description: 'Experiments with timing, waiting and sharing. These illustrate ideas independently of your project.' },
      { id: 'mechanisms', title: 'How it works', description: 'The mechanisms inside, built as working machines.' },
      { id: 'modules', title: 'Deep dives', description: 'One part at a time, down to the functions.' },
      { id: 'custom', title: 'Your topics', description: 'Lessons you asked for.' },
    ].map((t) => ({ ...t, lessons: lessons.filter((l) => l.track === t.id).map((l) => l.id) })).filter((t) => t.lessons.length);
    const order = tracks.flatMap((t) => t.lessons);
    order.forEach((id, i) => {
      const l = lessons.find((x) => x.id === id);
      const next = lessons.find((x) => x.id === order.slice(i + 1).find((nid) => !lessons.find((y) => y.id === nid)?.skipped));
      l.next = next ? { id: next.id, title: next.title } : null;
    });
    return { tracks, lessons, hero: this.hero, question: this.directed?.title || this.question, archetype: this.arch };
  }

  /** Everything the planner could make, before the curriculum's choices, for the TUI review. */
  candidates() {
    const saved = this.cur;
    this.cur = { ...saved, lessons: {} };
    const p = this.plan();
    this.cur = saved;
    return p;
  }
}

export const FIGURE_NARRATION = {
  router: (c) => `Picture a rail yard. Every request rolls in on the same track. The router reads where it's headed, throws one switch, and sends it to exactly one handler.${c.labels.filter((l) => l.startsWith('/') && !/[?=&#]/.test(l)).length ? ` Here, the tracks have names like ${listJoin(c.labels.filter((l) => l.startsWith('/') && !/[?=&#]/.test(l)).slice(0, 2).map((l) => `"${l}"`))}.` : ''}`,
  pipeline: () => `Picture an assembly line. A request passes station after station. Each one can inspect it, change it, or stop it cold. Then the response rides back through the same stations, in reverse.`,
  cache: () => `Picture a small shelf next to a slow warehouse. A request checks the shelf first. A hit comes back instantly. A miss makes the long trip to the warehouse, and the answer goes on the shelf for next time. When the shelf is full, the oldest item falls off.`,
  queue: () => `Picture a conveyor belt. Jobs drop on one end. Workers pick them off the other, one at a time, at their own pace. When work arrives faster than it's done, the belt just gets longer. Nothing breaks.`,
  ratelimit: () => `Picture a bucket of tokens. Every request spends one. Tokens drip back in at a steady rate. When a burst drains the bucket, the extra requests are turned away until it refills.`,
  pool: () => `Picture a rack of plugs. A few connections stay open. A request borrows one, uses it, and puts it back. In this example, borrowers wait when the rack is empty. Some pools open extra connections instead.`,
  pubsub: () => `Picture a radio tower. One part of the code broadcasts an event by name. Everyone tuned to that name reacts. The sender never knows who was listening.`,
  retry: () => `Picture someone knocking on a door. No answer? Wait, and knock again. Each wait is longer than the last. After enough tries, give up and report the failure.`,
  statemachine: (c) => `Picture a board game. You're always on exactly one square, and only certain moves are legal.${c.labels.length ? ` Here the moves are called ${listJoin(c.labels.slice(0, 3).map((l) => `"${l}"`))}.` : ''}`,
  parser: () => `Picture a sorting machine. Raw text goes in. It's chopped into tokens, and the tokens snap together into a tree. From here on, the code works with the tree, not the text.`,
  auth: () => `Watch the badge reader. It turns away a missing or expired badge. A valid badge proves who you are. A second check can still limit which rooms you enter.`,
  storage: (c) => `Picture a filing cabinet. Each drawer is a table, each folder a record. Code asks for a folder by its key, or files a new one away.${c.labels.length ? ` The drawers here are labeled ${listJoin(c.labels.slice(0, 3))}.` : ''}`,
  scheduler: () => `Picture a clock face with pins in it. As the hand sweeps past a pin, its job fires. Nobody calls these jobs. Time does.`,
  cli: (c) => `Picture a switchboard. What you type is split into a command and its flags, and the switchboard patches it through to the right function.${c.labels.filter((l) => !l.startsWith('-')).length ? ` Commands here include ${listJoin(c.labels.filter((l) => !l.startsWith('-')).slice(0, 3).map((l) => `"${l}"`))}.` : ''}`,
  concurrency: () => `Picture lanes on a track. Work runs side by side. But where the lanes share something, a gate lets only one through at a time, so nothing gets corrupted.`,
};
