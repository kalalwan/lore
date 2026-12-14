import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,realpathSync,symlinkSync} from 'node:fs';
import {join,delimiter,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const dir=realpathSync(mkdtempSync(join(tmpdir(),'lore-coach-test-')));
const root=join(dir,'working tree');
process.env.LORE_HOME=join(dir,'home');
process.env.LORE_NO_OPEN='1';
mkdirSync(root);
const {evidence,scopeFor}=await import('../src/coach/scope.js');
const {prepare,brief,publish,deckFor,session,answer,position}=await import('../src/coach/session.js');
const {reader,agentBrief}=await import('../src/terminal/deck.js');
const {layout,describe}=await import('../src/terminal/player.js');
const {painter}=await import('../src/terminal/art.js');
const {conversation}=await import('../src/terminal/conversation.js');
const {install}=await import('../src/coach/cli.js');
const {ask}=await import('../src/coach/agent.js');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const write=(file,text)=>writeFileSync(join(root,file),text);
const command=(name,body)=>writeFileSync(join(dir,name),'#!/usr/bin/env node\n'+body,{mode:0o755});
const read=opts=>evidence(root,scopeFor(root,opts),'score');
const agent='codex';
const cli=resolve('bin/lore.js');
const lore=(args,input)=>execFileSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',input});
const plan=ref=>({lessons:[{
  title:'A goal at the buzzer',
  slides:['route','fork','stack','compare','bars','tiles'].map(visual=>({
    title:'Same score?',caption:'Watch the score change.',visual,
    labels:visual==='fork'?['Goal','Allowed','Offside']:['Was','Now'],
    values:visual==='fork'?['1','2','1']:[1,2],pick:1,refs:[ref],
  })),
  quiz:{question:'If the goal stands?',options:['One','Two'],answer:1,explain:'Add one.'},
  next:['What if it was offside?'],
}]});
try{
  git('init','-q');git('config','user.email','test@example.com');git('config','user.name','Tester');
  git('config','commit.gpgsign','false');
  mkdirSync(join(root,'src'));
  write('src/score board.js','let score = 1;\nrender(score);\n');
  write('private.env','API_KEY="do-not-leak"\n');
  write('.env.local','not for lessons');
  write('deleted.js','gone();\n');
  write('binary.bin','\0\0');
  git('add','.');git('commit','-qm','First');
  const base=git('rev-parse','HEAD');
  assert.equal(read({last:true}).material.excerpts.length,2);
  write('src/score board.js','let score = 2;\nrender(score);\n');
  git('rm','-q','deleted.js');git('commit','-qam','Change score');
  const head=git('rev-parse','HEAD');
  const last=read({last:true});
  assert.ok(Object.values(last.refs).some(r=>r.file==='deleted.js'&&r.side==='before'&&r.line===1));
  assert.deepEqual(last.refs,read({base}).refs);
  assert.ok(Object.values(last.refs).some(r=>r.file==='src/score board.js'&&r.side==='after'&&r.changed));
  assert.throws(()=>read({pr:'--help'}));assert.throws(()=>read({path:'../'}));
  assert.throws(()=>read({path:'srcx'}));assert.throws(()=>read({last:true,changes:true}));
  assert.throws(()=>read({changes:true}),/No teachable/);
  write('src/score board.js','let score = 9;\nrender(score);\n');
  git('add','src');
  write('untracked.js','test();\n');
  write('.gitignore','ignored.js\n');write('ignored.js','not for lessons');
  symlinkSync(join(root,'.env.local'),join(root,'link.js'));
  const working=read({changes:true});
  assert.ok(working.material.excerpts.some(g=>g.file==='untracked.js'));
  assert.equal(read({path:'src'}).material.excerpts.length,1);
  assert.doesNotMatch(JSON.stringify(read({}).material),/not for lessons|do-not-leak/);
  assert.doesNotMatch(JSON.stringify(last),/score = 9/);
  process.env.PATH=dir+delimiter+process.env.PATH;
  command('gh','console.log(JSON.stringify('+JSON.stringify({number:7,baseRefOid:base,headRefOid:head})+'))');
  assert.deepEqual(read({pr:'7'}).refs,last.refs);
  assert.equal(git('rev-parse','HEAD'),head);
  const {job}=prepare(root,{last:true,agent});
  const key=changed=>Object.keys(job.refs).find(k=>job.refs[k].changed===changed);
  const raw=JSON.stringify(plan(key(true)));
  assert.throws(()=>answer(job,JSON.stringify(plan(key(false)))),/changed line/);
  assert.throws(()=>answer(job,JSON.stringify(plan('E9999'))),/unknown source/);
  assert.throws(()=>answer(job,raw.replace('route','script')),/visual/);
  assert.throws(()=>answer(job,raw.replace('A goal','\\u001b')),/plain text/);
  assert.throws(()=>answer(job,'{}'),/lessons/);
  const stale=brief(root,{agent,path:'src'}).split(' ')[1];
  write('src/score board.js','let score = 4;\n');
  assert.throws(()=>publish(root,stale,JSON.stringify(plan('E1'))),/Source changed/);
  const id=lore(['brief','--agent',agent,'--last']).split(' ')[1];
  assert.throws(()=>publish(root,stale,raw),/superseded/);
  assert.match(lore(['publish',id],raw),/Published/);
  assert.throws(()=>publish(root,id,raw),/newer/);
  assert.match(lore(['open','--text']),/Same score/);
  const deck=deckFor(root),r=reader(deck),draw=painter(deck);
  assert.equal(deck.lessons.length,1);
  for(const slide of deck.lessons[0].slides){
    assert.equal(r.current().slide,slide);
    assert.ok(layout(r,100,34,true).frame);
    assert.ok(describe(r.current()).length);
    const start=Buffer.from(draw(r.current(),0).data());
    assert.ok(!start.equals(draw(r.current(),1).data()),slide.visual);
    assert.match(agentBrief(r.current().unit,slide),/\.js:1/);
    if(slide.type==='quiz')break;
    r.key('[');assert.ok(describe(r.current()).at(-1).endsWith('?'));r.key('r');r.key('right');
  }
  r.key('1');
  const {unit,slide,picked}=r.current();
  position(root,r.state,unit,picked);
  const prior=prepare(root,{follow:true,question:'Why?'});
  assert.match(prior.prompt,/"selected":\s*"One"/);
  assert.equal(prior.job.agent,agent);
  assert.equal(prior.job.scope.to,head);
  let redraws=0;
  const chat=conversation(root,r,()=>{redraws++});
  try{
    chat.key('s','s',{});assert.match(r.state.draft,/simpler/);
    chat.key('escape','',{});chat.key('/','/',{});chat.key('1','1',{});
    assert.match(r.state.draft,/offside/);
    chat.key('tab','',{});
    assert.match(layout(r,100,32,false).text,/Whole project/);
    assert.match(layout(r,100,32,false).text,/Ask codex/);
    chat.key('escape','',{});
    const follow=brief(root,{follow:true,question:'Help'}).split(' ')[1];
    publish(root,follow,raw);
    for(let i=0;i<40&&!redraws;i++)await new Promise(done=>setTimeout(done,50));
    assert.equal(r.state.unit,1);
    r.key('b');assert.deepEqual(r.current().slide,slide);assert.equal(r.current().picked,0);
  }finally{chat.close()}
  for(const client of ['codex','claude','grok']){
    command(client,[
      "const fs=require('node:fs'),args=process.argv;",
      "const prompt=fs.readFileSync(args[1].endsWith('grok')?'lesson.txt':0,'utf8');",
      "if(!prompt.includes('Why now?') || args.join(' ').includes('Why now?'))process.exit(4);",
      "const result="+JSON.stringify(raw)+";",
      "if(args.includes('-o')) fs.writeFileSync(args[args.indexOf('-o')+1],result); else console.log(result);",
    ].join('\n'));
    const turn=await ask(root,{agent:client,last:true,question:'Why now?'});
    assert.equal(turn.agent,client);
  }
  assert.equal(session(root).length,5);
  install('all',dir);install('codex',dir);
  for(const [agent,name] of [['codex','.agents'],['claude','.claude'],['grok','.grok']]){
    const file=join(dir,name,'skills/lore/SKILL.md');
    assert.ok(readFileSync(file,'utf8').includes('--agent '+agent));
    writeFileSync(file,'Custom instructions');
    assert.throws(()=>install(agent,dir),/Keeping/);
  }
  lore(['forget']);assert.equal(session(root),null);
  console.log('ok · scoped Git evidence, PR revisions, agent turns, installation, live deck updates and return from a detour');
}finally{rmSync(dir,{force:true,recursive:true})}
