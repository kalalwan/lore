// One clock and composition for live playback, seeking and MP4 export.
// All geometry is in 1280 × 720 design units.
import { compile, draw } from './motion.js';
import { directedFilm } from './directed.js';
import { modelFilm, operation } from './models.js';
import { likes, copies, queue } from './examples.js';
import { makeScene, STAGE, wrap } from './scenes.js';
import { Raster } from './gl/raster.js';

const ink = '#f1f6f4', dim = '#9caaa9', lime = '#c0f880', mint = '#74ebcf';
const mono = '"Geist Mono", monospace', sans = 'Geist, sans-serif';
const num = n => String(n).padStart(2, '0');
const clamp = x => Math.min(1, Math.max(0, x));
const ease = x => 1 - (1 - clamp(x)) ** 3;
function path(c, pts, color, weight = 1, fill = null) {
  c.beginPath();
  pts.forEach(([x,y],i) => i ? c.lineTo(x,y) : c.moveTo(x,y));
  if (fill) { c.fillStyle = fill; c.fill(); }
  c.strokeStyle = color;
  c.lineWidth = weight;
  c.stroke();
}
function box(c,x,y,w,h,r,bg,border) {
  c.beginPath(); c.roundRect(x,y,w,h,r);
  c.fillStyle = bg; c.fill();
  if (border) { c.lineWidth = 1.5; c.strokeStyle = border; c.stroke(); }
}
function dot(c,x,y,r,color) {
  c.fillStyle = color;
  c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill();
}
function text(c,str,x,y,size,color=ink,width=1150,font=sans,weight=500) {
  c.font = weight + ' ' + size + 'px ' + font;
  c.fillStyle = color;
  c.fillText(str,x,y,width);
}
function glow(c,x,y,r,color) {
  const g = c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color); g.addColorStop(1,'transparent');
  c.fillStyle = g; c.fillRect(x-r,y-r,r*2,r*2);
}

// A stack of etched circuit boards. Each trace carries its own pulse.
export function circuit(c,t=0,accent=lime) {
  c.save();
  glow(c,0,30,380,accent+'36');
  const iso = (x,y,z=0) => [x-y,(x+y)*.49-z];
  for (let i=-22;i<=22;i++) {
    for (let j=-22;j<=22;j++) dot(c,...iso(i*20,j*20,-90),1.25,'#9acfa842');
  }
  for (let k=0;k<4;k++) {
    c.save(); c.scale(k%2?-1:1,k<2?1:-1);
    for (let i=0;i<8;i++) {
      const x=24*i-84, start=iso(80,x,-88);
      const pts=[start,iso(174+i*5,x,-88),iso(210+i*5,x+36,-88),iso(340,x+36,-88)];
      path(c,pts,accent+'55',1.3);
      const u=(t*.35+i*.127+k*.32)%1;
      const v=u*3, j=Math.floor(v), f=v-j;
      if(i%2===0) dot(c,...pts[j].map((x,a)=>x+(pts[j+1][a]-x)*f),3,accent);
      dot(c,...pts[1],2.6,accent+'ab');
    }
    c.restore();
  }
  for(let n=0;n<3;n++) {
    const z=(n-1)*(88+9*Math.sin(t*1.4))+16;
    const plane = (r,d) => [[-r,-r],[r,-r],[r,r],[-r,r],[-r,-r]].map(([x,y])=>iso(x,y,z+d));
    const top=n===2;
    for(let j=-15;j<0;j+=3) path(c,plane(111,j),accent+'69',1,'#111f1d');
    path(c,plane(111,0),accent,2,top?accent:'#253b35');
    path(c,plane(102,0),top?'#142b2180':accent+'69',1);
    for(let i=-8;i<=8;i++) {
      path(c,[iso(i*11,111,z-5),iso(i*11,111,z-12)],accent,2);
      path(c,[iso(111,i*11,z-5),iso(111,i*11,z-12)],accent+'88',2);
    }
    for(let x of [-89,89]) for(let y of [-89,89]) {
      if(!top) path(c,[iso(x,y,z),iso(x,y,z+72)],accent+'a0',2);
      dot(c,...iso(x,y,z),5,top?'#243324':accent);
    }
    if(top) {
      c.save(); c.transform(1,.49,-1,.49,0,-z);
      for(let y=-65;y<=65;y+=10) for(let x=-65;x<=65;x+=10) dot(c,x,y,1.3,'#13351b55');
      for(let i=-1;i<=1;i++) path(c,[[-45,i*30-10],[45,i*30-10],[32,i*30+10],[-58,i*30+10]],'#12241b',1,'#12241b');
      c.restore();
    }
  }
  c.restore();
}

