// The writers' room: the table read catches what makes dialogue sound generated or stiff, the built-in
// writer passes it, and a model's lines that fail it go back once with notes.
import assert from 'node:assert/strict';
import { tableRead, speakNaturally, cleanSpoken } from '../src/teach/craft.js';
import { enrichStory } from '../src/enrich.js';

const ep = (id, lines, extra = {}) => ({ id, ...extra, story: { scenes: [{ kind: 'hook', move: 'motivate', lines }] } });
const rules = (lessons) => tableRead(lessons).map((n) => n.rule);

assert.deepEqual(rules([ep('a', [{ who: 'mentor', text: "Let's dive in. This is a crucial part of the code." }])]).sort(), ['AI vocabulary', 'signposting']);
assert.ok(rules([ep('a', [{ who: 'hero', text: 'It is fine and I do not mind.' }])]).includes('stiff'), 'missing contractions are noticed');
assert.ok(rules([ep('a', [{ who: 'mentor', text: 'One. Two. Three. Four.' }])]).includes('lecture'), 'a mentor monologue is noticed');
const twice = [ep('a', [{ who: 'hero', text: 'I checked the handler twice today.' }]), ep('b', [{ who: 'hero', text: 'I checked the handler twice today.' }])];
assert.ok(rules(twice).includes('repeat'), 'a line said twice in a season is noticed');
assert.ok(rules([ep('a', [{ who: 'mentor', text: 'Utils: @module HTTP Status utility.' }])]).includes('code comment leaked into speech'));
assert.ok(rules([ep('a', [{ who: 'hero', text: 'Routes live in a table.' }], { concept: { id: 'routing' } })]).includes('tells-first'), 'she wonders before she explains');

assert.equal(speakNaturally('It is fast. That is it.'), "It's fast. That's it.");
assert.equal(speakNaturally('who you are and what you may do'), 'who you are and what you may do', 'no contraction after a question word');
assert.equal(speakNaturally('Which would you guess it is here?'), 'Which would you guess it is here?', 'no contraction at the end of a clause');
assert.equal(cleanSpoken('@module HTTP Status utility'), 'HTTP Status utility');

// A model writes a stiff line; the table read sends it back; the revision is kept because it reads better.
const bible = { season: {}, cast: { hero: { id: 'hero', name: 'Amara' }, mentor: { id: 'mentor', name: 'Marcus' }, lead: { id: 'lead', name: 'Sofia' }, narrator: { id: 'narrator', name: 'Narrator' } } };
const lesson = { id: 'concept-routing', title: 'Routing', concept: { id: 'routing' }, story: { episode: {}, scenes: [{ kind: 'hook', move: 'motivate', lines: [{ who: 'hero', text: 'Requests are routed.' }] }] } };
const asks = [];
const client = { label: 'mock', chatJSON: async (msgs) => {
  asks.push(msgs[1].content);
  return asks.length === 1
    ? { scenes: { 0: [{ who: 'hero', text: 'Sofia says a new endpoint returns a 404.' }, { who: 'hero', text: "Let's dive in. Routing is a crucial concept." }] } }
    : { scenes: { 0: [{ who: 'hero', text: 'Sofia says a new endpoint returns a 404.' }, { who: 'hero', text: 'The handler looks fine.' }, { who: 'hero', text: "Ines would ask where the request goes before it gets there. So where?" }] } };
} };
await enrichStory(client, lesson, bible, { only: [0] });
assert.equal(asks.length, 2, 'the table read sent the scene back once');
assert.match(asks[1], /signposting/, 'with the notes');
assert.equal(tableRead([lesson]).length, 0, 'the revised scene passes');
assert.match(lesson.story.scenes[0].lines[2].text, /\?$/, 'and she asks before she knows');
// a model that brings the cast back on stage is not taken: one voice only
const before = JSON.stringify(lesson.story.scenes[0].lines);
await enrichStory({ label: 'mock', chatJSON: async () => ({ scenes: { 0: [{ who: 'mentor', text: 'Where does it go first?' }] } }) }, lesson, bible, { only: [0] });
assert.equal(JSON.stringify(lesson.story.scenes[0].lines), before, 'only her thoughts are kept');
console.log('ok · writers room');

// How code is said aloud, and how the cast is voiced.
const { speakable } = await import('../src/voice.js');
const { voiceFor } = await import('../src/teach/story.js');
assert.equal(speakable('9:40. The yard.'), 'nine forty. The yard.');
assert.equal(speakable('It returns a 404.'), 'It returns a four oh four.');
assert.equal(speakable('RegExpRouter in router.ts'), 'reg-ex Router in router dot T S');
assert.equal(speakable('A request for /posts/:id'), 'A request for slash posts slash id');
assert.equal(speakable('The JSON body'), 'The jay-son body');
assert.deepEqual(voiceFor({ id: 'mentor', voice: 'af_bella', rate: 0.97 }, { engine: 'kokoro', voice: 'bf_emma' }), { voice: 'af_bella', rate: 0.97 }, 'a cast member keeps their own voice and pace');
assert.deepEqual(voiceFor({ id: 'hero' }, { engine: 'kokoro', voice: 'bf_emma' }), { voice: 'af_heart', rate: 1 }, 'the storyteller gets the best voice');
console.log('ok · voices');
