import {execFileSync} from 'node:child_process';
import {readFileSync,statSync,realpathSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {scan} from '../scan.js';
import {LoreError,sha1} from '../util.js';

const fail=message=>{throw new LoreError(message)};
const hash=/^[0-9a-f]{40,64}$/;
function run(root,cmd,args){
  return execFileSync(cmd,args,{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024,
    stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_TERMINAL_PROMPT:'0',GH_PROMPT_DISABLED:'1'}});
}
function git(root,...args){
  try{return run(root,'git',['-c','core.quotePath=false',...args]);}
  catch{fail('Could not read Git history. Check the revision and fetch missing history. For large changes use --path to narrow the diff.');}
}
function optional(root,...args){
  try{return git(root,...args).trim()}catch{return ''}
}
function revision(root,name){
  const id=optional(root,'rev-parse','--verify','--end-of-options',name+'^{commit}');
  if(!hash.test(id))fail('Missing commit. Check your branch and fetch its history first.');
  return id;
}
function short(id){return id.slice(0,8)}
export function scopeFor(root,{last,changes,pr,base,path}){
  if([last,changes,pr,base].filter(Boolean).length>1)fail('Pick one of --last, --changes, --base or --pr.');
  const prefix=path?relative(root,resolve(root,path)).split(sep).join('/'):'';
  if(prefix==='..'||prefix.startsWith('../')||/[\x00-\x1f]/.test(prefix))fail('Choose a path inside this checkout.');
  const suffix=prefix?' · '+prefix:'';
  if(!last&&!changes&&!base&&!pr)return {kind:'project',prefix,label:prefix||'Whole project'};
  if(changes)return {kind:'changes',prefix,from:optional(root,'rev-parse','--verify','HEAD'),label:'Working changes'+suffix};
  let from,to,label;
  if(pr){
    if(!/^(current|[1-9]\d*)$/.test(pr))fail('Use a PR number or "current".');
    let info;
    try{info=JSON.parse(run(root,'gh',['pr','view',...(pr==='current'?[]:[pr]),'--json','number,baseRefOid,headRefOid']))}
    catch{fail('Cannot read this PR. Check gh auth status and the PR number, or use --base origin/main.')}
    if(!hash.test(info.baseRefOid)||!hash.test(info.headRefOid)||!Number.isSafeInteger(info.number))fail('GitHub did not return valid commit IDs.');
    for(const id of [info.baseRefOid,info.headRefOid]){
      if(!optional(root,'rev-parse','--verify',id+'^{commit}')){
        git(root,'fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules','origin',id);
        revision(root,id);
      }
    }
    to=info.headRefOid;
    from=git(root,'merge-base',info.baseRefOid,to).trim();
    label='PR #'+info.number;
  }else{
    to=revision(root,'HEAD');
    if(last){
      from=optional(root,'rev-parse','--verify',to+'^1');
      if(!from&&/^parent /m.test(git(root,'cat-file','commit',to).split('\n\n')[0]))fail('Last commit needs its parent. Fetch more history first.');
      label='Last commit';
    }else{
      from=git(root,'merge-base',revision(root,base),to).trim();
      label='Branch from '+short(from);
    }
  }
  return {kind:'diff',from,to,prefix,label:label+' · '+short(to)+suffix};
}

