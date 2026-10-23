#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { resolve, basename, join, dirname } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { c, plural, listJoin, readJSON, writeJSON, ensureDir, LORE_HOME } from '../src/util.js';
import * as ui from '../src/tui.js';
import { analyze } from '../src/analyze.js';
import { Planner } from '../src/plan.js';
import { build, loadCourse, installHook, registry } from '../src/pipeline.js';
import { detectProviders } from '../src/llm.js';
import { startServer } from '../src/server.js';

const SELF = realpathSync(fileURLToPath(import.meta.url));
const PREFS = join(LORE_HOME, 'prefs.json');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const VALUED = new Set(['--model', '--port', '--dir']);
const cmd = args.find((a, i) => !a.startsWith('-') && !VALUED.has(args[i - 1])) || '';

function repoRoot(dir) {
  try { return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return dir; }
}

function openBrowser(url) {
  if (flag('no-open') || process.env.LORE_NO_OPEN) return;
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const a = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try { spawn(opener, a, { stdio: 'ignore', detached: true }).unref(); } catch {}
}

function help() {
  console.log(`${ui.logo()}

  ${c.bold('Usage')}  run ${c.yellow('lore')} inside any repository

    ${c.yellow('lore')}                    guided flow: analyze, generate lessons, open the course
    ${c.yellow('lore build')}              generate the course without questions
    ${c.yellow('lore update')}             refresh only the lessons whose code changed
    ${c.yellow('lore serve')}              open the web app for every course on this machine
    ${c.yellow('lore hook')}               keep lessons fresh after every commit (git hook)
    ${c.yellow('lore list')}               show courses on this machine

  ${c.bold('Options')}
    --model <name>    local model to write narration (Ollama, LM Studio, llama.cpp)
    --no-model        use the built-in writer only
    --port <n>        web app port (default 4317)
    --no-open         don't open the browser
    --dir <path>      repo to use instead of the current directory
`);
}

async function chooseModel(providers, prefs, interactive) {
  const forced = opt('model');
  if (flag('no-model')) return { provider: 'none' };
  const all = providers.flatMap((p) => p.models.map((m) => ({ provider: p.id, base: p.base, name: p.name, model: m })));
  if (forced) {
    const hit = all.find((x) => x.model === forced || x.model.startsWith(forced));
    if (hit) return hit;
    ui.warn(`Model "${forced}" isn't available locally. Using the built-in writer.`);
    return { provider: 'none' };
  }
  if (!interactive) {
    const last = prefs.model && all.find((x) => x.model === prefs.model);
    return last || { provider: 'none' };
  }
  if (!all.length) {
    ui.warn(`No local model found, so narration will use the built-in writer.\n${ui.S.bar}  ${c.gray('For richer narration and a Q&A that answers in sentences: install Ollama, run')}\n${ui.S.bar}  ${c.gray('`ollama pull qwen2.5-coder:7b`, then run lore again.')}`);
    return { provider: 'none' };
  }
  const opts = [
    ...all.slice(0, 7).map((x, i) => ({ value: x, label: `${x.model}`, hint: `${x.name}${i === 0 ? ' · recommended' : ''}` })),
    { value: { provider: 'none' }, label: 'Built-in writer', hint: 'no model, fastest, plainer narration' },
  ];
  const lastIdx = prefs.model ? opts.findIndex((o) => o.value.model === prefs.model) : -1;
  return ui.select('Who should write the narration?', opts, { initial: lastIdx >= 0 ? lastIdx : 0 });
}

function generateUI() {
  let sp = null;
  let enrichSp = null;
  const fails = [];
  return {
    onEvent(e) {
      if (e.type === 'phase' && e.phase === 'analyze') sp = ui.spinner('Reading the code');
      else if (e.type === 'progress' && sp) sp.sub(`${e.stage === 'scan' ? 'scanning' : e.stage === 'parse' ? 'parsing' : 'finding mechanisms'} ${e.i.toLocaleString()} / ${e.n.toLocaleString()}`);
      else if (e.type === 'analyzed') { sp.sub(''); sp.stop(`Read ${plural(e.analysis.totals.files, 'file')} · ${e.analysis.totals.loc.toLocaleString()} lines · ${plural(e.analysis.totals.symbols, 'symbol')}`); }
      else if (e.type === 'phase' && e.phase === 'plan') sp = ui.spinner('Planning lessons');
      else if (e.type === 'phase' && e.phase === 'enrich') { sp?.stop('Lessons planned'); sp = null; enrichSp = ui.spinner(`Writing narration with ${e.model}`); }
      else if (e.type === 'enrich') { enrichSp.update(`Writing narration with a local model  ${ui.progressBar(e.i - 1, e.n)}`); enrichSp.sub(e.title); }
      else if (e.type === 'enriched' && !e.ok) fails.push(e.id);
      else if (e.type === 'phase' && e.phase === 'write') {
        if (enrichSp) { enrichSp.sub(''); enrichSp.stop(fails.length ? `Narration written (${fails.length} kept the built-in draft)` : 'Narration written'); enrichSp = null; }
        if (sp) { sp.stop('Lessons planned'); sp = null; }
        sp = ui.spinner('Saving the course');
      } else if (e.type === 'done') sp?.stop('Saved to .lore/ (ignored by git)');
    },
  };
}

