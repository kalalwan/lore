// The curriculum is the team lead's say over the course: which lessons exist, what they're called,
// what gets extra attention, and who the audience is. It's edited from the TUI by typing instructions,
// which a local model (or a small rule-based parser when there's no model) turns into edit operations.
import { slug, listJoin } from './util.js';

export function emptyCurriculum() {
  return { direction: { audience: '', focus: '', tone: '', notes: '' }, style: 'explainer', lessons: {}, custom: [] };
}

function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

export function findLesson(lessons, ref) {
  const n = String(ref || '').trim().match(/^#?(\d{1,3})$/);
  if (n) return lessons[Number(n[1]) - 1] || null;
  const r = norm(ref).replace(/\b(the|lesson|module|deep dive|on|about)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!r) return null;
  return lessons.find((l) => norm(l.title) === r || norm(l.id) === r)
    || lessons.find((l) => norm(l.title).includes(r) || r.includes(norm(l.title)))
    || lessons.find((l) => norm(l.id).includes(r))
    || null;
}

const TRACK_WORDS = { start: /^(day one|the basics|basics|getting started|start)$/, mechanisms: /^(how it works|mechanisms?|concepts?)$/, modules: /^(deep dives?|all deep dives|modules?|all modules)$/, custom: /^(your topics|custom|my topics)$/ };
function trackOf(lessons, ref) {
  const r = norm(ref).replace(/^(the|all( the)?)\s+/, '').replace(/\s+(track|lessons)$/, '');
  const id = Object.keys(TRACK_WORDS).find((k) => TRACK_WORDS[k].test(r));
  return id ? lessons.filter((l) => l.track === id) : [];
}

/** Rule-based reading of an instruction, used when no local model is running. */
export function parseInstruction(text, lessons) {
  const ops = [];
  const misses = [];
  const clauses = String(text).split(/\s*(?:[;\n]|,\s*(?=(?:and\s+)?(?:skip|drop|remove|cut|hide|keep|restore|add|include|cover|rename|focus|audience|tone|make|move|put|explain|note)\b)|\.\s+|\band\s+(?=(?:skip|drop|remove|add|include|rename|focus|make|move|put|keep)\b))\s*/i).map((c) => c.trim()).filter(Boolean);
  for (const c of clauses) {
    let m;
    const styleClause = /\b(?:story|stories|audio drama|drama|characters|plot|explainer|plain narration)\b/i.test(c) && !/^(?:please\s+)?(?:add|include|cover|explain|teach|rename|in|for)\b/i.test(c);
    if (styleClause) {
      const off = /\bexplainer\b|plain narration|\b(?:no|not|without|drop|skip|remove)\s+(?:the\s+|a\s+)?(?:story|stories|characters|plot|drama)\b/i.test(c);
      ops.push({ op: 'style', style: off ? 'explainer' : 'story' });
    } else if ((m = c.match(/^(?:please\s+)?(?:skip|drop|remove|cut|hide|leave out)\s+(.+?)$/i))) {
      const refs = m[1].split(/\s*(?:,|\band\b)\s*/);
      for (const r of refs) {
        const tr = trackOf(lessons, r);
        if (tr.length) { for (const l of tr) ops.push({ op: 'skip', id: l.id }); continue; }
        const range = r.match(/^(\d+)\s*(?:-|to)\s*(\d+)$/);
        if (range) { for (let k = +range[1]; k <= +range[2]; k++) if (lessons[k - 1]) ops.push({ op: 'skip', id: lessons[k - 1].id }); continue; }
        const l = findLesson(lessons, r); if (l) ops.push({ op: 'skip', id: l.id }); else misses.push(r);
      }
    } else if ((m = c.match(/^(?:keep|restore|bring back|unskip)\s+(.+)$/i))) {
      const l = findLesson(lessons, m[1]); if (l) ops.push({ op: 'keep', id: l.id }); else misses.push(m[1]);
    } else if ((m = c.match(/^rename\s+(.+?)\s+(?:to|as)\s+(.+)$/i))) {
      const l = findLesson(lessons, m[1]); if (l) ops.push({ op: 'rename', id: l.id, title: m[2].replace(/^["']|["']$/g, '') }); else misses.push(m[1]);
    } else if ((m = c.match(/^(?:add|include|cover|explain|teach|make)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:lesson|video|section)?\s*(?:about|on|covering|for|explaining)?\s+(.+)$/i)) && !/^make it\b/i.test(c)) {
      const title = m[1].replace(/^(how|what|why)\s+/i, (x) => x).replace(/[.!]$/, '');
      ops.push({ op: 'add', title: title.charAt(0).toUpperCase() + title.slice(1), query: title });
    } else if ((m = c.match(/^(?:the\s+)?audience\s*(?:is|:)?\s*(.+)$/i)) || (m = c.match(/^(?:it'?s\s+)?for\s+(new\s+.+|junior.+|senior.+|backend.+|frontend.+|.+engineers?|.+developers?|.+hires?|.+grads?|.+interns?)$/i))) {
      ops.push({ op: 'direction', audience: m[1] });
    } else if ((m = c.match(/^(?:focus|emphasi[sz]e|concentrate)\s+(?:on\s+)?(.+)$/i))) {
      ops.push({ op: 'direction', focus: m[1] });
    } else if ((m = c.match(/^(?:tone\s*:?|make it|keep it|sound)\s+(.+)$/i))) {
      ops.push({ op: 'direction', tone: m[1] });
    } else if ((m = c.match(/^(?:move|put)\s+(.+?)\s+(?:first|to the (?:start|top|front)|earlier)$/i))) {
      const l = findLesson(lessons, m[1]); if (l) ops.push({ op: 'move', id: l.id, to: 'first' }); else misses.push(m[1]);
    } else if ((m = c.match(/^(?:move|put)\s+(.+?)\s+(?:last|to the (?:end|bottom)|later)$/i))) {
      const l = findLesson(lessons, m[1]); if (l) ops.push({ op: 'move', id: l.id, to: 'last' }); else misses.push(m[1]);
    } else if ((m = c.match(/^(?:in|for)\s+(.+?)[,:]\s+(.+)$/i)) && findLesson(lessons, m[1])) {
      ops.push({ op: 'note', id: findLesson(lessons, m[1]).id, text: m[2] });
    } else if (c.length > 3) {
      ops.push({ op: 'direction', notes: c });
    }
  }
  return { ops, misses };
}

const AGENT_SYSTEM = `You help a tech lead shape an onboarding course about their codebase.
You receive the current lesson list and an instruction. Turn the instruction into edit operations.
Operations:
- {"op":"skip","id":"<lesson id>"} remove a lesson from the course
- {"op":"keep","id":"<lesson id>"} restore a skipped lesson
- {"op":"rename","id":"<lesson id>","title":"New title"}
- {"op":"add","title":"Lesson title","query":"keywords to find the code"} a new lesson about a topic
- {"op":"note","id":"<lesson id>","text":"what this lesson should emphasise"}
- {"op":"move","id":"<lesson id>","to":"first"|"last"}
- {"op":"direction","audience":"...","focus":"...","tone":"...","notes":"..."} course-wide guidance (include only the fields that change)
- {"op":"style","style":"story"|"explainer"} how lessons open by default: a story with recurring characters, or a narrated explainer (both are always built)
Use only lesson ids from the list. Reply with JSON: {"ops":[...],"reply":"one short sentence saying what you changed"}.`;

export async function agentInstruction(client, text, lessons, project) {
  const list = lessons.map((l) => ({ id: l.id, title: l.title, track: l.track, skipped: !!l.skipped }));
  const out = await client.chatJSON([
    { role: 'system', content: AGENT_SYSTEM },
    { role: 'user', content: `Project: ${project.name} — ${project.description || ''}\nLessons:\n${JSON.stringify(list)}\n\nInstruction: ${text}` },
  ], { maxTokens: 700, temperature: 0.1 });
  const ids = new Set(lessons.map((l) => l.id));
  const ops = (out?.ops || []).filter((o) => o && typeof o.op === 'string' && (!o.id || ids.has(o.id)) && (o.op !== 'add' || typeof o.title === 'string'));
  return { ops, reply: typeof out?.reply === 'string' ? out.reply : '' };
}

export function applyOps(cur, ops) {
  const next = JSON.parse(JSON.stringify(cur || emptyCurriculum()));
  next.direction ||= {}; next.lessons ||= {}; next.custom ||= [];
  const done = [];
  for (const o of ops) {
    const L = (id) => (next.lessons[id] ||= {});
    if (o.op === 'skip') { L(o.id).skip = true; done.push(['−', `Skip ${o.id}`]); }
    else if (o.op === 'keep') { if (next.lessons[o.id]) delete next.lessons[o.id].skip; done.push(['+', `Keep ${o.id}`]); }
    else if (o.op === 'rename' && o.title) { L(o.id).title = o.title.trim(); done.push(['✎', `Rename ${o.id} → "${o.title.trim()}"`]); }
    else if (o.op === 'note' && o.text) { L(o.id).note = o.text.trim(); done.push(['✎', `Note on ${o.id}: ${o.text.trim()}`]); }
    else if (o.op === 'style' && o.style === 'story' && process.env.LORE_STORIES !== '1') done.push(['·', 'Story mode is paused for now; lessons stay narrated explainers']);
    else if (o.op === 'style' && (o.style === 'story' || o.style === 'explainer')) { next.style = o.style; done.push(['◆', o.style === 'story' ? 'Style: story, with recurring characters' : 'Style: narrated explainer']); }
    else if (o.op === 'move') { L(o.id).order = o.to === 'first' ? -1 - Object.keys(next.lessons).length : 999 + Object.keys(next.lessons).length; done.push(['↕', `Move ${o.id} ${o.to}`]); }
    else if (o.op === 'add' && o.title) {
      const id = `topic-${slug(o.title)}`;
      if (!next.custom.some((c) => `topic-${slug(c.title)}` === id)) next.custom.push({ title: o.title.trim(), query: (o.query || o.title).trim() });
      if (next.lessons[id]) delete next.lessons[id].skip;
      done.push(['+', `Add "${o.title.trim()}"`]);
    } else if (o.op === 'direction') {
      for (const k of ['audience', 'focus', 'tone']) if (o[k]) { next.direction[k] = String(o[k]).trim(); done.push(['◆', `${k[0].toUpperCase() + k.slice(1)}: ${o[k]}`]); }
      if (o.notes) { next.direction.notes = [next.direction.notes, String(o.notes).trim()].filter(Boolean).join(' '); done.push(['◆', `Note: ${o.notes}`]); }
    }
  }
  return { cur: next, done };
}

export function describeDirection(d = {}, style) {
  const parts = [];
  if (style === 'story') parts.push('told as a story');
  if (d.audience) parts.push(`for ${d.audience}`);
  if (d.focus) parts.push(`focused on ${d.focus}`);
  if (d.tone) parts.push(`tone: ${d.tone}`);
  if (d.notes) parts.push(`notes: ${d.notes}`);
  return parts.length ? listJoin(parts) : '';
}
