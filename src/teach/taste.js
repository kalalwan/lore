// Teaching taste, written down. This file is the human part of the engine: what a good teacher asks
// before showing a mechanism, the wrong idea people really bring to it, the correction, the payoff,
// and (for story mode) the everyday incident that makes someone need it.
//
// Rules of thumb for editing:
// - A "guess" must be a mistake real engineers make, never a straw man.
// - A "right" answer corrects the guess in one sentence, without code names (the evidence scene has those).
// - "consequence" names something the learner will now recognise elsewhere.
// - "incident" is a small, believable work moment. No melodrama, no outages that would get someone fired.

export const MOVES = {
  motivate: { label: 'Motivate', does: 'Sets up a problem the learner feels' },
  predict: { label: 'Predict', does: 'Asks what they expect before showing it' },
  contrast: { label: 'Contrast', does: 'Puts the common wrong idea next to the right one' },
  mechanism: { label: 'Mechanism', does: 'Builds a model of how it works' },
  evidence: { label: 'Evidence', does: 'Shows the real lines that prove it' },
  consequence: { label: 'Consequence', does: 'Names what this explains elsewhere' },
  check: { label: 'Check', does: 'Asks a question only understanding can answer' },
};
export const MOVE_ORDER = ['motivate', 'predict', 'contrast', 'mechanism', 'evidence', 'consequence', 'check'];

// Default move for each scene kind, when a lesson builder doesn't say.
export const KIND_MOVE = { hook: 'motivate', episode: 'motivate', predict: 'predict', contrast: 'contrast', figure: 'mechanism', stats: 'mechanism', cast: 'mechanism', journey: 'mechanism', arch: 'mechanism', deps: 'mechanism', tree: 'mechanism', code: 'evidence', terminal: 'evidence', takeaways: 'consequence', check: 'check' };