function statusLines(status) {
  const out = [];
  if (status.added.length) out.push(`${c.green('+')} ${plural(status.added.length, 'new lesson')}`);
  if (status.updated.length) out.push(`${c.yellow('↻')} ${plural(status.updated.length, 'lesson')} updated: ${c.gray(listJoin(status.updated.slice(0, 4)))}${status.updated.length > 4 ? c.gray('…') : ''}`);
  if (status.removed.length) out.push(`${c.red('−')} ${plural(status.removed.length, 'lesson')} retired`);
  if (!out.length) out.push(`Everything is current (${plural(status.kept.length, 'lesson')} unchanged)`);
  return out;
}

async function serveAndWait(root, interactive) {
  const port = Number(opt('port', 4317));
  const { url } = await startServer({ port });
  const course = root ? loadCourse(root) : null;
  const target = course ? `${url}/#/p/${course.id}` : url;
  ui.line(`${c.bold('Course is live')}  ${c.yellow(c.under(target))}`);
  ui.line(c.gray('Lessons refresh from the web app or with `lore update`. Press q or ctrl+c to stop.'));
  ui.blank();
  openBrowser(target);
  if (interactive && ui.isTTY) {
    const readline = await import('node:readline');
    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', (s, k) => {
      if (s === 'q' || (k?.ctrl && k.name === 'c')) { ui.outro('Stopped. Run `lore` again any time.'); process.exit(0); }
      if (s === 'o') openBrowser(target);
    });
  }
  return new Promise(() => {});
}

async function guided(root) {
  const prefs = readJSON(PREFS, {});
  console.log(ui.logo());
  ui.intro(`${c.bold(basename(root))} ${c.gray(root)}`);
  const existing = loadCourse(root);
  if (existing) {
    const head = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } })();
    const behind = head && existing.analysis.git?.short && head !== existing.analysis.git.short;
    ui.line(`${plural(existing.lessons.length, 'lesson')} across ${plural(existing.tracks.length, 'track')}, last updated ${new Date(existing.updatedAt).toLocaleString()}${existing.config?.model ? ` with ${existing.config.model}` : ''}.`);
    if (behind) ui.line(c.yellow(`The repo moved from ${existing.analysis.git.short} to ${head} since then.`));
    ui.blank();
    const action = await ui.select('What next?', [
      { value: 'open', label: 'Open the course', hint: 'in your browser' },
      { value: 'update', label: behind ? 'Update lessons for the new commits' : 'Check for changes and update lessons', hint: 'only what changed is rebuilt' },
      { value: 'model', label: 'Switch the narration model', hint: 'rewrites every lesson' },
      { value: 'rebuild', label: 'Rebuild from scratch' },
      { value: 'hook', label: 'Keep lessons fresh after every commit', hint: 'installs a git hook' },
      { value: 'quit', label: 'Quit' },
    ], { initial: behind ? 1 : 0 });
    if (action === 'quit') return ui.outro('Bye.');
    if (action === 'hook') { try { installHook(root, SELF); ui.note('Hook installed', ['After each commit or merge, lore updates affected lessons in the background.']); } catch (e) { ui.warn(e.message); } return ui.outro('Done.'); }
    if (action === 'update' || action === 'rebuild' || action === 'model') {
      let config = existing.config;
      if (action === 'model') {
        const sp = ui.spinner('Looking for local models');
        const providers = await detectProviders();
        sp.stop(providers.length ? `Found ${listJoin(providers.map((p) => p.name))}` : 'No local model server is running');
        config = { ...(await chooseModel(providers, prefs, true)), tracks: existing.config?.tracks };
        writeJSON(PREFS, { ...prefs, model: config.model || null });
      }
      const g = generateUI();
      const { status } = await build(root, { config, full: action === 'rebuild', onEvent: g.onEvent });
      ui.note('Course updated', statusLines(status));
    }
    return serveAndWait(root, true);
  }

  const sp = ui.spinner('Taking a first look');
  const a = analyze(root, { onProgress: (stage, i, n) => sp.sub(`${stage} ${i.toLocaleString()} / ${n.toLocaleString()}`) });
  sp.sub('');
  sp.stop(`${c.bold(a.name)}${a.description ? c.gray(` — ${a.description.slice(0, 70)}${a.description.length > 70 ? '…' : ''}`) : ''}`);
  if (!a.totals.codeFiles) { ui.warn('No source code found here. Run lore inside a repository.'); return ui.outro('Nothing to do.'); }
  ui.note(`${a.totals.loc.toLocaleString()} lines of code in ${plural(a.totals.codeFiles, 'file')}`, ui.langBars(a.languages.slice(0, 4)));
  const plan = new Planner(a).plan();
  const byTrack = (id) => plan.lessons.filter((l) => l.track === id);
  const mins = (ls) => Math.max(1, Math.round(ls.reduce((x, l) => x + l.duration, 0) / 60));
  ui.note('Here is the course I can make', plan.tracks.map((t) => `${c.bold(t.title)} ${c.gray(`${plural(byTrack(t.id).length, 'lesson')}, ~${mins(byTrack(t.id))} min`)}  ${c.gray(listJoin(byTrack(t.id).slice(0, 4).map((l) => l.title)))}${byTrack(t.id).length > 4 ? c.gray('…') : ''}`));
  const tracks = await ui.multiselect('Which tracks should I generate?', plan.tracks.map((t) => ({ value: t.id, label: t.title, hint: t.description })));

  const sp2 = ui.spinner('Looking for local models');
  const providers = await detectProviders();
  sp2.stop(providers.length ? `Found ${listJoin(providers.map((p) => `${p.name} (${plural(p.models.length, 'model')})`))}` : 'No local model server is running');
  const model = await chooseModel(providers, prefs, true);
  writeJSON(ensureDir(LORE_HOME) && PREFS, { ...prefs, model: model.model || null });

  const g = generateUI();
  const { course } = await build(root, { config: { ...model, tracks }, full: true, onEvent: g.onEvent });
  ui.note(`Your course is ready: ${plural(course.lessons.length, 'lesson')}, ~${mins(course.lessons)} minutes`, course.tracks.map((t) => `${c.bold(t.title)}  ${c.gray(course.lessons.filter((l) => l.track === t.id).map((l) => l.title).join(' · '))}`));
  if (existsSync(join(root, '.git'))) {
    const hook = await ui.confirm('Keep lessons fresh after every commit? (adds a git hook)', { initial: true });
    if (hook) { try { installHook(root, SELF); ui.line(c.gray('Hook installed in .git/hooks: post-commit, post-merge')); ui.blank(); } catch (e) { ui.warn(e.message); } }
  }
  return serveAndWait(root, true);
}

