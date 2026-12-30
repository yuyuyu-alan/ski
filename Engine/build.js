import {build} from "esbuild";
import {readFile,writeFile,mkdir} from 'node:fs/promises';

const result=await build({
 entryPoints:['main.js'],bundle:true,write:false,loader:{'.webp':'dataurl','.png':'dataurl'},
 target:['safari17','chrome115'],minify:true,format:'iife',legalComments:'inline'
});
const license=await readFile('node_modules/three/LICENSE','utf8');
const html=(await readFile('shell.html','utf8')).replace('<!--ENGINE-->',()=>'<script>/*\n'+license+'*/\n'+result.outputFiles[0].text+'<\/script>');
await mkdir('../.preview',{recursive:true});
await writeFile('../.preview/index.html',html);
await writeFile('../.preview/licenses.txt',license);
await writeFile('../Skybound/summit.html',html);
