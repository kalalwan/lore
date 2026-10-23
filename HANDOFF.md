# lore — handoff

lore turns any git repository into an onboarding course: short, story-driven lesson videos with recorded voice-over, live mechanism figures, code tours, quizzes and a Q&A over the code. It runs entirely on one machine. A tech lead directs the curriculum from the terminal; the course keeps itself current as the code changes, re-voicing only the scenes whose content changed.

This document is for whoever picks the project up next. It covers how to run it, how it's built, how the update loop works (with a worked example), what was verified, and what to build next.

---

## 1. Run it

```sh
cd ~/Desktop/lore && ./install.sh     # Node 20+, no dependencies
git clone https://github.com/pallets/flask && cd flask
lore                                   # guided flow → curriculum review → build → web app
```

| Command | Purpose |
|---|---|
| `lore` | Guided flow. In a repo that already has a course: open, update, review curriculum, change voice, change writer, rebuild, install hook. |
| `lore plan` | Curriculum review on its own, then optionally build. |
| `lore update` | Incremental update (what the git hook runs, with `--quiet`). |
| `lore build [--full]` | Non-interactive build. |
| `lore serve` | Web app for every course on the machine (default port 4317). |
| `lore hook` | Installs post-commit and post-merge hooks. |

Useful flags: `--model <name>`, `--no-model`, `--voice kokoro|say|espeak[:voice]`, `--no-voice`, `--dir <path>`. Set `LORE_HOME` to isolate state while testing.

`npm test` runs `test/smoke.js`: builds a tiny repo, changes one constant, checks that only the right lesson and scenes are rebuilt, then applies a plain-language curriculum instruction and checks the build honours it.

---

## 2. Architecture

```
bin/lore.js           CLI + TUI flows (guided, plan, update, serve, hook)
src/
  scan.js             walk the repo (git ls-files, .gitignore), detect 60+ languages
  symbols.js          regex symbol extraction per language family, doc comments, fileDoc()
  analyze.js          file index, import graph, modules, entry points, setup steps, git info
  concepts.js         15 mechanism detectors (cache, queue, router, auth…) with real params/labels
  story.js            archetype, protagonist ("GET /user/:id"), big question, concept hooks, line notes
  plan.js             Planner: lessons → scenes, scene fingerprints, custom topic lessons
  curriculum.js       instruction → edit ops (rule parser + local-model agent), applyOps
  review.js           TUI review loop and voice picker
  enrich.js           local-model script writer (documentary narrator), per-scene "only" rewrites
  voice.js            Kokoro / macOS say / espeak-ng → per-sentence WAV → trimmed → m4a, cached
  pipeline.js         build(): analyze → plan → reuse/rewrite scenes → voice → write .lore/
  llm.js              detect Ollama, LM Studio, llama.cpp, vLLM, Jan; OpenAI-compatible client
  search.js           BM25 over lessons, files, symbols (⌘K and Ask)
  server.js           JSON API, SSE refresh/events, Range-served audio, static web app
  tui.js              select, multiselect, confirm, input, spinner, progress bars
web/
  app.js              SPA: home, course, lesson, map, code, ⌘K, Ask drawer
  player.js           audio-driven player: crossfades, camera, karaoke captions, chapters
  scenes.js           cinematic scene renderers (SVG), still frames for thumbnails
  figures.js          isometric mechanism machines, deterministic in time
  sound.js            generated score (WebAudio pad + reverb), whoosh, chime, ducking
```

Output per repo lives in `<repo>/.lore/` (excluded via `.git/info/exclude`):

- `course.json` — tracks, lessons, scenes (with narration, audio refs, fingerprints, revisions), history, config
- `index.json` — file index (hashes, symbols, imports) used for diffs and search
- `curriculum.json` — the lead's decisions: skips, renames, order, notes, custom topics, direction
- `audio/<hash>.m4a` + `.json` — recorded lines and sentence timings

Machine-wide state lives in `~/.lore/` (`registry.json`, `prefs.json`, `engines/kokoro`).

### Lesson anatomy

