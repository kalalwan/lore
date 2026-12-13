// The writers' room: how lore's stories should sound, written down so both the built-in writer and a
// model follow it, and checked by a table read before anything is recorded.
//
// Sources, in short:
// - Screenwriting: every character wants something in every line; people rarely say exactly what they
//   mean (subtext); real speech is short, uneven, interrupted, and full of contractions.
// - The Goal (Goldratt): the mentor teaches by asking. Jonah never lectures; he asks the question that
//   makes Alex work it out, and the reader works it out with him.
// - Wikipedia's "Signs of AI writing" (via the humanizer skill): the phrases that make text sound
//   generated: signposting ("let's dive in"), significance inflation ("crucial", "key"), sycophancy
//   ("great question"), rule-of-three lists, tidy upbeat endings.

/** The guide, as given to a model. Plain sentences, one rule each. */
export const CRAFT_GUIDE = `How these episodes should sound:
- It's one person thinking. Amara, the new hire, wants to ship by Friday without looking lost. Let that want shape every thought. The mentor and the lead live in her head: she remembers what they said and imagines what they'd ask.
- She teaches herself the way Jonah teaches in The Goal: she asks herself a better question, guesses, then checks and corrects. She never lectures. No thought runs past three sentences.
- Thoughts come in fragments. Short lines, uneven lengths, contractions (it's, don't, I'm). Changing her mind mid-thought is fine. Nobody thinks in paragraphs.
- Subtext beats statement. She doesn't think "this is urgent"; she thinks "Friday's still Friday." She doesn't think "I'm confused"; she thinks "Wait. So where does it go first?"
- Talk to the listener sometimes, like a friend at the next desk: "What's your guess?"
- Be specific. Name the file, the function, the line, the number. "Line 54, add" beats "this method".
- One small human beat per episode at most: a coffee, a Slack ping, a joke at nobody's expense. Then back to the work.
- She's smart and new, not slow. Her wrong guesses are the guesses a good engineer really makes.
- Never use: let's dive in, let's explore, let's break this down, great question, absolutely, crucial, key (as an adjective), essential, robust, seamless, delve, journey, testament, it's worth noting, it's important to note, in this lesson, in this episode, without further ado, at its core, the heart of, game-changer, under the hood (more than once).
- No lists of three for rhythm's sake. No upbeat summaries ("and that's the power of X"). End scenes on something concrete or unresolved.
- Facts come only from the material given. She may be wrong only where the scene is about a wrong guess, and must catch it in the same scene.`;

