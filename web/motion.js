// Small, data-only animation format. Builders run once, in Node or a browser.
// A frame samples properties by absolute time. Rendering never executes a script.
import { mix, unit, ramp, curve, layer, stroke, disk, trace, pulse, label, paper, white, blue } from './geometry.js';

const shapes=new Set(['emblem','value','label','dot','page','box','ring','heart','wire','packet','camera']);
const defaults={x:0,y:0,scale:1,angle:0,opacity:1,r:42,w:160,h:80,color:white,
  size:36,text:'',caption:'',draw:1,glow:0,bend:0,fill:'#0a111b',progress:0};
const finite=n=>typeof n==='number' && Number.isFinite(n);
const allowed=new Set([...Object.keys(defaults),'from','to','serif','dashed','arrow','z','number']);
function checkProps(props) {
  for(const [key,v] of Object.entries(props)){
    if(!allowed.has(key)) throw Error('Unknown property '+key);
    if(['serif','dashed','arrow'].includes(key)){
      if(typeof v!=='boolean') throw Error(key+' needs a boolean');
    } else if(['color','fill'].includes(key)){
      if(!/^#[0-9a-f]{6}$/i.test(v)) throw Error('Use a six-digit hex color for '+key);
    } else if(['text','caption','from','to'].includes(key)){
      if(typeof v!=='string' || v.length>300) throw Error('Invalid '+key);
    } else if(!finite(v) || Math.abs(v)>1e6 || (['w','h','size','r','scale'].includes(key)&&v<0)) throw Error('Invalid '+key);
  }
}

export class Scene {
  constructor(title='Untitled') {
    this.data={version:1,title,objects:[],actions:[],cues:[],duration:0};
    this.time=0;
  }
  at(seconds) {this.time=seconds;return this;}
  wait(seconds) {return this.at(this.time+seconds);}
  cue(title,voice) {
    this.data.cues.push({at:this.time,title,voice});
    return this;
  }
  add(id,kind,x,y,props={}) {
    this.data.objects.push({id,kind,at:this.time,props:{x,y,...props}});
    return this;
  }
  to(id,props,duration=.7,delay=0,ease='smooth') {
    this.data.actions.push({id,props,at:this.time+delay,duration,ease});
    return this;
  }
  // Parallel operations share the playhead. Only wait() and at() move it.
  appear(id,kind,x,y,props={},duration=.6) {
    return this.add(id,kind,x,y,{...props,opacity:0,scale:.68})
      .to(id,{opacity:props.opacity??1,scale:props.scale??1},duration);
  }
  fade(ids,duration=.5,delay=0) {
    for(const id of [ids].flat()) this.to(id,{opacity:0},duration,delay);
    return this;
  }
  connect(id,from,to,props={}) {
    return this.add(id,'wire',0,0,{from,to,z:-2,draw:0,color:blue,...props}).to(id,{draw:1});
  }
  send(from,to,duration=1,props={}) {
    const id='packet-'+this.data.objects.length;
    return this.add(id,'packet',0,0,{from,to,z:2,r:9,color:blue,...props})
      .to(id,{progress:1},duration,0,'linear');
  }
  focus(x,y,scale=1,duration=.9) {
    if(!this.data.objects.some(o=>o.id==='lens')) this.add('lens','camera',640,360);
    return this.to('lens',{x,y,scale},duration);
  }
  finish(duration=this.time) {
    const spec=structuredClone({...this.data,duration});
    compile(spec);
    return spec;
  }
}

function valueAt(keys,time) {
  for(let i=keys.length-1;i>0;i--){
    const k=keys[i];
    if(time<k.at) continue;
    const f=k.duration?unit((time-k.at)/k.duration):1;
    const p=k.ease==='linear'?f:ramp(f,0,1);
    const a=k.initial,b=k.value;
    if(finite(a)&&finite(b)) return mix(a,b,p);
    if(k.color) return '#'+[1,3,5].map(i=>Math.round(mix(parseInt(a.slice(i,i+2),16),parseInt(b.slice(i,i+2),16),p)).toString(16).padStart(2,'0')).join('');
    return p<.5?a:b;
  }
  return keys[0].value;
}

// An interrupted motion continues from the point reached, even if the author
// declared the keyframes out of order. Unrelated properties stay independent.
export function compile(spec) {
  if(spec?.version!==1 || !finite(spec.duration) || spec.duration<=0 || spec.duration>3600 ||
     !Array.isArray(spec.objects) || !Array.isArray(spec.actions) || !Array.isArray(spec.cues) ||
     spec.objects.length>1000 || spec.actions.length>12000 || spec.cues.length>500 ||
     typeof spec.title!=='string') throw Error('Invalid scene format, length or size');
  const objects=new Map();
  for(const {id,kind,at,props} of spec.objects) {
    if(typeof id!=='string'||!id||objects.has(id)||!shapes.has(kind)||!finite(at)||at<0||at>spec.duration) throw Error('Invalid object '+id);
    checkProps(props);
    objects.set(id,{id,kind,at,base:{...defaults,...props},tracks:new Map()});
  }
  for(const o of objects.values()) if(['packet','wire'].includes(o.kind)) {
    for(const key of ['from','to']) if(!objects.has(o.base[key])) throw Error(o.id+' needs a valid '+key);
  }
  for(const k of [...spec.actions].sort((a,b)=>a.at-b.at)) {
    const o=objects.get(k.id);
    if(!o||!finite(k.at)||!finite(k.duration)||k.at<o.at||k.duration<0||k.at+k.duration>spec.duration+1e-6) throw Error('Invalid action time for '+k.id);
    checkProps(k.props);
    for(const [key,value] of Object.entries(k.props)) {
      if(['from','to','z'].includes(key)) throw Error('Keep '+key+' constant');
      const track=o.tracks.get(key)||[{value:o.base[key]}];
      track.push({...k,value,initial:valueAt(track,k.at),color:key==='color'||key==='fill'});
      o.tracks.set(key,track);
    }
  }
  let prev=-1;
  for(const q of spec.cues){
    if(!finite(q.at)||q.at<0||q.at<=prev||q.at>=spec.duration||typeof q.voice!=='string'||typeof q.title!=='string') throw Error('Check chapter order and text');
    prev=q.at;
  }
  const ordered=[...objects.values()].sort((a,b)=>(a.base.z||0)-(b.base.z||0));
  return time=>{
    const state=new Map();
    for(const o of ordered) {
      if(time<o.at) continue;
      const v={id:o.id,kind:o.kind,...o.base};
      for(const [key,track] of o.tracks) v[key]=valueAt(track,time);
      state.set(o.id,v);
    }
    return state;
  };
}

function link(c,o,frame) {
  const a=frame.get(o.from), b=frame.get(o.to);
  if(!a||!b) return;
  const dx=b.x-a.x,dy=b.y-a.y,n=Math.hypot(dx,dy)||1;
  const k=o.bend/n;
  const at=t=>curve([a.x,a.y],[a.x+dx*.33-dy*k,a.y+dy*.33+dx*k],
    [a.x+dx*.67-dy*k,a.y+dy*.67+dx*k],[b.x,b.y],t);
  if(o.kind==='packet'){
    pulse(c,at,o.progress,o.color,o.r);
    if(o.text && o.progress>0 && o.progress<1){
      const [x,y]=at(o.progress);
      layer(c,Math.sin(Math.PI*o.progress)**.45,()=>label(c,o.text,x,y-25,o.size,o.color,300));
    }
    return;
  }
  if(o.dashed) c.setLineDash([7,10]);
  trace(c,at,o.color,0,unit(o.draw),2.3);
  if(o.arrow && o.draw>.64){
    c.setLineDash([]);
    const [x,y]=at(.62), [x0,y0]=at(.6);
    c.translate(x,y);c.rotate(Math.atan2(y-y0,x-x0));
    stroke(c,[[-12,-7],[0,0],[-12,7]],o.color,3);
  }
}
function paint(c,o) {
  c.translate(o.x,o.y); c.rotate(o.angle); c.scale(o.scale,o.scale);
  const r=o.r, color=o.color;
  const text=o.number==null?o.text:String(Math.round(o.number));
  if(o.glow>0) {
    const halo=c.createRadialGradient(0,0,0,0,0,r*2.75+1);
    halo.addColorStop(0,color+'80');halo.addColorStop(1,color+'00');
    layer(c,o.glow,()=>{ c.fillStyle=halo;c.fillRect(-3*r,-3*r,6*r,6*r); });
  }
  if(o.kind==='emblem'){
    c.save();c.scale(r/84,r/84);
    c.strokeStyle=color;c.lineWidth=4;c.lineCap='round';c.lineJoin='round';
    // Local vector artwork. A plan may choose an illustration by name.
    const paths=new Map([
      ['parcel','M-68 -36L0 -67L68 -36V36L0 69L-68 36Z M-68 -36L0 -4L68 -36 M0 -4V69 M-34 -51L34 -20V11'],
      ['ticket','M-76 -43H76V-16A16 16 0 0 0 76 16V43H-76V16A16 16 0 0 0 -76 -16Z M35 -41V-29M35 -15V-5M35 9V19M35 32V42 M-21 -24L-14 -7L5 -6L-9 6L-5 24L-21 14L-37 24L-33 6L-47 -6L-28 -7Z'],
      ['flower','M0 74V-5 M0 70Q-42 68 -50 32Q-10 29 0 70 M0 49Q45 49 52 15Q15 15 0 49 M0 -44C-36 -100 36 -100 0 -44C60 -80 60 -9 10 -33C70 1 10 28 0 -22C-8 35 -72 -6 -11 -32C-68 -5 -60 -84 0 -44Z'],
      ['pages','M-56 -64H29L58 -35V64H-56Z M29 -64V-35H58 M-34 -14H33M-34 7H14M-34 28H33'],
      ['folder','M-70 45V-49H-13L6 -30H64V-13M-70 45H63L79 -13H-54Z M-25 5H18'],
      ['print','M-44 -30V-64H44V-30 M-46 38H-69V-30H69V38H46 M-44 10H44V65H-44Z M-26 30H26M-26 46H12M41 -11H49'],
    ]);
    c.stroke(new Path2D(paths.get(o.caption)||paths.get('parcel')));
    c.restore();return;
  }
  if(o.kind==='page') paper(c,0,0,r,color);
  if(o.kind==='dot') disk(c,[0,0],r,color);
  if(o.kind==='heart'){
    c.save();c.scale(r/50,r/50);
    c.beginPath(); c.moveTo(0,43);
    c.bezierCurveTo(-93,-16,-31,-70,0,-31);
    c.bezierCurveTo(31,-70,93,-16,0,43); c.fillStyle=color;c.fill();c.restore();
  }
  if(o.kind==='box') {
    c.beginPath(); c.roundRect(-o.w/2,-o.h/2,o.w,o.h,14);
    c.fillStyle=o.fill;c.fill();c.lineWidth=2;c.strokeStyle=color;c.stroke();
  }
  if(o.kind==='value'||o.kind==='ring'){
    c.beginPath();c.arc(0,0,r,-Math.PI/2,Math.PI*(2*unit(o.draw)-.5));
    if(o.kind==='value'){c.fillStyle=o.fill;c.fill();}
    c.lineWidth=3;c.strokeStyle=color;c.stroke();
  }
  if(text) label(c,text,0,o.size*.32,o.size,color,o.kind==='value'?r*1.65:o.kind==='box'?o.w-16:o.w,o.serif);
  if(o.caption) label(c,o.caption,0,(o.kind==='box'?o.h/2:r)+36,24,color,320);
}

export function draw(c,sample,t){
  const state=sample(t);
  c.save();
  c.fillStyle='#070b12'; c.fillRect(0,0,1280,720);
  const cam=state.get('lens');
  if(cam){c.translate(640,360);c.scale(cam.scale,cam.scale);c.translate(-cam.x,-cam.y);}
  for(const obj of state.values()){
    if(obj.kind==='camera') continue;
    layer(c,obj.opacity,()=>['wire','packet'].includes(obj.kind)?link(c,obj,state):paint(c,obj));
  }
  c.restore();
}

export function cueAt(spec,t) {
  const i=spec.cues.findLastIndex(q=>q.at<=t);
  const q=spec.cues[i];
  if(!q) return null;
  return {...q,i,duration:(spec.cues[i+1]?.at??spec.duration)-q.at};
}

// Keep a phrase on screen long enough to read it. Prefer sentence boundaries.
export function subtitle(c,voice,progress) {
  const pages=[];
  for(const sentence of voice.split(/(?<=[.?!])\s+(?=[A-Z])/)){
    let lines=[''];
    for(const word of sentence.split(/\s+/)) {
      if((lines.at(-1)+' '+word).trim().length>48&&lines.at(-1)) {
        if(lines.length===2){pages.push(lines);lines=[''];}
        else lines.push('');
      }
      lines[lines.length-1]=(lines.at(-1)+' '+word).trim();
    }
    pages.push(lines);
  }
  const weights=pages.map(p=>p.join(' ').length+13);
  let k=unit(progress)*weights.reduce((n,x)=>n+x,0);
  const page=pages.find((p,i)=>(k-=weights[i])<=0)||pages.at(-1);
  page.forEach((line,i)=>label(c,line,640,650+(i-(page.length-1)/2)*36,28,white,1140));
}

export function drawFilm(c,spec,sample,t,captions=true) {
  c.setTransform(c.canvas.width/1280,0,0,c.canvas.height/720,0,0);
  draw(c,sample,t);
  const cue=cueAt(spec,t);
  if(captions&&cue) subtitle(c,cue.voice,(t-cue.at)/cue.duration);
}
