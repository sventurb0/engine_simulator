import { EngineAcousticModel } from "../src/lib/engineAcousticProcessor.js";
import { build } from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url).pathname;
const bundlePath = root + 'node_modules/.cache/diesel-test.mjs';
fs.mkdirSync(root + 'node_modules/.cache', { recursive: true });
await build({
  stdin: {
    contents:
      fs.readFileSync(root + 'src/EngineSimulatorV2.tsx', 'utf8') +
      '\nexport {createEngineAssembly} from "./lib/engineAssemblyScene";export {planAssembly} from "./lib/engineAssembly";export {dieselProfile,dieselLayouts} from "./lib/diesel";export {releaseDyno,stepRundown,resolveIdleRpm,presets,rotaryPresets,boatPresets,planePresets,diesels,dieselPresets,configForPreset,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,brakeDemand,brakeTestSeconds,NM_PER_LBFT,WATTS_PER_HP};',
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

const near = (a,b,tolerance=.001) => assert.ok(Math.abs(a-b)<=tolerance, `${a} vs ${b}`);
function render(c, points, rate) {
  const engine = new EngineAcousticModel(rate);
  const components = m.dieselProfile(c);
  return points.map(q=>{
    engine.update({active:true,components,rpm:q.rpm,diesel:q.diesel,shaftRpm:q.shaftSignal*components.turboRpm});
    const before = engine.events;
    const channels = Array.from({length:5},()=>new Float32Array(rate));
    engine.render(channels);
    near(engine.events-before,q.eventHz,1);
    for (const channel of channels) assert.ok(channel.every(Number.isFinite));
    return Math.sqrt(channels[0].reduce((sum,s)=>sum+s*s,0)/rate);
  });
}
assert.equal(m.dieselPresets.length,16);
const originals=m.dieselPresets.filter(p=>['pd130','sixbt','c18'].includes(p.config.dieselId));
assert.equal(originals.length,3);
for(const preset of originals) {
  const c=m.configForPreset(preset), d=m.diesels[c.dieselId];
  const sweep=m.buildDynoSweep(c);
  near(Math.max(...sweep.map(q=>q.torqueLbFt))*m.NM_PER_LBFT,d.peakNm);
  near(Math.max(...sweep.map(q=>q.brakeHp))*m.WATTS_PER_HP,d.ratedW);
  assert.ok(sweep.every(q=>q.lambda>=1.189 && q.brakeThermalEfficiency<=d.eta));
  assert.equal(m.sanitizeConfig(JSON.parse(JSON.stringify(c))).dieselId,c.dieselId);
  const idle={rpm:d.idle,throttle:0,afr:14,ignitionDeg:0};
  const warm=m.solvePoint(c,idle);
  near(warm.boostPsi,0);
  const cold=m.solvePoint(c,{...idle,rpm:d.idle+90,heat:{oil:20,intake:20}});
  assert.ok(cold.diesel.mg>0 && cold.diesel.delayMs>warm.diesel.delayMs);
  const coast=m.solvePoint(c,{...idle,rpm:d.rated});
  assert.ok(coast.fuelCut && coast.torqueLbFt<0 && !coast.diesel.mg);
  const full=m.solveDynoPoint(c,d.peakRpm);
  assert.ok(m.solveDynoPoint({...c,dieselFuel:.8},d.peakRpm).torqueLbFt<full.torqueLbFt);
  assert.ok(m.solveDynoPoint({...c,dieselTiming:5},d.peakRpm).torqueLbFt<full.torqueLbFt);
  let rt={...idle,rpm:1500,held:true,loadTest:0};
  const points=[];
  for(let i=1;i<=m.brakeTestSeconds*120+1;i++){
    rt=m.stepRuntime(c,rt,0,1/120);
    assert.equal(rt.rpm,1500);
    if([3,6,9,12,15,18].includes(i/120)) {
      const q=m.solvePoint(c,rt);
      near(q.diesel.load,m.brakeDemand(i/120-.1),.002);
      near(q.eventHz,d.cylinders*12.5);
      points.push(q);
    }
  }
  assert.equal(rt.loadTest,undefined);
  for(let i=1;i<5;i++) {
    assert.ok(points[i].diesel.mg>points[i-1].diesel.mg);
    assert.ok(points[i].boostPsi>points[i-1].boostPsi);
  }
  assert.ok(points[5].boostPsi>0 && points[5].boostPsi<1);
  for(const rate of [44100,48000]){
    const levels=render(c,points,rate);
    for(let i=1;i<5;i++)assert.ok(levels[i]>levels[i-1]);
    assert.ok(levels[5]<levels[1]);
  }
  console.log('PASS',d.name,'ratings, cold idle, fuel cut, tuning, held speed, load steps and audio cadence');
}

// Use the Drive integrator for start, free acceleration, governor and lift.
// Test cut on independent acoustic buses as brake power falls below zero.
for (const preset of originals) {
  const c=m.configForPreset(preset), d=m.diesels[c.dieselId];
  const fit=parts=>m.sanitizeConfig({...c,...parts});
  const at=(parts,rpm=d.rated)=>m.solveDynoPoint(fit(parts),rpm);
  const start={rpm:0,throttle:0,afr:14,ignitionDeg:0,dieselStart:0};
  let rt=start, fireTime, peak=0;
  for(let i=0;i<480;i++){
    rt=m.stepRuntime(c,rt,0,1/120);
    const q=m.solvePoint(c,rt);
    if(q.diesel.cranking)assert.equal(q.diesel.mg,0);
    if(q.diesel.mg>0)fireTime??=i/120;
    peak=Math.max(peak,rt.rpm);
  }
  assert.ok(fireTime>.3 && fireTime<1.1 && peak>d.idle);
  assert.ok(rt.dieselStart===undefined && Math.abs(rt.rpm-d.idle)<85);
  let rated;
  rt={...rt,rpm:d.idle};
  for(let i=0;i<480;i++){
    rt=m.stepRuntime(c,rt,1,1/120);
    if(rt.rpm>=d.rated)rated??=i/120;
  }
  assert.ok(c.dieselId==='c18'?rated>1&&rated<1.7:rated<.85);
  const governed=m.solvePoint(c,rt);
  assert.ok(governed.rpm>d.rated && governed.rpm<d.limit);
  for(let i=0;i<115;i++)rt=m.stepRuntime(c,rt,0,1/120);
  const coast=m.solvePoint(c,rt);
  assert.ok(coast.fuelCut && coast.brakeHp<0 && coast.rpm>d.idle);
  const voice=new EngineAcousticModel();
  for(const q of [governed,coast]) {
    voice.update({components:m.dieselProfile(c),rpm:q.rpm,active:true,diesel:q.diesel,fuelCut:q.fuelCut});
    const channels=Array.from({length:5},()=>new Float32Array(48000));
    voice.render(channels);
    for(const a of channels.slice(0,3)){
      const rms=Math.sqrt(a.slice(24000).reduce((s,v)=>s+v*v,0)/24000);
      assert.ok(rms>.003 && rms<.55, c.dieselId+' RPM '+q.rpm+' bus RMS '+rms);
    }
    if(q.fuelCut)assert.equal(voice.lastPulseAmplitude,0);
  }
  const base=at({});
  assert.ok(at({dieselNozzle:'plus'}).diesel.mg>base.diesel.mg);
  assert.ok(at({dieselPump:'sport'}).torqueLbFt>base.torqueLbFt);
  assert.ok(at({intercoolerType:'none'}).chargeTempC>base.chargeTempC);
  assert.ok(at({dieselTurbo:'quick'}).boostPsi<base.boostPsi);
  assert.ok(at({dieselCam:'high'}).ve>base.ve);
  assert.ok(at({porting:65}).airLbMin>base.airLbMin);
  assert.ok(at({runnerLength:'long'}).ve<base.ve);
  assert.ok(at({airCleaner:'open_filter'}).ve>base.ve);
  assert.ok(at({headerType:'equal'}).torqueLbFt>base.torqueLbFt);
  assert.ok(at({exhaustType:'race'}).torqueLbFt>base.torqueLbFt);
  assert.ok(at({bore:d.bore+1}).dispL>base.dispL);
  assert.ok(at({compressionRatio:d.compression-1}).diesel.delayMs>base.diesel.delayMs);
  const startBoost=parts=>{
    const test=fit(parts);
    let s={rpm:d.peakRpm,throttle:0,held:true,afr:14,ignitionDeg:0};
    for(let i=0;i<50;i++)s=m.stepRuntime(test,s,1,1/120);
    return s.charge.headPsi;
  };
  assert.ok(startBoost({turboBearing:'ball'})>startBoost({turboBearing:'journal'}));
  assert.ok(startBoost({turboArchitecture:'vgt'})>startBoost({turboArchitecture:'single'}));
  const tuned=fit({dieselFlywheel:'light',dieselTurbo:'flow',dieselPump:'race',headerType:'equal',
    dieselNozzle:'race',dieselCam:'high',runnerLength:'short',airCleaner:'open_filter',porting:80,
    intercoolerType:'water_air',turboBearing:'ball',turboArchitecture:'twinscroll',exhaustType:'race'});
  assert.ok(tuned.flywheelInertiaKgM2<c.flywheelInertiaKgM2);
  assert.deepEqual(m.sanitizeConfig(JSON.parse(JSON.stringify(tuned))),tuned);
  console.log('PASS', d.name, 'starter, free rev, governor, coast audio, part swaps and save round trip');
}

// A dyno release inherits speed and charge, then runs independently of the
// plotted sweep. Even stand, idle and propeller loads must converge to idle.
for(const p of [...m.dieselPresets, ...m.rotaryPresets, m.planePresets[0],
  m.boatPresets[0], ...m.presets.filter(p=>['B234R','Chevrolet LS3 6.2'].includes(p.name))]){
  const c={...m.configForPreset(p),dynoRollerInertia:0,dynoBrakeLoad:0};
  const idle=m.resolveIdleRpm(c),full=m.solveDynoPoint(c,c.redline);
  let rt=m.releaseDyno(c,c.redline);
  near(rt.rpm,c.redline);
  near(rt.charge.headPsi,full.headPsi);
  for(let i=0;i<120*17 && rt.rpm>idle;i++){
    const next=m.stepRundown(c,rt,1/120);
    assert.ok(next.rpm<rt.rpm && next.rpm>=idle && rt.rpm-next.rpm<c.redline*.01,p.name);
    rt=next;
  }
  near(rt.rpm,idle);
}
console.log('PASS diesel, petrol, Wankel, marine and aircraft dyno rundown');

for(const p of originals){
  const c=m.configForPreset(p),d=m.diesels[c.dieselId];
  const enabled=m.sanitizeConfig({...c,compressionBrake:true});
  const rt={rpm:d.rated,throttle:0,afr:14,ignitionDeg:0};
  const coast=m.solvePoint(c,rt),braked=m.solvePoint(enabled,rt);
  const loaded=m.solveDynoPoint(c,d.rated);
  near(m.solveDynoPoint(enabled,d.rated).brakeHp,loaded.brakeHp);
  near(braked.diesel.mg,0);
  for(const patch of [{held:true},{shift:.1},{rpm:d.idle+50},{throttle:.25},{dieselStart:0}]){
    near(m.solvePoint(enabled,{...rt,...patch}).diesel.brakeNm,0);
  }
  const level=q=>{
    const engine=new EngineAcousticModel();
    engine.update({components:m.dieselProfile(c),rpm:q.rpm,active:true,fuelCut:q.fuelCut,
      diesel:{...q.diesel,held:true},shaftRpm:0});
    const channels=Array.from({length:5},()=>new Float32Array(48000));
    engine.render(channels);
    assert.ok(channels.every(bus=>bus.every(Number.isFinite)));
    if(q.fuelCut)assert.equal(engine.lastPulseAmplitude,0);
    return channels.map(bus=>Math.sqrt(bus.slice(24000).reduce((s,v)=>s+v*v,0)/24000));
  };
  const off=level(coast),on=level(braked),pull=level(loaded);
  // Mechanical and air paths must persist independently of output power.
  assert.deepEqual(off,level({...coast,diesel:{...coast.diesel,load:1}}));
  assert.ok(off[2]>pull[2]*.25 && off[0]>pull[0]*.12);
  if(d.cylinders===6){
    assert.ok(braked.diesel.brakeNm>0 && on[0]>off[0]*1.1);
    near((coast.torqueLbFt-braked.torqueLbFt)*m.NM_PER_LBFT,braked.diesel.brakeNm);
    assert.ok(m.stepRuntime(enabled,rt,0,1/120).rpm<m.stepRuntime(c,rt,0,1/120).rpm);
  }else{
    assert.equal(enabled.compressionBrake,false);
    assert.deepEqual(on,off);
  }
  console.log('PASS',p.name,'motored noise and compression-release interlocks');
}

// Every donor has its own manufacturer anchors. Also exercise the same build
// with all available crank arrangements, not just the ones in the catalogue.
const stock=m.configForPreset(originals[0]);
function inspect(c,model=false){
  const plan=m.planAssembly(c), profile=m.dieselProfile(c);
  const q=m.solveDynoPoint(c,1500);
  near(q.dispL,Math.PI*c.bore*c.bore*c.stroke*plan.count/4e6);
  near(q.eventHz,12.5*plan.count);
  assert.equal(profile.cylinders,plan.count);
  assert.deepEqual(m.sanitizeConfig(JSON.parse(JSON.stringify(c))),c);
  if(profile.sides)for(const cylinder of plan.cylinders){
    const slot=Math.round(cylinder.firing/plan.cycle*plan.count);
    near(profile.sides[slot],2*cylinder.bank/(plan.bankCount-1)-1);
  }
  if(model){
    const scene=m.createEngineAssembly(c,{colour:'#942534',cover:'ribbed'});
    let injectors=0;
    scene.root.traverse(o=>{
      if(o.userData.role==='diesel-injection')injectors+=o.userData.injectors;
      assert.notEqual(o.userData.role,'ignition-harness');
      if(o.geometry)assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    });
    scene.dispose();
    assert.equal(injectors,plan.count,c.engineLayout);
  }
  const modelAudio=new EngineAcousticModel();
  modelAudio.update({components:profile,rpm:q.rpm,active:true,diesel:q.diesel,shaftRpm:profile.turboRpm*q.shaftSignal});
  const buses=Array.from({length:5},()=>new Float32Array(24000));
  modelAudio.render(buses);
  near(modelAudio.events,q.eventHz/2,1);
  assert.ok(buses.every(x=>x.every(Number.isFinite)));
  assert.ok(buses[0].some(v=>Math.abs(v)>.005));
  if(profile.sides)assert.ok(buses[0].some((v,i)=>Math.abs(v-buses[3][i])>.001));
  if(c.induction!=='turbo')assert.ok(buses[4].every(v=>v===0));
  return buses[0];
}
for(const preset of m.dieselPresets){
  const c=m.configForPreset(preset),d=m.diesels[c.dieselId],sweep=m.buildDynoSweep(c);
  near(Math.max(...sweep.map(q=>q.torqueLbFt))*m.NM_PER_LBFT,d.peakNm);
  near(Math.max(...sweep.map(q=>q.brakeHp))*m.WATTS_PER_HP,d.ratedW);
  assert.ok(sweep.every(q=>q.lambda>=1.189 && q.brakeThermalEfficiency<=d.eta));
  let rt={rpm:0,throttle:0,dieselStart:0,afr:14,ignitionDeg:0};
  for(let i=0;i<600;i++)rt=m.stepRuntime(c,rt,0,1/120);
  assert.equal(rt.dieselStart,undefined,preset.name);
  assert.ok(Math.abs(rt.rpm-d.idle)<90);
  for(let i=0;i<720;i++)rt=m.stepRuntime(c,rt,1,1/120);
  assert.ok(rt.rpm>d.rated&&rt.rpm<d.limit,preset.name+' governed at '+rt.rpm);
  for(let i=0;i<90;i++)rt=m.stepRuntime(c,rt,0,1/120);
  assert.ok(m.solvePoint(c,rt).fuelCut,preset.name);
  inspect(c,true);
}
console.log('PASS',m.dieselPresets.length,'diesel ratings, starters, governors, 3D fuel systems and overrun');
const fit=patch=>m.sanitizeConfig({...stock,...patch});
for(const engineLayout of m.dieselLayouts){
  const c=fit({engineLayout});
  inspect(c,true);
  const q=m.solveDynoPoint(c,1900);
  // The revolving nine has an open shaft feed. Compare like induction.
  const perFour=engineLayout==='rotary9'?m.solveDynoPoint(fit({induction:'na'}),1900).torqueLbFt*m.NM_PER_LBFT:310;
  near(q.torqueLbFt*m.NM_PER_LBFT,perFour*m.planAssembly(c).count/4);
  if(engineLayout==='rotary9')assert.equal(q.boostPsi,0);
}
assert.notDeepEqual(inspect(fit({engineLayout:'v8',v8Crank:'flatplane'})),inspect(fit({engineLayout:'v8'})));
for(const dieselInjection of ['rail','indirect','unit','mechanical']){
  for(const induction of ['turbo','na','supercharger']){
    const c=fit({dieselInjection,induction,turboCount:2,bore:97,stroke:110,engineLayout:'flat6',
      valvesPerCylinder:5,valvetrainLayout:'dohc',idleRpm:665,redline:3900,compressionRatio:17});
    const q=m.solveDynoPoint(c,2600);
    assert.equal(q.boostPsi>0,induction!=='na');
    assert.equal(q.driveLossHp>0,induction==='supercharger');
    assert.equal(q.diesel.pilot>0,['rail','unit'].includes(dieselInjection));
    assert.equal(m.resolveIdleRpm(c),665);
    assert.equal(m.buildDynoSweep(c).at(-1).rpm,c.redline);
    inspect(c);
  }
}
console.log('PASS',m.dieselLayouts.length,'diesel layouts, all injection systems and induction types');

// An industrial-scale overbore on a compact donor used to leave the starter
// latched. Exercise both size limits and the donor bore with every air path.
let builds=0;
for(const p of m.dieselPresets){
  const base=m.configForPreset(p);
  for(const [bore,stroke] of [[55,55],[175,210],[base.bore,base.stroke]]){
    for(const engineLayout of ['single','v12'])for(const induction of ['na','turbo','supercharger']){
      const c=m.sanitizeConfig({...base,bore,stroke,engineLayout,induction});
      assert.ok(m.buildDynoSweep(c).every(q=>Number.isFinite(q.brakeHp)&&Number.isFinite(q.eventHz)&&q.diesel.mg>=0));
      let rt={rpm:0,throttle:0,dieselStart:0,afr:14,ignitionDeg:0};
      for(let i=0;i<1200&&rt.dieselStart!==undefined;i++)rt=m.stepRuntime(c,rt,0,1/120);
      assert.equal(rt.dieselStart,undefined,p.name+' '+engineLayout+' '+induction);
      builds++;
    }
  }
}
console.log('PASS',builds,'diesel geometry, aspiration and starter combinations');
