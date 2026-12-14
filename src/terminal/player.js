import {emitKeypressEvents} from 'node:readline';
import {spawnSync} from 'node:child_process';
import {randomInt} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {reader,makeDeck,agentBrief} from './deck.js';
import {describeModel} from '../coach/lesson.js';
import {conversation} from './conversation.js';
import {camera,colorDistance,gains} from '../../examples/effects.js';

const esc='\x1b',CSI=esc+'[',stop=esc+'\\',reset=CSI+'0m';
const at=(y,x=1)=>CSI+y+';'+x+'H';
const clear=CSI+'2J'+at(1);
const rgb=(n,s)=>CSI+'38;5;'+n+'m'+s+reset;
const mint=s=>rgb(121,s),dim=s=>rgb(246,s),snow=s=>rgb(255,s),gold=s=>rgb(222,s);
const pad=n=>String(n).padStart(2,'0');
// Repository and model text must never become terminal control sequences.
export const clean=s=>String(s??'').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
const clip=(s,w)=>s.length>w?s.slice(0,Math.max(0,w-1))+'…':s;
function wrap(text,w){
  const lines=[''];
  for(let word of clean(text).split(' ')){
    if(lines.at(-1)&&lines.at(-1).length+word.length+1>w)lines.push('');
    while(word.length>w){lines[lines.length-1]=word.slice(0,w);word=word.slice(w);lines.push('');}
    lines[lines.length-1]+=(lines.at(-1)?' ':'')+word;
  }
  return lines;
}
export function supportsImages(env=process.env){
  return !env.TMUX && !env.STY && (/^(ghostty|kitty)$/i.test(env.TERM_PROGRAM)||/^xterm-(ghostty|kitty)$/.test(env.TERM));
}

// A complete frame replaces our one placement in a synchronized update.
// Direct transport works over SSH and does not grant the terminal file access.
export function transmit(canvas,id,{row,col,width,height}){
  const data=deflateSync(canvas.data(),{level:1}).toString('base64');
  const header='a=T,f=32,o=z,s='+canvas.width+',v='+canvas.height+',c='+width+',r='+height+',i='+id+',p=1,C=1,';
  let result=at(row,col);
  for(let i=0;i<data.length;i+=4096){
    const more=i+4096<data.length?1:0;
    result+=esc+'_G'+(i?'':header)+'q=2,m='+more+';'+data.slice(i,i+4096)+stop;
  }
  return result;
}
const remove=id=>esc+'_Ga=d,d=I,i='+id+',q=2'+stop;

export function describe({unit,slide,value,picked}){
  if(slide.type==='model')return describeModel(slide).map((v,i)=>i>=value?slide.labels[i]+'   ?':v);
  if(slide.quiz)return slide.quiz.options.map((o,i)=>(picked===i?'› ':'  ')+(i+1)+'   '+o);
  if(slide.type==='effect'){
    if(unit.id==='vertigo'){
      const m=camera(slide.mode,value);
      return ['Camera distance   '+m.distance.toFixed(2)+'×     Zoom   '+m.zoom.toFixed(2)+'×',
        'Diamond size   '+m.subject.toFixed(2)+'×     Skyline size   '+m.sky.toFixed(2)+'×'];
    }
    if(unit.id==='key')return ['Range   '+Math.round(value*58)+'%',...[[0,255,0],[0,200,0],[34,188,157]].map((v,i)=>
      ['Cloth','Dark fold','Glass'][i]+'   '+(!value||colorDistance(...v)>value*.58?'Visible':'Removed'))];
    const mix=gains(slide.mode,value);
    return [['Track A',mix.a],['Track B',mix.b],['Average power',mix.power]].map(([s,n])=>s+'   '+Math.round(100*n)+'%');
  }
  if(slide.step)return ['Request   '+slide.step.value,'Shelf   '+slide.step.shelf.join('  ·  ')];
  if(slide.example){
    const {kind,labels}=unit.lesson.demo;
    const values=slide.example.values;
    if(kind==='recent')return [values.join('  →  ')];
    return labels.map((l,i)=>l+'   '+(kind==='pipeline'&&!slide.result&&i===labels.length-1?'?':values[i]||'—'))
      .concat(slide.result?['Result   '+slide.result.result]:[]);
  }
  if(slide.type==='compare')return unit.lesson.demo.cases.map(c=>c.label+'   '+c.reason);
  if(slide.scene?.kind==='terminal')return slide.scene.data.steps.map(s=>s.label+'   '+s.cmd);
  return [];
}

