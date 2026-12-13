// Reference films. The public API has no knowledge of these mechanisms.
import { Scene } from './motion.js';
import { white, blue, yellow, pink, green, purple, palette } from './geometry.js';

const faint='#465569';
function heading(s,id,text,color=white) {
  s.appear(id,'label',640,92,{text,size:63,serif:true,w:1180,color});
}
function change(s,id,text,at) {
  s.at(at).to(id,{opacity:0,y:74},.32).to(id,{text,y:110},0,.32).to(id,{opacity:1,y:92},.42,.33);
}
function flash(s,id,at) {
  s.at(at).to(id,{scale:1.23,glow:1},.22).to(id,{scale:1,glow:.16},.55,.22);
}

// Both execution orders use the same two reads, additions and writes.
// Moving a read across a write changes the outcome.
export function likes({initial=40}={}) {
  const s=new Scene('Where did the second like go?');
  const sides=[['A',252,blue,-1],['B',1028,pink,1]];
  s.cue('Two taps',initial===40?'Forty likes. Ana taps the heart. So does Ben. You’d expect forty-two, right?':'Ana taps the heart. So does Ben. What should the counter say now?');
  s.add('title','label',640,92,{text:s.data.title,serif:true,size:65,w:1150});
  s.add('total','value',640,340,{r:104,text:String(initial),size:98,serif:true,color:yellow,caption:'Likes',glow:.32,z:1});
  for(const [id,x,color,side] of sides){
    const a=side===-1?1.1:2.15;
    s.at(0).add(id,'heart',x,342,{r:62,color,opacity:.64,scale:.83,caption:id==='A'?'Ana':'Ben'});
    s.at(a).to(id,{opacity:1,scale:1.18,glow:.55},.28).to(id,{scale:1,glow:.35},.34,.28);
    for(let j=0;j<9;j++) {
      const angle=j*2*Math.PI/9,k=id+j;
      s.at(a+.28).add(k,'dot',x+Math.cos(angle)*52,342+Math.sin(angle)*52,{r:4,color})
        .to(k,{x:x+Math.cos(angle)*131,y:342+Math.sin(angle)*131,r:0},.68);
    }
  }
  s.at(3.6).appear('guess','label',640,540,{text:initial+'  +  1  +  1  =  '+(initial+2),size:54,w:560,serif:true});
  s.at(6.3).cue('One shared number','Here’s the catch. Both phones share one counter.').fade('guess');
  change(s,'title','One number. Two readers.',6.3);
  s.at(6.65).to('total',{y:237,r:75,size:70,caption:'Saved'},1);
  for(const [id,x,color,side] of sides){
    s.at(6.65).to(id,{y:478,x:x-side*42,r:36,caption:''},1);
    s.at(7.5).add(id+'slot','value',x-side*42,478,{color,r:66,opacity:0,z:1,size:60,serif:true,caption:id==='A'?'Ana’s copy':'Ben’s copy'})
      .connect(id+'wire','total',id+'slot',{bend:side*62,color,opacity:.46});
  }
  s.at(11).cue('Read',initial===40?'Each phone asks for the count. And they both hear the same answer. Forty.':'Each phone asks for the count. And they both hear the same answer.');
  change(s,'title','Read',11);
  for(const [id,x,color,side] of sides){
    const read=id==='A'?11.65:12.55;
    s.at(read).send('total',id+'slot',1.45,{text:String(initial),color,bend:side*62});
    s.at(read+1.16).fade(id,.25).to(id+'slot',{opacity:1,text:String(initial),glow:.28},.38);
  }
  s.at(17).cue('Add',initial===40?'Ana adds one. Ben adds one. Now, look closely. Where are those two forty-ones?':'Ana adds one. Ben adds one. Look closely. Which numbers actually changed?');
  change(s,'title','Add one to each copy',17);
  for(const [id,x,color,side] of sides){
    const a=id==='A'?18.1:19.3;
    s.at(a).appear(id+'plus','label',x+side*85,478,{text:'+1',color,size:46,serif:true});
    s.at(a+.65).to(id+'plus',{x:x-side*42,opacity:0},.62).to(id+'slot',{text:String(initial+1)},.1,.52);
    flash(s,id+'slot',a+1.13);
  }
  s.at(24).cue('First write','They’re on the phones. Now Ana saves hers. Watch the yellow circle.');
  change(s,'title','Save Ana’s answer',24);
  const save=(id,color,side,at,n)=>{
    s.at(at).send(id+'slot','total',1.7,{color,text:String(n),bend:-side*62,r:11})
      .to(id+'wire',{opacity:1},.25).to(id+'wire',{opacity:.32},.45,1.7)
      .to('total',{text:String(n)},.08,1.54);
    flash(s,'total',at+1.56);
  };
  save('A',blue,-1,24.9,initial+1);
  s.at(29.8).cue('Second write',initial===40?'Here comes Ben’s answer. Forty-one. He just replaced forty-one with forty-one.':'Here comes Ben’s answer. He just replaced Ana’s number with exactly the same number.');
  change(s,'title','The second write replaces the first',29.8);
  save('B',pink,1,31,initial+1);
  s.at(33.2).appear('loss','label',640,500,{text:(initial+1)+' ≠ '+(initial+2),serif:true,size:66,w:290,color:pink});
  s.at(37.2).cue('Change the order','Let’s rewind. This time, give Ana just enough time to finish.');
  change(s,'title','What if Ben waits?',37.2);
  s.at(37.2).fade('loss').to('total',{text:String(initial)},.6)
    .to('Aslot',{text:'',glow:0},.6).to('Bslot',{text:'',opacity:.36,glow:0},.6);
  s.at(39).send('total','Aslot',1.2,{text:String(initial),color:blue,bend:-62})
    .to('Aslot',{text:String(initial)},.12,1.05).to('Aslot',{text:String(initial+1)},.12,1.9);
  flash(s,'Aslot',40.9);
  save('A',blue,-1,41.6,initial+1);
  s.at(44).cue('Read again',initial===40?'Now Ben sees forty-one. Add one, and there it is. Forty-two.':'Now Ben sees Ana’s update. Add one, and both likes count.');
  change(s,'title','A later read sees the new value',44);
  s.at(44.3).to('Bslot',{opacity:1},.4).send('total','Bslot',1.35,{color:pink,bend:62,text:String(initial+1)})
    .to('Bslot',{text:String(initial+1)},.15,1.2).to('Bslot',{text:String(initial+2)},.12,2.35);
  flash(s,'Bslot',46.6);
  save('B',pink,1,47.4,initial+2);
  s.at(49.1).to('total',{color:green},.3);
  s.at(50).cue('The idea','When timing changes the answer, that’s a race condition. So have each phone say “add one.” Then let the counter do the math, one tap at a time.');
  change(s,'title','A race condition',50);
  s.at(50.8).fade(['Aslot','Bslot','Awire','Bwire']).to('total',{y:346,r:94,caption:'Saved'},1);
  for(const [id,x,color,side] of sides) {
    s.at(52).to(id,{opacity:1,x,y:346,r:46},.65);
    s.at(53.1).connect('final'+id,id,'total',{color,opacity:.42});
    s.at(side<0?54.2:55.75).send(id,'total',1.45,{text:'+1',color});
  }
  s.at(52).to('total',{opacity:0},.35).to('total',{text:String(initial),opacity:1},.5,.36).to('total',{text:String(initial+1)},.1,2.55).to('total',{text:String(initial+2)},.1,4.1);
  flash(s,'total',55.55);flash(s,'total',57.1);
  s.at(57.6).appear('end','label',640,552,{text:'Send the change instead of a replacement.',size:32,w:1040,color:green});
  return s.finish(61);
}

