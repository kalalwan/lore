import {directedFilm,agentRequest,simulate} from './directed.js';
import {scoreFilm,narrationWav,voiceBank} from './narration.js';
import {compile,drawFilm,cueAt,Scene} from './motion.js';
import {likes,queue,copies,timing} from './examples.js';
import {systemFilm,ripple,comparison} from './models.js';
import {blue,yellow,pink,green} from './geometry.js';

const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const canvas=$('canvas'), c=canvas.getContext('2d',{alpha:false});
const query=new URLSearchParams(location.search);
const project=query.get('project');
let model=window.LORE_MODEL,course;
if(!model && /^[a-zA-Z0-9_-]+$/.test(project||'')){
  try{
    const url=query.has('static')?'data/'+project+'/course.json':'api/projects/'+project;
    course=await (await fetch(url)).json();
    model=course.lab;
  } catch { $('#note').textContent='Could not load the project. Everyday examples are still available.'; }
}
const films=[
  {name:'The missing like',color:blue,make:likes,experiment:timing,params:{initial:40,delay:1},label:'Timing',
    intro:'A tiny mystery about two people, one post and a number that refuses to add up.',
    question:'Can two likes count as one?',hint:'Each phone takes three seconds to save. Change when Ben taps, then predict the result.',
    ranges:[['initial','Starting likes',0,98,1],['delay','Ben’s delay (seconds)',0,5,.5]],
    watch:'Watch the film with ▶ or run a short experiment. Try a delay of 2.5 seconds and then 3.5. What did Ben know when he started?',
    brief:p=>'Find where this app updates a shared count. Explain what happens when Ana starts first and Ben starts '+p.delay+' seconds later. Assume a save takes three seconds. Starting at '+p.initial+', two successful likes should leave '+(p.initial+2)+'. Preserve the behavior for a single like. Show a test with overlapping requests that fails before the fix and passes after. If the app has no shared count, say so.'},
  {name:'A growing line',color:yellow,make:queue,params:{arrival:.9,service:1.6},label:'Capacity',
    intro:'A line at a coffee shop and a pile of unfinished uploads can grow for the same reason.',
    question:'Can you make the line disappear?',hint:'Set the time between customers and the time to make one drink. The worker handles one order at a time.',
    ranges:[['arrival','Seconds between arrivals',.6,2.2,.1],['service','Seconds per order',.6,2.3,.1]],
    watch:'Each circle is an order. Try arrivals every second and a worker who takes two seconds. Then swap those numbers.',
    brief:p=>'Identify work that waits in line in this project. Explain where it waits and what limits the pace. Model nine jobs arriving every '+p.arrival+' seconds with one worker taking '+p.service+' seconds each. Show the peak backlog and how long the final job waits. Suggest the smallest change that cuts waiting without dropping jobs or changing their order.'},
  {name:'One box or two?',color:pink,make:copies,params:{shared:true},label:'Shared information',
    intro:'Two names can point to the same thing. Changing one can change what you see through the other.',
    question:'Will A change too?',hint:'Imagine two people editing a document. Try sharing the original, then giving each person a separate copy.',
    choices:['Share one box','Make a copy'],watch:'Follow each arrow to its destination. Then watch the effect of replacing 7 with 9 through B.',
    brief:p=>'Find an example of two views or people editing the same information. Explain how the information is stored. I want '+(p.shared?'edits to appear in both views':'edits in one copy to leave the original alone')+'. Show a test starting with 7 and editing B to 9. A should now show '+(p.shared?9:7)+'. Check whether any existing behavior depends on the old arrangement.'},
];
const report=window.LORE_EXPERIMENT;
if(report){
  films.unshift({name:'Before & after',label:'Recorded example',color:yellow,params:{},make:()=>comparison(report),
    intro:report.change,question:report.title,hint:'Predict what else changes when you try this example twice. These observations came from the supplied report.',
    watch:'Blue shows the original result. Green means something changed. Purple means it stayed the same.',
    evidence:()=>report.input+'\n'+report.rows.map(r=>r.name+'   '+r.before+' → '+r.after).join('\n'),
    brief:()=>report.change+' Reproduce this example in the project before making further edits. Input — '+report.input+'. Observations — '+report.rows.map(r=>r.name+' went from '+r.before+' to '+r.after).join(', ')+'. Which rule caused each change? Check the nearest boundary case, and show which results we should preserve.'});
}
if(model && !model.collection){
  const options=model.impacts;
  if(options.length){
    const selected=p=>options[p.target].nodes;
    const links=p=>selected(p).slice(1).map(n=>n.file+' uses '+selected(p)[n.parent].file);
    films.push({name:'The ripple effect',color:green,make:p=>ripple(options[p.target]),params:{target:0},label:model.name,
      intro:'Trace a small change from a lemonade stand to a real set of connections in '+model.name+'.',
      question:'What else might change?',hint:'Choose a file to change. Follow the waves to see where to check next. The film uses short names inferred from the files.',
      choices:options.map(o=>o.nodes[0].file),
      watch:'The picture shows a sample of files that refer to each other. A connection is a reason to check. The only way to know what changed is to try it.',
      evidence:p=>'Connections found in '+model.name+'\n'+links(p).join('\n'),
      brief:p=>'I want to change [behavior] in '+selected(p)[0].file+'. Before editing, show what it does today with one example. Lore found these possible dependencies.\n'+links(p).join('\n')+'\nVerify which ones use the behavior I care about. What might a user notice? Propose a test for the change and one for something that must stay the same. Wait for my go-ahead.'});
  }
  const targets=model.parts.slice(1);
  films.push({name:model.name,color:green,make:p=>systemFilm(model,p.target),params:{target:0},label:'Your project',
    intro:model.intro||'A map drawn from this project’s files.',question:'Where would you make a change?',
    hint:targets.length?'Pick a part. A line means one file refers to another. Labels are guesses based on file names.':'Try listing what goes in and what comes out for one real use of this project.',
    choices:targets.map(n=>n.label),watch:'A line tells you where to look. To learn what actually happens, try one example and check the result.',
    evidence:p=>targets.length?'Found in the project\n'+model.parts[0].file+' → '+targets[p.target].file:'No direct local import found.',
    brief:p=>'I want to change '+(targets[p.target]?.label||'one behavior')+' in '+model.name+'. My goal is [describe the outcome]. '+(targets.length?'Start by checking the connection from '+model.parts[0].file+' to '+targets[p.target].file+'. Verify what each part actually does. ':'')+'Explain one real example in everyday terms before making edits. Keep [other behavior] working. Show me one test of the new result and one test of what should stay the same.'});
}
if(model?.directed) {
  const plan=model.directed;
  if(model.collection)films.length=0;
  films.unshift(...plan.lessons.map((l,i)=>({
    id:'guided-'+l.id,short:l.short,name:l.title,label:(l.project||model.name)+'  /  '+plan.title,
    color:[blue,yellow,green,pink][i%4],params:{target:0},lesson:l,
    make:()=>directedFilm(l),experiment:p=>directedFilm(l,p.target),intro:l.intro,
    question:'Change one thing',hint:'Choose a case. Predict the outcome, then play it to see what happens.',
    choices:l.demo.cases.map(c=>c.label),watch:l.rule,
    evidence:()=>l.proof.map(p=>p.file+':'+p.line+'\n'+p.why).join('\n\n'),
    brief:p=>agentRequest(l,p.target)
  })));
}
// A learner can also try their own sequence. This is a live, local model,
// so the answers come from the shelf algorithm rather than the author's quiz.
function practice(l){
  const el=$('#practice');
  el.replaceChildren();
  $('#shelf').hidden=l?.demo.kind!=='recent';
  if($('#shelf').hidden)return;
  const items=[...new Set(l.demo.cases.flatMap(c=>c.values))];
  const actions=document.createElement('div'),slots=document.createElement('div'),note=document.createElement('p');
  el.append(actions,slots,note);
  let history=[];
  function update(){
    const step=simulate('recent',history).at(-1);
    slots.replaceChildren();
    for(let i=0;i<2;i++){
      const slot=document.createElement('div');
      slot.textContent=step?.shelf[i]||'—';
      if(step?.shelf[i])slot.style.color=[blue,yellow,green,pink][items.indexOf(step.shelf[i])%4];
      slots.append(slot);
    }
    note.textContent=!step?'Choose any order. The most recent goes on the left.':step.hit?
      step.value+' was already here. It gets the front spot again.':
      step.evicted?step.evicted+' leaves to make room for '+step.value+'.':step.value+' takes a free space.';
  }
  for(const item of [...items,null]){
    const b=document.createElement('button');
    b.textContent=item??'Reset';
    b.onclick=()=>{history=item?[...history,item]:[];update();
      if(history.length>2)history=simulate('recent',history).at(-1).shelf.reverse();};
    actions.append(b);
  }
  update();
}
function prediction(l) {
  const card=$('#prediction');
  card.hidden=!l;
  card.replaceChildren();
  if(!l)return;
  const q=l.quiz, title=document.createElement('h2'),question=document.createElement('p'),answer=document.createElement('p');
  title.textContent='Try a new situation';
  question.textContent=q.question;
  answer.setAttribute('role','status');
  card.append(title,question);
  q.options.forEach((text,i)=>{
    const option=document.createElement('button');
    option.textContent=text;
    option.onclick=()=>{
      const right=i===q.answer;
      option.dataset.state=right?'right':'miss';
      answer.textContent=(right?'Exactly. ':'Look again. ')+q.explain;
      if(right) {
        card.querySelectorAll('button').forEach(b=>b.disabled=true);
        const next=films[films.indexOf(active)+1];
        if(next?.lesson){
          const advance=document.createElement('button');
          advance.className='primary';
          advance.textContent='Next lesson →';
          advance.onclick=()=>select(films.indexOf(next));
          card.append(advance);
        }
      }
    };
    card.append(option);
  });
  card.append(answer);
}
let active,spec,sample,t=0,playing=false,rate=1,previous=-1,cc=true,narrate=true,last=0,recorder;
const clock=v=>Math.floor(v/60)+':'+String(Math.floor(v%60)).padStart(2,'0');
const message=msg=>$('#note').textContent=msg;
const bank=voiceBank(window.LORE_VOICE);
let audio,context,source,master,download,objectUrl,version=0;
function voiceLabel(){
  const button=$('#voice');
  $('#caption-state').hidden=!!audio;
  button.textContent=audio?(narrate?'Voice on':'Voice off'):'+ Audio';
  button.title=audio?(narrate?'Mute narration':'Unmute narration'):'Captions only. Attach your own recording.';
  if(audio)button.setAttribute('aria-pressed',String(narrate));
  else button.removeAttribute('aria-pressed');
}
function setAudio(blob){
  audio?.pause();
  source?.disconnect();
  source=null;
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  objectUrl=blob?URL.createObjectURL(blob):null;
  audio=blob?new Audio(objectUrl):null;
  if(audio){
    audio.preload='auto';
    audio.preservesPitch=true;
    audio.onerror=()=>{play(false);message('This recording could not be played. Choose a WAV or MP3 file.');};
  }
  voiceLabel();
}
function connectAudio(){
  if(!audio)return;
  if(!context){
    context=new AudioContext();
    master=context.createGain();
    master.connect(context.destination);
  }
  if(!source){
    source=context.createMediaElementSource(audio);
    source.connect(master);
  }
  master.gain.value=narrate?1:0;
  context.resume();
}
function syncAudio(){
  if(!audio)return;
  audio.currentTime=t;
  audio.playbackRate=rate;
  if(playing){
    connectAudio();
    audio.play().catch(e=>{if(e.name!=='AbortError'){play(false);message('Press play to resume the audio.');}});
  }else audio.pause();
}
function seek(time){
  t=Math.min(spec.duration,Math.max(0,time));
  syncAudio();paint();
}
function applyScore(scene,fn,score){
  spec={...scene,cues:score.cues,duration:score.duration};
  sample=time=>fn(score.visualTime(time));
  setAudio(new Blob([narrationWav(score)],{type:'audio/wav'}));
}
// Reuse course recordings in the server and static-site versions of the lab.
async function fromCourse(scene,token){
  const takes=course.lessons.flatMap(l=>l.scenes).filter(s=>s.audio?.file && s.audio.text===s.narration);
  const files=scene.cues.map(q=>takes.find(s=>s.narration===q.voice)?.audio.file);
  if(!files.length||!files.every(Boolean))return;
  const directory=query.has('static')?'data/'+project+'/audio/':'api/projects/'+project+'/audio/';
  const decoder=new OfflineAudioContext(1,1,24000);
  const clips=await Promise.all(files.map(async (file,i)=>{
    const res=await fetch(directory+encodeURIComponent(file));
    if(!res.ok)throw Error('Could not load the recording.');
    const decoded=await decoder.decodeAudioData(await res.arrayBuffer());
    return [scene.cues[i].voice,Int16Array.from(decoded.getChannelData(0),v=>Math.round(Math.max(-1,Math.min(1,v))*32767))];
  }));
  if(token===version&&!audio){
    const resume=playing;
    const at=t;
    const score=scoreFilm(scene,new Map(clips));
    if(!score)return;
    const section=score.segments.findLast(s=>s.start<=at);
    show(scene,false,false,score);
    seek(section?section.at+(at-section.start)*(section.until-section.at)/(section.end-section.start):at);
    if(resume) play(true);
  }
}
function paint(){
  drawFilm(c,spec,sample,t,cc);
  const q=cueAt(spec,t);
  if(previous!==q?.i){
    previous=q?.i;
    if(active.lesson && q && spec.title===active.lesson.title){
      const i=active.lesson.demo.cases.findIndex(c=>c.label===q.title && (!c.predict||q.voice===c.predict));
      if(i>=0 && i!==active.params.target){
        active.params.target=i;
        $('#params select').selectedIndex=i;
        refresh();
      }
    }
    $$('.chapter').forEach((b,i)=>b.setAttribute('aria-current',i===previous));
  }
  $('#seek').value=t;$('.time').textContent=clock(t)+' / '+clock(spec.duration);
}
function play(on){
  if(on&&t>=spec.duration) t=0;
  playing=on;last=performance.now();
  if(!on){
    audio?.pause();
    if(recorder?.state==='recording') recorder.stop();
  }
  if(on)syncAudio();
  $('#play').textContent=on?'Ⅱ':'▶';
  $('#play').setAttribute('aria-label',on?'Pause':'Play');
  previous=-1;paint();
}
function tick(now){
  if(playing){
    t=Math.min(spec.duration,audio&&!audio.ended?audio.currentTime:t+Math.max(0,now-last)*rate/1000);last=now;
    if(t>=spec.duration) play(false); else paint();
  }
  requestAnimationFrame(tick);
}
function show(scene,autoplay=false,custom=false,prepared=null){
  const fn=compile(scene);
  if(spec && playing) play(false);
  t=0;spec=scene;sample=fn;message('');version++;
  const score=prepared||scoreFilm(scene,bank);
  if(score)applyScore(scene,fn,score);
  else {
    setAudio(null);
    if(course&&!custom)fromCourse(scene,version).catch(e=>message(e.message));
  }
  $('h1').textContent=spec.title;
  $('#film-label').textContent=custom?'YOUR FILM':active.label.toUpperCase();
  $('#lesson p').textContent=custom?'An animation from the scene editor.':active.intro;
  $('#seek').max=spec.duration;
  $('#json').value=JSON.stringify(scene,null,2);
  $('#chapters').replaceChildren();
  for(const cue of spec.cues){
    const b=document.createElement('button'); b.className='chapter';
    for(const [tag,text] of [['time',clock(cue.at)],['b',cue.title],['span',cue.voice]]){
      const el=document.createElement(tag);el.textContent=text;b.append(el);
    }
    b.onclick=()=>{t=cue.at;play(true);}; $('#chapters').append(b);
  }
  play(autoplay);
}
function refresh(){
  $('#brief').value=active.brief(active.params);
  $('#evidence').textContent=active.evidence?.(active.params)||'';
  $('#proof').hidden=!active.evidence;
  const lesson=active.lesson;
  $('#predict').hidden=!lesson;
  if(lesson) {
    const current=lesson.demo.cases[active.params.target];
    $('#predict').textContent=current.predict||lesson.intro;
  }
}
function select(i){
  active=films[i];
  if($('#index'))$('#index').selectedIndex=i;
  practice(active.lesson);
  prediction(active.lesson);
  $('#takeaway').hidden=!!active.lesson;
  $('#proof').open=!active.lesson && !!active.evidence && active.label!=='Recorded example';
  $('#lesson-replay').hidden=!active.experiment;
  $$('nav button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  $('#try h2').textContent=active.question;
  $('#try p').textContent=active.hint;
  $('#takeaway p').textContent=active.watch;
  $('#params').replaceChildren();
  for(const [k,name,min,max,step] of active.ranges||[]){
    const row=document.createElement('label');
    row.innerHTML='<div class="row"><span></span><strong></strong></div><input type="range">';
    const input=row.querySelector('input');
    Object.assign(input,{min,max,step,value:active.params[k]});
    row.querySelector('span').textContent=name;
    input.oninput=()=>{active.params[k]=+input.value;row.querySelector('strong').textContent=input.value;refresh();};
    input.oninput();$('#params').append(row);
  }
  if(active.choices?.length){
    const sel=document.createElement('select');sel.setAttribute('aria-label',active.question);
    active.choices.forEach((v,i)=>sel.add(new Option(v,i)));
    sel.selectedIndex=active.params.target??(active.params.shared?0:1);
    sel.onchange=()=>{
      if(active.lesson && playing)play(false);
      if('target' in active.params)active.params.target=sel.selectedIndex;
      else active.params.shared=!sel.selectedIndex;
      refresh();
    };
    $('#params').append(sel);
  }
  $('#run').textContent=active.lesson?'Play this case →':report && active.label==='Recorded example'?'Play comparison →':'Run experiment →';
  refresh();tab('try');show(active.make(active.params));
  const current=$$('nav button')[i];
  const nav=$('nav');
  if(current.offsetLeft+current.offsetWidth>nav.offsetLeft+nav.scrollLeft+nav.clientWidth ||
    current.offsetLeft<nav.offsetLeft+nav.scrollLeft)nav.scrollLeft=Math.max(0,current.offsetLeft-nav.offsetLeft-12);
  document.title=active.name+' · Lore';
}
films.forEach((f,i)=>{
  const b=document.createElement('button');b.style.setProperty('--col',f.color);
  const num=document.createElement('b');num.textContent=String(i+1).padStart(2,'0');
  b.title=f.name;
  b.append(num,f.short||f.name);b.onclick=()=>select(i);$('nav').append(b);
});
function tab(name){
  for(const b of $$('.tabs button')){
    const on=b.dataset.tab===name;
    $('#'+b.dataset.tab).hidden=!on;b.setAttribute('aria-pressed',on);
  }
  message('');
}
$$('.tabs button').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
$('#run').onclick=()=>show((active.experiment||active.make)(active.params),true);
$('#lesson-replay').onclick=()=>show(active.make(active.params),true);
$('#play').onclick=canvas.onclick=()=>play(!playing);
$('#seek').oninput=e=>seek(+e.target.value);
$('#cc').onclick=()=>{$('#cc').setAttribute('aria-pressed',cc=!cc);paint();};
$('#speed').onclick=()=>{rate=rate===1?1.5:rate===1.5?.75:1;$('#speed').textContent=rate+'×';if(audio)audio.playbackRate=rate;};
$('#voice').onclick=()=>{
  if(!audio) return $('#voice-file').click();
  narrate=!narrate;voiceLabel();
  if(master)master.gain.setTargetAtTime(narrate?1:0,context.currentTime,.012);
};
$('#voice-file').onchange=e=>{
  const file=e.target.files[0];if(!file)return;
  play(false);version++;t=0;narrate=true;
  setAudio(file);paint();e.target.value='';
  audio.onloadedmetadata=()=>{
    if(audio.duration>spec.duration+.05){
      setAudio(null);message('This take is longer than the film. Extend the scene or choose a shorter recording.');
    }else message('Recording attached for this film. Save film includes the narration.');
  };
};
$('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('.film').requestFullscreen();
document.onkeydown=e=>{
  if(e.target.closest('input,textarea,select,button'))return;
  if(e.key===' '){e.preventDefault();play(!playing);}
  if(['ArrowRight','ArrowLeft'].includes(e.key))seek(t+(e.key==='ArrowLeft'?-5:5));
};
$('#copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('#brief').value);message('Copied.');}
  catch{$('#brief').select();message('The request is selected. Press ⌘C or Ctrl+C to copy it.');}
};
function save(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function edit(fn){
  try{fn(JSON.parse($('#json').value));}catch(e){message(e.message);}
}
$('#apply').onclick=()=>edit(data=>show(data.type==='comparison'?comparison(data):data,true,true));
$('#save').onclick=()=>edit(data=>{compile(data);save(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'scene.json');});
$('#restore').onclick=()=>show(active.make(active.params));
$('#load').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  if(file.size>2e6)return message('Choose a scene under 2 MB.');
  $('#json').value=await file.text();edit(data=>show(data.type==='comparison'?comparison(data):data,false,true));
};
$('#starter').onclick=()=>{
  const s=new Scene('A message');
  s.cue('Send','A message travels between two people.')
    .add('a','value',280,335,{text:'A',color:blue,r:66})
    .add('b','value',1000,335,{text:'B',color:pink,r:66})
    .connect('path','a','b',{bend:-160,dashed:true})
    .wait(1).send('a','b',3,{bend:-160,text:'Hello',color:yellow});
  show(s.finish(5),false,true);
};
$('#export').onclick=()=>{
  if(recorder?.state==='recording'){play(false);return;}
  if(!window.MediaRecorder||!canvas.captureStream)return message('Video recording requires a browser with MediaRecorder.');
  play(false);t=0;rate=1;$('#speed').textContent='1×';cc=true;$('#cc').setAttribute('aria-pressed',true);
  let stream,rec;
  const voiced=Boolean(audio&&narrate);
  const chunks=[];
  try {
    stream=canvas.captureStream(30);
    if(voiced){
      connectAudio();
      download=context.createMediaStreamDestination();
      master.connect(download);
      stream.addTrack(download.stream.getAudioTracks()[0]);
    }
    rec=new MediaRecorder(stream,{videoBitsPerSecond:6500000});
    rec.start();
  } catch {
    if(download){master.disconnect(download);download=null;}
    stream?.getTracks().forEach(track=>track.stop());
    return message('Recording could not start. Try a browser with canvas recording support.');
  }
  recorder=rec;rec.ondataavailable=e=>chunks.push(e.data);
  rec.onstop=()=>{
    if(download){master.disconnect(download);download=null;}
    stream.getTracks().forEach(track=>track.stop());
    $('#export').textContent='Save film ↓';
    save(new Blob(chunks,{type:rec.mimeType}),'film.'+(rec.mimeType.includes('mp4')?'mp4':'webm'));
    message(voiced?'Saved with narration and captions.':'Saved with captions only.');
  };
  $('#export').textContent='Stop & save';message(voiced?'Recording narration and picture. Leave this tab visible.':'Recording without narration. Leave this tab visible.');
  play(true);
};
if(model?.collection) {
  $('.subtitle').textContent='Field guide · 7 projects';
  const index=document.createElement('select');
  index.id='index';index.setAttribute('aria-label','Jump to a film');
  films.forEach((film,i)=>index.add(new Option((film.short||'Lab')+' · '+film.name,i)));
  index.onchange=()=>select(index.selectedIndex);
  $('#export').before(index);
}
const requested=query.get('film')||location.hash.slice(1);
const initialFilm={likes:likes,queue:queue,copies:copies}[requested];
select(Math.max(0,films.findIndex(f=>f.id && f.id===requested?true:requested==='ripple'?f.name==='The ripple effect':requested==='overview'?f.name===model?.name:f.make===initialFilm)));
document.fonts.ready.then(paint);
requestAnimationFrame(tick);
