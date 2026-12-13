# Make an explainer

Start with a question someone can answer by watching. A good first experiment is to let two phones update one counter. Change when the second phone reads. Stop the film before it saves, predict the number, then play the last few seconds.

Run from the root of this checkout with Node 20 or later.

```sh
node bin/lore.js studio
node bin/lore.js studio --dir /path/to/project --out tour.html --no-open
node bin/lore.js studio --experiment docs/lemonade.json
```

Each invocation creates a new self-contained HTML file. Existing files are protected. The default location is the project's `.lore` directory. Use a recent browser with import maps. The first narrated build downloads Kokoro. Once the recordings are embedded you can play the file offline. Use `--voice bf_emma` to change narrator or `--no-voice` for a silent build.

**Voice** toggles the current recording. The script is recorded one thought at a time. When a take runs long the picture slows down for that chapter. A change to the script invalidates the old recording. If you see **+ Voice**, select a recording of the whole film that fits its duration. That recording lasts until you switch films or reload.

## Turn an observed change into a film

Say you raise the price of lemonade from two dollars to three. A customer ordering three cups now earns a stamp. The reward rule never changed. The order crossed the eight-dollar threshold.

[The example report](lemonade.json) records two outcomes for the same input. In the lab, use **Create → Open JSON** to load a report or a saved scene. You can also combine the two command-line options `--dir` and `--experiment` to put a report beside a map of the project. The report goes first. Lore trusts the supplied observations. Keep the tests or records behind them.

A request you can give a coding agent follows.

> Pick a real user action. Run it once on each version with the same input. Show me how you checked the results. Then write a comparison JSON file like docs/lemonade.json. Include one expected change, one thing that stayed the same and any surprise you can verify. Do not make up observations. Use plain language and leave out private information.

Use `type` equal to `comparison`. The title can have up to 90 characters, the input 50, the change 120 and the conclusion 180. Supply one to four rows with a name, before and after. All fields are strings. Each row field can have up to 32 characters. The film compares the displayed strings. Loading a report expands it into an editable scene.

## Animate something new

The following program sends a message between two people. Run it as an ES module in the project root. Load the resulting file in **Create**.

```js
import { writeFileSync } from 'node:fs';
import { Scene } from './web/motion.js';

const s = new Scene('How does a message travel?');
s.cue('Start', 'Ada writes a message for Lee.')
  .add('a','value',260,330,{text:'Ada',r:72,color:'#66d9ff'})
  .add('b','value',1020,330,{text:'Lee',r:72,color:'#ff8a99'})
  .connect('path','a','b',{bend:-150,dashed:true})
  .at(2).cue('Send', 'Watch the message cross the gap.')
  .send('a','b',3,{text:'Hello',bend:-150,color:'#ffe182'})
  .at(5).to('b',{glow:1,scale:1.12},.4);
writeFileSync('message.json', JSON.stringify(s.finish(7),null,2));
```

- The stage is 1280 × 720 design units. Leave the bottom 100 for captions. Times are seconds.
- Only `at(t)` and `wait(dt)` move the playhead. Other actions at the current time run together.
- `add` and `appear` create persistent objects. Choose a value, label, box, ring, dot, heart or page. Use `connect` for a wire and `send` for a traveling packet. Both follow moving endpoints. Use `focus(x,y,scale)` for camera moves.
- `to(id,properties,duration,delay,easing)` interpolates numbers and six-digit hex colors. Text switches halfway through. Choose smooth or linear easing. Later actions take over from the value already reached.
- `finish(duration)` validates version 1 scene data. `compile(spec)(seconds)` returns a map of object states. Rendering a saved scene executes no author JavaScript. See [examples](../web/examples.js) for the timing simulation and [models](../web/models.js) for the project films.
- **Save film** records the canvas with open captions in real time. Keep the tab visible. Format depends on browser support for MediaRecorder. A playing voice track is included in the exported video. Mute Voice before recording for a silent copy. Course rendering with `lore render` has its own narration and score.

## Read a project map

The project overview follows a file to a few of its imports. The ripple experiment goes in reverse, from a chosen file to files that refer to it. It offers up to 64 starting points and shows at most three examples at each of two distances. Cycles and shared destinations appear once. Short names come from filenames. Some projects have no recognizable local imports.

Use **Ask an agent** to turn a guess into a check. Add the outcome you want and one thing that must stay the same. Nothing gets sent automatically. A lab with a project includes file paths, labels and a short description. Check these and any supplied report before sharing.
