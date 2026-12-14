import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {makeDeck,reader,agentBrief} from '../src/terminal/deck.js';
import {painter} from '../src/terminal/art.js';
import {layout,transmit,clean,supportsImages,describe} from '../src/terminal/player.js';
import {camera,colorDistance,gains} from '../examples/effects.js';

const deck=makeDeck('.', {demo:true});
const r=reader(deck), draw=painter(deck);
assert.equal(deck.lessons.length,13);
assert.equal(deck.lessons.flatMap(l=>l.slides).length,106);
assert.ok(supportsImages({TERM_PROGRAM:'ghostty'}));
assert.ok(!supportsImages({TERM:'xterm-ghostty',TMUX:'mux'}));
assert.equal(clean('A\x1b]0;hack\x07'), 'A ]0;hack');
assert.match(layout(r,110,34,true).text,/diamond/);
assert.equal(layout(r,110,34,false).frame,undefined);
assert.equal(layout(r,20,9,true).frame,undefined);
const first=draw(r.current(),0);
const rgba=Buffer.from(first.data());
const packet=transmit(first,27,layout(r,110,34,true).frame);
assert.ok(packet.includes('i=27,p=1,C=1,q=2,m=1'));
const chunks=[...packet.matchAll(/\x1b_G([^;]+);([A-Za-z0-9+/=]+)\x1b\\/g)];
assert.ok(chunks.length>1);
assert.ok(chunks.every(([,header,payload],i)=>payload.length<=4096&&header.endsWith('m='+Number(i!==chunks.length-1))));
assert.deepEqual(inflateSync(Buffer.from(chunks.map(c=>c[2]).join(''),'base64')),rgba);
assert.ok(!rgba.equals(draw(r.current(),1).data()));
assert.equal(r.state.index,0);
r.key('[');assert.equal(r.current().value,.95);
r.key('r');assert.equal(r.current().value,1);
r.key('m');r.key('down');r.key('enter');assert.equal(r.current().unit.id,'key');
r.key('a');assert.match(layout(r,107,30,true).text,/vf_colorkey/);
assert.match(agentBrief(r.current().unit,r.current().slide),/https:\/\/github.com\/FFmpeg/);
r.key('escape');r.key('end');r.key('1');assert.match(r.current().caption,/Try again/);
r.key('2');assert.match(r.current().caption,/Exactly/);
r.key('right');assert.equal(r.current().unit.id,'mix');
r.key('left');assert.equal(r.current().picked,1);
r.key('d');assert.equal(r.current().unit.id,'vertigo');
for(let i=0;i<=20;i++){
  const t=i/20;
  assert.equal(camera('both',t).subject,1);
  assert.ok(Math.abs(gains('sine',t).power-1)<1e-10);
}
assert.equal(gains('linear',.5).power,.5);
assert.ok(colorDistance(0,200,0)<.23*.58);
assert.ok(colorDistance(34,188,157)>.23*.58);
for(const [i,unit] of deck.lessons.entries()){
  r.state.unit=i;
  for(const [j,slide] of unit.slides.entries()){
    r.state.index=j;
    assert.ok(slide.caption);
    assert.ok(Array.isArray(describe(r.current())));
    assert.ok(draw(r.current(),1).width);
    assert.ok(layout(r,80,24,true).frame);
  }
}
const text=execFileSync(process.execPath,['bin/lore.js','demo','--lesson','vertigo'],{encoding:'utf8'});
assert.match(text,/dolly zoom/);
assert.doesNotMatch(text,/\x1b/);
console.log('ok · self-paced slides, native frames, Kitty transport, experiments and quizzes');
