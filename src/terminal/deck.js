import { analyze } from '../analyze.js';
import { Planner } from '../plan.js';
import { loadCurriculum } from '../pipeline.js';
import { effects } from '../../examples/effects.js';
import { fieldGuide } from '../../examples/library.js';
import { agentRequest, simulate } from '../../web/directed.js';
import { LoreError } from '../util.js';

// Turn a case into two separate states. A diagram can finish moving, but
// nothing, including the answer to a prediction, advances on a timer.
export function guidedSlides(lesson) {
  const {title,intro,rule,demo,quiz}=lesson;
  const slides=[{type:'cover',title,caption:intro,stage:'Imagine'}];
  for(const [i,c] of demo.cases.entries()){
    const shared={title:c.label,caseIndex:i,example:c};
    slides.push({...shared,type:'predict',stage:'Predict',caption:c.predict||intro});
    const result=simulate(demo.kind,c.values);
    if(demo.kind==='recent'){
      for(const [j,step] of result.entries()){
        const caption=j===result.length-1?c.reason:step.evicted?
          step.evicted+' leaves to make room for '+step.value+'.':
          step.hit?step.value+' is already here. Using it again makes it the most recent.':
          step.value+' takes a free space. The most recent item sits on the left.';
        slides.push({...shared,type:'shelf',step,previous:result[j-1]?.shelf||[],index:j,
          stage:'Request '+(j+1)+' of '+result.length,caption});
      }
    }else{
      slides.push({...shared,type:'result',stage:'Reveal',caption:c.reason,result});
    }
  }
  slides.push({type:'compare',title:'What changed?',stage:'Compare',caption:rule});
  slides.push({type:'quiz',title:quiz.question,stage:'Try it',quiz,caption:'Choose a numbered answer to test your prediction.'});
  return {id:'guided-'+lesson.id,title,project:lesson.project,slides,lesson};
}

function courseLesson(l) {
  const slides=l.scenes.map(s=>{
    if(s.kind==='check'){
      const quiz=l.quiz[s.data.quiz]||s.data;
      return {type:'quiz',title:quiz.q,quiz,stage:'Try it',caption:'Choose a numbered answer to test your prediction.'};
    }
    return {type:'scene',title:s.title,stage:s.kind==='motion'?'Follow along':'Explore',scene:s,caption:s.narration||s.title};
  });
  return {id:l.id,title:l.title,slides};
}

export function makeDeck(root,{demo=false,lesson}={}) {
  let name,lessons,analysis;
  if(demo){
    name='Field guide';
    lessons=[...effects,...fieldGuide().map(guidedSlides)];
  }else{
    const a=analyze(root);
    name=a.name;
    const planner=new Planner(a,loadCurriculum(root));
    const guided=new Map(planner.directed?.lessons.map(l=>['guided-'+l.id,l]));
    lessons=planner.plan().lessons.map(l=>guided.has(l.id)?guidedSlides(guided.get(l.id)):courseLesson(l));
    // Keep the worked examples reachable from the project course and label
    // them by their original project rather than implying a local connection.
    const lab=lessons.findIndex(l=>l.id.startsWith('lab-'));
    lessons.splice(lab<0?lessons.length:lab,0,...effects);
    analysis=a;
  }
  if(!lessons.length)throw new LoreError('No lessons available. Try lore demo.');
  const start=lesson?lessons.findIndex(l=>l.id===lesson||l.id==='guided-'+lesson):0;
  if(start<0) throw new LoreError('Unknown lesson. Choose from '+lessons.map(l=>l.id).join(', '));
  return {name,lessons,analysis,start};
}

export function agentBrief(unit,slide) {
  if(unit.turn){
    const {question,scope}=unit.turn;
    const refs=[...new Set(slide.sources.map(s=>{
      const rev=(s.side==='before'?scope.from:scope.to)?.slice(0,10);
      return [s.side,rev,s.file+':'+s.line,s.changed?'(changed)':''].filter(Boolean).join(' ');
    }))];
    return [question,slide.title,slide.caption,'',...refs,'','Trace this example in the cited revision. What input would break my prediction?'].join('\n');
  }
  if(unit.sources)return [unit.brief,...unit.sources,'Check the linked implementation and explain the result before editing.'].join('\n\n');
  if(unit.lesson)return agentRequest(unit.lesson,slide.caseIndex||0);
  const refs=[...new Set(unit.slides.flatMap(s=>s.scene?.source?[s.scene.source.file+':'+(s.scene.source.focus||s.scene.source.start)]:[]))];
  return ['Help me understand “'+unit.title+'”.',slide.caption,...refs.slice(0,5),
    'Check the current implementation. Walk through one concrete example, change one input and explain what stays the same. Show how we could test it. Wait before editing.'].join('\n\n');
}

