// Which words of the narration are on screen at a moment, and how many have been said. Uses the
// recording's sentence timings when there are any, and spreads the text over the scene otherwise.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function sentencesOf(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  let start = 0, m;
  const re = /[.!?]+["')\]]?(?=\s+["'(\[]?[A-Z]|$)/g;
  while ((m = re.exec(t))) { if (/\b(e\.g|i\.e|vs|etc)\.$/i.test(t.slice(Math.max(0, m.index - 4), m.index + 1))) continue; out.push(t.slice(start, m.index + m[0].length).trim()); start = m.index + m[0].length; }
  if (start < t.length) out.push(t.slice(start).trim());
  return out.filter(Boolean);
}

/** sc: a scene; lt: seconds into it. Returns { idx, words, said }. */
export function captionAt(sc, lt) {
  const lead = sc.lead || 0;
  let sents = sc.audio?.sentences;
  if (!sents?.length) {
    const parts = sentencesOf(sc.narration).map((text) => ({ text }));
    const total = parts.reduce((x, p) => x + p.text.length + 12, 0) || 1;
    const span = Math.max(1, sc.dur - lead - 0.6 - (sc.pause || 0));
    let acc = 0;
    sents = parts.map((p) => { const s = { text: p.text, start: (acc / total) * span }; acc += p.text.length + 12; s.end = (acc / total) * span; return s; });
  }
  if (!sents.length) return null;
  const la = lt - lead;
  let idx = sents.findIndex((s, i) => la < (sents[i + 1]?.start ?? Infinity));
  if (idx < 0) idx = sents.length - 1;
  const s = sents[Math.max(0, idx)];
  const words = s.text.split(/\s+/);
  const k = clamp((la - s.start) / Math.max(0.3, s.end - s.start), 0, 1);
  return { idx, words, said: la < 0 ? 0 : Math.ceil(k * words.length) };
}
