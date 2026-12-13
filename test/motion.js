import assert from 'node:assert/strict';
import { mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Scene, compile, cueAt } from '../web/motion.js';
import { likes, timing, copies, queue } from '../web/examples.js';
import { ripple, comparison } from '../web/models.js';
import { impacts } from '../src/visual.js';
import { laboratory } from '../src/lab.js';

const report=JSON.parse(readFileSync(new URL('../docs/lemonade.json',import.meta.url)));
const observed=comparison(report);
assert.equal(compile(observed)(observed.duration).get('after3').text,'One stamp');
assert.throws(()=>comparison({...report,rows:[]}),/comparison/);
const film=likes();
const sample=compile(JSON.parse(JSON.stringify(film)));
const total=t=>sample(t).get('total').text;
assert.equal(total(35),'41');
assert.equal(total(49.8),'42');
assert.equal(total(61),'42');
assert.equal(total(35),'41');
assert.equal(cueAt(film,37.2).title,'Change the order');
for(let delay=0;delay<=5;delay+=.5) {
  const spec=timing({initial:98,delay});
  assert.equal(compile(spec)(spec.duration).get('total').text,delay<3?'99':'100');
}
for(const arrival of [.6,.9,2.2]) for(const service of [.6,1.6,2.3]){
  const spec=queue({arrival,service});
  const draw=compile(spec);
  assert.equal(draw(spec.duration).get('job8').opacity,0);
}
for(const shared of [true,false]){
  const frame=compile(copies({shared}))(20);
  assert.equal(frame.get('one').text,shared?'9':'7');
  assert.equal(frame.get('b1').to,shared?'one':'two');
}
const basic=()=>new Scene('Seek').add('p','dot',0,10);
const change=compile(basic().at(1).to('p',{x:0},1).at(0).to('p',{x:100},2).finish(2));
assert.equal(change(1.5).get('p').x,25);
assert.equal(change(1).get('p').x,50);
assert.throws(()=>basic().to('p',{x:NaN}).finish(1),/Invalid x/);
assert.throws(()=>basic().add('p','dot',1,1).finish(1),/Invalid object/);
assert.throws(()=>basic().send('p','missing').finish(1),/valid to/);
assert.throws(()=>basic().wait(1).to('p',{x:2}).finish(1),/action time/);

const files=['a','b','c','d','e','f','g'].map((path,i)=>({
  path,family:'js',imports:[['e'],['a'],['a'],['b','c'],['c'],['b'],['c']][i],
}));
for(const model of impacts({files})){
  const {nodes}=model;
  assert.equal(new Set(nodes.map(n=>n.file)).size,nodes.length);
  for(const n of nodes.slice(1)) {
    const parent=nodes[n.parent];
    assert.equal(n.depth,parent.depth+1);
    assert.ok(files.find(f=>f.path===n.file).imports.includes(parent.file));
  }
  compile(ripple(model));
}
const dir=mkdtempSync(join(tmpdir(),'lore-lab-'));
const out=join(dir,'film.html');
writeFileSync(join(dir,'main.js'),'export function main() { return "private literal"; }');
laboratory(dir,out,true);
const page=readFileSync(out,'utf8');
assert.match(page,/data:text\/javascript;base64,/);
assert.match(page,/LORE_MODEL=\{/);
assert.doesNotMatch(page,/private literal|src="lab.js"/);
assert.throws(()=>laboratory(dir,out),/EEXIST/);
const data=join(dir,'results.json');
writeFileSync(data,JSON.stringify({...report,title:'</script><script>bad()</script>'}));
const second=join(dir,'second.html');
laboratory(dir,second,false,data);
assert.doesNotMatch(readFileSync(second,'utf8'),/<script>bad/);
console.log('ok · motion, experiments, project dependencies and offline studio');
