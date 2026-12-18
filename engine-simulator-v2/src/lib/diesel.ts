import { MAX_BOOST_PSI } from './turboBoost';
import type { EnginePreset, SimConfig, RuntimeState, SolvePoint } from '../EngineSimulatorV2';
import { clamp, smoothStep, engineLayouts, cylinderOrder } from './engineAudioPrimitives';
import { KG_S_TO_LB_MIN, NM_PER_LBFT, PA_PER_PSI, WATTS_PER_HP, bmepPsiFromTorque } from './powertrainMath';

// Two published warm, full-load anchors per installation. Intermediate shape,
// boost, governor, inertia, thermal and injection parameters are estimates.
// Nameplate ratings are separate from estimated installation parameters.
const source = {'polo': 'https://www.volkswagen-newsroom.com/en/motor-versions-polo-4-profile-19151',
  'touareg': 'https://www.volkswagen-newsroom.com/en/engine-versions-touareg-1-profile-19717',
  'bmw': 'https://www.press.bmwgroup.com/united-kingdom/article/attachment/T0015383EN_GB/31740#page=11',
  'ford': 'https://www.fordservicecontent.com/Ford_Content/Catalog/service_tip_files/Replaced_67CTB03_MCS6720.pdf#page=7',
  'volvo': 'https://www.volvocars.com/uk/support/car/s80/13w46/article/d24bb7d1e21ec6e4c0a801e801cf6114_510652ac31fe5b38c0a801e8014486bc_051b13e2c4f62dc7c0a801e8002ae137/',
  'subaru': 'https://www.subaru.co.jp/en/news/archives/press/2008/08_09_05e.html',
  'audi': 'https://www.audi.de/dam/nemo/customer-area/more-information/predecessor-models_neu/pdf/2013/q7/q7/audi_q7_v12_tdi_-_6.0_tdi_368_kw_quattro_tiptronic_6--7-sitzer.pdf#page=1',
  'cat': 'https://www.cat.com/en_US/products/new/power-systems/industrial/industrial-diesel-engines-lesser-regulated-non-regulated/18397141.html',
  'oc': 'https://engine.kubota.com/en/products/product_pdf/119_pdf_1.pdf#page=2',
  'z': 'https://engine.kubota.com/en/products/product_pdf/2_pdf_2.pdf#page=2',
  'd': 'https://engine.kubota.com/en/products/product_pdf/11_pdf_1.pdf#page=2'} as const;
type DieselSpec = {
  name:string; make:string; system:string; source:string;
  layout:SimConfig['engineLayout']; injection:'mechanical'|'unit'|'rail'|'indirect';
  head:SimConfig['valvetrainLayout']; drive:SimConfig['camDrive']; valves:2|4;
  bore:number; stroke:number; compression:number; idle:number; limit:number;
  peakNm:number; peakRpm:number; ratedW:number; rated:number; inertia:number;
  boost:number; spool:number; turboRpm:number; pilot:number; delay:number; eta:number; idleFraction:number;
  twins?:boolean; vgt?:boolean; heavy?:boolean;
};
function catalogue<T extends Record<string, DieselSpec>>(data:T){
  return Object.fromEntries(Object.entries(data).map(([id,d])=>
    [id,{...d,cylinders:engineLayouts[d.layout].cylinders}])) as Record<keyof T,DieselSpec & {cylinders:number}>;
}
const compact={make:'Kubota',system:'Mechanical pump · indirect injection',injection:'indirect',
  head:'ohv',drive:'gear',valves:2,compression:23,idle:1000,limit:3950,rated:3600,peakRpm:2600,
  boost:0,spool:.23,turboRpm:178000,pilot:0,delay:.81,eta:.36,idleFraction:.68} as const;
const rail={system:'Common rail',injection:'rail',head:'dohc',drive:'chain',valves:4,vgt:true,
  pilot:.115,delay:.52,eta:.44,idleFraction:.48,spool:.31,turboRpm:158000,idle:780,limit:4900} as const;
const unit={system:'Cam-driven unit injectors',injection:'unit',head:'sohc',drive:'gear',valves:2,
  vgt:true,pilot:.085,delay:.59,eta:.43,idleFraction:.5,spool:.35,turboRpm:146000,idle:820,limit:4600} as const;
