import type {RuntimeState, SimConfig, SolvePoint} from '../EngineSimulatorV2';
import {clamp} from './engineAudioPrimitives';
import {NM_PER_LBFT, powerHpFromTorque} from './powertrainMath';
import {advanceHeat, startingHeat} from './driveDynamics';
import {stepRoad} from './roadLoad';

export type PetrolCycle = {
  state:'stopped'|'cranking'|'catching'|'settling'|'coasting';
  time:number; turns:number; firing:number; starterSpeed:number; relight:boolean;
};

export function switchPetrol(r:RuntimeState,start:boolean):RuntimeState {
  // A second start on the stationary test stand replays the sequence. Re-keying
  // during rundown uses the remaining rotation, including any wheel drive.
  const replay=start&&!r.petrol;
  const rpm=replay?0:r.rpm;
  const relight=start&&rpm>=200;
  return {...r,rpm,throttle:0,held:false,shift:0,charge:replay?undefined:r.charge,
    petrol:{state:start?(relight?'catching':'cranking'):(rpm>0?'coasting':'stopped'),
      time:0,turns:0,firing:relight ? .45:0,starterSpeed:0,relight}};
}

export function petrolPoint(r:RuntimeState,q:SolvePoint):SolvePoint {
  const {rpm,petrol}=r;
  const speed=rpm/q.rpm, firing=petrol!.firing, flow=firing*speed;
  // Gas properties are evaluated at the bottom of the calibrated map. Volume
  // flow and event frequency, however, follow actual shaft speed down to zero.
  const torque=q.torqueLbFt*firing;
  return {...q,rpm,petrol,eventHz:q.eventHz*speed,torqueLbFt:torque,
    brakeHp:powerHpFromTorque(torque,rpm),bmepPsi:q.bmepPsi*firing,
    indicatedHp:q.indicatedHp*flow,driveLossHp:q.driveLossHp*speed,
    fuelFlowKgHr:q.fuelFlowKgHr*flow,injectorCc:q.injectorCc*flow,residualFlow:q.residualFlow*flow,
    mapKpa:q.ambientKpa+(q.mapKpa-q.ambientKpa)*speed,boostPsi:q.boostPsi*speed,
    cfm:q.cfm*speed,airLbMin:q.airLbMin*speed,correctedAirLbMin:q.correctedAirLbMin*speed,
    shaftSignal:q.shaftSignal*speed,rotor:q.rotor&&{...q.rotor,massFlow:q.rotor.massFlow*speed}};
}

export function stepPetrol(c:SimConfig,r:RuntimeState,q:SolvePoint,idle:number,eventsPerTurn:number,dt:number):RuntimeState {
  const s=r.petrol!, rotary=c.engineLayout==='rotary2', carb=c.injectionType==='carb';
  const inertia=(c.flywheelInertiaKgM2??.18)+q.dispL*.07;
  const fastIdle=idle+Math.round(330*q.cold);
  const turns=s.turns+r.rpm*dt/60;
  const wave=Math.sin(2*Math.PI*eventsPerTurn*turns);
  const size=q.dispL/(eventsPerTurn*(rotary?1:2));
  const compression=clamp(size*c.compressionRatio/6,.45,1.8);
  const motor=(rotary?310:clamp(298-65*compression-8*q.dispL,155,270))*(1-.19*q.cold);
  const droop=rotary ? .045:clamp(.18*compression/Math.sqrt(eventsPerTurn),.06,.26);
  let {state,firing,starterSpeed}=s, time=s.time+dt;
  let torque=0,disengage=false;
  if(state==='cranking'){
    disengage=true;
    // Short solenoid throw, then a geared motor with decreasing torque as
    // shaft speed rises. Compression imposes a periodic load on the starter.
    if(time>.065){
      const target=motor*(1-droop*wave);
      torque=(target-r.rpm)*inertia*Math.PI/30/(.055+.10*inertia);
      starterSpeed=clamp(r.rpm/motor,0,1.2);
    }
    const prime=(carb?2.65:rotary?3.15:1.65)+q.cold*(carb?1.7:1.05)+(rotary?(c.porting??0)*.009:0);
    if(turns>=prime){state='catching';time=0;firing=.2;}
  }else if(state==='catching'||state==='settling'){
    const duration=s.relight ? .15:.31+.28*inertia+.16*q.cold+(carb ? .16:0);
    const progress=clamp(time/duration,0,1);
    firing=state==='settling'?1:1-(s.relight ? .55:.8)*(1-progress)**2;
    if(r.rpm>motor*1.16||time>.14)starterSpeed=0;
    disengage=!s.relight&&r.rpm<fastIdle;
    const flare=(carb ? .31:rotary ? .40:.48)*idle+90*q.cold;
    const target=fastIdle+(state==='catching'?flare:0);
    // Idle air initially opens wide, then closes as the engine catches.
    const response=state==='catching' ? .105+.11*inertia:.26+.20*inertia;
    torque=(target-r.rpm)*firing*inertia*Math.PI/30/response;
    torque*=1+.55*wave*(1-progress);
    if(s.relight&&r.rpm>fastIdle)torque=q.torqueLbFt*NM_PER_LBFT;
    if(progress===1&&state==='catching'&&!s.relight){state='settling';time=0;}
  }else if(r.rpm>0){
    // The dyno rollers are disconnected. Bearings and pumping work absorb
    // flywheel energy, with individual compressions distinct on the last turn.
    const resistance=(q.frictionTorqueLbFt+q.pumpingTorqueLbFt)*NM_PER_LBFT;
    torque=-resistance*(1+droop*4*wave*clamp(1-r.rpm/idle,0,1))-.002*r.rpm;
  }
  const vehicle=r.road&&stepRoad(r.road,r.rpm,torque,inertia,fastIdle,disengage,dt);
  const rpm=clamp(vehicle?.rpm??r.rpm+torque/inertia*30/Math.PI*dt,0,c.redline-25);
  if(state==='coasting'||state==='stopped')state=rpm>0?'coasting':'stopped';
  const running=s.relight&&time>=.15 || state==='settling'&&(Math.abs(rpm-fastIdle)<6||time>1.7);
  const initial=r.heat??startingHeat(c.ambientTemp);
  const heat=firing?advanceHeat(initial,c.ambientTemp,q.densityRatio*.8,
    vehicle?vehicle.road.speed*3.6:c.vehicleSpeedKph,true,q.timingRetard,dt)
    : coolPetrol(initial,c.ambientTemp,dt);
  return {...r,rpm:running?Math.max(fastIdle,rpm):rpm,road:vehicle?.road,heat,shift:0,
    petrol:running?undefined:{...s,state,time,turns,starterSpeed,firing}};
}

// Unlike brief overrun, parking with the key off can cool all the way to ambient.
function coolPetrol(h:ReturnType<typeof startingHeat>,ambient:number,dt:number){
  const cool=(t:number,tau:number)=>ambient+(t-ambient)*Math.exp(-dt/tau);
  return {oil:cool(h.oil,1100),water:cool(h.water,800),wall:cool(h.wall,480),
    intake:cool(h.intake,90),exhaust:cool(h.exhaust,42)};
}
