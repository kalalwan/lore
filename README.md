# Lore

Ask your coding agent how something works. Explore its answer in a silent, animated terminal lesson, then ask another question from any slide.

![Lore in Ghostty with a project question, a suggested last commit walkthrough and a saved lesson](docs/images/ask.png)

## Install

Lore is a single executable for macOS and Linux. It embeds the renderer, fonts, teaching instructions, agent skill and offline lessons. It runs without Node, npm, a browser or a local server.

Run these commands from this checkout.

```sh
./install.sh
lore setup
```

The installer builds into `~/.local/bin` by default. Put that directory on your PATH. Set `LORE_BIN_DIR` to choose another destination. Use Go 1.24+ for development. If Go is missing, the installer downloads a checksum-verified compiler into your user cache on Apple Silicon, Intel Mac, Linux arm64 and Linux amd64. The initial build needs network access for Go modules. The resulting binary runs on its own.

For a specific agent, run `lore setup codex`, `lore setup claude` or `lore setup grok`. Open a fresh coding session in the project you want to study. Use a signed-in CLI on PATH. Git enables revision scopes. GitHub PRs also need an authenticated `gh`.

## Start in the agent you already use

| In | Try |
| --- | --- |
| Codex | `$lore show me an input that behaved differently before my last commit` |
| Claude Code | `/lore follow an upload from the record button to someone's headphones` |
| Grok Build | `/lore walk me through PR 42. What assumption should I test?` |

The agent uses its conversation and tools to write a lesson and publish it to the viewer. Follow up in the same conversation to keep that context. If Ghostty doesn't open, run `lore open` in another terminal in the checkout.

## Start in Ghostty

Run `lore`. Type a question, pick a suggestion or resume a saved lesson. **Tab** opens the scope picker. **Ctrl+A** cycles agents. Click the controls or use the keys printed on screen. **Ctrl+D** opens offline examples.

```sh
lore ask --agent codex "Walk me through this project from first principles"
lore ask --path src/player "Why does seeking skip a beat?"
lore ask --changes "Could my edits affect existing playlists?"
lore ask --last "Why did the crossfade sound quiet before this?"
lore ask --pr 42 "Which part of the change should I test first?"
lore ask --base origin/main "What does this branch change?"
lore ask --follow "Explain it with smaller numbers"
```

![An animated lesson about a music mix with clickable slide navigation, captions and follow-up prompts](docs/images/lesson.png)

| During a lesson | Action |
| --- | --- |
| Left / Right or Space | Step through slides at your own pace |
| Up / Down or M | Change chapters or open the lesson list |
| / | Ask from this slide, with your prediction attached |
| S / F / E | Draft a simpler explanation, a first-principles question or an edge case |
| B | Return to the slide and answer where you branched off |
| A / T | Inspect source locations or read the transcript |
| R or [ and ] | Replay the animation or adjust a step |
| 1–4 | Test a prediction |
| N / ? / Q | New question, keyboard guide or quit |

![The follow-up editor keeps the slide in sight and offers questions written by your agent](docs/images/follow.png)

**Privacy and cost** — Submitting through the question box or `lore ask` starts a fresh turn with your selected CLI. Scoped source excerpts and relevant lesson history may reach the agent provider and count against usage. Use a trusted project and an approved agent. Lore validates citation IDs, including an edited row per change chapter. Those checks cannot prove the explanation is correct. Read [how the agent bridge, scoping, storage and permissions work](docs/agent-workflow.md).

## Offline and text modes

`lore demo` includes 13 lessons and 106 slides. Try `lore demo --lesson vertigo` for a dolly zoom, `--lesson key` for green-screen compositing or `--lesson mix` for a crossfade. The examples run locally and require no account.

Ghostty and Kitty display native frames. Other terminals, tmux and screen start in text mode. Use `--text` or `--graphics` to override detection, `--still` for settled frames, or **Ctrl+G** to switch views. Terminal text mode uses your terminal fonts for languages outside the embedded Latin fonts. Redirect `lore open` to print the latest lesson as text.

## Upgrading and developing

Previous agent lessons under `~/.lore/study` reopen in the native viewer. Run `lore forget` to remove the local study history for the current checkout. Older browser, course-export, video and narration commands have been retired. If your shell still points to the earlier package, remove its old link and check `command -v lore`.

```sh
go test ./...
go vet ./...
CGO_ENABLED=0 go build -o lore .
```

The implementation is in the root Go package. See [scope.go](scope.go) for Git evidence, [lesson.go](lesson.go) for validation and history, [agent.go](agent.go) for CLI turns, and [model.go](model.go) for the interaction model. [terminal.go](terminal.go) handles input and graphics transport. [canvas.go](canvas.go) and [diagram.go](diagram.go) draw the interface and animations.
