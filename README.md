# lore

Point it at any repository and get an onboarding course: story-driven lesson videos with recorded voice-over, mechanism figures you can watch move, code tours, quizzes and a Q&A that answers from the code. You direct the curriculum from the terminal in plain words. When the code changes, only the scenes that show the changed code are rewritten and re-voiced.

Everything runs on your machine. No accounts, no API keys, no network calls except to a local model server if you have one.

## Install

Requires Node.js 20 or newer. There are no dependencies to install.

```sh
cd ~/Desktop/lore
./install.sh          # links the `lore` command onto your PATH
```

(`install.sh` runs `npm link`. If you'd rather not, use `node ~/Desktop/lore/bin/lore.js` wherever this README says `lore`.)

## Use it

```sh
git clone https://github.com/pallets/flask
cd flask
lore
```

The terminal flow shows what it found, asks who writes the script (a local model or the built-in writer) and who narrates (studio voice, macOS voice, or none), then shows the course it would make and lets you direct it in plain words:

```
◆  Course plan  14 lessons · about 19 min
│  Day one
│    1   The big picture                               1:40
│    2   Get it running                                0:42
│  ...
◆  What should change?
│  › skip deep dives, add a lesson on how blueprints are registered; audience is new backend hires
```

Press enter on an empty line to approve. `undo`, `reset` and `help` work too. Your choices are saved to `.lore/curriculum.json` and every later update respects them. Run `lore plan` any time to revise them.

| Command | What it does |
|---|---|
| `lore` | Guided flow. Run it again in the same repo to open, update or rebuild the course. |
| `lore plan` | Review the curriculum: skip, add, rename, reorder lessons; set audience, focus and tone. |
| `lore update` | Re-reads the repo and re-renders only the scenes whose code changed. |
| `lore build [--full]` | Builds without questions. `--full` starts from scratch. |
| `lore serve` | Opens the web app with every course on this machine. |
| `lore hook` | Installs git hooks so lessons update after each commit and merge. |
| `lore list` | Lists courses on this machine. |

Options: `--model <name>`, `--no-model`, `--voice kokoro|say|espeak[:voice]`, `--no-voice`, `--port <n>`, `--no-open`, `--dir <path>`.

## Voice-over

lore records narration to audio files in `.lore/audio/`, one per scene, and the player syncs pictures and karaoke captions to it.

- **Studio voice (Kokoro)**: a neural voice that runs locally. lore offers to install it (about 800 MB including the model, one time, into `~/.lore/engines`). Voices: Heart, Michael, Emma, George, Bella, Fenrir.
- **macOS voice**: uses `say`. Download an Enhanced or Premium voice (System Settings → Accessibility → Spoken Content) and lore picks it first.
- **None**: captions, music and sound design only.

Audio is cached by the exact sentence and voice, so a line is never recorded twice.

## Better narration with a local model (optional)

Without a model, lore writes narration from the code itself: names, doc comments, imports and call sites. It's accurate but plain.

With a local model it rewrites each lesson's narration and key points, adds quiz questions, and the "Ask the code" panel answers in sentences with citations. lore finds these automatically:

- **Ollama** (recommended): `ollama pull qwen2.5-coder:7b`, then make sure the Ollama app is running.
- **LM Studio**, **llama.cpp server**, **Jan**, **vLLM** on their default local ports.
- Any OpenAI-compatible server: `LORE_OPENAI_BASE=http://127.0.0.1:9000/v1 lore`.

## The web app

- **Course page**: tracks drawn as a route, what to watch next, setup commands, and a feed of what changed in the code and which lessons it touched.
- **Lessons**: a cinematic player rendered live from the lesson's storyboard, with recorded voice-over, a generated score and sound design, karaoke captions, chapters, speed, full screen and keyboard controls (space, ←/→, [ ], c, m, f) are there. The side panel shows the transcript or the full file around the code on screen, with a link to open it in your editor.
- **Mechanism figures**: caches, queues, rate limiters, pools, middleware pipelines, routers, events, retries, state machines, parsers, auth gates, storage, schedulers, CLIs and concurrency, each drawn as a small isometric machine driven by a deterministic model (any frame can be rendered from its time alone). Numbers and names come from the repo when lore can find them, like a cache size or route paths.
- **Architecture map**, **code browser** with outlines, **⌘K** search over lessons, files and functions, and **Ask the code** (press `/`).
- Progress is saved in the browser. If a lesson you finished changes, it is flagged so you can rewatch it.

## How it works

1. **Read**: walks the repo (respecting `.gitignore`), detects 60+ languages, extracts functions, classes and types, resolves imports into a file graph, and groups files into the parts of the codebase.
2. **Find mechanisms**: scores files and symbols for 15 mechanisms and pulls real parameters and labels from the code.
3. **Plan**: builds tracks (Day one, How it works, Deep dives) and a storyboard per lesson: scenes, narration, code anchors with line highlights, quiz.
4. **Narrate** (optional): a local model rewrites each lesson; output is validated and falls back to the built-in draft if it doesn't hold up.
5. **Voice**: each scene's narration is recorded and its length sets the scene's timing.
6. **Update**: every scene stores a fingerprint of what it shows (kind, title, code lines, figure parameters, rounded counts). On `lore update` (or after each commit, with the hook) scenes with a known fingerprint keep their narration and audio; only new fingerprints are rewritten by the model and re-recorded. The pictures are rendered live from data, so there are no video files to re-encode. Lessons are labelled with what changed, for example "parseQuery changed" or "maxSize 100 → 500", and the changed chapters are marked in the player. See HANDOFF.md for the full design.

Output lives in `<repo>/.lore/` and is added to `.git/info/exclude`, so it never shows up in `git status`. A list of courses lives in `~/.lore/`.

## Limits

- Symbol and import extraction is pattern-based, not a compiler. It works across languages but can miss unusual syntax.
- Mechanism detection is heuristic. Weak signals are dropped rather than shown.
- The studio voice downloads its model from Hugging Face on first use.
- Videos play in the app; there is no MP4 export yet.