export const CONCEPT_TEACH = {
  routing: {
    predict: 'One front door, hundreds of handlers. How does a request find the right one?',
    guess: 'The code checks the URL against every route, one by one, on every request.',
    right: 'Routes are registered once at startup into a table. Each request is a lookup in that table, not a search through the code.',
    consequence: 'That is why a route defined after startup, or in a file that never gets imported, simply never matches.',
    incident: 'A new endpoint returns a 404, even though the handler is right there in the code.',
  },
  middleware: {
    predict: 'Every request needs logging and auth. Where should that code live so nobody repeats it?',
    guess: 'Each handler calls the logging and auth helpers itself.',
    right: 'The shared steps wrap the handler. Each one runs, then hands the request on, and the response comes back through them in reverse.',
    consequence: 'Order matters. A step registered before auth sees requests that auth would have rejected.',
    incident: 'A request is logged as successful, but the user saw an error page.',
  },
  cache: {
    predict: 'The same slow lookup runs a hundred times a minute. What would you do?',
    guess: 'Store every answer forever, so nothing is ever computed twice.',
    right: 'A cache keeps only a limited number of answers and throws the oldest away, because memory is finite and answers go stale.',
    consequence: 'When a value looks out of date, the first question is whether it came from the cache.',
    incident: 'Someone updates a record and the page keeps showing the old value.',
  },
  queue: {
    predict: 'A job takes thirty seconds. Should the user wait for it?',
    guess: 'Start the slow work in the request and make it faster later.',
    right: 'Put the job on a queue and answer right away. Workers pick jobs off the queue at their own pace.',
    consequence: 'So "done" in the response means "accepted", not "finished". Anything that needs the result has to check back.',
    incident: 'A user clicks export, the page spins, and the request times out.',
  },
  ratelimit: {
    predict: 'One client sends ten thousand requests a second. What protects everyone else?',
    guess: 'The servers will just scale up to absorb it.',
    right: 'A limiter gives each caller a budget that refills over time, and turns requests away once it runs out.',
    consequence: 'A sudden wave of "too many requests" errors is the limiter working, not the server failing.',
    incident: 'A partner integration starts getting errors during its nightly sync.',
  },
  pool: {
    predict: 'You just finished a call. Why keep the connection open?',
    guess: 'Each new request needs a brand new connection.',
    right: 'A pool saves open connections. Another request to the same destination can borrow one and skip the setup.',
    consequence: 'If nobody returns a connection, later requests may need to wait or open new ones. Ask which rule this pool uses.',
    incident: 'A burst of requests opens more connections than expected.',
  },
  events: {
    predict: 'One part needs to tell three others that something happened. Should it call them directly?',
    guess: 'Yes, call each one. It is clearer.',
    right: 'It announces an event by name, and whoever subscribed reacts. The sender never knows who is listening.',
    consequence: 'To find out what happens after an event, search for the subscribers, not the sender.',
    incident: 'A welcome email stopped going out, and nothing in the signup code sends email.',
  },
  retry: {
    predict: 'A call to another service fails. Try again right away?',
    guess: 'Retry immediately, as many times as it takes.',
    right: 'Wait, then try again, waiting longer each time, and give up after a few tries. Hammering a struggling service makes it worse.',
    consequence: 'A slow failure is often retries at work. Count the attempts before blaming the network.',
    incident: 'A flaky dependency hiccups for one second and the whole system stays slow for a minute.',
  },
  state: {
    predict: 'An order can be paid, shipped or cancelled. Can a cancelled order ship?',
    guess: 'Each field gets set whenever it needs to be.',
    right: 'The thing is always in exactly one state, and only certain moves between states are allowed.',
    consequence: 'When something is "stuck", look at which state it is in and which moves that state allows.',
    incident: 'A cancelled order somehow shows up in the shipping list.',
  },
  parsing: {
    predict: 'The program receives one long string. How does it start making sense of it?',
    guess: 'Search the text for the pieces it needs as it goes.',
    right: 'It chops the text into tokens first, then snaps the tokens into a tree. After that, the code works with the tree, never the text.',
    consequence: 'Most "syntax" errors come from the first stage, before your logic ever runs.',
    incident: 'One extra comma in a config file and nothing starts.',
  },
  auth: {
    predict: 'Your badge opens the front door. Does it also open the records room?',
    guess: 'Once the program knows who I am, I can open every door.',
    right: 'Authentication checks your identity. A separate permission rule decides which doors you can open.',
    consequence: 'Ask your agent to check two cases. What happens with an expired badge? What happens with a valid badge for a different room?',
    incident: 'Someone signs in successfully but cannot open a shared document.',
  },
  storage: {
    predict: 'Everything in memory is gone on restart. Where does the data that matters go?',
    guess: 'Code writes SQL wherever it needs data.',
    right: 'Records have a fixed shape, and a small layer saves and loads them. The rest of the code asks that layer.',
    consequence: 'Change the shape of a record, and you also need a migration for the data already saved.',
    incident: 'A new field works locally but crashes in staging, where the old data lives.',
  },
  scheduler: {
    predict: 'This job must run every night at two. Who calls it?',
    guess: 'Someone has to trigger it.',
    right: 'Nobody does. A scheduler holds a list of times, and when the clock reaches one, the job fires.',
    consequence: 'If a nightly job "didn\'t run", check the schedule and the clock before the job itself.',
    incident: 'The nightly report did not arrive this morning.',
  },
  cli: {
    predict: 'You type a command and some flags. How does that become a function call?',
    guess: 'The program reads the words in order and guesses.',
    right: 'A parser splits the line into a command and its flags, then hands them to the one function registered for that command.',
    consequence: 'A new command needs registering, not just writing, or the CLI will say it does not exist.',
    incident: 'A teammate runs the new command and gets "unknown command".',
  },
  concurrency: {
    predict: 'Two pieces of work run at the same time and touch the same data. What can go wrong?',
    guess: 'Nothing, they each take turns automatically.',
    right: 'They can interleave in any order. Shared data needs a lock, or a rule that only one owner may touch it.',
    consequence: 'A bug that appears once in a hundred runs is often two pieces of work racing.',
    incident: 'A counter is off by one, but only on busy days.',
  },
};

