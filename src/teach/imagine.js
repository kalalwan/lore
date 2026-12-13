// The imagine step: decide what machine explains an idea, then design it, then let the critic check
// it before anything is drawn.
//
// Stage 1 (imagine) asks only for the idea of the machine: what real object it is, which part stands
// for which idea, and what moves. It is cheap and is where most of the quality is decided, so it is
// asked for alone and judged before any geometry exists.
// Stage 2 (design) turns that idea into parts, rigs and beats in the catalogue's vocabulary.
// The critic checks the design; failures go back to the model once with the critic's notes.
//
// Without a model, built-in machines cover the mechanisms lore already knows (routing first);
// everything else keeps its existing figure.
import { routingMachine } from './machines/routing.js';
import { playerRollMachine } from './machines/playerRoll.js';
import { sha1 } from '../util.js';
import { validateMachine, critiqueMachine, catalogueText } from './machine.js';
import { CONCEPT_TEACH } from './taste.js';

// Bump when a built-in machine changes, so cached designs are rebuilt.
const MACHINES_VERSION = 3;

const BUILT_IN = {
  routing: (ctx) => routingMachine({ routes: ctx.labels, request: ctx.labels.find((l) => /^\/[a-z]/i.test(l) && !/[<{:?]/.test(l)), project: ctx.project }),
};

// Machines already imagined for ideas that show up under many names. Each has a test on the lesson and
// a reader that pulls its real names from the code; without both, it isn't used.
const KNOWN = [
  {
    id: 'player-roll',
    match: (lesson) => /blueprint|deferred|register/i.test(`${lesson.title} ${lesson.summary}`) && lesson.scenes.some((s) => s.kind === 'code' && /record|defer|blueprint/i.test(`${s.data.symbol} ${s.data.lines.join(' ')}`)),
    facts: (a) => {
      // a real blueprint from the repo: its name, url_prefix and the routes declared on it
      for (const [path, text] of a._texts || []) {
        const m = text.match(/(\w+)\s*=\s*Blueprint\(\s*["']([\w.-]+)["'][^)]*url_prefix\s*=\s*["']([^"']+)["']/);
        if (!m) continue;
        const routes = [...text.matchAll(new RegExp(`@${m[1]}\\.(?:route|get|post)\\(\\s*["']([^"']+)["']`, 'g'))].map((x) => x[1]);
        if (routes.length >= 2) return { blueprint: m[2], prefix: m[3], routes: [...new Set(routes)].slice(0, 4), from: path };
      }
      return null;
    },
    make: (f, a) => playerRollMachine({ ...f, project: a.name.toLowerCase() }),
  },
];

const IMAGINE_SYSTEM = `You invent physical machines that explain software ideas, for short animated lessons.
The object is the explanation: never boxes, arrows, layers or labelled diagrams. Pick a real, well-made machine,
tool or instrument whose working maps one-to-one onto the idea, so a reader recognises the machine and understands
the idea by watching it work. Earlier good choices: a cache key as a pin-tumbler lock (when every pin matches the
plug turns and no work is redone); render targets as a chest of drawers each as deep as its bytes; routing as a
railway yard worked from a switch tower (one lever per route, the points send each wagon down exactly one siding).
Reply with JSON only.`;

const DESIGN_SYSTEM = `You design isometric machine figures as JSON for a renderer with a fixed parts catalogue.
World units are about one pixel; x and y are the floor, z is up. One base plate (about 300 by 170, z 0, h 8) carries
everything; every other part sets "on" to the part it rests on. Build the real thing with many small parts that each
have a job (20 to 50 parts). Exactly one part is lit at rest: the thing to watch. Words appear only as names the code
really uses, on plaques, signs, labels or sheets. Motion is calm: rigs with keys at fractions of the scene (0 to 1),
eased. Beats set the card's readout (short, true, in the code's own terms) and hint. Reply with JSON only.`;

/** Facts the imaginer may use: names and numbers from the repo, never invented. */
function factsOf(lesson, a) {
  const c = lesson.concept;
  const codeScenes = lesson.scenes.filter((s) => s.kind === 'code');
  return {
    project: a.name,
    lesson: lesson.title,
    idea: c ? CONCEPT_TEACH[c.id]?.right || lesson.summary : lesson.summary,
    commonMistake: c ? CONCEPT_TEACH[c.id]?.guess || null : null,
    names: [...new Set([...(c?.labels || []), ...codeScenes.map((s) => s.data.symbol)].filter(Boolean))].slice(0, 12),
    params: c?.params || {},
    files: (lesson.deps || []).map((d) => d.path).slice(0, 6),
    code: codeScenes.slice(0, 2).map((s) => `${s.data.file}:${s.data.start}\n${s.data.lines.slice(0, 14).join('\n')}`),
  };
}

/**
 * Imagine and design a machine for a lesson. Returns { design, by, notes } or null.
 * `client` is an optional model client (src/llm.js); `onEvent` reports progress.
 */
export async function imagineMachine(lesson, { a, client = null, onEvent = () => {}, world = '' } = {}) {
  const facts = factsOf(lesson, a);
  const builtIn = lesson.concept && BUILT_IN[lesson.concept.id];
  if (builtIn) {
    const design = builtIn({ labels: lesson.concept.labels || [], project: a.name.toLowerCase() });
    const crit = critiqueMachine(design);
    return crit.ok ? { design, by: 'lore', notes: crit.issues } : null;
  }
  for (const k of KNOWN) {
    if (!k.match(lesson)) continue;
    const f = k.facts(a);
    if (!f) continue;
    const design = k.make(f, a);
    const crit = critiqueMachine(design);
    if (crit.ok) return { design, by: 'lore', notes: crit.issues, source: f.from };
  }
  if (!client) return null;
  // Stage 1: the idea of the machine, alone.
  onEvent({ type: 'imagine', title: lesson.title, stage: 'imagine' });
  const idea = await client.chatJSON([
    { role: 'system', content: IMAGINE_SYSTEM },
    { role: 'user', content: `Invent the machine for this lesson.${world ? `\n${world}` : ''}\nFacts from the code:\n${JSON.stringify(facts, null, 1).slice(0, 6000)}\nReturn {"object": "what it is, one line", "why": "why this machine fits the idea", "mapping": [{"idea": "...", "part": "..."}], "moves": "what moves and what that motion means, one sentence", "sequence": ["3 to 6 steps the machine goes through, each tied to the idea"]}` },
  ], { maxTokens: 900, temperature: 0.6 });
  if (!idea?.object || !Array.isArray(idea.mapping)) return null;
  // Stage 2: the design, from the idea.
  onEvent({ type: 'imagine', title: lesson.title, stage: 'design' });
  let design = null, notes = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const ask = attempt === 0
      ? `Design this machine.\nIdea: ${JSON.stringify(idea)}\nFacts: ${JSON.stringify({ names: facts.names, params: facts.params, project: facts.project })}\n${catalogueText()}\nReturn {"title", "concept", "object", "moves", "mapping", "narration": "2 to 4 spoken sentences describing the machine working, in the lesson's terms", "proof": {"q": "a new situation the learner can only answer with the idea, told at this machine", "right": "the answer", "wrong": "the common wrong idea, acted out", "other": "a third plausible answer"}, "camera": {"azimuth": -60, "elevation": 30}, "parts": [...], "rigs": [...], "beats": [...]}`
      : `The critic found problems. Fix them and return the whole design again.\nProblems:\n${notes.map((n) => `- ${n.rule}: ${n.note}`).join('\n')}\nYour design:\n${JSON.stringify(design).slice(0, 12000)}`;
    const out = await client.chatJSON([{ role: 'system', content: DESIGN_SYSTEM }, { role: 'user', content: ask }], { maxTokens: 4000, temperature: 0.3 });
    if (!out || typeof out !== 'object') continue;
    design = { kind: 'machine', version: 1, fig: 'Fig 1', ...out };
    const crit = critiqueMachine(design);
    notes = crit.issues;
    if (crit.ok && !notes.length) break;
    if (crit.ok && attempt === 1) break;
  }
  if (!design || validateMachine(design).length) return null;
  return { design, by: client.label, notes, idea };
}

/** A key for caching a lesson's machine: changes when the facts the machine is built from change. */
export function machineKey(lesson, a, brief = '') {
  return sha1(JSON.stringify([MACHINES_VERSION, brief, lesson.id, factsOf(lesson, a).names, lesson.concept?.params || null, lesson.deps?.map((d) => d.hash)])).slice(0, 12);
}
