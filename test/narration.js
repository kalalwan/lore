import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { recordBank, studioFilms } from '../src/narration.js';
import { scoreFilm, narrationWav, voiceBank, sampleRate } from '../web/narration.js';
import { directedFilm } from '../web/directed.js';
import { speakable } from '../src/voice.js';
import { likes, queue, timing } from '../web/examples.js';
const scene={duration:4,cues:[{voice:'First?',at:0},{voice:'Second.',at:2}]};
const dir=mkdtempSync(join(tmpdir(),'lore-sound-'));
try {
  let calls=0;
  const render=async (cfg,voice,text)=>{
    calls++;
    return {sr:sampleRate,samples:new Float32Array(sampleRate*(text==='First?'?3:1)).fill(.1)};
  };
  const clips=await recordBank([scene,scene],{},undefined,{dir,render});
  assert.equal(calls,2);
  assert.deepEqual(await recordBank([scene],{},undefined,{dir,render}),clips);
  assert.equal(calls,2);
  const score=scoreFilm(scene,voiceBank(clips));
  assert.ok(Math.abs(score.cues[1].at-3.98)<1e-8);
  assert.equal(score.visualTime(score.cues[1].at),2);
  assert.equal(score.visualTime(score.duration),4);
  const wav=Buffer.from(narrationWav(score));
  assert.equal(wav.readUInt32LE(24),sampleRate);
  assert.equal(wav.readInt16LE(44),0);
  assert.ok(wav.readInt16LE(44+sampleRate)>3000);
  assert.equal(wav.readInt16LE(wav.length-2),0);
  assert.equal(scoreFilm({...scene,cues:[{at:0,voice:'Revised'}]},voiceBank(clips)),null);
  const directed=JSON.parse(readFileSync('examples/lessons/jinja2.json'));
  const guide=studioFilms({collection:true,directed});
  assert.equal(guide.length,directed.lessons.length);
  const takes=voiceBank(await recordBank(guide,{voice:'test'},undefined,{dir,render}));
  for(const l of directed.lessons) {
    assert.ok(scoreFilm(directedFilm(l),takes));
    for(const i of l.demo.cases.keys())assert.ok(scoreFilm(directedFilm(l,i),takes));
  }
  assert.equal(speakable('nvm reads .nvmrc'), 'N V M reads dot N V M R C');
  assert.equal(speakable('303, 307 and 308'), 'three oh three, three oh seven and three oh eight');
  const all=studioFilms(null,null);
  const words=new Set(all.flatMap(f=>f.cues.map(q=>q.voice)));
  for(const f of [likes({initial:98}),timing({initial:1,delay:2.5}),timing({initial:45,delay:3}),queue({arrival:1,service:1})])
    assert.ok(f.cues.every(q=>words.has(q.voice)));
  await assert.rejects(recordBank([scene],{voice:'silent'},undefined,{dir,render:async()=>({sr:24000,samples:new Float32Array(24000)})}),/empty audio/);
} finally { rmSync(dir,{recursive:true,force:true}); }
console.log('ok · narration timing, cache, stale takes, coverage and PCM');
