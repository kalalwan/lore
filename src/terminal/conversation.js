import {ask} from '../coach/agent.js';
import {deckFor,observe,registerViewer,position} from '../coach/session.js';

const choices=[
  ['This slide',{}],['Whole project',{rescope:true}],['Last commit',{rescope:true,last:true}],
  ['My changes',{rescope:true,changes:true}],['Current PR',{rescope:true,pr:'current'}],
];
const preset={
  s:'Make this much simpler. Use an everyday example and no jargon.',
  f:'Start one step earlier. What first principle am I missing here?',
  e:'Go deeper. Show the edge case I should test before shipping this.',
};
export function conversation(root,r,refresh){
  const {deck,state}=r;
  let controller,closed=false,clock;
  const unregister=registerViewer(root);
  function remember(){
    const {unit,picked}=r.current();
    position(root,state,unit,picked,deck.lessons.at(-1).turn.id);
  }
  function reload(){
    if(closed)return;
    try{
      const updated=deckFor(root);
      if(updated.lessons.at(-1).id===deck.lessons.at(-1).id)return;
      if(state.draft!=null){state.arrived=true;return}
      const previous=r.current().unit.id;
      Object.assign(deck,updated);
      state.unit=updated.start;state.index=0;state.panel=null;
      state.cursor=state.unit;state.offset=0;
      state.arrived=false;
      state.feedback=r.current().unit.turn.parent?.id===previous?'New explanation  ·  B to return':'New lesson  ·  M for history';
      remember();refresh(true);
    }catch{state.feedback='Could not reload. Reopen Lore to check the session.';refresh(false)}
  }
  const unwatch=observe(root,reload);
  remember();
  async function send(question){
    const {unit,picked}=r.current();
    const at={id:unit.id,index:state.index,picked};
    controller=new AbortController();
    state.lastQuestion=question;
    state.draft=null;
    state.feedback='';
    const start=Date.now();
    const update=()=>{
      if(closed)return;
      state.elapsed=Math.floor((Date.now()-start)/1000);
      refresh(false);
    };
    clock=setInterval(update,1000);
    try{
      await ask(root,{follow:true,question,...choices[state.scopeIndex][1]},{at,signal:controller.signal,status:s=>{state.waiting=s;update()}});
      reload();
    }catch(e){state.feedback=e.message;}
    finally{
      controller=null;clearInterval(clock);state.waiting='';
      if(!closed)refresh(false);
    }
  }
  function key(k,str,key){
    if(k==='ctrl-c')return false;
    if(state.draft!=null){
      if(k==='tab'){
        state.scopeIndex=(state.scopeIndex+1)%choices.length;
        state.askScope=choices[state.scopeIndex][0];
      }else if(k==='escape'){
        state.draft=null;
        if(state.arrived)reload();
      }else if(k==='enter'){
        const question=state.draft.trim();
        if(question&&!state.arrived)send(question);
        if(state.arrived){state.draft=null;reload()}
      }else if(k==='backspace'||k==='delete')state.draft=[...state.draft].slice(0,-1).join('');
      else if(key.ctrl&&key.name==='u')state.draft='';
      else if(key.ctrl&&key.name==='r')state.draft=state.lastQuestion||'';
      else if(!state.draft&&/^[1-3]$/.test(k)&&r.current().unit.next[+k-1])state.draft=r.current().unit.next[+k-1];
      else if(str&&!key.ctrl&&!key.meta&&!/[\x00-\x1f\x7f-\x9f]/.test(str))state.draft=(state.draft+str).slice(0,1500);
      return true;
    }
    if(k==='escape'&&controller&&!state.panel){controller.abort();return true;}
    if(!state.panel&&['/','s','f','e'].includes(k)){
      if(!controller){state.draft=preset[k]||'';state.scopeIndex=0;state.askScope=choices[0][0];state.feedback=''}
      return true;
    }
    state.feedback='';
    return false;
  }
  return {key,remember,close(){closed=true;controller?.abort();clearInterval(clock);unwatch();unregister()}};
}
