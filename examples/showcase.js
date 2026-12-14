// The published snapshots have resolved line numbers for quick offline playback.
// With a snapshot directory, recheck every anchor before making a new edition.
import { resolve } from 'node:path';
import { fieldGuide } from './library.js';
import { saveLab } from '../src/lab.js';

const [out='Field Guide.html',root]=process.argv.slice(2);
const lessons=fieldGuide(root);
const path=saveLab(resolve(out),{name:'Lore',collection:true,directed:{title:'Software in everyday life',lessons}});
console.log('Open '+path);
