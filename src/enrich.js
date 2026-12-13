import { wordsDuration, truncate } from './util.js';
import { CRAFT_GUIDE, tableRead, speakNaturally, cleanSpoken } from './teach/craft.js';

const SYSTEM = `You write voice-over scripts for short, cinematic onboarding videos about a codebase.
Think of a great documentary narrator explaining a machine.
Rules:
- Tell a story. Open with tension or a question, build toward the reveal, land on a payoff.
- Speak to the viewer as "you". Short sentences. Vary the rhythm. No filler, no hype words.
- Every claim must come from the material given. Use everyday language for a curious viewer who has never programmed. Explain what changes and what they can observe. Keep file names, code, commands and implementation details out of the spoken script.
- Each narration is spoken aloud: 1 to 4 sentences, under 70 words, no markdown, no lists, no code.
- Keep the same number of scenes, in the same order. Keep each scene about what it shows.
- Reply with JSON only.`;

function sceneBrief(s, i) {
  const base = { i, kind: s.kind, title: s.title, draft: s.narration };
  if (s.kind === 'motion' && s.source) base.evidence = s.source.lines.join('\n');
  if (s.kind === 'code' && s.data?.lines) base.code = `${s.data.file}:${s.data.start}-${s.data.end}\n${s.data.lines.slice(0, 22).join('\n')}`;
  if (s.kind === 'figure') base.figure = `${s.data.figure} machine; params ${JSON.stringify(s.data.params)}; labels ${JSON.stringify((s.data.labels || []).slice(0, 6))}`;
  if (s.kind === 'machine') base.machine = `${s.data.machine.object}. ${s.data.machine.moves} Mapping: ${(s.data.machine.mapping || []).map((m) => `${m.idea} = ${m.part}`).join('; ')}. Describe this machine working, in the lesson's terms.`;
  if (s.kind === 'terminal') base.commands = s.data.steps.map((x) => `${x.label}: ${x.cmd}`).join('\n');
  if (s.kind === 'takeaways') base.items = s.data.items;
  if (s.kind === 'journey') base.route = s.data.stops.map((n) => n.label).join(' -> ');
  if (s.kind === 'cast') base.members = s.data.members.map((m) => `${m.name}: ${m.role}`);
  if (s.kind === 'hook') base.question = s.data.question;
  return base;
}

const STORY_SYSTEM = `You write short audio episodes that teach a codebase to a new engineer. Each one is a single person's
stream of thought: the new hire, thinking out loud at her desk through her first week. One voice, first person, present tense.
Write it like a good first-person radio piece or a novel's inner monologue, not a corporate training video.

${CRAFT_GUIDE}

Structure you must keep:
- Every scene has a teaching move (motivate, predict, contrast, mechanism, evidence, consequence, check). Keep it.
- Facts come only from the "facts" given for each scene. Use the real names of files and functions. Never invent facts, numbers or names.
- Only the hero speaks ("who": "hero"). The mentor and the lead appear as people she remembers or quotes ("Ines would ask me where it goes first"), never as speakers.
- Motivate scenes: something went wrong, she feels it, and she ends on her own question.
- Contrast scenes: she makes the real, common mistake in her head, catches it, and lands on the right idea in the same scene.
- Predict scenes: she guesses or refuses to guess yet, and asks the listener to guess. Nobody gives the answer.
- Evidence scenes (code on screen): she points at the specific function or line, tight, no musing.
- Thoughts are short and uneven: fragments are fine, half-sentences are fine, a joke at her own expense is fine.
- Plain text, no markdown. 1 to 5 lines per scene, each under 40 words.
- Keep the same number of scenes, in the same order. Reply with JSON only.`;