async function main() {
  const root = repoRoot(resolve(opt('dir', process.cwd())));
  if (flag('help') || flag('h') || cmd === 'help') return help();
  if (flag('version') || flag('v')) return console.log('lore 0.1.0');
  const prefs = readJSON(PREFS, {});

  if (cmd === 'list') {
    const r = registry().projects;
    if (!r.length) return console.log('No courses yet. Run `lore` inside a repository.');
    for (const p of r) console.log(`${c.bold(p.name.padEnd(28))} ${c.gray(p.root)}  ${c.gray(new Date(p.updatedAt).toLocaleString())}`);
    return;
  }
  if (cmd === 'serve') { ui.intro(c.bold('lore')); return serveAndWait(existsSync(join(root, '.lore', 'course.json')) ? root : null, true); }
  if (cmd === 'hook') { installHook(root, SELF); return console.log('Installed post-commit and post-merge hooks. Lessons will refresh after each commit.'); }
  if (cmd === 'build' || cmd === 'update') {
    const quiet = flag('quiet');
    const existing = loadCourse(root);
    let config = existing?.config;
    if (!config || opt('model') || flag('no-model') || cmd === 'build') {
      const providers = opt('model') || (!flag('no-model') && prefs.model) ? await detectProviders() : [];
      config = { ...(await chooseModel(providers, prefs, false)), tracks: existing?.config?.tracks };
    }
    if (!quiet) ui.intro(`${c.bold(basename(root))} ${c.gray(root)}`);
    const g = quiet ? { onEvent() {} } : generateUI();
    const { status, course } = await build(root, { config, full: cmd === 'build' && flag('full'), onEvent: g.onEvent });
    if (!quiet) { ui.note(cmd === 'build' && !existing ? `Course ready: ${plural(course.lessons.length, 'lesson')}` : 'Course updated', statusLines(status)); ui.outro(`Open it with ${c.yellow('lore serve')}`); }
    return;
  }
  if (cmd && !['start'].includes(cmd)) { console.log(`Unknown command "${cmd}". Run lore --help.`); process.exit(1); }
  if (!ui.isTTY) {
    const { status } = await build(root, { config: await chooseModel([], prefs, false) });
    console.log(statusLines(status).map(ui.strip).join('\n'));
    return;
  }
  return guided(root);
}

main().catch((e) => {
  ui.fail(e.stack || e.message);
  process.exit(1);
});