A lesson is a list of scenes. Scene kinds: `hook`, `stats`, `cast`, `journey`, `code`, `terminal`, `takeaways`, `arch`, `tree`, `deps`, `figure`. Each scene has `kind`, `title`, `data` (what's drawn), `narration` (what's said), `audio`, `dur`, `fp` (fingerprint) and `rev` (the lesson revision in which it last changed).

Lessons are grouped into tracks: Day one (overview, setup, the map, follow the request), How it works (one per detected mechanism), Deep dives (one per module), Your topics (lessons the lead asked for).

---

## 3. The update loop

The goal: when code changes, the course updates, and no time is spent re-writing or re-voicing anything that didn't change.

Three facts make this cheap:

1. **Pictures are not video files.** Every scene is rendered live in the browser from its `data`. Refreshing a visual costs nothing; it's just new JSON.
2. **Every scene has a fingerprint** of what it shows: `sha1([kind, title, stable(data)])`. `stable()` rounds counts to two significant figures and drops commit metadata, so adding one line somewhere doesn't change the "lay of the land" scene.
3. **Audio is cached by content**: the key is `hash(engine, voice, rate, text)`. The same sentence in the same voice is never recorded twice.

On every build, `pipeline.build()`:

1. Re-analyzes the repo and plans every lesson from scratch (fast, deterministic, no model).
2. For each planned scene, looks up the previous version of its lesson by fingerprint.
   - **Match** → keep the old narration and audio; take the fresh `data` for visuals.
   - **No match** → mark it for rewriting.
3. Sends only the marked scenes to the local model (`enrichLesson(..., { only: [indices] })`), with the neighbouring scenes as context so the voice stays continuous.
4. Records audio only for narration text that has no cached recording.
5. Labels changed lessons (`"register_blueprint changed"`, `"maxSize 100 → 500"`), records `{ changed, total }` scene counts, and appends a history entry with scene and audio stats.

A change of script writer, or of the curriculum's audience, focus or tone, invalidates narration everywhere (the writer changed), but audio is still reused for any line that comes out identical.

### Worked example (Flask, measured)

Start: a 9-lesson Flask course, 47 scenes, voiced.

| Step | What happened | Scenes re-rendered | New voice lines |
|---|---|---|---|
| Edit `sansio/app.py`, a function no lesson shows | the file hash changed, but every fingerprint still matches | 0 of 47 | 0 |
| Add a comment inside `register_blueprint` in `sansio/blueprints.py` | the code scene showing that function gets a new fingerprint; the other 4 scenes in the lesson keep theirs | 1 of 47 | 0 (built-in narration text is the same, so the cached line is reused) |
| Append a line to `cli.py` at the same time | total line count moved from 18,475 to 18,476; rounded, the stats scene's fingerprint is unchanged | — | — |
| Lead types "add a lesson on error handling" | a new topic lesson appears; everything else is untouched | 8 of 52 | 7 |

With a local model writing the script, step 2 means one model call for one scene instead of rewriting the lesson, and one recording if the new sentence differs.

In the web app, the course page shows each update with a bar of how much was re-rendered; the lesson page explains what changed and marks the re-rendered chapters with a dot.

### Triggers

- `lore hook` installs `post-commit` and `post-merge` hooks that run `lore update --quiet` in the background.
- The web server polls each registered repo's `HEAD` every 4 s and offers "Update lessons" when the course is behind; it also notices when the course file changed and offers to show it.
- "Check for changes" in the web app streams progress over SSE.

---

## 4. Directing the curriculum from the TUI

After analysis, the TUI prints the proposed course as a numbered list and asks "What should change?". The lead types plain instructions; each one becomes edit operations applied to `curriculum.json`:

| Operation | Example instruction |
|---|---|
| `skip` / `keep` | `skip 4`, `skip the setup lesson and deep dives`, `skip 9-12`, `keep 4` |
| `rename` | `rename 1 to Welcome to Flask` |
| `move` | `move binding first` |
| `add` (custom topic) | `add a lesson on how blueprints are registered` |
| `note` (per lesson) | `in 3, explain why the cache is per-request` |
| `direction` | `audience is backend new hires`, `focus on the request path`, `keep it brisk` |

