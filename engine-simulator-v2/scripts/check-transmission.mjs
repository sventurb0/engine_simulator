import {build} from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url).pathname;
const bundlePath=root+'node_modules/.cache/tx-test.mjs';
fs.mkdirSync(root+'node_modules/.cache',{recursive:true});
await build({stdin:{contents:fs.readFileSync(root+'src/EngineSimulatorV2.tsx','utf8')+'\nexport {boxes,setup,fit,count,pairings,isMatched} from "./lib/transmissions";export {schedule,changeGear,gearRatio,shiftCutTime} from "./lib/roadLoad";export {presets,rotaryPresets,dieselPresets,defaultConfig,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,configForPreset,resolveIdleRpm,newRoad,stepRoad,wheelRatio,coupledRpm};',loader:'tsx',resolveDir:root+'src'},tsconfig:root+'tsconfig.app.json',bundle:true,platform:'node',format:'esm',outfile:bundlePath});
const m=await import(bundlePath);
const config=name=>m.configForPreset([...m.presets,...m.dieselPresets,...m.rotaryPresets].find(p=>p.name===name));
const init=(c,t=m.setup(c),gear=1)=>({rpm:m.resolveIdleRpm(c),throttle:0,afr:13.1,ignitionDeg:24,road:m.newRoad(gear,t)});
const step=(c,r,pedal=1)=>m.stepRuntime(c,r,pedal,1/120);

const cars=[...m.presets,...m.rotaryPresets,...m.dieselPresets].map(m.configForPreset).filter(c=>c.applicationType==='car');
let matches=0,combinations=0;
for(const c of cars){
  const t=m.setup(c);
  assert.ok(m.boxes[t.id]);
  if(m.isMatched(t)){
    matches++;
    combinations+=m.pairings(c).length;
  }
  const r=step(c,init(c));
  assert.ok(Number.isFinite(r.rpm)&&Number.isFinite(r.road.wheelTorqueNm));
}
console.log(cars.length,'road engines,',matches,'with',combinations,'specific pairings');
assert.equal(matches,21);
for(const [name,id] of [['B234R','aero'],['M113 5.0','cl500'],['Golf R32 3.2 VR6','r32'],['F355 3.5','f355'],
  ['Volkswagen 1.9 TDI PD130','tdi'],['Cummins 6BT 5.9','ram'],['Mazda RX-7 13B-REW','fd']]){
  const c=config(name), t=m.setup(c);
  assert.equal(t.id,id);
  assert.ok(m.isMatched(t));
  const saved=m.configForPreset({group:'saved',name:'My tune',config:{...c,transmission:t}});
  assert.deepEqual(m.setup(saved),t);
}
const saab=config('B234R'),vw=config('Golf R32 3.2 VR6');
for(const [id,b] of Object.entries(m.boxes)){
  const t=m.fit(saab,id);
  let old=Infinity;
  for(let i=1;i<=m.count(b);i++){
    const r=m.newRoad(i,t),ratio=m.wheelRatio(r);
    assert.ok(ratio>0&&ratio<old,id+' overall ratios');
    old=ratio;
    r.speed=3000*Math.PI/30/ratio;
    assert.ok(Math.abs(m.coupledRpm(r)-3000)<1e-8);
    const neutral=m.changeGear(r,0,6000);
    assert.equal(m.wheelRatio(neutral),0);
    assert.equal(neutral.speed,r.speed);
    assert.equal(m.changeGear(neutral,m.count(b)+1,6000),neutral);
  }
}
const overall=(c,g)=>m.wheelRatio(init(c,m.setup(c),g).road)*m.setup(c).wheelRadius;
assert.ok(Math.abs(overall(saab,5)-2.54)<1e-8);
assert.ok(Math.abs(overall(vw,5)-3.708)<1e-8);
assert.ok(Math.abs(overall(config('M113 5.0'),1)-10.1238)<1e-8);
assert.equal(m.setup({...saab,transmission:{id:'constructor',massKg:0,finalDrive:Infinity}}).id,'aero');
assert.equal(m.setup({...saab,transmission:{id:'r32',finalDrive:0}}).finalDrive,4.8);
const fast={...init(saab).road,gear:5,speed:40};
assert.equal(m.changeGear(fast,1,saab.redline),fast);
for(const name of ['Golf R32 3.2 VR6','M113 5.0','Caterpillar C18']){
  const c=config(name);let r=init(c),changes=0,converter=1;
  for(let i=0;i<120*15;i++){
    const old=r.road;
    r=step(c,r);
    assert.ok(r.rpm<=c.redline&&r.road.speed>=0);
    if(old.gear!==r.road.gear){
      changes++;
      assert.ok(r.road.gear>old.gear,'no hunting');
      assert.ok(r.road.transmittedNm>0,'no open clutch on a power shift');
    }
    converter=Math.max(converter,r.road.converter);
  }
  assert.ok(changes>=2,name);
  if(name==='M113 5.0')assert.ok(converter>1.5);
  for(let i=0;i<120*14;i++)r=step(c,{...r,road:{...r.road,brake:1}},0);
  assert.equal(r.road.gear,1);
  assert.ok(r.road.speed<.1);
}
const f355=config('F355 3.5'),first=init(f355).road,second=m.changeGear(first,2,8500);
assert.equal(m.shiftCutTime(second),.195);
assert.equal(m.stepRoad(second,5000,250,.3,800,true,.01).road.transmittedNm,0);
const ninth={...init(saab,m.fit(saab,'lst'),9).road,speed:25};
assert.ok(m.schedule(ninth,m.coupledRpm(ninth),820,6200,1,1/120).gear<8);
let cvt=init(saab,m.fit(saab,'cvt'));
for(let i=0;i<120*12;i++)cvt=step(saab,cvt);
assert.ok(cvt.road.variable<1.8&&cvt.road.variable>.42&&cvt.road.gear===1&&cvt.rpm>5000);
console.log('PASS ratios, saved setups, kickdown, shift continuity, automatic braking, CVT and overspeed protection');
const chassis={...saab,transmission:{...m.setup(saab),massKg:1410,wheelRadius:.308}};
for(const id of ['r32','m3d','m58','r28','r25','hp70','r154','w58','magnum','zf320','z']){
  const t=m.fit(chassis,id);
  assert.equal(t.id,id);
  assert.equal(t.massKg,1410);
  assert.equal(t.wheelRadius,.308);
  assert.equal(t.finalDrive,m.boxes[id].final);
}
console.log('PASS swap comparison retains tyre radius and vehicle mass');