export function queue({arrival=.9,service=1.6}={}) {
  const s=new Scene('Why does a line form?');
  s.cue('One at a time','Nine orders. One barista. Will a line form?');
  heading(s,'question',s.data.title);
  s.add('work','ring',987,340,{r:78,color:green,draw:0,caption:'Worker'});
  s.add('limit','ring',987,340,{r:78,color:faint,z:-1});
  s.add('track','box',522,340,{w:708,h:126,color:faint,z:-2});
  s.appear('word','label',522,466,{text:'Waiting',size:25,w:350,color:white});
  let free=0;
  const times=[],n=9;
  for(let i=0;i<n;i++){
    const enter=1+i*arrival, start=Math.max(enter,free),end=start+service;
    const id='job'+i;
    const ahead=times.filter(v=>v>enter);
    const x=815-ahead.length*78;
    s.at(enter-.65).appear(id,'value',80,340,{r:30,text:String(i+1),size:26,color:palette[i%5]},.36)
      .to(id,{x},.65);
    for(const [j,depart] of ahead.entries()) {
      s.at(depart).to(id,{x:x+78*(j+1)},Math.min(.38,start-depart));
    }
    s.at(start).to(id,{x:987,scale:1.56},.34)
      .to('work',{draw:0},0).to('work',{draw:1},service,0,'linear');
    s.at(end).to(id,{opacity:0,x:1240,scale:.55},.55);
    times.push(start);free=end;
  }
  const grows=arrival<service;
  s.at(4).cue('Two clocks','Watch two clocks. How often do orders arrive? How long does each one take?');
  change(s,'question','Arrivals and departures',4);
  s.at(4.7).appear('a','label',348,209,{text:'Every '+arrival+' s',color:blue,size:30,w:290})
    .appear('b','label',987,209,{text:service+' s per job',color:green,size:30,w:310});
  s.at(8.9).cue('Two different speeds',grows?'Orders come in faster than drinks go out. That little gap adds up.':'The barista can keep up. Watch how the space between orders stays clear.');
  change(s,'question',grows?'The difference accumulates':'The worker keeps up',8.9);
  const last=1+(n-1)*arrival;
  const time=Math.max(13.4,last+.55);
  s.at(time).cue('After the last arrival',free>time+1?'Even after the last arrival, the worker still has to clear the line.':'When the last job finishes, the worker is idle.');
  change(s,'question','What happens when arrivals stop?',time);
  return s.finish(Math.max(free+2,time+5));
}

