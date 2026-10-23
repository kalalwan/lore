# lore

Point it at any repository and get an onboarding course: narrated lesson videos, mechanism figures you can watch move, code tours, quizzes and a Q&A that answers from the code. When the code changes, only the lessons that describe the changed code are rebuilt.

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

The terminal flow shows what it found (languages, size, the mechanisms inside), proposes a course, asks which tracks to build and who should write the narration, then opens the course in your browser.

| Command | What it does |
|---|---|
| `lore` | Guided flow. Run it again in the same repo to open, update or rebuild the course. |
| `lore update` | Re-reads the repo and rebuilds only the lessons whose code changed. |
| `lore build [--full]` | Builds without questions. `--full` starts from scratch. |
| `lore serve` | Opens the web app with every course on this machine. |
| `lore hook` | Installs git hooks so lessons update after each commit and merge. |
| `lore list` | Lists courses on this machine. |

Options: `--model <name>`, `--no-model`, `--port <n>`, `--no-open`, `--dir <path>`.

## Better narration with a local model (optional)

Without a model, lore writes narration from the code itself: names, doc comments, imports and call sites. It's accurate but plain.

With a local model it rewrites each lesson's narration and key points, adds quiz questions, and the "Ask the code" panel answers in sentences with citations. lore finds these automatically:

- **Ollama** (recommended): `ollama pull qwen2.5-coder:7b`, then make sure the Ollama app is running.
- **LM Studio**, **llama.cpp server**, **Jan**, **vLLM** on their default local ports.
- Any OpenAI-compatible server: `LORE_OPENAI_BASE=http://127.0.0.1:9000/v1 lore`.

## The web app

- **Course page**: tracks drawn as a route, what to watch next, setup commands, and a feed of what changed in the code and which lessons it touched.
- **Lessons**: a video player rendered live from the lesson's storyboard. Narration uses your computer's built-in voices; captions, chapters, speed, full screen and keyboard controls (space, ←/→, [ ], c, m, f) are there. The side panel shows the transcript or the full file around the code on screen, with a link to open it in your editor.
- **Mechanism figures**: caches, queues, rate limiters, pools, middleware pipelines, routers, events, retries, state machines, parsers, auth gates, storage, schedulers, CLIs and concurrency, each drawn as a small isometric machine driven by a deterministic model (any frame can be rendered from its time alone). Numbers and names come from the repo when lore can find them, like a cache size or route paths.
- **Architecture map**, **code browser** with outlines, **⌘K** search over lessons, files and functions, and **Ask the code** (press `/`).
- Progress is saved in the browser. If a lesson you finished changes, it is flagged so you can rewatch it.

## How it works

1. **Read**: walks the repo (respecting `.gitignore`), detects 60+ languages, extracts functions, classes and types, resolves imports into a file graph, and groups files into the parts of the codebase.
2. **Find mechanisms**: scores files and symbols for 15 mechanisms and pulls real parameters and labels from the code.
3. **Plan**: builds tracks (Day one, How it works, Deep dives) and a storyboard per lesson: scenes, narration, code anchors with line highlights, quiz.
4. **Narrate** (optional): a local model rewrites each lesson; output is validated and falls back to the built-in draft if it doesn't hold up.
5. **Update**: each lesson stores a fingerprint of what it shows plus hashes of the files it depends on. On `lore update` (or after a commit, with the hook), lessons whose content would change are rebuilt and labelled with what changed, for example "parseQuery changed" or "maxSize 100 → 500". Everything else is left as it was, including model-written narration.

Output lives in `<repo>/.lore/` and is added to `.git/info/exclude`, so it never shows up in `git status`. A list of courses lives in `~/.lore/`.

## Limits

- Symbol and import extraction is pattern-based, not a compiler. It works across languages but can miss unusual syntax.
- Mechanism detection is heuristic. Weak signals are dropped rather than shown.
- Narration voices depend on your OS. On macOS, downloading an "Enhanced" or "Premium" voice in System Settings → Accessibility → Spoken Content makes a big difference.
- Videos play in the app; there is no MP4 export yet.