`curriculum.parseInstruction()` handles these with rules (numbers, ranges, track names, fuzzy title match). When the input is vague or names a lesson it can't find, and a local model is running, `agentInstruction()` asks the model to produce the same operations as JSON, constrained to real lesson ids. The result is shown as a diff (− skip, + add, ✎ rename, ◆ direction), the list is redrawn with changed rows marked, and `undo` / `reset` are available. Enter on an empty line approves.

Custom topics become lessons by searching symbol names, docs and paths with light stemming (`registered` matches `register_blueprint`), then picking the three best-matching functions or classes. If nothing matches, the TUI says so and suggests using a function or folder name.

Direction is passed to the script writer as part of its prompt, so it only changes narration when a local model writes it; the TUI says this when no model is present.

---

## 5. Voice and the player

- `voice.js` speaks each sentence separately (better prosody control and timings), trims silence, joins with 0.22 s gaps, writes sentence start/end times, and encodes to m4a with `afconvert` (macOS) or `ffmpeg`.
- `speakable()` turns code-isms into speech: `app.py` → "app dot pie", `/user/:id` → "slash user slash id", camel and snake case split into words.
- Scene duration = lead-in 0.45 s + audio + 0.75 s tail (minimums per kind; figures need about 12 s to show their machine working).
- The player is audio-driven: the clock follows `audio.currentTime` while a line plays and runs freely in the gaps. Captions highlight words by interpolating within each sentence's timing. If audio can't load, it falls back to the browser's speech synthesis, then to a silent clock.
- The score is generated in the browser (four-chord pad through a convolution reverb) and ducks under the voice. Scene changes get a filtered-noise whoosh.

---

## 6. What was verified, and what wasn't

Verified in a Linux sandbox:

- Full builds and incremental updates on gin, Flask, Express and Django clones.
- The update loop numbers in section 3 (Flask).
- The TUI end to end over a pseudo-terminal: voice choice, curriculum instructions, approval, build, serve.
- The web player in headless Chromium: m4a audio plays, the clock follows it, captions advance with the voice.
- `npm test`.

Not verified here:

- **Kokoro.** Hugging Face was unreachable from the sandbox, so the studio voice install path and model download have only been checked for code-level correctness. First thing to try on a Mac: `lore`, pick "Studio voice", accept the download.
- **macOS `say` and `afconvert`.** Written against documented flags (`--file-format=WAVE --data-format=LEI16@24000`); testing used espeak-ng and ffmpeg.
- Real local models. The enrichment and curriculum-agent prompts were exercised against a mock OpenAI-compatible server, not Ollama.

---

## 7. Known gaps

- Symbol and import extraction is regex-based. Unusual syntax can be missed; nothing larger than Django has been tried.
- Mechanism detection is heuristic, and some repos get odd mechanism lessons (Flask gets "Authentication").
- Journey scenes with only two stops look sparse; terminal scenes have a small check mark.
- Built-in narration is accurate but plain; the story quality depends heavily on having a local model.
- Lesson notes and direction need a model to have any effect.
- No MP4 export; videos only play in the app.
- Single user, single machine. Progress is stored in the browser.

---

## 8. Next steps, in order

1. **Test on a Mac** with Kokoro, `say` and Ollama (`qwen2.5-coder:7b`); tune the narrator prompt on 3–4 real repos.
2. **MP4 export with per-scene caching.** Every frame is a pure function of `(scene, t)`, so export can render frames with headless Chromium, mux with the scene's audio, and cache one clip per `(fingerprint, voice, narration hash)`. A course export then re-encodes only changed scenes and concatenates the rest with `ffmpeg -f concat` (no re-encode). This carries the update loop's savings over to video files.
3. **Tree-sitter** behind the regex extractors, for exact symbol ranges and call graphs. Better call graphs give better "follow the request" journeys.
4. **Model-assisted mechanism detection**: let the model confirm or reject the heuristic candidates and name domain-specific mechanisms.
5. **Team mode**: a small server that builds on push (CI or a webhook), hosts courses, stores progress per person, and posts "these lessons changed" to Slack or the PR.
6. **Curriculum in the web app**: the same operations as the TUI (they're plain JSON), so a lead can approve from either place.
7. **Assessment**: quiz results per lesson, and "explain this diff" lessons generated from a PR.