export function copies({shared=true}={}) {
  const s=new Scene('Does a second name make a copy?');
  s.cue('A name','Imagine a box holding a single number. A name is a way to find that box.');
  heading(s,'title',s.data.title);
  s.add('a','label',242,223,{text:'A',serif:true,size:78,color:blue});
  s.add('one','box',966,223,{color:yellow,text:'7',size:74,w:156,h:136,serif:true,z:1});
  s.connect('a1','a','one',{arrow:true,color:blue});
  s.at(3.9).cue('Two names',shared?'Give the same box a second name. Trace the two arrows. Where do they end?':'Now give the second name a separate box with the same number inside.');
  s.appear('b','label',242,477,{text:'B',serif:true,size:78,color:pink});
  if(!shared) s.appear('two','box',966,477,{color:yellow,text:'7',size:74,w:156,h:136,serif:true,z:1});
  else s.to('one',{y:350},1.2);
  s.at(4.6).connect('b1','b',shared?'one':'two',{arrow:true,color:pink,bend:shared?102:0});
  s.at(5).to('a1',{bend:shared?-102:0},.9);
  s.at(8.5).cue('Make a change','Use B to replace the seven with a nine. What will you get if you look through A?');
  change(s,'title','Write through B. Read through A.',8.5);
  s.at(9.5).send('b',shared?'one':'two',1.9,{color:pink,bend:shared?102:0,text:'9'});
  s.at(11.2).to(shared?'one':'two',{text:'9'},.1);
  flash(s,shared?'one':'two',11.2);
  s.at(14).cue('Look again',shared?'Nine. There was only ever one box. Two names for the same thing are called aliases.':'Seven. The boxes are independent. Changing one leaves the other alone.');
  s.send('one','a',1.8,{text:shared?'9':'7',color:blue,bend:shared?102:0});
  s.at(15.8).to('a',{text:shared?'A = 9':'A = 7',w:215},.2);
  change(s,'title',shared?'Two names, one box':'Two independent copies',16.2);
  return s.finish(21);
}

// Two clients copy a shared number, spend three seconds working, then save.
// At an exact tie the save completes first. Use the event log for the film,
// narration and tests so the outcome is computed from the learner's choice.
export function counterEvents(initial,delay){
  const events=[0,delay].flatMap((time,i)=>[
    {id:i,at:time,save:false},{id:i,at:time+3,save:true},
  ]).sort((a,b)=>a.at-b.at||Number(b.save)-Number(a.save));
  let total=initial;
  const local=[];
  for(const event of events){
    const {id,save}=event;
    if(save) total=local[id]+1;
    else local[id]=total;
    event.value=total;
  }
  return events;
}

export function timing({initial,delay}){
  const s=new Scene('Will both likes count?');
  const events=counterEvents(initial,delay);
  const lost=events.at(-1).value===initial+1;
  const result=6+delay;
  s.cue('Make a prediction','Each phone takes three seconds to save. Watch when Ben starts.');
  s.add('title','label',640,90,{text:s.data.title,size:61,serif:true,w:1100});
  s.add('total','value',640,238,{text:String(initial),color:yellow,r:78,size:78,serif:true,caption:'Saved'});
  const x=t=>272+t*103;
  const y=i=>420+116*i;
  for(let i=0;i<2;i++){
    const color=i?pink:blue;
    const start=i?delay:0;
    s.at(0).add('name'+i,'label',133,y(i),{text:i?'Ben':'Ana',size:35,color});
    s.add('line'+i,'box',x(start+1.5),y(i),{w:309,h:65,color,opacity:.42});
    s.at(start+2).to('line'+i,{opacity:1},.1).add('read'+i,'dot',x(start),y(i)+32,{r:7,color})
      .to('read'+i,{x:x(start+3)},3,0,'linear');
  }
  for(const {id,at,save,value} of events){
    const line='line'+id;
    s.at(2+at).to(line,{text:(save?'Saved ':'Read ')+value},0);
    if(save) {
      s.to('total',{text:String(value)},0);
      flash(s,'total',2+at);
    }
  }
  s.at(5).cue('Ana saves','What did Ben read?');
  s.at(result+1).cue('The result',lost?'Ben read the old number. Try waiting three seconds before he taps.':'Ben saw Ana’s update. Both likes counted. Try starting him a little earlier.');
  change(s,'title',lost?'Two taps. One extra like.':'Both likes counted.',result+1);
  s.at(result+1).to('total',{color:lost?pink:green},.5);
  return s.finish(result+7);
}
