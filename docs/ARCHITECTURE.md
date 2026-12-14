# Architecture

Lore is a Node.js terminal application with an optional browser interface. This document explains how a course is made, how it stays current, and where each part
lives. For the teaching engine (moves, critic, story mode, machines, the beat sheet), see
[TEACHING.md](../TEACHING.md).

## Terminal slides

`src/terminal/deck.js` builds slides directly from the current planner or the bundled examples. A prediction and its reveal are distinct steps. Only the reader changes slides. `art.js` draws native RGBA frames with a canvas, reusing the project film and adding adjustable visual experiments. The range of each experiment comes from `examples/effects.js`.

`player.js` writes captions as terminal text and transmits compressed frames using the [Kitty graphics protocol](https://sw.kovidgoyal.net/kitty/graphics-protocol/) implemented by [Ghostty](https://lib.ghostty.org/vt/guide-images.html). Frames replace one placement and respect output backpressure. The clock runs only during a transition. Exiting removes the placement, restores the cursor and returns to the previous screen. Text mode uses the same reader state. A terminal session requires no web server or narration.

## The pieces

```
bin/lore.js              CLI and terminal flows: guided, studio, plan, build, update, serve, export, render, hook, connect
src/
  lab.js                 standalone HTML lab with embedded JS, fonts and optional project data
  visual.js              project and reverse import models, evidence and chapter boundaries
  traces.js              find possible paths through function calls
  scan.js                walk the repo (git ls-files, .gitignore), detect 60+ languages, git info
  symbols.js             pattern-based symbol extraction per language family, doc comments
  analyze.js             file index, import graph, modules, entry points, setup steps
  concepts.js            15 mechanism detectors (cache, queue, router, auth, ...) with real parameters
  story.js               the codebase's archetype, its protagonist ("GET /user/:id"), the big question
  plan.js                lessons → scenes, scene fingerprints, custom topic lessons
  curriculum.js          plain-language instructions → edit operations (rules, then a model if vague)
  review.js              terminal curriculum review, voice picker
  enrich.js              model-written narration and inner monologue, per scene, validated
  voice.js               the studio voice (Kokoro) → per-sentence WAV → m4a, cached by text
  pipeline.js            build(): analyze → plan → imagine → beats → reuse or rewrite → voice → review
  llm.js                 local servers (Ollama, LM Studio, llama.cpp, vLLM, Jan) and cloud APIs
  keys.js                API keys: environment, macOS Keychain, or a 0600 file
  search.js              BM25 index over lessons, symbols and code chunks
  server.js              local JSON API, SSE progress, audio with Range requests, the web app
  export.js              static site export and a local preview server
  render.js              lore render: headless Chrome draws each lesson, ffmpeg writes the MP4
  teach/                 the teaching engine: taste, critic, classroom, story, machines, world, beats
web/
  app.js                 the app: courses, course page, lessons, map, code browser, ⌘K, Ask
  motion.js, geometry.js scene builder, validation, timeline sampler and drawing primitives
  models.js, examples.js project films, comparison reports and parameterized experiments
  studio.html, lab.js    interactive experiments, agent requests, JSON editor and recorder
  film.js                Canvas 2D renderer shared by the player and the MP4 exporter
  player.js              playback clock, chapters, checks, narration and score
  render.html, render.js the render page: fixed-rate frames for lore render (WebCodecs H.264 or PNG)
  gl/                    captions and SVG rasterizer
  audio/                 the procedural score: synthesis, composition, mixing (see "Sound" below)
  scenes.js              SVG renderers for the app's diagrams and thumbnails
  figures.js             mechanism diagrams, deterministic in time
  machine/               the machine renderer: isometric kit and figure builder
  season.js              each learner's season, plotted around their constraint
  search-core.js         the BM25 engine, shared by the server and exported sites
```

## Source walkthroughs

`src/traces.js` reads the existing symbol and import index. It considers bare function
calls with an unambiguous matching definition, favors entry points and cross-file jumps,
and selects up to four disjoint paths of two to five functions. The repository is never
executed. The scanner can miss dynamic dispatch, aliases, callbacks and unusual syntax.
It cannot establish whether a particular branch runs.

A motion scene contains a serializable model, a start offset and a duration. Related source excerpts live on a separate `source` field used by the inspector and optional writer. `src/visual.js` also builds a small tree of reverse imports so the lab can show places to check after a change. The short labels are guesses based on names. An optional comparison report supplies observations from outside Lore.

## The stage

[The animation guide](MOTION.md) describes the scene API. `web/motion.js` compiles property tracks once and samples them by absolute time. The lab, course and video exporter use the same drawing functions. The course maps each chapter's playback duration back to its own interval in the film, keeping the animation aligned when narration changes length.

`web/film.js` draws on a 1280 × 720 coordinate system scaled to the output canvas. `Film.load` indexes the start times. `Film.frame` takes the lesson time and active caption. The video job uses fixed time steps and awaits `Film.prepare` for SVG mechanisms.

## Sound

`web/audio/` makes the score from nothing but numbers: modal resonators (bells, marimba), noise
through a state-variable filter (the breath across a cut), PADsynth pads built with an inverse FFT,
and Karplus–Strong plucks. Instruments are JS generators run by a time-sliced scheduler, wrapped in
`AudioBuffer`s, and mixed in an `OfflineAudioContext`: instrument buses → a convolver with a generated
impulse response → compressor → tanh soft clip. The score has one chord per scene and ducks under the
narration. The player plays it in step with the lesson clock; `lore render` mixes it with the narration
into the video's soundtrack.

## Video

`lore render [lesson…]` serves the course locally and opens `render.html?headless` in headless
Chrome. The page skips the animation loop and input, keeps the drawing buffer, and steps time by
exactly 1/fps. It first renders the soundtrack offline and four stills at the lesson's key moments
(a blank still stops the run), then encodes every frame with WebCodecs (H.264), or posts PNG frames
when the browser can't encode. ffmpeg writes `NN-lesson.mp4`: 1920×1080, 60 fps, AAC audio.

## Where things are stored

Per repository, in `<repo>/.lore/` (added to `.git/info/exclude`):

| File | What |
|---|---|
| `course.json` | Tracks, lessons, scenes (narration, audio references, fingerprints, revisions), history, config |
| `index.json` | File index: hashes, symbols, imports. Used for diffs, the code view and search |
| `curriculum.json` | The lead's decisions: skips, renames, order, notes, custom topics, direction, default style |
| `story.json` | The story bible: cast, voices, season |
| `world.json` | The course's place and the set each lesson happens at |
| `machines.json` | Machine designs, cached by the facts they were built from |
| `audio/<hash>.m4a` | Recorded narration, with sentence timings in `<hash>.json` |

Per machine, in `~/.lore/` (or `$LORE_HOME`): `registry.json` (courses on this machine), `prefs.json`,
`keys.json` (only if the Keychain is unavailable), and `engines/` (the studio voice).

## A lesson

A lesson is a list of scenes. Each scene has a `kind` (hook, stats, cast, journey, code, terminal,
figure, machine, predict, contrast, check, takeaways, ...), a `title`, `data` (what is drawn),
`narration` (what is said), `audio`, `dur`, a fingerprint `fp`, and `rev`, the lesson revision in which
it last changed. The story telling of the lesson is a second list of scenes built from the same plan,
with lines instead of narration: one speaker, the hero, thinking out loud in the first person. The
mentor and the lead are in her thoughts, not on the soundtrack.

Nothing is a video file. The player draws every frame in the browser on a canvas from `(scene, t)`, timed
to the scene's audio. A frame is a pure function of time, so any moment can be shown instantly, and a
thumbnail is just a frame.

## The update loop

The goal: when code changes, the course updates, and nothing that didn't change is rewritten or
re-recorded.

1. **Pictures are data.** Refreshing a visual costs nothing; it is new JSON.
2. **Every scene has a fingerprint** of what it shows: `sha1([kind, title, stable(data)])`. `stable()`
   rounds counts to two significant figures and drops commit metadata, so one new line somewhere
   doesn't change the "lay of the land" scene.
3. **Audio is cached by content**: the key is `hash(engine, voice, rate, text)`.

On every build, `pipeline.build()`:

1. Re-analyzes the repo and plans every lesson from scratch (fast, deterministic, no model).
2. Imagines a machine for each mechanism lesson (reusing `machines.json` when the facts are unchanged),
   then writes the beat sheet and lets the unison critic fix what it can. Both happen before scenes
   are compared, so their output is part of the fingerprint.
3. For each planned scene, looks up the previous version of its lesson by fingerprint. A match keeps
   the old narration and audio and takes the fresh `data`; no match marks the scene for rewriting.
4. Sends only the marked scenes to the model, with neighbouring scenes as context.
5. Records audio only for narration that has no cached recording. With the studio voice, several
   scenes are recorded at once, one worker process per core.
6. Labels changed lessons ("register_blueprint changed", "maxSize 100 → 500") and appends a history
   entry with scene and audio counts.

Changing the writer, or the curriculum's audience, focus or tone, rewrites narration everywhere, but
audio is still reused for any line that comes out the same.

### Worked example (Hono)

Measured on [Hono](https://github.com/honojs/hono): 19 lessons, 165 scenes, built with the built-in writer.

| Step | What happens | Scenes redone |
|---|---|---|
| Edit `getMimeType` in `src/utils/mime.ts`, which no lesson shows | the file's hash changes, but every fingerprint still matches | 0 of 165 |
| Add a comment inside `RegExpRouter.add`, below the lines lessons show | same: nothing on screen changed | 0 of 165 |
| Change a line in the opening of `class RegExpRouter` | that excerpt appears in four lessons (Follow the request, Routing requests, the core and the router deep dives), so exactly those five scenes get new fingerprints | 5 of 165 |
| Append a line to `src/utils/mime.ts` | the total line count goes up by one; rounded to two significant figures, the stats scene's fingerprint is unchanged | 0 of 165 |
| Type "add a lesson on JSX rendering" in `lore plan` | a new topic lesson appears; everything else is untouched | only the new lesson's |

With a model writing the script, a redone scene is one model call for that scene, not the lesson, and
one recording if the sentence came out different.

## Triggers

- `lore hook` installs `post-commit` and `post-merge` hooks that run `lore update --quiet` in the background.
- `lore serve` polls each registered repo's `HEAD` every 4 seconds and offers "Update lessons" when the course is behind.
- In CI, the GitHub Action restores `.lore/` from the cache, so a run after a push is an update, not a rebuild.

## The local server

`lore serve` listens on `127.0.0.1` only. API requests must come from the app itself: the `Host` must
be this machine (no DNS rebinding), cross-site requests are refused (`Sec-Fetch-Site`, `Origin`), and
writes must be JSON, which a plain cross-site form cannot send. Source files are only served if they
are in the repo's index, and paths are checked to stay inside the repo.

## Static export

`lore export` copies the web app and writes the data the server would have answered with as JSON
files (see the header of `src/export.js` for the layout). The app notices `window.LORE_STATIC` and reads
those files instead of calling the API; search runs in the browser with the same BM25 engine; actions
that change the course are hidden; "Open in editor" becomes "Open in repository" when the repo has a
GitHub, GitLab or Bitbucket remote. Local paths and model endpoints are removed from the exported course,
and credentials are stripped from remote URLs.

## Tests

`npm test` covers the following areas. The render test needs permission to listen on localhost.

- The motion, narration and trace suites check animation timing, audio reuse and source references.
- The export, story and render suites check static output, the optional story writer and audio and video rendering.

- `test/smoke.js` builds a tiny repo, changes one constant, and checks that only the right lesson and
  scenes are rebuilt; then applies a plain-language curriculum instruction and checks the build honours it.
- `test/machines.js` checks the built-in machines pass the critic, and the two-stage imagine step with a fake model.
- `test/season.js` checks the world, the beat sheet's critic and fixes, and the per-learner scheduler.
