# Lore

Ask how your project works. Follow the answer through animated diagrams in your terminal, make a prediction, and ask a follow-up from any slide.

## Install once

On macOS, Linux or WSL, use [GitHub CLI](https://cli.github.com/) signed in to an account with access to this private repository. Review [the downloader](get.sh) and [the installer](install.sh) before running them.

```sh
gh api repos/kalalwan/lore/contents/get.sh -H Accept:application/vnd.github.raw | sh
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
lore demo --lesson lemonade
```

Yesterday, three cups of lemonade cost $6. Today, the same order earns a stamp. Step through the receipts with **Left** and **Right**. Try **R** to replay, **[** and **]** to adjust the diagram, and **M** to explore more examples.

```text
     Three cups            Spend $8 or more?              Receipt
         (1)          -->          (2)          -->         (3)
       3 x $3                  $9 passes               Stamp earned
```

The same lessons run in regular terminals, editor panes, SSH sessions and multiplexers. Ghostty and Kitty can also display the embedded graphics.

![Lore in graphics mode with a project question, a suggested commit walkthrough and a saved lesson](docs/images/ask.png)

## Use your own coding agent

For project questions, install a supported CLI, sign in and make sure it is on PATH. To invoke Lore directly from your agent, run `lore setup codex`, `lore setup claude`, `lore setup grok` or `lore setup` for all three. Start a new coding session after setup. Git enables revision scopes. GitHub PRs also need an authenticated `gh`.


## Start in the agent you already use

| In | Try |
| --- | --- |
| Codex | `$lore show me an input that behaved differently before my last commit` |
| Claude Code | `/lore follow an upload from the record button to someone's headphones` |
| Grok Build | `/lore walk me through PR 42. What assumption should I test?` |

The agent uses its conversation and tools to write a lesson and publish it to the viewer. Follow up in the same conversation to keep that context. Keep Lore running in a second pane to see new lessons arrive, or run `lore open` in the same checkout after publication.

## Start from any terminal

Run `lore`. Type a question, pick a suggestion or resume a saved lesson. **Tab** opens the scope picker. **Ctrl+A** cycles agents. Click the controls or use the keys printed on screen. **Ctrl+D** opens offline examples.

```sh
lore ask --agent codex "Walk me through this project from first principles"
lore ask --path src/player "Why does seeking skip a beat?"
lore ask --changes "Could my edits affect existing playlists?"
lore ask --last "Why do three cups earn a stamp now?"
lore ask --pr 42 "Which part of the change should I test first?"
lore ask --base origin/main "What does this branch change?"
lore ask --follow "Explain it with smaller numbers"
```

![An animated lesson about the stamp rule with clickable slide navigation, captions and follow-up prompts](docs/images/lesson.png)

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

## Display modes

`lore demo` includes 14 lessons and 110 slides. Try `lore demo --lesson vertigo` for a dolly zoom, `--lesson key` for green-screen compositing or `--lesson mix` for a crossfade. The examples run locally and require no account.

| Environment or option | What to expect |
| --- | --- |
| Ordinary terminal, SSH, tmux or screen | Animated character diagrams, your own terminal font, keyboard navigation and automatic resize. Use Page Up / Page Down for overflow. |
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

The implementation is in the root Go package. See [scope.go](scope.go) for Git evidence, [lesson.go](lesson.go) for validation and history, [agent.go](agent.go) for CLI turns, and [model.go](model.go) for the interaction model. [terminal.go](terminal.go) handles input and graphics transport. [canvas.go](canvas.go) and [diagram.go](diagram.go) draw the interface and animations.
