import {Scene} from './motion.js';
import {white,blue,yellow,green,pink,palette} from './geometry.js';

const quiet='#8496ad', line='#314154';
const reading=s=>Math.max(3,s.split(/\s+/).length/2.6+.65);
const span=(count,i,width=880)=>640+width*(i/(count-1)-.5);

export function simulate(kind,values) {
  if(kind==='recent'){
    let shelf=[];
    return values.map(value=>{
      const hit=shelf.includes(value);
      shelf=[value,...shelf.filter(x=>x!==value)];
      const evicted=shelf.length>2?shelf.pop():null;
      return {value,shelf:[...shelf],hit,evicted};
    });
  }
  const winner=kind==='first'?values.findIndex(Boolean):kind==='last'?values.findLastIndex(Boolean):values.length-1;
  return {winner,result:values[winner]};
}

export function agentRequest(l,which=0) {
  const other=which===0?1:0;
  const show=c=>c.label+' — '+c.reason;
  return [l.change,'Please check these predictions against the current implementation before editing.',
    show(l.demo.cases[which]),show(l.demo.cases[other]),
    ...l.proof.map(p=>p.file+':'+p.line+' — '+p.why),
    l.guard,'Show me an example that would catch a mistake, and a test for the behavior we need to preserve. Wait for my approval before editing.'].join('\n\n');
}

function stations(s,l,start,values) {
  const {kind,labels}=l.demo;
  const {winner,result}=simulate(kind,values);
  const n=labels.length, w=Math.min(324,1100/n), x=i=>span(n,i,1180-w);
  const ids=labels.map((_,i)=>start+'node'+i);
  const trip=kind==='pipeline';
  const order=ids.map((_,i)=>i);
  if(kind==='last')order.reverse();
  // A persistent route. Only visited stations light up. The last observation
  // in a supplied pipeline stays covered until the courier reaches it.
  const begin=s.time;
  labels.forEach((label,i)=>{
    const id=ids[i];
    const covered=trip && i===winner;
    s.add(id,'dot',x(i),328,{r:8,color:quiet})
      .add(id+'rim','ring',x(i),328,{r:26,color:line})
      .add(id+'name','label',x(i),255,{text:label,w:w-8,size:27,color:quiet})
      .add(id+'value','label',x(i),410,{text:covered?'?':values[i]||'—',color:covered?yellow:white,w:w-6,size:34,serif:true});
    if(i) s.connect(id+'way',ids[i-1],id,{color:line});
  });
  let prev;
  for(const i of order) {
    const id=ids[i], color=i===winner?green:values[i]?blue:pink;
    if(prev) {
      s.connect(id+'arc',prev,id,{bend:-80,color:blue,z:-1})
        .send(prev,id,.85,{r:10,bend:-80,color:blue}).wait(.85);
    }
    s.to(id,{r:15,color,glow:.85},.34)
      .to(id+'rim',{color,r:39},.45)
      .to(id+'name',{color},.45)
      .to(id+'value',{color,text:values[i]||'Pass',scale:1.06},.4);
    if(i===winner)break;
    prev=id;
    s.wait(.8);
  }
  for(const i of order.slice(order.indexOf(winner)+1))
    s.to(ids[i]+'value',{text:'Skipped',opacity:.38},.5);
  s.wait(.48);
  const id=start+'result';
  s.add(id,'box',x(winner),410,{w:440,h:76,color:green,fill:'#0c2626',text:result,size:36,serif:true,opacity:0,scale:.53})
    .to(ids[winner]+'value',{opacity:0},.32)
    .to(id,{opacity:1,scale:1,x:640,y:519},.86)
    .wait(1.25);
  return s.time-begin;
}

function shelf(s,start,values) {
  const steps=simulate('recent',values), colors=[...new Set(values)];
  const color=v=>palette[colors.indexOf(v)%palette.length];
  const slots=[425,855], tiles=new Map();
  const begin=s.time;
  values.forEach((v,i)=>{
    const id=start+'request'+i;
    s.add(id,'label',span(values.length,i,940),245,{text:v,color:color(v),size:26,w:930/(values.length-1)-12,opacity:.65});
  });
  slots.forEach((x,i)=>{
    s.add(start+'slot'+i,'box',x,421,{w:350,h:115,color:line,dashed:true})
      .add(start+'caption'+i,'label',x,330,{text:i?'Waiting longest':'Just used',size:25,w:330,color:quiet});
  });
  s.wait(.3);
  steps.forEach(({value,shelf,evicted,hit},i)=>{
    const from=start+'request'+i;
    s.to(from,{opacity:1,scale:1.1},.22)
      .appear(from+'tick','dot',span(values.length,i,940),282,{color:color(value),r:5},.22);
    if(evicted){
      const id=tiles.get(evicted);
      s.to(id,{angle:.12,x:960,y:549,color:pink,scale:.65},.58)
        .fade(id,.43,.72)
        .appear(id+'out','label',709,549,{text:'Out goes',size:23,color:pink,w:188}).fade(id+'out',.35,.8);
      tiles.delete(evicted);
    }
    if(!hit){
      const id=start+'copy'+i;
      s.add(id,'box',span(values.length,i,940),262,{opacity:0,scale:.25,text:value,serif:true,size:42,w:320,h:92,color:color(value)});
      tiles.set(value,id);
    }
    const id=tiles.get(value);
    if(hit) s.to(id,{y:368,scale:.86,glow:.75},.34);
    s.to(id,{x:slots[0],y:421,scale:1,opacity:1,glow:.2},.77,hit?.34:0);
    if(shelf.length>1) {
      const old=tiles.get(shelf[1]);
      if(hit && steps[i-1].shelf[0]!==value)s.to(old,{y:478,scale:.82},.34);
      s.to(old,{x:slots[1],y:421,glow:0,scale:1},.75,.34);
    }
    s.wait(1.48).to(from,{opacity:.4,scale:1},.3);
  });
  s.wait(.35);
  return s.time-begin;
}

