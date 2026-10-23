# /brag plan — lore

## What it is
lore turns any git repository into a narrated video course that keeps itself up to date as the code changes. Everything runs on your machine.

## Who it's for
Engineers joining a codebase (and the leads onboarding them). Clone a repo, run `lore`, watch it explain itself.

## What sets it apart
- You direct the curriculum in plain words from the terminal ("skip deep dives, add a lesson on how blueprints are registered").
- Lessons are story-driven videos: a question, a journey through the code, mechanisms drawn as working machines, real code with notes, voice-over and karaoke captions.
- When code changes, only the scenes that show the changed code are rewritten and re-voiced. Measured on Flask: one edit inside `register_blueprint` re-rendered 1 of 52 scenes.
- 100% local: local models, local voices, no accounts.

## Most impressive claim
"Re-rendered 1 of 52 scenes · 98% reused untouched" — straight from lore's own terminal output.

## Visual hook
A real repo's size slamming onto a dark stage ("18,472 lines of Flask."), then the answer: one command.

## Real UI shown
- The actual lore TUI (captured from a real run on Flask through a terminal emulator), including the curriculum review before/after an instruction.
- Actual lore lesson scenes, rendered by lore's own `web/scenes.js` (`stillFrame(scene, course, t)` is a pure function of time) from the real Flask course data.
- The actual web app (course page, architecture map, lesson page) from screenshots of the running app.
- The actual `lore update` output after a one-line edit.

## Tone
`cinematic`, borrowing lore's own stage look: deep navy, amber accent (#F7C04A), cyan signal (#5CE1E6), Inter type, JetBrains Mono for terminal. Soft dips through the background between scenes; one dramatic push at the update-loop beat.

## Share caption
Clone any repo, run `lore`, and watch it explain itself — narrated lessons you direct in plain words, rebuilt scene by scene as the code changes. All local.

## Storyboard (landscape 1920×1080, 30 fps, 26.4 s — a little over the 25 s guide to fit every feature)

| # | Time | Scene | On screen | Read-time check |
|---|---|---|---|---|
| 1 | 0.0–2.8 | Hook | Dark stage. "18,472" counts up huge, "lines of Flask." settles; "Day one. Where do you start?" Faint real Flask code drifts behind. | 6 words → 1.8 s settled |
| 2 | 2.8–6.8 | Reveal | Terminal: `lore` typed in `~/code/flask`; the real lore TUI unrolls (language bars, narrator choice). Headline: "lore turns any repo into a course." | 7 words → 2.1 s |
| 3 | 6.8–11.0 | Direct it | Real course plan. The instruction types itself; deep dives strike through, "How blueprints are registered" appears in green, header drops to 9 lessons. Headline: "Direct it in plain words." | 5 words → 1.5 s |
| 4 | 11.0–15.8 | Watch it | Three real lore scenes in a player: overview hook → routing as a rail-yard machine → `register_blueprint` with a code note; karaoke caption per scene. Headline: "Story-driven lessons, voiced on your machine." | 6 words → 1.8 s |
| 5 | 15.8–20.2 | It keeps up | The diff line types into `app.py`; `lore update` runs (real output); 52 real scene thumbnails are scanned, one pops amber and re-renders. Headline: "Code changes. Only that scene re-renders." | 6 words → 1.8 s |
| 6 | 20.2–23.6 | Everything else | The web app fans in: architecture map, course page, ⌘K search. Chips: Architecture map · ⌘K search · Ask the code · Quizzes · Git hook | 10 words → 2.5 s |
| 7 | 23.6–26.4 | Outro | Cube mark + "lore" wordmark; "Learn any codebase."; `$ cd your-repo && lore`; "Runs 100% on your machine." | 8 words → 2.3 s |

## Sound
One piece in A minor on a 75 BPM grid (16th = 0.2 s, so every cut lands on the grid), matching lore's in-app score (Am7 → Fmaj7 → Cmaj7 → G): warm pad, soft sub pulse from scene 2, a light hat from scene 3, rise into scene 5, resolve on the outro. Typing clicks are tiny and filtered, whooshes are tuned noise under the music, and the "1 of 47" moment gets a chime on A.

## Privacy
The course data comes from a public repo (Flask). The local path in the TUI header is replaced with `~/code/flask`. No personal data appears.
