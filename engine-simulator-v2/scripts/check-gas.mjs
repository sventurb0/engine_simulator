import {build} from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url).pathname;
const bundlePath=root+'node_modules/.cache/engine-gas-test.mjs';
fs.mkdirSync(root+'node_modules/.cache',{recursive:true});
await build({stdin:{contents:fs.readFileSync(root+'src/EngineSimulatorV2.tsx','utf8')+'\nexport {presets,defaultConfig,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,configForPreset,resolveIdleRpm,newRoad,stepRoad,wheelRatio,coupledRpm};',loader:'tsx',resolveDir:root+'src'},tsconfig:root+'tsconfig.app.json',bundle:true,platform:'node',format:'esm',outfile:bundlePath});
import {EngineAcousticModel,acousticProfileFor} from '../src/lib/engineAcousticProcessor.js';
const m=await import(bundlePath);
const cars=m.presets.filter(p=>['factory','custom'].includes(p.group));
const saab=m.configForPreset(cars.find(p=>p.name==='B234R'));
function pull(gear,initial=3000,massKg=1450,hz=120){
  const road={...m.newRoad(gear),massKg};
  if(gear && initial>=2000){
    road.engagement=1;
    road.speed=initial*Math.PI/30/m.wheelRatio(road);
  }
  let r={rpm:initial,throttle:0,afr:13.1,ignitionDeg:24,road}, at4000;
  for(let i=1;i<=hz*6;i++){
    r=m.stepRuntime(saab,r,1,1/hz);
    assert.ok(Number.isFinite(r.rpm)&&r.road.speed>=0);
    if(!at4000 && r.rpm>=4000)at4000={time:i/hz,boost:m.solvePoint(saab,r).boostPsi};
  }
  return {r,at4000};
}
const neutral=pull(0),fourth=pull(4),launch=pull(1,800);
for(const {r,at4000} of [neutral,fourth,launch])console.log('gear',r.road.gear,'rpm',r.rpm,'speed',r.road.speed,'at4000',at4000);

assert.equal(neutral.r.road.speed,0);
assert.ok(fourth.at4000.time>neutral.at4000.time*3 && fourth.at4000.boost>neutral.at4000.boost+2);
assert.ok(launch.r.road.speed>10);
assert.ok(Math.abs(m.coupledRpm(fourth.r.road)-fourth.r.rpm)<1);
assert.ok(pull(4,3000,2050).r.rpm<fourth.r.rpm);
assert.ok(Math.abs(pull(4,3000,1450,60).r.rpm-fourth.r.rpm)<50);
const shifted=m.stepRuntime(saab,{...fourth.r,shift:.135,road:{...fourth.r.road,gear:5}},1,1/120);
assert.equal(shifted.road.transmittedNm,0);
assert.ok(m.solvePoint(saab,shifted).ignitionCut);
const stop=m.stepRoad({...fourth.r.road,brake:1},fourth.r.rpm,0,.3,800,false,.008);
assert.ok(stop.road.speed<fourth.r.road.speed);
function check(c,sr,duration){
  const p=acousticProfileFor({...c,audioModel:'gas-v3'});
  if(!p)return false;
  const model=new EngineAcousticModel(sr);
  model.update({components:p,rpm:Math.min(.89*c.redline,7400),active:true,throttle:.88,
    load:.75,mapKpa:p.turbo?180:94,shaftRpm:109000,airKgS:.16,driveNm:260});
  const out=Array.from({length:5},()=>new Float32Array(Math.round(sr*duration)));
  model.render(out);
  const gas=model.cycle.exchange;
  assert.ok(out.every(bus=>bus.every(Number.isFinite))&&out[0].some(x=>x!==0));
  assert.ok(gas.mass.every(x=>x>0&&x<.1));
  assert.ok(gas.fresh.every((x,i)=>x>=0&&x<=gas.mass[i]+1e-12));
  assert.ok(gas.temperature.every(x=>x>=230&&x<=1800));
  assert.ok(gas.residual.every(x=>x>=.015&&x<=.46));
  return model;
}
for(const sr of [32000,44100,48000,96000]){
  const model=check(saab,sr,.36);
  const out=Array.from({length:5},()=>new Float32Array(sr/5));
  model.update({...model.target,mapKpa:23,throttle:0,load:0,fuelCut:true,relief:1});
  model.render(out);
  assert.ok(out.every(bus=>bus.every(Number.isFinite)));
  assert.ok(model.cycle.exchange.reversed.some(v=>v>0));
}
// Only broadband intake noise should change. Keep the phase and sample
// stream identical on every other worklet output.
function intakeRun(intakeRush){
  const model=new EngineAcousticModel(48000);
  model.update({components:acousticProfileFor({...saab,audioModel:'gas-v3'}),rpm:4100,
    throttle:1,load:.91,active:true,mapKpa:177,shaftRpm:105000,airKgS:.2,intakeRush});
  const tracks=Array.from({length:5},()=>new Float32Array(19200));
  model.render(tracks);
  return tracks;
}
const old=intakeRun(1),quiet=intakeRun(undefined),off=intakeRun(0);
for(const i of [0,2,3,4]){
  assert.deepEqual(quiet[i],old[i]);
  assert.deepEqual(off[i],old[i]);
}
const norm=(a,b)=>Math.sqrt(a.reduce((sum,x,i)=>sum+(x-b[i])**2,0));
assert.ok(off[1].some(x=>Math.abs(x)>.01));
assert.ok(Math.abs(norm(quiet[1],off[1])/norm(old[1],off[1])-.12)<.0001);
assert.equal(m.sanitizeConfig({...saab,intakeRush:0}).intakeRush,0);
assert.equal(m.sanitizeConfig({...saab,intakeRush:2}).intakeRush,1);
assert.equal(m.sanitizeConfig({...saab,intakeRush:undefined}).intakeRush,.12);
let count=0;
for(const preset of cars){
  try{if(check(m.configForPreset(preset),48000,.16))count++;}
  catch(error){console.error(preset.name,error.message);process.exit(1);}
}
console.log('Piston car presets tested',count,'of',cars.length);
assert.equal(count,cars.length);