export const diesels = catalogue({
  pd130: {
    name:'Volkswagen 1.9 TDI PD130', make:'Volkswagen', system:'Cam-driven unit injectors',
    source:'https://xr793.com/wp-content/uploads/2022/12/2004-VW-Golf-Estate-UK.pdf#page=19',
    layout:"i4",injection:"unit",head:"sohc",drive:"belt",vgt:true, bore:79.5, stroke:95.5, compression:19, valves:2, idle:900, limit:4900,
    peakNm:310, peakRpm:1900, ratedW:96000, rated:4000, inertia:.29,
    boost:21, spool:.26, turboRpm:164000, pilot:.095, delay:.57, eta:.434, idleFraction:.43,
  },
  sixbt: {
    name:'Cummins 6BT 5.9', make:'Cummins', system:'Mechanical VE pump · 12 valves',
    source:'https://www.cummins.com/en-eu/news/2016/04/12/follow-liter-evolution-cummins-59l-67l-pickup-engine',
    layout:"i6",injection:"mechanical",head:"ohv",drive:"gear", bore:102, stroke:120, compression:17, valves:2, idle:835, limit:2950,
    peakNm:400*NM_PER_LBFT, peakRpm:1700, ratedW:160*WATTS_PER_HP, rated:2500, inertia:1.12,
    boost:16, spool:.53, turboRpm:111000, pilot:0, delay:.86, eta:.408, idleFraction:.57,
  },
  c18: {
    name:'Caterpillar C18', make:'Caterpillar', system:'745C · electronic unit injection',
    source:'https://s7d2.scene7.com/is/content/Caterpillar/C10382183#page=18',
    layout:"i6",injection:"unit",head:"ohv",drive:"gear",heavy:true, bore:145, stroke:183, compression:16, valves:4, idle:600, limit:2150,
    peakNm:2558, peakRpm:1200, ratedW:370000, rated:1700, inertia:14.5,
    boost:24, spool:.77, turboRpm:76000, pilot:.046, delay:.72, eta:.451, idleFraction:.51,
  },
  oc60:{...compact,name:'Kubota OC60-E3',source:source.oc,layout:'single',bore:72,stroke:68,
    idle:1150,peakNm:13.2,ratedW:4500,inertia:.065},
  z482:{...compact,name:'Kubota Z482-E3B',source:source.z,layout:'i2',bore:67,stroke:68,
    peakNm:29.7,ratedW:9900,inertia:.115},
  d902:{...compact,name:'Kubota D902-E3B',source:source.d,layout:'i3',bore:72,stroke:73.6,
    peakNm:56.1,ratedW:18500,inertia:.19},
  polo:{...unit,name:'Volkswagen Polo 1.4 TDI',make:'Volkswagen',source:source.polo,layout:'i3',drive:'belt',
    bore:79.5,stroke:95.5,compression:19.5,peakNm:155,peakRpm:1600,ratedW:51000,rated:4000,
    boost:14,spool:.21,inertia:.22,idle:900,limit:4800,vgt:false},
  ee20:{...rail,name:'Subaru Impreza 2.0D EE20',make:'Subaru',source:source.subaru,layout:'flat4',
    bore:86,stroke:86,compression:16.3,peakNm:350,peakRpm:1800,ratedW:110000,rated:3600,
    boost:23,inertia:.32,limit:4650},
  r5:{...unit,name:'Volkswagen Touareg 2.5 R5 TDI',make:'Volkswagen',source:source.touareg,layout:'i5',
    bore:81,stroke:95.5,compression:18,peakNm:400,peakRpm:2000,ratedW:128000,rated:3500,
    boost:23,inertia:.43},
  d5:{...rail,name:'Volvo S80 2.4 D5',make:'Volvo',source:source.volvo,layout:'i5',drive:'belt',
    bore:81,stroke:93.15,compression:16.5,peakNm:420,peakRpm:1500,ratedW:158000,rated:4000,
    boost:25,inertia:.38,twins:true},
  n57:{...rail,name:'BMW 330d 3.0',make:'BMW',source:source.bmw,layout:'i6',
    bore:84,stroke:90,compression:16.5,peakNm:520,peakRpm:1750,ratedW:180000,rated:4000,
    boost:25,inertia:.47},
  v6tdi:{...rail,name:'Volkswagen Touareg 3.0 V6 TDI',make:'Volkswagen',source:source.touareg,layout:'v6',
    bore:83,stroke:91.4,compression:17,peakNm:500,peakRpm:1750,ratedW:165000,rated:4000,
    boost:24,inertia:.5},
  powerstroke:{...rail,name:'Ford 6.7 Power Stroke V8',make:'Ford',source:source.ford,layout:'v8',
    head:'ohv',drive:'gear',bore:99,stroke:108,compression:15.2,peakNm:1050*NM_PER_LBFT,
    peakRpm:1600,ratedW:475*WATTS_PER_HP,rated:2600,boost:34,inertia:1.55,idle:670,limit:3400,
    spool:.44,turboRpm:116000,pilot:.081},
  v10tdi:{...unit,name:'Volkswagen Touareg 5.0 V10 TDI',make:'Volkswagen',source:source.touareg,layout:'v10',
    bore:81,stroke:95.5,compression:18,peakNm:750,peakRpm:2000,ratedW:230000,rated:3750,
    boost:22,inertia:.86,twins:true},
  q7:{...rail,name:'Audi Q7 6.0 V12 TDI',make:'Audi',source:source.audi,layout:'v12',
    bore:83,stroke:91.4,compression:16,peakNm:1000,peakRpm:1750,ratedW:368000,rated:3750,
    boost:26,inertia:1.04,twins:true,idle:730,limit:4600},
  c32:{name:'Caterpillar C32',make:'Caterpillar',source:source.cat,layout:'v12',
    system:'Industrial · electronic unit injection',injection:'unit',head:'ohv',drive:'gear',valves:4,
    bore:145,stroke:162,compression:16.5,peakNm:6166,peakRpm:1400,ratedW:1007000,rated:2100,
    boost:32,inertia:27,twins:true,heavy:true,idle:600,limit:2350,spool:.74,turboRpm:81000,
    pilot:.04,delay:.72,eta:.452,idleFraction:.5},
});
export type DieselId = keyof typeof diesels;
export const dieselPresets:EnginePreset[] = (Object.keys(diesels) as DieselId[]).map(dieselId=>{
  const d=diesels[dieselId];
  return {
    name:d.name,manufacturer:d.make,group:'diesel',source:d.source,referenceRpm:d.rated,
    referenceHp:d.ratedW/WATTS_PER_HP, nominalLitres:Math.PI/4*d.bore*d.bore*d.stroke*d.cylinders/1e6,
    config:{dieselId,applicationType:'car',engineLayout:d.layout,dieselInjection:d.injection,bore:d.bore,stroke:d.stroke,
      compressionRatio:d.compression, valvesPerCylinder:d.valves, valvetrainLayout:d.head,v8Crank:'crossplane',vvtMode:'none',liftSystem:'none',camAggression:.44,liftSwitchRpm:Math.round(.62*d.rated),blockMaterial:'iron',
      induction:d.boost?'turbo':'na',turboCount:d.twins?2:1,turboFamily:d.heavy?'large':d.bore<=82?'small':'medium',
      turboArchitecture:d.vgt?'vgt':'single', turboBearing:'journal', airCleaner:'airbox',
      dieselTurbo:'stock',dieselNozzle:'stock',dieselPump:'stock',dieselCam:'stock',dieselFlywheel:'stock',
      intercoolerType:d.boost?'small_fmic':'none',runnerLength:'medium',headerType:'cast',
      injectionType:'direct',idleRpm:d.idle,redline:d.limit,flywheelInertiaKgM2:d.inertia,
      blowerType:'roots',superchargerDriveRatio:2,scBoostCap:10,turbineAR:'medium',chargePipeL:3.4,icCoreSize:.76,boostOnsetBias:0,boostTaperBias:0,audioModel:'acoustic',dynoBrakeLoad:0,dynoRollerInertia:0,
      calibrationEnabled:false,camDrive:d.drive, exhaustType:'street',
      turboLoudness:.62,chargeReleaseMode:'none',limitMode:'fuel'},
  };
});

