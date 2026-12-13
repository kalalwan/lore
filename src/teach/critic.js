// The critic: checks a telling against the written teaching rules, runs it past the simulated
// classroom, applies the fixes it safely can, and records a report the app shows next to the lesson.
import { RULES, GLOSSARY, MOVES } from './taste.js';
import { simulate, personas, codeLike } from './classroom.js';

const namesCache = new WeakMap();
function projectNames(a) {
  if (!a) return new Set();
  if (namesCache.has(a)) return namesCache.get(a);
  const set = new Set();
  for (const f of a.files || []) for (const s of f.symbols || []) if (codeLike(s.name)) set.add(s.name);
  namesCache.set(a, set);
  return set;
}

function beatsOf(scenes) {
  return scenes.map((s) => ({ move: s.move, kind: s.kind, dur: s.dur, data: s.data, text: s.lines ? s.lines.map((l) => l.text).join(' ') : s.narration }));
}

export function checkRules(scenes, { style = 'explainer', hasQuiz = false, explainerTotal = 0 } = {}) {
  const beats = beatsOf(scenes);
  const L = { beats, total: beats.reduce((x, b) => x + b.dur, 0), hasQuiz, explainerTotal };
  return RULES.filter((r) => r.applies === 'both' || r.applies === style).map((r) => {
    const note = r.check(L);
    return { id: r.id, text: r.text, ok: !note, note: note || null };
  });
}

// Fix: the first time a term the target learner doesn't know is heard, say what it means.
function defineJargon(scenes, target, knows) {
  const fixes = [];
  const done = new Set();
  for (const s of scenes) {
    if (s.by || s.kind === 'motion') continue; // narration written by a model is left as written
    for (const [w, g] of Object.entries(GLOSSARY)) {
      if (done.has(w) || knows.has(g.domain)) continue;
      const re = new RegExp(`\\b(an?|the)?\\s?(${w})(s|es)?\\b`, 'i');
      const text = s.narration || '';
      const m = text.match(re);
      if (!m) continue;
      done.add(w);
      if (text.toLowerCase().includes(g.def)) continue;
      // Add the definition as its own short sentence right after the one that uses the term,
      // so docstring lists and clauses are never broken up.
      const at = m.index + m[0].length;
      const end = text.slice(at).search(/[.!?](\s|$)/);
      const cut = end >= 0 ? at + end + 1 : text.length;
      s.narration = `${text.slice(0, cut)} ${cap(article(w))} ${w} is ${g.def}.${text.slice(cut)}`.replace(/\s+/g, ' ').trim();
      fixes.push({ scene: s.id, kind: 'define', term: w, note: `Defined "${w}" the first time it is heard.` });
    }
  }
  return fixes;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

/**
 * Review one telling. With fix=true, applies safe automatic fixes first (only to built-in narration).
 * Returns { score, rules, classroom, fixes, moves }.
 */
export function reviewTelling(scenes, ctx, { style = 'explainer', fix = false, hasQuiz = false, explainerTotal = 0 } = {}) {
  const fixes = [];
  if (fix && style === 'explainer') {
    const { list, target } = personas(ctx);
    const knows = list.find((p) => p.id === target).knows;
    fixes.push(...defineJargon(scenes, target, knows));
  }
  if (fixes.length && ctx.durOf) for (const s of scenes) s.dur = ctx.durOf(s);
  const rules = checkRules(scenes, { style, hasQuiz, explainerTotal });
  const sim = simulate(scenes, { ...ctx, names: projectNames(ctx.a) });
  const target = sim.learners.find((l) => l.id === sim.target);
  const rulesScore = rules.filter((r) => r.ok).length / Math.max(1, rules.length);
  const score = Math.round(rulesScore * 60 + (target?.score ?? 100) * 0.4);
  return {
    style, score, fixes,
    rules,
    classroom: { target: sim.target, learners: sim.learners.map((l) => ({ ...l, lost: l.lost.slice(0, 8) })) },
    moves: scenes.map((s) => s.move),
  };
}

/** Review the explainer telling while the planner builds it (fixes applied, then durations recomputed by the caller). */
export function review(lesson, ctx) {
  const r = reviewTelling(lesson.scenes, ctx, { style: 'explainer', fix: true, hasQuiz: !!lesson.quiz?.length });
  lesson.review = { explainer: r };
  return r;
}

export { MOVES };