function panelLines(r,w){
  const {unit,slide}=r.current(),{state,deck}=r;
  if(state.panel==='a'){
    const lines=agentBrief(unit,slide).split('\n').flatMap(t=>{
      // Show short, readable references in the terminal. Copy preserves
      // the full revision-pinned URL for the coding agent.
      const ref=t.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([a-f0-9]{40})\/(.+)$/);
      return wrap(ref?ref[1]+' · '+ref[2].slice(0,8)+'   '+ref[3]:t,w);
    });
    return ['Ask your coding agent',lines];
  }
  if(state.panel==='t')return ['Transcript',unit.slides.flatMap((s,i)=>[pad(i+1)+'    '+s.title,...wrap(s.caption,w),''])];
  if(state.panel==='?')return ['Keyboard',[
    '→  Space  Enter     Next slide','←                  Previous slide','↑  ↓               Change lesson',
    ...(deck.live?['/                  Ask about this slide or pick a suggestion','S   F   E           Simpler, first principles, edge case','B                  Back to the question you branched from','[  ]               Hide or reveal one step','Esc                Cancel a pending request','Ctrl-U   Ctrl-R     Clear draft, recall previous question']:['D                  Jump to cinema experiments']),
    'R                  Replay this animation','[  ]   or   −  +   Adjust an experiment',
    '1–9                Choose a quiz answer','M                  Lesson menu','T                  Full captions',
    'A                  Source references and agent request','C                  Copy from the agent panel',
    'G                  Switch graphics and text','Esc                Close a panel','Q                  Quit']];
  return ['Lessons',deck.lessons.map((l,i)=>pad(i+1)+'   '+(l.project?l.project+'   ·   ':'')+l.title)];
}

