// The beat sheet: the one record every part of lore writes into, so they work as one.
//
// A beat is one lesson seen from every side at once:
//   idea          what has to be understood (curriculum)
//   misconception the wrong idea people really bring (curriculum)
//   crisis        the moment in the story that can only be solved by understanding it (showrunner)
//   asks          the question the mentor asks instead of explaining (showrunner)
//   set, machine  where in the world it happens, and the machine installed there (production design)
//   proof         a new situation only the idea can answer, whose wrong option is the misconception (check)
//   repair        the scene that replays the misconception and shows it fail (for a wrong answer)
//   needs         the beats that must land first (curriculum)
//
// A beat is publishable only when its columns agree. The unison critic checks that, and fixes what it
// can: most often a check that tests trivia instead of the idea, which it replaces with a proof that
// acts out the misconception. Everything here is deterministic: a model can improve a column, but the
// critic decides whether the row holds together.
import { CONCEPT_TEACH, PROOFS } from './taste.js';
import { seeded, shuffle } from '../util.js';
import { fingerprint, sceneDuration } from '../plan.js';

const STOP = new Set('the a an and or of to in on at for is are be it its this that with as by from into once each every one not no do does what which when how who why then than there their them they you your any all only just'.split(' '));
const words = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9_ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 5)));
const overlap = (a, b) => { const B = words(b); return [...words(a)].filter((w) => B.has(w)).length; };

// Ideas that only make sense once another has landed. Written down, like the rest of the taste.
const CONCEPT_NEEDS = {
  middleware: ['routing'], auth: ['middleware', 'routing'], ratelimit: ['middleware', 'routing'], retry: ['queue'],
  pool: ['storage', 'concurrency'], queue: ['concurrency'], scheduler: ['queue'], state: ['events'], cache: ['storage'],
};

/**
 * Which lessons must land before which. The big picture comes first. A mechanism needs the mechanisms it
 * is built on (CONCEPT_NEEDS); a topic or deep dive needs the mechanisms its code keeps using.
 */
