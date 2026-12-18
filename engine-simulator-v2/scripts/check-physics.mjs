import {build} from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url).pathname;
const bundlePath=root+'node_modules/.cache/engine-physics-test.mjs';
fs.mkdirSync(root+'node_modules/.cache',{recursive:true});
await build({stdin:{contents:fs.readFileSync(root+'src/EngineSimulatorV2.tsx','utf8')+'\nexport {presets,defaultConfig,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,atmosphere};',loader:'tsx',resolveDir:root+'src'},tsconfig:root+'tsconfig.app.json',bundle:true,platform:'node',format:'esm',outfile:bundlePath});
const mathPath=root+'node_modules/.cache/engine-math-test.mjs';
await build({entryPoints:[root+'src/lib/powertrainMath.ts'],bundle:true,platform:'node',format:'esm',outfile:mathPath});
const m=await import(bundlePath), u=await import(mathPath);
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
close(u.powerHpFromTorque(100,u.HP_RPM_FACTOR),100);
close(u.torqueFromPowerHp(100,u.HP_RPM_FACTOR),100);
// Four-stroke: 100 N m in 1 litre corresponds to 4*pi*100/0.001 Pa.
close(u.bmepPsiFromTorque(100/u.NM_PER_LBFT,1)*u.PA_PER_PSI,4*Math.PI*100/0.001,1e-6);
assert.ok(u.ignitionEfficiency(24,24)>u.ignitionEfficiency(4,24));
assert.ok(u.ignitionEfficiency(24,24)>u.ignitionEfficiency(44,24));
const c={...m.defaultConfig,induction:'na',humidity:0,ambientTemp:20,altitude:0};
const reference=m.solveDynoPoint(c,4000);
const conditions=[['heat',{ambientTemp:45}],['altitude',{altitude:3000}],['humidity',{humidity:1}]];
for(const [name,change] of conditions){const p=m.solveDynoPoint({...c,...change},4000);assert.ok(p.airLbMin<reference.airLbMin,name+' airflow');assert.ok(p.brakeHp<reference.brakeHp,name+' power');}
const runtime={rpm:4000,throttle:1,afr:reference.targetAfr/14.7*14.7,ignitionDeg:reference.ignitionDeg};
for(const ignitionDeg of [0,45]) assert.ok(m.solvePoint(c,{...runtime,ignitionDeg}).brakeHp<reference.brakeHp,'timing penalty '+ignitionDeg);
for(const afr of [8,20])assert.ok(m.solvePoint(c,{...runtime,afr}).brakeHp<reference.brakeHp,'mixture penalty '+afr);
const wet=m.solveDynoPoint({...c,fuelType:'e85'},4000);
assert.ok(wet.targetAfr<reference.targetAfr,'E85 actual AFR');
assert.ok(wet.injectorCc>reference.injectorCc*1.25,'E85 fuel volume');
for(const induction of ['turbo','supercharger']){const p=m.solvePoint({...c,induction},{...runtime,throttle:0});close(p.boostPsi,0);close(p.pr,1);if(induction==='supercharger')close(p.driveLossHp,0);}
const boost={...c,induction:'turbo',wastegateBasePsi:14,boostControl:0.7};
const cooled=m.solveDynoPoint({...boost,intercoolerType:'large_fmic',icCoreSize:1},5000);
const hot=m.solveDynoPoint({...boost,intercoolerType:'none'},5000);
assert.ok(cooled.chargeTempC<hot.chargeTempC,'intercooling heat');assert.ok(cooled.brakeHp>hot.brakeHp,'intercooling power');
const scLow=m.solveDynoPoint({...c,induction:'supercharger'},2500),scHigh=m.solveDynoPoint({...c,induction:'supercharger'},5500);
assert.ok(scHigh.driveLossHp>scLow.driveLossHp,'blower drive scales with airflow');
// Signed net torque must allow deceleration above the old 8% throttle threshold.
const loaded={...c,dynoBrakeLoad:60};const prev={rpm:5000,throttle:0.15,afr:13.1,ignitionDeg:24};
assert.ok(m.stepRuntime(loaded,prev,0.15,1/120).rpm<prev.rpm,'brake can slow engine');
assert.ok(m.stepRuntime({...c,dynoBrakeLoad:0}, {...prev,throttle:1},1,1/120).rpm>prev.rpm,'unloaded WOT accelerates');
// Exponential throttle response is invariant to the chosen step subdivision.
close(u.throttleAfterStep(u.throttleAfterStep(0,1,0.05),1,0.05),u.throttleAfterStep(0,1,0.1));
// Hold the same shaft speed to separate the pressure transient from acceleration.
const turboConfig = {...boost, turboSpoolStartRpm:1700, turboSpoolFullRpm:3200};
const held = {rpm:4000, throttle:0, afr:13.1, ignitionDeg:24};
const run = (cfg, initial, pedal, steps) => {
  let state = initial;
  for(let i=0;i<steps;i++) state={...m.stepRuntime(cfg,state,pedal,1/120),rpm:held.rpm};
  return state;
};
const early = run(turboConfig,held,1,30);
const earlyPoint = m.solvePoint(turboConfig,early);
const instant = m.solvePoint(turboConfig,{...early,charge:undefined});
assert.ok(earlyPoint.boostPsi>0 && earlyPoint.boostPsi<instant.boostPsi,'stored head delays boost');
const settled = run(turboConfig,early,1,600);
const settledPoint = m.solvePoint(turboConfig,settled);
close(settledPoint.boostPsi,m.solvePoint(turboConfig,{...held,throttle:1}).boostPsi,1e-5);
const lift = run(turboConfig,settled,0,55);
const coast = m.solvePoint(turboConfig,lift);
assert.ok(coast.fuelCut && coast.torqueLbFt<0 && coast.headPsi>0,'rotor coasts during engine braking');
for(const key of ['fuelFlowKgHr','injectorCc','indicatedHp','boostPsi']) close(coast[key],0);
assert.ok(m.solvePoint(turboConfig,{...lift,rpm:1600}).fuelCut,'cut persists through dead band');
assert.ok(!m.solvePoint(turboConfig,{...lift,rpm:1300}).fuelCut,'idle recovery');
assert.ok(!m.solvePoint({...turboConfig,injectionType:'carb'},lift).fuelCut);
const reopened = run(turboConfig,lift,1,30);
assert.ok(m.solvePoint(turboConfig,reopened).boostPsi>earlyPoint.boostPsi,'faster response after brief lift');
const small={...c,intakePlenumL:.5},large={...c,intakePlenumL:6};
assert.ok(m.solvePoint(small,run(small,held,1,12)).mapKpa>m.solvePoint(large,run(large,held,1,12)).mapKpa);
const twins=m.solveDynoPoint({...turboConfig,turboCount:2},4000);
// A second unit can change available boost. Verify the split at actual airflow.
const single=m.solveDynoPoint(turboConfig,4000);
close(twins.correctedAirLbMin*2/twins.airLbMin,single.correctedAirLbMin/single.airLbMin);
assert.ok(twins.boostPsi<single.boostPsi,'less exhaust flow per unit at high demand');
// Below both limits the original half-flow check should hold exactly.
const lowBoost={...turboConfig,wastegateBasePsi:5,targetBoostPsi:9};
close(m.solveDynoPoint({...lowBoost,turboCount:2},4000).correctedAirLbMin*2,
  m.solveDynoPoint(lowBoost,4000).correctedAirLbMin);
