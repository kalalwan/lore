# Direct a course with a coding agent

A good first scene gives someone a reason to care about a tiny rule. Try asking, “If I erase the greeting, will the florist still get a note?” The first order omits the greeting. The next includes an empty greeting. The learner predicts which fields travel and then tries the rule on a survey.

## How it works

1. Run `lore direct --agent codex` or `lore direct --agent claude` inside a trusted project. Add `--focus "your question"` to narrow the subject. Lore writes a teaching brief and starts the installed client with a single prompt. The client keeps its usual permission checks, login and usage limits. Lore never reads its login tokens. Check [Codex sign-in](https://developers.openai.com/codex/auth) or [Claude Code account terms](https://code.claude.com/docs/en/legal-and-compliance) for your account. CLI configuration can affect how usage is billed.
2. Review the agent's work. The brief asks it to inspect the implementation and tests without running project code, then write a JSON draft. These instructions do not sandbox the client. Use its normal approval controls. A new direct session gets a fresh draft name. Exit the client to return to Lore.
3. Lore resolves each literal anchor against the current local scan. It checks structure, limits, distinct cases, quiz choices and unambiguous source matches before replacing the saved plan. An invalid draft leaves the installed plan intact. Fix the file reported in the error, then run `lore direct --import path/to/draft.json`. The approved slides open in the terminal. Use `--no-open` to install only.
4. Run `lore` to reopen the slides. Use `lore build --no-model --no-voice` for a separate browser course. The lab is also available via `lore studio --dir .`. The generated plan is local to this checkout. Keep a copy outside `.lore` before clearing generated data.

For an existing IDE session or a remote coding agent, run `lore direct` and give your agent the printed prompt. Check with `lore direct --check .lore/draft.json`, then import it. The check does not install or render anything. Repeat the workflow when behavior changes. On a subsequent build Lore can relocate a moved anchor. If one disappears or becomes ambiguous, fix the plan or move `.lore/lessons.json` aside. The same line can acquire a different meaning when surrounding code changes.

## What an agent can draw

The complete prompt and example are in `.lore/brief.md`. A [working plan](../examples/lessons/jinja2.json) shows the fields. Each plan can hold 1–12 lessons. The brief asks for a short connected sequence. Each lesson needs two to four source locations, an opening, two or three experiments, an explanation, a new question, a change request and a guard against breaking existing behavior. Optional `line` fields in bundled examples record the evaluated snapshot. Import always resolves the actual anchor.

| Model | What to supply | What Lore does |
| --- | --- | --- |
| `first` or `last` | Three to five named candidates. Use an empty string for a missing candidate. | Searches from the specified end and selects the first available answer. |
| `recent` | Labels 1 and 2, with four to six requests per case. | Simulates a two-place shelf, replaying reuse and eviction. The learner can also choose a new sequence. |
| `pipeline` | Three to five observations per case, including the outcome. | Animates the supplied steps and contrasts the results. The author is responsible for the observations. |

A plan contains data only. Lore selects animation primitives, composes the timeline and draws the frames locally. The lab includes lesson text, paths, line numbers and explanations. It omits raw anchors and source excerpts. Inspect generated prose before sharing. Course exports include source by default.

## What to check yourself
Verify each predicted outcome and wrong answer against the current implementation or tests. A matching line establishes a location, and the interpretation still needs review. Check whether the analogy gives away the answer, whether a single changed condition explains the result and whether a learner can predict a new case. Choose a different example when a visual model would distort the actual behavior.