// Phrases a table read rejects. Each is either AI tell-tale wording or our own old template stiffness.
export const BANNED = [
  [/\blet'?s (dive|explore|break (this|it) down|unpack|take a (closer )?look|open it up)\b/i, 'signposting'],
  [/\bgreat question\b|\babsolutely\b|\bof course!/i, 'sycophantic'],
  [/\b(crucial|essential|robust|seamless|delve|testament|game[- ]changer|tapestry|leverage)\b/i, 'AI vocabulary'],
  [/\bkey (part|role|idea|concept|piece|component)\b/i, 'AI vocabulary'],
  [/\bit'?s (worth noting|important to note)\b|\bat its core\b|\bthe heart of\b|\bwithout further ado\b/i, 'filler'],
  [/\bin this (lesson|episode|video)\b/i, 'breaks the fourth wall'],
  [/\blet'?s build it as a machine\b|\bnow the real thing\b|\bhere'?s the other half\b|\bso it'?s worth knowing well\b/i, 'template stiffness'],
  [/\bhold on to that one\b|\bthat is enough for today\b|\bit will come up again\b/i, 'template stiffness'],
  [/@(module|param|returns?|deprecated|example|see)\b|\{@link/i, 'code comment leaked into speech'],
];

const words = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;
const sentencesIn = (t) => String(t).split(/(?<=[.!?])\s+(?=[A-Z"'])/).filter(Boolean).length;
const norm = (t) => String(t).toLowerCase().replace(/[^a-z ]+/g, '').replace(/\s+/g, ' ').trim();

/**
 * The table read: read a whole season and note every line that breaks the guide. Returns
 * [{ lesson, scene, line, rule, note }]. `seen` lets repeated lines be caught across episodes.
 */
export function tableRead(lessons) {
  const notes = [];
  const seen = new Map();
  for (const l of lessons) {
    const scenes = l.story?.scenes || [];
    scenes.forEach((s, si) => {
      (s.lines || []).forEach((ln, li) => {
        const at = { lesson: l.id, scene: si, line: li, who: ln.who };
        for (const [re, rule] of BANNED) if (re.test(ln.text)) notes.push({ ...at, rule, note: `"${ln.text.match(re)[0]}"` });
        if (ln.who !== 'narrator' && words(ln.text) > 48) notes.push({ ...at, rule: 'monologue', note: `${words(ln.text)} words in one breath` });
        if (ln.who === 'mentor' && sentencesIn(ln.text) > 3) notes.push({ ...at, rule: 'lecture', note: `${sentencesIn(ln.text)} sentences without letting anyone in` });
        if (ln.who !== 'narrator' && speakNaturally(ln.text) !== ln.text) notes.push({ ...at, rule: 'stiff', note: 'no contractions' });
        const key = norm(ln.text);
        if (key.split(' ').length >= 4 && ln.who !== 'narrator') {
          if (seen.has(key) && seen.get(key) !== l.id) notes.push({ ...at, rule: 'repeat', note: `already said in ${seen.get(key)}` });
          else seen.set(key, l.id);
        }
      });
      // a stream of thought opens a mechanism on her own question, before any answer
      if (s.move === 'motivate' && s.kind === 'hook' && l.concept && (s.lines || []).every((x) => x.who === 'hero') && !(s.lines || []).slice(0, 4).some((x) => /\?/.test(x.text))) notes.push({ lesson: l.id, scene: si, line: 0, who: 'hero', rule: 'tells-first', note: 'she explains before she wonders' });
      // the mentor should ask before explaining when a scene opens a mechanism
      if (s.move === 'motivate' && s.kind === 'hook' && l.concept) {
        const mentorLines = (s.lines || []).filter((x) => x.who === 'mentor');
        const firstMentor = mentorLines[0];
        if (firstMentor && !mentorLines.slice(0, 3).some((x) => /\?/.test(x.text) && !/^(Remember|You've seen)/.test(x.text))) notes.push({ lesson: l.id, scene: si, line: (s.lines || []).indexOf(firstMentor), who: 'mentor', rule: 'tells-first', note: 'the mentor explains before asking' });
      }
    });
  }
  return notes;
}

/** Contractions, the way people say it. Applied to dialogue (never to code names or the narrator's card). */
export function speakNaturally(t) {
  const pairs = [[/\bit is\b/g, "it's"], [/\bIt is\b/g, "It's"], [/\bdo not\b/g, "don't"], [/\bDo not\b/g, "Don't"], [/\bdoes not\b/g, "doesn't"], [/\bshould not\b/g, "shouldn't"], [/\bcould not\b/g, "couldn't"], [/\bwould not\b/g, "wouldn't"], [/\bdid not\b/g, "didn't"], [/\bhas not\b/g, "hasn't"], [/\bhave not\b/g, "haven't"], [/\byou are\b/g, "you're"], [/\bYou are\b/g, "You're"], [/\bwe are\b/g, "we're"], [/\bthat is\b/g, "that's"], [/\bThat is\b/g, "That's"], [/\bis not\b/g, "isn't"], [/\bare not\b/g, "aren't"], [/\bcannot\b/g, "can't"], [/\bwill not\b/g, "won't"], [/\bI am\b/g, "I'm"], [/\bthere is\b/g, "there's"], [/\bThere is\b/g, "There's"], [/\bhere is\b/g, "here's"], [/\bHere is\b/g, "Here's"], [/\byou will\b/g, "you'll"], [/\bYou will\b/g, "You'll"], [/\bwhat is\b/g, "what's"], [/\bWhat is\b/g, "What's"], [/\bwho is\b/g, "who's"]];
  let s = String(t);
  // never at the end of a clause ("which is it?") or after a question word ("who you are and")
  for (const [re, to] of pairs) s = s.replace(new RegExp(`(?<!\\b(?:who|what|where|how|which|whatever|wherever)\\s)${re.source}(?![.?!,;:]|\\s+(?:and|or|but|here|there)\\b)`, re.flags), to);
  return s;
}

/** Remove what a doc comment drags into speech: @tags, {@link x}, leading dots and code fences. */
export function cleanSpoken(t) {
  return String(t)
    .replace(/\{@link\s+([^}]+)\}/g, '$1')
    .replace(/@(module|file|fileoverview|description|summary)\s+/gi, '')
    .replace(/@(param|returns?|deprecated|example|see|internal|public|private)\b[^.]*\.?/gi, '')
    .replace(/(^|\s)\.(\w)/g, '$1$2')
    .replace(/`/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Summaries for the Teaching tab: how many lines, and how many notes of each kind. */
export function summarizeRead(notes, totalLines) {
  const by = {};
  for (const n of notes) by[n.rule] = (by[n.rule] || 0) + 1;
  return { lines: totalLines, notes: notes.length, by };
}