export function layout(r,cols,rows,graphics,ratio=.5) {
  const w=Math.max(12,cols-6),{unit,slide,caption,picked}=r.current();
  const {deck,state}=r;
  if(cols<36||rows<12)return {text:at(1)+'Resize to 36 × 12 or larger.'+at(2)+'Q  Quit'};
  const header=pad(state.unit+1)+'/'+pad(deck.lessons.length)+'   '+clean(unit.project||deck.name);
  const progress=pad(state.index+1)+' / '+pad(unit.slides.length);
  let text=at(1,3)+mint('▰ LORE')+'   '+snow(clip(header,w-21))+at(1,cols-progress.length-2)+mint(progress);
  text+=at(2,3)+dim('─'.repeat(cols-4));
  if(state.panel){
    const [heading,lines]=panelLines(r,w-4);
    const n=rows-8,menu=state.panel==='m';
    state.offset=Math.max(0,Math.min(menu?state.cursor-Math.floor(n/2):state.offset,lines.length-n));
    text+=at(4,4)+mint(heading);
    lines.slice(state.offset,state.offset+n).forEach((l,i)=>{
      const on=menu&&state.cursor===state.offset+i;
      text+=at(i+6,4)+(on?mint('› '+clip(clean(l),w-3)):snow('  '+clip(clean(l),w-3)));
    });
    const footer=state.notice||(menu?'↑ ↓  Select     Enter  Open     Esc  Back':state.panel==='a'?'C  Copy    ↑ ↓  Scroll    Esc  Back':'↑ ↓  Scroll    Esc  Back');
    return {text:text+at(rows,3)+gold(clip(footer,w))};
  }
  if(state.draft!=null){
    const tips=unit.next.flatMap((s,i)=>wrap((i+1)+'   '+s,w));
    const draft=wrap('› '+state.draft+'▏',w).slice(-Math.max(1,Math.floor(rows/5)));
    const top=rows-4-draft.length;
    text+=at(4,4)+mint('Ask '+unit.turn.agent)+snow(clip('  /  '+clean(slide.title),w-17));
    const lines=[...tips,'',...wrap(caption,w),'','Write your own question or start from a suggestion.'];
    lines.slice(0,Math.max(0,top-7)).forEach((l,i)=>{text+=at(6+i,4)+snow(clip(clean(l),w))});
    text+=at(top-1,4)+gold(clip('Tab  Scope  ·  '+state.askScope,w));
    draft.forEach((l,i)=>{text+=at(top+i,4)+mint(l)});
    const note=state.arrived?'New lesson arrived · Esc to read it':'Sends this slide and scoped excerpts to a fresh '+unit.turn.agent+' CLI turn.';
    return {text:text+at(rows-3,4)+dim(clip(note,w))+at(rows-1,4)+gold(clip('Enter  Send    1–3  Suggestion    Ctrl-U  Clear    Ctrl-R  Recall    Esc  Back',w))};
  }
  const effect=slide.type==='effect';
  const hint=slide.quiz?'1–'+slide.quiz.options.length+'  Answer':effect?'[ ]  Adjust':'R  Replay';
  const keys=deck.live?(cols>=94?'← → Step   / Ask   S Simpler   F Basics   E Edge case   B Back   M Menu   A Sources   ? Keys   Q Quit':
    cols>=65?'← → Step   / Ask   S Simpler   B Back   M Menu   ? Keys   Q Quit':'← →   / Ask   S Easy   B Back   ?   Q'):cols<60?'← →  Step  M Menu  ? Keys  Q Quit':cols>=82?'← →  Step     ↑ ↓  Lesson     M  Menu     '+hint+'     A  Agent     ?  Keys     Q  Quit':
    '← →  Step   M  Menu   '+hint+'   ?  Keys   Q  Quit';
  text+=at(rows,3)+dim(clip(keys,cols-4));
  if(deck.live){
    const status=state.waiting?state.waiting+'  ·  '+state.elapsed+'s  ·  Esc cancels':state.feedback||
      (slide.quiz?'1–'+slide.quiz.options.length+'  Predict   ·   /  Ask about your answer':'[ ]  Reveal steps    R  Replay    /  '+unit.next[0]);
    text+=at(rows-1,3)+gold(clip(clean(status),cols-4));
  }
  const question=slide.quiz;
  const tag=clip(clean(slide.stage).toUpperCase(),Math.floor(w*.5));
  text+=at(3,3)+gold(tag)+'   '+snow(clip(clean(unit.title),w-tag.length-2));
  const cap=wrap(caption,w);
  const capCount=Math.min(cap.length,Math.max(3,Math.floor(rows/3)));
  const body=rows-6-capCount;
  const capY=rows-1-capCount;
  cap.slice(0,capCount).forEach((s,i)=>{
    const more=i===capCount-1&&cap.length>capCount;
    text+=at(capY+i,4)+(picked!=null&&picked===question.answer?mint:snow)(more?clip(s,w-12)+'   [T] more':s);
  });
  const width=Math.min(cols-4,Math.floor(body*2/ratio));
  const height=Math.min(body,Math.max(1,Math.round(width*ratio/2)));
  if(!graphics||height<6){
    const lines=[...wrap(slide.title,w),'',...describe(r.current()).flatMap(s=>wrap(s,w))];
    lines.slice(0,body).forEach((s,i)=>{text+=at(5+i,4)+(i?mint:snow)(s);});
    return {text};
  }
  return {text,frame:{row:4+Math.floor((body-height)/2),col:1+Math.floor((cols-width)/2),width,height}};
}

function copy(text){
  const [command,args]=process.platform==='darwin'?['pbcopy',[]]:process.platform==='win32'?['clip.exe',[]]:
    process.env.WAYLAND_DISPLAY?['wl-copy',[]]:['xclip',['-selection','clipboard']];
  if(process.env.SSH_CONNECTION)return 'Select the text to copy over SSH';
  return spawnSync(command,args,{input:text,stdio:['pipe','ignore','ignore'],timeout:1500}).status===0?'Copied to clipboard':'Select the text to copy';
}

