import { wordsDuration, truncate } from './util.js';

const SYSTEM = `You are a senior engineer writing narration for short onboarding videos about a codebase.
Rules:
- Write for a new teammate. Plain, concrete, friendly. No hype, no filler.
- Only state facts supported by the material given. Use the real file, function and module names.
- Each scene narration is 1 to 3 short spoken sentences (under 60 words). It is read aloud, so no markdown, no code blocks, no lists.
- Keep the same number of scenes, in the same order.
- Reply with JSON only.`;

function sceneBrief(s, i) {
  const base = { i, kind: s.kind, title: s.title, draft: s.narration };
  if (s.kind === 'code' && s.data?.lines) base.code = `${s.data.file}:${s.data.start}-${s.data.end}\n${s.data.lines.slice(0, 26).join('\n')}`;
  if (s.kind === 'figure') base.figure = `${s.data.figure} figure; params ${JSON.stringify(s.data.params)}; labels ${JSON.stringify((s.data.labels || []).slice(0, 6))}`;
  if (s.kind === 'terminal') base.commands = s.data.steps.map((x) => `${x.label}: ${x.cmd}`).join('\n');
  if (s.kind === 'bullets') base.items = s.data.items;
  if (s.kind === 'flow') base.path = s.data.nodes.map((n) => n.path).join(' -> ');
  return base;
}

function validNarr(s) {
  return typeof s === 'string' && s.trim().length >= 12 && s.length <= 700 && !/```|^\s*[-*#]/.test(s);
}

export async function enrichLesson(client, lesson, project) {
  const brief = {
    project: { name: project.name, description: truncate(project.description, 300), languages: project.languages.slice(0, 3).map((l) => l.lang) },
    lesson: { title: lesson.title, kind: lesson.kind, summary: lesson.summary },
    scenes: lesson.scenes.map(sceneBrief),
  };
  const user = `Improve this lesson. Return JSON with exactly these keys:
{"summary": "one or two sentences", "keyPoints": ["3 to 5 short takeaways"], "narration": ["one string per scene, same order, ${lesson.scenes.length} total"], "quiz": [{"q": "question", "options": ["4 options"], "answer": 0, "explain": "why"}]}
Give 2 quiz questions that test understanding of this specific code, not trivia.

Material:
${JSON.stringify(brief, null, 1).slice(0, 14000)}`;
  const out = await client.chatJSON([{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], { maxTokens: 2200 });
  if (!out || typeof out !== 'object') throw new Error('model returned no usable JSON');
  let changed = 0;
  if (Array.isArray(out.narration) && out.narration.length === lesson.scenes.length) {
    out.narration.forEach((n, i) => {
      if (validNarr(n)) {
        const s = lesson.scenes[i];
        s.narration = n.trim();
        s.dur = s.kind === 'figure' ? Math.max(14, wordsDuration(s.narration)) : wordsDuration(s.narration, s.kind === 'title' ? 4 : 5);
        changed++;
      }
    });
  }
  if (typeof out.summary === 'string' && out.summary.length > 20 && out.summary.length < 500) lesson.summary = out.summary.trim();
  if (Array.isArray(out.keyPoints)) {
    const kp = out.keyPoints.filter((k) => typeof k === 'string' && k.length > 3 && k.length < 200).slice(0, 5);
    if (kp.length >= 2) lesson.keyPoints = kp;
  }
  if (Array.isArray(out.quiz)) {
    const qs = out.quiz.filter((q) => q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length && q.options.every((o) => typeof o === 'string')).slice(0, 2);
    for (const q of qs) lesson.quiz.push({ q: q.q, options: q.options, answer: q.answer, explain: typeof q.explain === 'string' ? q.explain : '', byModel: true });
  }
  if (!changed) throw new Error('model narration did not validate');
  lesson.duration = Math.round(lesson.scenes.reduce((a, s) => a + s.dur, 0));
  lesson.transcript = lesson.scenes.map((s) => s.narration).join(' ');
  lesson.generatedBy = client.label;
  return lesson;
}
