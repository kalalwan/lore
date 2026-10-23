import { wordsDuration, truncate } from './util.js';

const SYSTEM = `You write voice-over scripts for short, cinematic onboarding videos about a codebase.
Think of a great documentary narrator explaining a machine.
Rules:
- Tell a story. Open with tension or a question, build toward the reveal, land on a payoff.
- Speak to the viewer as "you". Short sentences. Vary the rhythm. No filler, no hype words.
- Every claim must come from the material given. Use the real names of files, functions and parts.
- Each narration is spoken aloud: 1 to 4 sentences, under 70 words, no markdown, no lists, no code.
- Keep the same number of scenes, in the same order. Keep each scene about what it shows.
- Reply with JSON only.`;

function sceneBrief(s, i) {
  const base = { i, kind: s.kind, title: s.title, draft: s.narration };
  if (s.kind === 'code' && s.data?.lines) base.code = `${s.data.file}:${s.data.start}-${s.data.end}\n${s.data.lines.slice(0, 22).join('\n')}`;
  if (s.kind === 'figure') base.figure = `${s.data.figure} machine; params ${JSON.stringify(s.data.params)}; labels ${JSON.stringify((s.data.labels || []).slice(0, 6))}`;
  if (s.kind === 'terminal') base.commands = s.data.steps.map((x) => `${x.label}: ${x.cmd}`).join('\n');
  if (s.kind === 'takeaways') base.items = s.data.items;
  if (s.kind === 'journey') base.route = s.data.stops.map((n) => n.label).join(' -> ');
  if (s.kind === 'cast') base.members = s.data.members.map((m) => `${m.name}: ${m.role}`);
  if (s.kind === 'hook') base.question = s.data.question;
  return base;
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
      s.dur = s.kind === 'figure' ? Math.max(14, wordsDuration(s.narration)) : wordsDuration(s.narration, 4);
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