export async function slides(root,options={}){
  const deck=options.deck||makeDeck(root,options),r=reader(deck),{state}=r;
  const input=process.stdin,out=process.stdout;
  if(!input.isTTY||!out.isTTY){
    for(const u of deck.lessons){
      if(options.lesson&&u!==deck.lessons[deck.start])continue;
      console.log(clean(u.title));
      for(const s of u.slides){
        console.log('  '+clean(s.stage)+' · '+clean(s.caption));
        if(deck.live)console.log('  '+clean(s.title)+'   '+clean(describe({unit:u,slide:s}).join('  →  ')));
      }
    }
    return;
  }
  let render;
  try {if(!options.text){const {painter}=await import('./art.js');render=painter(deck);}}
  catch(e){if(options.graphics)throw e;}
  let graphics=!!render&&!options.text&&(options.graphics||supportsImages());
  const id=randomInt(1,0x7fffffff);
  const raw=!!input.isRaw;
  const start=CSI+'?1049h'+CSI+'?25l'+CSI+'?7l';
  const finish=CSI+'?2026l'+reset+CSI+'?7h'+CSI+'?25h'+CSI+'?1049l';
  emitKeypressEvents(input);
  input.setRawMode(true);input.resume();out.write(start);
  return new Promise((resolve,reject)=>{
    let stopped=false,timer,busy=false,dirty=true,again=false,started=performance.now(),duration=0,displayed=false;
    let chat;
    function close(error){
      if(stopped)return;
      stopped=true;clearTimeout(timer);chat?.close();
      out.off('resize',resize);out.off('drain',drain);
      input.off('keypress',keypress);input.off('end',quit);
      for(const s of ['SIGTERM','SIGHUP','SIGINT'])process.off(s,quit);
      process.off('exit',restore);
      restore();
      if(error)reject(error);else resolve();
    }
    function restore(){
      out.write((displayed?remove(id):'')+finish);
      input.setRawMode(raw);input.pause();
    }
    function quit(){close();}
    function drain(){busy=false;if(dirty)tick();else if(again)timer=setTimeout(tick,16);}
    function tick(){
      if(stopped||busy)return;
      try{
        const progress=duration?Math.min(1,(performance.now()-started)/duration):1;
        const {text,frame}=layout(r,out.columns||80,out.rows||24,graphics);
        let data=CSI+'?2026h';
        if(dirty){
          if(displayed&&!frame)data+=remove(id);
          data+=clear+text;
        }
        displayed=!!frame;
        if(frame)data+=transmit(render(r.current(),progress),id,frame);
        dirty=false;
        again=!!frame&&progress<1;
        const ready=out.write(data+CSI+'?2026l');
        if(!ready){busy=true;out.once('drain',drain);}
        else if(again)timer=setTimeout(tick,16);
      }catch(e){close(e);}
    }
    function refresh(animate){
      clearTimeout(timer);
      dirty=true;
      const {slide}=r.current();
      duration=animate&&!state.panel&&!options.still?
        slide.type==='model'?1450:slide.type==='effect'?2100:slide.type==='scene'?1700:slide.type==='result'?1900:slide.type==='shelf'?760:880:0;
      started=performance.now();
      tick();
    }
    function resize(){refresh(false);}
    function keypress(str,key={}){
      const k=key.ctrl&&key.name==='c'?'ctrl-c':key.name==='return'?'enter':key.name||str;
      if(chat?.key(k,str,key)){refresh(false);return;}
      if(k==='g'&&render){graphics=!graphics;refresh(false);return;}
      const before=r.current().slide;
      const action=r.key(k);
      if(action==='quit')return quit();
      if(action==='copy'){
        const {unit,slide}=r.current();
        state.notice=copy(agentBrief(unit,slide));
      }
      if(chat&&(before!==r.current().slide||/^[1-9]$/.test(k)))chat.remember();
      refresh(before!==r.current().slide||action==='replay');
    }
    input.on('keypress',keypress);input.once('end',quit);
    out.on('resize',resize);
    for(const s of ['SIGTERM','SIGHUP','SIGINT'])process.once(s,quit);
    process.once('exit',restore);
    try{
      if(deck.live)chat=conversation(root,r,refresh);
      refresh(true);
    }catch(e){close(e)}
  });
}
