import { auxiliary } from './traces.js';
import { directedFilm } from '../web/directed.js';
import { systemFilm, handoffs, ripple } from '../web/models.js';
import { likes, copies, queue } from '../web/examples.js';

// Decide which relationships we can show without executing a project.
// Names are reading aids. Every line in a map comes from a resolved import.
const terms = {
  app:'app', main:'starting point', index:'starting point', cli:'controls', command:'commands',
  tui:'terminal controls', ui:'screen', view:'display', components:'screen pieces', player:'playback',
  analyze:'analysis', scan:'discovery', plan:'planning', planner:'planning', pipeline:'assembly',
  export:'export', render:'rendering', server:'server', voice:'narration', search:'search',
  storage:'storage', database:'database', db:'database', auth:'sign-in', login:'sign-in',
  json:'structured data', 'read json':'read saved data', 'read file':'read a file', 'get key':'look up an access key',
  'find model':'choose a model', 'start server':'start a server', 'run build':'start building',
  parser:'reader', parse:'reading', config:'settings', settings:'settings', network:'network',
  api:'connections', client:'client', cache:'saved results', router:'routing', routes:'routing',
  llm:'language model', keys:'access keys', util:'shared tools', utils:'shared tools',
  curriculum:'course outline', admin:'administration', payments:'payments', cart:'basket',
  checkout:'checkout', users:'people', user:'account', test:'tests', worker:'background work',
};
export function plainName(path) {
  const raw=path.split('/').pop().replace(/\.[^.]+$/,'').replace(/([a-z])([A-Z])/g,'$1 $2')
    .replace(/[-_.]+/g,' ').trim().toLowerCase();
  return terms[raw] || raw || 'component';
}
export function projectModel(a,focus) {
  const files=a.files.filter(f=>!f.test && f.family && (f.symbols.length||f.imports.length||f.fanIn));
  const by=new Map(files.map(f=>[f.path,f]));
  const candidates=focus ? files.filter(f=>f.module===focus) : files;
  const runtime=candidates.filter(f=>!auxiliary(f.path));
  const rank=f=>Math.min(f.imports.length,24)*3+Math.min(8,f.fanIn||0)+Math.log2(1+f.symbols.length)/3;
  const start=(!focus && a.entries.map(e=>by.get(e.path)).find(f=>f?.imports.length&&!auxiliary(f.path))) ||
    [...(runtime.length?runtime:candidates)].sort((a,b)=>rank(b)-rank(a))[0] || files[0];
  const links=(start?.imports||[]).map(k=>by.get(k)).filter(Boolean);
  const score=f=> (['shared tools','settings','access keys'].includes(plainName(f.path))?-10:0)+Math.min(4,f.imports.length);
  const selected=links.sort((x,y)=>score(y)-score(x)).slice(0,3);
  const names=new Set();
  const parts=[start,...selected].filter(Boolean).map((f,i)=>{
    let label=plainName(f.path);
    if(names.has(label)) label=plainName(f.path.split('/').at(-2)||'part')+' '+label;
    if(names.has(label)) label+=' '+i;
    names.add(label);
    return {label,file:f.path};
  });
  const description=(a.description||'').split(/[:.!?]\s/)[0].replace(/[.!?]+$/,'');
  const intro=description && description.length<140 && !/[{}<>`]/.test(description)?description+'.':'';
  return {name:a.name,files:a.totals.codeFiles,parts,intro,focus};
}

export function pathModel(path) {
  return path.map(({node,at},i)=>{
    const raw=node.lines[(at||node.line)-1]||'';
    const name=plainName(node.name);
    const next=path[i+1]?.node;
    const from='“'+name+'”',to=next?'“'+plainName(next.name)+'”':'';
    let concept='A handoff', explanation=from+' can ask '+to+' to do a smaller job. Look for what passes between them.';
    if(!next) {
      if(node.lines.slice(node.line-1,node.end).some(l=>/^\s*for\b/.test(l))){
        concept='Repetition'; explanation='Inside '+from+', one instruction can repeat, like checking each name on a guest list. This is called a loop.';
      } else {
        concept='A stopping point'; explanation='We stop at '+from+'. Try one real example to see which of these steps actually happened.';
      }
    } else if(/\bawait\b/.test(raw)) {
      concept='Waiting for an answer'; explanation=from+' asks '+to+' for help. Like waiting for a receipt, it pauses here for an answer.';
    } else if(/\breturn\b/.test(raw)) {
      concept='Passing an answer back'; explanation=from+' uses an answer from '+to+' in its reply. Think of a waiter checking with the kitchen.';
    } else if(/\b(?:const|let|var)\b.*=/.test(raw)){
      concept='Remembering a result';
      const result=raw.match(/\b(?:const|let|var)\s+([\w$]+)\s*=/)?.[1];
      const label=result?.length>1?'“'+plainName(result)+'”':'a name';
      explanation=from+' uses '+to+' and gives the result '+label+'. Now another instruction can refer to it.';
    } else if(/\bif\b/.test(raw)){
      concept='A choice'; explanation='There is a decision on this line. Try one input that passes the check and one that fails.';
    }
    return {name,file:node.file,at:at||node.line,concept,explanation};
  });
}

function chapters(film,model,sources=[]) {
  return film.cues.map((q,i)=>({
    kind:'motion',title:q.title,narration:q.voice,
    move:i===0?'motivate':i===1?'predict':i===film.cues.length-1?'consequence':'mechanism',
    source:sources[i],data:{model,offset:q.at,seconds:(film.cues[i+1]?.at??film.duration)-q.at},
  }));
}

export function projectLesson(planner) {
  const model=projectModel(planner.a), film=systemFilm(model);
  const files=model.parts.map(p=>p.file);
  const sources=files.map(file=>planner.excerpt(file,1,10));
  const scenes=chapters(film,model,[null,null,sources[0],sources[1],sources[1],sources[0]]);
  const quiz=[{q:'What does a line between two files tell us?',options:['They always run together','One refers to the other','They were written on the same day'],answer:1,explain:'An import names a connection. To know when the program uses it, try a real example.'}];
  const linked=files.length>1;
  if(!linked) quiz[0]={q:'How could you start to understand an unfamiliar program?',options:['Count every line','Try one input and observe the result'],answer:1,explain:'An example gives you something concrete to explain.'};
  return planner.finalize({id:'overview',kind:'overview',track:'start',title:film.title,
    summary:model.intro || 'Explore one small part of this project and learn what to check before making a change.',
    objectives:['Explain how two pieces fit together'],scenes,quiz,deps:planner.deps(files),
    keyPoints:linked?['A file is a page of instructions.',model.parts[0].label+' refers to '+model.parts[1].label+'. The labels are inferred from file names.','A connection alone cannot tell you which step runs first.']:['Compare a real input with its result.','No local connection was confirmed in this example.']});
}

export function journeyLesson(planner,path,id) {
  const steps=pathModel(path),film=handoffs(steps);
  const sources=steps.map(({file,at},i)=>({...planner.excerpt(file,Math.max(1,at-3),at+3),focus:at,symbol:path[i].node.name}));
  const scenes=chapters(film,{type:'path',steps},sources);
  const [a,b]=steps;
  const quiz=[{q:'You changed “'+b.name+'”. What would help you check if “'+a.name+'” is affected?',
    options:['Check whether the names still match','Try the same input before and after and watch whether it reaches “'+b.name+'”','Count how many files changed'],
    answer:1,explain:'We found a possible handoff. Check whether your example takes that path, then compare the result.'}];
  return planner.finalize({id,kind:'flow',track:'start',title:'What happens inside “'+steps[0].name+'”?',
    summary:'Follow '+steps.length+' possible steps, from “'+steps[0].name+'” to “'+steps.at(-1).name+'”.',
    objectives:['Understand the handoffs'],keyPoints:steps.map(s=>s.concept+' — '+s.explanation),
    deps:planner.deps(steps.map(s=>s.file)),scenes,quiz});
}

export function exampleLessons(planner) {
  const examples=[
    ['likes',likes,'Why can two people add a like, but only one gets counted?','What made the missing like possible?','Both people read the same old count','The numbers were too large','The later save replaced the first result.'],
    ['queue',queue,'See how a line forms even when everyone works at a steady pace.','When will a waiting line keep growing?','Work arrives faster than it finishes','The worker is faster than the arrivals','The difference between the two rates adds up.'],
    ['copies',copies,'Why can editing one thing unexpectedly change another?','Why did both names show nine?','Both names pointed to the same box','The program made two separate copies','Both names lead to one stored value.'],
  ];
  return examples.map(([id,make,summary,q,right,wrong,explain],i)=>{
    const film=make(), options=i===1?[right,wrong]:[wrong,right];
    return planner.finalize({id:'lab-'+id,kind:'flow',track:'lab',title:film.title,summary,
      objectives:[q],keyPoints:[explain],scenes:chapters(film,{type:id}),deps:[],
      quiz:[{q,options,answer:options.indexOf(right),explain}]});
  });
}

// A small spanning tree of reverse imports. A shared consumer is drawn once.
// Limit the film to three per level so the labels remain readable on phones.
export function impacts(a) {
  const files=a.files.filter(f=>!f.test && f.family);
  const reverse=new Map(files.map(f=>[f.path,new Set()]));
  for(const f of files) for(const path of f.imports) {
    if(path!==f.path) reverse.get(path)?.add(f.path);
  }
  const rank=(x,y)=>reverse.get(y).size-reverse.get(x).size||x.localeCompare(y);
  return [...reverse.keys()].filter(k=>reverse.get(k).size).sort(rank).slice(0,64).map(file=>{
    const nodes=[{file,depth:0,label:plainName(file)}];
    const seen=new Set([file]);
    for(let depth=1;depth<=2;depth++){
      const next=new Map();
      nodes.forEach((n,parent)=>{
        if(n.depth!==depth-1)return;
        for(const key of reverse.get(n.file))if(!seen.has(key)&&!next.has(key))next.set(key,parent);
      });
      for(const key of [...next.keys()].sort(rank).slice(0,3)){
        let label=plainName(key);
        if(nodes.some(n=>n.label===label))label=plainName(key.split('/').at(-2)||'part')+' '+label;
        if(nodes.some(n=>n.label===label))label+=' '+nodes.length;
        nodes.push({file:key,label,depth,parent:next.get(key)});
        seen.add(key);
      }
    }
    nodes.sort((a,b)=>a.depth-b.depth || (a.parent||0)-(b.parent||0));
    return {type:'ripple',nodes};
  }).sort((a,b)=>b.nodes.length-a.nodes.length);
}

export function impactLesson(planner){
  const model=impacts(planner.a)[0];
  if(!model)return;
  const {nodes}=model,film=ripple(model);
  const sources=[null,null,...[nodes[0],nodes[1],nodes.find(n=>n.depth===2)||nodes[1],nodes[0]].map(n=>planner.excerpt(n.file,1,12))];
  return planner.finalize({id:'impact',kind:'flow',track:'start',title:film.title,
    summary:'Change the price of a drink. Then follow the same idea through '+nodes.length+' files in this project.',
    objectives:['Find places to check after a change'],deps:planner.deps(nodes.map(n=>n.file)),
    keyPoints:nodes.slice(1).map(n=>n.label+' refers to '+nodes[n.parent].label+'.'),
    scenes:chapters(film,model,sources),quiz:[{q:'Which result would tell you whether a change had an effect?',options:['The file got longer','The same example now gives a different answer'],answer:1,explain:'Follow one example all the way to what a person sees.'}]});
}

export function directedLesson(planner,l) {
  const model={type:'directed',...l};
  const film=directedFilm(model);
  const sources=l.proof.map(({file,line})=>({...planner.excerpt(file,line-2,line+3),focus:line}));
  return planner.finalize({id:'guided-'+l.id,kind:'flow',track:'start',title:l.title,summary:l.intro,
    objectives:[l.rule],scenes:chapters(film,model,sources),keyPoints:[l.rule,l.guard],
    quiz:[{q:l.quiz.question,options:l.quiz.options,answer:l.quiz.answer,explain:l.quiz.explain}],
    deps:planner.deps(l.proof.map(p=>p.file))});
}