export function reader(deck){
  const state={unit:deck.start,index:0,panel:null,cursor:deck.start,offset:0,values:new Map(),answers:new Map(),notice:''};
  function restore(pos){
    const i=deck.lessons.findIndex(u=>u.id===pos?.id);
    if(i<0||!deck.lessons[i].slides[pos.index])return;
    jump(i,pos.index);
    const s=deck.lessons[i].slides[pos.index];
    if(pos.picked!=null&&s.quiz)state.answers.set(s,pos.picked);
  }
  restore(deck.cursor);
  const current=()=>{
    const unit=deck.lessons[state.unit], slide=unit.slides[state.index];
    const picked=state.answers.get(slide);
    let caption=slide.caption;
    if(picked!=null)caption=(picked===slide.quiz.answer?'Exactly. ':'Try again. ')+slide.quiz.explain;
    return {unit,slide,caption,picked,value:state.values.get(slide)??slide.to};
  };
  function jump(i,index=0){
    if(i<0||i>=deck.lessons.length)return;
    state.unit=i;
    state.index=index;
    state.panel=null;
  }
  function key(k){
    const {unit,slide}=current();
    state.notice='';
    if(k==='q'||k==='ctrl-c')return 'quit';
    if(k==='escape'){state.panel=null;return;}
    if(k==='m'||k==='a'||k==='?'||k==='t'){
      state.panel=state.panel===k?null:k;
      state.cursor=state.unit;
      state.offset=0;
      return;
    }
    if(state.panel==='m'){
      if(k==='down'||k==='j')state.cursor=Math.min(deck.lessons.length-1,state.cursor+1);
      if(k==='up'||k==='k')state.cursor=Math.max(0,state.cursor-1);
      if(k==='enter'||k==='right')jump(state.cursor);
      return;
    }
    if(state.panel){
      if(k==='up'||k==='k')state.offset=Math.max(0,state.offset-1);
      if(k==='down'||k==='j')state.offset++;
      if(k==='c'&&state.panel==='a')return 'copy';
      if(k==='enter')state.panel=null;
      return;
    }
    if(deck.live){
      if(k==='b'){
        if(unit.turn.parent)restore(unit.turn.parent);
        else if(state.unit>0)jump(state.unit-1);
        return;
      }
      if(['/', 's','f','e'].includes(k))return 'ask';
      if(slide.type==='model'&&['[',']'].includes(k)){
        const n=slide.labels.length;
        const prior=state.values.get(slide)??(k===']'?0:n);
        state.values.set(slide,Math.max(1,Math.min(n,prior+(k==='['?-1:1))));
        return 'adjust';
      }
    }
    if(k==='d')jump(deck.lessons.findIndex(l=>l.id==='vertigo'));
    if(k==='down'||k==='j')jump(state.unit+1);
    if(k==='up'||k==='k')jump(state.unit-1);
    if(k==='home')state.index=0;
    if(k==='end')state.index=unit.slides.length-1;
    if(k==='r'){state.values.delete(slide);return 'replay';}
    if(slide.type==='effect'&&['[',']','-','+','='].includes(k)){
      const value=current().value+(['[','-'].includes(k)?-.05:.05);
      state.values.set(slide,Math.max(0,Math.min(1,Math.round(value*100)/100)));
      return 'adjust';
    }
    if(slide.quiz && /^[1-9]$/.test(k) && +k<=slide.quiz.options.length)state.answers.set(slide,+k-1);
    if(k==='left'||k==='h'){
      if(state.index>0)state.index--;
      else if(state.unit>0)jump(state.unit-1,deck.lessons[state.unit-1].slides.length-1);
    }
    if(['right','l','enter','space'].includes(k)){
      if(state.index+1<unit.slides.length)state.index++;
      else if(state.unit+1<deck.lessons.length)jump(state.unit+1);
      else {state.panel='m';state.cursor=0;}
    }
  }
  return {deck,state,current,key,restore};
}