// What each character wants, and how they talk. Given to the model with the cast.
const CHARACTER = {
  hero: 'The voice of every episode. Wants to ship by Friday without looking lost. Quick, a little anxious, guesses out loud, self-deprecating humour. Smart, just new.',
  mentor: 'Only quoted or remembered by the hero. Wants the hero to work it out. Answers a question with a better question. Dry, few words, warm underneath. Never more than three sentences in a row.',
  lead: 'Only quoted or remembered by the hero. Wants the release safe and on time. Brisk, specific, brings real problems and the Friday deadline. Fair.',
  narrator: 'Not used: the hero sets her own scene.',
};

/** Rewrites story dialogue for the scenes in `only` (indexes into lesson.story.scenes). */
export async function enrichStory(client, lesson, bible, { only = null, season = [] } = {}) {
  const scenes = lesson.story.scenes;
  const idx = only || scenes.map((_, i) => i);
  if (!idx.length) return lesson;
  const cast = Object.fromEntries(Object.values(bible.cast).map((p) => [p.id, `${p.name}: ${p.role}. ${CHARACTER[p.id] || p.bio}`]));
  const brief = {
    season: bible.season, cast, episode: lesson.story.episode,
    scenes: scenes.map((s, i) => ({ i, move: s.move, kind: s.kind, facts: s.lines.filter((l) => l.who === 'mentor').map((l) => l.text).join(' ') || s.lines.map((l) => l.text).join(' '), draft: s.lines })),
    rewrite: idx,
  };
  const user = `Rewrite the dialogue for scenes ${JSON.stringify(idx)}. Leave the others; they're context.
Return JSON: {"scenes": {"<scene index>": [{"who": "hero", "text": "thought"}, ...], ...}}
Material:
${JSON.stringify(brief, null, 1).slice(0, 16000)}`;
  const apply = (got, which) => {
    let n = 0;
    for (const i of which) {
      const lines = Array.isArray(got) ? got[i] : got?.[String(i)];
      if (!Array.isArray(lines) || !lines.length || lines.length > 6) continue;
      if (!lines.every((l) => l && l.who === 'hero' && typeof l.text === 'string' && l.text.trim().length >= 2 && l.text.length <= 400 && !/```|^\s*[-*#]/.test(l.text))) continue;
      const s = scenes[i];
      s.lines = lines.map((l) => ({ who: 'hero', text: speakNaturally(cleanSpoken(l.text.trim())) }));
      s.narration = s.lines.map((l) => l.text).join(' ');
      s.by = client.label;
      n++;
    }
    return n;
  };
  const out = await client.chatJSON([{ role: 'system', content: STORY_SYSTEM }, { role: 'user', content: user }], { maxTokens: 2600 });
  let changed = apply(out?.scenes || {}, idx);
  // The table read: lines that break the guide go back once, with the notes, like a script after a read-through.
  const notes = tableRead([...season, lesson]).filter((n) => n.lesson === lesson.id && idx.includes(n.scene));
  if (changed && notes.length) {
    const redo = [...new Set(notes.map((n) => n.scene))];
    const ask = `A table read of your scenes found these problems:\n${notes.map((n) => `- scene ${n.scene}, line ${n.line} (${n.who}): ${n.rule}, ${n.note}: "${scenes[n.scene].lines[n.line]?.text || ''}"`).join('\n')}\nRewrite scenes ${JSON.stringify(redo)} to fix them, keeping the facts. Current lines:\n${JSON.stringify(Object.fromEntries(redo.map((i) => [i, scenes[i].lines])), null, 1)}\nReturn JSON: {"scenes": {"<scene index>": [{"who": "...", "text": "..."}]}}`;
    try {
      const before = scenes.map((s) => s.lines);
      const again = await client.chatJSON([{ role: 'system', content: STORY_SYSTEM }, { role: 'user', content: ask }], { maxTokens: 2000 });
      apply(again?.scenes || {}, redo);
      // keep the revision only if it reads better
      const after = tableRead([...season, lesson]).filter((n) => n.lesson === lesson.id && idx.includes(n.scene)).length;
      if (after > notes.length) scenes.forEach((s, i) => { s.lines = before[i]; s.narration = s.lines.map((l) => l.text).join(' '); });
    } catch {}
  }
  return changed;
}

const validNarr = (s) => typeof s === 'string' && s.trim().length >= 12 && s.length <= 700 && !/```|^\s*[-*#]/.test(s);

/**
 * Rewrites narration for the scenes in `only` (indexes); the rest are given as context and left alone.
 * `direction` is the curriculum guidance from the TUI review (audience, focus, tone, notes).
 */
export async function enrichLesson(client, lesson, project, { only = null, direction = null, hero = null } = {}) {
  const idx = only || lesson.scenes.map((_, i) => i);
  if (!idx.length) return lesson;
  const dir = direction && Object.values(direction).some(Boolean) ? `\nDirection from the team lead:\n${direction.audience ? `- Audience: ${direction.audience}\n` : ''}${direction.focus ? `- Focus: ${direction.focus}\n` : ''}${direction.tone ? `- Tone: ${direction.tone}\n` : ''}${direction.notes ? `- Notes: ${direction.notes}\n` : ''}${lesson.note ? `- For this lesson: ${lesson.note}\n` : ''}` : lesson.note ? `\nFor this lesson: ${lesson.note}\n` : '';
  const brief = {
    project: { name: project.name, description: truncate(project.description, 300), languages: project.languages.slice(0, 3).map((l) => l.lang), hero: hero?.phrase },
    lesson: { title: lesson.title, kind: lesson.kind, summary: lesson.summary, next: lesson.next?.title || null },
    scenes: lesson.scenes.map(sceneBrief),
    rewrite: idx,
  };
  const user = `Rewrite the narration for scenes ${JSON.stringify(idx)} of this lesson. Leave the others as they are; they're here for context so the story flows.
Return JSON: {"narration": {"<scene index>": "new narration", ...}${only ? '' : ', "summary": "one or two sentences", "keyPoints": ["3 to 5 short takeaways"], "quiz": [{"q": "question", "options": ["4 options"], "answer": 0, "explain": "why"}]'}}
${only ? '' : 'Give 2 quiz questions that test understanding of this specific code.\n'}${lesson.next ? `The last scene should hand off to the next lesson, "${lesson.next.title}".\n` : ''}${dir}
Material:
${JSON.stringify(brief, null, 1).slice(0, 15000)}`;
  const out = await client.chatJSON([{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], { maxTokens: 2400 });
  if (!out || typeof out !== 'object') throw new Error('model returned no usable JSON');
  let changed = 0;
  const narr = out.narration || {};
  for (const i of idx) {
    const n = Array.isArray(narr) ? narr[i] : narr[String(i)];
    if (validNarr(n)) {
      const s = lesson.scenes[i];
      s.narration = n.trim();
      s.dur = s.kind === 'figure' || s.kind === 'machine' ? Math.max(16, wordsDuration(s.narration)) : wordsDuration(s.narration, 4);
      s.by = client.label;
      changed++;
    }
  }
  if (!only) {
    if (typeof out.summary === 'string' && out.summary.length > 20 && out.summary.length < 500) lesson.summary = out.summary.trim();
    if (Array.isArray(out.keyPoints)) {
      const kp = out.keyPoints.filter((k) => typeof k === 'string' && k.length > 3 && k.length < 200).slice(0, 5);
      if (kp.length >= 2) lesson.keyPoints = kp;
    }
    if (Array.isArray(out.quiz)) {
      const qs = out.quiz.filter((q) => q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length && q.options.every((o) => typeof o === 'string')).slice(0, 2);
      for (const q of qs) lesson.quiz.push({ q: q.q, options: q.options, answer: q.answer, explain: typeof q.explain === 'string' ? q.explain : '', byModel: true });
    }
  }
  if (!changed) throw new Error('model narration did not validate');
  lesson.generatedBy = client.label;
  return lesson;
}
