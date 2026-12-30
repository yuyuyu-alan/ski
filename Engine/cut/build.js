import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const result=await build({
 entryPoints:['cut/main.js'],bundle:true,write:false,loader:{'.webp':'dataurl','.png':'dataurl'},
 target:['safari17','chrome115'],minify:true,format:'iife',legalComments:'inline'
});
const notices=['THREE-LICENSE.txt',...['motion/layout','motion/wildcat','motion/halfpipe','gear','scan'].map(p=>'cut/'+p+'/CREDITS.txt')];
const license=(await Promise.all(notices.map(p=>readFile(p,'utf8')))).join('\n');
const html=(await readFile('cut/shell.html','utf8'))
  .replace('<!--LICENSE-->',()=>license.replaceAll('&','&amp;').replaceAll('<','&lt;'))
  .replace('<!--ENGINE-->',()=>'<script>'+result.outputFiles[0].text+'</script>');
await mkdir('../.preview/cut',{recursive:true});
for (const dest of ['../.preview/cut/index.html','../Skybound/cut.html'])await writeFile(dest,html);

// A separate inspection page shares the rig with the game. Keep the
// original 3D fit and diagnostic UI out of the iOS gameplay bundle.
const inspection=await build({
  entryPoints:['cut/inspector/viewer.js'],bundle:true,write:false,
  target:['safari17','chrome115'],minify:true,format:'iife',legalComments:'inline'
});
const source=await readFile('cut/inspector/index.html','utf8');
const viewer=source.replace('<!--JS-->',()=>'<script>'+inspection.outputFiles[0].text+'</script>');
const three=await readFile('THREE-LICENSE.txt','utf8');
await mkdir('../.preview/motion',{recursive:true});
await writeFile('../.preview/motion/index.html',viewer+'\n<!--'+three+'-->\n');
