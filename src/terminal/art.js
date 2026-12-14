import {createCanvas,GlobalFonts,Image,Path2D} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {Film} from '../../web/film.js';
import {compile,draw} from '../../web/motion.js';
import {stillFrame} from '../../web/scenes.js';
import {directedFilm} from '../../web/directed.js';
import {camera,colorDistance,gains} from '../../examples/effects.js';

for(const [file,name] of [['instrument-serif','Instrument Serif'],['geist-mono','Geist Mono'],['geist-sans','Geist']]){
  for(const weight of file==='instrument-serif'?[400]:[400,500]){
    GlobalFonts.registerFromPath(fileURLToPath(new URL('../../web/fonts/'+file+'-latin-'+weight+'-normal.woff2',import.meta.url)),name);
  }
}
globalThis.Path2D??=Path2D;
const mint='#78f6c3',rose='#ff789a',gold='#ffda83',cyan='#7adfff',lilac='#b69aff',white='#fcf6ee',quiet='#9caec9',night='#080e1d';
const ease=t=>t*t*(3-2*t);
const clamp=t=>Math.min(1,Math.max(0,t));
function label(c,text,x,y,size,color=white,width=1150,font='Geist',align='center'){
  c.font='400 '+size+'px "'+font+'"';
  c.textAlign=align;c.fillStyle=color;c.fillText(String(text),x,y,width);
}
function line(c,pts,color,w=2,fill=null){
  c.beginPath();for(const [i,p] of pts.entries())i?c.lineTo(...p):c.moveTo(...p);
  if(fill){c.fillStyle=fill;c.fill()}
  c.lineWidth=w;c.strokeStyle=color;c.stroke();
}
function box(c,x,y,w,h,r,fill,border){
  c.beginPath();c.roundRect(x,y,w,h,r);
  if(fill){c.fillStyle=fill;c.fill()}
  if(border){c.lineWidth=2;c.strokeStyle=border;c.stroke()}
}
function circle(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
}
function stars(c){
  for(let i=0;i<134;i++)circle(c,(i*859)%1280,(i*i*173)%650,i%7===0?2:1,i%2?'#bbd5ff9a':'#f2baff88');
}
function glow(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,'#080e1d00');c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
}
function title(c,s){label(c,s,640,79,59,white,1150,'Instrument Serif')}
function meter(c,x,y,w,value,color){
  box(c,x,y,w,8,4,'#27344a');
  if(value>0)box(c,x,y,Math.max(8,w*value),8,4,color);
  circle(c,x+w*value,y+4,9,color);
}
function cameraArt(c,slide,t){
  const {distance,zoom,subject,sky}=camera(slide.mode,t);
  c.save();box(c,58,115,1164,395,25,night);c.clip();
  c.translate(640,347);
  c.save();c.scale(sky,sky);
  const g=c.createLinearGradient(0,-260,0,100);
  g.addColorStop(0,'#111535');g.addColorStop(.55,'#472267');g.addColorStop(1,'#ff7190');
  c.fillStyle=g;c.fillRect(-750,-310,1500,500);
  for(let i=0;i<99;i++)circle(c,(i*859)%1300-650,-230+(i*i*173)%230,i%7===0?1.9:1,'#ffebff93');
  glow(c,134,-37,170,'#ff916eb0');
  const sunset=c.createLinearGradient(0,-102,0,38);
  sunset.addColorStop(0,'#ffdf96');sunset.addColorStop(1,'#ff6287');
  circle(c,134,-28,70,sunset);
  for(let i=0;i<4;i++)line(c,[[65,-19+i*15],[203,-19+i*15]],'#a44476',2+i);
  for(let i=0;i<48;i++){
    const x=i*27-650,h=20+(i*57%91);
    box(c,x,89-h,28,120,0,'#190f33');
    for(let k=0;k<5;k++)box(c,x+4,93-h+7*k,10,2,0,k%2?'#543166':'#bb6886');
  }
  c.restore();
  c.fillStyle='#0e1027';c.fillRect(-700,77,1400,130);
  for(let i=-12;i<=12;i++)line(c,[[i*52,77],[i*137,200]],'#503876');
  for(let i=0;i<5;i++)line(c,[[-640,78+i*i*5],[640,78+i*i*5]],'#513877');
  for(let i=5;i>=0;i--){
    const r=zoom/(distance+.64*i);
    // Each luminous arch is at a different, fixed depth in the scene.
    const x=485*r,y=181*r;
    line(c,[[-x,y],[-x,-y*.56],[-x*.79,-y],[x*.79,-y],[x,-y*.56],[x,y]],i%2?'#c180ff':'#68dfff',Math.max(1,5*r));
  }
  glow(c,0,-10,142*subject,'#55ffe060');
  c.scale(subject,subject);c.translate(0,-13);
  const top=[0,-87],bottom=[0,90],ring=[[-64,-5],[-16,20],[63,-7],[16,-25]];
  for(const [a,b,hi,lo] of [[0,1,'#83fff2','#276aa8'],[1,2,'#3abcca','#174474']]){
    line(c,[top,ring[a],ring[b],top],'#b4fff5',2,hi);
    line(c,[bottom,ring[a],ring[b],bottom],'#83efe0',2,lo);
  }
  line(c,[ring[0],ring[3],ring[2]],'#bcffee90');
  c.restore();
  box(c,58,115,1164,395,25,null,'#6676a5');
  label(c,'DISTANCE  '+distance.toFixed(2)+'×',238,584,24,cyan,316,'Geist Mono');
  meter(c,468,571,345,t,mint);
  label(c,'ZOOM  '+zoom.toFixed(2)+'×',1034,584,24,gold,316,'Geist Mono');
}

