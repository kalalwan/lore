import * as ui from '../tui.js';

export async function selectAgent(mode){
  const agent=await ui.select(mode==='setup'?'Install a Lore skill for which agent?':'Which CLI should teach this lesson?',[
    {value:'codex',label:'Codex',hint:'$lore'},
    {value:'claude',label:'Claude Code',hint:'/lore'},
    {value:'grok',label:'Grok Build',hint:'/lore'},
    {value:'quit',label:'Cancel'},
  ]);
  if(agent==='quit')return;
  const args=[mode,'--agent',agent];
  if(mode==='setup')return args;
  const scope=await ui.select('Where should we look?',[
    {value:'repo',label:'Whole project'},
    {value:'path',label:'One folder or file'},
    {value:'changes',label:'My uncommitted changes'},
    {value:'last',label:'Last commit'},
    {value:'pr',label:'A GitHub pull request'},
    {value:'base',label:'This branch against a base'},
    {value:'quit',label:'Cancel'},
  ]);
  if(scope==='quit')return;
  if(scope!=='repo')args.push('--'+scope);
  if(scope==='path'){
    const path=await ui.input('Path from the root of the project');
    if(!path)return;
    args.push(path);
  }
  if(scope==='pr')args.push(await ui.input('PR number',{placeholder:'current'})||'current');
  if(scope==='base')args.push(await ui.input('Base revision',{placeholder:'origin/main'})||'origin/main');
  const question=await ui.input('Ask Lore',{placeholder:'Walk me through one example from first principles.',
    hint:'Enter sends the question and selected source excerpts to '+agent+' using your CLI account.'});
  if(question)args.push('--question',question);
  return args;
}
