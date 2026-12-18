import { EngineAcousticModel, acousticProfileFor } from "../src/lib/engineAcousticProcessor.js";
import { build } from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url).pathname;
const bundlePath = root + 'node_modules/.cache/petrol-test.mjs';
fs.mkdirSync(root + 'node_modules/.cache', { recursive: true });
await build({
  stdin: {
    contents:
      fs.readFileSync(root + 'src/EngineSimulatorV2.tsx', 'utf8') +
      '\nexport {rotaryAcoustics} from "./lib/wankel";export {switchPetrol,resolveIdleRpm,rotaryPresets,configForPreset,presets,solvePoint,stepRuntime,newRoad,coupledRpm,startingHeat};',
    loader: 'tsx',
    resolveDir: root + 'src',
  },
  tsconfig: root + 'tsconfig.app.json',
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
});
const m = await import(bundlePath);

const dt=1/120;
const stopped=()=>m.switchPetrol({rpm:0,throttle:0,afr:13.1,ignitionDeg:24},false);
const cars=[...m.presets,...m.rotaryPresets].filter(p=>{
  const c=m.configForPreset(p);
  return c.applicationType==='car'&&!c.dieselId;
});
let min=Infinity,max=0;
function start(c,cold=false){
  const idle=m.resolveIdleRpm(c);
  let r=m.switchPetrol({...stopped(),heat:m.startingHeat(c.ambientTemp,cold)},true);
  let first=0,flare=0;
  for(let i=1;r.petrol&&i<=720;i++){
    r=m.stepRuntime(c,r,0,dt);
    assert.ok(r.rpm>=0&&r.rpm<c.redline);
    if(r.petrol?.firing&&!first)first=i*dt;
    flare=Math.max(flare,r.rpm);
  }
  assert.ok(first>.24&&first<3.5);
  assert.ok(!r.petrol&&r.rpm>=idle&&flare>r.rpm+40);
  return {r,first};
}
for(const p of cars){
  const c=m.configForPreset(p), {r,first}=start(c);
  min=Math.min(first,min);max=Math.max(first,max);
  let cut=m.switchPetrol(r,false);
  assert.equal(cut.rpm,r.rpm);
  const q=m.solvePoint(c,cut);
  assert.ok(q.ignitionCut&&q.fuelCut&&!q.fuelFlowKgHr&&!q.indicatedHp);
  for(let i=0;i<720&&cut.rpm>0;i++)cut=m.stepRuntime(c,cut,1,dt);
  assert.equal(cut.petrol.state,'stopped',p.name);
  const rest=m.solvePoint(c,m.stepRuntime(c,cut,1,dt));
  for(const key of ['rpm','cfm','airLbMin','eventHz','boostPsi','fuelFlowKgHr','brakeHp','torqueLbFt'])
    assert.equal(Math.abs(rest[key]),0,p.name+' '+key);
  assert.equal(rest.mapKpa,rest.ambientKpa);
}
console.log(cars.length,'petrol presets, warm start to first fire',min,max,'seconds');

const saab=m.configForPreset(cars.find(p=>p.name==='Saabish turbo'));
const warm=start(saab), cold=start(saab,true);
assert.ok(cold.first>warm.first&&cold.r.rpm>warm.r.rpm);
const road={...m.newRoad(3),speed:20,engagement:1};
let rolling=m.switchPetrol({...warm.r,road,rpm:m.coupledRpm(road)},false);
for(let i=0;i<360;i++)rolling=m.stepRuntime(saab,rolling,0,dt);
assert.ok(rolling.rpm>2000&&rolling.road.speed<20&&rolling.petrol.state==='coasting');
let relit=m.switchPetrol(rolling,true);
assert.ok(relit.petrol.relight&&!relit.petrol.starterSpeed&&relit.rpm===rolling.rpm);
for(let i=0;i<30;i++)relit=m.stepRuntime(saab,relit,0,dt);
assert.ok(!relit.petrol&&relit.rpm>2000&&relit.road.gear===3);
let free={...rolling,road:{...rolling.road,gear:0}};
for(let i=0;i<720;i++)free=m.stepRuntime(saab,free,0,dt);
assert.ok(free.rpm===0&&free.road.speed>0);

for(const name of ['426 Hemi','Saabish turbo','Alfa Busso 3.0','Mazda RX-7 13B-REW','Mazda 787B R26B']){
  const c=m.configForPreset(cars.find(p=>p.name===name));
  const components=m.rotaryAcoustics(c)??acousticProfileFor({...c,acousticIdleRpm:m.resolveIdleRpm(c)});
  const engine=new EngineAcousticModel(48000);
  const out=Array.from({length:5},()=>new Float32Array(400));
  let r=stopped(),crank=0,coast=0,lit=0;
  for(let i=0;i<1080;i++){
    if(i===60)r=m.switchPetrol(r,true);
    if(i===600)r=m.switchPetrol(r,false);
    r=m.stepRuntime(c,r,0,dt);
    const q=m.solvePoint(c,r);
    engine.update({active:true,components,rpm:q.rpm,petrol:r.petrol,firing:r.petrol?.firing,
      ignitionCut:q.ignitionCut,fuelCut:q.fuelCut,load:0,throttle:0,porting:c.porting});
    engine.render(out);
    let energy=0;
    for(const a of out)for(const x of a)energy+=x*x;
    assert.ok(Number.isFinite(energy));
    if(!r.petrol)lit+=energy;
    if(r.petrol?.state==='cranking')crank+=energy;
    if(r.petrol?.state==='coasting'&&i>614)coast+=energy;
    if(q.ignitionCut)assert.equal(Math.abs(engine.lastPulseAmplitude),0);
    if(i>1040)assert.ok(energy<1e-10,name+' silent when stopped');
  }
  assert.ok(crank>1&&coast>.01&&lit>1,name);
  console.log(name,'cranking, firing, coasting and silence passed');
}
