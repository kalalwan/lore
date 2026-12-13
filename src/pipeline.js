import { join, posix } from 'node:path';
import { existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { analyze } from './analyze.js';
import { projectModel, impacts } from './visual.js';
import { Planner } from './plan.js';
import { enrichLesson, enrichStory } from './enrich.js';
import { record, recordDialogue, pruneAudio, stopVoiceWorker, voiceParallel, setPronunciations } from './voice.js';
import { makeBible, tellStories, voiceFor } from './teach/story.js';
import { reviewTelling } from './teach/critic.js';
import { imagineMachine, machineKey } from './teach/imagine.js';
import { makeWorld, worldBrief } from './teach/world.js';
import { writeBeats, orderByNeeds, needsProof, writeProof } from './teach/beats.js';
import { tableRead } from './teach/craft.js';

// Story mode is paused: lessons are explainer-only. LORE_STORIES=1 brings the story telling back.
export const storiesOn = () => process.env.LORE_STORIES === '1';
import { CONCEPTS } from './concepts.js';
import { fingerprint } from './plan.js';
import { wordsDuration } from './util.js';
import { makeClient } from './llm.js';
import { ensureDir, readJSON, writeJSON, projectId, REGISTRY, LORE_HOME, listJoin, sha1 } from './util.js';


export const SCHEMA = 5;
// Bump when the teaching engine changes how lessons are built, so courses are rebuilt with a clear note.
export const ENGINE = 4;

export function loreDir(root) { return join(root, '.lore'); }
export function coursePath(root) { return join(loreDir(root), 'course.json'); }
export function loadCourse(root) { return readJSON(coursePath(root)); }

export function excludeFromGit(root) {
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
  const examples = l => l.scenes.map(s => s.source || (s.kind === 'code' && s.data)).filter(d => d?.symbol);
  const oldCode = new Map(examples(oldL).map(d => [d.symbol, d.lines.join('\n')]));
  for (const d of examples(newL)) {
    if (!oldCode.has(d.symbol)) notes.push(`now covers ${d.symbol}`);
    else if (oldCode.get(d.symbol) !== d.lines.join('\n')) notes.push(`${d.symbol} changed`);
  }
  const oldM = oldL.scenes.find((s) => s.kind === 'machine'), newM = newL.scenes.find((s) => s.kind === 'machine');
  if (newM && (!oldM || JSON.stringify(oldM.data) !== JSON.stringify(newM.data))) notes.push(oldM ? `the ${newM.data.machine.object.toLowerCase()} was redrawn` : `now drawn as ${newM.data.machine.object.toLowerCase()}`);
  const kind = notes.length && notes.every((n) => /→/.test(n)) ? 'parameters' : notes.length ? 'code' : 'context';
  const files = changed.slice(0, 3).map((p) => posix.basename(p));
  return { kind, text: notes.length ? notes.slice(0, 4).join('; ') : files.length ? `Files it covers changed: ${listJoin(files)}` : 'Rebuilt with the latest lore' };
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
  const STORIES = storiesOn();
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
  // Imagine a machine for each lesson that explains a mechanism: decide what real object shows the idea,
  // design it, have the critic check it, then it replaces the lesson's diagram. Designs are kept in
  // .lore/machines.json, so they are imagined once and a team can edit them by hand.
  // The world comes first: every lesson happens at a set in one place, and machines are built for their set.
  const worldPath = join(loreDir(root), 'world.json');
  const world = makeWorld(a, plan, plan.lessons, { prev: readJSON(worldPath) });
  onEvent({ type: 'phase', phase: 'imagine' });
  const machinesPath = join(loreDir(root), 'machines.json');
  const machines = readJSON(machinesPath, {});
  const imaginer = makeClient(config);
  for (const l of plan.lessons) {
    let at = l.scenes.findIndex((x) => x.kind === 'figure');
    if (at < 0 && l.kind === 'topic') at = l.scenes.findIndex((x) => x.kind === 'journey');
    if (at < 0) continue;
    const brief = worldBrief(world, l.id);
    const key = machineKey(l, a, brief);
    let got = machines[l.id]?.key === key ? machines[l.id] : null;
    if (!got) {
      try { const r = await imagineMachine(l, { a, client: imaginer, onEvent, world: brief }); if (r) got = { key, ...r }; }
      catch (e) { onEvent({ type: 'imagine-error', id: l.id, error: e.message }); }
    }
    if (!got?.design) continue;
    machines[l.id] = got;
    const sc = l.scenes[at];
    sc.kind = 'machine';
    sc.move = 'mechanism';
    sc.title = String(got.design.title || sc.title).split(' · ')[0];
    sc.data = { machine: got.design };
    if (got.design.narration) sc.narration = got.design.narration;
    sc.dur = Math.max(16, wordsDuration(sc.narration));
    sc.fp = fingerprint(sc);
    l.machine = { object: got.design.object, title: got.design.title, by: got.by, mapping: got.design.mapping, moves: got.design.moves };
    world.sets[l.id].machine = got.design.object;
  }
  // The beat sheet: every lesson's idea, crisis, set, machine and proof in one row, checked for agreement.
  // The critic's fixes (a check that tests the idea instead of trivia) land before scenes are compared,
  // so an unchanged lesson stays unchanged.
  onEvent({ type: 'phase', phase: 'beats' });
  orderByNeeds(plan, CONCEPTS);
  let sheet = writeBeats(plan.lessons, { world, concepts: CONCEPTS, proofs: machines.__proofs || {} });
  // A check that tests trivia and has no written proof: a connected model writes one, once, and it is kept.
  const missing = imaginer ? needsProof(sheet, plan.lessons).filter((b) => !b.id.startsWith('guided-') && !machines.__proofs?.[b.id]) : [];
  if (missing.length) {
    machines.__proofs = machines.__proofs || {};
    for (const b of missing) {
      onEvent({ type: 'imagine', title: b.title, stage: 'proof' });
      try { const p = await writeProof(imaginer, b, plan.lessons.find((l) => l.id === b.id)); if (p) machines.__proofs[b.id] = p; } catch (e) { onEvent({ type: 'imagine-error', id: b.id, error: e.message }); }
    }
    sheet = writeBeats(plan.lessons, { world, concepts: CONCEPTS, proofs: machines.__proofs });
  }
  onEvent({ type: 'beats', rows: sheet.length, fixed: sheet.filter((b) => b.fixes.length).length, ok: sheet.filter((b) => b.ok).length });
  const prevLessons = new Map((prev?.lessons || []).map((l) => [l.id, l]));
  const prevFiles = new Map((prev ? readJSON(join(loreDir(root), 'index.json'), { files: [] }).files : []).map((f) => [f.path, f.hash]));
  const changedFiles = prev ? a.files.filter((f) => prevFiles.get(f.path) !== f.hash).map((f) => f.path).concat([...prevFiles.keys()].filter((p) => !a.files.some((f) => f.path === p))) : [];

  const dirHash = sha1(JSON.stringify(cur.direction || {})).slice(0, 8);
  // Compare against the writer that actually wrote the lessons (course.writer), not the setting, which the
  // web app may have just changed.
  const wroteWith = prev ? (prev.writer ? prev.writer.model : prev.config?.model) || null : null;
  const writerChanged = prev && (wroteWith !== (config.model || null) || (prev.config?.direction || '') !== dirHash);
  const engineChanged = prev && (prev.engine || 1) !== ENGINE;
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
      if (!l.id.startsWith('guided-')) work.push({ lesson: l, only: null });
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
      lessons.push({ ...old, title: l.title, note: l.note, next: l.next, deps: l.deps, keyPoints: old.generatedBy && old.generatedBy !== 'lore-heuristic' ? old.keyPoints : l.keyPoints, quiz: [...l.quiz, ...(old.quiz || []).filter((q) => q.byModel)], beat: l.beat, needs: l.needs, machine: l.machine, scenes: l.scenes.map((s, i) => ({ ...s, id: old.scenes[i]?.id || s.id })), status: 'current' });
      status.kept.push(l.id);
      continue;
    }
    const changed = depsChanged(old.deps, l.deps);
    l.revision = (old.revision || 1) + 1; l.createdAt = old.createdAt || now; l.updatedAt = now; l.status = 'updated';
    l.change = engineChanged && !changed.length ? { kind: 'regenerated', text: 'Rebuilt by the new teaching engine: a visual explanation and optional source material' } : writerChanged && !changed.length ? { kind: 'regenerated', text: 'Rewritten for new direction or narrator' } : describeChange(old, l, changed);
    l.change.at = now; l.change.commit = a.git?.short || null; l.change.files = changed.slice(0, 12);
    l.change.scenes = { changed: changedIdx.length, total: l.scenes.length };
    if (old.summary && !writerChanged) { l.summary = old.generatedBy !== 'lore-heuristic' ? old.summary : l.summary; l.keyPoints = old.generatedBy !== 'lore-heuristic' ? old.keyPoints : l.keyPoints; if (old.quiz?.some((q) => q.byModel)) l.quiz = [...l.quiz, ...old.quiz.filter((q) => q.byModel)]; l.generatedBy = old.generatedBy; }
    status.updated.push(l.id);
    lessons.push(l);
    if (!l.id.startsWith('guided-')) work.push({ lesson: l, only: changedIdx, nextChanged, titleChanged });
  }
  for (const id of prevLessons.keys()) if (!plan.lessons.some((l) => l.id === id)) status.removed.push(id);

  const client = makeClient(config);
  // A wrong or missing key fails every lesson the same way: stop at the first one and keep the built-in narration.
  const fatal = (e) => e.status === 401 || e.status === 403 || /No .* key found|didn't accept|insufficient_quota|credit balance/i.test(e.message);
  let stopped = false;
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
        status.enrichErrors = (status.enrichErrors || 0) + 1;
        onEvent({ type: 'enriched', id: w.lesson.id, ok: false, error: e.message });
        if (fatal(e)) { onEvent({ type: 'enrich-stopped', error: e.message }); stopped = true; break; }
      }
    }
  }

  // Story telling: the same moves as a short audio drama. The bible keeps cast and season stable.
  if (STORIES) onEvent({ type: 'phase', phase: 'story' });
  // Courses made before lore narrated only with the studio voice may name another engine: they move to it.
  const voice = config.voice && config.voice.engine && config.voice.engine !== 'none' ? (config.voice.engine === 'kokoro' ? config.voice : { engine: 'kokoro', voice: 'af_heart' }) : null;
  const biblePath = join(loreDir(root), 'story.json');
  const bible = makeBible(a, plan, { audience: cur.direction?.audience, narratorVoice: voice?.engine === 'kokoro' ? voice.voice : null, prev: readJSON(biblePath) });
  if (STORIES) tellStories(lessons, { a, plan, bible, world });
  else for (const l of lessons) delete l.story;
  if (STORIES) for (const l of lessons) {
    const old = prevLessons.get(l.id);
    const byModel = new Map((old?.story?.scenes || []).filter((s) => s.by).map((s) => [s.fp, s]));
    for (const s of l.story.scenes) { const o = byModel.get(s.fp); if (o) { s.lines = o.lines; s.narration = o.narration; s.by = o.by; } }
  }
  if (STORIES && client && !stopped) {
    const todo = lessons.map((l) => ({ l, only: l.story.scenes.map((s, i) => (s.by ? -1 : i)).filter((i) => i >= 0) })).filter((w) => w.only.length);
    let i = 0;
    for (const w of todo) {
      onEvent({ type: 'enrich', i: ++i, n: todo.length, title: `${w.l.title} (story)`, scenes: w.only.length });
      try { await enrichStory(client, w.l, bible, { only: w.only, season: lessons.filter((x) => x !== w.l) }); } catch (e) { status.enrichErrors = (status.enrichErrors || 0) + 1; onEvent({ type: 'enriched', id: w.l.id, ok: false, error: e.message }); if (fatal(e)) break; }
    }
  }

  // The table read: every line of the season against the writers' guide (src/teach/craft.js).
  const read = STORIES ? tableRead(lessons) : [];
  if (STORIES) for (const l of lessons) {
    const mine = read.filter((n) => n.lesson === l.id);
    l.story.tableRead = { lines: l.story.scenes.reduce((x, s) => x + s.lines.length, 0), notes: mine.slice(0, 12).map((n) => ({ scene: n.scene, rule: n.rule, note: n.note, text: l.story.scenes[n.scene]?.lines[n.line]?.text || '' })), total: mine.length };
  }
  if (STORIES) onEvent({ type: 'table-read', lines: lessons.reduce((x, l) => x + l.story.tableRead.lines, 0), notes: read.length });

  const audioDir = join(loreDir(root), 'audio');
  if (voice) {
    setPronunciations(bible.pronounce);
    const castVoices = Object.fromEntries(Object.values(bible.cast).map((p) => [p.id, voiceFor(p, voice)]));
    const castKey = `${voiceKey(voice)}:${sha1(JSON.stringify(castVoices)).slice(0, 6)}`;
    const pending = lessons.flatMap((l) => [...l.scenes.map((s) => ({ l, s })), ...(l.story?.scenes || []).map((s) => ({ l, s, story: true }))]);
    onEvent({ type: 'phase', phase: 'voice', total: pending.length, engine: voice.engine });
    let i = 0, stop = false, failed;
    const keep = new Set();
    const one = async ({ l, s, story }) => {
      const n = ++i;
      try {
        const vk = story ? castKey : voiceKey(voice);
        const had = s.audio && s.audio.text === s.narration && s.audio.voice === vk && existsSync(join(audioDir, s.audio.file));
        if (had) { status.audio.reused++; keep.add(s.audio.file.split('.')[0]); }
        else {
          onEvent({ type: 'voice', i: n, n: pending.length, title: story ? `${l.title} (story)` : l.title });
          const rec = story ? await recordDialogue(audioDir, voice, s.lines, castVoices) : await record(audioDir, voice, s.narration);
          s.audio = { file: rec.file, dur: rec.dur, sentences: rec.sentences, text: s.narration, voice: vk };
          keep.add(rec.file.split('.')[0]);
          if (rec.cached) status.audio.reused++; else status.audio.recorded++;
        }
        const minDur = s.kind === 'motion' ? s.data.seconds : s.kind === 'figure' ? 12 : s.kind === 'hook' ? 5 : 4;
        s.dur = Math.max(minDur, Math.round((LEAD + s.audio.dur + TAIL + (s.pause || 0)) * 100) / 100);
        s.lead = LEAD;
      } catch (e) {
        onEvent({ type: 'voice-error', error: e.message });
        failed ??= e;
        stop = true;
      }
    };
    // Scenes are recorded side by side when the engine allows it (the studio voice runs one process per core).
    const queue = [...pending];
    const lanes = voiceParallel(voice);
    if (queue.length) await one(queue.shift()); // the first alone, so a missing engine stops the run early
    await Promise.all(Array.from({ length: lanes }, async () => { while (!stop && queue.length) await one(queue.shift()); }));
    stopVoiceWorker();
    if (failed) throw new Error('Narration failed. The course was not replaced. '+failed.message);
    pruneAudio(audioDir, keep);
  } else {
    for (const l of lessons) for (const s of [...l.scenes, ...(l.story?.scenes || [])]) { delete s.audio; delete s.lead; }
  }
  // Review both tellings now that durations are final: rules, the simulated classroom, and the fixes made.
  const rctx = { a, arch: plan.archetype, audience: cur.direction?.audience };
  for (const l of lessons) {
    const expl = l.generatedBy === 'lore-heuristic' && l.review?.explainer?.fixes ? { ...reviewTelling(l.scenes, rctx, { hasQuiz: !!l.quiz?.length }), fixes: l.review.explainer.fixes } : reviewTelling(l.scenes, rctx, { hasQuiz: !!l.quiz?.length });
    const total = l.scenes.reduce((x, s) => x + s.dur, 0);
    l.review = { explainer: expl };
    if (!l.story) continue;
    l.review.story = reviewTelling(l.story.scenes, rctx, { style: 'story', hasQuiz: !!l.quiz?.length, explainerTotal: total });
    l.story.duration = Math.round(l.story.scenes.reduce((x, s) => x + s.dur, 0));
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

  writeJSON(biblePath, bible);
  writeJSON(machinesPath, machines);
  writeJSON(worldPath, world);
  const course = {
    schema: SCHEMA,
    engine: ENGINE,
    writer: { provider: config.provider || 'none', model: config.model || null },
    style: STORIES && cur.style === 'story' ? 'story' : 'explainer',
    ...(STORIES ? { storyBible: { cast: bible.cast, season: bible.season } } : {}),
    world,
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
    lab: { ...projectModel(a), impacts: impacts(a), directed: planner.directed },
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
