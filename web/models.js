import { Scene } from './motion.js';
import { white, blue, yellow, pink, green, purple, palette } from './geometry.js';

const title=(s,text)=>s.add('title','label',640,89,{text,serif:true,size:62,w:1150});
function retitle(s,t,text) {
  s.at(t).fade('title',.3).to('title',{text},0,.3).to('title',{opacity:1},.38,.32);
}
function highlight(s,id,t) {
  s.at(t).to(id,{glow:.94,scale:1.13},.36).to(id,{glow:.22,scale:1},.68,.38);
}

// The same pages move from a pile to a map. Edges here mean imports, never
// temporal ordering. The viewer can choose a different dependency to inspect.
export function systemFilm(model,selection=0) {
  const {name,parts,files,intro,focus}=model;
  const children=parts.slice(1);
  const n=children.length;
  const target=children[selection]||children[0];
  const s=new Scene(focus?'Inside '+focus:'How does '+name+' fit together?');
  title(s,s.data.title);
  s.cue('The whole',focus?'Let’s look inside one part of this project.':intro||'What do you see when you open an unfamiliar project?');
  const count=Math.min(45,Math.max(1,files));
  for(let j=0;j<count;j++) {
    const a=2.4*j, r=41*Math.sqrt(j);
    const x=640+1.45*r*Math.cos(a),y=344+.69*r*Math.sin(a);
    s.at(0).add('p'+j,'page',640+(j-count/2)*4,334-j*.65,{angle:(j-count/2)*.025,color:palette[j%5],r:63,z:-1})
      .to('p'+j,{x,y,r:25,angle:.15*Math.sin(j)},2.3,.35+j*.028);
  }
  s.at(3.2).appear('count','label',640,570,{text:files+' source file'+(files===1?'':'s'),size:29,w:580,color:yellow});
  s.at(5.6).cue('One job','A file is a page of instructions. A program can use instructions from other pages, much as a recipe can send you to a separate recipe for the sauce.');
  retitle(s,5.6,'A program is made of instructions');
  for(let j=0;j<count;j++) {
    s.at(6.5+j*.016).to('p'+j,{x:290,y:341,r:60,angle:0,opacity:j===0?1:0},1.6);
  }
  s.at(6.6).fade('count');
  s.at(8.4).appear('recipe','label',290,478,{text:'Recipe',size:34,w:350,color:blue});
  s.at(9.2).appear('sauce','page',983,341,{r:60,color:yellow});
  s.at(9.6).appear('sauceText','label',983,478,{text:'Sauce',size:34,w:350,color:yellow})
    .connect('ref','p0','sauce',{color:yellow,arrow:true,dashed:true,bend:-100,z:-3});
  s.at(10.6).send('p0','sauce',2,{color:yellow,bend:-100});
  if(!target){
    s.at(14).cue('The evidence','We could not confirm a connection like this in the part we scanned. Start with one example of what you give the program and what you get back.');
    retitle(s,14,'Try one example');
    s.at(14.8).fade(['ref','sauce','sauceText','recipe','p0']);
    s.at(15.6).appear('input','value',300,338,{text:'In',color:blue,r:69,caption:'What you give it'})
      .appear('output','value',980,338,{text:'Out',color:green,r:69,caption:'What you get'})
      .connect('io','input','output',{color:green,arrow:true}).send('input','output',3,{color:green});
    return s.finish(23);
  }
  s.at(14).cue('A real connection','Here is an example from '+name+'. The part labeled '+parts[0].label+' refers to '+target.label+'. That link is called an import.');
  retitle(s,14,'Which parts use each other?');
  s.at(14.3).fade(['ref','sauce','sauceText','recipe','p0']);
  s.at(15).appear('start','value',290,341,{r:86,color:blue,text:parts[0].label,size:30,glow:.2});
  const others=children.filter(item=>item!==target);
  [target,...others].forEach((item,i)=>{
    const t=i===0?15.35:21+i*.65;
    const y=n===1?341:n===2?[255,444][i]:[341,176,506][i];
    const color=i===0?yellow:i===1?green:purple;
    s.at(t).appear('part'+i,'box',953,i===0?341:y,{text:item.label,size:31,color,w:320,h:93})
      .connect('use'+i,'start','part'+i,{color,arrow:true,z:-3,bend:i===1?-75:i===2?75:0});
    if(i===0&&n===2) s.at(21.35).to('part0',{y},.85);
  });
  s.at(16.5).send('start','part0',2.2,{color:yellow});
  highlight(s,'part0',18.5);
  s.at(21).cue('The boundary',n>1?'There are other links, too. Each line says that one part refers to another. It doesn’t tell us which one runs first.':'The arrow tells us which part uses the other. It doesn’t tell us when or how often that happens.');
  retitle(s,21,'A connection is a clue');
  s.at(28.5).cue('A small change','Suppose you want to change '+target.label+'. Where would you check for surprises? Follow the link backwards to the part that uses it.');
  retitle(s,28.5,'What else could change?');
  for(let i=1;i<n;i++) s.at(29).to('use'+i,{opacity:.18}).to('part'+i,{opacity:.3});
  s.at(29.5).to('part0',{color:pink}).to('use0',{color:pink,arrow:false,dashed:true});
  highlight(s,'part0',30);
  s.at(32.3).send('part0','start',2.5,{color:pink,r:12});
  highlight(s,'start',34.6);
  s.at(36).cue('Ask your agent','Ask your coding agent to show you one example before and after. Then check that the part using the result still gets what it needs.');
  retitle(s,36,'What should stay the same?');
  s.at(37).to('use0',{color:green}).to('part0',{color:green})
    .appear('verify','label',520,533,{text:'Check the result at both ends',color:green,w:740,size:31});
  s.at(38).send('part0','start',2.7,{color:green,r:12});
  return s.finish(44);
}