// A donor supplies the reference torque per cylinder. Keep the dimensions
// and layout of the actual build through subsequent part swaps and imports.
export const dieselLayouts=Object.keys(engineLayouts) as SimConfig['engineLayout'][];
export const dieselSystems={mechanical:'Mechanical direct injection',indirect:'Mechanical indirect injection',
  unit:'Unit injectors',rail:'Common rail'};
export function pilotFraction(c:SimConfig){
  const d=diesels[c.dieselId!], system=c.dieselInjection??d.injection;
  if(system==='mechanical'||system==='indirect')return 0;
  return c.dieselPilot??(system===d.injection?d.pilot:system==='rail'?.115:.073);
}
export function dieselSpeeds(c:SimConfig){
  const d=diesels[c.dieselId!];
  const rated=Math.round(d.rated*c.redline/d.limit);
  const peakRpm=clamp(Math.round(d.peakRpm*c.redline/d.limit),c.idleRpm+50,rated-50);
  return {rated,peakRpm};
}
export function dieselInertia(c:Partial<SimConfig>,d:DieselSpec & {cylinders:number}){
  const cylinders=engineLayouts[c.engineLayout!].cylinders;
  return d.inertia*cylinders/d.cylinders*(c.bore!/d.bore)**2*(c.stroke!/d.stroke)**1.6*
    ({light:.68,stock:1,heavy:1.36})[c.dieselFlywheel??'stock'];
}
export function fitDiesel(c:Partial<SimConfig>, preset:EnginePreset): Partial<SimConfig> {
  const base=preset.config,d=diesels[base.dieselId!];
  const pick=<const T extends string>(v:unknown, choices:readonly T[], fallback:T):T=>
    choices.includes(v as T)?v as T:fallback;
  const dieselFlywheel=pick(c.dieselFlywheel,['light','stock','heavy'],'stock');
  const dieselTurbo=pick(c.dieselTurbo,['quick','stock','flow'],'stock');
  const bounded=(v:number|undefined,stock:number,lo:number,hi:number)=>Number.isFinite(v)?clamp(v!,lo,hi):stock;
  const engineLayout=pick(c.engineLayout,dieselLayouts,d.layout);
  const cylinders=engineLayouts[engineLayout].cylinders;
  const bore=bounded(c.bore,d.bore,55,175),stroke=bounded(c.stroke,d.stroke,55,210);
  const redline=bounded(c.redline,d.limit,1800,6500);
  const dieselInjection=pick(c.dieselInjection,['mechanical','indirect','unit','rail'],d.injection);
  return {...c,...base,dieselFlywheel,dieselTurbo,engineLayout,bore,stroke,redline,dieselInjection,
    idleRpm:bounded(c.idleRpm,d.idle,450,Math.min(1300,redline*.55)),
    compressionBrake:cylinders>=6 && c.compressionBrake===true,
    compressionRatio:bounded(c.compressionRatio,d.compression,13,25),
    valvesPerCylinder:c.valvesPerCylinder && [2,3,4,5].includes(c.valvesPerCylinder)?c.valvesPerCylinder:d.valves,
    valvetrainLayout:c.valvetrainLayout??d.head,v8Crank:c.v8Crank??'crossplane',
    blockMaterial:c.blockMaterial??'iron',camDrive:c.camDrive??d.drive,
    camAggression:bounded(c.camAggression,.44,0,1),vvtMode:c.vvtMode??'none',liftSystem:c.liftSystem??'none',
    liftSwitchRpm:bounded(c.liftSwitchRpm,Math.round(.62*d.rated),500,redline),
    induction:engineLayout==='rotary9'?'na':c.induction??base.induction,
    chargePipeL:bounded(c.chargePipeL,3.4,1,14),icCoreSize:bounded(c.icCoreSize,.76,.2,1),
    boostOnsetBias:bounded(c.boostOnsetBias,0,-1200,1200),boostTaperBias:bounded(c.boostTaperBias,0,-1,1),
    turboCount:c.turboArchitecture==='sequential'||c.turboCount===2?2:1,turbineAR:c.turbineAR??'medium',
    blowerType:c.blowerType??'roots',superchargerDriveRatio:bounded(c.superchargerDriveRatio,2,1,3),
    scBoostCap:bounded(c.scBoostCap,10,3,20),
    flywheelInertiaKgM2:dieselInertia({engineLayout,bore,stroke,dieselFlywheel},d),
    turboFamily:dieselTurbo==='quick'?'small':dieselTurbo==='flow'?'large':base.turboFamily,
    turboArchitecture:pick(c.turboArchitecture,['single','twinscroll','vgt','sequential'],base.turboArchitecture as 'single'|'vgt'),
    turboBearing:c.turboBearing==='ball'?'ball':'journal',
    dieselNozzle:pick(c.dieselNozzle,['stock','plus','race'],'stock'),
    dieselPump:pick(c.dieselPump,['stock','sport','race'],'stock'),
    dieselCam:pick(c.dieselCam,['stock','torque','high'],'stock'),
    headerType:pick(c.headerType,['cast','shorty','equal'],'cast'),
    runnerLength:pick(c.runnerLength,['short','medium','long'],'medium'),
    airCleaner:c.airCleaner==='open_filter'?'open_filter':'airbox',
    intercoolerType:c.intercoolerType??base.intercoolerType,
    exhaustType:c.exhaustType??'street',turboLoudness:c.turboLoudness??.62,
    dynoBrakeLoad:c.dynoBrakeLoad??0,dynoRollerInertia:c.dynoRollerInertia??0};
}

