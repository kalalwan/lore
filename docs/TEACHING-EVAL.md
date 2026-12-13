# Teaching review across seven projects

We built full courses from local source snapshots before and after the change, with no remote writer or voice service. Codex agents inspected examples, wrote ten lessons and reviewed each other's reasoning. The second build imported the plans under [examples/lessons](../examples/lessons). This is a source and playback review. We have no human learning outcomes yet.

| Snapshot | Code files | First problem we saw | New prediction |
| --- | ---: | --- | --- |
| Homebrew 013bf00d55 | 2,146 | The opening map centered on a style checker. | Can an install preview stop after listing the app if there is also a tool? |
| npm 11.5.2 | 117 | The first call path explained indentation. | If automatic jobs are off, does requesting a poster still draw it? |
| Ziglings f39b462 | 121 | The map missed the exercise checker, though a later trace found it. | Does moving one space to the other edge change a passing answer? |
| Jinja2 2.11.3 | 27 | The first trace followed error reporting. | Can one extra menu order change which design gets evicted? |
| Requests 2.32.3 | 18 | Diagnostics led the map. A docstring example became a claim about three retries. | Does an erased note travel? What happens to a submitted form on a second trip? |
| Flask 1.1.2 | 18 | The first trace explained environment settings. | If the doors are closed and the show is sold out, which reply wins? Who finishes it? |
| nvm bab86d5 | 7 | The map favored a Makefile and found no call path. | Can the nearest note select an older installed version? |

Homebrew, nvm and Ziglings came from Git archives. The Python projects used installed package sources. npm used its CLI package, including lib and bin. The package samples omit parts of the upstream repositories. A checkout with a different source layout may need updated proof paths.

## Checks and limits

- The baseline had 125 lessons and 269 quiz items. Thirteen had empty correct answers, five in Homebrew, three each in Requests and Flask, and two in Jinja. The rebuilt courses had 132 lessons and 265 quiz items. All had distinct, nonempty options and valid answer indices. This checks shape, not conceptual correctness.
- Numeric extraction now discounts comments, strings, examples and ambiguous assignments. Authentication needs evidence of identity verification. This removed the false authentication lesson about Homebrew's version parser. Conservative checks can miss unusual implementations.
- All ten authored lessons led their respective courses in the planned order. The 36 literal anchors resolved uniquely. A browser exercised 26 cases, seeking, quiz feedback and a custom shelf sequence. The six Python lessons also received isolated logic checks with mocked collaborators. The other four examples were reviewed against source. We did not run the seven projects as end-to-end applications.
- Automatic maps and reading paths still have limitations. A shell project can lack a trace, a utility can outrank a core behavior, and an import cannot tell us which branch ran. The examples use four visual models. Richer behavior, including parallel activity and failures over time, can require another model.
- The agent CLI handoffs were tested with local stand-ins. The actual authoring and independent review used Codex agents in this session. A separate live subscription invocation could not start in the sandbox. No live Claude session was used.

## Repeat the review

Run `npm run showcase` for the recorded examples. To re-resolve all references against snapshots, put each under a directory named after its JSON file, without the extension. Run `node examples/showcase.js rebuilt.html /path/to/snapshots`. The output must be a new file.

For an individual snapshot, run these commands from Lore's checkout, adjusting the paths as needed.

```sh
node bin/lore.js direct --dir /path/to/requests --check examples/lessons/requests.json
node bin/lore.js direct --dir /path/to/requests --import examples/lessons/requests.json --no-voice --no-open
node bin/lore.js build --dir /path/to/requests --full --no-model --no-voice
```

The next evaluation should involve beginners. Give each person an unseen case before and after the lesson. Ask them to predict the result, explain why, and tell a coding agent what must keep working. Record those three answers separately. Being able to repeat the story alone does not establish that someone can apply the rule.
