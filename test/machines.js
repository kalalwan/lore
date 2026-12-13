// The machine engine: built-in machines pass the critic, a model's idea becomes a checked design, and
// a broken design is sent back with the critic's notes.
import assert from 'node:assert/strict';
import { routingMachine } from '../src/teach/machines/routing.js';
import { playerRollMachine } from '../src/teach/machines/playerRoll.js';
import { critiqueMachine, validateMachine } from '../src/teach/machine.js';
import { imagineMachine } from '../src/teach/imagine.js';

const yard = routingMachine({ routes: ['/', '/login', '/?x=1', '/users'], request: '/login' });
assert.ok(critiqueMachine(yard).ok, 'the switch tower passes the critic');
assert.ok(!yard.parts.some((p) => p.text === '/?x=1'), 'test query strings never become route names');
assert.equal(yard.parts.filter((p) => p.lit).length, 1, 'one lit accent');
assert.ok(critiqueMachine(playerRollMachine({ blueprint: 'auth', prefix: '/auth', routes: ['/login', '/logout'] })).ok, 'the player piano passes the critic');
assert.ok(validateMachine({ parts: [{ id: 'a', kind: 'plate' }, { id: 'b', kind: 'teleporter', on: 'a' }] }).some((x) => /unknown kind/.test(x)), 'unknown parts are rejected');

// A model that first returns a design with too few parts, then fixes it when the critic objects.
const small = { title: 'Lock · cache', concept: 'cache', object: 'A pin-tumbler lock', moves: 'The key lifts the pins', mapping: [{ idea: 'key', part: 'key' }, { idea: 'hit', part: 'plug turns' }, { idea: 'miss', part: 'plug stays' }], parts: [{ id: 'base', kind: 'plate', plan: [0, 0, 300, 170], z: 0, h: 8 }, { id: 'body', kind: 'block', on: 'base', plan: [40, 40, 100, 60], z: 8, h: 40, lit: true }], rigs: [{ id: 'r', parts: ['body'], slide: [10, 0, 0], keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }], beats: [{ t: 0, readout: 'get(key)' }] };
const full = { ...small, parts: [...small.parts, ...Array.from({ length: 18 }, (_, i) => ({ id: `pin-${i}`, kind: 'post', on: 'body', at: [50 + i * 4, 70], z: 48, h: 10, r: 1.5 }))] };
const asks = [];
const client = { label: 'mock', chatJSON: async (msgs) => { asks.push(msgs[1].content); return asks.length === 1 ? { object: 'A pin-tumbler lock', why: 'every pin must match', mapping: small.mapping, moves: small.moves, sequence: ['key in', 'pins lift', 'plug turns'] } : asks.length === 2 ? small : full; } };
const lesson = { id: 'concept-x', title: 'Caching', summary: 'Answers are kept', scenes: [], concept: null };
const events = [];
const got = await imagineMachine(lesson, { a: { name: 'tiny', _texts: [] }, client, onEvent: (e) => events.push(e.stage) });
assert.deepEqual(events, ['imagine', 'design'], 'the idea is imagined before it is designed');
assert.equal(asks.length, 3, 'the critic sent the first design back once');
assert.match(asks[2], /detail/, 'the critic named the problem');
assert.equal(got.design.parts.length, 20, 'the fixed design is used');
assert.equal(got.by, 'mock');
assert.equal(await imagineMachine(lesson, { a: { name: 'tiny', _texts: [] } }), null, 'without a model, an unknown idea keeps its diagram');
console.log('ok · machines');
