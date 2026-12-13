// A simulated classroom, after MiroFish's idea of letting generated personas react to material before
// it ships. Three learners with different backgrounds "watch" a lesson scene by scene and note where
// they would get lost. Nothing here calls a model: each learner is a set of things they already know,
// and the walk-through tracks what the lesson has shown so far.
import { GLOSSARY } from './taste.js';

const LANG_DOMAIN = { Python: 'python', Go: 'go', JavaScript: 'javascript', TypeScript: 'javascript', Rust: 'rust', Ruby: 'ruby', Java: 'java', Kotlin: 'java' };
const OTHER = { Python: 'JavaScript', JavaScript: 'Python', TypeScript: 'Python', Go: 'Java', Rust: 'C++', Java: 'Go', Ruby: 'Python', Kotlin: 'Python' };

export function personas({ a, arch, audience = '' }) {
  const lang = a.languages?.[0]?.lang || 'the main language';
  const dom = LANG_DOMAIN[lang] || 'lang';
  const fw = (a.name || '').toLowerCase();
  const web = arch === 'web';
  const list = [
    { id: 'newcomer', name: `New to ${lang}`, about: `Knows how to program, but not ${lang} or ${web ? 'web servers' : 'this kind of project'}.`, knows: new Set(['general']) },
    { id: 'switcher', name: `Coming from ${OTHER[lang] || 'another language'}`, about: `Experienced${web ? ' with web backends' : ''}, new to ${lang}.`, knows: new Set(['general', ...(web ? ['web'] : [])]) },
    { id: 'veteran', name: `${lang} veteran`, about: `Fluent in ${lang}${web ? ' and web frameworks' : ''}, new to this repo.`, knows: new Set(['general', dom, 'web', fw]) },
  ];
  const aud = String(audience).toLowerCase();
  const target = /senior|experienced|staff|principal|veteran/.test(aud) ? 'switcher' : 'newcomer';
  return { list, target };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termRe = (w) => new RegExp(`\\b${esc(w)}(s|es)?\\b`, 'i');
const tokens = (s) => String(s || '').match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
// Only names that look like code (snake_case, camelCase) count; plain words like "route" are fine to hear.
export const codeLike = (n) => n.length >= 5 && (/_/.test(n.replace(/^_+|_+$/g, '')) || /[a-z][A-Z]/.test(n));
const WORDS = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

// What a scene puts on screen: names the learner can see while hearing about them.
function visible(scene) {
  const d = scene.data || {};
  const out = [scene.title, d.symbol, d.file, d.hero, d.token, d.question, d.reveal, ...(d.options || []), ...(d.lines || []), ...(d.items || []), ...(d.labels || []),
    ...(d.members || []).flatMap((m) => [m.name, m.role]), d.lead, d.wrong, d.right, ...(d.stops || []).flatMap((s) => [s.label, s.path, s.sub]), ...(d.ins || []).map((m) => m.name), ...(d.outs || []).map((m) => m.name),
    ...(d.files || []).map((f) => f.path), ...(d.steps || []).map((s) => s.cmd)];
  return out.filter(Boolean).join(' \n ');
}

/**
 * Walk a telling (a list of scenes with `narration` or `lines`) as each learner.
 * `names` are the project's own identifiers; hearing one before it has appeared on screen is confusing for everyone.
 */
export function simulate(scenes, { a, arch, audience, names }) {
  const { list, target } = personas({ a, arch, audience });
  const defined = new Set();
  const seen = new Set();
  const findings = Object.fromEntries(list.map((p) => [p.id, []]));
  let t = 0, lastActive = 0;
  scenes.forEach((s, i) => {
    const text = s.lines ? s.lines.map((l) => l.text).join(' ') : s.narration || '';
    for (const w of tokens(visible(s))) if (names.has(w)) seen.add(w);
    const fresh = [...new Set(tokens(text))].filter((w) => names.has(w) && !seen.has(w));
    const jargon = [];
    for (const [w, g] of Object.entries(GLOSSARY)) {
      if (!termRe(w).test(text)) continue;
      const defHere = text.toLowerCase().includes(g.def.toLowerCase());
      if (defHere) defined.add(w);
      if (!defined.has(w)) jargon.push({ w, g });
      defined.add(w);
    }
    const wps = WORDS(text) / Math.max(1, s.dur - (s.pause || 0) - 0.6);
    for (const p of list) {
      const lost = jargon.filter((j) => !p.knows.has(j.g.domain));
      const f = findings[p.id];
      for (const j of lost) f.push({ i, t, kind: 'jargon', term: j.w, note: `Hears "${j.w}" with no explanation.` });
      for (const n of fresh) f.push({ i, t, kind: 'unseen', term: n, note: `Hears "${n}" before it appears on screen.` });
      if (lost.length + fresh.length >= 4) f.push({ i, t, kind: 'overload', note: `${lost.length + fresh.length} new names in one scene.` });
      if (wps > 3.3 && p.id !== 'veteran') f.push({ i, t, kind: 'pace', note: 'Too many words for the time on screen.' });
    }
    if (['predict', 'check', 'contrast'].includes(s.move)) lastActive = t + s.dur;
    else if (t + s.dur - lastActive > 80) { for (const p of list) findings[p.id].push({ i, t, kind: 'drift', note: 'Over 80 seconds without being asked to think.' }); lastActive = t + s.dur; }
    t += s.dur;
  });
  return {
    target,
    learners: list.map((p) => {
      const f = findings[p.id];
      return { id: p.id, name: p.name, about: p.about, lost: f, score: Math.max(0, 100 - f.reduce((x, y) => x + (y.kind === 'jargon' || y.kind === 'unseen' ? 8 : 6), 0)) };
    }),
  };
}
