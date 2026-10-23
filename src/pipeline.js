import { join, posix } from 'node:path';
import { existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { analyze } from './analyze.js';
import { Planner } from './plan.js';
import { enrichLesson } from './enrich.js';
import { record, pruneAudio } from './voice.js';
import { makeClient } from './llm.js';
import { ensureDir, readJSON, writeJSON, projectId, REGISTRY, LORE_HOME, listJoin, sha1 } from './util.js';


export const SCHEMA = 4;

export function loreDir(root) { return join(root, '.lore'); }
export function coursePath(root) { return join(loreDir(root), 'course.json'); }
export function loadCourse(root) { return readJSON(coursePath(root)); }

function excludeFromGit(root) {
  const ex = join(root, '.git', 'info', 'exclude');
  try {
    if (!existsSync(join(root, '.git'))) return;
    mkdirSync(join(root, '.git', 'info'), { recursive: true });
    const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
    if (!/^\/?\.lore\/?$/m.test(cur)) appendFileSync(ex, `${cur.endsWith('\n') || !cur ? '' : '\n'}.lore/\n`);
  } catch {}
}

export function registry() {
  return readJSON(REGISTRY, { projects: [] });
}

export function register(course) {
  ensureDir(LORE_HOME);
  const r = registry();
  r.projects = r.projects.filter((p) => p.root !== course.root && existsSync(join(p.root, '.lore', 'course.json')));
  r.projects.unshift({ id: course.id, root: course.root, name: course.name, updatedAt: course.updatedAt });
  writeJSON(REGISTRY, r);
}

function strip(a) {
  const { _texts, files, ...rest } = a;
  return rest;
}

function depsChanged(oldDeps = [], newDeps = []) {
  const o = new Map(oldDeps.map((d) => [d.path, d.hash]));
  const n = new Map(newDeps.map((d) => [d.path, d.hash]));
  const changed = [];
  for (const [p, h] of n) if (o.get(p) !== h) changed.push(p);
  for (const p of o.keys()) if (!n.has(p)) changed.push(p);
  return changed;
}

function describeChange(oldL, newL, changed) {
  const notes = [];
  if (oldL.concept && newL.concept) {
    const keys = new Set([...Object.keys(oldL.concept.params || {}), ...Object.keys(newL.concept.params || {})]);
    for (const k of keys) {
      const a = oldL.concept.params?.[k];
      const b = newL.concept.params?.[k];
      if (a !== b) notes.push(a == null ? `${k} added (${b})` : b == null ? `${k} removed` : `${k} ${a} → ${b}`);
    }
  }
  const oldCode = new Map(oldL.scenes.filter((s) => s.kind === 'code').map((s) => [s.data.symbol, s.data.lines.join('\n')]));
  for (const s of newL.scenes.filter((x) => x.kind === 'code')) {
    if (!oldCode.has(s.data.symbol)) notes.push(`now covers ${s.data.symbol}`);
    else if (oldCode.get(s.data.symbol) !== s.data.lines.join('\n')) notes.push(`${s.data.symbol} changed`);
  }
  const kind = notes.length && notes.every((n) => /→/.test(n)) ? 'parameters' : notes.length ? 'code' : 'context';
  return { kind, text: notes.length ? notes.slice(0, 4).join('; ') : `Files it covers changed: ${listJoin(changed.slice(0, 3).map((p) => posix.basename(p)))}` };
}

export function curriculumPath(root) { return join(loreDir(root), 'curriculum.json'); }
export function loadCurriculum(root) { return readJSON(curriculumPath(root), { direction: {}, lessons: {}, custom: [] }); }
export function saveCurriculum(root, cur) { ensureDir(loreDir(root)); excludeFromGit(root); writeJSON(curriculumPath(root), { ...cur, savedAt: new Date().toISOString() }); }

const LEAD = 0.45;
const TAIL = 0.75;

/**
 * Build or update the course for a repo.
 *
 * The update loop works at scene level. Every scene carries a fingerprint of what it shows (its kind,
 * title and data: code lines, figure parameters, module names). On rebuild, a scene whose fingerprint
 * already exists in the previous version of its lesson keeps its narration and its recorded audio.
 * Only scenes whose content changed are rewritten by the model and re-recorded. Audio is also cached
 * by the exact text and voice, so an identical line is never recorded twice.
 *
 * Emits events through onEvent({ type, ... }) so the TUI and web app can render progress.
 */
export async function build(root, { config = {}, onEvent = () => {}, full = false, curriculum = null } = {}) {
  const prev = full ? null : loadCourse(root);
  const cur = curriculum || loadCurriculum(root);
  const t0 = Date.now();
  onEvent({ type: 'phase', phase: 'analyze' });
  const a = analyze(root, { onProgress: (stage, i, n) => onEvent({ type: 'progress', stage, i, n }) });
  onEvent({ type: 'analyzed', analysis: { name: a.name, totals: a.totals, languages: a.languages.slice(0, 5), modules: a.modules.length, concepts: a.concepts.map((c) => c.title), entries: a.entries.map((e) => e.path) } });

  onEvent({ type: 'phase', phase: 'plan' });
  const planner = new Planner(a, cur);
  const plan = planner.plan();
  if (config.tracks?.length) {
    plan.lessons = plan.lessons.filter((l) => config.tracks.includes(l.track) || l.track === 'custom');
    plan.tracks = plan.tracks.filter((t) => config.tracks.includes(t.id) || t.id === 'custom');
  }
  const prevLessons = new Map((prev?.lessons || []).map((l) => [l.id, l]));
  const prevFiles = new Map((prev ? readJSON(join(loreDir(root), 'index.json'), { files: [] }).files : []).map((f) => [f.path, f.hash]));
  const changedFiles = prev ? a.files.filter((f) => prevFiles.get(f.path) !== f.hash).map((f) => f.path).concat([...prevFiles.keys()].filter((p) => !a.files.some((f) => f.path === p))) : [];

  const dirHash = sha1(JSON.stringify(cur.direction || {})).slice(0, 8);
  const writerChanged = prev && ((prev.config?.model || null) !== (config.model || null) || (prev.config?.direction || '') !== dirHash);
  const now = new Date().toISOString();
  const status = { kept: [], updated: [], added: [], removed: [], scenes: { total: 0, reused: 0, rewritten: 0 }, audio: { recorded: 0, reused: 0 } };
  const lessons = [];
  const work = [];
  for (const l of plan.lessons) {
    status.scenes.total += l.scenes.length;
    const old = prevLessons.get(l.id);
    if (!old) {
      for (const s of l.scenes) s.rev = 1;
      l.revision = 1; l.createdAt = now; l.updatedAt = now; l.status = prev ? 'new' : 'fresh';
      if (prev) l.change = { kind: 'new', text: 'New lesson: this part of the code appeared or grew enough to cover', at: now, commit: a.git?.short || null };
      status.added.push(l.id);
      status.scenes.rewritten += l.scenes.length;
      lessons.push(l);
      work.push({ lesson: l, only: null });
      continue;
    }
    const oldByFp = new Map((old.scenes || []).map((s) => [s.fp, s]));
    const changedIdx = [];
    l.scenes.forEach((s, i) => {
      const o = writerChanged ? null : oldByFp.get(s.fp);
      if (o) { s.narration = o.narration; s.by = o.by; s.dur = o.dur; s.audio = o.audio; s.rev = o.rev || 1; status.scenes.reused++; }
      else { changedIdx.push(i); s.rev = (old.revision || 1) + 1; status.scenes.rewritten++; }
    });
    const nextChanged = (old.next?.id || null) !== (l.next?.id || null);
    const titleChanged = old.title !== l.title;
    if (!changedIdx.length && l.scenes.length === old.scenes.length && old.schema === SCHEMA) {
      lessons.push({ ...old, title: l.title, note: l.note, next: l.next, deps: l.deps, scenes: l.scenes.map((s, i) => ({ ...s, id: old.scenes[i]?.id || s.id })), status: 'current' });
      status.kept.push(l.id);
      continue;
    }
    const changed = depsChanged(old.deps, l.deps);
    l.revision = (old.revision || 1) + 1; l.createdAt = old.createdAt || now; l.updatedAt = now; l.status = 'updated';
    l.change = writerChanged && !changed.length ? { kind: 'regenerated', text: 'Rewritten for new direction or narrator' } : describeChange(old, l, changed);
    l.change.at = now; l.change.commit = a.git?.short || null; l.change.files = changed.slice(0, 12);
    l.change.scenes = { changed: changedIdx.length, total: l.scenes.length };
    if (old.summary && !writerChanged) { l.summary = old.generatedBy !== 'lore-heuristic' ? old.summary : l.summary; l.keyPoints = old.generatedBy !== 'lore-heuristic' ? old.keyPoints : l.keyPoints; if (old.quiz?.some((q) => q.byModel)) l.quiz = [...l.quiz, ...old.quiz.filter((q) => q.byModel)]; l.generatedBy = old.generatedBy; }
    status.updated.push(l.id);
    lessons.push(l);
    work.push({ lesson: l, only: changedIdx, nextChanged, titleChanged });
  }
  for (const id of prevLessons.keys()) if (!plan.lessons.some((l) => l.id === id)) status.removed.push(id);

  const client = makeClient(config);
  if (client && work.length) {
    onEvent({ type: 'phase', phase: 'enrich', total: work.length, model: client.label });
    const project = { name: a.name, description: a.description, languages: a.languages };
    let i = 0;
    for (const w of work) {
      i++;
      onEvent({ type: 'enrich', i, n: work.length, title: w.lesson.title, scenes: w.only ? w.only.length : w.lesson.scenes.length });
      try {
        await enrichLesson(client, w.lesson, project, { only: w.only, direction: cur.direction, hero: plan.hero });
        onEvent({ type: 'enriched', id: w.lesson.id, ok: true });
      } catch (e) {
        onEvent({ type: 'enriched', id: w.lesson.id, ok: false, error: e.message });
      }
    }
  }

  const voice = config.voice && config.voice.engine && config.voice.engine !== 'none' ? config.voice : null;
  const audioDir = join(loreDir(root), 'audio');
  if (voice) {
    const pending = lessons.flatMap((l) => l.scenes.map((s) => ({ l, s })));
    onEvent({ type: 'phase', phase: 'voice', total: pending.length, engine: voice.engine });
    let i = 0;
    const keep = new Set();
    for (const { l, s } of pending) {
      i++;
      try {
        const had = s.audio && s.audio.text === s.narration && s.audio.voice === voiceKey(voice) && existsSync(join(audioDir, s.audio.file));
        if (had) { status.audio.reused++; keep.add(s.audio.file.split('.')[0]); }
        else {
          onEvent({ type: 'voice', i, n: pending.length, title: l.title });
          const rec = await record(audioDir, voice, s.narration);
          s.audio = { file: rec.file, dur: rec.dur, sentences: rec.sentences, text: s.narration, voice: voiceKey(voice) };
          keep.add(rec.file.split('.')[0]);
          if (rec.cached) status.audio.reused++; else status.audio.recorded++;
        }
        const minDur = s.kind === 'figure' ? 12 : s.kind === 'hook' ? 5 : 4;
        s.dur = Math.max(minDur, Math.round((LEAD + s.audio.dur + TAIL) * 100) / 100);
        s.lead = LEAD;
      } catch (e) {
        onEvent({ type: 'voice-error', error: e.message });
        if (/not installed|Cannot find|ENOENT|failed to fetch|fetch failed/i.test(e.message) && i === 1) { onEvent({ type: 'voice-off', reason: e.message }); break; }
      }
    }
    pruneAudio(audioDir, keep);
  } else {
    for (const l of lessons) for (const s of l.scenes) { delete s.audio; delete s.lead; }
  }
  status.titles = Object.fromEntries(lessons.map((l) => [l.id, l.title]));
  for (const l of lessons) {
    l.schema = SCHEMA;
    l.duration = Math.round(l.scenes.reduce((x, s) => x + s.dur, 0));
    l.transcript = l.scenes.map((s) => s.narration).join(' ');
  }

  onEvent({ type: 'phase', phase: 'write' });
  const dir = ensureDir(loreDir(root));
  excludeFromGit(root);
  const history = prev?.history || [];
  const entry = { at: now, commit: a.git?.short || null, subject: a.git?.subject || null, changedFiles: changedFiles.length, files: changedFiles.slice(0, 40), updated: status.updated, added: status.added, removed: status.removed, scenes: status.scenes, audio: status.audio, initial: !prev, model: client?.label || null, ms: Date.now() - t0 };
  if (!prev || status.updated.length || status.added.length || status.removed.length) history.unshift(entry);

  const course = {
    schema: SCHEMA,
    id: prev?.id || projectId(root),
    root,
    name: a.name,
    description: a.description,
    createdAt: prev?.createdAt || now,
    updatedAt: now,
    config: { provider: config.provider || 'none', model: config.model || null, base: config.base || null, name: config.name || null, tracks: config.tracks || null, voice: voice || null, direction: dirHash },
    story: { hero: plan.hero, question: plan.question, archetype: plan.archetype },
    curriculum: { direction: cur.direction || {}, custom: cur.custom || [], approvedAt: cur.savedAt || null },
    analysis: strip(a),
    tracks: plan.tracks,
    lessons,
    history: history.slice(0, 50),
  };
  writeJSON(join(dir, 'course.json'), course);
  writeJSON(join(dir, 'index.json'), { files: a.files });
  writeFileSync(join(dir, 'README.md'), `# Lore course for ${a.name}\n\nGenerated locally by lore. Open it with \`lore serve\` from this repo.\nThis folder is excluded from git via .git/info/exclude.\ncurriculum.json holds your review choices; audio/ holds recorded voice-over.\n`);
  register(course);
  onEvent({ type: 'done', course, status, ms: Date.now() - t0 });
  return { course, status };
}

const voiceKey = (v) => `${v.engine}:${v.voice || ''}:${v.rate || 1}:4`; // bump the last part when recording format changes

export function installHook(root, loreBin) {
  const hooks = join(root, '.git', 'hooks');
  if (!existsSync(join(root, '.git'))) throw new Error('Not a git repository, so there is nowhere to install a hook.');
  ensureDir(hooks);
  const script = `#!/bin/sh\n# lore: refresh onboarding lessons after each commit (runs in the background)\n( "${process.execPath}" "${loreBin}" update --quiet >/dev/null 2>&1 & )\n`;
  for (const name of ['post-commit', 'post-merge']) {
    const p = join(hooks, name);
    let cur = existsSync(p) ? readFileSync(p, 'utf8') : '';
    if (cur.includes('# lore:')) continue;
    cur = cur ? `${cur.trimEnd()}\n${script.split('\n').slice(1).join('\n')}` : script;
    writeFileSync(p, cur, { mode: 0o755 });
  }
}
