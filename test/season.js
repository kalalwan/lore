// The world, the beat sheet and the scheduler: the parts have to agree, and each learner's season has
// to follow their constraint.
import assert from 'node:assert/strict';
import { writeBeats, orderByNeeds, critiqueBeat } from '../src/teach/beats.js';
import { makeWorld } from '../src/teach/world.js';
import { plotSeason, repairScenes } from '../web/season.js';
import { CONCEPTS } from '../src/concepts.js';

const lesson = (id, kind, extra = {}) => ({ id, kind, title: id, summary: id, track: kind === 'concept' ? 'mechanisms' : 'start', deps: [], quiz: [{ q: `Which file defines ${id}?`, options: ['a.py', 'b.py'], answer: 0 }], scenes: [{ kind: 'hook', data: {} }, { kind: 'predict', data: { question: 'What would you guess?' } }, { kind: 'check', data: { q: `Which file defines ${id}?`, options: ['a.py', 'b.py'], answer: 0, quiz: 0 } }], ...extra });
const auth = lesson('concept-auth', 'concept', { concept: { id: 'auth' } });
auth.scenes.splice(2, 0, { kind: 'contrast', data: { wrong: 'x', right: 'y' } });
const routing = lesson('concept-routing', 'concept', { concept: { id: 'routing' } });
routing.scenes.splice(2, 0, { kind: 'contrast', data: { wrong: 'x', right: 'y' } }, { kind: 'machine', dur: 18, data: { machine: { concept: 'routing' } } });
const plan = { archetype: 'web', hero: { phrase: 'a request' }, lessons: [lesson('overview', 'overview'), lesson('architecture', 'architecture'), auth, routing], tracks: [{ id: 'start', lessons: ['overview', 'architecture'] }, { id: 'mechanisms', lessons: ['concept-auth', 'concept-routing'] }] };

// the curriculum agent moves a mechanism after the one it is built on
orderByNeeds(plan, CONCEPTS);
assert.deepEqual(plan.tracks[1].lessons, ['concept-routing', 'concept-auth'], 'routing comes before auth, which needs it');

const world = makeWorld({ name: 'Tiny' }, plan, plan.lessons);
assert.equal(world.place.kind, 'railway station', 'a web app is set in a station');
assert.equal(world.sets['concept-routing'].name, 'the yard', 'routing happens at the yard');

const sheet = writeBeats(plan.lessons, { world, concepts: CONCEPTS });
const r = sheet.find((b) => b.id === 'concept-routing');
assert.ok(r.fixes.length && r.ok, 'the critic replaced a trivia check with a proof, and the row agrees');
assert.match(r.proof.q, /router/, 'the proof is a situation about the idea');
assert.equal(r.proof.wrong, 'Tries the routes one by one until one matches', 'its wrong option is the misconception');
assert.deepEqual(r.needs, ['architecture'], 'routing needs the map');
assert.deepEqual(sheet.find((b) => b.id === 'concept-auth').needs, ['architecture', 'concept-routing'], 'auth needs routing');
assert.ok(!critiqueBeat({ ...r, proof: { q: 'Which file defines it?', right: 'a.py' } }, { order: plan.lessons.map((l) => l.id) }).find((x) => x.rule === 'proof-tests-idea').ok, 'a trivia check fails the critic');

// the scheduler: a learner who picked the misconception gets the repair first
const course = { lessons: plan.lessons };
const ck = (id) => plan.lessons.find((l) => l.id === id).scenes.find((s) => s.kind === 'check').data;
const right = (id) => ({ done: true, answers: { [ck(id).quiz]: ck(id).answer } });
let S = plotSeason(course, { overview: right('overview'), architecture: right('architecture') });
assert.equal(S.constraint.id, 'concept-routing', 'with the basics proven, the idea others wait on comes next');
assert.match(S.why, /waits on this idea/, 'and it says why');
S = plotSeason(course, { overview: right('overview'), architecture: right('architecture'), 'concept-routing': { done: true, answers: { [ck('concept-routing').quiz]: ck('concept-routing').misconception } } });
assert.ok(S.repair && S.constraint.id === 'concept-routing', 'a wrong answer puts the repair first');
assert.match(S.why, /most common first guess/, 'and names the guess');
assert.deepEqual(repairScenes(routing.scenes).map((s) => s.kind), ['contrast', 'machine', 'check'], 'the repair replays the wrong idea, the machine, and the check');
console.log('ok · world, beats, season');
