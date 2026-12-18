import {build} from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url).pathname;
const bundlePath=root+'node_modules/.cache/turbo-test.mjs';
fs.mkdirSync(root+'node_modules/.cache',{recursive:true});
await build({stdin:{contents:fs.readFileSync(root+'src/EngineSimulatorV2.tsx','utf8')+'\nexport {turboParts,portParts,boostRequest,boostResponse,rotaryPresets,dieselPresets,presets,defaultConfig,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,configForPreset,resolveIdleRpm,newRoad,stepRoad,wheelRatio,coupledRpm};',loader:'tsx',resolveDir:root+'src'},tsconfig:root+'tsconfig.app.json',bundle:true,platform:'node',format:'esm',outfile:bundlePath});
const m=await import(bundlePath);

const saab=m.configForPreset(m.presets.find(p=>p.name==='B234R'));
const bearing={...saab,turboBearing:'ball'};
const peak=c=>m.buildDynoSweep(c).reduce((a,b)=>a.boostPsi>b.boostPsi?a:b);
function onset(c) {
  const threshold=.9*peak(c).boostPsi;
  return m.buildDynoSweep(c).find(p=>p.boostPsi>=threshold).rpm;
}
assert.equal(m.boostRequest(saab),12.68);
assert.ok(onset(bearing)<=onset(saab)-150,'loaded response on calibrated preset');
assert.ok(Math.abs(peak(saab).boostPsi-peak(bearing).boostPsi)<.1,'same pressure setting');
const journalTime=parseFloat(m.boostResponse(saab,3500));
const ballTime=parseFloat(m.boostResponse(bearing,3500));
assert.ok(ballTime>0 && ballTime<journalTime*.9,'held RPM pedal step');
console.log('B234R journal / ball',onset(saab),onset(bearing),'rpm',journalTime,ballTime,'s');

const small={...saab,targetBoostPsi:43.5};
const medium={...small,turboFamily:'medium'};
const large={...small,turboFamily:'large'};
const peaks=[small,medium,large].map(c=>peak(c).boostPsi);
assert.ok(peaks[0]>20 && peaks[0]<24 && peaks[1]>30 && peaks[1]<35 && peaks[2]>40 && peaks[2]<43.5);
assert.ok(onset(small)<onset(medium)&&onset(medium)<onset(large));
assert.equal(peak(small).boostLimit,'Turbo pressure ratio');
assert.ok(peak({...large,bore:62,stroke:65}).boostPsi<15,'undersized engine');
assert.ok(peak({...medium,altitude:3000}).boostPsi<peaks[1]*.85,'pressure ratio at altitude');
assert.equal(m.solveDynoPoint({...small,engineLayout:'v8'},5500).boostLimit,'Compressor flow');
assert.equal(m.boostRequest(m.sanitizeConfig({...small,targetBoostPsi:90})),43.5);
assert.equal(m.boostRequest(m.sanitizeConfig({...small,targetBoostPsi:-1})),saab.wastegateBasePsi);
assert.equal(m.boostRequest(m.sanitizeConfig(JSON.parse(JSON.stringify(large)))),43.5);
assert.equal(m.boostRequest(m.sanitizeConfig({...saab,boostControl:.5})),14);
for(const c of [small,medium,large]){
  let state={rpm:5800,held:true,afr:13.1,ignitionDeg:24,throttle:0};
  for(let i=0;i<600;i++)state=m.stepRuntime(c,state,1,1/120);
  const live=m.solvePoint(c,state);
  assert.ok(Math.abs(live.boostPsi-m.solveDynoPoint(c,5800).boostPsi)<.01,'Drive convergence');
  for(let i=0;i<80;i++)state=m.stepRuntime(c,state,0,1/120);
  assert.ok(m.solvePoint(c,state).boostPsi<.1,'lift');
}
console.log('Peak manifold pressure for 43.5 psi request',peaks.map(v=>v.toFixed(1)));

const pd=m.configForPreset(m.dieselPresets.find(p=>p.config.dieselId==='pd130'));
assert.ok(onset({...pd,turboBearing:'ball'})<onset({...pd,turboBearing:'journal'}));
assert.ok(peak({...pd,dieselBoost:43.5/21}).boostPsi<26);
let total=0;
for(const preset of [...m.presets,...m.rotaryPresets,...m.dieselPresets]){
  const c=m.configForPreset(preset);
  if(c.applicationType!=='car'||c.induction!=='turbo')continue;
  const tuned=m.sanitizeConfig({...c,targetBoostPsi:43.5,dieselBoost:c.dieselId?10:undefined});
  for(const p of m.buildDynoSweep(tuned)){
    assert.ok(p.boostPsi>=0 && p.boostPsi<=43.50001 && Number.isFinite(p.brakeHp),preset.name);
    total++;
  }
}
console.log('PASS',total,'full-request dyno samples');

