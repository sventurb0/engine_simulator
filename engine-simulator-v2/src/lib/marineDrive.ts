import type {RuntimeState, SimConfig, SolvePoint} from '../EngineSimulatorV2';
import {angularAccelerationRpmS,bmepPsiFromTorque,powerHpFromTorque,throttleAfterStep,WATTS_PER_HP,fuelProperties,NM_PER_LBFT,PA_PER_PSI} from './powertrainMath';

type Stage='stopped'|'cranking'|'catching'|'running'|'coasting';
export type MarineState={
  state:Stage; time:number; turns:number; firing:number; starterSpeed:number;
  neutral:boolean; coupling:number;
};
export type MarineOutput=MarineState & {propTorque:number; load:number; drag:number};
const unit=(n:number)=>Math.max(0,Math.min(1,n));
export function marineState(state:Stage='running',neutral=false):MarineState{
  return {state,neutral,time:0,turns:0,starterSpeed:0,
    coupling:neutral||state==='cranking'||state==='stopped'?0:1,firing:state==='running'?1:0};
}
export function switchMarine(r:RuntimeState,start:boolean):RuntimeState {
  const prev=r.marine??marineState();
  const rolling=start&&prev.state==='coasting'&&r.rpm>75;
  const marine=marineState(start?(rolling?'catching':'cranking'):'coasting',prev.neutral);
  if(!start||rolling){
    marine.coupling=prev.coupling;
    marine.turns=prev.turns;
  }
  if(rolling){marine.time=.38;marine.firing=.68;}
  return {...r,marine,rpm:start&&!rolling?0:r.rpm,throttle:0,shift:0,held:false};
}

// Propeller torque follows shaft speed squared. The fitted reference is
// independent of subsequent changes to mixture, timing and engine parts.
export function marinePoint(c:SimConfig,r:RuntimeState,idle:number,q:SolvePoint,full:SolvePoint,ratedTorque:number):SolvePoint {
  const s=r.marine??marineState(),rpm=Math.max(0,r.rpm),speed=unit(rpm/idle);
  const rated=c.marineRatedRpm??c.redline;
  const load=(c.marinePropLoad??1)*s.coupling;
  const propTorque=ratedTorque*load*(rpm/rated)**2;
  const hot=c.marineCombustion==='hot_bulb';
  const friction=q.frictionTorqueLbFt;
  const pumpMax=q.ambientKpa*q.dispL/((c.engineCycle==='two'?2:4)*Math.PI*NM_PER_LBFT);
  const drag=Math.min(ratedTorque*.56,friction*.76+(hot?0:pumpMax*.39)+ratedTorque*(hot?.16:.042));
  // Govern around idle by changing delivered charge. Above idle a closed
  // throttle gives negative torque, including in neutral with no water load.
  const excess=unit((rpm-idle)/(.48*idle));
  const closed=ratedTorque*load*(idle/rated)**2*(1-excess)-drag*.74*excess;
  // The lever meters charge between the governed stop and the actual
  // wide-open curve. Small outboards need a larger fraction just to idle.
  const opening=unit(r.throttle)**(hot?.94:.78);
  // At the speed limit, trim surplus torque to the real connected load.
  // In neutral the motor only has to overcome its own losses.
  const requested=closed+(full.torqueLbFt-closed)*opening;
  const trim=r.held?0:unit((rpm/c.redline-.96)/.04);
  const demand=requested-Math.max(0,requested-propTorque)*trim;
  const torqueLbFt=demand*s.firing;
  const unlit=s.firing===0;
  const charge=unit((demand+friction+pumpMax)/Math.max(.01,full.torqueLbFt+friction+pumpMax));
  const manifold=hot?q.ambientKpa:unlit?q.mapKpa:full.mapKpa*charge;
  const mapKpa=q.ambientKpa+(manifold-q.ambientKpa)*speed;
  const pumping=hot?0:pumpMax*Math.max(0,1-mapKpa/q.ambientKpa);
  const indicatedHp=Math.max(0,powerHpFromTorque((demand+friction+pumping)*s.firing,rpm)+q.driveLossHp*s.firing);
  const fuelScale=indicatedHp/Math.max(.0001,full.indicatedHp);
  const fuelFlowKgHr=full.fuelFlowKgHr*fuelScale;
  const brakeHp=powerHpFromTorque(torqueLbFt,rpm);
  const flow=speed*mapKpa/Math.max(1,q.mapKpa);
  return {...q,rpm,brakeHp,torqueLbFt,indicatedHp,fuelFlowKgHr,mapKpa,
    limiterActive:!unlit&&trim>.85&&requested>propTorque,
    boostPsi:Math.max(0,(mapKpa-q.ambientKpa)*1000/PA_PER_PSI),
    marine:{...s,propTorque,load:load*(rpm/rated)**2,drag},
    eventHz:q.eventHz*rpm/Math.max(1,q.rpm),fuelCut:unlit&&hot,ignitionCut:unlit&&!hot,
    brakeThermalEfficiency:indicatedHp>0?Math.max(0,brakeHp)*WATTS_PER_HP/(Math.max(1,fuelFlowKgHr/3600*fuelProperties(c.fuelType).lowerHeatingValue)):0,
    bmepPsi:bmepPsiFromTorque(torqueLbFt,q.dispL)/(c.engineCycle==='two'?2:1),
    shaftSignal:q.shaftSignal*speed,cfm:q.cfm*flow,airLbMin:q.airLbMin*flow,correctedAirLbMin:q.correctedAirLbMin*flow,
    driveLossHp:q.driveLossHp*speed,residualFlow:unlit?0:q.residualFlow,injectorCc:full.injectorCc*fuelScale,
    pumpingTorqueLbFt:pumping};
}