function opener(c,s,t) {
  c.save(); c.translate(952,340); c.scale(.94,.94); circuit(c,t); c.restore();
  const g=c.createLinearGradient(440,0,760,0);
  g.addColorStop(0,'#0c1415'); g.addColorStop(1,'#0c141500');
  c.fillStyle=g; c.fillRect(0,90,760,510);
  const lines=wrap(s.data.question || s.title,19);
  const size=Math.min(69,266/lines.length);
  const y=309-(lines.length-1)*size*.54;
  text(c,s.data.eyebrow?.toUpperCase() || 'WALKTHROUGH',62,y-size-12,20,lime,540,mono);
  lines.forEach((l,i)=>text(c,l,60,y+i*size*1.08+10*(1-ease(t-i*.12)),size,ink,620,sans,600));
}

function architecture(c,s,p,a) {
  const nodes=a.modules.filter(m=>!m.test).slice(0,8);
  const edges=a.moduleEdges.filter(e=>nodes.some(n=>n.id===e.from) && nodes.some(n=>n.id===e.to));
  const edge=edges[Math.min(edges.length-1,Math.floor(p*edges.length))];
  const active=s.data.focus?.[0];
  const coords=new Map(nodes.map((m,i)=>{
    const theta=i*2*Math.PI/nodes.length;
    return [m.id,[640+400*Math.cos(theta),385+154*Math.sin(theta)]];
  }));
  text(c,edge?'Imports':'Modules',56,144,36,ink,300,sans,600);
  if(edge) text(c,edge.from+'  →  '+edge.to,408,144,28,lime,790,mono);
  for(const e of edges){
    const from=coords.get(e.from),to=coords.get(e.to);
    path(c,[from,to],e===edge?lime:'#415450',e===edge?3:1);
    if(e===edge) {
      const f=(p*edges.length)%1;
      dot(c,...from.map((x,i)=>x+(to[i]-x)*f),8,lime);
    }
  }
  for(const m of nodes){
    const [x,y]=coords.get(m.id);
    const on=edge ? [edge.from,edge.to].includes(m.id) : active===m.id;
    box(c,x-115,y-43,230,86,12,on?'#263f32':'#182428',on?lime:'#37504e');
    c.textAlign='center';
    text(c,m.name,x,y-3,25,on?lime:ink,205,mono);
    text(c,m.loc+' lines',x,y+25,18,dim,200,mono);
    c.textAlign='left';
  }
}

function board(c,s,p,a,interactive) {
  const d=s.data;
  if(s.kind==='check' || s.kind==='predict') {
    const lines=wrap(d.q||d.question,36).slice(0,3);
    lines.forEach((l,i)=>text(c,l,72,170+i*58,46,ink,1136,sans,600));
    if(interactive && s.kind==='check') return;
    (d.options||[]).forEach((o,i)=>{
      const y=170+lines.length*58+i*67;
      const right=s.kind==='check' && p>.68 && i===d.answer;
      box(c,72,y,1136,56,10,right?lime:'#203032');
      text(c,String.fromCharCode(65+i)+'    '+o,96,y+37,26,right?'#121d18':ink,1096);
    });
    return;
  }
  let rows;
  switch(s.kind) {
    case 'stats': rows=d.languages.map(l=>[l.lang,Math.round(l.share*100)+'%  ·  '+l.loc+' lines',l.share]); break;
    case 'cast': rows=d.members.map(m=>[m.name,m.role]); break;
    case 'terminal': rows=d.steps.map(r=>[r.label,'']); break;
    case 'journey': rows=d.stops.map(n=>[n.label,n.sub]); break;
    case 'tree': rows=d.files.map(f=>[f.path,f.loc+' lines']); break;
    case 'deps': rows=[...d.ins.map(n=>[n.name,'imports '+d.center]),...d.outs.map(n=>[d.center,'imports '+n.name])]; break;
    case 'arch': return architecture(c,s,p,a);
    case 'contrast': rows=[['Assumption',d.wrong],['In practice',d.right]]; break;
    default: rows=(d.items||[]).map(v=>[v,'']);
  }
  text(c,s.title,62,152,46,ink,1140,sans,600);
  rows=rows.slice(0,5);
  const active=Math.min(rows.length-1,Math.floor(p*rows.length));
  const gap=Math.min(160,395/Math.max(1,rows.length));
  rows.forEach(([key,desc,share],i)=>{
    const y=192+i*gap, on=i===active;
    const k=on?ease((p*rows.length-i)*3):i<active?1:0;
    box(c,60,y,1156,gap-10,10,on?'#21352d':'#172225');
    if(k) box(c,60,y,5,(gap-10)*k,2,lime);
    const mid=y+gap/2+4;
    text(c,num(i+1),90,mid,21,on?lime:dim,55,mono);
    const tall=gap>105 && desc;
    text(c,key,150,mid-(tall?30:0),27,on?lime:ink,desc&&!tall?350:1030);
    if(tall) wrap(desc,74).slice(0,3).forEach((l,j)=>text(c,l,150,mid+5+j*27,23,ink,1020,s.kind==='terminal'?mono:sans));
    else if(desc) text(c,desc,526,mid,23,ink,650);
    if(share) box(c,150,mid+15,320*share*k,4,2,mint);
  });
}