const parallel=m.sanitizeConfig({...saab,turboCount:2});
const staged=m.sanitizeConfig({...saab,turboArchitecture:'sequential',turboCount:1});
assert.equal(staged.turboCount,2,'sequential builds always have two units');
assert.ok(onset(parallel)>onset(staged),'sequential primary spools before a matched parallel pair');
const perUnit=(c,rpm)=>{
  const p=m.solveDynoPoint(c,rpm);
  return p.correctedAirLbMin/p.airLbMin;
};
for(const rpm of [2000,4000,5600]){
  const share=perUnit(staged,rpm)/perUnit(saab,rpm);
  assert.ok(Math.abs(perUnit(parallel,rpm)/perUnit(saab,rpm)-.5)<1e-6);
  assert.ok(rpm===2000?Math.abs(share-1)<1e-6:rpm===5600?Math.abs(share-.5)<1e-6:share>.5&&share<1);
}
console.log('PASS single, parallel and staged compressor flow');

const project={...saab,turboFamily:'medium',turboPart:'g25-550',compressorMap:'g25-550',
  turboSpoolStartRpm:undefined,turboSpoolFullRpm:undefined,turboBearing:'ball',targetBoostPsi:29};
const larger={...project,turboPart:'gtx3071r-gen2',compressorMap:'gtx3071r-gen2'};
assert.ok(onset(project)<onset(larger));
const output=c=>Math.max(...m.buildDynoSweep(c).map(p=>p.brakeHp));
const starved={...project,portInjectorCc:510,injectorBar:3};
assert.ok(output(starved)<output(project));
assert.ok(output({...starved,injectorBar:4})>output(starved));
assert.equal(output({...starved,portInjectorCc:1065}),output(project));
assert.equal(output({...starved,injectionType:'direct'}),output({...project,injectionType:'direct'}));
const restored=m.configForPreset({group:'saved',name:'Saab test',config:JSON.parse(JSON.stringify(starved))});
assert.equal(restored.turboPart,starved.turboPart);
assert.equal(restored.portInjectorCc,510);
assert.equal(output(restored),output(starved));
for(const p of m.presets.filter(p=>p.group==='tuner'))assert.ok(output(m.configForPreset(p))>0,p.name);
console.log('PASS port injector duty cap, differential pressure, hardware response, tune persistence, project builds');

for(const [id,part] of Object.entries(m.turboParts)){
  const base=m.sanitizeConfig({...saab,turboPart:id,turboBearing:part.bearing,
    turboFamily:part.ratedFlow<40?'small':part.ratedFlow>65?'large':'medium',
    turboSpoolStartRpm:undefined,turboSpoolFullRpm:undefined,targetBoostPsi:23.2,turbineAR:'small'});
  const sweep=m.buildDynoSweep(base);
  const max=k=>Math.max(...sweep.map(p=>p[k]));
  console.log(id,'hp',max('brakeHp').toFixed(1),'Nm',(1.355818*max('torqueLbFt')).toFixed(1),'psi',max('boostPsi').toFixed(1),'90%',onset(base),'cc',max('injectorCc').toFixed(1));
  assert.ok(sweep.every(p=>Number.isFinite(p.rotor.rpm)&&Number.isFinite(p.brakeHp)));
  assert.equal(base.turboPart,id);
  if(!['gtx3071r-gen2','g25-550'].includes(id))assert.equal(base.compressorMap,'generic');
  for(const [portInjectorCc] of m.portParts){
    const saved=m.sanitizeConfig(JSON.parse(JSON.stringify({...base,portInjectorCc})));
    assert.equal(saved.portInjectorCc,portInjectorCc);
    assert.equal(saved.turboPart,id);
    const rows=m.buildDynoSweep(saved);
    assert.ok(rows.every(p=>Number.isFinite(p.brakeHp)&&p.fuelFlowKgHr>=0));
  }
}
assert.equal(m.sanitizeConfig({...saab,turboPart:'constructor'}).turboPart,undefined);
assert.ok(output({...project,targetBoostPsi:42,portInjectorCc:630})<output({...project,targetBoostPsi:42,portInjectorCc:875}));