function keyArt(c,slide,t){
  const tolerance=t*.58;
  const color=(r,g,b)=>colorDistance(r,g,b)>tolerance||t===0?'rgb('+[r,g,b].join(',')+')':null;
  c.save();box(c,55,115,827,432,22,'#100f2c');c.clip();
  glow(c,470,280,380,'#372e80');stars(c);
  glow(c,90,745,438,'#7986ff');
  circle(c,90,745,382,'#c1ceff');circle(c,90,745,371,'#5771b5');circle(c,45,783,400,'#34488a');
  const cloth=color(0,255,0);
  if(cloth)box(c,55,115,827,432,0,cloth);
  for(let i=0;i<6;i++){
    const fill=color(0,218-(i%3)*9,0);
    if(fill)box(c,90+i*142,115,63,440,6,fill);
  }
  c.translate(482,335);c.rotate(-.23);
  glow(c,0,55,148,'#5efad855');
  line(c,[[-92,72],[-158,190],[158,190],[92,72]],'#a9fbf063',1,'#83fff32a');
  for(let j=-2;j<=2;j++)circle(c,j*36,122+Math.sin(j+t*5)*21,4,white);
  // The canopy is a hole in the hull, so the background is visible through it.
  c.save();c.scale(1,.79);
  const window=color(34,188,157);
  if(window)circle(c,0,-22,117,window);
  c.beginPath();c.arc(0,-22,117,Math.PI,Math.PI*2);c.lineWidth=14;c.strokeStyle='#ddfaff';c.stroke();
  c.restore();
  c.save();c.scale(1,.24);
  circle(c,0,116,232,'#6360aa');circle(c,0,70,234,'#e9dafa');circle(c,0,23,206,'#9185d4');c.restore();
  for(let i=-3;i<=3;i++)circle(c,i*58,53-i*i*2.3,8,i%2?gold:rose);
  c.restore();
  for(const [i,[name,rgb]] of [['Cloth',[0,255,0]],['Fold',[0,200,0]],['Glass',[34,188,157]]].entries()){
    const y=196+i*117;
    circle(c,942,y-8,13,'rgb('+rgb.join(',')+')');
    label(c,name,974,y,32,white,225,'Geist','left');
    label(c,color(...rgb)?'VISIBLE':'REMOVED',975,y+35,22,color(...rgb)?mint:rose,218,'Geist Mono','left');
  }
  meter(c,80,591,774,t,cyan);
  label(c,'RANGE  '+Math.round(tolerance*100)+'%',1060,603,24,gold,295,'Geist Mono');
}

function mixArt(c,slide,t){
  const {a,b,power}=gains(slide.mode,t);
  glow(c,275,315,295,'#0d384a');glow(c,1000,315,300,'#421c3c');
  for(const [x,color,name,gain] of [[264,cyan,'A',a],[1016,rose,'B',b]]){
    circle(c,x,293,146,'#060a15');
    for(let i=0;i<16;i++){
      c.beginPath();c.arc(x,293,65+5*i,0,Math.PI*2);
      c.strokeStyle=color+(i%3?'35':'90');c.lineWidth=1.5;c.stroke();
    }
    c.beginPath();c.arc(x,293,146,Math.PI*2*t,Math.PI*2*t+1);c.strokeStyle=color;c.lineWidth=6;c.stroke();
    circle(c,x,293,60,color);label(c,name,x,310,54,night);
    label(c,Math.round(gain*100)+'%',x,506,41,color);
    for(let i=-28;i<=28;i++){
      const h=4+gain*(32+17*Math.sin(i*.51+t*7)+18*Math.cos(i*1.3+t*9));
      box(c,x+i*6,576-h/2,3.5,h,1,color);
    }
  }
  for(let i=0;i<2;i++){
    const points=[];
    for(let j=0;j<=80;j++){
      const u=j/80;
      points.push([474+332*u,370-gains(slide.mode,u)[i?'b':'a']*192]);
    }
    line(c,points,i?rose:cyan,4);
  }
  line(c,[[474+t*332,151],[474+t*332,389]],white,1.4);
  circle(c,474+t*332,370-192*a,9,cyan);circle(c,474+t*332,370-192*b,9,rose);
  meter(c,474,403,332,t,white);
  label(c,'AVERAGE POWER',640,489,23,quiet,310,'Geist Mono');
  label(c,Math.round(power*100)+'%',640,571,69,power<.8?gold:mint);
}