export function directedFilm(l,only=null) {
  const s=new Scene(l.title), {cases,kind}=l.demo;
  const recent=kind==='recent';
  const icon=l.motif || (recent?'pages':'parcel');
  const sequence=only==null?cases:[cases[only]];
  const opening=sequence[0];
  s.cue('Predict',l.intro)
    .add('question','label',640,95,{text:l.title,w:1160,size:59,serif:true})
    .add('halo','ring',640,335,{r:132,color:'#244455'})
    .add('inner','ring',640,335,{r:116,color:blue,draw:.16,angle:1.9})
    .add('emblem','emblem',640,335,{caption:icon,r:81,color:blue,glow:.26})
    .add('lead','label',640,540,{text:opening.label,color:yellow,w:1000,size:38,serif:true});
  const intro=reading(l.intro);
  s.to('inner',{angle:8.18,draw:1},intro-.55)
    .to('emblem',{scale:1.18,glow:.65},intro-.6);
  for(let i=0;i<9;i++){
    const a=i*Math.PI*2/9;
    s.add('spark'+i,'dot',640+158*Math.cos(a),335+158*Math.sin(a),{r:i%3===0?5:3,color:palette[i%5]})
      .to('spark'+i,{x:640+205*Math.cos(a),y:335+205*Math.sin(a),opacity:0},intro-.5);
  }
  s.wait(intro-.55).fade(['lead','inner','halo'],.46)
    .to('emblem',{scale:.32,y:165,x:135,glow:0},.55).wait(.55);
  const firstObject=s.data.objects.length;
  sequence.forEach(({label,values,reason,predict},j)=>{
    const start='c'+j+'-', at=s.time, before=s.data.objects.length;
    const question=recent?'Watch which item moves to the front. Which one will lose its place?':
      kind==='first'?'Start on the left. Where will the search stop?':
      kind==='last'?'Look from the right. Which answer comes first from this side?':
      'Follow the journey. What will come out at the other end?';
    s.cue(label,predict||question)
      .appear(start+'case','label',640,165,{text:label,color:yellow,size:33,w:860,serif:true})
      .add(start+'count','label',1145,165,{text:String((only??j)+1)+' / '+cases.length,size:21,color:quiet});
    if(recent)shelf(s,start,values);
    else stations(s,l,start,values);
    s.at(Math.max(s.time,at+reading(predict||question))).cue('What happened',reason).wait(reading(reason));
    if(j!==sequence.length-1) s.fade(s.data.objects.slice(before).map(o=>o.id),.42).wait(.45);
  });
  s.cue('The rule',l.rule).to('emblem',{color:green,glow:.7},.8);
  // Bring the outcomes back together so the viewer can compare them
  // without remembering what was on the screen a minute ago.
  if(sequence.length>1){
    s.fade(s.data.objects.slice(firstObject).map(o=>o.id),.42);
    s.appear('compare','label',640,165,{text:recent?'What stayed on the shelf?':'What changed?',w:950,size:37,color:yellow,serif:true});
    sequence.forEach(({label,values},i)=>{
      const y=sequence.length===3?273+121*i:321+142*i;
      const step=simulate(kind,values);
      const outcome=recent?step.at(-1).shelf.join('   ·   '):step.result;
      const key='recap'+i;
      s.appear(key+'case','label',324,y,{text:label,size:32,w:466,serif:true,color:white})
        .appear(key+'arrow','label',636,y,{text:'→',size:33,color:quiet})
        .appear(key,'box',937,y,{text:outcome,w:465,h:84,color:palette[i],size:32,serif:true})
        .wait(.48);
    });
  }
  return s.finish(Math.max(s.time+1.7,s.data.cues.at(-1).at+reading(l.rule)));
}
