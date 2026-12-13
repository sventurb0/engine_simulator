// Run after Vite so the offline build uses the same generated style sheets.
// A data URL lets Chromium load the worklet even from a local file.
import fs from 'node:fs';
import {build} from 'esbuild';

const dsp=fs.readFileSync('src/lib/engineAcousticProcessor.js');
const workletUrl=JSON.stringify('data:text/javascript;base64,'+dsp.toString('base64'));
const inlineWorklet={
  name:'inline-dsp',
  setup(build){
    build.onLoad({filter:/engineAudio\.js$/},args=>{
      const source=fs.readFileSync(args.path,'utf8');
      const loader="new URL('./engineAcousticProcessor.js', import.meta.url).href";
      if(!source.includes(loader))throw Error('Cannot find the worklet URL to inline');
      return {contents:source.replace(loader,()=>workletUrl),loader:'js'};
    });
  }
};
const bundle=await build({
  entryPoints:['src/main.tsx'],format:'iife',bundle:true,tsconfig:'tsconfig.app.json',
  write:false,minify:true,define:{'process.env.NODE_ENV':'"production"'},
  loader:{'.css':'empty'},plugins:[inlineWorklet]
});
const script=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const css=fs.readdirSync('dist/assets').filter(f=>f.endsWith('.css')).sort().reverse()
  .map(f=>fs.readFileSync('dist/assets/'+f,'utf8')).join('\n');
if(!css)throw Error('Build with Vite before packaging the offline simulator');
const html=fs.readFileSync('index.html','utf8')
  .replace('</head>',()=>'<style>'+css+'</style></head>')
  .replace(/<script.*<\/script>/,()=>'<script>'+script+'</script>');
fs.writeFileSync('dist/Engine-Simulator.html',html);
