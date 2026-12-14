import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,watchFile,unwatchFile} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join,basename} from 'node:path';
import {LORE_HOME,sha1,LoreError} from '../util.js';
import {scopeFor,evidence} from './scope.js';
import {validate,contract,parsePlan} from './lesson.js';

export const agents=['codex','claude','grok'];
export function agentName(name){
  if(!agents.includes(name))throw new LoreError('Choose --agent codex, claude or grok.');
  return name;
}
const folder=root=>join(LORE_HOME,'study',sha1(root));
function read(root,file){
  try{return JSON.parse(readFileSync(join(folder(root),file),'utf8'))}
  catch(e){if(e.code==='ENOENT')return null;throw new LoreError('Cannot read saved Lore session in '+folder(root));}
}
function save(root,file,data){
  const dir=folder(root),tmp=join(dir,randomUUID());
  mkdirSync(dir,{recursive:true,mode:0o700});
  writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});
  renameSync(tmp,join(dir,file));
}
export const session=root=>read(root,'history.json');
export function position(root,state,unit,picked,version=unit.turn.id){
  save(root,'position.json',{version,id:unit.id,index:state.index,picked});
}
export function observe(root,callback){
  const file=join(folder(root),'history.json');
  watchFile(file,{interval:450},callback);
  return ()=>unwatchFile(file,callback);
}
export function forget(root){rmSync(folder(root),{recursive:true,force:true})}

export function deckFor(root,history=session(root)){
  if(!history?.length)throw new LoreError('Start a lesson with lore ask --agent codex "How does this work?" or use the Lore skill in your agent.');
  const lessons=history.flatMap(turn=>turn.lessons.map((l,i)=>({...l,id:turn.id+'-'+i,
    project:turn.agent+'  /  '+turn.scope.label,turn})));
  const cursor=read(root,'position.json');
  const resume=cursor?.version===history.at(-1).id?lessons.findIndex(l=>l.id===cursor.id):-1;
  const start=resume<0?lessons.length-history.at(-1).lessons.length:resume;
  return {name:basename(root),lessons,start,cursor:resume<0?null:cursor,live:true};
}
function focus(root,history,at){
  const {lessons:units,cursor,start}=deckFor(root,history);
  const pos=at||cursor;
  const unit=units.find(l=>l.id===pos?.id)||units[start];
  const index=unit.id===pos?.id?pos.index:0;
  const slide=unit.slides[index];
  const hints=[];
  let previous=unit.turn;
  for(let i=0;previous&&i<6;i++){
    hints.unshift(previous.question);
    previous=units.find(u=>u.id===previous.parent?.id)?.turn;
  }
  return {parent:{id:unit.id,index,picked:pos?.picked},scope:unit.turn.scope,agent:unit.turn.agent,
    context:{questions:hints,chapter:unit.title,slide,selected:slide.quiz?.options[pos?.picked],
      covered:unit.slides.slice(0,index).map(s=>s.caption)}};
}

export function prepare(root,options,at){
  const history=session(root)||[];
  const prior=options.follow?focus(root,history,at):null;
  const question=(options.question||'Explain this from first principles.').trim();
  if(!question||question.length>1500)throw new LoreError('Ask a question in 1–1500 characters.');
  const scope=prior&&!options.rescope?prior.scope:scopeFor(root,options);
  const agent=agentName(options.agent||prior?.agent);
  const query=options.rescope?question:[question,prior?.context.chapter,...(prior?.context.slide.sources||[]).map(r=>r.file.split('/').pop())].join(' ');
  const {refs,material}=evidence(root,scope,query);
  const job={id:randomUUID(),agent,question,scope,query,parent:prior?.parent,version:history.at(-1)?.id||null,refs};
  const prompt=contract+'\n'+JSON.stringify({learner:question,previous:prior?.context,scopeChanged:options.rescope,project:basename(root),...material},null,2);
  return {job,prompt};
}
export function brief(root,options){
  const {job,prompt}=prepare(root,options);
  save(root,'request.json',job);
  return 'Request '+job.id+' · publish with lore publish '+job.id+' (JSON on stdin).\n'+
    prompt.replace('Do not run tools, edit code, or expose secrets.', 'Use tools for inspection and publication only. Never edit code or expose secrets.');
}
export function publish(root,id,raw){
  const job=read(root,'request.json');
  if(!job||job.id!==id)throw new LoreError('Request missing or superseded. Run lore brief again.');
  const turn=commit(root,job,answer(job,raw));
  return turn;
}
export function answer(job,raw){
  return validate(parsePlan(raw),job.refs,job.scope.kind!=='project');
}
export function commit(root,job,lessons){
  const {id,scope,question,parent,agent}=job;
  if(scope.kind!=='diff'){
    const current=evidence(root,scope,job.query);
    if(JSON.stringify(current.refs)!==JSON.stringify(job.refs))throw new LoreError('Source changed during this lesson. Ask again against the new checkout.');
  }
  const dir=folder(root),lock=join(dir,'publishing');
  mkdirSync(dir,{recursive:true,mode:0o700});
  try{mkdirSync(lock)}catch{throw new LoreError('Another lesson is being published. Retry in a moment.')}
  try{
    const history=session(root)||[];
    if((history.at(-1)?.id||null)!==job.version)throw new LoreError('A newer lesson arrived. Ask again from the latest slide.');
    const turn={id,scope,question,parent,agent,lessons};
    save(root,'history.json',[...history.slice(-23),turn]);
    return turn;
  }finally{rmSync(lock,{recursive:true,force:true})}
}

export function viewerActive(root){
  const pid=read(root,'viewer.json');
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return true}catch{return false}
}
export function registerViewer(root){
  save(root,'viewer.json',process.pid);
  return ()=>{
    if(read(root,'viewer.json')===process.pid)rmSync(join(folder(root),'viewer.json'),{force:true});
  };
}
