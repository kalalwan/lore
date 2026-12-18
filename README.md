# Lore

Ask your coding agent a question. Lore shows its answer in [Ghostty](https://ghostty.org/) with diagrams you can explore. Start with the purpose of a project, trace a change, or select one step and ask how it works.

![A project overview with a diagram tracing an engineering drawing to a pipe estimate](docs/images/answer.png)

## Install once

Install Lore on macOS, Linux or WSL with curl. No GitHub account is required. You can review [the downloader](get.sh) and [the installer](install.sh) first.

```sh
curl -fsSL https://raw.githubusercontent.com/kalalwan/lore/main/get.sh | sh
```

From the folder you want to understand, run one command.

```sh
lore
```

Press **Tab** to choose your scope, **Ctrl+A** to switch coding agents, or **Ctrl+D** to try a lesson offline. Already inside a checkout of Lore? Use `./install.sh` instead of downloading it again.

The installer builds one native executable. It uses a Go compiler on your PATH, or downloads a checksum-verified compiler into your cache for Apple Silicon, Intel Mac, Linux arm64 or Linux amd64. The first build needs an internet connection and may take a minute. Neither Node nor a browser is needed. The installer uses `~/.local/bin` by default, or `~/bin` if only that directory is on PATH. If neither directory is on PATH, run `export PATH="$HOME/.local/bin:$PATH"` and add that line to your shell profile. Set `LORE_BIN_DIR` to choose another location.

On native Windows, use a modern Windows console and Go 1.24 or newer. In a checkout of Lore, run `go install .` with your Go bin directory on PATH. WSL users can use the installer above.

## Try it without an account

```sh
lore demo --lesson repeat
```

Start on the first song of a repeating playlist. What happens if you skip **backward**? Press **Right** to try it. Watch the ends of the list meet and take the same step again. **Left** undoes the step. **R** replays the motion.

![A line of songs bends into a loop. The marker crosses the join from the first song to the last.](docs/images/repeat.gif)

Two more experiments run offline.

| Command | Puzzle |
| --- | --- |
| `lore demo --lesson two-spaces` | Can reading a menu change which design Jinja throws out next? |
| `lore demo --lesson lemonade` | Why does the same order now earn a stamp? Follow both receipts past a fixed $8 line. |

For the full visual experience install Ghostty and run Lore there. On a local desktop, Lore can also open an installed Ghostty from a regular terminal. While your agent builds a lesson, a compact ASCII display shows the question, current task and elapsed time. Graphics return when the lesson is ready. The slides have captions and wait for you to advance.

![Lore in graphics mode with a project question, a suggested commit walkthrough and a saved lesson](docs/images/ask.png)

## Use your own coding agent

For project questions, install a supported CLI, sign in and make sure it is on PATH. To invoke Lore directly from your agent, run `lore setup codex`, `lore setup claude`, `lore setup grok` or `lore setup` for all three. Start a new coding session after setup. Git enables revision scopes. GitHub PRs also need an authenticated `gh`.


## Start in the agent you already use

| In | Try |
| --- | --- |
| Codex | `$lore show me an input that behaved differently before my last commit` |
| Claude Code | `/lore follow an upload from the record button to someone's headphones` |
| Grok Build | `/lore walk me through PR 42. What assumption should I test?` |

Already got a useful explanation? Ask `$lore visualize your last answer` in Codex or `/lore visualize your last answer` in Claude Code. The skill uses the same conversation and publishes the formatted answer locally, without starting another agent. Follow up in the same conversation to keep that context. Keep Lore running in a second pane to see new lessons arrive, or run `lore open` in the same checkout after publication.

## Start from any terminal

Run `lore`. Type a question, pick a suggestion or resume a saved lesson. **Tab** opens the scope picker. **Ctrl+A** cycles agents. Click the controls or use the keys printed on screen. **Ctrl+D** opens offline examples.

```sh
lore ask --agent codex "Who uses this project and what does it do?"
lore ask --agent codex "Walk me through this project from first principles"
lore ask --path src/player "Why does seeking skip a beat?"
lore ask --changes "Could my edits affect existing playlists?"
lore ask --last "Why do three cups earn a stamp now?"
lore ask --pr 42 "Which part of the change should I test first?"
lore ask --base origin/main "What does this branch change?"
lore ask --follow "Explain it with smaller numbers"
```

![Two price changes traced on the same scale against the stamp rule](docs/images/price.png)

| During a lesson | Action |
| --- | --- |
| Left / Right or Space | Advance through each experiment and then move between slides |
| Up / Down or M | Change chapters or open the lesson list |
| / | Ask from this slide, with your current step and prediction attached |
| S / F / E | Draft a simpler explanation, a first-principles question or an edge case |
| B | Return to the step and answer where you branched off |
| A / T | Inspect source locations or read the transcript |
| R or [ and ] | Replay the animation or adjust a step |
| 1–4 | Select a diagram step, table column or suggested question. Edit the draft and press Enter to send. On quizzes, choose an answer |
| N / ? / Q | New question, keyboard guide or quit |

![The follow-up editor keeps the slide in sight and offers questions written by your agent](docs/images/follow.png)

Direct Codex requests use low reasoning effort to reduce wait time. Run `LORE_CODEX_EFFORT=inherit lore` to use your configured effort instead. Your agent settings stay unchanged.

**Privacy and cost** — Submitting through the question box or `lore ask` starts a fresh turn with your selected CLI. Scoped source excerpts and relevant lesson history may reach the agent provider and count against usage. Use a trusted project and an approved agent. Lore validates citation IDs, including an edited row per change chapter. Those checks cannot prove the explanation is correct. Read [how the agent bridge, scoping, storage and permissions work](docs/agent-workflow.md).

## Display modes

`lore demo` includes 15 lessons and 99 slides. Try `lore demo --lesson vertigo` for a dolly zoom, `--lesson key` for green-screen compositing or `--lesson mix` for a crossfade. The examples run locally and require no account.

| Environment or option | What to expect |
| --- | --- |
| SSH, tmux, screen or a terminal without an available graphics viewer | Animated character diagrams, your own terminal font, keyboard navigation and automatic resize. Use Page Up / Page Down for overflow. |
| Regular desktop terminal | Opens an installed Ghostty on macOS or graphical Linux. `LORE_NO_OPEN=1` keeps Lore in the current terminal. |
| Ghostty or Kitty | Graphics and mouse controls where space permits. **Ctrl+G** switches views. Use `--graphics` to explicitly request Kitty image support. |
| `lore --text` | Character diagrams with Unicode text in the language of your lesson. |
| `lore --ascii` | Printable ASCII art and labels. Symbols are approximated and unsupported letters become question marks. |
| `NO_COLOR=1 lore --ascii --still` | Monochrome, settled diagrams. |
| `TERM=dumb` | Line-by-line prompts without screen-control sequences. Use commands such as `:tab`, `:ctrl+d` or `:esc` in the editor. Enter a question, then press Enter again to confirm. |
| `lore open --ascii > lesson.txt` | Plain diagrams and captions from the latest lesson, with no terminal escapes. |

## Upgrading and developing

Previous agent lessons under `~/.lore/study` reopen in the native viewer. Run `lore forget` to remove the local study history for the current checkout. Older browser, course-export, video and narration commands have been retired. If your shell still points to the earlier package, remove its old link and check `command -v lore`.

```sh
go test ./...
go vet ./...
CGO_ENABLED=0 go build -o lore .
```

The implementation is in the root Go package. [answer.go](answer.go) validates the agent’s formatted response and [answer_view.go](answer_view.go) draws its sections, diagrams and tables. See [scope.go](scope.go) for Git evidence, [lesson.go](lesson.go) for validation and history, [agent.go](agent.go) for CLI turns, and [model.go](model.go) for the interaction model. [terminal.go](terminal.go) handles input and graphics transport. [canvas.go](canvas.go) and [diagram.go](diagram.go) draw the interface and animations. [experiment.go](experiment.go) and [ring.go](ring.go) render the reversible steps described in the [agent instructions](assets/teacher.txt).
