import {turboParts} from './turboBoost';
import type {SimConfig} from '../EngineSimulatorV2';
import {clamp} from './engineAudioPrimitives';

const relax=(a:number,b:number,dt:number,tau:number)=>a+(b-a)*-Math.expm1(-dt/tau);
export type Heat = { water:number; oil:number; wall:number; exhaust:number; intake:number };
export const startingHeat=(ambient:number,cold=false):Heat=>cold?
  {water:ambient,oil:ambient,wall:ambient,exhaust:ambient,intake:ambient}:
  {water:88,oil:94,wall:112,exhaust:410,intake:ambient};

// Lumped thermal masses. The time constants and equilibrium temperatures
// are estimates. Heat soak rises at low speed and clears with fresh charge.
export function advanceHeat(h:Heat,ambient:number,load:number,speed:number,
  firing:boolean,late:number,dt:number):Heat{
  const q=firing?clamp(load,0,1.45):0;
  const water=relax(h.water,ambient+(firing?68+9*q:35),dt,firing?135:310);
  const oil=relax(h.oil,water+6+20*q,dt,190);
  const wall=relax(h.wall,water+12+78*q,dt,22);
  const exhaust=relax(h.exhaust,ambient+60+(firing?260+420*q+2.3*Math.max(0,late):0),dt,1.8);
  const intake=relax(h.intake,ambient+Math.max(0,wall-ambient)*.23/(1+speed/25+q*6),dt,12/(1+5*q));
  return {water,oil,wall,exhaust,intake};
}

export type Rotor = {
  rpm:number; gate:number; pipePsi:number; headPsi:number; release:number;
  flutter:number; massFlow:number; efficiency:number; turbineW:number; compressorW:number;
};

// Per parallel turbo. Infer tip speed from the isentropic work at the requested
// pressure ratio. Family diameters, work coefficient and inertia are estimates.
export function rotorStep(c:SimConfig,old:Rotor|undefined,target:number,ambientPsi:number,
  inletK:number,throttle:number,disp:number,rpm:number,exhaustC:number,lit:boolean,dt:number):Rotor {
  const diameter=c.turboPart?turboParts[c.turboPart].diameter:{small:.052,medium:.062,large:.076}[c.turboFamily];
  const inertia=.000012*(diameter/.062)**5;
  const flow=old?.massFlow??disp*.001*rpm/120*1.1/(c.turboCount??1);
  const eff=clamp(old?.efficiency??.7,.40,.9);
  const speedFactor=60/(Math.PI*diameter);
  const work=(psi:number)=>1005*inletK*((1+psi/ambientPsi)**(2/7)-1)/eff;
  const targetSpeed=Math.min(220000,speedFactor*Math.sqrt(work(target)/.58));
  const energy=(speed:number)=>.5*inertia*(speed*Math.PI/30)**2;
  const goal=energy(targetSpeed);
  const kinetic=old?energy(old.rpm):goal;
  const error=goal-kinetic;
  const load=clamp((old?.headPsi??target)/Math.max(1,target),0,1.5);
  const gate=relax(old?.gate??0,lit?clamp((load-.72)*1.65,0,1):0,dt,.06);
  const gasPower=lit?flow*1100*(exhaustC+273.15)*.21*(.18+.82*throttle):0;
  const friction=kinetic*(c.turboBearing==='ball'?.8:1.55);
  // An equilibrium controller preserves the calibrated loaded boost envelope.
  // Exhaust enthalpy limits additional energy available to accelerate the shaft.
  const compressorW=flow*work(Math.min(target,old?.headPsi??target));
  const drag=friction+compressorW;
  const reserve=Math.max(0,gasPower*(1-.65*gate)*(c.turbineAR==='small'?1.08:c.turbineAR==='large'?.91:1)-friction);
  const response=(c.turboBearing==='ball'?.078:.145)*(diameter/.062)**2;
  const added=error>0?Math.min(reserve,error/response):-Math.min(drag,(-error)/(c.turboBearing==='ball'?.38:.26));
  const turbineW=lit?Math.max(0,drag+added):0;
  const next=clamp(kinetic+(turbineW-drag)*dt,0,energy(220000));
  const shaft=Math.sqrt(2*next/inertia)*30/Math.PI;
  const headPsi=ambientPsi*((1+.58*(shaft/speedFactor)**2*eff/(1005*inletK))**3.5-1);
  const closing=clamp(((old?.pipePsi??target)-target)/Math.max(1,ambientPsi*.3),0,1);
  const bypass=c.chargeReleaseMode!=='none';
  const release=relax(old?.release??0,bypass?closing:0,dt,closing>.05?.012:.115);
  const flutter=relax(old?.flutter??0,bypass?0:closing*(1-c.antiSurge),dt,.055);
  const litres=c.chargePipeL??(c.intercoolerType==='large_fmic'?6.2:3.4);
  const tau=clamp(.0012*litres/Math.max(.02,flow),.014,.22);
  const pipePsi=relax(old?.pipePsi??target,Math.min(target,headPsi),dt,
    closing>0?.085/(1+4*release):tau);
  return {rpm:shaft,gate,pipePsi,headPsi,release,flutter,massFlow:flow,efficiency:eff,turbineW,compressorW};
}

// Port wetting conserves fuel mass. A closed injector can leave a decaying
// film for the exhaust without producing positive work during cut-off.
export function portFuel(c:SimConfig,previous:number|undefined,command:number,cold:number,dt:number){
  const wet={carb:.27,tbi:.19,port:.11,dual:.055,direct:.008}[c.injectionType]*(1+.7*cold);
  const tau=.14+.42*cold;
  const film=previous??command*wet*tau;
  const next=relax(film,command*wet*tau,dt,tau);
  const supply=dt>0?command+(film-next)/dt:command*(1-wet)+film/tau;
  return {film:next,supply:Math.max(0,supply)};
}