// Words a learner might not know, with a short plain definition used the first time they're heard.
// `domain` decides which simulated learners already know them (see classroom.js).
export const GLOSSARY = {
  decorator: { def: 'a function that wraps another to add behavior', domain: 'python' },
  middleware: { def: 'code that runs around every request', domain: 'web' },
  handler: { def: 'the function that answers a request', domain: 'web' },
  endpoint: { def: 'one URL the server answers', domain: 'web' },
  route: { def: 'a rule that sends a URL to the function that answers it', domain: 'web' },
  blueprint: { def: 'a group of URLs and their functions, attached to the app later', domain: 'flask' },
  goroutine: { def: 'a lightweight thread in Go', domain: 'go' },
  closure: { def: 'a function that remembers the variables around it', domain: 'general' },
  mutex: { def: 'a lock that lets only one thing in at a time', domain: 'general' },
  coroutine: { def: 'a function that can pause and resume', domain: 'general' },
  orm: { def: 'a layer that turns database rows into objects', domain: 'web' },
  migration: { def: 'a script that changes the shape of saved data', domain: 'web' },
  serializer: { def: 'code that turns objects into text and back', domain: 'web' },
  callback: { def: 'a function handed over to be called later', domain: 'general' },
  idempotent: { def: 'safe to run twice with the same result', domain: 'general' },
  fixture: { def: 'prepared data or setup for a test', domain: 'general' },
  manifest: { def: 'the file that lists a project\'s commands and dependencies', domain: 'general' },
  lockfile: { def: 'a file that pins exact dependency versions', domain: 'general' },
};

// The rules the critic checks. Each has a plain sentence (shown in the app) and a check.
// A check returns null when the lesson passes, or a short note saying what's wrong.
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
export const RULES = [
  { id: 'opens-with-problem', applies: 'both', text: 'Open with a problem the learner feels, not with the answer.',
    check: (L) => (L.beats[0]?.move === 'motivate' ? null : 'The lesson opens without setting up a problem.') },
  { id: 'active-early', applies: 'both', text: 'Ask the learner to think within the first third.',
    check: (L) => { const third = L.total / 3; let t = 0; for (const b of L.beats) { if (b.move === 'predict' || b.move === 'check' || b.move === 'contrast') return t <= third ? null : 'The first question comes late.'; t += b.dur; } return 'Nothing asks the learner to think before the end.'; } },
  { id: 'model-before-code', applies: 'both', text: 'Build the mental model before showing the code.',
    check: (L) => { const m = L.beats.findIndex((b) => b.move === 'mechanism'); const e = L.beats.findIndex((b) => b.move === 'evidence'); return m >= 0 && e >= 0 && e < m ? 'Code appears before the idea it proves.' : null; } },
  { id: 'wrong-ideas-corrected', applies: 'both', text: 'A wrong idea is never left standing: it is corrected in the same scene.',
    check: (L) => (L.beats.some((b) => b.move === 'contrast' && !b.data?.right) ? 'A wrong idea is shown without its correction.' : null) },
  { id: 'one-idea-per-scene', applies: 'both', text: 'One idea per scene: under 75 spoken words.',
    check: (L) => { const long = L.beats.filter((b) => words(b.text) > 75); return long.length ? `${long.length} scene${long.length > 1 ? 's run' : ' runs'} over 75 words.` : null; } },
  { id: 'small-code', applies: 'both', text: 'Show at most 13 lines of code at once, and point at the line that matters.',
    check: (L) => (L.beats.some((b) => b.kind === 'code' && !(b.data?.highlights?.length)) ? 'A code scene has nothing highlighted.' : null) },
  { id: 'lands-a-payoff', applies: 'both', text: 'End on what this explains elsewhere, then check understanding.',
    check: (L) => (L.beats.some((b) => b.move === 'consequence') ? null : 'No scene says what this explains elsewhere.') },
  { id: 'ends-with-check', applies: 'both', text: 'Finish with one question only understanding can answer.',
    check: (L) => (L.beats[L.beats.length - 1]?.move === 'check' || !L.hasQuiz ? null : 'The lesson ends without a check.') },
  { id: 'story-serves-content', applies: 'story', text: 'Every plot beat carries a teaching move. No scene is only plot.',
    check: (L) => (L.beats.some((b) => !b.move) ? 'A story scene teaches nothing.' : null) },
  { id: 'story-density', applies: 'story', text: 'At least one idea every 90 seconds, so the story never pads the lesson.',
    check: (L) => { const ideas = L.beats.filter((b) => ['mechanism', 'evidence', 'contrast', 'consequence'].includes(b.move)).length; return L.total / Math.max(1, ideas) > 90 ? 'The story runs long between ideas.' : null; } },
  { id: 'story-quiet-evidence', applies: 'story', text: 'No banter while the code is on screen.',
    check: (L) => (L.beats.some((b) => b.kind === 'code' && /\b(haha|lol|ha!|joke)\b/i.test(b.text)) ? 'There is banter over the code.' : null) },
  { id: 'story-length', applies: 'story', text: 'The story runs at most twice as long as the explainer.',
    check: (L) => (L.explainerTotal && L.total > L.explainerTotal * 2.05 ? 'The story is more than twice as long as the explainer.' : null) },
];

