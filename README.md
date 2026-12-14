# Lore

**Ask your coding agent to teach you the change you just shipped.** Lore opens a silent, animated lesson in Ghostty. Step through an example, make a prediction, then ask about the exact step where you lost the thread.

![A Codex lesson about a scoreboard that stayed frozen after a Zustand store update](docs/images/scoreboard.png)

## Install

Use Node.js 20+, Git, [Ghostty](https://ghostty.org/) and a signed-in coding CLI. With access to this repository, run the following once.

```sh
gh repo clone kalalwan/lore lore-studio -- --branch feat/terminal-slides
cd lore-studio
./install.sh
lore setup
```

Already in this checkout? Start with `./install.sh`. To install one skill, use `lore setup codex`, `lore setup claude` or `lore setup grok`. Restart your coding agent in the project you want to study.

| In your agent | Try |
| --- | --- |
| Codex | `$lore explain my last commit using one example that failed before` |
| Claude Code | `/lore teach me how a song gets from upload to my headphones` |
| Grok Build | `/lore walk me through PR 42. What could I break?` |

Ask “Lore, back up. What’s a subscription? Show me without code.” The same agent can publish another explanation while the viewer is open. If a window doesn't appear, run `lore open` in another terminal in the same checkout.

## From the terminal

Run `lore` to start or resume. Use `lore start` for the scope picker. You can also ask directly.

```sh
lore ask --agent codex "How does this project work from end to end?"
lore ask --path src/player "Why does seeking sometimes skip a beat?"
lore ask --changes "What assumption did I just change?"
lore ask --last "Show me an input that behaves differently now"
lore ask --pr 42 "Which part of this would surprise a reviewer?"
lore ask --base origin/main "Which edge case should I test?"
lore ask --follow "Explain that with a picture and smaller numbers"
```

Inside a lesson, press **/** to ask, **Tab** to change scope, or **1–3** in an empty question box for a suggested question. Press **S** for simpler language, **F** for first principles or **E** for an edge case. Review the question and press Enter to send. **B** returns to the slide you left, **M** lists chapters and **A** shows cited source locations. **[** and **]** hide and reveal steps.

![A worked example created by Codex from a change to an audio crossfade](docs/images/coach.png)

**Privacy and cost** — The native skill stays in your current conversation. The question box and `lore ask` use a fresh turn with the selected CLI, scoped source samples and relevant lesson history. Your client may send code to its provider and charge for usage. Check your work policy. Lore needs no separate API key. Run `lore forget` to clear the local lesson history for this checkout. Read [how scopes, storage and agent permissions work](docs/agent-workflow.md).

## Offline experiments

**How do you make the skyline grow while the subject stays the same size?** Move the camera, change the zoom, then combine them. Try it with the arrow keys in Ghostty.

![Lore terminal layout showing the dolly zoom experiment](docs/images/terminal.png)

## Try it

Use Node.js 20 or newer and open this checkout in [Ghostty](https://ghostty.org/).

```sh
npm ci
node bin/lore.js demo
```

To use `lore` from any project, run `./install.sh` once. Then run `lore` inside a checkout to study it, or `lore start` for a menu. The slides are silent. Each animation settles on a picture with a caption and waits for you. You can replay, change a value or walk away without missing anything.

| Keys | Action |
| --- | --- |
| ← / → or Space | Step back or forward. Space advances. |
| ↑ / ↓ or M | Switch lessons or browse the menu. |
| R | Replay the current slide. |
| [ / ] or − / + | Adjust the camera, color cutoff or crossfade. |
| 1–9 | Answer a quiz. Try again after reading the explanation. |
| T | Read the full transcript. |
| A then C | Inspect the evidence and copy a request for your coding agent. |
| D | Jump to the cinema experiments from a project. |
| G | Switch graphics and text. |
| ? / Esc / Q | Show keys, close a panel or quit. |

### Three experiments to start with

- **`lore demo --lesson vertigo`** uses the perspective camera in [Three.js](https://github.com/mrdoob/three.js/blob/61de141e9c36721b1a339eb497f3b9f6a9d68bdb/src/cameras/PerspectiveCamera.js#L353-L377). Watch a diamond stay still while the background grows.
- **`lore demo --lesson key`** uses [FFmpeg’s color comparison](https://github.com/FFmpeg/FFmpeg/blob/46e252448690d1b497dbf80b11c8230e2c20a63f/libavfilter/vf_colorkey.c#L46-L61). Remove a green backdrop without losing the spaceship window. At the left endpoint you see the original footage before filtering.
- **`lore demo --lesson mix`** uses [FFmpeg’s crossfade](https://github.com/FFmpeg/FFmpeg/blob/46e252448690d1b497dbf80b11c8230e2c20a63f/libavfilter/af_afade.c#L506-L513). See why two tracks at half strength produce a dip in average power. The curves approximate a long fade between equally strong, unrelated signals.

Lore models the relevant math locally. You can run all 13 example lessons offline after installation. The other ten follow real behaviors in Jinja, Requests, Flask, npm, nvm, Homebrew and Ziglings.

### Terminal support

Ghostty and Kitty use [inline images](https://sw.kovidgoyal.net/kitty/graphics-protocol/). For another compatible terminal, try `lore demo --graphics`. Other terminals and multiplexers start in text mode. `--text` forces this mode and `--still` skips the motion. Piping output prints an outline. Use a window around 100 columns by 32 rows for a roomy layout.

## Optional file-based lesson authoring

In the terminal menu, choose **Design lessons with a coding agent**. Or pick one of these commands. Change the path and the question to suit your project.

```sh
node bin/lore.js direct --dir /path/to/project --agent codex --focus "What happens when I cancel my order?"
node bin/lore.js direct --dir /path/to/project --agent claude --focus "Why can two people see different prices?"
```

Lore opens the selected interactive CLI in the project. Check the account, billing settings and permissions in that client. Your agent can read project data and may send it to its provider. When it has written the draft, exit the client. Lore checks the plan against scanned source, saves it in `.lore/lessons.json` and opens the self-paced terminal slides. No voice download is needed.

You can also work in an existing agent chat. Run the first command, paste the printed request into your chat, then run the remaining commands once the agent saves its draft.

```sh
lore direct --focus "What survives a failed save?"
lore direct --check .lore/draft.json
lore direct --import .lore/draft.json
lore slides
```

The last command reopens the slides. Use `node /path/to/lore/bin/lore.js` in place of `lore` until you link the CLI. The direct workflow needs no separate model key in Lore. [See how the handoff works](docs/DIRECTING.md) and [what we learned from seven projects](docs/TEACHING-EVAL.md).

## Optional browser tools

With Node.js 20 or newer, run these commands from this folder.

```sh
node bin/lore.js studio                              # interactive films
node bin/lore.js studio --dir /path/to/project       # include a project map
node bin/lore.js studio --experiment docs/lemonade.json
node bin/lore.js start --web --dir /path/to/project  # browser course setup
```

In the visual lab, play a short film, change one variable and run the experiment. Try a delay of 2.5 seconds, then 3.5. Explore a growing line or see what happens when two names share one box. **Ask an agent** drafts a request based on your choices. You decide what to send.

With a project, **The ripple effect** starts with a price change at a lemonade stand. It then follows actual connections between files in the project. Pick another starting file to see where you might need to check for side effects.

![Ripple experiment following possible effects through a project](docs/images/studio-ripple.png)

[Make a film from your own observations or author an animation](docs/MOTION.md). A lab is a single offline HTML file. The full course also includes a transcript, checks, progress, optional narration and a separate source inspector. The built-in writer runs locally without a model.

## Build a course

Run `lore start --web` and choose **Build a course**. Review the proposed lessons, describe any changes in plain language and press Enter on an empty line to approve. To link the `lore` command on your machine, run `./install.sh` from this checkout. Substitute `node bin/lore.js` to run the commands below from this checkout.

## Share it with your team

**As a website.** `lore export` writes the course as a static site (lessons, voice, code view, search
and Ask the code all work without a server). Put the folder on any static host.

```sh
lore export --out course-site      # add --preview to check it locally first
```

Exported sites include your source files so the code view works. Pass `--no-source` to omit full files, motion excerpts and source text chunks from search. Review lessons and symbol metadata before publishing a private project.

## Using the course

![Course browser with a lesson queue, progress and links to definitions](docs/images/studio-course.png)

- **Explore the project.** Begin with how the pieces fit together. Use the Visual lab link to change the inputs to an experiment. Everyday examples teach general concepts independently of your project.
- **Check an explanation.** The Code tab pauses playback and opens related lines where available. Notes includes an editable request for your coding agent in animated lessons.
- **Navigate.** Select a transcript timestamp to replay a scene. Use `[` and `]` to step between scenes, Space to pause, ⌘K or Ctrl+K to search, and `/` to ask about the code.

Lore matches possible calls using symbols and resolved imports. The scanner reads files without running them. Actual execution depends on inputs, branches and callbacks. A connection shows where to investigate. Confirm the behavior using a real example.

## Commands

| Command | What it does |
|---|---|
| `lore` | Study the current repository in your terminal. |
| `lore demo` | Browse the example decks. |
| `lore slides --dir path` | Study another local repository. |
| `lore studio` | Create an offline visual lab. Add `--dir` for project examples and `--experiment` for a comparison report. |
| `lore plan` | Review the curriculum: skip, add, rename and reorder lessons; set audience, focus and tone. |
| `lore build [--full]` | Build without questions. `--full` starts from scratch. |
| `lore update` | Re-read the repo and redo only the scenes whose code changed. |
| `lore serve` | Open the web app with every course on this machine. |
| `lore export` | Write the course as a static website. |
| `lore render [lesson…]` | Render lessons as 1080p60 MP4 videos with narration, score and captions. Needs Chrome and ffmpeg. `--stills` renders four stills per lesson to check first. |
| `lore hook` | Install git hooks so lessons update after each commit and merge. |
| `lore connect` / `models` / `disconnect` | Connect a model, list connected models, remove a saved key. |
| `lore list` | List courses on this machine. |

Options: `--model <name>`, `--provider <id>`, `--no-model`, `--voice <narrator>`,
`--no-voice`, `--out <dir>`, `--no-source`, `--preview`, `--stills`, `--fps <n>`, `--size <WxH>`,
`--no-captions`, `--no-music`, `--port <n>`,
`--no-open`, `--dir <path>`. Run `lore --help` for details.

## Voice-over

The studio and course builder use Kokoro on your computer. The first narrated build needs an internet connection to download the voice model. Playback then works offline. Heart (`af_heart`) is the default. Try `--voice af_bella`, `--voice bf_emma` or `--voice af_nicole` to change the delivery.

Studio records one take per thought and adjusts the chapter length to fit it. **Save film** captures the narration and captions together. If you change a script, the lab drops the mismatched recording. Use **+ Voice** to attach your own recording to an unvoiced film. Pass `--no-voice` for a quick captions-only build.

Recordings are cached by script and narrator. For course-specific pronunciations, set `pronounce` in `.lore/story.json`.

## Connect a model (optional)

Without a model, lore writes narration from the code itself: names, doc comments, imports and call
sites, plus its written teaching notes. Check inferred behavior against the implementation. With a model, lore rewrites each
scene's narration, adds quiz questions, invents machines for mechanisms it
doesn't know yet, and Ask the code answers in sentences with citations. Anything a model writes is
checked before it is used.

| Provider | How | What leaves your machine |
|---|---|---|
| **Ollama** | Install from ollama.com, then `ollama pull qwen2.5-coder:7b` | Nothing |
| LM Studio, llama.cpp, vLLM, Jan | Start the server; lore finds it on its default port | Nothing |
| **Anthropic**, **OpenAI**, **Google Gemini**, **OpenRouter** | `lore connect`, then paste an API key | The code excerpts each lesson shows, its draft narration and your curriculum notes, when lessons are written; your question and matching excerpts when you use Ask the code |
| Any OpenAI-compatible API | Base URL and key | Same as above |

Keys are never stored in a course or a repo. lore reads them from an environment variable first
(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `LORE_API_KEY`), then
the macOS Keychain, then `~/.lore/keys.json` (readable only by you).

## How it works

1. **Read.** Walk the repo (respecting `.gitignore`), detect 60+ languages, extract symbols and imports, and group files into the parts of the codebase.
2. **Find mechanisms.** Score files for 15 mechanisms (routing, caching, queues, auth, ...) and pull real parameters and names from the code.
3. **Plan.** Build tracks and a storyboard per lesson as teaching moves. Imagine a machine for each mechanism. Write a beat sheet where each lesson's idea, story, place and check sit in one row, and let a critic fix rows that disagree.
4. **Write and voice.** Optionally let a model rewrite the narration, then record it.
5. **Update.** On `lore update` (or after each commit, with `lore hook`), scenes whose fingerprint is unchanged keep their narration and audio. Pictures are drawn live in the browser from data, so there are no video files to re-render unless you ask `lore render` for them.

Everything lore writes lives in `<repo>/.lore/`, which is added to `.git/info/exclude` so it never
shows up in `git status`. The list of courses lives in `~/.lore/`. For the design in depth, see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); for the teaching engine, [TEACHING.md](TEACHING.md).

## Limits

- Symbol and import extraction is pattern-based, not a compiler. It can miss unusual syntax. The largest repo tried so far is Django.
- Mechanism detection is heuristic, and some repos get an odd mechanism lesson.
- Built-in narration is accurate but plain; a model makes it much better.
- The player uses Canvas 2D in a modern browser. MP4 export with `lore render` needs Chrome or Chromium and ffmpeg.
- Story mode (a narrative telling of each lesson) is paused for now; `LORE_STORIES=1` brings it back for experiments.
- Tested on macOS and Linux. Windows is untested.

## License

[MIT](LICENSE). Bundled fonts and the optional voice model have their own licenses, listed in
[THIRD_PARTY.md](THIRD_PARTY.md). The machine drawings follow the craft rules of
[Anatomy](https://github.com/wheresryan22/anatomy).
