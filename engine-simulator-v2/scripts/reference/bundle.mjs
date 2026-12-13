import fs from 'node:fs';
import {build} from 'esbuild';
import path from 'node:path';

const dest=process.argv[2];
const src=path.resolve('src');
const contents=fs.readFileSync(path.join(src,'EngineSimulatorV2.tsx'),'utf8')+
  '\nexport {presets,configForPreset,stepRuntime,solvePoint,resolveIdleRpm,newRoad,wheelRatio};';
const options={bundle:true,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'}};
await build({...options,stdin:{contents,resolveDir:src,loader:'tsx'},tsconfig:'tsconfig.app.json',
  globalName:'app',outfile:path.join(dest,'app.js')});
await build({...options,define:{'import.meta.url':'"https://offline.invalid/driver.js"'},entryPoints:['scripts/reference/driver.mjs'],
  alias:{react:path.resolve('scripts/fixtures/audio-react.mjs')},outfile:path.join(dest,'driver.js')});