export function stepMarine(c:SimConfig,r:RuntimeState,pedal:number,dt:number,idle:number,q:SolvePoint):RuntimeState{
  const prev=r.marine??marineState();
  if(prev.state==='stopped')return r;
  const s={...prev,time:prev.time+dt,turns:prev.turns+r.rpm*dt/60};
  const {propTorque,drag}=q.marine!;
  const hot=c.marineCombustion==='hot_bulb',small=q.dispL<.4;
  const shaft=(c.flywheelInertiaKgM2??.6)+q.dispL*.07;
  const inertia=shaft+s.coupling*q.dispL*.092;
  const groups=c.marineFiring==='paired' && (c.engineLayout==='i2'||c.engineLayout==='flat2') ? .5 : 1;
  const compression=Math.cos(2*Math.PI*s.turns*groups*q.eventHz*60/Math.max(1,r.rpm));
  let rpm=r.rpm,throttle=0;
  const engaged=!s.neutral && s.state!=='cranking' && (s.state!=='catching'||s.time>.35);
  s.coupling+=((engaged?1:0)-s.coupling)*(1-Math.exp(-dt/.22));
  if(s.state==='cranking'){
    // A warmed hot bulb is rocked up to compression. The smallest
    // outboards get one quick pull, larger launches turn on a starter.
    const duration=hot?2.1:small?.55:1.02+.32*Math.sqrt(inertia);
    const u=unit(s.time/duration);
    const speed=hot?.46+.48*Math.sin(2*Math.PI*u)**2:small?.18+.92*Math.sin(Math.PI*u):.86;
    const crank=Math.min(idle*.62,small?430:165);
    rpm+=(crank*speed*(1-.21*compression)-rpm)*(1-Math.exp(-dt/(small?.042:.11)));
    s.starterSpeed=unit(rpm/crank);
    if(u>=1){s.state='catching';s.time=0;s.firing=.36;}
  }else if(s.state==='catching'){
    const u=unit(s.time/(.78+.31*Math.sqrt(inertia)));
    s.starterSpeed*=Math.exp(-dt/.08);
    s.firing=.36+.64*Math.sqrt(u);
    const flare=idle*(1+.22*Math.sin(u*Math.PI)-.09*compression*(1-u));
    rpm+=(flare-rpm)*(1-Math.exp(-dt*(small?10:5)));
    if(u===1){s.state='running';s.time=0;s.starterSpeed=0;}
  }else if(s.state==='coasting'){
    const compressionDrag=drag*(1+.71*compression/(1+rpm/idle));
    rpm-=angularAccelerationRpmS(propTorque+compressionDrag,inertia)*dt;
    if(rpm<Math.min(18,idle*.1)){rpm=0;s.state='stopped';s.coupling=0;}
  }else{
    throttle=throttleAfterStep(r.throttle,pedal,dt);
    const delta=angularAccelerationRpmS(q.torqueLbFt-propTorque,inertia)*dt;
    rpm=r.held?rpm:Math.max(idle,Math.min(c.redline,rpm+delta));
  }
  return {...r,rpm,throttle,marine:s};
}
