import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LoreError} from '../util.js';
import {prepare,answer,commit,agentName} from './session.js';

// Each follow-up is an explicit CLI call. Keep the project out of the client's
// working directory and the prompt out of ps, shell history and error messages.
export async function invoke(agent,prompt,signal){
  agentName(agent);
  const cwd=mkdtempSync(join(tmpdir(),'lore-turn-'));
  try{
    const out=join(cwd,'answer.txt');
    const argv={
      codex:['exec','--sandbox','read-only','--ephemeral','--skip-git-repo-check','--color','never','-o',out,'-'],
      claude:['-p','--output-format','text','--tools','','--strict-mcp-config'],
      grok:['--no-auto-update','--no-memory','--no-subagents','--disable-web-search','--tools','Read','--output-format','plain','-p',
        'Read lesson.txt in the current directory once and respond with the requested lesson JSON only.'],
    }[agent];
    if(agent==='grok')writeFileSync(join(cwd,'lesson.txt'),prompt,{mode:0o600});
    const output=await new Promise((resolve,reject)=>{
      if(signal?.aborted)return reject(new LoreError('Cancelled.'));
      const child=spawn(agent,argv,{cwd,stdio:['pipe','pipe','pipe'],windowsHide:true});
      let stdout='',diagnostic='',reason,force;
      // Distinguish configuration failures without printing provider logs, which may echo code.
      child.stderr.setEncoding('utf8');
      child.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk).slice(-4096)});
      function stop(message){
        if(reason)return;
        reason=message;
        child.kill('SIGTERM');
        force=setTimeout(()=>child.kill('SIGKILL'),1500);
      }
      const abort=()=>stop('Cancelled.');
      signal?.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(()=>stop(agent+' timed out. Try a narrower question.'),180000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        if(stdout.length>512000)stop('Agent response too large.');
        else stdout+=chunk;
      });
      child.stdin.on('error',()=>{});
      child.stdin.end(agent==='grok'?'':prompt);
      child.once('error',()=>{reason='Cannot start '+agent+'. Check your PATH.'});
      child.once('close',code=>{
        clearTimeout(timeout);clearTimeout(force);
        signal?.removeEventListener('abort',abort);
        if(!reason&&code!==0&&/not_found_error.{0,100}model|model.{0,80}(unavailable|not found)/i.test(diagnostic+stdout)){
          reason=agent+' model unavailable. Update your CLI or select a supported model'+(agent==='claude'?' with ANTHROPIC_MODEL.':'.');
        }
        if(reason||code!==0)reject(new LoreError(reason||agent+' failed. Check CLI login, version and usage limits, or use the Lore skill.'));
        else resolve(stdout);
      });
    });
    if(agent!=='codex')return output;
    try{return readFileSync(out,'utf8')}catch{throw new LoreError('Codex returned no lesson. Check codex login status.')}
  }finally{rmSync(cwd,{recursive:true,force:true})}
}

export async function ask(root,options,{at,signal,status=()=>{}}={}){
  const {job,prompt}=prepare(root,options,at);
  status('Asking '+job.agent+' · '+job.scope.label);
  const raw=await invoke(job.agent,prompt,signal);
  let lessons;
  try{lessons=answer(job,raw)}
  catch(e){
    if(!(e instanceof LoreError)||!raw.trim()||raw.length>80000)throw e;
    status('Checking sources · asking '+job.agent+' for a correction');
    const fixed=await invoke(job.agent,prompt+'\nRepair your previous JSON. The validator reported '+e.message+'\n'+raw,signal);
    lessons=answer(job,fixed);
  }
  if(signal?.aborted)throw new LoreError('Cancelled.');
  return commit(root,job,lessons);
}
