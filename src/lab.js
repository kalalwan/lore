import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordBank, studioFilms } from './narration.js';
import { comparison } from '../web/models.js';
import { installedPlan } from './director.js';
import { analyze } from './analyze.js';
import { projectModel, impacts } from './visual.js';

// Self-contained file. A browser can open it offline without a module server.
// Only include the import map's labels and paths, never the repository text.
export function laboratory(root, out, includeProject=false, experimentFile, voice=null, onProgress) {
  const experiment=experimentFile?JSON.parse(readFileSync(experimentFile,'utf8')):null;
  if(experimentFile) comparison(experiment);
  const a=includeProject?analyze(root):null;
  const model=a?{...projectModel(a),impacts:impacts(a),directed:installedPlan(a)}:null;
  return renderLab(out,model,experiment,voice,onProgress);
}

export function renderLab(out,model,experiment,voice,onProgress) {
  if (voice && voice.engine!=='none') return recordBank(studioFilms(model,experiment),voice,onProgress)
    .then(bank=>saveLab(out,model,experiment,bank));
  return saveLab(out,model,experiment,[]);
}

function saveLab(out,model,experiment=null,bank=[]) {
  const web=fileURLToPath(new URL('../web/',import.meta.url));
  const read=name=>readFileSync(join(web,name));
  const imports={};
  for(const file of ['narration','geometry','motion','models','examples','directed','lab']){
    const source=read(file+'.js').toString().replaceAll("from './","from 'lore/");
    imports['lore/'+file+'.js']='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  }
  const html=read('studio.html').toString()
    .replace(/url\((fonts\/[\w.-]+)\)/g,(_,name)=>'url(data:font/woff2;base64,'+read(name).toString('base64')+')')
    .replace('<script type="module" src="lab.js"></script>',()=>`<script>window.LORE_VOICE=${JSON.stringify(bank).replaceAll('<','\\u003c')};window.LORE_EXPERIMENT=${JSON.stringify(experiment).replaceAll('<','\\u003c')};window.LORE_MODEL=${JSON.stringify(model).replaceAll('<','\\u003c')}</script>
<script type="importmap">${JSON.stringify({imports})}</script>
<script type="module">import 'lore/lab.js';</script>`);
  mkdirSync(dirname(out),{recursive:true});
  writeFileSync(out,html,{flag:'wx'});
  return out;
}