export function handoffs(steps){
  const s=new Scene('How a task travels');
  title(s,'One possible path');
  const spacing=940/Math.max(1,steps.length-1);
  const end=steps.length*7;
  steps.forEach((step,i)=>{
    const t=i*7,x=170+spacing*i;
    s.at(t).cue(step.name,step.explanation);
    if(i) retitle(s,t,'Step '+(i+1)+' of '+steps.length+'   ·   '+step.name);
    s.at(t+.2).appear('step'+i,'value',x,321,{r:70,text:String(i+1),color:palette[i%5],size:61,serif:true});
    s.appear('name'+i,'label',x,444,{w:spacing-18,size:26,color:palette[i%5],text:step.name});
    if(i) s.connect('edge'+i,'step'+(i-1),'step'+i,{color:palette[i%5],arrow:true});
    if(i) s.at(t+.85).send('step'+(i-1),'step'+i,1.5,{color:palette[i%5]});
    highlight(s,'step'+i,t+2.25);
    s.at(t+2.6).appear('why'+i,'label',640,537,{text:step.concept,color:palette[i%5],w:900,size:34});
    s.at(t+6.4).fade('why'+i);
  });
  return s.finish(end);
}

export function modelFilm(model){
  if(model.type==='ripple') return ripple(model);
  return model.type==='path'?handoffs(model.steps):systemFilm(model);
}

// Illustrate one operation using small numbers, independent of the actual
// application data. The related excerpt is kept outside the animation.
export function operation({step}) {
  const s=new Scene(step.concept);
  title(s,step.concept);
  if(step.example==='repeat'){
    for(let i=0;i<5;i++){
      const x=240+i*200;
      s.at(0).add('item'+i,'value',x,332,{r:56,text:String(i+1),size:45,serif:true,color:blue});
      s.at(1+i).to('item'+i,{y:280,color:green},.46).to('item'+i,{y:332},.37,.46);
      s.at(1.6+i).appear('done'+i,'label',x,460,{text:'✓',size:38,color:green});
    }
    s.at(.5).add('lensmark','ring',240,332,{r:74,color:yellow});
    for(let i=1;i<5;i++) s.at(i+.48).to('lensmark',{x:240+i*200},.52);
    s.at(6).fade('lensmark');
  } else if(step.example==='decision'){
    s.add('input','value',200,335,{r:65,color:blue,text:'?',size:66})
      .add('yes','box',1010,200,{text:'Yes',color:green})
      .add('no','box',1010,470,{text:'No',color:pink})
      .connect('top','input','yes',{bend:-94,arrow:true,color:green})
      .connect('bottom','input','no',{bend:94,arrow:true,color:pink});
    s.at(1).send('input','yes',2,{bend:-94,color:green});
    highlight(s,'yes',3);
    s.at(4).send('input','no',2,{bend:94,color:pink});
    highlight(s,'no',6);
  } else {
    s.add('in','value',210,335,{r:70,color:blue,text:'In',size:48,serif:true})
      .add('out','value',1070,335,{r:70,color:green,text:'Out',size:48,serif:true})
      .appear('middle','box',640,335,{text:step.name,color:yellow,w:310,h:120})
      .connect('first','in','middle',{color:blue}).connect('second','middle','out',{color:green});
    s.at(.9).send('in','middle',2,{color:blue});
    highlight(s,'middle',2.85);
    s.at(4).send('middle','out',2,{color:green});
    highlight(s,'out',6);
  }
  return s.finish(8);
}