// Excerpts are a bounded reading aid, never a guarantee of secret detection.
const sensitive=/(^|\/)([^/]*\.env(\..*)?|\.npmrc|\.netrc|\.pypirc|\.lore|\.git|\.ssh|\.aws|\.gnupg|\.docker|id_(rsa|ed25519).*|[^/]*(secret|credential|token|password)[^/]*|.*\.(pem|key|p12|pfx|jks|keystore))($|\/)|[\x00-\x1f\x7f]/i;
const hidden=/(?:password|passwd|secret|api[_-]?key|access[_-]?token|authorization)\s*["']?\s*[:=]|-----BEGIN .*PRIVATE KEY|(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]{12,}|:\/\/[^/\s]+:[^/\s]+@/i;
function eligible(file){
  return !sensitive.test(file)&&!/(^|\/)(\.agents|\.codex|\.grok|\.claude|\.vscode)(\/|$)/.test(file)&&!/(^|\/)(node_modules|vendor|dist|coverage|build|target|\.cache|\.venv)(\/|$)|(\.lock|lock\.json|\.min\.js|\.map)$/i.test(file);
}
function inside(root,file){
  try{return realpathSync(resolve(root,file))===resolve(root,file)}catch{return false}
}
function local(root,file){
  if(!eligible(file)||!inside(root,file))return;
  const path=resolve(root,file),st=statSync(path);
  if(!st.isFile()||st.size>500000)return;
  const content=readFileSync(path,'utf8');
  if(!content.includes('\0')&&!/^-----BEGIN .*PRIVATE KEY-----/m.test(content))return content;
}
const list=s=>s.split('\0').filter(Boolean);
function project(root,prefix){
  let paths;
  try{paths=list(git(root,'ls-files','-co','--exclude-standard','-z'))}
  catch{
    // In an unversioned folder the scanner still skips build outputs and symlinks.
    if(optional(root,'rev-parse','--show-toplevel'))fail('Unable to list tracked files.');
    paths=scan(root).map(f=>f.path);
  }
  return [...new Set(paths)].filter(p=>eligible(p)&&(!prefix||p===prefix||p.startsWith(prefix+'/')))
    .map(file=>({file,side:'local'}));
}
function delta(root,{kind,prefix,from,to}){
  const paths=prefix?[':(literal)'+prefix]:[];
  const flags=['--no-ext-diff','--no-textconv','--no-renames','--no-color','--src-prefix=a/','--dst-prefix=b/','--unified=3'];
  const patch=from?git(root,'diff',...flags,from,...(to?[to]:[]),'--',...paths):
    to?git(root,'diff-tree','--root','-r','-p',...flags,to,'--',...paths):'';
  const groups=[];
  let pair,side,old,next;
  for(const line of patch.split('\n')){
    if(line.startsWith('diff --git ')){pair=null;side=null;continue;}
    if(!side&&line.startsWith('--- ')){
      if(!line.startsWith('--- a/')&&line!=='--- /dev/null')continue;
      pair={before:line.slice(6).split('\t')[0]};continue;
    }
    if(!side&&pair&&line.startsWith('+++ ')){
      if(!line.startsWith('+++ b/')&&line!=='+++ /dev/null')continue;
      const file=line.startsWith('+++ /dev/null')?pair.before:line.slice(6).split('\t')[0];
      side={file,lines:[]};
      if(eligible(file))groups.push(side);
      continue;
    }
    if(!side)continue;
    const h=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if(h){old=+h[1];next=+h[2];continue;}
    const sign=line[0];
    if(!['+','-',' '].includes(sign))continue;
    const before=sign==='-';
    side.lines.push({line:before?old:next,side:before?'before':'after',change:sign,text:line.slice(1)});
    if(!before)next++;
    if(sign!=='+')old++;
  }
  if(kind==='changes'){
    const added=list(git(root,'ls-files',...(from?[]:['--cached']),'--others','--exclude-standard','-z','--',...paths));
    for(const file of new Set(added))if(eligible(file))groups.push({file,side:'after'});
  }
  return groups;
}

const stop=new Set('what when with this that from where would could should teach about into does have show happens through last commit pull request first principles explain simpler please change code repo project work works'.split(' '));
export function evidence(root,scope,question){
  const diff=scope.kind!=='project';
  const groups=diff?delta(root,scope):project(root,scope.prefix);
  const words=[...new Set(question.toLowerCase().match(/[a-z0-9_]{3,}/g)||[])].filter(w=>!stop.has(w)).slice(0,16);
  const rank=s=>{const lower=s.toLowerCase();return words.reduce((n,w)=>n+Number(lower.includes(w)),0)};
  for(const g of groups){
    const f=g.file;
    g.score=rank(f)*12+(/(^|\/)(main|index|app|server|cli|routes|mod|lib|__init__)\./i.test(f)?5:0)
      +(/^(bin|src|lib|app|packages)\//.test(f)?3:0)+(/^readme\.md$/i.test(f)?5:0)
      -(/test|fixtures|example|docs\//i.test(f)?3:0)-f.split('/').length*.35;
  }
  groups.sort((a,b)=>b.score-a.score);
  // Rank matching hunks and give each file space before filling in longer examples.
  const sources=[];
  for(const g of groups.slice(0,180)){
    if(!g.lines){
      const content=local(root,g.file);
      if(!content)continue;
      g.lines=content.split(/\r?\n/).map((text,i)=>({line:i+1,text,side:g.side,change:diff?'+':' '}));
    }
    const lines=g.lines.filter(l=>l.text.trim()&&!hidden.test(l.text)&&l.text.length<480);
    delete g.lines;
    if(diff&&!lines.some(l=>l.change!==' '))continue;
    if(!lines.length)continue;
    // Choose a mix of high-signal neighborhoods and distributed examples.
    // Keep two sides of a change even if a long deletion precedes the addition.
    const ranked=lines.map((l,i)=>({i,score:rank(l.text)*4+Number(l.change!==' ')*2+
      Number(/function |def |class |export |fn |func /.test(l.text))})).sort((a,b)=>b.score-a.score);
    const anchors=new Set();
    if(diff)for(const sign of ['+','-']){
      const hit=ranked.find(({i})=>lines[i].change===sign);
      if(hit)anchors.add(hit.i);
    }
    for(const {i} of ranked){
      if(anchors.size>=6)break;
      if([...anchors].every(k=>Math.abs(k-i)>12))anchors.add(i);
    }
    sources.push({file:g.file,score:g.score+ranked[0].score,lines,anchors:[...anchors]});
  }
  sources.sort((a,b)=>b.score-a.score);
  const refs={},excerpts=[];
  let bytes=0,id=0;
  const limit=22500;
  for(const g of sources.slice(0,24)){
    if(bytes>=limit)break;
    const rows=[],chosen=new Set();
    const quota=Math.floor(limit/Math.min(19,sources.length));
    let count=0;
    function add(i){
      if(!g.lines[i]||chosen.has(i)||count>=quota||bytes>=limit)return;
      const len=Math.min(g.lines[i].text.length,230)+15;
      bytes+=len;count+=len;
      chosen.add(i);
    }
    // Favor contiguous context around the strongest match, then fill gaps.
    for(const i of g.anchors)add(i);
    for(let distance=1;distance<g.lines.length&&count<quota&&bytes<limit;distance++){
      for(const i of g.anchors){add(i+distance);add(i-distance)}
    }
    for(const i of [...chosen].sort((a,b)=>a-b)){
      const l=g.lines[i],key='E'+(++id);
      rows.push(key+' '+l.change+l.line+' '+l.text.trim().slice(0,230));
      refs[key]={file:g.file,line:l.line,side:l.side,changed:l.change!==' ',digest:sha1(l.text)};
    }
    if(rows.length)excerpts.push({file:g.file,rows});
  }
  if(!excerpts.length||(diff&&!Object.values(refs).some(r=>r.changed)))
    fail(diff?'No teachable text changes here. Check the diff, path or selected revision.':'No readable source here. Check the project and --path.');
  return {refs,material:{scope,files:groups.length,sampled:excerpts.length,otherPaths:groups.filter(g=>!excerpts.some(x=>x.file===g.file)).slice(0,80).map(g=>g.file),excerpts}};
}
