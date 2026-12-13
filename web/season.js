// The scheduler: each learner's season is re-plotted around their constraint.
//
// This follows The Goal's five focusing steps, with understanding as the throughput:
//   1. Identify the constraint: the one idea this learner is stuck on, or the next one everything waits on.
//   2. Exploit it: the next episode is about that idea and nothing else.
//   3. Subordinate everything to it: the order of every other episode follows from it.
//   4. Elevate it: the learner proves the idea (the check). A wrong answer that matches the common
//      misconception sends them to the repair scene instead of onward.
//   5. Repeat: the constraint moves, and so does the plot.
//
// Everything is computed from the course (beats, needs) and this learner's answers, in the browser.

const checkOf = (l) => l.scenes.find((s) => s.kind === 'check')?.data || null;

/** Where this learner stands on one lesson. */
export function standing(l, p = {}) {
  const ck = checkOf(l);
  const a = ck ? p.answers?.[ck.quiz] : undefined;
  if (ck && a != null) {
    if (a === ck.answer) return { key: 'cleared', proven: true };
    const q = l.quiz?.[ck.quiz];
    return { key: 'repair', picked: q?.options?.[a] ?? null, misconception: ck.misconception != null && a === ck.misconception };
  }
  if (p.done) return { key: 'cleared', proven: false };
  return { key: 'open' };
}

/** How many lessons wait, directly or not, on each lesson. */
function blocking(lessons) {
  const kids = new Map(lessons.map((l) => [l.id, []]));
  for (const l of lessons) for (const n of l.needs || []) kids.get(n)?.push(l.id);
  const memo = new Map();
  const reach = (id) => {
    if (memo.has(id)) return memo.get(id);
    const s = new Set();
    for (const k of kids.get(id) || []) { s.add(k); for (const x of reach(k)) s.add(x); }
    memo.set(id, s);
    return s;
  };
  return new Map(lessons.map((l) => [l.id, reach(l.id)]));
}

/**
 * Plot this learner's season. Returns { constraint, why, episodes: [{ lesson, n, status, why }] } where
 * status is 'aired' (cleared), 'repair', 'now' (the constraint), 'next' or 'later'.
 */
export function plotSeason(course, prog = {}, order = course.lessons) {
  const lessons = order;
  const by = new Map(lessons.map((l) => [l.id, l]));
  const st = new Map(lessons.map((l) => [l.id, standing(l, prog[l.id])]));
  const waits = blocking(lessons);
  const cleared = new Set(lessons.filter((l) => st.get(l.id).key === 'cleared').map((l) => l.id));
  const ready = (l, done) => (l.needs || []).every((n) => done.has(n) || !by.has(n));
  const titleOf = (id) => by.get(id)?.title || id;
  const reason = (l, done) => {
    const s = st.get(l.id);
    if (s.key === 'repair') return s.misconception ? `You picked "${s.picked}", the most common first guess. This episode goes back to ${l.beat?.set || 'the scene'} and plays that guess out.` : `You picked "${s.picked}". This episode goes back over it.`;
    const w = [...waits.get(l.id)].filter((x) => !done.has(x));
    if (w.length) return `${w.length === 1 ? `${titleOf(w[0])} waits` : `${w.length} later episodes wait`} on this idea.`;
    return 'Nothing else is waiting on it, so it can come whenever you like.';
  };
  // pick the constraint among what is open: a repair first, then what holds up the most, then course order
  const pick = (open, done) => {
    const fix = open.find((l) => st.get(l.id).key === 'repair');
    if (fix) return fix;
    const can = open.filter((l) => ready(l, done));
    const pool = can.length ? can : open;
    return [...pool].sort((x, y) => [...waits.get(y.id)].filter((k) => !done.has(k)).length - [...waits.get(x.id)].filter((k) => !done.has(k)).length || lessons.indexOf(x) - lessons.indexOf(y))[0];
  };
  const episodes = lessons.filter((l) => cleared.has(l.id)).map((l, i) => ({ lesson: l, n: i + 1, status: 'aired', proven: st.get(l.id).proven }));
  let open = lessons.filter((l) => !cleared.has(l.id));
  const done = new Set(cleared);
  let first = null;
  while (open.length) {
    const l = pick(open, done);
    const why = reason(l, done);
    const k = episodes.length - cleared.size; // 0 for the constraint, 1 for the episode after it, ...
    const status = st.get(l.id).key === 'repair' ? 'repair' : k === 0 ? 'now' : k === 1 ? 'next' : 'later';
    episodes.push({ lesson: l, n: episodes.length + 1, status, why });
    if (!first) first = episodes[episodes.length - 1];
    done.add(l.id);
    open = open.filter((x) => x !== l);
  }
  return { constraint: first?.lesson || null, why: first?.why || '', repair: first?.status === 'repair', episodes };
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
/** The day an episode falls on in a season of n episodes (Monday to Friday, like the bible). */
export const dayOf = (n, total) => DAYS[Math.min(4, Math.floor(((n - 1) * 5) / Math.max(1, total)))];

/** The scenes that repair a missed idea: the wrong idea played out, the machine, and the check again. */
export function repairScenes(scenes) {
  const pickOne = (kinds) => scenes.find((s) => kinds.includes(s.kind));
  if (scenes.some(s => s.kind === 'motion')) return scenes.filter(s => s.kind === 'motion' || s.kind === 'check').slice(-3);
  if (scenes.some(s => s.data?.route)) return scenes.filter(s => s.kind === "code" || s.kind === "check").slice(-3);
  return [pickOne(['contrast']), pickOne(['machine', 'figure', 'journey']), pickOne(['check'])].filter(Boolean);
}
