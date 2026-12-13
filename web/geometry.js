// A small set of time-addressable drawing operations for explanatory animations.
// No mutable timeline. Each call should produce the same picture after a seek.
export const mix = (a,b,k) => a+(b-a)*k;
export const unit = v => Math.max(0,Math.min(1,v));
export function ramp(t,a,b) {
  const u=unit((t-a)/(b-a));
  return u*u*(3-2*u);
}
export const point = (a,b,k) => [mix(a[0],b[0],k),mix(a[1],b[1],k)];
export function curve(a,b,c,d,k) {
  const u=point(a,b,k), v=point(b,c,k), w=point(c,d,k);
  return point(point(u,v,k),point(v,w,k),k);
}
export function layer(ctx,alpha,draw) {
  if(alpha<=0) return;
  ctx.save();
  ctx.globalAlpha*=unit(alpha);
  draw();
  ctx.restore();
}
export function stroke(ctx,points,color,width=2,fill) {
  ctx.beginPath();
  points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  if(fill) {ctx.fillStyle=fill;ctx.fill();}
  ctx.lineJoin='round';
  ctx.lineCap='round';
  ctx.strokeStyle=color;
  ctx.lineWidth=width;
  ctx.stroke();
}
export function disk(ctx,[x,y],r,color,halo=0) {
  if(r<=0) return;
  if(halo>0) {
    const g=ctx.createRadialGradient(x,y,0,x,y,halo);
    g.addColorStop(0,color+'6a');
    g.addColorStop(1,color+'00');
    ctx.fillStyle=g;
    ctx.fillRect(x-halo,y-halo,halo*2,halo*2);
  }
  ctx.beginPath();
  ctx.arc(x,y,r,0,2*Math.PI);
  ctx.fillStyle=color;
  ctx.fill();
}
export function trace(ctx,fn,color,from=0,to=1,width=2) {
  if(from>=to) return;
  const steps=Math.ceil(60*(to-from));
  stroke(ctx,Array.from({length:steps+1},(_,i)=>fn(mix(from,to,i/steps))),color,width);
}

export const white='#f7f5ee', blue='#66d9ff', yellow='#ffe182', pink='#ff8a99', green='#82efbb', purple='#c0acff';
export const palette=[blue,yellow,green,pink,purple];
export function label(c,words,x,y,size=26,color=white,width=1140,serif=false) {
  c.font=serif ? '400 '+size+'px "Instrument Serif",Georgia,serif' : '500 '+size+'px Geist,system-ui';
  c.textAlign='center';
  c.fillStyle=color;
  c.fillText(words,x,y,width);
}
export function paper(c,x,y,r,color,angle=0) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  c.scale(r,r);
  const outline=[[-.74,-1],[.27,-1],[.74,-.53],[.74,1],[-.74,1],[-.74,-1]];
  stroke(c,outline,color,.046,'#0b1119');
  stroke(c,[[.27,-1],[.27,-.53],[.74,-.53]],color,.042,color+'44');
  for(let j=0;j<4;j++){
    const v=-.25+j*.28;
    stroke(c,[[-.44,v],[j===3?.08:.44,v]],color+'b0',.05);
  }
  c.restore();
}
export function pulse(c,fn,p,color=blue,size=7) {
  if(p<=0 || p>=1) return;
  const k=Math.sin(p*Math.PI)**.32;
  for(let i=1;i<=12;i++){
    const u=p-.01*i;
    if(u>0) layer(c,1-i/12,()=>disk(c,fn(u),size*k*(1-i/12),color));
  }
  disk(c,fn(p),size*k,color,size*5);
}
