import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync,spawn} from 'node:child_process';
import {parseArgs} from 'node:util';
import {LoreError,LORE_HOME} from '../util.js';
import {agents,agentName,brief,deckFor,forget,publish,session,viewerActive} from './session.js';
import {ask} from './agent.js';
import {slides,clean} from '../terminal/player.js';

export function install(client,home=homedir()){
  for(const name of client==='all'?agents:[agentName(client)]){
    const dir=join(home,{codex:'.agents',claude:'.claude',grok:'.grok'}[name],'skills','lore');
    const text=readFileSync(new URL('../../skills/lore/SKILL.md',import.meta.url),'utf8').replaceAll('LORE_CLIENT',name);
    const file=join(dir,'SKILL.md');
    mkdirSync(dir,{recursive:true});
    if(!existsSync(file))writeFileSync(file,text,{flag:'wx'});
    else if(readFileSync(file,'utf8')!==text)throw new LoreError('Keeping your existing '+file+'. Move it aside to install Lore.');
    console.log(name+'  '+file+'   '+(name==='codex'?'$lore':'/lore')+' explain my last commit');
  }
  console.log('Open a new agent session in your project.');
}
function launch(root,cli){
  if(process.env.LORE_NO_OPEN||process.env.SSH_CONNECTION||viewerActive(root))return;
  const args=['--title=Lore','--window-width=114','--window-height=36','-e','/usr/bin/env','LORE_HOME='+resolve(LORE_HOME),'PATH='+process.env.PATH,process.execPath,cli,'open','--dir',root];
  if(process.platform==='darwin'){
    const app=[join(homedir(),'Applications/Ghostty.app'),'/Applications/Ghostty.app'].find(existsSync);
    if(app)spawnSync('open',['-na',app,'--args',...args],{stdio:'ignore',timeout:5000});
  }else if(process.env.DISPLAY||process.env.WAYLAND_DISPLAY){
    const child=spawn('ghostty',args,{detached:true,stdio:'ignore'});
    child.on('error',()=>{});child.unref();
  }
}

export async function coach(cmd,argv,root,cli){
  const options=Object.fromEntries(['agent','dir','path','pr','base','question'].map(k=>[k,{type:'string'}]));
  for(const k of ['follow','last','changes','text','still','graphics','no-open'])options[k]={type:'boolean'};
  const {values:v,positionals}=parseArgs({args:argv,options,allowPositionals:true});
  const rest=positionals.slice(1);
  if(cmd==='setup')return install(v.agent||rest[0]||'all');
  if(cmd==='forget'){forget(root);console.log('Cleared local study history for this checkout.');return}
  const show=()=>slides(root,{...v,deck:deckFor(root)});
  if(cmd==='open')return show();
  if(v.follow&&(v.path||v.last||v.changes||v.base||v.pr))throw new LoreError('A follow-up uses the current scope. Omit --follow to switch.');
  if(cmd==='publish'){
    if(rest.length!==1||process.stdin.isTTY)throw new LoreError('Use lore publish REQUEST_ID with a lesson JSON object on stdin.');
    let raw='';
    process.stdin.setEncoding('utf8');
    for await(const chunk of process.stdin){
      raw+=chunk;
      if(raw.length>140000)throw new LoreError('Lesson is too long.');
    }
    const turn=publish(root,rest[0],raw);
    console.log('Published '+turn.lessons.length+(turn.lessons.length===1?' chapter · ':' chapters · ')+clean(turn.scope.label)+'. Run lore open in this checkout if needed.');
    if(!v['no-open'])launch(root,cli);
    return;
  }
  v.question=v.question||rest.join(' ')||undefined;
  if(cmd==='brief')return console.log(brief(root,v));
  if(!v.agent&&!v.follow)v.agent=session(root)?.at(-1)?.agent;
  const controller=new AbortController(),cancel=()=>controller.abort();
  process.once('SIGINT',cancel);
  try{
    await ask(root,v,{signal:controller.signal,status:s=>console.error(clean(s)+' …')});
  }finally{process.off('SIGINT',cancel)}
  if(!v['no-open'])return show();
  console.log('Ready. Run lore open to study.');
}