function dieselParts(c: SimConfig) {
  const d=diesels[c.dieselId!],charged=c.induction==='turbo';
  const turbo=charged?(({quick:-1,stock:0,flow:1})[c.dieselTurbo??'stock']+
    .36*({small:-1,medium:0,large:1})[c.turbineAR]+.4*((c.turboCount??1)-(d.twins?2:1))):0;
  const cam=c.dieselCam==='torque'?-1:c.dieselCam==='high'?1:0;
  const runner=c.runnerLength==='long'?-1:c.runnerLength==='short'?1:0;
  const manifold=c.headerType==='shorty'?1:c.headerType==='equal'?2:0;
  const nozzle=c.dieselNozzle==='plus'?1.15:c.dieselNozzle==='race'?1.32:1;
  const rack=c.dieselPump==='sport'?1.13:c.dieselPump==='race'?1.25:1;
  const open=c.airCleaner==='open_filter';
  const vane=charged?(c.turboArchitecture==='vgt'?1:c.turboArchitecture==='twinscroll'?.44:0)-(d.vgt?1:0):0;
  return {turbo,cam,runner,manifold,nozzle,rack,open,vane};
}

export function dieselProfile(c: SimConfig){
  if(!c.dieselId)return;
  const d=diesels[c.dieselId];
  const {turbo,cam,runner,manifold,nozzle,open,vane}=dieselParts(c);
  const system=c.dieselInjection??d.injection;
  const banks=c.engineLayout==='w12'?3:/^(v|flat)/.test(c.engineLayout)?2:1;
  const sides=banks===1?null:cylinderOrder(c.engineLayout,c.v8Crank==='flatplane')
    .map(i=>2*(i%banks)/(banks-1)-1);
  const hardware={system,sides,charged:c.induction==='turbo',bankLayout:c.engineLayout,crank:c.v8Crank,head:c.valvetrainLayout,drive:c.camDrive,
    alloy:c.blockMaterial==='alloy',twins:c.induction==='turbo'&&c.turboCount===2,sequential:c.turboArchitecture==='sequential',
    turbo,cam,runner,manifold,nozzle,open,vane,layout:'compression', cylinders:engineLayouts[c.engineLayout].cylinders, bore:c.bore, stroke:c.stroke,
    mechanical:system==='mechanical'||system==='indirect', idle:c.idleRpm,redline:c.redline, valves:c.valvesPerCylinder, turboRpm:d.turboRpm*(1-.17*turbo)};
  return {...hardware,id:JSON.stringify(hardware)};
}

