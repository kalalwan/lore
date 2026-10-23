import { join, posix } from 'node:path';
import { existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { analyze } from './analyze.js';
import { Planner } from './plan.js';
import { enrichLesson } from './enrich.js';
import { makeClient } from './llm.js';
import { ensureDir, readJSON, writeJSON, projectId, REGISTRY, LORE_HOME, listJoin, sha1 } from './util.js';

const fingerprint = (l) => sha1(JSON.stringify(l.scenes.map((s) => [s.kind, s.title, s.data])));

export const SCHEMA = 3;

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

/**
 * Build or update the course for a repo.
 * Emits events through onEvent({ type, ... }) so the TUI can render progress.
 */
export async function build(root, { config = {}, onEvent = () => {}, full = false } = {}) {
  const prev = full ? null : loadCourse(root);
  const t0 = Date.now();
  onEvent({ type: 'phase', phase: 'analyze' });
  const a = analyze(root, { onProgress: (stage, i, n) => onEvent({ type: 'progress', stage, i, n }) });
  onEvent({ type: 'analyzed', analysis: { name: a.name, totals: a.totals, languages: a.languages.slice(0, 5), modules: a.modules.length, concepts: a.concepts.map((c) => c.title), entries: a.entries.map((e) => e.path) } });

  onEvent({ type: 'phase', phase: 'plan' });
  const planner = new Planner(a);
  const plan = planner.plan();
  if (config.tracks?.length) {
    plan.lessons = plan.lessons.filter((l) => config.tracks.includes(l.track));
    plan.tracks = plan.tracks.filter((t) => config.tracks.includes(t.id));
  }
  const prevLessons = new Map((prev?.lessons || []).map((l) => [l.id, l]));
  const prevFiles = new Map((prev ? readJSON(join(loreDir(root), 'index.json'), { files: [] }).files : []).map((f) => [f.path, f.hash]));
  const changedFiles = prev ? a.files.filter((f) => prevFiles.get(f.path) !== f.hash).map((f) => f.path).concat([...prevFiles.keys()].filter((p) => !a.files.some((f) => f.path === p))) : [];

  const now = new Date().toISOString();
  const status = { kept: [], updated: [], added: [], removed: [] };
  const lessons = [];
  const toEnrich = [];
  const providerChanged = prev && (prev.config?.model || null) !== (config.model || null);
  for (const l of plan.lessons) {
    l.fingerprint = fingerprint(l);
    const old = prevLessons.get(l.id);
    if (!old) {
      l.revision = 1; l.createdAt = now; l.updatedAt = now; l.status = prev ? 'new' : 'fresh';
      if (prev) l.change = { kind: 'new', text: 'New lesson: this part of the code appeared or grew enough to cover' };
      status.added.push(l.id);
      lessons.push(l); toEnrich.push(l);
      continue;
    }
    const changed = depsChanged(old.deps, l.deps);
    const structural = JSON.stringify(old.scenes.map((s) => [s.kind, s.data?.symbol || s.title])) !== JSON.stringify(l.scenes.map((s) => [s.kind, s.data?.symbol || s.title]));
    const sameContent = old.fingerprint && old.fingerprint === l.fingerprint;
    if ((changed.length && !sameContent) || structural || old.schema !== SCHEMA || (providerChanged && config.model)) {
      l.revision = (old.revision || 1) + 1; l.createdAt = old.createdAt || now; l.updatedAt = now; l.status = 'updated';
      l.change = changed.length || structural ? describeChange(old, l, changed) : { kind: 'regenerated', text: 'Regenerated with a different model' };
      l.change.at = now; l.change.commit = a.git?.short || null; l.change.files = changed.slice(0, 12);
      status.updated.push(l.id);
      lessons.push(l); toEnrich.push(l);
    } else {
      lessons.push({ ...old, deps: l.deps, status: 'current' });
      status.kept.push(l.id);
    }
  }
  for (const id of prevLessons.keys()) if (!plan.lessons.some((l) => l.id === id)) status.removed.push(id);

  const client = makeClient(config);
  if (client && toEnrich.length) {
    onEvent({ type: 'phase', phase: 'enrich', total: toEnrich.length, model: client.label });
    const project = { name: a.name, description: a.description, languages: a.languages };
    let i = 0;
    for (const l of toEnrich) {
      i++;
      onEvent({ type: 'enrich', i, n: toEnrich.length, title: l.title });
      try {
        await enrichLesson(client, l, project);
        onEvent({ type: 'enriched', id: l.id, ok: true });
      } catch (e) {
        onEvent({ type: 'enriched', id: l.id, ok: false, error: e.message });
      }
    }
  }

  for (const l of lessons) l.schema = SCHEMA;
  onEvent({ type: 'phase', phase: 'write' });
  const dir = ensureDir(loreDir(root));
  excludeFromGit(root);
  const history = prev?.history || [];
  const entry = { at: now, commit: a.git?.short || null, subject: a.git?.subject || null, changedFiles: changedFiles.length, files: changedFiles.slice(0, 40), updated: status.updated, added: status.added, removed: status.removed, initial: !prev, model: client?.label || null, ms: Date.now() - t0 };
  if (!prev || status.updated.length || status.added.length || status.removed.length) history.unshift(entry);

  const course = {
    schema: SCHEMA,
    id: prev?.id || projectId(root),
    root,
    name: a.name,
    description: a.description,
    createdAt: prev?.createdAt || now,
    updatedAt: now,
    config: { provider: config.provider || 'none', model: config.model || null, base: config.base || null, name: config.name || null, tracks: config.tracks || null },
    analysis: strip(a),
    tracks: plan.tracks,
    lessons,
    history: history.slice(0, 50),
  };
  writeJSON(join(dir, 'course.json'), course);
  writeJSON(join(dir, 'index.json'), { files: a.files });
  writeFileSync(join(dir, 'README.md'), `# Lore course for ${a.name}\n\nGenerated locally by lore. Open it with \`lore serve\` from this repo.\nThis folder is excluded from git via .git/info/exclude.\n`);
  register(course);
  onEvent({ type: 'done', course, status, ms: Date.now() - t0 });
  return { course, status };
}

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
