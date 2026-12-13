// Story mode: the same teaching moves, told as a short audio drama with a recurring cast.
//
// The story bible (.lore/story.json) keeps the cast, the season arc and the episode list, so names
// and voices stay the same across rebuilds and a team can edit them by hand. Characters are drawn
// from the codebase itself (after MiroFish's idea of building personas from entities): the mentor
// looks after the part everything depends on, the lead owns tests and releases, and the hero is the
// audience the curriculum was written for.
//
// Every story line is built from the explainer's own sentences and the written taste guide, so the
// facts in both tellings are identical. The story only changes who says them, in what order, and why.
import { posix } from 'node:path';
import { seeded, listJoin, sha1 } from '../util.js';
import { CONCEPT_TEACH, GLOSSARY } from './taste.js';
import { speakNaturally, cleanSpoken } from './craft.js';

const NAMES = {
  hero: [['Priya', 'f'], ['Jonah', 'm'], ['Mei', 'f'], ['Tomás', 'm'], ['Amara', 'f'], ['Leo', 'm'], ['Noor', 'f'], ['Sam', 'm']],
  mentor: [['Marcus', 'm'], ['Ines', 'f'], ['Kenji', 'm'], ['Ruth', 'f'], ['Daniel', 'm'], ['Ada', 'f'], ['Omar', 'm'], ['Grace', 'f']],
  lead: [['Dana', 'f'], ['Felix', 'm'], ['Yara', 'f'], ['Theo', 'm'], ['Sofia', 'f'], ['Ravi', 'm']],
};
// The cast is voiced only by Kokoro's best-rated voices (A to B-; see voice.js). The mentor speaks most, so
// gets the best one. A small difference in pace helps tell people apart: the hero is quick, the mentor
// unhurried. Every male voice in Kokoro is rated C+ or lower, so the default cast is three women; a team
// can recast in .lore/story.json.
const CAST_VOICES = { hero: { voice: 'af_heart', rate: 1.0 }, mentor: { voice: 'af_bella', rate: 0.97 }, lead: { voice: 'bf_emma', rate: 1.03 }, narrator: { voice: 'af_nicole', rate: 0.98 } };
const COLORS = { hero: '#5CE1E6', mentor: '#F7C04A', lead: '#9B8CFF', narrator: '#A3B1CC' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const GOALS = {
  web: ['ship a new endpoint', 'shipped the new endpoint'],
  cli: ['add a new command', 'shipped the new command'],
  ui: ['ship a new screen', 'shipped the new screen'],
  library: ['fix a bug a user reported', 'fixed the bug'],
};

const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const lowerFirst = (s) => String(s).replace(/^[A-Z](?![A-Z])/, (x) => x.toLowerCase());
const stripGuess = (s) => String(s || '').replace(/\s*Take a second to guess\.?$/, '').trim();
const sentences = (t) => String(t || '').split(/(?<=[.!?])\s+(?=[A-Z"'])/).filter(Boolean);

/** Make (or keep) the cast and season for a course. `prev` is the saved bible, which always wins. */
export function makeBible(a, plan, { audience = '', narratorVoice = null, prev = null } = {}) {
  // a bible from before the voice casting (version 1) is recast; a team's edits to a current one always win
  if (prev?.cast?.hero && prev?.cast?.mentor && prev.version >= 3) return prev;
  const rnd = seeded('cast' + a.name);
  const pick = (list, avoid = []) => { const ok = list.filter(([n]) => !avoid.includes(n)); return ok[Math.floor(rnd() * ok.length)]; };
  const women = (list) => list.filter(([, g]) => g === 'f');
  const [hn] = pick(women(NAMES.hero));
  const [mn] = pick(women(NAMES.mentor), [hn]);
  const [ln] = pick(women(NAMES.lead), [hn, mn]);
  const voice = (role) => CAST_VOICES[role].voice;
  const rate = (role) => CAST_VOICES[role].rate;
  const mods = a.modules.filter((m) => !m.test && m.id !== '__other__');
  const hub = [...mods].sort((x, y) => y.fanIn - x.fanIn)[0];
  const tests = a.files.some((f) => f.test);
  const aud = String(audience || '').replace(/^for\s+/i, '').trim();
  const [goal, done] = GOALS[plan.archetype] || GOALS.library;
  const cast = {
    hero: { id: 'hero', name: hn, voice: voice('hero'), rate: rate('hero'), slot: 0, color: COLORS.hero, role: aud ? `New on the team (${aud})` : 'New on the team', bio: `First week on ${a.name}. Asks the question everyone is thinking.` },
    mentor: { id: 'mentor', name: mn, voice: voice('mentor'), rate: rate('mentor'), slot: 1, color: COLORS.mentor, role: hub ? `Looks after ${hub.name}` : `Senior engineer on ${a.name}`, bio: `${hub ? `Has looked after ${hub.name} for years.` : `Has worked on ${a.name} for years.`} Patient, dry, short sentences.` },
    lead: { id: 'lead', name: ln, voice: voice('lead'), rate: rate('lead'), slot: 2, color: COLORS.lead, role: tests ? 'Runs reviews and releases' : 'Team lead', bio: 'Brings the problems. Brisk, fair, wants it done right.' },
    narrator: { id: 'narrator', name: 'Narrator', voice: voice('narrator'), rate: rate('narrator'), slot: 3, color: COLORS.narrator, role: 'Narrator', bio: 'Sets the scene and asks you, the viewer, to think.' },
  };
  return {
    version: 3,
    // story mode is the hero's stream of thought; the others are people she thinks about
    telling: 'monologue',
    cast,
    // How names in this codebase are said, when the voice gets them wrong: { "Hono": "hoh-no" }
    pronounce: {},
    season: { title: `${hn}'s first week on ${a.name}`, goal, done, logline: `${hn} joins the ${a.name} team with one job: ${goal} by Friday. ${mn} ${hub ? `has looked after ${hub.name} for years` : 'knows the code best'} and will show the way.` },
    episodes: {},
  };
}

function schedule(bible, lessons) {
  const n = lessons.length;
  lessons.forEach((l, i) => {
    const day = Math.min(4, Math.floor((i * 5) / Math.max(1, n)));
    const sameDay = lessons.slice(0, i).filter((_, j) => Math.min(4, Math.floor((j * 5) / n)) === day).length;
    const mins = 9 * 60 + 40 + sameDay * 95;
    const time = `${Math.floor(mins / 60) > 12 ? Math.floor(mins / 60) - 12 : Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
    bible.episodes[l.id] = { n: i + 1, day: DAYS[day], time, title: bible.episodes[l.id]?.title || l.title };
  });
}

// The everyday moment that makes someone need this lesson.
function incident(l, ctx) {
  const { c } = ctx;
  const t = CONCEPT_TEACH[l.concept?.id];
  if (t?.incident) return t.incident;
  if (l.kind === 'overview') return `${c.hero.name}'s first morning on the ${ctx.a.name} team.`;
  if (l.kind === 'setup') return `${c.hero.name} needs ${ctx.a.name} running before lunch.`;
  if (l.kind === 'architecture') return `${c.mentor.name} pulls ${c.hero.name} over to a whiteboard.`;
  if (l.kind === 'flow') return `${c.mentor.name} picks one ${ctx.heroLabel} and follows it all the way through.`;
  if (l.kind === 'module') return `${c.hero.name}'s first change touches ${l.title}, and ${c.lead.name} has questions.`;
  return `${c.hero.name} keeps running into ${lowerFirst(l.title)}, and decides to stop guessing.`;
}

// How an episode opens, in her words: where she is in her week.
function cardThought(l, ctx) {
  const { c } = ctx;
  if (l.kind === 'overview') return `${ctx.ep.time}. My first morning on the ${ctx.a.name} team.`;
  if (l.kind === 'setup') return fresh(ctx, [`I need ${ctx.a.name} running before lunch.`, 'Step one: make it run.']);
  if (l.kind === 'architecture') return fresh(ctx, [`${c.mentor.name} pulled me over to the whiteboard.`, 'Time to see the whole thing.']);
  if (l.track === 'lab') return l.title;
  if (l.kind === 'flow') return `Today I follow one ${ctx.heroLabel} all the way through.`;
  if (l.kind === 'module') return fresh(ctx, [`${ctx.ep.time}. My change touches ${l.title}.`, `${l.title}. My change goes through it.`, `Deep in ${l.title} today.`]);
  if (l.concept) return `${ctx.ep.time}. ${cap(ctx.set || 'my desk')}.`;
  return `${ctx.ep.time}. A question for myself.`;
}

// The narrator's scene-setter on the episode card. The characters carry the incident itself.
function cardLine(l, ctx) {
  const { c } = ctx;
  if (l.concept) return `${c.lead.name} walks over with a problem.`;
  if (l.kind === 'module') return `${c.hero.name}'s first change touches ${l.title}.`;
  if (['overview', 'setup', 'architecture', 'flow'].includes(l.kind)) return incident(l, ctx);
  return `${c.hero.name} has a question for ${c.mentor.name}.`;
}

// The hero says what they learned in their own words.
const firstPerson = (t) => String(t).replace(/\byou know\b/g, "I'll know").replace(/\byou'll\b/g, "I'll").replace(/\byou need\b/g, 'I need').replace(/\byour\b/g, 'my');

function relatedEarlier(l, done) {
  const mine = new Set((l.deps || []).map((d) => d.path));
  let best = null, score = 0;
  for (const e of done) {
    const s = (e.deps || []).filter((d) => mine.has(d.path)).length;
    if (s > score) { best = e; score = s; }
  }
  return score >= 1 ? best : null;
}

// ───────────── the writers' room ─────────────
// The built-in writer turns the explainer's sentences into conversation, following src/teach/craft.js:
// the mentor asks before telling, nobody talks in paragraphs, everyone wants something, and no line is
// used twice in a season. Facts still come only from the explainer and the taste guide.

/** Choose a line nobody has said yet this season (seeded, so builds are repeatable). */
function fresh(ctx, options, { optional = false } = {}) {
  const opts = options.filter(Boolean);
  const start = Math.floor(ctx.rnd() * opts.length);
  for (let i = 0; i < opts.length; i++) {
    const o = opts[(start + i) % opts.length];
    if (!ctx.used.has(o)) { ctx.used.add(o); return o; }
  }
  return optional ? '' : opts[start];
}
const maybe = (ctx, options) => fresh(ctx, options, { optional: true });

// A doc comment says "decorate a view function"; a person says "it decorates a view function".
function thirdPerson(v) {
  if (/(ss|sh|ch|x|z|o)$/.test(v)) return `${v}es`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ies`;
  if (/s$/.test(v)) return v; // already "returns", "gets"
  return `${v}s`;
}

// The explainer's teacher sentences, said by a person.
function spoken(text, ctx) {
  let t = cleanSpoken(text)
    .replace(/^Let's build it as a machine\.\s*/i, '')
    .replace(/\bLet's (start|begin)\.?\s*$/i, '')
    .replace(/(\d+) other files rely on it, so it's worth knowing well\./, (m, n) => fresh(ctx, [`${n} other files lean on it.`, `Half the codebase calls it. ${n} files, last I counted.`, `${n} files depend on that one.`]))
    .replace(/When you need to change how .+? works, start in ([\w./-]+\.\w+(?:,? (?:and )?[\w./-]+\.\w+)*)\.(?: Search for names like (.+?) to find the rest\.)?/, (m, files, names) => `${fresh(ctx, [`If you ever have to change it, start in ${files}.`, `Next time you're in there: ${files} first.`, `When it's your turn to change it, open ${files}.`, `You'll want ${files} when you change it.`])}${names ? ` ${fresh(ctx, [`Search for ${names}. The rest falls out.`, `Grep for ${names} and follow it.`, `Then search for ${names}.`])}` : ''}`)
    .replace(/\bIts job: (\w+ly )?([a-z]+)(?![-\w])/g, (m, adv, v) => `It ${adv || ''}${thirdPerson(v)}`)
    .replace(/\bIts job: (?=[a-z])/g, "It's a ");
  return speakNaturally(t);
}

// Split a long explanation into lines a person would say, with the listener reacting in between.
function exchange(ctx, who, text, listener, reactions) {
  const ss = String(text).split(/(?<=[.!?])\s+(?=[A-Z"'(])/).filter(Boolean);
  const out = [];
  let buf = [];
  const flush = () => { if (buf.length) out.push({ who, text: speakNaturally(buf.join(' ')) }); buf = []; };
  for (const x of ss) {
    buf.push(x);
    if (buf.length >= 2 || buf.join(' ').split(/\s+/).length > 30) {
      flush();
      if (out.length < 3 && ss.indexOf(x) < ss.length - 1 && reactions?.length) {
        // short nods can come back; a longer reaction is said once a season, then dropped
        const r = fresh(ctx, reactions.filter((x) => x.split(' ').length < 4)) || '';
        const longer = maybe(ctx, reactions.filter((x) => x.split(' ').length >= 4));
        const said = ctx.rnd() < 0.3 && longer ? longer : r;
        if (said) out.push({ who: listener, text: said });
      }
    }
  }
  flush();
  return out;
}

const daysLeft = (day) => ({ Monday: 'Four days to Friday.', Tuesday: 'Three days to Friday.', Wednesday: 'Halfway to Friday.', Thursday: "Tomorrow's Friday.", Friday: "It's Friday." })[day] || '';

// A definition the critic added ("A middleware is code that runs around every request.") is said the
// first time in the season, not in every episode.
function onceDefined(text, ctx) {
  return String(text).replace(/(?:^|\s)(An? ([a-z][\w -]{1,30}) is (?:a |an |the |code |one )[^.]{3,90}\.)/g, (m, def, word) => {
    const w = word.toLowerCase();
    if (!GLOSSARY[w] && !GLOSSARY[w.replace(/s$/, '')]) return m;
    if (ctx.defined.has(w)) return '';
    ctx.defined.add(w);
    return m;
  }).trim();
}

// Second person to first: the explainer talks to "you"; Amara thinks about herself.
function toFirst(t) {
  return String(t)
    .replace(/\b(to|for|with|tells|shows|gives|lets|let|at|from|help|helps|asks|teach|teaches|reminds|than)\s+you\b/gi, (m, w) => `${w} me`)
    .replace(/\byou're\b/gi, (m) => (m[0] === 'Y' ? "I'm" : "I'm")).replace(/\byou've\b/gi, "I've").replace(/\byou'd\b/gi, "I'd").replace(/\byou'll\b/gi, "I'll")
    .replace(/\byou were\b/gi, 'I was').replace(/\byou are\b/gi, 'I am')
    .replace(/\byourself\b/gi, 'myself').replace(/\byours\b/gi, 'mine').replace(/\byour\b/g, 'my').replace(/\bYour\b/g, 'My')
    .replace(/\byou\b/g, 'I').replace(/\bYou\b/g, 'I');
}

// A thought: one or two sentences at a time, the way someone thinks out loud.
function thoughts(text) {
  const ss = String(text).split(/(?<=[.!?])\s+(?=[A-Z"'(])/).filter(Boolean);
  const out = [];
  let buf = [];
  for (const x of ss) {
    buf.push(x);
    if (buf.length >= 2 || buf.join(' ').split(/\s+/).length > 26) { out.push(buf.join(' ')); buf = []; }
  }
  if (buf.length) out.push(buf.join(' '));
  return out;
}

/**
 * Story mode is one person's stream of thought: the new hire, thinking out loud through her week. The
 * mentor and the lead are in it as people she remembers and quotes, which keeps the drama and the
 * mentor's questions without a cast of voices. The facts are the explainer's; only the point of view
 * changes. One voice, the best one, from start to finish.
 */
function linesFor(s, l, ctx, k) {
  const { c } = ctx;
  const me = c.hero.name, mentor = c.mentor.name, lead = c.lead.name;
  const think = (text) => ({ who: 'hero', text: speakNaturally(String(text || '').trim()) });
  const narr = toFirst(spoken(onceDefined(s.narration || '', ctx), ctx))
    .replace(/^Now follow /, 'Now I follow ').replace(/^Here's the route\.\s*/, "Here's my plan. ").replace(/\bFinally, go deep\b/, 'Then I go deep')
    .replace(/^Get it running\./, 'Get it running.').replace(/\bwould I guess it is\b/, 'do I think it is').replace(/\bLearn the map\. Then watch\b/, 'Learn the map. Then watch');
  const ss = sentences(narr);
  const out = [];
  const ep = ctx.ep;
  const all = (text) => thoughts(text).forEach((t) => out.push(think(t)));

  if (s.move === 'motivate' && s.kind === 'hook') {
    if (l.kind === 'overview') {
      const q = ss.find((x) => /\?$/.test(x));
      out.push(think(fresh(ctx, [`First morning. ${lead} shook my hand and said Friday. I ${ctx.bible.season.goal} by Friday.`, `New desk, new laptop, someone else's code. ${lead} wants me to ${ctx.bible.season.goal} by Friday.`])));
      out.push(think(fresh(ctx, [`${mentor} says start with one question. Just one.`, `${mentor}'s advice: don't read everything. Ask one good question.`])));
      if (q) out.push(think(fresh(ctx, [`So here's mine. ${q}`, `Okay. ${q}`])));
      const rest = ss.filter((x) => x !== q && !/^Over the next few minutes/.test(x) && !/^Here\.?$/.test(x)).join(' ').replace(/we'll answer one question\.?/i, '').trim();
      if (rest) all(rest);
    } else if (l.kind === 'setup') {
      out.push(think(fresh(ctx, ['My instinct is to read the whole thing tonight.', 'Part of me wants to read every file before I touch anything.'])));
      out.push(think(fresh(ctx, [`${mentor} said not yet. Get it running first.`, `${mentor} laughed when I said that. Run it first, she said.`])));
      all(narr.replace(/^Reading code[^.]*\.\s*/, '').replace(/let's get/i, 'I get'));
    } else if (l.kind === 'architecture') {
      out.push(think(fresh(ctx, [`${mentor} grabbed a marker. Okay. The map.`, `Whiteboard time. ${mentor} wants me to see the whole thing at once.`])));
      all(narr.replace(/Let's draw the map\.?$/, '').trim() || narr);
    } else if (l.kind === 'flow') {
      out.push(think(fresh(ctx, [`New plan: pick one ${ctx.heroLabel} and follow it, door to door.`, `I'm going to follow one ${ctx.heroLabel} all the way through. No skipping.`])));
      out.push(think(fresh(ctx, ['The question from my first morning, finally.', 'Back to the question I started with.'])));
    } else if (l.concept) {
      const t = CONCEPT_TEACH[l.concept.id] || {};
      out.push(think(`${fresh(ctx, [`${lead} just walked over.`, `${lead} again.`, `Message from ${lead}.`, `${lead} stopped by my desk.`])} ${cap(toFirst(incident(l, ctx)).replace(/\.$/, ''))}. ${fresh(ctx, [daysLeft(ep.day), 'And it goes out with the release.', 'Of course it does.'])}`));
      out.push(think(fresh(ctx, ['I checked the handler twice. It looks fine.', 'Nothing in the obvious place looks wrong.', 'I honestly don\'t know where to look.', 'I\'ve stared at it for an hour.', 'It works on my machine. Which I know isn\'t an answer.', 'The logs say everything\'s fine. They\'re lying.', 'I added a print statement. It never prints.', 'Is it me, or is this cursed?'])));
      const qi = ss.findIndex((x) => /\?$/.test(x));
      const q = qi >= 0 ? ss.slice(Math.max(0, qi - 1), qi + 1).join(' ').replace(/^So /, '') : t.predict;
      out.push(think(`${fresh(ctx, [`What would ${mentor} ask? She'd tell me to stop staring at the handler.`, `${mentor} would say I'm looking in the wrong place.`, `Step back. That's what ${mentor} would say.`, `Okay. Forget the handler for a second.`, `${mentor}'s voice in my head: look one level up.`, 'Different question, then.'])} ${q || ''}`.trim()));
      if (ctx.callback) {
        const where = ctx.world?.sets?.[ctx.callback.id]?.name;
        const cb = maybe(ctx, [`This feels like ${where || lowerFirst(ctx.callback.title)} again.`, `Wait. I've seen half of this already, at ${where || lowerFirst(ctx.callback.title)}.`, `It's a cousin of ${where || lowerFirst(ctx.callback.title)}.`]);
        if (cb) out.splice(out.length - 1, 0, think(cb));
      }
    } else if (l.kind === 'module') {
      const deps = String(l.scenes[0]?.data?.question || '').match(/^If .+? disappeared tomorrow, (.+?) would break\./);
      out.push(think(deps ? fresh(ctx, [`My change touches ${l.title}. And ${lead} just reminded me that ${deps[1]} lean on it.`, `${lead} won't merge until I can say what ${l.title} does. ${cap(deps[1])} all depend on it.`, `If I break ${l.title}, I break ${deps[1]}. No pressure.`]) : `${lead} has a question about my change: ${lowerFirst(toFirst(ss[0] || ''))}`));
      const body = ss.slice(1).join(' ').replace(/^So what does it actually do\?\s*/, '');
      const sized = ctx.used.has('size:' + body.replace(/[\d.]+/g, '#')) ? body.replace(/^It(?:'s| is) .*? lines\.\s*/, '') : (ctx.used.add('size:' + body.replace(/[\d.]+/g, '#')), body);
      out.push(think(fresh(ctx, ['First question: what does it actually do?', 'Start with the dumb question. What is it for?', 'What is it for, really?'])));
      if (sized) all(sized);
    } else {
      out.push(think(`I keep running into ${lowerFirst(l.title)}. I can use it. I just don't get it.`));
      all(ss.slice(1).join(' '));
    }
    return out;
  }
  if (s.move === 'predict') {
    const opts = s.data?.options || [];
    const wrong = opts.find((o) => o !== s.data?.reveal);
    out.push(think(l.concept ? fresh(ctx, ['Don\'t look it up yet. Guess.', 'Guess first. Check after.', 'Gut feeling first.', 'Before I open anything, a guess.', 'Okay. Guess.', 'No peeking. What\'s my bet?', 'Hunch first.', 'Let me guess before I look.', 'I want to guess this one cold.', 'Guess, then look.']) : toFirst(stripGuess(narr))));
    if (wrong && k % 2 === 0) out.push(think(`${fresh(ctx, ['My gut says', 'I\'d bet on', 'Probably', 'Maybe'])} ${lowerFirst(String(wrong).replace(/\.$/, ''))}?`));
    out.push(think(fresh(ctx, ['What would you guess?', 'What\'s your guess?', 'You guess too.', 'And you? What do you think?', 'Your turn. Guess.', 'Pick one before I do.', 'You first.', 'What\'s your bet?', 'Go on, pick one.', 'Which would you pick?', 'Same question to you.', 'Your call.'])));
    return out;
  }
  if (s.move === 'contrast') {
    const w = lowerFirst(toFirst(String(s.data.wrong)).replace(/\.$/, ''));
    out.push(think(fresh(ctx, [`My first instinct: ${w}.`, `I'd have said ${w}.`, `The obvious answer: ${w}.`, `Easy. ${cap(w)}.`])));
    out.push(think(fresh(ctx, ['Except that would be slow.', 'No. That\'s what everyone thinks first.', 'Hm. That can\'t be right.', `${mentor} warned me about that guess.`, 'Wrong. I can feel it.', 'Nope.', 'That works on paper. Not here.', 'Except it doesn\'t.', 'And that\'s exactly the trap.', 'Which is wrong, it turns out.', `${mentor} laughed at that one.`, 'Not even close.', 'Sounds right. Isn\'t.'])));
    all(toFirst(spoken(s.data.right, ctx)));
    return out;
  }
  if (s.move === 'check') {
    out.push(think(`${fresh(ctx, ['Okay, your turn before I move on.', 'Quick test. For both of us.', 'Before I go on, try this one.', 'Let me check I really get it. You too.', 'Your turn.'])} ${s.data.q}`));
    return out;
  }
  if (s.kind === 'motion' && s.source && s.data.model?.type === 'part') {
    const {step} = s.data.model;
    const what = step.example === 'decision' ? 'which answer takes me down each path'
      : step.example === 'repeat' ? 'what changes each time around the loop' : 'what goes in and what comes back';
    return [think(fresh(ctx, [
      `In ${s.source.file}, I can check ${step.name} to see ${what}.`,
      `Back in ${s.source.file}, I follow ${step.name} again to see ${what}.`,
      `This time I can ask about ${step.name} in ${s.source.file} and show ${what}.`,
    ]))];
  }
  if (s.kind === 'code') {
    const m = narr.match(/^Now the real thing\. In ([\w./-]+), the machine is called (\w+)\.\s*/);
    const o = narr.match(/^And here's the other half, (\w+), in ([\w./-]+)\.\s*/);
    let text = narr;
    if (m) text = `${fresh(ctx, [`Found it. ${m[1]}.`, `There. ${m[1]}.`, `Okay, ${m[1]}.`, `${m[1]}. Scroll down.`])} ${m[2]}${ctx.l.machine ? `. That's the ${ctx.l.machine.object.toLowerCase().replace(/^an? /, '')}` : ''}. ${narr.slice(m[0].length)}`;
    else if (o) text = `${fresh(ctx, [`And ${o[1]}, in ${o[2]}, is the other half.`, `Then ${o[1]}. Same idea, in ${o[2]}.`, `${o[1]} next, over in ${o[2]}.`])} ${narr.slice(o[0].length)}`;
    text = text.replace(/The methods to read are (\w+) and (\w+)\./, (x, a, b) => `Read ${a} first. Then ${b}.`).replace(/\.\./g, '.');
    all(text.trim());
    return out;
  }
  if (s.kind === 'terminal') {
    all(narr);
    if (ctx.lastTerminal === s) out.push(think(fresh(ctx, ['All green. Huh.', 'It passed on the first try. Suspicious.', 'Everything passed. Okay.'])));
    return out;
  }
  if (s.move === 'consequence') {
    const lead2 = s.data?.lead && toFirst(spoken(s.data.lead, ctx));
    if (lead2) {
      out.push(think(`${fresh(ctx, ['Oh. So', 'Wait. So', 'Hang on. So', 'Huh. So'])} ${lowerFirst(lead2)}`));
      if (l.concept) out.push(think(maybe(ctx, [`That's ${lead}'s bug.`, `That's what ${lead} was seeing.`, `I need to tell ${lead}.`, `That's the whole thing. That's ${lead}'s problem.`])));
      const rest = narr.replace(lead2, '').trim();
      if (rest) all(rest);
    } else all(narr);
    return out;
  }
  if (s.kind === 'machine') {
    out.push(think(maybe(ctx, ['It helps to picture it.', 'I need a picture of this.', `${mentor} drew this for me once.`, 'Picture it.']) || ''));
    all(narr.replace(/^Picture /, 'I picture '));
    return out;
  }
  if (s.kind === 'cast' && s.data?.members?.length) {
    const [hub, ...rest] = s.data.members;
    out.push(think(fresh(ctx, [`${cap(hub.name)} is the hub. Everything else leans on it.`, `Everything goes through ${hub.name}.`, `Start from ${hub.name}. The rest hangs off it.`])));
    if (rest.length) out.push(think(`${listJoin(rest.slice(0, 3).map((m) => m.name))}. I'll meet them as I go. No need to memorise anything today.`));
    return out;
  }
  const cue = { figure: ['What does that look like?', 'Picture it.'], journey: ['Door to door, then.'], stats: ['How big is this thing?', 'How much code are we talking about?'], arch: ['Zoom out.'], tree: ["What's inside?"], deps: ['Who depends on it?'] }[s.kind];
  if (cue && k > 0) { const q = maybe(ctx, cue); if (q) out.push(think(q)); }
  all(narr);
  return out;
}

const wordsDur = (lines) => lines.reduce((t, l) => t + l.text.split(/\s+/).length / 2.5 + 0.45, 0) + 0.8;

/**
 * Build the story telling for every lesson. Mutates `bible` (episode schedule) and sets `lesson.story`.
 * Story scenes reuse the explainer's visuals (same data), with dialogue `lines` instead of one narration.
 */
export function tellStories(lessons, { a, plan, bible, world = null }) {
  schedule(bible, lessons);
  const c = bible.cast;
  const heroLabel = (plan.hero?.phrase || 'request').replace(/^(a|an|the)\s+/, '').replace(/^request for .*/, 'request');
  const done = [];
  const used = new Set(); // every line said this season, so nothing is said twice
  const defined = new Set(); // words already defined for the viewer this season
  const said = new Set(); // normalised lines already spoken this season
  lessons.forEach((l, li) => {
    const ep = bible.episodes[l.id];
    const rnd = seeded('story' + l.id + a.name);
    const set = world?.sets?.[l.id]?.name || null;
    // The callback is to a lesson this one needs (the beat sheet's order), so the story and the curriculum agree.
    const needed = done.filter((e) => (l.needs || []).includes(e.id) && !['overview', 'architecture', 'setup'].includes(e.kind));
    const ctx = { a, c, bible, rnd, heroLabel, used, defined, ep, l, world, set, question: plan.question, firstCode: true, lastTerminal: [...l.scenes].reverse().find((s) => s.kind === 'terminal'), callback: l.needs ? needed[needed.length - 1] || null : relatedEarlier(l, done) };
    const scenes = [];
    scenes.push({ kind: 'episode', move: 'motivate', title: `Episode ${ep.n}`, lines: [{ who: 'hero', text: speakNaturally(cardThought(l, ctx)) }], data: { set, n: ep.n, title: ep.title, day: ep.day, time: ep.time, season: bible.season.title, cast: ['hero', 'mentor', 'lead'].map((k) => ({ id: k, name: c[k].name, role: c[k].role, color: c[k].color })) } });
    let k = 0;
    for (const s of l.scenes) {
      const lines = linesFor(s, l, ctx, k++).filter((x) => x.text);
      // Take the explainer's visuals, not its authorship, audio or fingerprint: those belong to the explainer.
      const { by, audio, lead, fp, ...visual } = s;
      scenes.push({ ...visual, id: `${s.id}~s`, lines, narration: lines.map((x) => x.text).join(' ') });
    }
    // Episode ending: a hand-off to tomorrow, or the season's resolution on the last one.
    const last = scenes[scenes.length - 1];
    const tail = last.move === 'check' ? scenes[scenes.length - 2] : last;
    if (li === lessons.length - 1) tail.lines.push({ who: 'hero', text: `Friday, four o'clock. I ${bible.season.done.replace(/^shipped/, 'shipped')}. ${maybe(ctx, [`${c.mentor.name} didn't say anything. She just nodded.`, `${c.lead.name} merged it without a comment. I'll take that.`]) || ''}`.trim() });
    else if (l.next) {
      // a short exit: Friday is a little closer, and she knows a little more
      const x = maybe(ctx, [`${daysLeft(ep.day)} I think I could explain that to someone now.`, `${daysLeft(ep.day)} One more piece.`, 'Writing that down before I forget it.', 'That was the bit I was missing.', `I'll show ${c.mentor.name} tomorrow. See if I really get it.`, 'Okay. Next.', `Why didn't anyone explain it like that before?`]);
      if (x) tail.lines.push({ who: 'hero', text: speakNaturally(x) });
    }
    tail.narration = tail.lines.map((x) => x.text).join(' ');
    // A person who explained something yesterday says so instead of repeating it word for word.
    for (const s of scenes) {
      const kept = [];
      for (const ln of s.lines) {
        const key = ln.text.toLowerCase().replace(/[^a-z ]+/g, '').replace(/\s+/g, ' ').trim();
        if (ln.who !== 'narrator' && key.split(' ').length >= 4 && said.has(key)) {
          if (s.kind === 'code' && ln === s.lines[0]) kept.push({ who: ln.who, text: fresh(ctx, [`${s.data?.symbol || 'This one'} again. I know this one.`, `Same ${s.data?.symbol || 'code'} as before.`, `Old friend: ${s.data?.symbol || 'this'}.`]) });
          continue;
        }
        said.add(key);
        kept.push(ln);
      }
      if (kept.length) s.lines = kept;
      s.narration = s.lines.map((x) => x.text).join(' ');
    }
    for (const s of scenes) {
      s.dur = Math.round((Math.max(s.kind === 'episode' ? 5 : 4, wordsDur(s.lines)) + (s.pause || 0)) * 10) / 10;
      s.fp = sha1(JSON.stringify([s.kind, s.title, s.lines, s.data?.symbol || '', s.data?.lines || ''])).slice(0, 12);
    }
    l.story = { episode: ep, scenes, duration: Math.round(scenes.reduce((x, s) => x + s.dur, 0)) };
    done.push(l);
  });
  return bible;
}

/** A character's voice for the engine in use. Kokoro uses the bible's voice; other engines map by slot. */
export function voiceFor(person, voiceCfg) {
  if (!voiceCfg) return null;
  return { voice: person.voice || CAST_VOICES[person.id]?.voice || voiceCfg.voice, rate: (person.rate || 1) * (voiceCfg.rate || 1) };
}

export { posix, listJoin };
