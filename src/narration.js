import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sampleRate } from '../web/narration.js';
import { speakLine, PRONOUNCE_VERSION, stopVoiceWorker } from './voice.js';
import { LORE_HOME, sha1 } from './util.js';
import { likes, queue, timing, copies } from '../web/examples.js';
import { directedFilm } from '../web/directed.js';
import { comparison, ripple, systemFilm } from '../web/models.js';

// All slider positions share the same small vocabulary. Record a distinct take
// when the outcome changes. Repeated lines are shared by all the films.
export function studioFilms(model, report) {
  const directed=(model?.directed?.lessons || []).map(l=>directedFilm(l));
  if(model?.collection) return directed;
  const films=[likes(), likes({initial:0}), timing({initial:40,delay:0}),
    timing({initial:40,delay:4}), queue(), queue({arrival:2.2,service:.6}),
    queue({arrival:.6,service:2.3}), copies(), copies({shared:false})];
  if(report) films.unshift(comparison(report));
  if(model){
    films.push(...directed);
    for(let i=0;i<Math.max(1,model.parts.length-1);i++) films.push(systemFilm(model,i));
    if(model.impacts.length) films.push(ripple(model.impacts[0]));
    for(const indirect of [true,false]){
      const match=model.impacts.slice(1).find(m=>m.nodes.some(n=>n.depth===2)===indirect);
      if(match) films.push(ripple(match));
    }
  }
  return films;
}

export async function recordBank(films, cfg, onProgress=()=>{}, {
  render=speakLine, dir=join(LORE_HOME,'studio-audio')
}={}) {
  const lines=[...new Set(films.flatMap(f=>f.cues.map(q=>q.voice)))];
  const bank=new Map();
  mkdirSync(dir,{recursive:true});
  try {
    for(const [i,line] of lines.entries()){
      onProgress(i+1,lines.length,line);
      const key=sha1(JSON.stringify([cfg,line,PRONOUNCE_VERSION,'studio-1']));
      const file=join(dir,key+'.pcm');
      let bytes;
      if(existsSync(file)) bytes=readFileSync(file);
      else {
        const result=await render(cfg,cfg.voice,line,cfg.rate||.98);
        if(!result || result.sr!==sampleRate) throw Error('Expected 24 kHz narration from the studio voice.');
        const pcm=Int16Array.from(result.samples,x=>Math.round(32767*Math.max(-1,Math.min(1,x))));
        bytes=Buffer.from(pcm.buffer);
      }
      if(bytes.length<sampleRate*.2 || bytes.length%2 || !bytes.some(n=>n!==0))
        throw Error('The narrator returned empty audio for “'+line+'”.');
      if(!existsSync(file)) writeFileSync(file,bytes);
      bank.set(line,bytes.toString('base64'));
    }
  } finally { stopVoiceWorker(); }
  return [...bank];
}