function shelf(c,slide,lesson,p){
  const {step,previous,index,example}=slide;
  const colors=[cyan,gold,lilac,rose,mint],items=[...new Set(lesson.demo.cases.flatMap(item=>item.values))];
  const ink=v=>colors[items.indexOf(v)%colors.length];
  const x=i=>174+i*932/(example.values.length-1);
  example.values.forEach((v,i)=>{
    const on=i===index;
    label(c,v,x(i),184,31,on?ink(v):quiet,175);
    if(on)circle(c,x(i),213,7,ink(v));
  });
  const pos=i=>396+i*488;
  for(let i=0;i<2;i++){
    box(c,pos(i)-212,309,424,150,19,'#0d1729','#334561');
    label(c,i?'Waiting longest':'Most recent',pos(i),283,26,quiet);
  }
  function tile(v,x,y,k=1){
    box(c,x-195*k,y-59*k,390*k,118*k,15,'#101f31',ink(v));
    label(c,v,x,y+15*k,43*k,ink(v),354*k);
  }
  if(step.evicted){
    tile(step.evicted,884,384+164*p,1-p*.31);
    label(c,'Makes room',604,560,26,rose);
  }
  for(const [i,v] of [...step.shelf.entries()].reverse()){
    const old=previous.indexOf(v),from=old<0?x(index):pos(old);
    const y=old<0?216+168*p:384+(i===0?-72:69)*Math.sin(Math.PI*p);
    tile(v,from+(pos(i)-from)*p,y,old<0?.22+.78*p:1);
  }
  if(!step.evicted)label(c,step.hit?'Already here':'New arrival',640,564,32,mint);
}

function wrap(c,text,width){
  const lines=[''];
  for(const w of text.split(/\s+/)){
    if(lines.at(-1)&&c.measureText(lines.at(-1)+' '+w).width>width)lines.push('');
    lines[lines.length-1]+=(lines.at(-1)?' ':'')+w;
  }
  return lines;
}
function quizArt(c,slide,picked,p){
  c.font='400 42px Geist';
  const lines=wrap(c,slide.title,1110);
  lines.forEach((s,i)=>label(c,s,640,66+48*i,42,white,1140));
  const top=95+lines.length*48,h=(615-top)/slide.quiz.options.length;
  slide.quiz.options.forEach((o,i)=>{
    const color=picked===i?picked===slide.quiz.answer?mint:rose:quiet;
    const y=top+h*i+18*(1-p);
    box(c,100,y,1080,h-15,15,picked===i?color+'20':'#111c31',color+'aa');
    label(c,i+1,158,y+h/2+4,31,color);
    c.font='400 30px Geist';
    const lines=wrap(c,o,903);
    lines.forEach((s,j)=>label(c,s,221,y+h/2+3+(j-(lines.length-1)/2)*Math.min(32,(h-20)/lines.length),Math.min(30,(h-20)/lines.length),color,914,'Geist','left'));
  });
}

export function painter(deck){
  const canvas=createCanvas(1280,640),c=canvas.getContext('2d');
  let prior,film,frame,source;
  return ({unit,slide,picked,value},progress)=>{
    const p=ease(clamp(progress));
    c.resetTransform();c.fillStyle=night;c.fillRect(0,0,1280,640);
    if(slide.type==='effect'){
      const t=slide.from+(value-slide.from)*p;
      title(c,slide.title);
      if(unit.id==='vertigo')cameraArt(c,slide,t);
      else if(unit.id==='key')keyArt(c,slide,t);
      else mixArt(c,slide,t);
    }else if(slide.type==='quiz')quizArt(c,slide,picked,p);
    else if(slide.type==='scene'){
      const s=slide.scene;
      if(s.kind==='figure'||s.kind==='machine'){
        const svg=stillFrame(s,deck,s.dur*(.04+p*.82))
          .replace('<svg ','<svg width="1280" height="720" ')
          .replace('<defs>', '<style>text{fill:#eaf0fa;font-family:Geist;font-size:23px}</style><defs>')
          .replace('class="fig" transform=""','class="fig" transform="translate(32 80) scale(.88)"');
        const image=new Image();
        image.src=Buffer.from(svg);
        c.drawImage(image,0,-40,1280,720);
      }else{
        if(prior!==slide){
          film=new Film(createCanvas(1280,720),{width:1280,height:720});
          film.load([s],deck);
        }
        film.frame(s.dur*(.02+.80*p),{live:false});
        c.drawImage(film.canvas,0,0);
      }
    }else if(slide.type==='shelf'){
      title(c,slide.title);shelf(c,slide,unit.lesson,p);
    }else{
      if(prior!==slide){
        source=directedFilm(unit.lesson,slide.caseIndex??null);
        frame=compile(source);
      }
      const cues=source.cues;
      const time=slide.type==='cover'?(cues[1].at-.8)*p:
        slide.type==='compare'?cues.at(-1).at+p*2:
        slide.type==='predict'?cues[1].at+.45*p:
        cues[1].at+(cues[2].at-cues[1].at)*p;
      draw(c,frame,time);
    }
    prior=slide;
    return canvas;
  };
}
