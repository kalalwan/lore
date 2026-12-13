// Audio is the master clock. Leave room for the narrator to finish an idea,
// stretching the animation for that chapter when a measured take runs long.
export const sampleRate = 24000;

export function scoreFilm(scene, clips) {
  if (!clips || !scene.cues.length) return null;
  const segments = [];
  let duration = 0;
  for (const [i, cue] of scene.cues.entries()) {
    const pcm = clips.get(cue.voice);
    if (!pcm?.length) return null; // Never play a stale take after an edit.
    const start = cue.at;
    const end = scene.cues[i+1]?.at ?? scene.duration;
    const at = i ? duration : start;
    const tail = cue.voice.trim().endsWith('?') ? .8 : .38;
    duration = at + Math.max(end-start, .18 + pcm.length/sampleRate + tail);
    segments.push({start, end, at, until:duration, pcm, speech:at+.18});
  }
  const cues = scene.cues.map((q,i)=>({...q,at:segments[i].at}));
  const visualTime = t => {
    const part = segments.findLast(s=>s.at<=t);
    if (!part) return t;
    return part.start + (part.end-part.start)*Math.min(1,(t-part.at)/(part.until-part.at));
  };
  return {segments, duration, cues, visualTime};
}

export function narrationWav(score) {
  const count = Math.ceil(score.duration*sampleRate);
  const bytes = new Uint8Array(44+count*2);
  const header = new DataView(bytes.buffer);
  const tag = (i,text)=>bytes.set(new TextEncoder().encode(text),i);
  const u32 = (i,n)=>header.setUint32(i,n,true);
  const u16 = (i,n)=>header.setUint16(i,n,true);
  tag(0,'RIFF');u32(4,bytes.length-8);tag(8,'WAVEfmt ');
  u32(16,16);u16(20,1);u16(22,1);u32(24,sampleRate);
  u32(28,sampleRate*2);u16(32,2);u16(34,16);tag(36,'data');u32(40,count*2);
  for(const {speech,pcm} of score.segments){
    const start = Math.round(speech*sampleRate);
    for(let j=0;j<pcm.length;j++) u16(44+(start+j)*2,pcm[j]);
  }
  return bytes;
}

// Keep the embedded bank compressed as base64 PCM until a film is selected.
export function voiceBank(pairs=[]) {
  const bank=new Map(pairs);
  return {get(text){
    const b64=bank.get(text);
    if(!b64)return null;
    const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    return new Int16Array(bytes.buffer);
  }};
}