// Compare mono exhaust harmonics at the same 3000 rpm, throttle and load.
// Ratios resist simple volume changes and include the new layout cases.
function orders(name,overrides={}){
  const config={...m.configForPreset(cars.find(p=>p.name===name)),...overrides};
  const components=acousticProfileFor(config);
  const model=new EngineAcousticModel(48000);
  model.update({components,active:true,rpm:3000,throttle:.86,load:.79,mapKpa:95});
  const out=Array.from({length:4},()=>new Float32Array(28800));
  model.render(out);
  return order=>{
    let re=0,im=0;
    for(let i=19200;i<28800;i++){
      const phase=i*order*100*Math.PI/48000;
      const sample=(out[0][i]+out[3][i])*.5;
      re+=sample*Math.cos(phase);
      im+=sample*Math.sin(phase);
    }
    return Math.hypot(re,im);
  };
}
const triple=orders('G16E-GTS'),five=orders('Audi 2.5 TFSI');
assert.ok(triple(.5)>.2*triple(1.5),'audible three-pulse cycle');
assert.ok(five(1.5)>.18*five(2.5),'five-cylinder accents survive mono');
const turbo=orders('B234R'),na=orders('Honda F20C');
assert.ok(turbo(1)/turbo(6)>2*na(1)/na(6),'turbo four favours the low band');
const straight=orders('BMW S54B32'),vee=orders('Alfa Busso 3.0');
assert.ok(vee(1.5)/vee(3)>3*straight(1.5)/straight(3),'the V6 has a stronger alternating beat');
const boxer=orders('Subaru EJ257'),compact=orders('Subaru EJ257',{engineLayout:'v4'});
assert.ok(boxer(1)/boxer(4)>1.5*compact(1)/compact(4),'different flat-four and V4 paths with matched hardware');
const large=orders('Viper V10'),revving=orders('Toyota 1LR-GUE');
assert.ok(large(2.5)/large(10)>1.5*revving(2.5)/revving(10),'low bank beat on the pushrod ten');
const twelve=orders('812 Superfast 6.5');
assert.ok(twelve(6)>2*twelve(3),'full firing order on the naturally aspirated twelve');
console.log('PASS: layout differences survive mono playback at matched rpm and load.');
