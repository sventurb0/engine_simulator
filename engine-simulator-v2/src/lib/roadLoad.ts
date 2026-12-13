import {clamp} from './engineAudioPrimitives';

// Generic front-engine road car. Only the longitudinal dynamics are modelled.
export const ratios=[0,3.38,2.05,1.42,1.08,.86,.69] as const;
export type RoadState={
  gear:number; speed:number; engagement:number; transmittedNm:number;
  massKg:number; finalDrive:number; wheelRadius:number; brake:number;
};
export const newRoad=(gear=0):RoadState=>({
  gear,speed:0,engagement:0,transmittedNm:0,massKg:1450,finalDrive:3.75,wheelRadius:.31,brake:0
});
const rpmToRad=Math.PI/30;
export const wheelRatio=(road:RoadState)=>ratios[road.gear]*road.finalDrive/road.wheelRadius;
export const coupledRpm=(road:RoadState)=>road.speed*wheelRatio(road)/rpmToRad;

// Solve an impulse between the flywheel and the road mass. Clamping the
// impulse to clutch capacity allows slip on take-up without overshooting lock.
export function stepRoad(road:RoadState, rpm:number, torqueNm:number, inertia:number,
  idle:number, shiftCut:boolean, dt:number){
  const ratio=wheelRatio(road);
  const mass=road.massKg*1.035; // wheels and rotating parts
  const drag=.5*1.2*.67*road.speed**2;
  const rolling=road.massKg*9.81*.012*Math.min(1,road.speed*3);
  const brake=road.brake*road.massKg*7.5;
  const freeSpeed=Math.max(0,road.speed-dt*(drag+rolling+brake)/mass);
  const freeShaft=rpm*rpmToRad+dt*(torqueNm-.0015*rpm)/inertia;
  const bite=clamp((Math.max(rpm,coupledRpm(road))-idle)/580,0,1);
  const engagement=shiftCut||!ratio?0:Math.min(bite,road.engagement+dt/.17);
  const transfer=freeShaft-freeSpeed*ratio;
  // Dissipate transmission losses in the direction of power transfer.
  const through=transfer<0?ratio/.94:ratio*.94;
  const sync=transfer/(1/inertia+ratio*through/mass);
  const limit=engagement*dt*660;
  const impulse=clamp(sync,-limit,limit);
  const speed=Math.max(0,freeSpeed+impulse*through/mass);
  return {rpm:(freeShaft-impulse/inertia)/rpmToRad,
    road:{...road,speed,engagement,transmittedNm:dt>0?impulse/dt:0}};
}
