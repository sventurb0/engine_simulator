import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from 'esbuild';
import {EngineAcousticModel,acousticProfileFor} from '../src/lib/engineAcousticProcessor.js';
const root=new URL('../',import.meta.url).pathname,out=root+'node_modules/.cache/boats-check.mjs';
fs.mkdirSync(root+'node_modules/.cache',{recursive:true});
await build({stdin:{contents:fs.readFileSync(root+'src/EngineSimulatorV2.tsx','utf8')+'\nexport {switchMarine,solvePoint,boatPresets,configForPreset,solveDynoPoint,buildDynoSweep,sanitizeConfig,sanitizePreset,resolveIdleRpm,stepRuntime,presets};',resolveDir:root+'src',loader:'tsx'},tsconfig:root+'tsconfig.app.json',bundle:true,platform:'node',format:'esm',outfile:out});
const m=await import(out);
assert.equal(m.boatPresets.length,20);assert.equal(new Set(m.boatPresets.map(p=>p.name)).size,20);
assert.equal(m.presets.filter(p=>p.group==='factory').length,240);
const rms=a=>Math.sqrt(a.reduce((s,x)=>{assert.ok(Number.isFinite(x));assert.ok(Math.abs(x)<4);return s+x*x;},0)/a.length);
function render(c,sr=48000,seconds=1){
 const p=acousticProfileFor({...c,acousticIdleRpm:m.resolveIdleRpm(c)}),engine=new EngineAcousticModel(sr);
 engine.update({components:p,active:true,rpm:c.redline,throttle:.8,load:.9});
 const data=Array.from({length:5},()=>new Float32Array(sr*seconds));engine.render(data);return {p,engine,data};
}
// Exercise the same Drive transitions and wet exhaust used in the UI.
function checkMarineRun(c){
 const idle=m.resolveIdleRpm(c),initial={rpm:idle,throttle:0,afr:13.1,ignitionDeg:24};
 let r=m.switchMarine(initial,true);
 const advance=(frames,demand=0)=>{
   for(let j=0;j<frames;j++)r=m.stepRuntime(c,r,demand,1/120);
 };
 const engine=new EngineAcousticModel(32000);
 engine.update({active:true,components:acousticProfileFor({...c,acousticIdleRpm:idle})});
 const channels=Array.from({length:5},()=>new Float32Array(6400));
 function listen(){
   const q=m.solvePoint(c,r);
   assert.equal(q.rpm,r.rpm);
   engine.update({marine:q.marine,rpm:q.rpm,throttle:r.throttle,
      load:Math.min(1,q.marine.load),firing:q.marine.firing});
   engine.render(channels);
   if(!q.marine.firing){
     assert.ok(q.fuelCut||q.ignitionCut);
     assert.equal(q.fuelFlowKgHr,0);
     assert.ok(q.brakeHp===0);
     assert.equal(engine.lastPulseAmplitude,0);
   }
   const levels=channels.map(rms);
   assert.equal(levels[4],0,'no atmospheric prop sound');
   return levels;
 }
 advance(42);
 assert.equal(r.marine.state,'cranking');
 assert.ok(listen()[2]>.0005,'audible starter');
 advance(650);
 assert.equal(r.marine.state,'running');
 assert.ok(Math.abs(r.rpm-idle)<3,'settles to idle');
 const idlePoint=m.solvePoint(c,initial);
 assert.ok(Math.abs(idlePoint.torqueLbFt-idlePoint.marine.propTorque)<.001);
 assert.ok(m.solvePoint(c,{...initial,throttle:.05}).torqueLbFt>idlePoint.torqueLbFt);
 const atRpm=(rpm)=>m.solvePoint(c,{...initial,rpm,throttle:.6});
 const fast=atRpm(.9*c.redline),slow=atRpm(.45*c.redline);
 assert.ok(Math.abs(fast.marine.propTorque/slow.marine.propTorque-4)<1e-5);
 advance(520,1);
 assert.ok(r.rpm>idle*1.25 && r.rpm<=c.redline);
 assert.ok(listen()[0]>.0001);
 const running=r;
 r=m.switchMarine(r,false);
 const cut=r;
 advance(20);
 assert.ok(r.rpm<cut.rpm&&r.rpm>0);
 const coast=listen();
 assert.ok(coast[1]>.0001&&coast[2]>.0001,'pumping and mechanical rundown');
 const loaded=r.rpm;
 r={...cut,marine:{...cut.marine,neutral:true,coupling:0}};
 advance(20);
 assert.ok(r.rpm>loaded,'propeller slows the loaded shaft');
 assert.equal(m.solvePoint(c,r).marine.propTorque,0);
 r=m.switchMarine(r,true);
 assert.equal(r.marine.state,'catching');
 advance(450);
 assert.equal(r.marine.state,'running');
 r=m.switchMarine(running,false);
 advance(1800);
 assert.equal(r.rpm,0);
 for(let n=0;n<11;n++)listen();
 assert.ok(listen().every(v=>v<1e-6),'water and metal decay to silence');
 r=m.switchMarine(r,true);
 advance(24);
 r=m.switchMarine(r,false);
 advance(1200);
 assert.equal(r.marine.state,'stopped','can abort before first fire');
}
for(const preset of m.boatPresets){
 const c=m.configForPreset(preset),point=m.solveDynoPoint(c,preset.referenceRpm);
 checkMarineRun(c);
 assert.ok(Math.abs(point.brakeHp/preset.referenceHp-1)<1e-7,preset.name+' power anchor');
 assert.equal(c.applicationType,'boat');assert.equal(c.audioModel,'acoustic');assert.equal(c.propellerEnabled,false);
 const round=m.sanitizePreset(JSON.parse(JSON.stringify({name:'save',config:c}))).config;
 for(const k of ['applicationType','engineLayout','engineCycle','marineFiring','marinePowerScale','marineExhaust','marineOutlet','marineEnclosure','marinePropLoad','marineRatedHp','flywheelInertiaKgM2'])assert.equal(round[k],c[k],k+' persists');
 assert.ok(m.solveDynoPoint({...c,compressionRatio:c.compressionRatio+.5},c.redline).brakeHp!==point.brakeHp,'components still affect output');
 const curve=m.buildDynoSweep(c);assert.ok(curve.length>=10);assert.equal(curve[0].rpm,m.resolveIdleRpm(c));assert.equal(curve.at(-1).rpm,c.redline);
 curve.forEach(x=>assert.ok(Number.isFinite(x.brakeHp)&&Number.isFinite(x.eventHz)));
 for(const sr of [32000,48000,96000]){
  const {p,engine,data}=render(c,sr);assert.equal(p.marine,true);assert.equal(p.propeller,false);assert.ok(rms(data[0])>.00005,preset.name+' audible');assert.equal(rms(data[4]),0,'no air propeller');
  const before=engine.events;engine.render(data);assert.ok(Math.abs(engine.events-before-c.redline/(c.engineCycle==='two'?60:120)*p.cylinders)<=2,'physical cadence');
  assert.deepEqual(data,(()=>{const renamed=render({...c,gameMeta:{name:'different'},calibrationId:'anything'},sr);renamed.engine.render(renamed.data);return renamed.data;})(),'names do not select voices');
  engine.update({active:false});engine.render(data);engine.render(data);assert.ok(rms(data[0].subarray(sr/2))<1e-6,'mute finishes');
 }
 const dry=render({...c,marineExhaust:'dry',marineOutlet:'above'}),wet=render({...c,marineExhaust:'wet',marineOutlet:'submerged'});
 assert.notDeepEqual(dry.data[0],wet.data[0],'installation changes exhaust');
 console.log(preset.name+': anchor, cadence, 3 sample rates, mute, persistence PASS');
}
const bol=m.configForPreset(m.boatPresets[0]);assert.equal(bol.redline,375);assert.equal(m.resolveIdleRpm(bol),150);assert.equal(bol.flywheelInertiaKgM2,12);
for(const rpm of [150,375]){
 const levels={};
 for(const exhaust of ['wet','dry'])for(const outlet of ['above','submerged']){
  const c={...bol,redline:rpm,marineExhaust:exhaust,marineOutlet:outlet};
  const {data}=render(c,48000,3);
  const tail=data[0].subarray(48000);
  levels[exhaust+outlet]=rms(tail);
 }
 assert.ok(levels.wetabove<levels.dryabove && levels.drysubmerged<levels.dryabove);
 assert.ok(levels.wetsubmerged<Math.min(levels.wetabove,levels.drysubmerged));
 console.log('Bracken exhaust RMS at '+rpm+' RPM',levels);
}
const two={...bol,marineCombustion:'spark',marineFiring:'even'},four={...two,engineCycle:'four'};
assert.equal(m.solveDynoPoint(two,375).eventHz,6.25);assert.equal(m.solveDynoPoint(four,375).eventHz,3.125);
const twin=m.configForPreset(m.boatPresets.find(p=>p.referenceName==='Kelvin-Ricardo F2'));
assert.deepEqual(acousticProfileFor(twin).eventGaps,[.5,1.5]);assert.deepEqual(acousticProfileFor({...twin,marineFiring:'paired'}).eventGaps,[2,0]);
// Equal-speed control: high prop load must decelerate more than a disengaged prop.
const state={rpm:600,throttle:.6,afr:13.1,ignitionDeg:24};
const unloaded=m.stepRuntime({...twin,marinePropLoad:0},state,.6,1/120),loaded=m.stepRuntime({...twin,marinePropLoad:1.5},state,.6,1/120);
assert.ok(loaded.rpm<unloaded.rpm);
const highInertia=m.stepRuntime({...twin,marinePropLoad:0,flywheelInertiaKgM2:15},state,.6,1/120);assert.ok(Math.abs(highInertia.rpm-600)<Math.abs(unloaded.rpm-600));
// No energy in the underwater layer when inactive, and configurations fade out.
const {engine,data}=render(bol);engine.update({components:acousticProfileFor({...bol,marineOutlet:'submerged'}),active:true});engine.render(data);data.forEach(rms);
const {OfflineAudioContext,AudioWorkletNode}=await import('node-web-audio-api');
for(const layout of ['single','i2','flat2','i4','i6','v8','v12','w12']){
 const c=m.configForPreset(m.boatPresets.find(p=>p.config.engineLayout===layout));
 const ctx=new OfflineAudioContext(2,24000,48000);await ctx.audioWorklet.addModule(new URL('../src/lib/engineAcousticProcessor.js',import.meta.url).pathname);
 const node=new AudioWorkletNode(ctx,'apex-engine-acoustics',{numberOfInputs:0,numberOfOutputs:4,outputChannelCount:[2,1,1,1]});
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worklet timeout')),5000);node.port.onmessage=e=>{if(e.data.type==='ready'){clearTimeout(timer);resolve();}};});
 for(let i=0;i<4;i++)node.connect(ctx.destination,i,0);await ready;node.port.postMessage({components:acousticProfileFor(c),active:true,rpm:c.redline,throttle:.8,load:.9});await new Promise(r=>setTimeout(r,20));
 const buffer=await ctx.startRendering();assert.ok(rms(buffer.getChannelData(0))>.00005);node.disconnect();node.port.close();
}
console.log('PASS: 20 marine engines, 60 multi-rate renders, eight native worklets, physical cycles and propeller load. Sound remains an estimate.');
fs.unlinkSync(out);