console.log('PASS: turbo rise, steady convergence, coast, fuel cut, reopening, plenum and twin flow.');
let checked=0;
// Transient systems share the same state in the live solver and the audio controls.
const dynamicsPath=root+'node_modules/.cache/engine-drive-test.mjs';
await build({entryPoints:[root+'src/lib/driveDynamics.ts'],bundle:true,platform:'node',format:'esm',outfile:dynamicsPath});
const d=await import(dynamicsPath);
fs.unlinkSync(dynamicsPath);
for(const injectionType of ['carb','port','tbi','direct','dual']){
 let film=0,injected=0,delivered=0;
 for(let tick=0;tick<480;tick++){
  const command=tick<120?.01:0;
  const flow=d.portFuel({...c,injectionType},film,command,1,1/120);
  film=flow.film;injected+=command/120;delivered+=flow.supply/120;
  if(tick===120)assert.ok(flow.supply>0,'film evaporates after closing');
 }
 close(injected,delivered+film,1e-10);
}
const chilled={...held,heat:d.startingHeat(20,true)};
const warm=m.solvePoint(c,{...held,heat:d.startingHeat(20)});
const cold=m.solvePoint(c,chilled);
assert.ok(cold.cold>warm.cold&&cold.frictionTorqueLbFt>warm.frictionTorqueLbFt);
const heating=run(c,chilled,.55,1200).heat;
assert.ok(heating.exhaust>heating.wall&&heating.wall>heating.water&&heating.water>heating.oil&&heating.oil>20);
assert.ok(earlyPoint.rotor.rpm<settledPoint.rotor.rpm&&settledPoint.rotor.rpm>coast.rotor.rpm&&coast.rotor.rpm>0);
assert.ok(earlyPoint.rotor.turbineW>0&&settledPoint.rotor.gate>earlyPoint.rotor.gate);
assert.ok(run({...turboConfig,chargePipeL:1},held,1,25).charge.rotor.pipePsi>run({...turboConfig,chargePipeL:10},held,1,25).charge.rotor.pipePsi);
const valve=chargeReleaseMode=>run({...turboConfig,chargeReleaseMode,antiSurge:0},settled,0,12).charge.rotor;
assert.ok(valve('none').flutter>0&&valve('none').release===0);
assert.ok(valve('recirc').release>0&&valve('recirc').flutter===0);
for(const limitMode of ['fuel','spark']){
 const conf={...turboConfig,injectionType:'port',limitMode};
 const near={...settled,rpm:conf.redline-25};
 const limited=m.solvePoint(conf,near);
 assert.ok(limited.limiterActive&&limited.indicatedHp===0);
 assert.equal(limited.fuelCut,limitMode==='fuel');
 assert.equal(limited.ignitionCut,limitMode==='spark');
 const falling=m.stepRuntime(conf,near,1,1/120);
 assert.ok(falling.rpm<near.rpm);
 assert.ok(!m.solvePoint(conf,{...falling,rpm:conf.redline-200}).limiterActive);
}
let shift={...settled,shift:.16};
assert.ok(m.solvePoint(turboConfig,shift).ignitionCut);
for(let i=0;i<20;i++)shift=m.stepRuntime(turboConfig,shift,1,1/120);
assert.ok(shift.rpm<.85*settled.rpm&&!m.solvePoint(turboConfig,shift).ignitionCut);
console.log('PASS: film mass conservation, warm-up, rotor dynamics, release, limiter and shift recovery.');
for(const preset of m.presets.filter(p=>p.group==='factory')){
 const config=m.sanitizeConfig({...m.defaultConfig,...preset.config});
 for(const row of m.buildDynoSweep(config)){
  const raw=m.solveDynoPoint(config,row.rpm);assert.deepEqual(row,raw,'dyno shares raw solver');
  close(row.brakeHp,u.powerHpFromTorque(row.torqueLbFt,row.rpm));
  close(row.bmepPsi,u.bmepPsiFromTorque(row.torqueLbFt,row.dispL));
  const losses=u.powerHpFromTorque(row.frictionTorqueLbFt+row.pumpingTorqueLbFt,row.rpm)+row.driveLossHp;
  close(row.indicatedHp-losses,row.brakeHp);
  assert.ok(row.brakeThermalEfficiency>=0&&row.brakeThermalEfficiency<0.5,'bounded efficiency');
  assert.ok(row.injectorCc>0&&row.fuelFlowKgHr>0,'fuel requirement');checked++;
 }
}
const odd=m.buildDynoSweep({...c,redline:6537});assert.equal(odd.at(-1).rpm,6537,'include exact redline');
console.log(`PASS: units, energy balance, weather, fuel blends, mixture/timing, intercooling, blower losses, signed acceleration and ${checked} shared dyno points across 241 engines.`);
fs.unlinkSync(bundlePath);fs.unlinkSync(mathPath);
