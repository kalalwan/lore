#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { resolve, basename, join, dirname } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { c, plural, listJoin, readJSON, writeJSON, ensureDir, LORE_HOME, LoreError } from '../src/util.js';
import * as ui from '../src/tui.js';
import { analyze } from '../src/analyze.js';
import { Planner } from '../src/plan.js';
import { excludeFromGit, build, loadCourse, installHook, register, registry } from '../src/pipeline.js';
import { detectProviders, makeClient, CLOUD, listCloudModels } from '../src/llm.js';
import { getKey, setKey, deleteKey, mask } from '../src/keys.js';
import { reviewCurriculum, chooseVoice } from '../src/review.js';
import { describeDirection } from '../src/curriculum.js';
import { loadCurriculum, saveCurriculum } from '../src/pipeline.js';
import { startServer } from '../src/server.js';

const SELF = realpathSync(fileURLToPath(import.meta.url));
const VERSION = readJSON(join(dirname(SELF), '..', 'package.json'), {}).version || '0.0.0';
const PREFS = join(LORE_HOME, 'prefs.json');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const VALUED = new Set(['--question','--path','--base','--pr','--lesson','--agent','--import','--check','--focus','--experiment', '--model', '--port', '--dir', '--voice', '--style', '--provider', '--out', '--fps', '--size']);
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

    ${c.yellow('lore')}                    study this repository in the terminal
    ${c.yellow('lore setup')}              install agent skills [codex|claude|grok|all]
    ${c.yellow('lore ask "…"')}            --agent codex|claude|grok [--path src] [--last | --changes | --pr 42 | --base origin/main]
    ${c.yellow('lore ask --follow "…"')}   continue from the slide you were studying
    ${c.yellow('lore open')}               resume the latest agent lesson in this checkout
    ${c.yellow('lore brief')}              build evidence for the skill using the same scope and agent options as ask
    ${c.yellow('lore publish REQUEST_ID')}  validate a lesson from stdin [--no-open]
    ${c.yellow('lore forget')}             clear this checkout’s local agent lessons
    ${c.yellow('lore demo')}               interactive slides from Three.js, FFmpeg and more
    ${c.yellow('lore slides')}             [--dir path] [--lesson id] [--text | --graphics] [--still]
    ${c.yellow('lore start')}              choose a terminal activity [--web for website options]
    ${c.yellow('lore direct')}          design a course [--agent codex|claude|manual] [--focus "…"] [--import plan.json | --check plan.json]
    ${c.yellow('lore studio')}          open the visual lab [--dir project] [--experiment results.json] [--out new.html]
    ${c.yellow('lore plan')}               review the curriculum: skip, add, rename, set the audience
    ${c.yellow('lore build')}              generate the course without questions
    ${c.yellow('lore update')}             refresh only the lessons whose code changed
    ${c.yellow('lore serve')}              open the web app for every course on this machine
    ${c.yellow('lore hook')}               keep lessons fresh after every commit (git hook)
    ${c.yellow('lore export')}             write the course as a static website anyone can open (GitHub Pages, any host)
    ${c.yellow('lore render [lesson…]')}   render lessons as 1080p60 MP4 videos (needs Chrome and ffmpeg)
    ${c.yellow('lore list')}               show courses on this machine
    ${c.yellow('lore connect')}            connect a model: Ollama, or an API key (Anthropic, OpenAI, Gemini, OpenRouter)
    ${c.yellow('lore models')}             show connected models
    ${c.yellow('lore disconnect <id>')}    remove a saved API key

  ${c.bold('Options')}
    --model <name>    model to write narration (local, or from a connected API)
    --provider <id>   with --model: ollama, anthropic, openai, gemini, openrouter, custom
    --no-model        use the built-in writer only
    --voice <voice>   the explainer's narrator: af_heart, af_bella, bf_emma, af_nicole
    --no-voice        captions only, no narration (for quick builds)
    --port <n>        web app port (default 4317)
    --no-open         don't open the browser
    --dir <path>      repo to use instead of the current directory
    --out <path>      lore export: where to write the site (default .lore/site)
    --no-source       lore export: leave source files out (the code view then shows lesson excerpts only)
    --preview         lore export: serve the exported site locally to check it
    --stills          lore render: only the stills at each lesson's key moments, to check before a full run
    --fps <n>         lore render: frames per second (default 60)
    --size <WxH>      lore render: frame size (default 1920x1080)
    --no-captions     lore render: leave the captions out of the picture
    --no-music        lore render: narration only, no score
                      lore render writes to ./lore-video unless --out says otherwise
