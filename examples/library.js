import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze } from '../src/analyze.js';
import { validatePlan } from '../src/director.js';

export function fieldGuide(root) {
  const projects=[
    ['jinja2','Jinja','2.11.3'],['requests','Requests','2.32.3'],['flask','Flask','1.1.2'],
    ['npm','npm','11.5.2'],['nvm','nvm','bab86d5'],['homebrew','Homebrew','013bf00d55'],['ziglings','Ziglings','f39b462'],
  ];
  const lessons=[];
  for(const [dir,project,version] of projects){
    const raw=JSON.parse(readFileSync(new URL('./lessons/'+dir+'.json',import.meta.url)));
    const plan=root?validatePlan(raw,analyze(join(root,dir))):raw;
    plan.lessons.forEach((l,i)=>{
      const proof=l.proof.map(({file,line,why})=>{
        if(!Number.isInteger(line))throw Error('Missing source line for '+l.id);
        return {file,line,why};
      });
      lessons.push({...l,proof,project:project+' '+version,short:project+(plan.lessons.length>1?' '+(i+1):'')});
    });
  }
  return lessons;
}