function captions(c,cap) {
  if(!cap) return;
  const pages=[''];
  let index=0;
  cap.words.forEach((w,i)=>{
    if(pages.at(-1).length+w.length>76) pages.push('');
    pages[pages.length-1]+=(pages.at(-1)?' ':'')+w;
    if(i===Math.max(0,cap.said-1)) index=pages.length-1;
  });
  const lines=wrap(pages[index],47);
  c.textAlign='center';
  lines.forEach((l,i)=>text(c,l,640,656+(i-(lines.length-1)/2)*36,29,ink,1160));
  c.textAlign='left';
}

export class Film {
  constructor(canvas,{width,height}) {
    this.c=canvas.getContext('2d',{alpha:false});
    this.canvas=canvas;
    this.resize(width,height);
  }
  resize(w,h) { this.canvas.width=w; this.canvas.height=h; }
  async init() {
    await Promise.allSettled(['400 54px "Instrument Serif"','500 24px Geist','600 48px Geist','400 24px "Geist Mono"','500 24px "Geist Mono"'].map(f=>document.fonts.load(f)));
    return this;
  }
  load(scenes,course,{interactive=false}={}) {
    this.scenes=scenes; this.course=course; this.interactive=interactive;
    this.total=0;
    this.starts=scenes.map(s=>{const t=this.total;this.total+=s.dur;return t;});
    this.figures=new Map();
    this.visuals=new Map();
    const compiled=new Map();
    for(const [i,s] of scenes.entries()) {
      if(s.kind==='motion'){
        const model=s.data.model, key=JSON.stringify(model);
        if(!compiled.has(key)) {
          const build=new Map([['likes',likes],['queue',queue],['copies',copies],['part',operation],['directed',directedFilm]]).get(model.type)||modelFilm;
          compiled.set(key,compile(build(model)));
        }
        this.visuals.set(i,compiled.get(key));
      }
      if(s.kind==='machine'||s.kind==='figure') this.figures.set(i,{drawing:makeScene(s,{course,pal:STAGE,dur:s.dur}),raster:new Raster()});
    }
  }
  sceneAt(t) { return Math.max(0,this.starts.findLastIndex(v=>t>=v)); }
  async prepare(t) {
    const i=this.sceneAt(t), fig=this.figures.get(i);
    if(!fig) return;
    const {drawing,raster}=fig;
    await raster.draw(drawing.frame(t-this.starts[i]),{paper:drawing.paper});
  }
  frame(t,{caption,live}={}) {
    const i=this.sceneAt(t), s=this.scenes[i], lt=t-this.starts[i], p=clamp(lt/s.dur);
    const c=this.c;
    c.setTransform(this.canvas.width/1280,0,0,this.canvas.height/720,0,0);
    c.fillStyle='#0c1415'; c.fillRect(0,0,1280,720);
    glow(c,1110,0,820,'#26443b88');
    const fig=this.figures.get(i);
    if(this.visuals.has(i)) {
      draw(c,this.visuals.get(i),s.data.offset+p*s.data.seconds);
    } else if(fig) {
      if(live && !fig.raster.busy && fig.time!==t) {
        fig.raster.busy=true;
        this.prepare(t).then(()=>{
          fig.time=t;
          fig.raster.busy=false;
          if(this.time!=null && this.sceneAt(this.time)===i) this.frame(this.time,{caption:this.caption,live:true});
        }).catch(e=>{ fig.raster.busy=false; console.warn(e); });
      }
      if(fig.raster.ready) c.drawImage(fig.raster.canvas,102,0,1076,605);
    } else {
      text(c,'LORE    /    '+this.course.name,56,58,21,mint,800,mono);
      text(c,num(i+1)+'   /   '+num(this.scenes.length),1092,58,21,dim,138,mono);
      path(c,[[56,81],[1224,81]],'#344141');
      path(c,[[56,81],[56+p*1168,81]],lime,2);
      if(s.kind==='hook') opener(c,s,lt);
      else if(s.kind==='code') {
        // Legacy courses also keep their source excerpts out of the video.
        if(!this.legacy) this.legacy=compile(operation({step:{concept:'Follow the result',name:'One step'}}));
        draw(c,this.legacy,8*p);
      }
      else board(c,s,p,this.course.analysis,this.interactive);
    }
    this.time=t; this.caption=caption;
    if(s.kind!=='check') captions(c,caption);
  }
  dispose() {this.time=null;this.figures.clear();}
}
