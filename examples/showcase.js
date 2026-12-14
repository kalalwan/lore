// The published snapshots have resolved line numbers for quick offline playback.
// With a snapshot directory, recheck every anchor before making a new edition.
import { existsSync, readFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { analyze } from '../src/analyze.js';
import { validatePlan } from '../src/director.js';
import { parseArgs } from 'node:util';
import { renderLab } from '../src/lab.js';
import { chooseVoice } from '../src/review.js';
import { LORE_HOME,readJSON } from '../src/util.js';

const {values,positionals}=parseArgs({
  options:{'no-voice':{type:'boolean'},voice:{type:'string'}},
  allowPositionals:true
});
const [out='Field Guide.html',root]=positionals;
if(positionals.length>2 || (values.voice && values['no-voice']))
  throw Error('Use npm run showcase -- [file.html] [snapshots] [--voice name | --no-voice]');
const path=resolve(out);
if(existsSync(path))throw Error('File already exists. Choose a new output name with npm run showcase -- "New Guide.html"');

const projects=[
  ['jinja2','Jinja','2.11.3'],['requests','Requests','2.32.3'],['flask','Flask','1.1.2'],
  ['npm','npm','11.5.2'],['nvm','nvm','bab86d5'],['homebrew','Homebrew','013bf00d55'],['ziglings','Ziglings','f39b462'],
];
const lessons=[];
for(const [dir,project,version] of projects){
  const raw=JSON.parse(readFileSync(new URL('./lessons/'+dir+'.json',import.meta.url)));
  const plan=root?validatePlan(raw,analyze(join(root,dir))):raw;
  plan.lessons.forEach((l,i)=>{
    const proof=l.proof.map(({file,line,why})=>{
      if(!Number.isInteger(line))throw Error('Missing source line for '+l.id);
      return {file,line,why};
    });
    lessons.push({...l,proof,project:project+' '+version,short:project+(plan.lessons.length>1?' '+(i+1):'')});
  });
}
const model={name:'Lore',collection:true,directed:{title:'Software in everyday life',lessons}};
const voice=await chooseVoice(readJSON(join(LORE_HOME,'prefs.json'),{}),false,values['no-voice']?'none':values.voice);
console.log(voice.engine==='none'?'Captions only':'Narrating locally with '+voice.voice);
await renderLab(path,model,null,voice,(i,n)=>console.log('Recording '+i+' of '+n));
console.log('Open '+path);
