import {clamp} from './engineAudioPrimitives';
import {axle,boxes,count,type Transmission} from './transmissions';

export type RoadState=Transmission & {
  gear:number; speed:number; engagement:number; transmittedNm:number; brake:number;
  change:number; cooldown:number; variable:number; wheelTorqueNm:number; converter:number;
};
export const newRoad=(gear=0,setup:Transmission={id:'road',automatic:false,origin:'',massKg:1450,finalDrive:3.75,wheelRadius:.31}):RoadState=>({
  ...setup,gear,speed:0,engagement:0,transmittedNm:0,brake:0,change:0,cooldown:0,
  variable:boxes[setup.id].gears[0],wheelTorqueNm:0,converter:1
});
const rpmToRad=Math.PI/30;
export function gearRatio(r:RoadState){
  const b=boxes[r.id];
  return !r.gear?0:b.kind==='cvt'?r.variable:b.gears[r.gear-1]??0;
}
export const wheelRatio=(r:RoadState)=>gearRatio(r)*axle(boxes[r.id],r.finalDrive,r.gear)/r.wheelRadius;
export const coupledRpm=(r:RoadState)=>r.speed*wheelRatio(r)/rpmToRad;
const interrupted=(r:RoadState)=>['manual','amt'].includes(boxes[r.id].kind);

export function changeGear(r:RoadState,gear:number,redline:number){
  const b=boxes[r.id];
  if(gear<0||gear>count(b)||!Number.isInteger(gear)||gear===r.gear||gear&&r.change>0)return r;
  const change=r.gear&&gear?b.shift:0;
  const next={...r,gear,change,cooldown:change+.34,engagement:!gear||interrupted(r)?0:r.engagement,
    transmittedNm:0,wheelTorqueNm:0};
  return coupledRpm(next)>redline-100?r:next;
}
export const shiftCutTime=(r:RoadState)=>interrupted(r)?r.change:0;

// Run before the engine solver. Single-clutch changes unload the shaft;
// clutch-to-clutch changes request only a temporary reduction in torque.
export function schedule(r:RoadState,rpm:number,idle:number,redline:number,pedal:number,dt:number,limit=redline){
  const b=boxes[r.id];
  if(!r.gear||!r.automatic)return r;
  if(b.kind==='cvt'){
    const target=idle+(limit-idle)*(.135+.77*pedal**1.55);
    const shaft=Math.max(1,r.speed/r.wheelRadius*r.finalDrive/rpmToRad);
    const desired=clamp(target/shaft,b.gears[1],b.gears[0]);
    const variable=r.variable+clamp(desired-r.variable,-1.65*dt,2.6*dt);
    return {...r,variable};
  }
  if(r.cooldown>0)return r;
  const ceiling=idle+(limit-idle)*(.29+.66*pedal);
  const floor=idle+(limit-idle)*(.055+.27*pedal**2);
  const speed=coupledRpm(r);
  // Use road speed for kickdown and guard against shifting on converter slip.
  if(r.gear>1&&(speed<floor||b.kind==='multi'&&pedal>.84&&speed<ceiling*.68)){
    let gear=r.gear;
    while(gear>1&&coupledRpm({...r,gear:gear-1})<ceiling*.96){
      gear--;
      if(b.kind!=='multi'||pedal<.65)break;
    }
    return changeGear(r,gear,redline);
  }
  if(r.gear<count(b)&&rpm>=ceiling&&speed>ceiling*.88&&pedal>.015&&
    coupledRpm({...r,gear:r.gear+1})>floor*1.04)return changeGear(r,r.gear+1,redline);
  return r;
}

// Solve an impulse between the flywheel and the road mass. Limiting the
// impulse to clutch capacity allows take-up without overshooting lock.
export function stepRoad(road:RoadState,rpm:number,torqueNm:number,inertia:number,
  idle:number,shiftCut:boolean,dt:number,pedal=1){
  const ratio=wheelRatio(road),b=boxes[road.id];
  const mass=road.massKg*1.035;
  const drag=.5*1.2*.67*road.speed**2;
  const rolling=road.massKg*9.81*.012*Math.min(1,road.speed*3);
  const brake=road.brake*road.massKg*7.5;
  const freeSpeed=Math.max(0,road.speed-dt*(drag+rolling+brake)/mass);
  const changing=road.change>0&&!interrupted(road);
  const trim=changing&&torqueNm>0?(b.kind==='auto'?.76:b.kind==='multi'?.88:.55):1;
  const freeShaft=rpm*rpmToRad+dt*(torqueNm*trim-.0015*rpm)/inertia;
  const slip=clamp(1-coupledRpm(road)/Math.max(rpm,1),0,1);
  const fluid=b.kind==='auto'&&slip>.08&&torqueNm>0;
  const converter=fluid?1+.88*slip**2:1;
  const bite=clamp((Math.max(rpm,coupledRpm(road))-idle)/(fluid?1250:580),0,1);
  const parked=interrupted(road)&&pedal<.01&&road.speed<.05;
  const engagement=shiftCut||parked||!ratio?0:Math.min(bite,road.engagement+dt/(b.kind==='amt'?.1:.17));
  const transfer=freeShaft-freeSpeed*ratio;
  const through=transfer<0?ratio/.94:ratio*.94*converter;
  const sync=transfer/(1/inertia+ratio*through/mass);
  const capacity=Math.max(660,Math.abs(torqueNm)*1.3,road.massKg*.27);
  const limit=engagement*dt*capacity*(changing?.72:fluid?.72:1);
  const impulse=clamp(sync,-limit,limit);
  const speed=Math.max(0,freeSpeed+impulse*through/mass);
  const transmittedNm=dt>0?impulse/dt:0;
  return {rpm:(freeShaft-impulse/inertia)/rpmToRad,
    road:{...road,speed,engagement,transmittedNm,converter,wheelTorqueNm:transmittedNm*through*road.wheelRadius,
      change:Math.max(0,road.change-dt),cooldown:Math.max(0,road.cooldown-dt)}};
}