`);
}

async function chooseModel(providers, prefs, interactive) {
  const forced = opt('model');
  if (flag('no-model')) return { provider: 'none' };
  const all = providers.filter((p) => p.running).flatMap((p) => p.models.map((m, i) => ({ provider: p.id, base: p.base, name: p.name, model: m, rank: i, local: p.local })));
  if (forced) {
    const fp = opt('provider');
    const hit = all.find((x) => (!fp || x.provider === fp) && x.model === forced) || all.find((x) => (!fp || x.provider === fp) && x.model.startsWith(forced));
    if (hit) return pickOut(hit);
    ui.warn(`Model "${forced}" isn't available${fp ? ` from ${fp}` : ''}. Using the built-in writer. Run ${c.yellow('lore connect')} to add a provider.`);
    return { provider: 'none' };
  }
  const last = prefs.model && (all.find((x) => x.model === prefs.model && (!prefs.provider || x.provider === prefs.provider)) || null);
  if (!interactive) return last ? pickOut(last) : { provider: 'none' };
  for (const p of providers.filter((x) => x.error)) ui.warn(`${p.name}: ${p.error}`);
  // Up to three suggestions per provider, the recommended one first.
  const shown = [];
  for (const p of providers.filter((x) => x.running)) shown.push(...all.filter((x) => x.provider === p.id && x.name === p.name).slice(0, p.local ? 5 : 3));
  if (last && !shown.includes(last)) shown.unshift(last);
  const opts = [
    ...shown.map((x) => ({ value: x, label: x.model, hint: `${x.local ? `${x.name}, on this machine` : `${x.name} API, sends code excerpts to ${x.name}`}${x.rank === 0 ? ' · recommended' : ''}` })),
    { value: { provider: 'none' }, label: 'Built-in writer', hint: 'no model, fastest, plainer narration' },
    { value: 'connect', label: 'Connect a model…', hint: 'Ollama on this machine, or an API key for Anthropic, OpenAI, Gemini, OpenRouter' },
  ];
  if (!shown.length) ui.line(c.gray('No model is connected yet, so narration would use the built-in writer.'));
  const lastIdx = last ? opts.findIndex((o) => o.value === last) : -1;
  const pick = await ui.select('Who should write the narration?', opts, { initial: lastIdx >= 0 ? lastIdx : 0 });
  if (pick === 'connect') { const got = await connectFlow(prefs); return got || { provider: 'none' }; }
  return pick.provider === 'none' ? pick : pickOut(pick);
}
// What a course remembers about its writer: never a key.
const pickOut = (x) => ({ provider: x.provider, base: x.local || x.provider === 'custom' ? x.base : undefined, name: x.name, model: x.model });

async function findModel(prefs, interactive) {
  const sp = ui.spinner('Looking for models');
  const providers = await detectProviders();
  const ok = providers.filter((p) => p.running);
  sp.stop(ok.length ? `Found ${listJoin(ok.map((p) => `${p.name}${p.local ? '' : ' API'} (${plural(p.models.length, 'model')})`))}` : 'No model connected');
  return chooseModel(providers, prefs, interactive);
}

const OLLAMA_HELP = [
  `1. Install Ollama from ${c.cyan('https://ollama.com/download')} (or ${c.yellow('brew install ollama')}) and open it.`,
  `2. Pull a coding model: ${c.yellow('ollama pull qwen2.5-coder:7b')}  (about 4.7 GB; ${c.yellow('qwen2.5-coder:14b')} if you have 16 GB+ of memory)`,
  `3. Run ${c.yellow('lore connect')} again.`,
];

