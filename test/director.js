import assert from 'node:assert/strict';
import {chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync} from 'node:fs';
import {join, delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {analyze} from '../src/analyze.js';
import {Planner} from '../src/plan.js';
import {validatePlan, importPlan, installedPlan} from '../src/director.js';
import {directedFilm, simulate, agentRequest} from '../web/directed.js';
import {compile} from '../web/motion.js';
import {studioFilms} from '../src/narration.js';
import {Film} from '../web/film.js';

const root=mkdtempSync(join(tmpdir(),'lore-direct-'));
const file=name=>join(root,name);
const run=(...args)=>execFileSync(process.execPath,['bin/lore.js','direct','--dir',root,'--no-voice','--no-open',...args],{
  encoding:'utf8',env:{...process.env,PATH:root+delimiter+process.env.PATH,LORE_HOME:file('.lore')}
});
try {
  const path=file('draft.json');
  const lesson=JSON.parse(readFileSync('examples/lessons/nvm.json')).lessons[0];
  const plan={version:1,title:'A test',lessons:[{...lesson,proof:[
    {file:'index.js',anchor:'function first(',why:'Start here.'},
    {file:'index.js',anchor:'return a || b',why:'Choose the first available value.'},
  ]}]};
  const code='function first(a,b) {\n  return a || b;\n}\n';
  writeFileSync(file('index.js'),code);
  const a=analyze(root);
  const draft=()=>writeFileSync(path,JSON.stringify(plan));
  draft();
  run('--check',path);
  assert.equal(installedPlan(a),null);
  const valid=importPlan(path,a);
  const l=valid.lessons[0];
  assert.equal(l.proof[1].line,2);
  assert.ok(!JSON.stringify(l).includes('return a || b'));
  assert.match(agentRequest(l),/index.js:2/);
  for(const change of [
    p=>p.lessons.push(p.lessons[0]),
    (_,l)=>l.quiz.answer=3,
    (_,l)=>l.quiz.options[0]='  ',
    (_,l)=>l.proof[0].file='../index.js',
    (_,l)=>l.proof[1].anchor=' ',
    (_,l)=>l.proof[1].anchor='does not exist',
    (_,l)=>l.proof[1].anchor='a',
    (_,l)=>l.demo.kind='eval',
    (_,l)=>l.demo.cases[0].values.pop(),
    (_,l)=>l.demo.cases[0].values.fill(''),
  ]){
    const bad=structuredClone(plan);
    change(bad,bad.lessons[0]);
    writeFileSync(path,JSON.stringify(bad));
    assert.throws(()=>importPlan(path,a),/Lesson plan/);
    assert.deepEqual(installedPlan(a),valid);
  }
  writeFileSync(file('index.js'),'\n'+code);
  const guided=new Planner(analyze(root)).plan().lessons[0];
  assert.equal(guided.id,'guided-'+l.id);
  assert.equal(guided.scenes[0].source.focus,2);
  assert.equal(guided.quiz[0].q,l.quiz.question);
  new Film({getContext:()=>({})},{width:1280,height:720}).load(guided.scenes,{});
  writeFileSync(file('index.js'),code.replace('return','throw'));
  assert.throws(()=>installedPlan(analyze(root)),/missing anchor/);
  writeFileSync(file('index.js'),code);
  assert.equal(simulate('first',['','B','C']).result,'B');
  assert.equal(simulate('last',['A','B','']).result,'B');
  assert.equal(simulate('recent',['M','R','M','G']).at(-1).evicted,'R');
  assert.equal(simulate('recent',['M','R','R','G']).at(-1).evicted,'M');
  const model={directed:valid,files:1,parts:[{label:'Start',file:'index.js'}],impacts:[],name:'Example'};
  const lines=studioFilms(model).flatMap(f=>f.cues.map(q=>q.voice));
  assert.ok(directedFilm(l,1).cues.every(q=>lines.includes(q.voice)));
  for(const f of readdirSync('examples/lessons')){
    const {lessons}=JSON.parse(readFileSync('examples/lessons/'+f));
    for(const item of lessons){
      const full=directedFilm(item), sample=compile(full);
      assert.ok(full.cues.findIndex(q=>q.voice===item.demo.cases[0].predict)<full.cues.findIndex(q=>q.voice===item.demo.cases[0].reason));
      const end=sample(full.duration);
      assert.ok(end.get('recap0').text);
      sample(1);
      assert.deepEqual(sample(full.duration),end);
      item.demo.cases.forEach((c,i)=>{
        const one=directedFilm(item,i);
        assert.ok(one.cues.some(q=>q.voice===c.reason));
        assert.ok(!one.cues.some(q=>q.voice===item.demo.cases[(i+1)%item.demo.cases.length].reason));
      });
    }
  }
  run('--agent','manual','--focus','Where does a parcel go?');
  assert.match(readFileSync(file('.lore/brief.md'),'utf8'),/Where does a parcel go/);
  // Stand-ins exercise terminal argument passing without a network or credentials.
  plan.lessons[0].title='</script><script>alert(42)</script>';
  draft();
  if(process.platform!=='win32')for(const agent of ['codex','claude']){
    writeFileSync(file(agent),'#!/usr/bin/env node\n'+
      'const fs=require("node:fs");if(process.argv.length!==3||!fs.existsSync(".lore/brief.md"))process.exit(1);'+
      'fs.copyFileSync("draft.json",process.argv[2].match(/\\.lore\\/draft-[\\w-]+\\.json/)[0]);');
    chmodSync(file(agent),0o755);
    run('--agent',agent,'--out',file(agent+'.html'));
    const html=readFileSync(file(agent+'.html'),'utf8');
    assert.ok(!html.includes('<script>alert(42)'));
    assert.ok(!html.includes('return a || b'));
    assert.ok(html.includes('lore/directed.js'));
  }
  assert.ok(existsSync(file('.lore/lessons.json')));
} finally {rmSync(root,{recursive:true,force:true});}
console.log('ok · agent handoff, source checks, simulations, course and offline lab');
