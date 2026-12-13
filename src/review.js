// The TUI side of curriculum review and voice choice.
// You read the proposed course, type what you want changed in plain words, see the result, and approve.
import { c, plural, listJoin, slug } from './util.js';
import * as ui from './tui.js';
import { Planner } from './plan.js';
import { loadCurriculum, saveCurriculum } from './pipeline.js';
import { parseInstruction, agentInstruction, applyOps, describeDirection, emptyCurriculum } from './curriculum.js';
import { installKokoro, kokoroInstalled, KOKORO_VOICES } from './voice.js';
import { LoreError } from './util.js';

const TRACK_NAMES = { lab:'Everyday examples', start: 'Day one', mechanisms: 'How it works', modules: 'Deep dives', custom: 'Your topics' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function view(planner, cur) {
  planner.cur = cur;
  const p = planner.plan({ includeSkipped: true });
  const order = ['start', 'lab', 'mechanisms', 'modules', 'custom'];
  p.lessons.sort((x, y) => order.indexOf(x.track) - order.indexOf(y.track));
  return p;
}

function printPlan(p, cur, changedIds = new Set()) {
  const live = p.lessons.filter((l) => !l.skipped);
  const mins = Math.max(1, Math.round(live.reduce((x, l) => x + l.duration, 0) / 60));
  const dir = describeDirection(cur.direction, cur.style);
  process.stdout.write(`${ui.S.step}  ${c.bold('Course plan')}  ${c.gray(`${plural(live.length, 'lesson')} · about ${mins} min${dir ? ` · ${dir}` : ''}`)}\n`);
  let track = null;
  p.lessons.forEach((l, i) => {
    if (l.track !== track) { track = l.track; ui.line(c.yellow(TRACK_NAMES[track] || track)); }
    const num = c.gray(String(i + 1).padStart(3));
    const mark = changedIds.has(l.id) ? c.yellow('•') : ' ';
    const title = l.skipped ? c.dim(c.strike(l.title)) : l.track === 'custom' ? c.green(l.title) : l.title;
    const right = l.skipped ? c.gray('skipped') : c.gray(mmss(l.duration));
    const pad = Math.max(2, 46 - ui.strip(l.title).length);
    ui.line(`${num} ${mark} ${title}${' '.repeat(pad)}${right}`);
    const route = l.scenes[0]?.data?.model?.steps;
    if (route && !l.skipped) ui.line('        ' + c.gray(route.map(n => n.name).join(' → ')));
    const note = cur.lessons?.[l.id]?.note;
    if (note && !l.skipped) ui.line(`        ${c.gray(`↳ ${note}`)}`);
  });
  ui.blank();
}

const HELP = [
  `${c.yellow('skip 4')}  or  ${c.yellow('skip the setup lesson and deep dives')}`,
  `${c.yellow('add a lesson on how auth tokens are checked')}`,
  `${c.yellow('rename 1 to Welcome to the codebase')}   ${c.yellow('move 6 first')}`,
  `${c.yellow('in 3, explain why the cache is per-request')}`,
  `${c.yellow('audience is backend new hires')}   ${c.yellow('focus on the request path')}   ${c.yellow('keep it brisk')}`,
  `${c.yellow('undo')}  ·  ${c.yellow('reset')}  ·  press ${c.yellow('enter')} on an empty line to approve`,
];

/**
 * Interactive review. Returns the approved curriculum (already saved), or null if the user quits.
 * `client` is an optional local-model client; without one, a rule-based reader handles instructions.
 */
export async function reviewCurriculum(root, a, client, { intro = true } = {}) {
  const planner = new Planner(a);
  let cur = { ...emptyCurriculum(), ...loadCurriculum(root) };
  const stack = [];
  let changed = new Set();
  if (intro) {
    ui.note('You direct the course', [
      'Here is the course I would make. Tell me what to change in plain words,',
      `${client ? `and ${c.bold(client.label)} will apply it` : 'and I will apply it'}. Press enter on an empty line to approve.`,
      `Type ${c.yellow('help')} for examples.`,
    ]);
  }
  for (;;) {
    const p = view(planner, cur);
    printPlan(p, cur, changed);
    const said = await ui.input('What should change?', { placeholder: 'enter to approve, or type an instruction', hint: 'e.g. skip 4 · add a lesson on the plugin system · tell it as a story · help', empty: 'Looks good, approved' });
    if (!said) break;
    if (/^(help|\?)$/i.test(said)) { ui.note('Things you can say', HELP); continue; }
    if (/^(q|quit|exit)$/i.test(said)) return null;
    if (/^undo$/i.test(said)) { if (stack.length) { cur = stack.pop(); ui.line(c.gray('Undid the last change.')); } else ui.line(c.gray('Nothing to undo.')); ui.blank(); changed = new Set(); continue; }
    if (/^reset$/i.test(said)) { stack.push(cur); cur = emptyCurriculum(); ui.line(c.gray('Back to the original plan.')); ui.blank(); changed = new Set(); continue; }

    const lessons = p.lessons.map((l) => ({ id: l.id, title: l.title, track: l.track, skipped: l.skipped }));
    let { ops, misses } = parseInstruction(said, lessons);
    let reply = '';
    const vague = !ops.length || misses.length || ops.every((o) => o.op === 'direction' && o.notes && !o.audience && !o.focus && !o.tone);
    if (client && vague) {
      const sp = ui.spinner(`Thinking it through with ${client.label}`);
      try {
        const r = await agentInstruction(client, said, lessons, { name: a.name, description: a.description });
        if (r.ops.length) { ops = r.ops; reply = r.reply; misses = []; }
        sp.stop(reply || 'Read your instruction');
      } catch (e) { sp.stop(`The model didn't answer (${e.message.slice(0, 60)}), so I used the simple reader`, false); }
    }
    if (!ops.length) { ui.warn(`I couldn't map that to a change.${misses.length ? ` No lesson matches "${misses[0]}".` : ''} Type help for examples.`); continue; }
    stack.push(cur);
    const res = applyOps(cur, ops);
    cur = res.cur;
    const after = view(planner, cur);
    changed = new Set(ops.map((o) => o.id || (o.op === 'add' ? `topic-${slug(o.title)}` : null)).filter(Boolean));
    const nice = (id) => after.lessons.find((l) => l.id === id)?.title || p.lessons.find((l) => l.id === id)?.title || id;
    const lines = ops.map((o) => {
      if (o.op === 'skip') return `${c.red('−')} Skip ${c.bold(nice(o.id))}`;
      if (o.op === 'keep') return `${c.green('+')} Keep ${c.bold(nice(o.id))}`;
      if (o.op === 'rename') return `${c.yellow('✎')} Rename to ${c.bold(o.title)}`;
      if (o.op === 'note') return `${c.yellow('✎')} ${c.bold(nice(o.id))}: ${o.text}`;
      if (o.op === 'move') return `${c.yellow('↕')} Move ${c.bold(nice(o.id))} ${o.to}`;
      if (o.op === 'add') {
        const found = after.lessons.some((l) => l.id === `topic-${slug(o.title)}`);
        return found ? `${c.green('+')} New lesson ${c.bold(o.title)}` : `${c.yellow('▲')} Couldn't find code about "${o.title}". Try different words, like a function or folder name`;
      }
      if (o.op === 'direction') return `${c.cyan('◆')} ${[o.audience && `Audience: ${o.audience}`, o.focus && `Focus: ${o.focus}`, o.tone && `Tone: ${o.tone}`, o.notes && `Note for the narrator: ${o.notes}`].filter(Boolean).join(' · ')}`;
      return '';
    }).filter(Boolean);
    if (misses.length) lines.push(`${c.yellow('▲')} No lesson matches ${listJoin(misses.map((m) => `"${m}"`))}`);
    ui.note(reply && !client ? reply : 'Changed', lines);
  }
  saveCurriculum(root, cur);
  const dir = describeDirection(cur.direction, cur.style);
  if (dir && !client) ui.line(c.gray('Audience, focus and tone shape narration when a local model writes it.'));
  return cur;
}

/** Pick how narration is spoken. Returns a voice config or { engine: 'none' }. */
/**
 * The narrator. lore only narrates with the studio voice (Kokoro, a neural voice that runs locally): a
 * flat, robotic voice teaches worse than no voice at all. Silence is only ever chosen explicitly
 * (--no-voice), never as a fallback the person didn't ask for.
 */
export async function chooseVoice(prefs, interactive, forced) {
  if (forced === 'none') return { engine: 'none' };
  // --voice takes a narrator (bm_george), or the older form kokoro:bm_george, or just kokoro
  const parts = String(forced || '').split(':');
  const wanted = parts.length > 1 ? parts[1] : parts[0] === 'kokoro' ? '' : parts[0];
  const known = (v) => KOKORO_VOICES.some(([id]) => id === v);
  const last = prefs.voice?.engine === 'kokoro' && known(prefs.voice.voice) ? prefs.voice.voice : null;
  if (!kokoroInstalled()) {
    if (interactive) {
      const ok = await ui.confirm('lore narrates with a natural studio voice that runs on this machine. Download it now? (about 380 MB, one time)', { initial: true });
      if (!ok) { ui.warn(`Lessons will be captions only. Run ${c.yellow('lore')} again any time to add the voice.`); return { engine: 'none' }; }
    }
    const sp = ui.spinner('Installing the studio voice (one time, about 380 MB)');
    try { await installKokoro(); sp.stop('Studio voice installed'); }
    catch (err) {
      sp.stop(`The studio voice could not be installed: ${err.message}`, false);
      throw new LoreError('lore needs its studio voice to narrate lessons, and it could not be installed here (it needs Python 3, or npm and access to Hugging Face). Fix that and run lore again, or pass --no-voice for captions only.');
    }
  }
  if (wanted && known(wanted)) return { engine: 'kokoro', voice: wanted };
  if (wanted) ui.warn(`There is no studio voice called "${wanted}". Voices: ${KOKORO_VOICES.map(([id]) => id).join(', ')}.`);
  if (!interactive) return { engine: 'kokoro', voice: last || KOKORO_VOICES[0][0] };
  const voice = await ui.select('Which narrator?', KOKORO_VOICES.map(([id, label]) => ({ value: id, label })), { initial: Math.max(0, KOKORO_VOICES.findIndex(([id]) => id === last)) });
  return { engine: 'kokoro', voice };
}
