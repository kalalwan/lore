import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze } from '../src/analyze.js';
import { Planner } from '../src/plan.js';
import { readingPaths } from '../src/traces.js';
import { repairScenes } from '../web/season.js';
import { Film } from '../web/film.js';

const dir = mkdtempSync(join(tmpdir(), 'lore-path-'));
const write = (name, body) => writeFileSync(join(dir,name),body);
write('main.js', `import { parseInput } from './parser.js';
function main(input) {
  // phantom(input)
  console.log('phantom(input)');
  api.phantom(input);
  const result = parseInput(input);
  return result.value;
}
const done = () => true;
phantom(input);
`);
write('parser.js', `export function parseInput(text) {
  return trimInput(text);
}
function trimInput(text) {
  return text.trim();
}
export function phantom(x) {
  return x;
}`);
const a = analyze(dir);
const paths = readingPaths(a);
assert.equal(paths.length, 1);
const lessons = new Planner(a).plan().lessons;
assert.equal(lessons[0].id,'overview');
assert.equal(lessons[0].scenes[0].kind,'motion');
assert.deepEqual(lessons[0].scenes[0].data.model.parts.map(p=>p.file),['main.js','parser.js']);
assert.ok(lessons.every(l=>l.scenes.every(s=>s.kind!=='code')));
const l = lessons.find(l=>l.id==='flow');
const code = l.scenes.filter(s=>s.source);
assert.deepEqual(code.map(s=>s.source.symbol),['main','parseInput','trimInput']);
assert.deepEqual(code.map(s=>s.source.focus), [6,2,4]);
assert.deepEqual(repairScenes(l.scenes).map(s=>s.kind),['motion','motion','check']);
for(const {source:d} of code) {
  const raw = a._texts.get(d.file).split('\n')[d.focus-1];
  assert.equal(d.lines[d.focus-d.start].trim(),raw.trim());
}

// The same time should always produce the same drawing, even after a seek.
let log=[];
const c = new Proxy({
  measureText: () => ({width:13}),
  createRadialGradient: () => ({addColorStop(){}}),
  createLinearGradient: () => ({addColorStop(){}}),
}, {get(target,k){return target[k] || ((...args)=>log.push([k,...args]));}});
const film=new Film({ getContext:()=>c },{width:1280,height:720});
film.load(l.scenes,{name:a.name,analysis:a});
function sample(t){
  log=[];
  film.frame(t);
  return JSON.stringify(log);
}
const t = film.starts[1]+code[0].dur*.8;
const before = sample(t);
assert.match(before,/parse input/i);
assert.doesNotMatch(before,/parser\.js|parseInput\(/);
sample(film.total-.1);
assert.equal(sample(t),before);
assert.notEqual(sample(film.starts[1]),before);

write('main.js', `import { parseInput } from './parser.js';
function main(input) {
  return phantom(input);
}`);
assert.ok(!readingPaths(analyze(dir)).some(p=>p[0].node.name==='main'));
const py = mkdtempSync(join(tmpdir(), 'lore-py-'));
writeFileSync(join(py,'main.py'), 'def main(value):\n    return double(value)\n\ndef double(x):\n    return x * 2\n');
assert.deepEqual(readingPaths(analyze(py))[0].map(p=>p.node.name),['main','double']);
console.log('ok · source paths and seekable film');