// The same pattern appears twice. A price affects a bill through a subtotal.
// Then the three columns become actual files in a project, read in reverse
// import order. The pulses mark places to check, never observed calls.
export function ripple({nodes}) {
  const s=new Scene('Who might notice one small change?');
  title(s,s.data.title);
  s.cue('One price','Three lemonades. Two dollars each. Six dollars on the receipt.');
  const xs=[200,640,1080];
  ['Price','Three drinks','Receipt'].forEach((caption,i)=>{
    s.add('bill'+i,'value',xs[i],330,{r:83,text:i?'$6':'$2',size:70,serif:true,color:palette[i],caption});
    if(i) s.at(0).connect('sum'+i,'bill'+(i-1),'bill'+i,{arrow:true,color:palette[i]});
  });
  s.at(5).cue('A ripple','Tomorrow, a drink costs a dollar more. How does your receipt know? It only sees the total.');
  retitle(s,5,'A change can travel');
  for(let i=0;i<3;i++){
    const at=6.1+i*2.1;
    if(i) s.at(at-1.7).send('bill'+(i-1),'bill'+i,1.7,{text:i===1?'× 3':'$9',color:yellow});
    s.at(at).to('bill'+i,{text:i?'$9':'$3'},.18);
    highlight(s,'bill'+i,at);
  }
  s.at(11).appear('answer','label',640,538,{text:'The receipt uses the new total.',size:33,w:900,color:green});
  const root=nodes[0],indirect=nodes.find(n=>n.depth===2);
  s.at(13).cue('Your project','Now imagine changing the part in pink. Who might notice?')
    .fade(['bill0','bill1','bill2','sum1','sum2','answer']);
  retitle(s,13,'Suppose we change '+root.label+'…');
  const xs2=indirect?xs:[370,910];
  const cols=['Change','Check first','Check next'];
  for(const [d,x] of xs2.entries()){
    const group=nodes.filter(n=>n.depth===d);
    const color=[pink,yellow,blue][d];
    s.at(14+d*.48).appear('column'+d,'label',x,168,{text:cols[d],size:23,color,w:300});
    for(const [j,n] of group.entries()){
      const id='n'+nodes.indexOf(n), y=366+(j-(group.length-1)*.5)*132;
      s.at(14+d*.48+j*.18).appear(id,'box',x,y,{text:n.label,color,w:300,h:83,size:30,opacity:d?.42:1});
      if(d){
        const from='n'+n.parent;
        s.connect('wire'+id,from,id,{color,dashed:true,opacity:.45});
        const at=(d===1?20:27)+j*.65;
        s.at(at).send(from,id,1.7,{color,r:11}).to('wire'+id,{opacity:1,dashed:false},.6);
        s.at(at+1.52).to(id,{opacity:1},.25);
        highlight(s,id,at+1.7);
      }
    }
  }
  s.at(19).cue('A direct link','Start with the yellow boxes. Each one uses the part we changed. What does it expect back?');
  retitle(s,19,'Who uses it directly?');
  s.at(26).cue('One step further',indirect?
    'Follow the lines one step further. Even a part that never sees the original change could feel it here.':
    'A change inside a part can leave the result exactly the same. Then the parts that use it might never notice.');
  retitle(s,26,indirect?'Who uses their results?':'What if the result stays the same?');
  s.at(33).cue('A test','Those lines are clues. Ask your agent to try the same example before and after the edit. What should stay the same?');
  retitle(s,33,'What should stay the same?');
  s.at(34).appear('test','label',640,595,{text:'One example   ·   Before and after',color:green,size:29,w:900});
  return s.finish(42);
}

// Turn a pair of observations into a film. Values are supplied by the person
// or agent that ran the example. Lore never evaluates project code here.
export function comparison(report) {
  const {title:question,input,change,rows,conclusion}=report;
  const valid=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n;
  if(report.type!=='comparison'||!valid(question,90)||!valid(input,50)||!valid(change,120)||
     !valid(conclusion,180)||!Array.isArray(rows)||!rows.length||rows.length>4||
     !rows.every(r=>r&&[r.name,r.before,r.after].every(v=>valid(v,32)))) {
    throw Error('A comparison needs a title, input, change, conclusion and 1 to 4 short observations.');
  }
  const s=new Scene(question);
  title(s,question);
  s.cue('One example',input+'. '+change);
  s.add('input','value',640,333,{text:input,w:600,size:43,r:155,serif:true,color:yellow,glow:.34});
  s.at(2.2).to('input',{r:80,x:200,y:350,size:27},1.1);
  for(const [i,label] of ['Before','After'].entries()){
    const x=565+448*i,color=i?green:blue;
    s.at(3+i*.4).appear('side'+i,'label',x,169,{text:label,color,size:30,w:350});
  }
  rows.forEach(({name,before,after},i)=>{
    const time=7+i*6, y=232+i*96;
    const different=before!==after;
    s.at(time).cue(name,different?name+' went from '+before+' to '+after+'.':name+' stayed the same. Both times it was '+before+'.');
    retitle(s,time,name);
    if(i===0)s.to('input',{y:232,r:69,size:23},.6);
    else s.to('input',{y},.6);
    s.appear('before'+i,'box',565,y,{w:340,h:70,text:before,color:blue,size:32});
    s.send('input','before'+i,1.2,{color:blue});
    s.at(time+2.1).connect('link'+i,'before'+i,'after'+i,{color:different?green:purple,arrow:true})
      .appear('after'+i,'box',1013,y,{w:340,h:70,text:after,color:different?green:purple,size:32});
    s.at(time+2.5).send('before'+i,'after'+i,1.3,{color:green});
    highlight(s,'after'+i,time+3.8);
  });
  const end=7+6*rows.length;
  s.at(end).cue('Look again',conclusion).fade('input');
  retitle(s,end,'What changed?');
  rows.forEach(({name,before,after},i)=>{
    s.at(end+.55).appear('name'+i,'label',200,232+i*96,{w:300,text:name,color:before===after?purple:white,size:30});
  });
  return s.finish(end+Math.max(8,conclusion.length/14));
}