/** Interactive: connect a provider, choose a model, remember it. Returns a writer config, or null. */
async function connectFlow(prefs, preset = null) {
  const choices = [
    { value: 'ollama', label: 'Ollama', hint: 'runs on this machine, free, private' },
    { value: 'anthropic', label: 'Anthropic', hint: 'Claude, by API key' },
    { value: 'openai', label: 'OpenAI', hint: 'GPT, by API key' },
    { value: 'gemini', label: 'Google Gemini', hint: 'by API key' },
    { value: 'openrouter', label: 'OpenRouter', hint: 'one key, many models' },
    { value: 'custom', label: 'Another OpenAI-compatible API', hint: 'Groq, Together, Mistral, DeepSeek, your own gateway' },
  ];
  const id = preset || await ui.select('Which model provider?', choices);
  if (id === 'ollama') {
    const sp = ui.spinner('Looking for Ollama');
    const found = (await detectProviders({ cloud: false })).filter((p) => p.local);
    sp.stop(found.length ? `Found ${listJoin(found.map((p) => p.name))}` : 'Ollama is not running');
    if (!found.length || !found.some((p) => p.models.length)) { ui.note('Set up Ollama', OLLAMA_HELP); return null; }
    const all = found.flatMap((p) => p.models.map((m, i) => ({ provider: p.id, base: p.base, name: p.name, model: m, rank: i, local: true })));
    const pick = await ui.select('Which model?', all.slice(0, 8).map((x) => ({ value: x, label: x.model, hint: `${x.name}${x.rank === 0 ? ' · recommended' : ''}` })));
    writeJSON(PREFS, { ...readJSON(PREFS, {}), model: pick.model, provider: pick.provider });
    ui.line(`${c.green('✓')} Narration will be written by ${c.bold(pick.model)} on this machine. Nothing leaves it.`);
    return pickOut(pick);
  }
  const p = CLOUD[id];
  let base = p.base;
  if (id === 'custom') {
    base = (await ui.input('Base URL of the API', { placeholder: 'https://api.groq.com/openai/v1', hint: 'the part before /chat/completions' })).replace(/\/$/, '');
    if (!/^https?:\/\//.test(base)) { ui.warn('That needs to be a URL starting with https://'); return null; }
  }
  const existing = getKey(id, p.env);
  let key = existing?.key;
  if (existing) ui.line(`Using the key from ${existing.source} (${mask(existing.key)}).`);
  else {
    ui.line(c.gray(`Get a key at ${p.keyUrl || 'your provider'}. It's stored on this machine only, never in a course or a repo.`));
    key = await ui.input(`${p.name} API key`, { placeholder: p.keyHint, secret: true });
    if (!key) return null;
  }
  const sp = ui.spinner(`Checking the key with ${p.name}`);
  let models;
  try { models = await listCloudModels(id, key, base); sp.stop(`${p.name} accepted the key · ${plural(models.length, 'model')}`); }
  catch (e) { sp.stop(c.red('That did not work')); ui.warn(e.message); return null; }
  if (!existing) { const where = setKey(id, key); ui.line(`${c.green('✓')} Key saved to ${where}.`); }
  const pick = await ui.select('Which model?', models.slice(0, 10).map((m, i) => ({ value: m, label: m, hint: i === 0 ? 'recommended' : '' })));
  writeJSON(PREFS, { ...readJSON(PREFS, {}), model: pick, provider: id, ...(id === 'custom' ? { customBase: base } : {}) });
  ui.note('What this sends', [
    `When lore writes or updates lessons, it sends ${p.name} the code excerpts each lesson shows, its draft narration, and your curriculum notes.`,
    `"Ask the code" sends your question and the matching excerpts. Nothing else from the repo is sent, and nothing is sent when you only watch.`,
    `Switch back any time: ${c.yellow('lore connect')} → Ollama, or ${c.yellow('lore build --no-model')}.`,
  ]);
  return { provider: id, name: p.name, model: pick, ...(id === 'custom' ? { base } : {}) };
}

function generateUI() {
  let sp = null;
  let enrichSp = null;
  let voiceSp = null;
  const fails = [];
  let voiceErr = null;
  let stopReason = null;
  const scriptDone = () => (stopReason ? `The model stopped: ${stopReason.slice(0, 120)}. Lessons kept the built-in narration.` : fails.length ? `Script written (${fails.length} kept the built-in draft)` : 'Script written');
  return {
    onEvent(e) {
      if (e.type === 'phase' && e.phase === 'analyze') sp = ui.spinner('Reading the code');
      else if (e.type === 'progress' && sp) sp.sub(`${e.stage === 'scan' ? 'scanning' : e.stage === 'parse' ? 'parsing' : 'finding mechanisms'} ${e.i.toLocaleString()} / ${e.n.toLocaleString()}`);
      else if (e.type === 'analyzed') { sp.sub(''); sp.stop(`Read ${plural(e.analysis.totals.files, 'file')} · ${e.analysis.totals.loc.toLocaleString()} lines · ${plural(e.analysis.totals.symbols, 'symbol')}`); }
      else if (e.type === 'phase' && e.phase === 'plan') sp = ui.spinner('Planning scenes');
      else if (e.type === 'phase' && e.phase === 'imagine') sp?.update('Imagining machines');
      else if (e.type === 'imagine' && sp) sp.sub(`${e.stage === 'design' ? 'designing' : 'imagining'} · ${e.title}`);
      else if (e.type === 'imagine-error' && sp) sp.sub(`kept the diagram for ${e.id}: ${String(e.error).slice(0, 60)}`);
      else if (e.type === 'beats' && sp) sp.sub(`beat sheet · ${e.ok} of ${plural(e.rows, 'row')} agree${e.fixed ? ` · ${plural(e.fixed, 'check')} rewritten to test the idea` : ''}`);
      else if (e.type === 'phase' && e.phase === 'enrich') { sp?.stop('Scenes planned'); sp = null; enrichSp = ui.spinner(`Writing the script with ${e.model}`); }
      else if (e.type === 'enrich') { if (!enrichSp) { sp?.stop('Scenes planned'); sp = null; enrichSp = ui.spinner('Writing the script'); } enrichSp.update(`Writing the script  ${ui.progressBar(e.i - 1, e.n)}`); enrichSp.sub(`${e.title}${e.scenes ? c.gray(` · ${plural(e.scenes, 'scene')}`) : ''}`); }
      else if (e.type === 'enriched' && !e.ok) fails.push(e.id);
      else if (e.type === 'enrich-stopped') stopReason = e.error;
      else if (e.type === 'phase' && e.phase === 'voice') {
        if (enrichSp) { enrichSp.sub(''); enrichSp.stop(scriptDone(), !stopReason); enrichSp = null; }
        if (sp) { sp.stop('Scenes planned'); sp = null; }
        voiceSp = ui.spinner('Recording voice-over');
      } else if (e.type === 'voice' && voiceSp) { voiceSp.update(`Recording voice-over  ${ui.progressBar(e.i - 1, e.n)}`); voiceSp.sub(e.title); }
      else if (e.type === 'voice-error') voiceErr = e.error;
      else if (e.type === 'voice-off') { voiceSp?.stop(`Voice-over skipped: ${e.reason.slice(0, 90)}`, false); voiceSp = null; }
      else if (e.type === 'phase' && e.phase === 'write') {
        if (enrichSp) { enrichSp.sub(''); enrichSp.stop(scriptDone(), !stopReason); enrichSp = null; }
        if (voiceSp) { voiceSp.sub(''); voiceSp.stop(voiceErr ? `Voice-over recorded, with a problem: ${voiceErr.slice(0, 80)}` : 'Voice-over recorded'); voiceSp = null; }
        if (sp) { sp.stop('Scenes planned'); sp = null; }
        sp = ui.spinner('Saving the course');
      } else if (e.type === 'done') sp?.stop('Saved to .lore/ (ignored by git)');
    },
  };
}

function statusLines(status) {
  const out = [];
  if (status.added.length) out.push(`${c.green('+')} ${plural(status.added.length, 'new lesson')}`);
  if (status.updated.length) out.push(`${c.yellow('↻')} ${plural(status.updated.length, 'lesson')} updated: ${c.gray(listJoin(status.updated.slice(0, 4).map((id) => status.titles?.[id] || id)))}${status.updated.length > 4 ? c.gray('…') : ''}`);
  if (status.removed.length) out.push(`${c.red('−')} ${plural(status.removed.length, 'lesson')} retired`);
  if (!out.length) out.push(`Everything is current (${plural(status.kept.length, 'lesson')} unchanged)`);
  const sc = status.scenes;
  if (sc && sc.total) {
    const pct = Math.round((sc.reused / sc.total) * 100);
    out.push(`${c.cyan('▣')} ${sc.rewritten ? `Re-rendered ${c.bold(sc.rewritten)} of ${sc.total} scenes` : `All ${sc.total} scenes reused`}${sc.reused && sc.rewritten ? c.gray(` · ${pct}% reused untouched`) : ''}`);
  }
  const au = status.audio;
  if (au && (au.recorded || au.reused)) out.push(`${c.cyan('♪')} ${au.recorded ? `Recorded ${plural(au.recorded, 'new voice line')}` : 'No new recording needed'}${au.reused ? c.gray(` · ${au.reused} reused`) : ''}`);
  return out;
}
async function serveAndWait(root, interactive) {
  const port = Number(opt('port', 4317));
  const course = root ? loadCourse(root) : null;
  if (course && course.root === root && !registry().projects.some(p => p.id === course.id && p.root === root)) register(course);
  const { url } = await startServer({ port });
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

const gitHead = (root) => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };
const mins = (ls) => Math.max(1, Math.round(ls.reduce((x, l) => x + l.duration, 0) / 60));
const voiceLabel = (v) => (!v || v.engine === 'none' ? 'captions only' : `studio voice${v.voice ? ` ${v.voice}` : ''}`);

async function runBuild(root, config, { full = false } = {}) {
  const g = generateUI();
  return build(root, { config, full, onEvent: g.onEvent });
}

async function openLab(root, includeProject = true) {
  const { laboratory } = await import('../src/lab.js');
  const path = resolve(opt('out', join(root, '.lore', 'studio-' + Date.now() + '.html')));
  if (existsSync(path)) throw new LoreError('Choose a new file. The selected output already exists.');
  const voice = await chooseVoice(readJSON(PREFS, {}), !['studio','direct'].includes(cmd), flag('no-voice') ? 'none' : opt('voice'));
  await laboratory(root, path, includeProject, opt('experiment'), voice.engine==='none' ? null : voice,
    (i,n)=>{ if(!flag('quiet')) console.log('Recording narration '+i+' of '+n); });
  console.log('Open ' + path);
  openBrowser((await import('node:url')).pathToFileURL(path).href);
}

async function terminalSlides(root,demo=false) {
  const { slides }=await import('../src/terminal/player.js');
  return slides(root,{demo,lesson:opt('lesson'),graphics:flag('graphics'),text:flag('text'),still:flag('still')});
}

async function direct(root, interactive=false) {
  const { author, importPlan } = await import('../src/director.js');
  if (['import','check','agent','focus'].some(k=>flag(k)&&!opt(k))) throw new LoreError('Supply a value after each option.');
  if (['import','check','agent'].filter(flag).length>1) throw new LoreError('Choose one of --import, --check or --agent.');
  let path = opt('import') || opt('check');
  if (!path) {
    let agent = opt('agent','manual');
    if (interactive) agent = await ui.select('Who should design the lessons?', [
      {value:'codex',label:'Open Codex',hint:'uses the settings of your local CLI'},
      {value:'claude',label:'Open Claude Code',hint:'uses the settings of your local CLI'},
      {value:'manual',label:'Write a brief for my existing chat'},
      {value:'draft',label:'Use .lore/draft.json'},
    ]);
    if (agent==='draft' && interactive) path=join(root,'.lore/draft.json');
    else {
      excludeFromGit(root);
      const {draft,prompt}=author(root,agent,opt('focus'));
      if (agent==='manual') {
        console.log('In your coding agent, open '+root+' and ask it to do this.\n\n'+prompt+'\n\nThen run lore direct --import '+draft+' from that folder.');
        return;
      }
      path=join(root,draft);
    }
  }
  let plan;
  try { plan=importPlan(resolve(path),analyze(root),flag('check')); }
  catch (e) { throw new LoreError(e.message+'\nCheck '+resolve(path)+' and retry. The installed plan is unchanged.'); }
  console.log(plan.title+' · '+plural(plan.lessons.length,'lesson')+' · '+plan.lessons.flatMap(l=>l.proof).length+' source locations matched');
  if(flag('check'))return;
  excludeFromGit(root);
  console.log('Saved .lore/lessons.json. Run lore to study these slides again.');
  if(flag('web')||opt('out'))return openLab(root);
  if(!flag('no-open'))return terminalSlides(root);
}

async function guided(root) {
  const prefs = readJSON(PREFS, {});
  console.log(ui.logo());
  ui.intro(`${c.bold(basename(root))} ${c.gray(root)}`);
  const existing = loadCourse(root);
  if (existing) {
    const head = gitHead(root);
    const behind = head && existing.analysis.git?.short && head !== existing.analysis.git.short;
    const dir = describeDirection(existing.curriculum?.direction, existing.style);
    ui.line(`${plural(existing.lessons.length, 'lesson')}, about ${mins(existing.lessons)} min · narrated by ${existing.config?.model || 'the built-in writer'} · ${voiceLabel(existing.config?.voice)}`);
    if (dir) ui.line(c.gray(`Directed ${dir}`));
    ui.line(c.gray(`Last updated ${new Date(existing.updatedAt).toLocaleString()}`));
    if (behind) ui.line(c.yellow(`The repo moved from ${existing.analysis.git.short} to ${head} since then.`));
    ui.blank();
    const action = await ui.select('What next?', [
      { value: 'open', label: 'Open the course', hint: 'in your browser' },
      { value: 'update', label: behind ? 'Update for the new commits' : 'Check for changes and update', hint: 'only scenes whose code changed are re-rendered' },
      { value: 'direct', label: 'Design lessons with a coding agent', hint: 'Codex, Claude Code or a saved plan' },
      { value: 'lab', label: 'Open the visual lab', hint: 'experiment with timing and changes in this project' },
      { value: 'review', label: 'Review the curriculum', hint: 'skip, add, rename lessons, set audience and tone' },
      { value: 'voice', label: 'Change the narrator voice', hint: 're-records audio, keeps the script' },
      { value: 'model', label: 'Change the script writer', hint: 'rewrites every scene' },
      { value: 'rebuild', label: 'Rebuild from scratch' },
      { value: 'hook', label: 'Keep lessons fresh after every commit', hint: 'installs a git hook' },
      { value: 'quit', label: 'Quit' },
    ], { initial: behind ? 1 : 0 });
    if (action === 'direct') return direct(root,true);
    if (action === 'lab') return openLab(root);
    if (action === 'quit') return ui.outro('Bye.');
    if (action === 'hook') { try { installHook(root, SELF); ui.note('Hook installed', ['After each commit or merge, lore re-renders only the scenes whose code changed.']); } catch (e) { ui.warn(e.message); } return ui.outro('Done.'); }
    if (action !== 'open') {
      let config = { ...existing.config };
      if (action === 'model') { config = { ...(await findModel(prefs, true)), tracks: existing.config?.tracks, voice: existing.config?.voice }; writeJSON(PREFS, { ...prefs, model: config.model || null }); }
      if (action === 'voice') { config.voice = await chooseVoice(prefs, true); writeJSON(PREFS, { ...readJSON(PREFS, {}), voice: config.voice }); }
      if (action === 'review') {
        const sp = ui.spinner('Reading the code');
        const a = analyze(root);
        sp.stop(`${c.bold(a.name)} · ${plural(a.totals.codeFiles, 'file')}`);
        const approved = await reviewCurriculum(root, a, makeClient(config), { intro: true });
        if (!approved) return ui.outro('Left the curriculum as it was.');
        ui.line(c.green('Curriculum approved.'));
        ui.blank();
        config.tracks = null;
      }
      const { status } = await runBuild(root, config, { full: action === 'rebuild' });
      ui.note('Course updated', statusLines(status));
    }
    return serveAndWait(root, true);
  }

  const start = await ui.select('Where would you like to start?', [
    { value: 'course', label: 'Build a course', hint: 'choose lessons and narration for this project' },
    { value: 'direct', label: 'Design lessons with a coding agent', hint: 'Codex, Claude Code or a saved plan' },
    { value: 'lab', label: 'Open the visual lab', hint: 'try an experiment and explore this project offline' },
  ]);
  if (start === 'direct') return direct(root,true);
  if (start === 'lab') return openLab(root);

  const sp = ui.spinner('Taking a first look');
  const a = analyze(root, { onProgress: (stage, i, n) => sp.sub(`${stage} ${i.toLocaleString()} / ${n.toLocaleString()}`) });
  sp.sub('');
  sp.stop(`${c.bold(a.name)}${a.description ? c.gray(` — ${a.description.slice(0, 70)}${a.description.length > 70 ? '…' : ''}`) : ''}`);
  if (!a.totals.codeFiles) { ui.warn('No source code found here. Run lore inside a repository.'); return ui.outro('Nothing to do.'); }
  ui.note(`${a.totals.loc.toLocaleString()} lines of code in ${plural(a.totals.codeFiles, 'file')}`, ui.langBars(a.languages.slice(0, 4)));

  const model = await findModel(prefs, true);
  writeJSON(ensureDir(LORE_HOME) && PREFS, { ...prefs, model: model.model || null });
  const voice = await chooseVoice(prefs, true, flag('no-voice') ? 'none' : opt('voice'));
  writeJSON(PREFS, { ...readJSON(PREFS, {}), voice });

  const approved = await reviewCurriculum(root, a, makeClient(model), { intro: true });
  if (!approved) return ui.outro('Stopped before generating. Run lore again when ready.');
  ui.line(c.green('Curriculum approved.'));
  ui.blank();

  const { course, status } = await runBuild(root, { ...model, voice }, { full: true });
  ui.note(`Your course is ready: ${plural(course.lessons.length, 'lesson')}, about ${mins(course.lessons)} minutes`, [
    ...course.tracks.map((t) => `${c.bold(t.title)}  ${c.gray(course.lessons.filter((l) => l.track === t.id).map((l) => l.title).join(' · '))}`),
    ...statusLines(status).filter((l) => /▣|♪/.test(ui.strip(l))),
  ]);
  if (existsSync(join(root, '.git'))) {
    const hook = await ui.confirm('Keep lessons fresh after every commit? (adds a git hook)', { initial: true });
    if (hook) { try { installHook(root, SELF); ui.line(c.gray('Hook installed in .git/hooks: post-commit, post-merge')); ui.blank(); } catch (e) { ui.warn(e.message); } }
  }
  return serveAndWait(root, true);
}

async function main() {
  const root = repoRoot(resolve(opt('dir', process.cwd())));
  if(!flag('help')&&!flag('version')&&['setup','ask','brief','publish','open','forget'].includes(cmd)){
    const {coach}=await import('../src/coach/cli.js');
    return coach(cmd,args,realpathSync(root),SELF);
  }
  const style = opt('style');
  if (style) {
    if (!['story', 'explainer'].includes(style)) { console.log('--style takes "explainer".'); process.exit(1); }
    if (style === 'story' && process.env.LORE_STORIES !== '1') { console.log('Story mode is paused for now: lessons are told as narrated explainers.'); process.exit(1); }
    saveCurriculum(root, { ...loadCurriculum(root), style });
  }
  if (flag('help') || flag('h') || cmd === 'help') return help();
  if (flag('version') || flag('v')) return console.log(`lore ${VERSION}`);
  const prefs = readJSON(PREFS, {});

  if(!cmd&&ui.isTTY&&!flag('web')&&!flag('demo')&&!opt('lesson')){
    const {session,deckFor}=await import('../src/coach/session.js');
    if(session(root))return (await import('../src/terminal/player.js')).slides(root,{deck:deckFor(root),text:flag('text'),still:flag('still'),graphics:flag('graphics')});
  }
  if((cmd==='start'||(!cmd&&!flag('demo')&&!opt('lesson')&&!flag('text')&&!flag('graphics')&&!flag('still')))&&!flag('web')&&ui.isTTY){
    const mode=await ui.select('What would you like to explore?',[
      {value:'ask',label:'Ask Lore',hint:'learn with your coding agent'},
      {value:'setup',label:'Use Lore inside my agent',hint:'install a personal skill'},
      {value:'slides',label:'Study this project offline',hint:'self-paced slides'},
      {value:'demo',label:'Try the cinema experiments',hint:'camera tricks, green screens and music'},
      {value:'direct',label:'Design lessons with a coding agent',hint:'Codex, Claude Code or a saved plan'},
      {value:'exit',label:'Quit'},
    ]);
    if(mode==='exit')return;
    if(mode==='ask'||mode==='setup'){
      const {coach}=await import('../src/coach/cli.js');
      const {selectAgent}=await import('../src/coach/menu.js');
      const argv=await selectAgent(mode);
      if(argv)return coach(mode,argv,realpathSync(root),SELF);
      return;
    }
    if(mode==='direct')return direct(root,true);
    return terminalSlides(root,mode==='demo');
  }
  if(cmd==='demo'||cmd==='slides'||((!cmd||cmd==='start')&&!flag('web')))return terminalSlides(root,cmd==='demo'||flag('demo'));
  if (cmd === 'direct') return direct(root);
  if (cmd === 'studio') return openLab(root, !!opt('dir'));
  if (cmd === 'list') {
    const r = registry().projects;
    if (!r.length) return console.log('No courses yet. Run `lore` inside a repository.');
    for (const p of r) console.log(`${c.bold(p.name.padEnd(28))} ${c.gray(p.root)}  ${c.gray(new Date(p.updatedAt).toLocaleString())}`);
    return;
  }
  if (cmd === 'connect') {
    ui.intro(c.bold('Connect a model'));
    const preset = args.find((x, i) => i > args.indexOf('connect') && !x.startsWith('-') && !VALUED.has(args[i - 1]));
    if (preset && preset !== 'ollama' && !CLOUD[preset]) { ui.warn(`Unknown provider "${preset}". Try ollama, ${Object.keys(CLOUD).join(', ')}.`); return; }
    const writer = await connectFlow(prefs, preset);
    if (!writer) return ui.outro('Nothing changed.');
    const existing = loadCourse(root);
    if (existing && ui.isTTY && await ui.confirm(`Rewrite ${existing.name}'s lessons with ${writer.model} now?`, { initial: true })) {
      const { status } = await runBuild(root, { ...existing.config, ...writer, tracks: existing.config?.tracks });
      ui.note('Course updated', statusLines(status));
    }
    return ui.outro(`Connected. New and updated lessons will be written by ${c.bold(writer.model)}.`);
  }
  if (cmd === 'disconnect') {
    const which = args.find((x, i) => i > args.indexOf('disconnect') && !x.startsWith('-'));
    if (!which || !CLOUD[which]) return console.log(`Usage: lore disconnect <${Object.keys(CLOUD).join('|')}>`);
    const env = CLOUD[which].env.find((n) => process.env[n]);
    const gone = deleteKey(which);
    if (prefs.provider === which) writeJSON(PREFS, { ...prefs, provider: null, model: null });
    console.log(gone ? `Removed the ${CLOUD[which].name} key from this machine.` : `No saved ${CLOUD[which].name} key was found.`);
    if (env) console.log(`It is still set in the ${env} environment variable, which lore reads first.`);
    return;
  }
  if (cmd === 'models') {
    const providers = await detectProviders();
    if (!providers.length) return console.log(`No model connected. Run ${c.yellow('lore connect')}.`);
    for (const p of providers) console.log(`${c.bold(p.name)}${p.local ? ' (this machine)' : ` API · key from ${p.keySource}`}\n  ${p.error ? c.red(p.error) : p.models.slice(0, 8).join('\n  ')}`);
    return;
  }
  if (cmd === 'serve') { ui.intro(c.bold('lore')); return serveAndWait(existsSync(join(root, '.lore', 'course.json')) ? root : null, true); }
  if (cmd === 'hook') { installHook(root, SELF); return console.log('Installed post-commit and post-merge hooks. Lessons will refresh after each commit.'); }
  if (cmd === 'plan') {
    console.log(ui.logo());
    ui.intro(`${c.bold(basename(root))} ${c.gray(root)}`);
    const existing = loadCourse(root);
    const sp = ui.spinner('Reading the code');
    const a = analyze(root);
    sp.stop(`${c.bold(a.name)} · ${plural(a.totals.codeFiles, 'file')}`);
    let config = existing?.config;
    if (!config) config = { ...(await findModel(prefs, true)), voice: await chooseVoice(prefs, true, flag('no-voice') ? 'none' : opt('voice')) };
    const approved = await reviewCurriculum(root, a, makeClient(config));
    if (!approved) return ui.outro('Left the curriculum as it was.');
    const go = await ui.confirm('Curriculum saved. Generate the course now?', { initial: true });
    if (!go) return ui.outro(`Saved. ${c.yellow('lore update')} will use it.`);
    const { status } = await runBuild(root, { ...config, tracks: null });
    ui.note('Course updated', statusLines(status));
    return ui.outro(`Open it with ${c.yellow('lore serve')}`);
  }
  if (cmd === 'build' || cmd === 'update') {
    const quiet = flag('quiet');
    const existing = loadCourse(root);
    let config = existing?.config;
    if (!config || opt('model') || flag('no-model') || cmd === 'build') {
      const providers = opt('model') || (!flag('no-model') && prefs.model) ? await detectProviders() : [];
      config = { ...(await chooseModel(providers, prefs, false)), tracks: existing?.config?.tracks, voice: existing?.config?.voice };
    }
    if (!config.voice || opt('voice') || flag('no-voice')) config.voice = await chooseVoice(prefs, false, flag('no-voice') ? 'none' : opt('voice'));
    if (!quiet) ui.intro(`${c.bold(basename(root))} ${c.gray(root)}`);
    const g = quiet ? { onEvent() {} } : generateUI();
    const { status, course } = await build(root, { config, full: cmd === 'build' && flag('full'), onEvent: g.onEvent });
    if (!quiet) { ui.note(cmd === 'build' && !existing ? `Course ready: ${plural(course.lessons.length, 'lesson')}` : 'Course updated', statusLines(status)); ui.outro(`Open it with ${c.yellow('lore serve')}`); }
    return;
  }
  if (cmd === 'export') {
    if (!loadCourse(root)) { console.log(`There is no course in ${root} yet. Run ${c.yellow('lore build')} first.`); process.exit(1); }
    const out = resolve(opt('out', join(root, '.lore', 'site')));
    const { exportCourse, previewSite } = await import('../src/export.js');
    let r;
    try { r = exportCourse(root, out, { source: !flag('no-source') }); } catch (e) { console.log(e.message); process.exit(1); }
    console.log(`Exported ${loadCourse(root).name} to ${out}`);
    console.log(`  ${plural(r.files, 'file')}, ${(r.bytes / 1024 ** 2).toFixed(1)} MB · ${plural(r.audio, 'recording')} · ${flag('no-source') ? 'no source files' : `${plural(r.sourceFiles, 'source file')}${r.skipped ? ` (${r.skipped} large or binary files left out)` : ''}`}`);
    if (flag('preview')) { const url = await previewSite(out, Number(opt('port', 4318))); console.log(`  Preview at ${url} (Ctrl+C to stop)`); if (!flag('no-open')) openBrowser(url); return; }
    console.log(`  Upload that folder to any static host, or check it first with ${c.yellow('lore export --preview')}.`);
    return;
  }
  if (cmd === 'render') {
    if (!loadCourse(root)) { console.log(`There is no course in ${root} yet. Run ${c.yellow('lore build')} first.`); process.exit(1); }
    const { renderLessons } = await import('../src/render.js');
    const ids = args.filter((a, i) => !a.startsWith('-') && !VALUED.has(args[i - 1]) && a !== 'render');
    const [w, h] = String(opt('size', '1920x1080')).split('x').map(Number);
    const out = resolve(opt('out', join(process.cwd(), 'lore-video')));
    const fps = Number(opt('fps', 60));
    const stillsOnly = flag('stills');
    ui.intro(c.bold('lore render'));
    let sp = null, label = '';
    const results = await renderLessons(root, {
      lessons: ids, out, fps, width: w || 1920, height: h || 1080, captions: !flag('no-captions'), music: !flag('no-music'), stillsOnly,
      onEvent: (e) => {
        if (e.type === 'lesson') { sp?.stop(label); label = `${e.i}/${e.n} · ${e.title}`; sp = ui.spinner(label); sp.sub(stillsOnly ? 'stills at the key moments' : 'soundtrack and stills first'); }
        else if (e.type === 'progress' && sp) { sp.update(`${label}  ${ui.progressBar(e.frame, e.frames)}`); sp.sub(`${e.fps.toFixed(1)} frames a second`); }
      },
    }).catch((e) => { sp?.stop(label, false); throw e; });
    sp?.stop(label);
    for (const r of results) console.log(stillsOnly ? `  ${r.id}: ${r.stills.length} stills` : `  ${r.file}  (${(r.bytes / 1024 ** 2).toFixed(1)} MB, ${r.frames} frames in ${Math.round(r.seconds)} s)`);
    ui.outro(stillsOnly ? `Stills are in ${out}. Look them over, then run ${c.yellow('lore render')} without --stills.` : `Videos are in ${out}`);
    return;
  }
  if (cmd && !['start'].includes(cmd)) { console.log(`Unknown command "${cmd}". Run lore --help.`); process.exit(1); }
  if (!ui.isTTY) {
    const { status } = await build(root, { config: { ...(await chooseModel([], prefs, false)), voice: await chooseVoice(prefs, false) } });
    console.log(statusLines(status).map(ui.strip).join('\n'));
    return;
  }
  return guided(root);
}

main().catch((e) => {
  ui.fail(e instanceof LoreError || process.env.LORE_DEBUG == null ? e.message : e.stack);
  if (!(e instanceof LoreError)) console.error(`If this looks like a bug, please report it with the steps to reproduce: ${c.cyan('https://github.com/kalalwan/lore/issues')} (set LORE_DEBUG=1 for details)`);
  process.exit(1);
});
