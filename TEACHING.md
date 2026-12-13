# The teaching engine

lore builds every lesson from one teaching plan as a narrated **explainer**. A second telling, a **story** (one new hire's stream of thought through her first week), uses the same moves, facts and quiz; it is paused for now and only built with `LORE_STORIES=1`.

## Moves

A lesson is a sequence of teaching moves, and each scene does exactly one:

| Move | What it does | Explainer | Story |
|---|---|---|---|
| motivate | Sets up a problem the learner feels | Hook question | Where she is in her week, the bug her lead just dropped on her, her own question |
| predict | Asks what they expect before showing it | Question, options, a "think" ring | She guesses before she looks, and asks for yours |
| contrast | Puts the common wrong idea next to the right one | Two cards, the guess struck through | Her first instinct, then she catches it |
| mechanism | Builds a model of how it works | Machine figure, map, route | "I picture a rail yard..." |
| evidence | Shows the real lines that prove it | Highlighted code | "Found it. router.ts." |
| consequence | Names what this explains elsewhere | "What this explains" | "Oh. So that's why..." and back to the bug |
| check | Asks a question only understanding can answer | The player waits for an answer | "Quick test. For both of us." |

Worked example, the routing lesson for Hono:

1. **motivate**: "Every request shows up at the same front door. So how does each one end up in exactly the right function?"
2. **predict**: "One front door, hundreds of handlers. How does a request find the right one?" A ring fills for 2.5 seconds while you think.
3. **contrast**: "A common first guess: the code checks the URL against every route, one by one, on every request. Not quite. Routes are registered once at startup into a table."
4. **mechanism**: the rail-yard figure.
5. **evidence**: the real functions, with one line highlighted.
6. **consequence**: "That is why a route defined after startup, or in a file that never gets imported, simply never matches."
7. **check**: an inline question. The video waits until you answer.

## Where the taste lives

`src/teach/taste.js` is the human part of the engine. Edit it the way you would edit a style guide:

- `CONCEPT_TEACH`: for each mechanism, the prediction question, the real wrong guess, the correction, the payoff, and the story incident.
- `GLOSSARY`: words a newcomer may not know, each with a plain definition. The critic adds a definition the first time one of these words is heard.
- `RULES`: the rules every telling is checked against, in plain sentences, each with a small check.

Lesson builders in `src/plan.js` decide which moves a lesson gets. For example, the architecture lesson asks you to guess the hub before the map reveals it.

## The critic and the simulated classroom

After a lesson is planned, `src/teach/critic.js`:

1. Applies the fixes it can make safely. Right now that means defining jargon on first use, in built-in narration only. Narration written by a model is left as written.
2. Checks both tellings against `RULES`.
3. Runs the **simulated classroom** (`src/teach/classroom.js`). Three learners watch scene by scene:
   - someone new to the language
   - someone coming from another language
   - a veteran of the language who is new to the repo

   Each learner is a set of things they already know. The walk-through notes where each one would get lost: a term they don't know, a code name heard before it appears on screen, too many new names in one scene, narration too fast for the time on screen, or more than 80 seconds without being asked to think.

The idea of letting generated personas react to material before it ships comes from [MiroFish](https://github.com/666ghj/MiroFish). Here it runs locally and without a model. The lesson page's **Teaching** tab shows the moves, the rules, the classroom notes and the fixes.

## Story mode

> Story mode is paused: lessons are built and shown as explainers only. The code below is kept and
> tested, and `LORE_STORIES=1` turns it back on for experiments.

`src/teach/story.js` builds the story. The **story bible** is saved to `.lore/story.json` in the repo, so the cast, voices and season stay the same across rebuilds and a team can edit them by hand:

- **Teller**: the hero, the audience the curriculum names, thinking out loud in the first person. One
  voice for the whole season (Kokoro's best, `af_heart`), which is easier to follow than a cast.
- **People in her head**: the mentor, who looks after the part everything depends on, and the lead, who
  runs reviews and releases. She remembers what they said and imagines what they'd ask; they never speak.
- **Season**: a one-week arc, such as "ship a new endpoint by Friday". The lessons become episodes from Monday to Friday, and the last episode resolves the arc.
- **Continuity**: when an episode builds on an earlier one (the two share files), she notices ("Wait. I've seen half of this already, at the yard.").

Every story line is built from the explainer's own sentences and the taste guide, so the story never introduces a fact the explainer doesn't have. With a model connected, her thoughts are rewritten under the story rules: same moves, facts only from the scene, one speaker, no musing over code, and the wrong idea always caught. The result is validated before it's used, and a rewrite that puts anyone else on the soundtrack is thrown away.

Updates stay cheap. A story scene has its own fingerprint, so only scenes whose content changed are rewritten, and audio is cached by voice and text.

## The writers' room

Story mode should sound like a real person thinking, not a training video. `src/teach/craft.js` writes
down how, and both the built-in writer and a connected model follow it:

- **She wants something.** Amara wants to ship by Friday without looking lost. The Friday deadline gets
  closer every episode, and the bug she's chasing is always someone's real problem.
- **She wonders before she knows,** the way Jonah teaches in The Goal. A new mechanism opens with the
  lead's problem, her frustration, and the question her mentor would ask, not the explanation.
- **Thoughts are short.** No thought runs past about 40 words or three sentences, fragments are fine,
  and contractions are used the way people use them.
- **She talks to you sometimes,** like a friend at the next desk: "What's your guess?"
- **Nothing is said twice in a season.** A function she read yesterday is "an old friend" today.
- **No generated-sounding phrases.** The banned list comes from Wikipedia's "Signs of AI writing" (via the
  humanizer skill): signposting ("let's dive in"), significance words ("crucial", "key"), chatbot
  politeness ("great question"), and our own old template lines.

**How it sounds.** Each thought is recorded whole, so the voice keeps its own rhythm across sentences.
Between thoughts there's a beat, a little longer after a question she asks herself. Every line is
levelled to the same loudness, and code is spoken the way engineers say it ("reg-ex router", "four oh
four", "slash posts slash id").

Before a story is recorded, a **table read** checks every line against these rules. With a model
connected, any scene that fails goes back to the model once with the notes, and the revision is kept
only if it reads better. The lesson's Teaching tab shows the result.

Worked example, the opening of Hono's routing episode:

> 9:40. The yard.
> Sofia again. A new endpoint returns a 404, even though the handler is right there in the code. Three days to Friday.
> I added a print statement. It never prints.
> What would Ines ask? She'd tell me to stop staring at the handler. Every request shows up at the same front door. So how does each one end up in exactly the right function?

An earlier version was a three-voice drama. It had more going on and was harder to follow: listeners
had to track who was speaking as well as what the code does.

## Machines

The mechanism scene of a lesson is drawn as a real machine, not a diagram. lore first imagines which
object fits the idea, then designs it, then checks it, then draws it live in the browser.

1. **Imagine.** Pick a real, well-made object whose working maps one-to-one onto the idea, and say which
   part stands for which idea. Routing becomes a railway yard worked from a switch tower: the request is
   a wagon, the route table is the lever frame, one lookup is one thrown lever, each handler is a siding
   ending at a buffer stop. Flask blueprints become a player piano: the blueprint is a roll punched before
   any app exists, `register_blueprint` feeds it into the app's player, `url_prefix` is the transpose
   lever, and each note adds one route to the `url_map`.
2. **Design.** The idea becomes JSON in a fixed parts catalogue (plate, block, post, cylinder, rod, track,
   lever, wagon, stop, plaque, cabin, spring, drum, sheet), with rigs that move parts over the scene and
   beats that set the card's live readout. See `src/teach/machine.js`.
3. **Check.** The critic rejects designs that would not render and flags craft problems: too few parts,
   more or less than one lit accent, nothing moving, fewer than three idea-to-part mappings, no readout,
   too many words in the drawing, an abstract object ("boxes", "layers"). With a model, a flagged design
   goes back once with the critic's notes.
4. **Draw.** `web/machine/` renders the design as an isometric figure on paper, as a pure function of
   time, so the player can seek it. Light paper in the Ledger and Reading room looks, dark in Theater.

Without a model, lore uses machines it already knows (the switch tower and the player piano), filled in
with names read from the code. With a model connected, any mechanism lesson can get its own machine.
Designs are kept in `.lore/machines.json`; edit one by hand and it is used as is until the code changes.

The drawing rules (the object is the explanation, many small parts, four-tone shading, one lit accent,
words kept to names, a framed card with a live readout, calm eased motion) follow
[Anatomy](https://github.com/wheresryan22/anatomy) (MIT). lore's renderer is its own code.

## One world, one beat sheet, one season per learner

The parts of lore work as one, the way The Goal teaches through a single plant: the curriculum, the
story, the world and the checks all write into the same record, and nothing ships until they agree.

**The world** (`src/teach/world.js`, saved in `.lore/world.json`). A course happens in one place: a
railway station for a web app, a plant for anything else. Every lesson happens at a set in it (routing
at the yard, auth at the inspector's gate, blueprints at the bandstand), and every machine is built
for its set: the production designer is told where the machine has to live. The story opens each
episode at its set, she pictures its machine when she needs it, and the course page draws
the whole place with the machines installed so far.

**The beat sheet** (`src/teach/beats.js`). One row per lesson:

| idea | wrong idea | crisis | mentor asks | set and machine | proof | repair | needs |
|---|---|---|---|---|---|---|---|

The unison critic checks that the columns agree: the crisis opens on a problem and the mentor asks
before explaining; the machine has a place in the world; the check needs the idea to answer (no
"which file defines X"); one wrong option is the common wrong idea, so a miss says exactly what to
repair; there is a repair scene; and everything a lesson needs comes before it. When the check tests
trivia, the critic replaces it with a proof: a small new situation, written in `PROOFS` in taste.js,
brought by the machine's design, or (with a model connected) written by the model once and kept.
The curriculum also reorders mechanisms so each comes after what it is built on (auth after routing).

Worked example, routing in Hono:
- idea: routes are registered once into a table; each request is one lookup
- wrong idea: the router tries every route in turn
- crisis: a new endpoint returns a 404 though the handler is right there
- set and machine: the yard, a switch tower with one lever per route
- proof: "A request arrives for /json. What does the router do?" The options are the lookup, trying
  the routes one by one (the wrong idea), and asking every handler.
- repair: the contrast scene, the switch tower, then the proof again.

**The season** (`web/season.js`). Each learner's season is re-plotted in the browser from their answers,
using The Goal's five focusing steps: find the constraint (a missed proof first, else the idea the most
later lessons wait on); make the next episode about it; let every other episode's order follow; clear it
with the proof; repeat. A wrong answer that matches the common wrong idea moves a three-scene repair to
the front. Episode numbers and days follow the learner's season, which is why the narrator says the
time and the set but not the day.
