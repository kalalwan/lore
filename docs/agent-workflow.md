# Studying with a coding agent

Ask a question while the design decisions are still in your coding conversation. For example, “Lore, show me why changing the score didn't redraw the screen. Start with a person watching a game.” Ask the next question in that conversation to keep its full context. The agent can check implementation details and tests using its existing permissions. It formats its answer and chooses useful diagrams, tables or experiments. You can also ask it to visualize an explanation you already received.

## Why a skill and a terminal viewer

[Codex skills](https://developers.openai.com/codex/skills), [Claude Code skills](https://code.claude.com/docs/en/skills), and [Grok Build terminal skills](https://docs.grok.com/build/features/skills-plugins-marketplaces) all support personal SKILL.md files. One skill keeps generation in the existing conversation and leaves permissions with the client. Lore reads its own terminal pane. Nothing tries to inject keys into a running agent or read a chat database.

| Client | Personal skill installed by Lore | Example in a fresh agent session |
| --- | --- | --- |
| Codex | `~/.agents/skills/lore/SKILL.md` | `$lore trace a checkout from button to receipt` |
| Claude Code | `~/.claude/skills/lore/SKILL.md` | `/lore teach me the last commit` |
| Grok Build | `~/.grok/skills/lore/SKILL.md` | `/lore walk me through PR 42` |

Run `lore setup codex`, `lore setup claude`, or `lore setup grok`. Plain `lore setup` installs all three. Each installation copies one file, upgrades unedited Lore 0.3 and 0.4 templates, preserves custom instructions and leaves client settings untouched. To uninstall, remove the installed Lore SKILL.md. To update, review or move aside a different existing copy before rerunning setup.

For a project overview, the first paragraph explains who uses it and what work it saves. The agent can answer a narrow question in one paragraph or introduce unfamiliar ideas before walking through a system. Quizzes remain available in examples and saved lessons.

## What the agent can draw

The [shared teaching instructions](../assets/teacher.txt) give the agent examples of the JSON Lore accepts. The agent chooses the examples and the teaching sequence. Lore draws each state locally and calculates the motion between states. Use Left and Right to step through a sequence, or click the progress marks below the picture.

- A **flow** traces a transformation through two to four steps. Click a step or press its number to draft a question about it.
- A **table** shows sample output or a comparison. Click a column or press its number to ask what it means. Review your draft before pressing Enter.
- A **scale** holds the same axis and optional reference line across every step. Try asking which requests get through a rate limit.
- A **track** keeps each named object recognizable as it moves between positions. Ask which object gets evicted when the cache is full.
- A **ring** bends an ordered list into a loop. One marker moves to a neighbor on each step. Ask why the song before the first one is the last one.

A wrong prediction can trigger a hint specific to that choice. Ask a follow-up before trying again to let the agent see the reasoning you were testing.

## What runs

1. The skill runs `lore brief --agent codex --last --question "Why was this necessary?"` or an equivalent command. Lore issues a request ID and returns a visual contract plus numbered source excerpts. A second brief replaces the pending request for that checkout.
2. The agent runs `lore publish REQUEST_ID` with its JSON on stdin. Lore validates the shape, lengths, quiz index, visual parameters and per-slide references. A change lesson needs at least one edited line per chapter. These checks verify locations. Judge the explanation against its sources with A, especially when the sample is small.
3. Publication replaces local history atomically. An open viewer watches for new lessons. On a local desktop, Lore can launch an installed Ghostty on macOS or graphical Linux. Use `lore open` in a second pane if launching is blocked, over SSH or in a multiplexer. Set `LORE_NO_OPEN=1` or publish with `--no-open` for a manual launch.
4. In the agent chat, ask “Lore, explain that slide like I'm new to this.” The skill uses `--follow` to include the last viewed slide, current experiment step, selected answer, earlier captions and up to six questions on this path. For a project overview Lore can leave out the previous exercise and still keep the return path with B. To explore another area, ask for a new scope.

## Asking directly from the terminal

`lore ask` and submitting a question in the viewer use a fresh invocation of [codex exec](https://developers.openai.com/codex/noninteractive), [claude -p](https://code.claude.com/docs/en/headless), or [grok -p](https://docs.grok.com/build/cli/headless-scripting). Lore supplies the relevant lesson context. The rest of the original agent conversation stays in that client. Use a current signed-in CLI on PATH. The first direct question needs `--agent`. Future direct questions default to the last teacher for that checkout. Set `--agent` to switch. Inside the viewer a question goes to the slide's teacher.

The CLI runs in a fresh temporary directory. Codex uses an ephemeral read-only sandbox. Claude gets no built-in tools and strict MCP configuration. Grok gets Read for a temporary lesson file. The temporary directory is removed after completion. Local client settings, hooks, provider retention and billing can still apply. Codex receives a per-invocation low reasoning effort override unless you set `LORE_CODEX_EFFORT=inherit`. The skill inside an existing agent uses the settings of that conversation. Each submission can use a second turn to correct invalid lesson data. Each invocation has a three-minute timeout. Escape cancels a pending viewer request. Ctrl-R resumes your place from the question editor. Ctrl-U clears the draft.

If Claude reports that its model is unavailable, update the client or choose a supported model with [ANTHROPIC_MODEL](https://code.claude.com/docs/en/model-config). On older clients that lack skills or headless flags, update before using Lore. For Grok, check `grok inspect` for the skill. For a client without permission to write local state or launch Ghostty, approve only the requested Lore command if appropriate or use the CLI in your own terminal.

## Scope and privacy

- Project and root-relative path use the current checkout. A Git checkout includes tracked and non-ignored untracked files. A plain directory uses a local walk with built-in exclusions. `--changes` reads the net working tree against HEAD plus non-ignored new files. An edit staged and then reversed in the working tree has no net change.
- `--last` compares HEAD with its first parent, or reads a project's first commit as additions. `--base origin/main` compares the merge base with HEAD. `--pr current` and `--pr 42` use authenticated GitHub CLI metadata, fetch missing commits from origin by object ID if necessary and compare the merge base with the PR head. The active branch and index stay put. Shallow checkouts may need more history. Use `--path` with a diff to study a subset.
- Direct teaching samples relevant source neighborhoods. It searches at most 180 candidate files and excerpts up to 24, favoring query terms and entry points. It skips binary data, common generated files, credential filenames and some secret-like lines. Filters are incomplete. Use trusted checkouts and agents authorized to receive their contents. The native skill can inspect additional files through its client. Never treat a path filter as a security boundary.
- The latest 24 lesson turns, cursor and pending request metadata are stored under `~/.lore/study` per checkout. Set the same absolute `LORE_HOME` for the viewer and agent to relocate storage. Local history contains questions, generated explanations, paths, line numbers and hashes. Source excerpts are omitted from the history, though model text can quote them. Close the viewer and run `lore forget` to clear one checkout. Agent-managed logs and sessions have separate retention rules.
- Committed lessons keep the cited revisions. Working-tree lessons are checked against sampled lines at publication and can go stale afterward. Ask for a new lesson after further edits.