// Proofs: the check that shows an idea landed. A proof is a small new situation, not a recall question:
// the learner has to use the idea to answer it. "wrong" is the misconception from CONCEPT_TEACH acted
// out, so a wrong answer tells the scheduler exactly which repair scene to replay.
export const PROOFS = {
  routing: { q: 'A request arrives for one URL, and the app has two hundred routes. What does the router do?', right: 'Looks the URL up in the table built at startup, and calls that one handler', wrong: 'Tries the routes one by one until one matches', other: 'Asks every handler whether it wants the request' },
  middleware: { q: 'A logging step sits before the handler, and the handler raises an error. Does the logging step see the response?', right: 'Yes: the response comes back out through every step it passed on the way in', wrong: 'No: the handler would have to call the logger itself', other: 'Only if the error is caught inside the handler' },
  cache: { q: 'The cache is full and a new answer arrives. What happens?', right: 'The least recently used answer is thrown away to make room', wrong: 'The cache grows, so nothing is ever computed twice', other: 'The new answer is refused until the cache is cleared' },
  queue: { q: 'A user asks for an export that takes two minutes. What should the request do?', right: 'Put a job on the queue and answer right away; a worker does the export', wrong: 'Do the export in the request and make it faster later', other: 'Start the export in the request and keep the connection open' },
  ratelimit: { q: 'A caller has used up its budget and sends one more request. What happens?', right: 'It is turned away until its budget refills', wrong: 'The servers scale up to absorb it', other: 'It waits in line until the budget is reset to zero' },
  pool: { q: 'A second request needs the same service. What work can it skip if the first request returned a usable connection?', right: 'Opening a new connection', wrong: 'Sending its own request', other: 'Waiting for its own answer', explain: 'The connection is ready to use. The second request still needs to travel and receive its own reply.' },
  events: { q: 'Someone adds a new listener that sends a welcome email. What changes in the signup code?', right: 'Nothing: signup announces the event and does not know who listens', wrong: 'Signup must call the new email function', other: 'Signup must wait for the email to be sent' },
  retry: { q: 'A call fails three times in a row. What does a good retry policy do next?', right: 'Waits longer than last time, and gives up after a few tries', wrong: 'Retries immediately, as many times as it takes', other: 'Retries every attempt in parallel to save time' },
  state: { q: 'An order is cancelled. Someone presses ship. What should happen?', right: 'Nothing: shipping is not an allowed move from cancelled', wrong: 'The ship field is set, since each field is set when needed', other: 'The order is shipped and then cancelled again' },
  parsing: { q: 'A config file has one extra comma. When does the program notice?', right: 'In the first stage, while turning text into tokens and a tree, before any logic runs', wrong: 'When the code that needs that value searches the text for it', other: 'Never: extra commas are ignored' },
  auth: { q: 'A valid badge identifies Sam. Only editors can change this document. What still needs checking?', right: 'Whether Sam is an editor', wrong: 'Nothing, the badge already worked', other: 'Whether Sam can sign in a second time', explain: 'The badge identifies Sam. The editor list tells us who may change the document.' },
  storage: { q: 'You add a required field to a record. What else must ship with it?', right: 'A migration for the records already saved', wrong: 'Nothing: the code writes SQL wherever it needs data', other: 'A new database' },
  scheduler: { q: 'A cleanup job runs every hour. What starts it?', right: 'The clock: the scheduler fires it, no request needed', wrong: 'The first request after the hour', other: 'A user pressing a button' },
  cli: { q: 'Someone types a command with a misspelled flag. Where is that caught?', right: 'In the argument parser, before the command\'s code runs', wrong: 'Deep inside the command, when it reads the flag', other: 'Nowhere: unknown flags are passed through' },
  concurrency: { q: 'Two tasks increment the same counter at once without a lock. What can happen?', right: 'An update is lost: both read the old value before either writes', wrong: 'Nothing: they take turns automatically', other: 'The program always crashes' },
};