const KEYWORDS = { routing: /\broute|url_rule|url_map|endpoint/gi, events: /\bsignal|\bemit|\bsubscri|\bevent/gi, auth: /\bsession|\blogin|\bauth|permission/gi, cli: /\bcommand|\bclick\.|argparse/gi, cache: /\bcache/gi, storage: /\bmodel|\bquery|\bsave\(/gi, middleware: /middleware|before_request|after_request|\bnext\(/gi, queue: /\bqueue|\bworker|\bjob\b/gi };

export function needsOf(lessons, concepts = [], { earlierOnly = true } = {}) {
  const byConcept = new Map(lessons.filter((l) => l.concept).map((l) => [l.concept.id, l.id]));
  const textRe = new Map(concepts.map((c) => [c.id, KEYWORDS[c.id] || c.text]));
  const out = {};
  lessons.forEach((l, i) => {
    const earlier = new Set(earlierOnly ? lessons.slice(0, i).map((x) => x.id) : lessons.map((x) => x.id));
    if (l.kind === 'overview' || l.id.startsWith('guided-')) { out[l.id] = []; return; }
    if (l.kind === 'setup' || l.kind === 'architecture') { out[l.id] = earlier.has('overview') ? ['overview'] : []; return; }
    const base = earlier.has('architecture') ? ['architecture'] : earlier.has('overview') ? ['overview'] : [];
    if (l.track === 'lab') { out[l.id] = []; return; }
    if (l.id === 'impact') { out[l.id] = earlier.has('overview') ? ['overview'] : []; return; }
    if (l.kind === 'flow') { out[l.id] = base; return; }
    let deeper = [];
    if (l.concept) deeper = (CONCEPT_NEEDS[l.concept.id] || []).map((c) => byConcept.get(c)).filter(Boolean);
    else {
      // count how often each mechanism shows up in this lesson's code; the ones it keeps using come first
      const code = l.scenes.map(s => s.source || (s.kind === 'code' && s.data)).filter(Boolean).map(d => `${d.symbol || ''}\n${d.lines.join('\n')}`).join('\n') + `\n${l.title}`;
      deeper = [...byConcept].map(([cid, lid]) => { const re = textRe.get(cid); return { lid, n: re ? (code.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length : 0 }; })
        .filter((x) => x.n >= 3).sort((x, y) => y.n - x.n).slice(0, 2).map((x) => x.lid);
    }
    out[l.id] = [...base, ...deeper.filter((id) => earlier.has(id) && id !== l.id)];
  });
  return out;
}

// The everyday moment that makes someone need a lesson, without the cast (the story adds the names).
function crisisOf(l, set) {
  const t = CONCEPT_TEACH[l.concept?.id];
  if (t?.incident) return t.incident;
  if (l.kind === 'overview') return `First morning. Nobody has explained what this place is for.`;
  if (l.kind === 'setup') return `It has to be running before lunch, and nothing starts.`;
  if (l.kind === 'architecture') return `Every change seems to touch a different part, and nobody has drawn the map.`;
  if (l.kind === 'flow') return `Something goes wrong between the door and the answer, and nobody can say where.`;
  if (l.kind === 'module') return `The first real change lands in ${l.title}, and review is tomorrow.`;
  return `${l.title} keeps coming up, and guessing has stopped working. The answer is at ${set}.`;
}

const scene = (l, kind) => l.scenes.find((s) => s.kind === kind);

/**
 * The curriculum agent's say in the order: within each track, a lesson moves after the lessons it needs
 * (a stable sort, so lore's own order is kept wherever nothing depends on it). Mutates the plan.
 */
export function orderByNeeds(plan, concepts = []) {
  const needs = needsOf(plan.lessons, concepts, { earlierOnly: false });
  const byId = new Map(plan.lessons.map((l) => [l.id, l]));
  for (const t of plan.tracks) {
    const ids = [...t.lessons];
    const placed = [];
    const visit = (id, stack = new Set()) => {
      if (placed.includes(id) || stack.has(id) || !ids.includes(id)) return;
      stack.add(id);
      for (const n of needs[id] || []) visit(n, stack);
      placed.push(id);
    };
    for (const id of ids) visit(id);
    t.lessons = placed;
  }
  const order = plan.tracks.flatMap((t) => t.lessons);
  plan.lessons.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  order.forEach((id, i) => { const l = byId.get(id); const nx = byId.get(order[i + 1]); if (l) l.next = nx ? { id: nx.id, title: nx.title } : null; });
  return plan;
}

/** Build a lesson's beat from what every part of lore produced for it. */
function beatOf(l, { world, needs }) {
  const t = CONCEPT_TEACH[l.concept?.id];
  const contrast = scene(l, 'contrast');
  const predict = scene(l, 'predict');
  const check = scene(l, 'check');
  const machine = l.machine || null;
  const set = world?.sets?.[l.id]?.name || null;
  const q = check ? l.quiz?.[check.data.quiz] : null;
  return {
    id: l.id,
    title: l.title,
    idea: t?.right || contrast?.data?.right || l.scenes.find((x) => x.kind === 'machine')?.data?.machine?.concept || l.summary,
    misconception: t?.guess || contrast?.data?.wrong || null,
    crisis: crisisOf(l, set || 'the right place'),
    asks: predict?.data?.question || null,
    set,
    machine: machine ? { object: machine.object, mapping: machine.mapping, by: machine.by } : null,
    proof: q ? { q: q.q, right: q.options[q.answer], wrong: q.misconception != null ? q.options[q.misconception] : null, quiz: check.data.quiz } : null,
    repair: contrast ? { scene: l.scenes.indexOf(contrast) } : null,
    needs: needs[l.id] || [],
    orientation: ['overview', 'setup', 'architecture', 'flow', 'module'].includes(l.kind),
  };
}

/** A proof for a lesson: from the machine's design when it brings one, else from the written taste. */
function proofFor(l, proofs = {}) {
  if (proofs[l.id]?.q) return proofs[l.id];
  const d = l.scenes.find((s) => s.kind === 'machine')?.data?.machine;
  if (d?.proof?.q && d.proof.right && d.proof.wrong) return d.proof;
  return PROOFS[l.concept?.id] || null;
}

/** Replace the lesson's check with a proof. The wrong option is the misconception, so a wrong answer is diagnostic. */
function installProof(l, proof) {
  const rnd = seeded('proof' + l.id);
  const opts = [proof.right, proof.wrong, proof.other].filter(Boolean);
  const shuffled = shuffle(opts, rnd);
  const item = { q: proof.q, options: shuffled, answer: shuffled.indexOf(proof.right), misconception: shuffled.indexOf(proof.wrong), explain: proof.explain || 'It acts out the idea in a new situation. The wrong answer is the common first guess.', proof: true };
  l.quiz = [...(l.quiz || []).filter((x) => !x.proof), item];
  const qi = l.quiz.length - 1;
  const at = l.scenes.findIndex((s) => s.kind === 'check');
  const sc = { id: at >= 0 ? l.scenes[at].id : `${l.id}#${l.scenes.length}`, kind: 'check', move: 'check', title: 'Check yourself', narration: `Before you go: ${proof.q.charAt(0).toLowerCase()}${proof.q.slice(1)}`, data: { q: item.q, options: item.options, answer: item.answer, explain: item.explain, quiz: qi, misconception: item.misconception }, pause: 1.5 };
  sc.dur = sceneDuration(sc);
  sc.fp = fingerprint(sc);
  if (at >= 0) l.scenes[at] = sc; else l.scenes.push(sc);
}

/**
 * The unison critic: does every column of the beat agree with the others? Returns [{ rule, ok, note }].
 */
export function critiqueBeat(b, { order }) {
  const out = [];
  const rule = (id, ok, note) => out.push({ rule: id, ok: !!ok, note });
  rule('idea', b.idea, b.idea ? 'The idea is written down.' : 'There is no idea to teach.');
  if (b.orientation) {
    rule('crisis', b.crisis, 'The story opens on a problem.');
    rule('proof-present', b.proof, b.proof ? 'The check asks something this lesson showed.' : 'There is no check.');
    const late = b.needs.filter((n) => order.indexOf(n) > order.indexOf(b.id));
    rule('needs-first', !late.length, late.length ? `Needs ${late.join(', ')}, which comes later.` : b.needs.length ? 'Builds on the lesson before it.' : 'Needs nothing before it.');
    return out;
  }
  rule('crisis', b.crisis && b.asks, b.asks ? 'The story opens on a problem, and the mentor asks a question before explaining.' : 'The mentor explains without first asking the learner to think.');
  if (b.machine) rule('machine-in-world', b.set, b.set ? `The ${b.machine.object.toLowerCase()} is installed at ${b.set}.` : 'The machine has no place in the world.');
  const proofText = b.proof ? `${b.proof.q} ${b.proof.right}` : '';
  const target = `${b.idea} ${b.misconception || ''} ${(b.machine?.mapping || []).map((m) => m.idea).join(' ')}`;
  const tests = b.proof && overlap(proofText, target) >= 2;
  rule('proof-tests-idea', tests, !b.proof ? 'There is no check.' : tests ? 'The check asks the learner to use the idea in a new situation.' : `The check asks "${b.proof.q}", which does not need the idea to answer.`);
  if (b.misconception) {
    rule('proof-diagnoses', b.proof?.wrong, b.proof?.wrong ? 'Choosing the common first guess is one of the wrong answers, so a miss says exactly what to repair.' : 'A wrong answer would not say which idea is missing.');
    rule('repair-ready', b.repair, b.repair ? 'A scene replays the wrong idea and shows it fail.' : 'Nothing to replay if the check is missed.');
  }
  const late = b.needs.filter((n) => order.indexOf(n) > order.indexOf(b.id));
  rule('needs-first', !late.length, late.length ? `Needs ${late.join(', ')}, which comes later.` : b.needs.length ? `Builds on ${b.needs.length === 1 ? 'one earlier lesson' : `${b.needs.length} earlier lessons`}.` : 'Needs nothing before it.');
  return out;
}

/**
 * Write the beat sheet for a course, let the critic check every row, and make the fixes it can.
 * Mutates lessons (proof installed, `beat` and `needs` set). Returns the sheet.
 */
export function writeBeats(lessons, { world, concepts = [], proofs = {} }) {
  const needs = needsOf(lessons, concepts);
  const order = lessons.map((l) => l.id);
  const sheet = [];
  for (const l of lessons) {
    let b = beatOf(l, { world, needs });
    let rules = critiqueBeat(b, { order });
    const fixes = [];
    const bad = (id) => rules.some((r) => r.rule === id && !r.ok);
    if (bad('proof-tests-idea') || bad('proof-diagnoses')) {
      const proof = proofFor(l, proofs);
      if (proof) {
        installProof(l, proof);
        fixes.push(b.proof ? `Replaced the check "${b.proof.q}" with one that needs the idea.` : 'Added a check that needs the idea.');
        b = beatOf(l, { world, needs });
        rules = critiqueBeat(b, { order });
      }
    }
    l.needs = b.needs;
    l.beat = { ...b, rules, fixes, ok: rules.every((r) => r.ok) };
    sheet.push(l.beat);
  }
  return sheet;
}

/** Rows whose check doesn't test the idea and that lore has no written proof for: work for a model. */
export const needsProof = (sheet, lessons) => sheet.filter((b) => b.rules.some((r) => r.rule === 'proof-tests-idea' && !r.ok) && !proofFor(lessons.find((l) => l.id === b.id)));

/** Ask a model for a proof: a new situation only the idea answers, with the misconception as a wrong option. */
export async function writeProof(client, b, lesson) {
  const code = lesson.scenes.filter((s) => s.kind === 'code').slice(0, 2).map((s) => `${s.data.file}:${s.data.start}\n${s.data.lines.slice(0, 12).join('\n')}`).join('\n\n');
  const out = await client.chatJSON([
    { role: 'system', content: 'You write one check question for a lesson. It must put the learner in a small new situation that they can only answer by using the lesson\'s idea: never ask which file defines something or what a function is called. One wrong option must be the common wrong idea, acted out. Reply with JSON only.' },
    { role: 'user', content: `Lesson: ${b.title}\nIdea: ${b.idea}\nCommon wrong idea: ${b.misconception || 'unknown: invent the most likely one'}\nWhere it happens: ${b.set || ''}\nCode:\n${code}\nReturn {"q": "...", "right": "...", "wrong": "the wrong idea, acted out", "other": "a third plausible answer", "misconception": "the wrong idea in one sentence"}` },
  ], { maxTokens: 600, temperature: 0.3 });
  return out?.q && out.right && out.wrong ? out : null;
}