const tau=2*Math.PI;
const heatJmg=42.7;
type Ambient={pressurePa:number;tempK:number;dryAirFraction:number};
// A governor meters fuel per cylinder stroke. At steady pressure the two
// catalogue points set the rack calibration, never a floor on delivered torque.
export function solveDiesel(c: SimConfig, rt: RuntimeState, atm: Ambient, dt:number): SolvePoint {
  const d=diesels[c.dieselId!];
  const count=engineLayouts[c.engineLayout].cylinders;
  const countRatio=count/d.cylinders;
  const {rated,peakRpm}=dieselSpeeds(c),idle=c.idleRpm;
  const system=c.dieselInjection??d.injection;
  const turbocharged=c.induction==='turbo',blower=c.induction==='supercharger';
  const starting=rt.dieselStart!==undefined;
  const rpm=clamp(rt.rpm,starting?0:idle,c.redline), omega=rpm*tau/60, eventHz=rpm*count/120;
  const dispL=Math.PI/4*c.bore*c.bore*c.stroke*count/1e6;
  const displacementScale=(c.bore/d.bore)**2*c.stroke/d.stroke;
  const compression=c.compressionRatio/d.compression;
  const cold=rt.heat?clamp((80-rt.heat.oil)/65,0,1):0;
  // Initial unfuelled turns, then a short starting dose while the governor
  // takes over. Oil temperature delays the first successful compression.
  const pump=system==='mechanical'||system==='indirect';
  const firstFire=(pump?.46:d.heavy?.92:.52)+cold*.38;
  const since=(rt.dieselStart??0)-firstFire;
  const cranking=starting && since<0;
  const catchFraction=starting?smoothStep(since,0,pump?.14:.12):1;
  const pedal=starting?(cranking?0:(.21+.41*catchFraction)*(1-.64*smoothStep(rpm,idle*.78,idle*1.14))):
    clamp(rt.throttle,0,1);
  const ratedNm=d.ratedW*60/(tau*d.rated);
  const low=smoothStep(rpm,idle*.87,peakRpm);
  // Scale the calibrated BMEP curve with swept volume. Keep the nozzle
  // capacity per cylinder finite even if the user fits very large pistons.
  const size=displacementScale*countRatio;
  // Limit the final tangent of a steep torque fall to avoid an artificial
  // power peak just before rated speed.
  const slope=(d.peakNm-ratedNm)/(rated-peakRpm);
  const fraction=clamp((rpm-peakRpm)/(rated-peakRpm),0,1);
  const bend=Math.max(0,slope-ratedNm/rated)*(rated-peakRpm);
  const curve=size*(rpm<peakRpm?d.peakNm*(d.idleFraction+(1-d.idleFraction)*low):
    (d.peakNm+(ratedNm-d.peakNm)*fraction-bend*fraction*(1-fraction))*Math.min(1,rated/rpm));
  const governor=1-smoothStep(rpm,rated,c.redline);
  const loadRequest=pedal*governor;
  const idleSupport=1-smoothStep(rpm,idle+20+cold*110,idle+205+cold*110);
  const cut=cranking||(rt.shift??0)>0||(!rt.held&&rpm>=c.redline)||(!rt.held && idleSupport===0 && pedal<.003);
  // Mean friction pressure grows with piston speed. Warm indicated work is
  // calibrated in joules per firing. A speed-controlled brake carries the
  // no-load losses too, so 0% brake demand keeps the engine firing.
  const speed=c.stroke*.002*rpm/60;
  const dragNm=dispL*100/(2*tau)*(.91+.04*speed+.002*speed*speed);
  const pumpNm=dispL*100/(2*tau)*(.14+.05*(rpm/rated)**2);
  // Changes in cylinder filling alter oxygen availability and gas exchange
  // work. Avoid assuming a fixed power bonus for a less restrictive intake.
  const {turbo,cam,runner,manifold,nozzle,rack,open,vane}=dieselParts(c);
  const n=rpm/rated, top=smoothStep(n,.5,1), port=(c.porting??0)/100;
  const phaseLift=c.liftSystem==='none'?0:smoothStep(rpm,c.liftSwitchRpm-200,c.liftSwitchRpm+180)*(c.liftSystem==='mild'?.045:.08);
  const portArea=(c.valvesPerCylinder-d.valves)*(.008+.024*top);
  const timingGain=(c.vvtMode==='dual'?.05:c.vvtMode==='intake'?.03:0)*(1-.6*top);
  const headGain=({ohv:0,sohc:.018,dohc:.033}[c.valvetrainLayout]-{ohv:0,sohc:.018,dohc:.033}[d.head])*top;
  const breathing=1+phaseLift+portArea+timingGain+headGain+(c.camAggression-.44)*.14*(2*top-1)+(cam*.064+runner*.038+port*.092)*(2*top-1)+.025*port+
    (open?.025:0)*n*n+manifold*.013*top;
  const backPressure={restrictive:.075,street:0,performance:-.027,race:-.045}[c.exhaustType];
  const extraPump=dispL*100/(2*tau)*n*n*(backPressure*5-.059*manifold-.12*turbo+.055*vane);
  // Effective installed fan load rises approximately with shaft speed squared.
  const fanNm=d.heavy?85*size*n*n*(d.rated/1700)**2:0;
  const losses=dragNm*(1+cold*.58)+pumpNm+extraPump+fanNm;
  const efficiency=(1+.32*(breathing-1))*compression**.18;
  const mgPerNm=2*tau/(count*heatJmg*d.eta);
  const support=rt.held?1:Math.max(idleSupport,Math.min(1,loadRequest*4));
  const fuelling=c.dieselFuel??1;
  // Rack travel and nozzle flow share the finite injection window. The
  // idle governor maintains the same unloaded speed with larger nozzles.
  // Resize the nominal fuel system on a custom block. Capacity grows
  // more slowly than cylinder volume, so a large overbore still costs flow.
  const capacity=1.2/Math.max(1,displacementScale)**.25;
  const delivery=Math.min(fuelling*rack*nozzle**.62*(d.boost===0 && c.induction!=='na'?1.18:1),
    capacity*rack,capacity*nozzle);
  const request=cut?0:(curve*loadRequest*delivery+losses/efficiency*support*(rt.held?1:governor)-extraPump*loadRequest)*mgPerNm;
  // Lagged compressor head follows exhaust energy, with no petrol throttle
  // vacuum or dump-valve event. Solve oxygen-limited steady boost by iteration.
  const ambientKpa=atm.pressurePa/1000, ratio=ambientKpa/101.325;
  const ve=(.87+.065*low-.055*n*n)*breathing;
  const compressorEff=blower&&c.blowerType==='roots'?.59:.73;
  const cooler={none:0,sidemount:.47,small_fmic:.68,large_fmic:.81,water_air:.88}[c.intercoolerType];
  const roadSpeed=rt.road?rt.road.speed*3.6:c.vehicleSpeedKph;
  const cooling=clamp(cooler*(1+.44*(c.icCoreSize-.76)),0,.90)*(1+(c.intercoolerType==='water_air'?0:.08)*smoothStep(roadSpeed,0,90));
  const sequential=c.turboArchitecture==='sequential';
  const bearingAdvance=c.turboBearing==='ball'?(peakRpm-idle)*.15:0;
  const ramp=smoothStep(rpm-c.boostOnsetBias+bearingAdvance,idle*.87,peakRpm);
  const staged=sequential?.19*(1-smoothStep(n,.54,.77)):0;
  const onset=clamp(.17+.83*ramp+(.19*vane-.21*turbo+staged)*(1-ramp)*Math.min(1,ramp*4),.09,1);
  const headLimit=1.12+turbo*(.12+.12*top);
  const boostReference=d.boost||12;
  const driven=blower?c.scBoostCap*clamp((c.blowerType==='centrifugal'?n**1.8:.43+.57*n)*
    (c.superchargerDriveRatio/2.2)*(c.blowerType==='twinscrew'?1.09:1),0,1)*pedal:0;
  const boostDemand=Math.min(MAX_BOOST_PSI,boostReference*(c.dieselBoost??1));
  const available=Math.min(boostDemand,boostDemand*(1+.22*c.boostTaperBias*top),boostReference*headLimit);
  const desired=turbocharged?available*onset*Math.min(1,ratio**.55):driven;
  const spool=d.spool*(1+turbo*.37)*(1-.21*vane)*(c.turboBearing==='ball'?.78:1)*
    (1+.05*manifold)*(1+.24*(cooler-.68))*(1+.044*(c.chargePipeL!-3.4))*(1-staged);
  const ceiling=(curve+dragNm+pumpNm+fanNm)*mgPerNm;
  const prev=turbocharged?rt.charge?.headPsi:undefined;
  let boost=prev??desired, pr=1, chargeK=atm.tempK, mapKpa=ambientKpa, mg=0, airMg=0, target=0;
  for(let i=0;i<7;i++){
    mapKpa=ambientKpa+boost*PA_PER_PSI/1000;
    pr=mapKpa/ambientKpa;
    chargeK=atm.tempK*(1+(pr**.286-1)*(1-cooling)/compressorEff)+Math.max(0,(rt.heat?.intake??c.ambientTemp)-c.ambientTemp)*.16;
    airMg=dispL/count*ve*mapKpa*1e6/(287.05*chargeK)*atm.dryAirFraction;
    mg=Math.min(request,airMg/(14.5*1.19));
    const work=clamp((mg/mgPerNm*efficiency-losses)/curve,0,1.15);
    target=turbocharged?desired*Math.min(1,work**1.17):driven;
    if(i===6)break;
    boost=prev===undefined?target:prev+(target-prev)*-Math.expm1(-dt/(spool*(target>prev?1:.65)));
  }
  const pilot=pilotFraction(c)*(1-.48*loadRequest);
  const delayBase=system===d.injection?d.delay:system==='rail'?.52:system==='unit'?.64:.85;
  const delayMs=delayBase*compression**-1.8*(1+.72*cold)*(1-.24*loadRequest)/(1+pilot*3);
  const delayDeg=delayMs*rpm*.006;
  const timing=c.dieselTiming??0;
  const advance=3+rpm/rated*6+timing;
  const phasing=timing-(delayMs-d.delay*(1-.24*loadRequest)/(1+d.pilot*(1-.48*loadRequest)*3))*rpm*.006;
  const combustionFactor=system===d.injection?1:system==='indirect'?.91:system==='mechanical'?.97:system==='rail'?1.024:1;
  const eta=d.eta*combustionFactor*efficiency*(1-.09*cold)*Math.exp(-.0022*phasing**2);
  const indicatedNm=mg*heatJmg*eta*count/(2*tau);
  // Optional retrofit for six or more cylinders. Approximate the fraction
  // of compression work vented near TDC, tapering it out before idle.
  const braking=c.compressionBrake && count>=6 && cut && pedal<.003 &&
    !starting && !rt.held && !(rt.shift??0) && (!rt.road || rt.road.gear>0)
    ? smoothStep(rpm,idle+230,idle+540) : 0;
  const compressionJ=airMg*1e-6*287.05*chargeK*(c.compressionRatio**.35-1)/.35;
  const brakeNm=braking*.79*compressionJ*count/(2*tau);
  const driveNm=blower?airMg*1e-6*count*1005*atm.tempK*(pr**.286-1)/(2*tau*compressorEff):0;
  const torque=indicatedNm-losses-brakeNm-driveNm;
  const torqueLbFt=torque/NM_PER_LBFT;
  const load=clamp(torque/curve,0,1.2);
  const fuelKgS=mg*eventHz/1e6, airKgS=airMg*eventHz/1e6, airLbMin=airKgS*KG_S_TO_LB_MIN;
  const shaft=blower?clamp(rpm/c.redline*c.superchargerDriveRatio*.6,0,1.4):Math.sqrt(boost/boostReference)*(.72+.28*Math.min(1,rpm/rated));
  const afr=mg>0?airMg/mg:0;
  // Rapid premixed heat release drives block noise. The remaining fuel burns
  // over a longer mixing interval and drives the lower exhaust pressure pulse.
  const premixed=clamp((.13+.28*delayMs)*(1-2.1*pilot)*(1-.31*load),.07,.62);
  const rise=mg*heatJmg*premixed*.32/((dispL/count)/(c.compressionRatio-1)*100)/(2.4+.00055*rpm);
  return {
    // Acoustic sources use trapped charge, fuel dose, and shaft speed.
    // Net brake torque can vanish while all three remain significant.
    diesel:{mg,load,brakeNm,airCharge:airMg/(dispL/count*1120),
      dose:mg/ceiling,cranking,catchFraction,pilot,delayMs,delayDeg,advance,rise,duration:7+23*mg/(ceiling*nozzle),held:!!rt.held},
    road:rt.road,thermal:rt.heat,rpm,dispL,eventHz,ambientKpa,mapKpa,boostPsi:boost,boostLimit:turbocharged&&boostDemand>boostReference*headLimit?"Turbo capacity":undefined,headPsi:boost,pr,
    cold,fuelCut:cut,ignitionCut:false,limiterActive:governor<.97&&pedal>.1,
    indicatedHp:indicatedNm*omega/WATTS_PER_HP,brakeHp:torque*omega/WATTS_PER_HP,torqueLbFt,
    fuelFlowKgHr:fuelKgS*3600,brakeThermalEfficiency:fuelKgS?Math.max(0,torque*omega/(fuelKgS*42.7e6)):0,
    frictionTorqueLbFt:(dragNm*(1+.58*cold)+fanNm)/NM_PER_LBFT,pumpingTorqueLbFt:(pumpNm+extraPump+brakeNm)/NM_PER_LBFT,
    bmepPsi:bmepPsiFromTorque(torqueLbFt,dispL),burnEfficiency:eta/d.eta,driveLossHp:driveNm*omega/WATTS_PER_HP,
    airLbMin,cfm:airKgS/1.225*60/.028316846592,correctedAirLbMin:airLbMin*Math.sqrt(atm.tempK/288.15)/ratio,
    ve,lambda:afr/14.5,actualAfr:afr,targetAfr:14.5*1.19,ignitionDeg:0,timingRetard:0,injectorCc:0,
    chargeTempC:chargeK-273.15,densityRatio:pr*atm.tempK/chargeK,shaftSignal:shaft,
    compressorEff,compressorMapStatus:'generic',chargeCorrection:1,valveLimit:c.redline,fuelFilm:0,residualFlow:0,
  };
}

// The same speed-controlled brake test drives the UI and the listening reel.
export const brakeTestSeconds=18;
export function brakeDemand(t:number) {
  return t<3?0:t<6?.25:t<9?.5:t<12?.75:t<16?1:0;
}
