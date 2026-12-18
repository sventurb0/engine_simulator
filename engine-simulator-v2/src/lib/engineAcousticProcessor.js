// Standalone module shared by the UI, tests and AudioWorklet. No engine names or IDs select a voice.
// Inferred dimensions and sound coefficients are acoustic assumptions, not measured specifications.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(value,fallback,a,b)=>Number.isFinite(value)?clamp(value,a,b):fallback;
export const DEFAULT_INTAKE_RUSH=.12;
const layouts={single:1,i2:2,flat2:2,radial5:5,radial7:7,radial9:9,radial14:14,radial18:18,rotary9:9,w12:12,i3:3,i4:4,i5:5,i6:6,v4:4,v6:6,flat4:4,flat6:6,v8:8,v10:10,v12:12};
// Signed events: inlet opening before TDC, inlet closing after BDC,
// exhaust opening before BDC, exhaust closing after TDC. Lift curve is an
// assumed sin² ramp; manuals do not supply checking lift or full cam lobes.
export function valveLiftAt(angle,open,duration,lift) {
  const phase=((angle-open)%720+720)%720;
  return phase<duration?lift*Math.sin(Math.PI*phase/duration)**2:0;
}
export function valveTimingFor(config={}) {
  const v=config.valveEvents;
  if(!v||!['inletOpen','inletClose','exhaustOpen','exhaustClose','inletLiftMm','exhaustLiftMm'].every(k=>Number.isFinite(v[k])))return null;
  const io=finite(v.inletOpen,0,-40,80),ic=finite(v.inletClose,40,0,100),eo=finite(v.exhaustOpen,40,0,100),ec=finite(v.exhaustClose,0,-40,80);
  const timing={io,ic,eo,ec,inletLift:finite(v.inletLiftMm,9,1,18),exhaustLift:finite(v.exhaustLiftMm,9,1,18),intakeDuration:180+io+ic,exhaustDuration:180+eo+ec};
  let area=0;
  for(let deg=-100;deg<=100;deg++)area+=Math.min(valveLiftAt(deg,-io,timing.intakeDuration,timing.inletLift),valveLiftAt(deg,-180-eo,timing.exhaustDuration,timing.exhaustLift))/9;
  return {...timing,geometricOverlap:Math.max(0,io+ec),effectiveOverlap:area};
}
export function acousticProfileFor(config={}) {
  const cylinders=layouts[config.engineLayout];if(!cylinders)return null;
  const marine=config.applicationType==='boat',large=marine||config.applicationType==='plane';
  const plane=config.applicationType==='plane',rotary=config.engineLayout==='rotary9',radial=config.engineLayout.startsWith('radial');
  const perCylinder=Math.PI/4*(finite(config.bore,86,marine?25:40,marine?300:plane?250:180)/1000)**2*(finite(config.stroke,86,marine?25:30,marine?300:plane?250:180)/1000)*1000;
  const disp=perCylinder*cylinders,cam=finite(config.camAggression,.4,0,1),valves=finite(config.valvesPerCylinder,4,large?0:2,5);
  const doubleRow=config.engineLayout==='radial14'||config.engineLayout==='radial18';
  const turbo=config.induction==='turbo',ohv=config.valvetrainLayout==='ohv',banked=/^(v|flat|w)/.test(config.engineLayout)||doubleRow;
  const crossplane=config.engineLayout==='v8'&&config.v8Crank!=='flatplane';
  const banks=config.engineLayout==='w12'?Array.from({length:cylinders},(_,i)=>i%3):!banked?Array(cylinders).fill(0):crossplane?[0,1,0,1,1,0,1,0]:Array.from({length:cylinders},(_,i)=>i%2);
  const header=config.headerType??'cast';
  const runnerBase={cast:.48,shorty:.50,fourtwoone:.50,fourone:.62,equal:.50,unequal:.50}[header]??.48;
  const runner=finite(config.exhaustRunnerM,runnerBase,.15,1.5);
  const variations=header==='equal'||header==='fourone'||header==='fourtwoone'?[.99,1.01,1,1]:header==='unequal'?[.62,.94,1.46,.98]:[.88,1.04,.96,1.12];
  const collector=finite(config.collectorLengthM,turbo?1.1:ohv?1.8:1.5,.3,3);
  const tailpipe=finite(config.tailpipeLengthM,2.4+disp*.04,.5,5);
  const cutoff=clamp(1600+cam*1400+(valves-2)*350+({cast:-100,shorty:200,fourone:350,equal:150,unequal:-100}[header]??0)-(turbo?1450:0),650,6500);
  const valveTiming=valveTimingFor(config);
  const overlap=finite(config.camOverlapDeg,Math.max(0,(cam-.2)*70),0,100);
  const airCleaner=config.airCleaner==='auto'||!config.airCleaner?(config.intakeType==='itb'?'trumpets':'airbox'):config.airCleaner;
  const intakePipe=finite(config.intakePipeM,.65,.1,2),intakeBore=finite(config.intakeBoreMm,65,30,120),plenum=finite(config.intakePlenumL,disp*.8,.3,large?40:8);
  const firingPositions=radial||rotary?Array.from({length:cylinders},(_,i)=>config.engineLayout==='radial14'?(i*9)%14:config.engineLayout==='radial18'?(i%2?(i+4)%9:i%9)*2+i%2:(i*2)%cylinders):null;
  // Aircraft combustion detail extends to rotating cylinders, V banks and the
  // flat four. The flat twin and W source retain their previous character.
  // These are architecture/geometry rules, never preset names or a recorded voice.
  const aircraftSource=marine||plane&&(radial||rotary||!banked||config.engineLayout.startsWith('v')||config.engineLayout==='flat4');
  const aircraftBank=aircraftSource&&config.engineLayout.startsWith('v');
  const scatter=aircraftSource?finite(config.soundTexture,.5,0,1)*clamp(.10+plenum/disp*.055+perCylinder*.022,.12,.24):0;
  const twoStroke=marine&&config.engineCycle==='two';
  // Intervals in average event units. Paired opposed cylinders fire together;
  // Kelvin 2-1-0-0 gives 180/540 crank degrees across a four-stroke cycle.
  const eventGaps=marine&&cylinders===2?config.marineFiring==='paired'?[2,0]:!twoStroke&&config.marineFiring==='uneven_twin'?[.5,1.5]:null:null;
  const primaryBore=finite(config.primaryBoreMm,clamp(38*Math.sqrt(perCylinder/.5),26,56),22,80);
  const collectorBore=finite(config.collectorBoreMm,clamp(primaryBore*1.6,42,98),32,125);
  // Balance is an acoustic estimate of how closely the two bank paths match.
  // Injected pushrod installations can override the default independently of layout.
  const bankBalance=config.engineLayout==='v8'
    ? finite(config.bankBalance,ohv ? 0 : crossplane ? .85 : 1,0,1) : 0;
  // Retain more of the bank pulse on V6s and unbalanced pushrod V8s.
  const classic=ohv&&crossplane&&bankBalance<.3;
  const flowMix=turbo?.68:classic?.28:config.engineLayout==='v6'?.35:.52;
  const profile={gasFlow:config.applicationType==='car'&&config.audioModel==='gas-v3'&&!rotary,
    gasWeight:finite(config.gasWeight,flowMix,.25,.85),
    boreMm:finite(config.bore,86,40,180),bankBalance,castManifold:header==='cast',cycleModel:config.applicationType==='car'&&config.audioModel!=='component-v1',
    iron:config.blockMaterial==='iron'||(!config.blockMaterial&&ohv),primaryBore,collectorBore,car:config.applicationType==='car',marine,twoStroke,eventGaps,hotBulb:marine&&config.marineCombustion==='hot_bulb',
    wet:marine&&config.marineExhaust!=='dry',submerged:marine&&config.marineOutlet==='submerged',enclosure:marine?finite(config.marineEnclosure,.4,0,1):0,
    plane,rotary,radial,firingPositions,bankCount:config.engineLayout==='w12'?3:2,
    openStubs:plane&&config.planeExhaust!=='collector',sleeve:config.sleeveValves===true,
    propeller:plane&&config.propellerEnabled!==false,propBlades:Math.round(finite(config.propellerBlades,2,2,4)),
    propDiameter:finite(config.propellerDiameterM,2,.8,4.5),propRatio:finite(config.propellerRatio,1,.25,1),propLevel:finite(config.propellerLoudness,.6,0,1.5),
    valveTiming,intakePipe,intakeBore,plenum,aircraftSource,aircraftBank,scatter,
    bankPathM:aircraftBank?finite(config.bore,120,40,250)*.0036:0,
    silencerCount:Math.round(finite(config.silencerCount,0,0,2)),silencerVolume:finite(config.silencerVolumeL,8,1,25),
    vtcAdvance:finite(config.intakeCamAdvanceDeg,0,0,40),vtcMode:config.acousticVtcMode??'off',
    cylinders,banks,banked,layout:config.engineLayout,crossplane,
    runners:Array.from({length:cylinders},(_,i)=>runner*variations[i%4]),collector,tailpipe,
    cutoff:aircraftSource?cutoff*clamp((.65/perCylinder)**.22,.55,1):cutoff,
    pulseMs:clamp(valveTiming?(2.6+perCylinder*4.5)/(1+.7*valveTiming.exhaustLift/12)*(240/valveTiming.exhaustDuration):(2.6+perCylinder*4.5)/(1+.7*cam*(valves/4)),1.5,marine?50:aircraftSource?16:9),turbo,induction:config.induction??'na',
    displacementL:disp,perCylinderL:perCylinder,compression:finite(config.compressionRatio,10,large?3.5:6,16),
    cam,overlap,idleOverlap:config.camOverlapDeg!==undefined?overlap:valveTiming?valveTiming.effectiveOverlap:overlap*(config.liftSystem&&config.liftSystem!=='none'?.18:config.vvtMode==='dual'?.35:config.vvtMode==='intake'?.6:1),redline:finite(config.redline,6600,marine?200:plane?800:3000,18000),flywheel:finite(config.flywheelInertiaKgM2,.18,.04,marine?20:1),
    idle:finite(config.acousticIdleRpm,config.engineLayout==='v8'?(crossplane?650:860):800,marine?100:plane?350:500,1600),
    intake:config.intakeType??'plenum',intakeRunner:{long:.48,medium:.34,short:.20}[config.runnerLength]??.34,
    injection:config.injectionType??'port',carbSecondary:config.carbSecondary??'progressive',airCleaner,
    camDrive:config.camDrive??'chain',crossover:banked?(config.exhaustCrossover??'none'):'none',
    catalyst:config.catalyst??'stock',valvetrain:config.valvetrainLayout??'dohc',valves,
    lift:config.liftSystem??'none',liftRpm:finite(config.liftSwitchRpm,6000,2000,12000),exhaust:config.exhaustType??'street',
    texture:finite(config.soundTexture,.62,0,1)};
  // Hardware signature deliberately excludes preset name, calibration ID, manufacturer and output ratings.
  return {...profile,id:JSON.stringify(profile)};
}
const read=(buffer,index,delay)=>{const pos=(index-delay+buffer.length*2)%buffer.length,a=Math.floor(pos),t=pos-a;return buffer[a]*(1-t)+buffer[(a+1)%buffer.length]*t;};
// Tabulate the change in cylinder demand over one firing interval. The
// exhaust pulse starts at exhaust opening. Intake TDC follows by 180 + EO.
// Summing the cylinders before differentiation preserves phase cancellation.
function intakeWave(p) {
  const v=p.valveTiming, tdc=180+(v?.eo??45);
  const open=tdc-(v?.io??p.overlap*.5), duration=v?.intakeDuration??(215+p.overlap);
  const size=512, flow=new Float64Array(size), wave=new Float32Array(size+1);
  for(let j=0;j<size;j++){
    for(let c=0;c<p.cylinders;c++){
      const angle=720*(c+j/size)/p.cylinders;
      const demand=Math.max(0,Math.sin((angle-tdc)*Math.PI/180));
      flow[j]+=demand*valveLiftAt(angle,open,duration,v?.inletLift??9)/9;
    }
  }
  for(let j=0;j<size;j++){
    wave[j]=(flow[(j+1)%size]-flow[(j+size-1)%size])*size*p.cylinders/32;
  }
  wave[size]=wave[0];
  return wave;
}

// Car cylinder and exhaust solver. Keep this module self-contained so the
// browser and offline AudioWorklets run the same code without a bundler.
// The 120 Hz shaft solver supplies the mean work. Only the zero-mean part
// of the gas torque perturbs the acoustic clock, avoiding double counting.
const cycleBins=240, radPerBin=4*Math.PI/cycleBins;
export class PressureCycle {
  constructor(p,sr,size){
    this.p=p;
    this.sr=sr;
    const n=p.cylinders;
    this.vol=new Float64Array(cycleBins);
    this.delta=new Float64Array(cycleBins);
    this.work=Array.from({length:n},()=>new Float32Array(cycleBins));
    this.pressure=Array.from({length:n},()=>new Float32Array(cycleBins));
    this.wall=new Float64Array(n).fill(90);
    this.strength=new Float64Array(n);
    this.swept=p.perCylinderL*.001;
    this.exchange=p.gasFlow?new GasExchange(p,sr):null;
    this.evo=180-(p.valveTiming?.eo??45);
    this.ivc=540+(p.valveTiming?.ic??45);
    this.inertia=p.flywheel+.07*p.displacementL;
    this.lastDrive=0;
    this.runnerY=0;
    this.runnerPrev=0;
    this.pedalMemory=0;
    this.tipIn=0;
    this.fluctuation=0;
    this.rattle=0;
    this.slap=0;
    this.intakeSeat=0;
    this.ring=0;
    this.prevRing=0;
    this.flutterPhase=0;
    this.residue=0;
    this.reversion=0;
    this.slope=0;
    this.meanTorque=0;
    this.port=new Float64Array(n);
    this.feedback=new Float64Array(n);
    this.outbound=Array.from({length:n},()=>new Float32Array(size));
    this.returning=Array.from({length:n},()=>new Float32Array(size));
    this.trunk=Array.from({length:p.bankCount},()=>new Float32Array(size));
    this.tips=Array.from({length:p.bankCount},()=>new Float32Array(size));
    this.radiated=Array.from({length:p.bankCount},()=>new Float32Array(size));
    this.low=new Float64Array(p.bankCount);
    this.wallLoss=new Float64Array(p.bankCount);

    this.constant=1/(p.compression-1);
    // Normalised slider-crank volume, estimated rod/crank ratio of 3.5.
    for(let i=0;i<cycleBins;i++){
      const a=i*radPerBin;
      this.vol[i]=this.constant+.5*(1-Math.cos(a)+3.5-Math.sqrt(12.25-Math.sin(a)**2));
    }
    for(let i=0;i<cycleBins;i++){
      this.delta[i]=this.vol[(i+1)%cycleBins]-this.vol[i];
    }
    this.impedance=(p.collectorBore/p.primaryBore)**2;

    this.cutoff=1-Math.exp(-2*Math.PI*(p.turbo?1800:3700)/sr);
    this.tau=Math.exp(-1/(sr*.002));
    this.pistonTau=Math.exp(-1/(sr*.0013));
    this.tone=Math.exp(-1/(sr*.0028));
    this.resonance=2*this.tone*Math.cos(2*Math.PI*(p.iron?1320:1980)/sr/Math.sqrt(clamp(p.perCylinderL/.55,.5,2)));
    this.travel=1;
    this.portSlope=1-Math.exp(-2*Math.PI*560/sr);
    this.coast=0;
    this.gas=420;
    this.step=0;
    this.cold=0;
    this.returnGain=.35;
    this.rpmRipple=0;

  }

  // Firing TDC = 0°. Integrate polytropic compression and expansion with
  // incremental heat release. A fresh curve is calculated at each event.
  fire(c,e,lit,variation){
    const p=this.p,t=e.target;
    const load=e.load;
    const pressure=this.pressure[c],work=this.work[c];
    const wall=this.wall[c]+=((t.wallC??100)-this.wall[c])*.12;
    const gas=this.exchange;
    if(gas)variation*=gas.charge(c,this,e);
    const advance=finite(t.ignitionDeg,22,-10,55)+(gas?gas.sparkOffset[c]:0);
    const duration=clamp(38+e.rpm*.0026+15*(1-load)+16*(1-e.burn)+9*this.cold+
      9*Math.abs((t.lambda??1)-.92)+e.noise()*p.texture*6+(gas?gas.burnTime[c]:0),32,99);
    const spark=720-advance+4+4*(1-load)+this.cold*3;
    const inlet=finite(t.mapKpa,26+load*80,12,450)*1000;
    const filling=clamp(variation,.44,1.55)*clamp(1+(100-wall)*.0005,.9,1.08);
    const back=gas ? finite(t.ambientKpa,101.325,25,130)*1000*(1+gas.back[p.banks[c]])
      : 101325*(1+(p.turbo?.44:.1)*load);
    const heat=lit*inlet*filling*(21+6*e.burn)*(1-.16*e.late);
    const gasRatio=1.32;
    let pr=inlet*filling, burned=0, sum=0;
    // Start at intake BDC. Wrap once through compression, fire, exhaust and inlet.
    for(let j=180;j<420;j++){
      const i=j%cycleBins, angle=j*3;
      if(angle<=this.ivc)pr=inlet*filling;
      else if(angle<720+this.evo){
        const expansion=this.vol[i===0?cycleBins-1:i-1]/this.vol[i];
        pr*=expansion**gasRatio;
        if(angle>spark && burned<1){
          const x=(angle-spark)/duration;
          const fraction=x>=1?1:1-Math.exp(-6.9*x*x*x);
          pr+=(gasRatio-1)*heat*(fraction-burned)/this.vol[i];
          burned=fraction;
        }
      }else if(angle<1080){
        if(angle<723+this.evo){
          this.strength[c]=Math.sqrt(clamp((pr-back)/340000,0,3));
          if(gas)gas.open(c,pr,this,e,lit);
        }
        pr+=(back-pr)*.24;
      }else pr=inlet;
      pressure[i]=pr;
      work[i]=(pr-101325)*this.swept*this.delta[i]/radPerBin;
      sum+=work[i];
    }
    for(let i=0;i<cycleBins;i++)work[i]-=sum/cycleBins;
    this.rattle+=lit*load*(.4+.6*e.burn)/Math.sqrt(p.cylinders);
    this.slap+=(.23+.52*load+.85*this.cold)/Math.sqrt(p.cylinders);
    return .57+.57*this.strength[c];
  }

  advance(e){
    const p=this.p,sr=this.sr,t=e.target;
    // A quick throttle opening excites the inlet while the plenum fills.
    // A gradual change or a steady pedal leaves only the normal runner note.
    this.pedalMemory+=(e.throttle-this.pedalMemory)/(sr*.125);
    this.tipIn=clamp(2.5*(e.throttle-this.pedalMemory)-.055,0,1);
    this.cold+=((t.cold??0)-this.cold)/(sr*.1);
    this.gas+=((t.exhaustC??(300+470*e.load))-this.gas)/(sr*.14);
    this.coast+=((e.cut?1:0)-this.coast)/(sr*.035);
    this.residue+=((t.residual??0)-this.residue)/(sr*.046);
    this.reversion+=((t.gate??0)-this.reversion)/(sr*.04);
    this.flutterPhase=(this.flutterPhase+(12+11*(t.flutter??0))/sr)%1;
    // Torque integration at a fixed decimation for the audio thread.
    if((this.step++ & 3)!==0)return;
    this.travel=520/Math.sqrt(1.34*287*(273.15+clamp(this.gas,0,1150)));
    const n=p.cylinders;
    const origin=(e.slot+e.phase-1)*cycleBins/n+this.evo/3+cycleBins;
    let torque=0;
    for(let c=0;c<n;c++){
      const ph=(origin-c*cycleBins/n+cycleBins)%cycleBins;
      const i=Math.floor(ph), w=this.work[c];
      torque+=w[i]+(w[(i+1)%cycleBins]-w[i])*(ph-i);
    }
    // Remove slow drift from consecutive unequal firings and stabilise at idle.
    this.meanTorque+=(torque-this.meanTorque)*Math.min(1,4/(sr*.06));
    this.fluctuation=clamp(this.fluctuation+(torque-this.meanTorque)*4/sr*30/Math.PI/this.inertia-
      this.fluctuation*4/(sr*.045),-e.rpm*.055,e.rpm*.055);
    this.rpmRipple=this.fluctuation;
    this.slope+=(this.fluctuation-this.slope)*4/(sr*.12);
  }

  // Characteristic admittance is proportional to area. Scatter the incoming
  // waves into each primary and the collector, including the delayed return
  // from the open end. All returning paths have less than unity gain.
  primary(c,source,index,delay){
    const reflected=read(this.returning[c],index,delay);
    this.feedback[c]+=(reflected-this.feedback[c])*this.cutoff;
    const pressure=source+this.feedback[c]*this.returnGain;
    const saturated=pressure/(1+.20*Math.abs(pressure));
    this.outbound[c][index]=saturated;
    return this.port[c]=read(this.outbound[c],index,delay);
  }

  junction(b,incoming,index,travel){
    const p=this.p;
    const count=p.banked?p.cylinders/p.bankCount:p.cylinders;
    const back=read(this.tips[b],index,(p.collector+2*p.tailpipe)*this.sr/520*travel);
    const scatter=2*(incoming+this.impedance*back)/(count+this.impedance);
    for(let c=0;c<p.cylinders;c++){
      if(p.banks[c]===b)this.returning[c][index]=scatter-this.port[c];
    }
    this.trunk[b][index]=(scatter-back)*.5*(count+this.impedance);
    const atCollector=read(this.trunk[b],index,(p.collector+b*.16)*this.sr/520*travel);
    this.wallLoss[b]+=(atCollector-this.wallLoss[b])*this.cutoff;
    const open=p.catalyst==='none'?.29:.19;
    this.tips[b][index]=-open*this.wallLoss[b]*2/(count+this.impedance)/(1+p.silencerCount*.4);
    // Radiation emphasises the leading edge, with extra turbine attenuation.
    this.low[b]+=(atCollector-this.low[b])*this.portSlope;
    // Include re-radiation from the outlet after one extra pipe round trip.
    // Open end and high-to-low area step set the sign of the pressure return.
    const emitted=atCollector+(.6+.48*p.cam)*(atCollector-this.low[b]);
    const line=this.radiated[b];
    const delay=2*p.tailpipe*this.sr/520*travel;
    const returning=read(line,index,delay);
    const reflection=(p.turbo ? -.24 : p.layout==='v6' ? .14 : p.banked ? .44-.29*p.bankBalance : .09)/(1+p.silencerCount*.45);
    line[index]=emitted-reflection*returning;
    return line[index];
  }

  mechanical(e,air){
    const p=this.p;
    this.rattle*=this.tau;
    this.slap*=this.pistonTau;
    this.intakeSeat*=this.tau;
    const impact=(this.rattle+.55*this.slap+.4*this.intakeSeat)*air;
    const y=(1-this.tone**2)*impact+this.resonance*this.ring-this.tone**2*this.prevRing;
    this.prevRing=this.ring;
    this.ring=y;
    const chain=p.camDrive.includes('chain')?.0034:p.camDrive==='gear'?.002:.0003;
    return (.5+p.texture)*(.048*impact+.072*y+chain*air*(1+.6*this.cold)*(.35+e.rpm/p.redline));
  }
}

// Gen 3 is a reduced-order gas exchange model. Between exhaust opening and
// intake closing each chamber is a variable-volume reservoir. The closed
// part of the cycle comes from PressureCycle. Units are kg, m³, K, Pa and s.
// Reuse the existing waveguides and their pressure returns at the valves.
const gasR=287;
const gamma=1.34;
const sonicRatio=(2/(gamma+1))**(gamma/(gamma-1));
function nozzleRatio(r){
  r=Math.max(sonicRatio,r);
  return Math.sqrt(Math.max(0,2*gamma/(gamma-1)*(r**(2/gamma)-r**((gamma+1)/gamma))));
}
// Isentropic orifice mass flux factor. Tabulation avoids per-sample powers.
const nozzle=Float32Array.from({length:1025},(_,i)=>nozzleRatio(i/1024));
function portFlux(up,down,k){
  const x=clamp(down/up,0,1)*1024;
  const j=Math.min(1023,Math.floor(x));
  return up*(nozzle[j]+(nozzle[j+1]-nozzle[j])*(x-j))/Math.sqrt(gasR*k);
}
const tableAt=(a,x)=>{
  const i=Math.floor(x);
  return a[i]+(a[i+1]-a[i])*(x-i);
};

export class GasExchange {
  constructor(p,sr){
    this.p=p;
    this.sr=sr;
    this.stride=Math.max(1,Math.round(sr/12000));
    this.dt=this.stride/sr;
    this.tick=0;
    const n=p.cylinders;
    this.outlet=new Float64Array(n);

    this.mass=new Float64Array(n);
    this.temperature=new Float64Array(n);
    this.volume=new Float64Array(n);
    this.age=new Float64Array(n).fill(800);
    this.residual=new Float64Array(n).fill(.06);
    this.exhausted=new Float64Array(n);
    this.fresh=new Float64Array(n);
    this.reversed=new Float64Array(n);
    this.scavenge=new Float64Array(n);
    this.mixture=new Float64Array(n);
    this.sparkOffset=new Float64Array(n);
    this.burnTime=new Float64Array(n);
    this.seal=Float64Array.from({length:n},(_,j)=>Math.sin((j+1)*2.4)*.012*p.texture);
    this.jitter=new Float64Array(n);
    this.source=new Float64Array(n);
    this.smoothed=new Float64Array(n);
    this.gasVelocity=new Float64Array(n);
    this.back=new Float64Array(p.bankCount);
    this.pipeFlow=new Float64Array(p.bankCount);
    this.net=new Float64Array(p.bankCount);
    this.pressure=new Float64Array(n);
    this.section=Math.PI*(p.primaryBore*.0005)**2;
    const v=p.valveTiming;
    this.evo=180-(v?.eo??45);
    this.evc=360+(v?.ec??p.overlap*.5);
    this.ivo=360-(v?.io??p.overlap*.5);
    this.ivc=540+(v?.ic??45);
    this.swept=p.perCylinderL*.001;
    const bore=p.boreMm*.001;
    const inCount=Math.ceil(p.valves/2),outCount=Math.max(1,p.valves-inCount);
    const curtain=(lift,count,diameter)=>.68*count*Math.PI*diameter*Math.min(lift*.001,diameter*.22);
    this.openIn=new Float64Array(722);
    this.openOut=new Float64Array(722);
    this.vol=new Float64Array(722);
    for(let i=0;i<722;i++){
      const angle=i*Math.PI/180;
      this.vol[i]=this.swept*(1/(p.compression-1)+.5*(1-Math.cos(angle)+3.5-Math.sqrt(12.25-Math.sin(angle)**2)));
      const inlet=valveLiftAt(i,this.ivo,this.ivc-this.ivo,v?.inletLift??(7+4*p.cam));
      const outlet=valveLiftAt(i,this.evo,this.evc-this.evo,v?.exhaustLift??(6.6+4*p.cam));
      this.openIn[i]=curtain(inlet,inCount,bore*(inCount>1?.36:.46));
      this.openOut[i]=curtain(outlet,outCount,bore*(outCount>1?.30:.39));
    }
    this.demand=0;this.filtered=0;
    this.bladePhase=0;this.rotorHz=0;this.transmission=0;this.weight=0;this.radiation=1;
    this.box=0;this.boxSpeed=0;this.airFlow=0;
    this.rush=undefined;this.intakeNoise=0;this.noiseSlow=0;this.wind=0;
    this.twist=0;this.twistRate=0;this.phase=0;
    this.injector=0;this.tappet=0;this.caseA=0;this.caseB=0;
    this.rpmDelta=0;
    this.pipeTau=1-Math.exp(-this.dt/.003);
    this.sourceTau=1-Math.exp(-1/(sr*.00019));
    this.injectorDecay=Math.exp(-1/(sr*.0011));
    this.tappetDecay=Math.exp(-1/(sr*.0019));
    this.shellDecay=Math.exp(-1/(sr*.004));
    this.shellTune=2*this.shellDecay*Math.cos(2*Math.PI*(p.iron?495:720)/sr/Math.sqrt(clamp(p.perCylinderL/.55,.55,1.8)));
    this.seed=18473;
  }
  noise(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/2147483648-1;}

  // Update persistent cylinder differences only once per power cycle.
  charge(c,cycle,e){
    const p=this.p;
    const fraction=this.residual[c];
    const instability=p.texture*(.45+.55*(1-e.load)+.48*cycle.cold);
    const trim=this.mixture[c]=.64*this.mixture[c]+.36*this.noise();
    this.sparkOffset[c]=instability*(2.2*trim+1.1*this.noise())-5*(fraction-.06);
    this.burnTime[c]=instability*(5*trim+2.8*this.noise())+27*(fraction-.06);
    this.jitter[c]=instability*(.13*trim+.06*this.noise());
    return clamp((1+this.seal[c])*(1+this.jitter[c]-.54*(fraction-.06)+.06*this.scavenge[c]),.7,1.24);
  }

  open(c,pr,cycle,e,lit){
    this.age[c]=this.evo;this.outlet[c]=0;
    this.temperature[c]=clamp(340+cycle.gas+lit*(105+150*e.load),310,1550);
    const vol=this.volume[c]=tableAt(this.vol,this.evo);
    this.mass[c]=pr*vol/(gasR*this.temperature[c]);
    this.exhausted[c]=0;this.reversed[c]=0;this.fresh[c]=0;this.scavenge[c]=0;
    this.tappet+=.62;
  }

  integrate(cycle,e){
    const p=this.p,t=e.target,dt=this.dt;
    const step=6*e.rpm*dt;
    const ambient=finite(t.ambientKpa,101.325,25,130)*1000;
    const manifold=finite(t.mapKpa,26+e.load*80,12,450)*1000;
    const kelvin=finite(t.chargeTempC,30,-50,280)+273.15;
    const boost=Math.max(0,manifold/ambient-1);
    let demand=0;
    this.net.fill(0);
    for(let i=0;i<p.cylinders;i++){
      const angle=this.age[i];
      const end=this.ivc-e.vtc;
      if(angle>=end){
        this.source[i]=0;this.gasVelocity[i]=0;
        continue;
      }
      const bank=p.banks[i];
      const a=Math.min(end,angle+step),mid=(a+angle)*.5;
      const volume=tableAt(this.vol,a);
      // Advect the trapped mass into the next piston volume before evaluating
      // both valves. Small-step volume change uses the linearised adiabatic law.
      const k=clamp(this.temperature[i]*(1+.34*(this.volume[i]/volume-1)),230,1800);
      const mass=this.mass[i],pr=mass*gasR*k/volume;
      const back=ambient*clamp(1+this.back[bank]+.26*cycle.feedback[i],.64,3.4);
      const exhaust=tableAt(this.openOut,mid);
      const intake=tableAt(this.openIn,mid+e.vtc);
      let out=0,flow=0;
      if(exhaust>0){
        const up=pr>back;
        const rate=up?portFlux(pr,back,k):-portFlux(back,pr,cycle.gas+273.15);
        // Limit transfer to the mass needed for pressure equalisation at this
        // step. Otherwise the tiny clearance volume can chatter near TDC.
        out=Math.sign(rate)*Math.min(Math.abs(rate)*exhaust*dt,
          Math.abs(pr-back)*volume/(gamma*gasR*(up?k:cycle.gas+273.15)));
      }
      if(intake>0){
        const up=manifold>pr;
        flow=(up?1:-1)*Math.min((up?portFlux(manifold,pr,kelvin):portFlux(pr,manifold,k))*intake*dt,
          Math.abs(pr-manifold)*volume/(gamma*gasR*(up?kelvin:k)));
        if(exhaust>0)this.scavenge[i]+=clamp((out+flow)/mass,-.1,.1);
      }
      let lost=Math.max(0,out)+Math.max(0,-flow);
      if(lost>.94*mass){
        const share=.94*mass/lost;
        if(out>0)out*=share;
        if(flow<0)flow*=share;
        lost=.94*mass;
      }
      const remaining=mass-lost;
      const reverseMass=Math.max(0,-out),fresh=Math.max(0,flow);
      const next=remaining+reverseMass+fresh;
      const heat=(k*remaining+(cycle.gas+273.15)*reverseMass+kelvin*fresh)/next;
      this.mass[i]=next;
      this.temperature[i]=clamp(heat*(1-.31*Math.min(.6,lost/mass)),230,1800);
      this.volume[i]=volume;
      this.age[i]=a;this.pressure[i]=pr;
      this.exhausted[i]+=out;this.reversed[i]+=reverseMass;
      this.fresh[i]=this.fresh[i]*(remaining/mass)+fresh;
      const kgS=out/dt;
      this.net[bank]+=kgS;
      const velocity=clamp(kgS*gasR*k/(Math.max(pr,back)*this.section),-320,520);
      this.gasVelocity[i]=velocity;
      // Radiation couples velocity and acceleration. Retain signed backflow.
      const volumeRate=kgS*Math.sqrt(k/800);
      const change=volumeRate-this.outlet[i];
      this.outlet[i]=volumeRate;
      this.source[i]=clamp((volumeRate+change*.00036/dt)*2.05,-1.5,2);
      demand+=flow/dt;
      if(a>=end){
        this.residual[i]=clamp(1-this.fresh[i]/next,.015,.46);
        this.scavenge[i]=clamp(this.scavenge[i],-1,1);
        this.tappet+=.72;
        if(!e.cut && p.injection!=='carb')this.injector+=1;
      }
    }
    for(let b=0;b<p.bankCount;b++){
      const f=this.pipeFlow[b]+=(this.net[b]-this.pipeFlow[b])*this.pipeTau;
      const area=Math.PI*(p.collectorBore*.0005)**2;
      const resistance=p.turbo?.27+.32*(1-cycle.reversion):.08+.035*p.silencerCount;
      const speed=f*gasR*(cycle.gas+273)/(ambient*area);
      this.back[b]=clamp(resistance*speed*Math.abs(speed)/52000+(p.turbo?.38*boost:0),-.12,1.65);
    }
    this.demand=demand;
    // During overrun the explicit pumping pulse is already in the pressure
    // path. Fade radiation only, keeping the valve solver and its mass intact.
    this.radiation=1-cycle.coast;
    this.weight=p.gasWeight*clamp((e.rpm-p.idle-80)/1050,0,1);
    this.transmission+=(clamp((t.driveNm??0)/390,-1,1)-this.transmission)*dt*48;
    this.rotorHz+=((t.shaftRpm??0)/60-this.rotorHz)*dt*50;
    this.airFlow+=(demand-this.airFlow)*Math.min(1,dt/.025);
    // Damped torsional mode about the flywheel speed. Coupling only affects
    // instantaneous phase, never the mean torque delivered by the live solver.
    const freq=2*Math.PI*clamp(78*Math.sqrt(.24/cycle.inertia),32,118);
    this.twistRate+=dt*((cycle.rpmRipple-this.twist)*freq*freq-1.1*freq*this.twistRate);
    this.twist+=dt*this.twistRate;
    this.rpmDelta=clamp((cycle.rpmRipple-this.twist)*.34,-12,12);

  }

  advance(cycle,e){
    if(this.tick++%this.stride===0)this.integrate(cycle,e);
    this.phase=(this.phase+e.rpm/(60*this.sr))%1;
  }

  exhaust(c,shaped,noise){
    const v=this.gasVelocity[c];
    const smooth=this.smoothed[c]+=(this.source[c]-this.smoothed[c])*this.sourceTau;
    const jet=clamp(Math.abs(v)/260,0,1.3);
    const weight=this.weight;
    // Blend valve-flow radiation with the short pressure front, including
    // crackles which originate in the exhaust after the valve has closed.
    return (1-weight)*shaped+weight*this.radiation*smooth*(1+jet*noise*this.p.texture*.44);
  }

  inletSound(e,cycle,noise,resonance){
    const p=this.p,throttle=e.throttle;
    this.filtered+=(this.demand-this.filtered)*this.sourceTau;
    const velocity=(this.filtered-this.airFlow)/Math.max(.026,p.perCylinderL*.25);
    const butterfly=.055+.945*(1-Math.cos(throttle*Math.PI*.5));
    const individual=p.intake==='itb';
    const cone=p.airCleaner==='trumpets'?1.45:p.airCleaner==='open_filter'?1.21:.82;
    const omega=2*Math.PI*resonance/this.sr*Math.sqrt(.32+.68*butterfly);
    const q=individual?1.5:p.airCleaner==='airbox'?2.9:2.1;
    this.boxSpeed+=omega*(velocity-this.box-this.boxSpeed/q);
    this.box+=omega*this.boxSpeed;
    this.intakeNoise+=(noise-this.intakeNoise)*.32;
    this.noiseSlow+=(this.intakeNoise-this.noiseSlow)*.045;
    const air=Math.min(1.6,Math.abs(this.filtered)/(.06+.13*butterfly));
    this.wind=(this.intakeNoise-this.noiseSlow)*Math.sqrt(air)*(.075+.095*cycle.tipIn)*p.texture;
    const direct=individual?.092:.05;
    return cone*throttle*e.active*(direct*velocity+(individual?.009:.024)*this.boxSpeed+this.rush*this.wind);
  }

  compressor(e){
    // Six main blades as a proxy. Fade to zero before reaching Nyquist.
    const frequency=this.rotorHz*6;
    const cutoff=clamp((.43-frequency/this.sr)*10,0,1);
    this.bladePhase=(this.bladePhase+frequency/this.sr)%1;
    const stream=clamp((e.target.airKgS??0)*4,0,1);
    const level=clamp((e.target.turboLevel??1)*this.rotorHz/2000,0,1.8);
    return e.active*stream*level*cutoff*(.00077+.0027*this.intakeNoise)*Math.sin(2*Math.PI*this.bladePhase);
  }

  mechanical(e,noise){
    const p=this.p;
    this.tappet*=this.tappetDecay;this.injector*=this.injectorDecay;
    const shaft=this.phase*2*Math.PI;
    const belt=(.55+.45*Math.sin(shaft*3))*Math.sin(shaft*12);
    // Approximate tooth contact driven by clutch torque, including overrun.
    const mesh=this.transmission*.0016*Math.sin(shaft*23+.36*Math.sin(shaft));
    const impact=this.tappet*.022+this.injector*(p.injection==='direct'?.023:.008);
    const shell=(1-this.shellDecay)*impact*noise+this.shellTune*this.caseA-this.shellDecay*this.shellDecay*this.caseB;
    this.caseB=this.caseA;this.caseA=shell;
    return (.28+.72*p.texture)*(mesh+impact*noise*.38+shell*.26+.0014*belt*clamp(e.rpm/p.redline,0,1));
  }
}

// Artistic emphasis for Gen 3 only. The delay follows the firing interval,
// not a fixed pitch. Layout, cylinder size and hardware determine the mix.
// No oscillators, sample playback or changes to the firing clock.
function exhaustVoicing(p,sr){
  if(!p.gasFlow)return null;
  const sport=clamp(.50*p.cam+.28*clamp((p.redline-5000)/4000,0,1)+
    (p.intake==='itb'?.15:0)+(p.exhaust==='race'?.12:0),0,1);
  const split=Math.max(...p.runners)/Math.min(...p.runners);
  const unequal=clamp((split-1.1)/1.1,0,1);
  // Strengths of successive-pulse contrast, the low exhaust band and
  // upper harmonics. Samples of a 720-degree pattern accent individual
  // runner contributions without moving the combustion events.
  let contrast=0,low=0,edge=0,roll=400,path=.00065,accent=0,groups=1,air=1;
  switch(p.layout){
    case 'i3':
      contrast=.72;low=.26;edge=.18;roll=280;accent=.34;air=.86;break;
    case 'i4':
      if(p.turbo){
        contrast=.44+.32*unequal;low=.50;edge=.14+.24*sport;
        roll=300;accent=.18+.18*unequal;groups=2;air=.84;
      }else{
        contrast=.14+.54*unequal;low=.15-.38*sport;edge=.38+.43*sport;
        roll=490;accent=.07+.27*unequal;groups=2;
      }
      break;
    case 'i5':
      contrast=.78;low=.12;edge=.28;roll=440;accent=.31;groups=2;air=.83;break;
    case 'i6':
      contrast=-.30;low=.16;edge=.24+.41*sport;roll=540;air=.92;break;
    case 'v4':
      contrast=.29;low=-.12;edge=.62;roll=360;path=.00091;accent=.24;break;
    case 'flat4':
      contrast=.37+.42*unequal;low=.29;edge=.09;roll=310;
      path=.00122+.00068*unequal;accent=.11+.22*unequal;groups=2;air=.74;break;
    case 'v6':
      // Existing bank and pair accents are retained under this response.
      contrast=.095;low=.18;edge=.30+.22*sport;roll=440;path=.00122;air=.77;break;
    case 'v10': {
      const large=clamp((p.perCylinderL-.51)/.29+(p.valvetrain==='ohv'?.42:0),0,1);
      contrast=.18+.57*large;low=.56*large-.14;edge=.34+.49*sport-.24*large;
      roll=590-290*large;path=.00028+.00108*large;air=.89-.18*large;break;
    }
    case 'v12':
      if(p.turbo)return null; // Retain the existing turbo-twelve treatment.
      contrast=-.36;low=.28-.42*sport;edge=.21+.48*sport;roll=660;
      path=.00016;air=.79;break;
    default:return null; // Flat six and V8 already have dedicated responses.
  }
  const weights=Float64Array.from({length:p.cylinders},(_,i)=>
    accent*Math.cos(2*Math.PI*groups*i/p.cylinders));
  return {contrast,low,edge,path,weights,air,pole:1-Math.exp(-2*Math.PI*roll/sr),
    body:0,upper:0};
}

// Damped pressure modes excited by the leading edge of each port opening.
// The difference equation produces a decaying sine per impulse, so pressure
// carries over between events, including across a missed burn or shift cut.
class PortMode {
  constructor(sr,hz,seconds){
    const angle=2*Math.PI*Math.min(hz/sr,.43),r=Math.exp(-1/(seconds*sr));
    this.a=2*r*Math.cos(angle);this.b=r*r;this.scale=Math.sin(angle);
    this.y=0;this.z=0;
  }
  tick(impulse){
    const next=this.a*this.y-this.b*this.z+impulse*this.scale;
    this.z=this.y;this.y=next;return next;
  }
}

class WankelVoice {
  constructor(p,sr){
    const pitch=Math.cbrt(654/p.cc);
    this.open=({restrictive:.18,street:.46,performance:.75,race:1}[p.exhaust]??.46)*(p.turbo?.77:1);
    const tube=({cast:.9,shorty:1.12,unequal:.84,equal:1.04,fourone:1.16,fourtwoone:.98}[p.header]??1);
    const runner=p.runners==='short'?1.23:p.runners==='long'?.82:1;
    this.body=new PortMode(sr,112*pitch,.011);
    this.bark=new PortMode(sr,312*pitch*tube,.0056);
    this.crack=new PortMode(sr,914*tube,.0029);
    this.shell=new PortMode(sr,1680*tube,.0018);
    // Two short returns from the primary and collector. Their fixed travel
    // times colour different shaft orders as the engine runs through them.
    this.primary=new Float32Array(Math.round(sr*.00167/tube));
    this.collector=new Float32Array(Math.round(sr*(p.turbo?.0031:.0049)));
    this.primaryIndex=0;this.collectorIndex=0;this.drift=0;
    this.inletGain=1;this.coast=0;this.mist=0;
    this.edge=new PortMode(sr,2710*tube,.0012);
    this.throat=new PortMode(sr,415*runner*pitch,.004);
    this.bell=new PortMode(sr,1100*runner*(p.intake==='dualrunner'?.86:p.intake==='variable'?1.13:1),.002);
    this.port=0;this.texture=.5;this.phase=0;this.packet=0;
    this.strength=1;this.ripple=0;this.period=1;this.air=0;
    this.pending=0;this.envelope=0;this.seed=417;
  }
  noise(){
    this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0;
    return this.seed/2147483648-1;
  }
  render(e,outputs){
    const [left,inlet,caseSound,right,air]=outputs,p=e.profile,t=e.target,sr=e.sr;
    const smooth=1-Math.exp(-1/(.028*sr)),fade=1-Math.exp(-1/(.012*sr));
    const airFollow=1-Math.exp(-2*Math.PI*3200/sr),decay=Math.exp(-1/(.004*sr));
    const port=finite(t.porting,0,0,100)/100,texture=finite(t.texture,.5,0,1);
    const targetRpm=finite(t.rpm,p.idle,0,18000);
    const demand=finite(t.throttle,0,0,1),work=finite(t.load,0,0,1);
    const cut=t.ignitionCut||t.fuelCut||t.firing===0;
    const burn=cut?0:finite(t.burn,1,0,1);
    const intake=finite(t.intakeLevel,1,0,2.2)*(p.stacks?1.45:p.carb?1.12:.88);
    const tau=2*Math.PI;
    for(let i=0;i<left.length;i++){
      e.rpm+=(targetRpm-e.rpm)*smooth;
      e.throttle+=(demand-e.throttle)*smooth;
      e.load+=(work-e.load)*smooth;
      e.active+=((t.active?1:0)-e.active)*fade;
      e.fuel+=(burn-e.fuel)*fade;
      this.port+=(port-this.port)*smooth;
      this.texture+=(texture-this.texture)*smooth;
      const speed=Math.min(1,e.rpm/p.redline),load=.55*e.load+.45*e.throttle;
      // Reversion spoils successive charges at low gas speed. Bigger ports
      // prolong it into the midrange. Fully clear before even a low limiter.
      const clear=Math.min(p.redline*.81,p.idle+1350+2950*this.port);
      const x=clamp((e.rpm-p.idle-100)/Math.max(1,clear-p.idle-100),0,1);
      const rough=(1-x*x*(3-2*x))*(.26+.74*this.port)*(1-.19*load);
      const hz=e.rpm*p.rotors/60;
      const advance=hz/sr*(1+rough*this.ripple+this.drift);
      this.inletGain+=(intake-this.inletGain)*smooth;
      this.coast+=((cut?1:0)-this.coast)*fade;
      // One expansion per rotor per eccentric shaft revolution. The slow
      // charge recovery cycle groups them into a short bark and a ragged gap.
      this.packet+=advance/(p.rotors*(p.idle/300+this.port*.42))*this.period;
      if(this.packet>=1){this.packet--;this.period=1+(.06+.09*this.texture)*this.noise();}
      this.phase+=advance;
      let impulse=this.pending;this.pending=0;
      if(this.phase>=1){
        this.phase--;
        const wobble=this.noise(),rotor=e.events%p.rotors;
        const strong=this.packet<.43+.05*wobble;
        const charge=strong?1.87-.78*this.packet:.09+.08*wobble;
        const mismatch=(rotor-(p.rotors-1)*.5)*(p.header==='unequal'?.114:.038);
        this.drift=.72*this.drift+this.noise()*(.0016+.006*rough);
        this.strength=(1+rough*(charge-1))*(1+mismatch+wobble*(.03+.055*this.texture+rough*.18));
        this.ripple=(strong?.056:-.044)+.052*wobble;
        e.lastPulseAmplitude=this.strength*e.fuel;
        if(t.petrol){
          e.lastPulseAmplitude*=cut?0:t.firing===1?1:e.petrolStart.catchStrength(t.firing);
          e.petrolStart.stroke(t.petrol,e.rpm,e.lastPulseAmplitude);
        }
        e.events++;
        const fraction=this.phase/advance;
        // Pumping continues on a closed throttle, without firing.
        const pressure=e.lastPulseAmplitude+this.coast*(.24+.52*speed);
        impulse+=pressure*fraction;
        this.pending=pressure*(1-fraction);
        this.envelope=pressure;
      }
      const body=this.body.tick(impulse),bark=this.bark.tick(impulse);
      const crack=this.crack.tick(impulse),edge=this.edge.tick(impulse);
      const throat=this.throat.tick(impulse),bell=this.bell.tick(impulse);
      this.envelope*=decay;
      this.air+=airFollow*(this.noise()-this.air);
      this.mist+=.09*(this.air-this.mist);
      const rasp=(this.air-.8*this.mist)*this.envelope*(.46+1.16*this.texture);
      const bite=this.open+.35*this.port;
      const pulses=body*.74+bark*.61+crack*(.27+.31*bite)+this.shell.tick(impulse)*(.13+.21*bite)
        +edge*(.07+.19*bite)+rasp*(.55+.81*bite);
      // As pulses merge, keep the first four exhaust orders phase locked.
      // Increasing gas velocity transfers energy to the upper orders and
      // exposes the sharper inlet harmonics, especially on open trumpets.
      const angle=tau*this.phase,s1=Math.sin(angle),c1=Math.cos(angle);
      const s2=2*c1*s1,s3=2*c1*s2-s1,s4=2*c1*s3-s2;
      const rise=speed*speed*(3-2*speed);
      const fill=(e.fuel*(.36+.64*load)+.54*this.coast)*rise;
      const s5=2*c1*s4-s3,s6=2*c1*s5-s4,s7=2*c1*s6-s5,s8=2*c1*s7-s6;
      const upper=clamp((sr*.46/Math.max(1,hz)-8)/2,0,1);
      const shaft=tau*(e.events%p.rotors+this.phase)/p.rotors;
      const growl=p.rotors>1?Math.sin(shaft*(p.rotors-1))*.28+Math.sin(shaft*(p.rotors+1))*.20:0;
      const treble=upper*(s5*.41-s6*.34-s7*.23+s8*.20);
      const howl=fill*(growl+s1*.66+s2*(.31+.33*bite)+s3*(.16+.42*bite)+s4*(.08+.29*bite)+
        treble*(.32+.76*bite)+rasp*(.34+.46*bite));
      const level=e.active*(.047+.042*load)*Math.min(1.28,Math.sqrt(46/Math.max(1,hz)));
      const direct=level*pulses*(1-.18*rise)+e.active*.059*howl;
      const note=direct-.34*this.primary[this.primaryIndex]+.26*this.collector[this.collectorIndex];
      this.primary[this.primaryIndex]=direct;this.collector[this.collectorIndex]=direct;
      if(++this.primaryIndex===this.primary.length)this.primaryIndex=0;
      if(++this.collectorIndex===this.collector.length)this.collectorIndex=0;
      const induction=level*(.31+.62*load)*(throat*.67+bell*.32+rasp*.32)+
        e.active*.05*fill*(s2-.68*s3+.46*s4+.37*treble);
      const carried=this.coast*speed;
      const casing=level*(crack*.19+edge*.14)+e.active*speed*(.008*Math.sin(shaft*3)+
        carried*(.023*Math.sin(shaft*2)+.018*Math.sin(shaft*3)+.035*this.mist));
      e.transitionL*=1-fade;e.transitionR*=1-fade;e.transitionI*=1-fade;e.transitionM*=1-fade;e.transitionP*=1-fade;
      left[i]=e.lastL=note+e.transitionL;
      e.lastR=note+e.transitionR;if(right)right[i]=e.lastR;
      inlet[i]=e.lastI=induction*this.inletGain+e.transitionI;
      caseSound[i]=e.lastM=casing+e.transitionM;
      if(t.petrol){
        e.petrolStart.mix(e,outputs,i);
        e.lastL=left[i];e.lastR=right?right[i]:left[i];e.lastI=inlet[i];e.lastM=caseSound[i];
      }
      e.lastProp=e.transitionP;if(air)air[i]=e.lastProp;
    }
  }
}

// A four-stroke diesel has one compression firing per cylinder per 720°.
// Keep injection, the pressure front, exhaust opening and valve seating on the
// same crank clock. Structure-borne impacts do not go through the silencer.
class CompressionVoice {
  constructor(p,sr) {
    const scale=Math.sqrt(80/p.bore)*(p.alloy?1.115:1), size=p.stroke/100;
    this.opposed=p.bankLayout?.startsWith('flat');
    this.bankGain=this.opposed?.48:p.bankLayout==='v8'&&p.crank!=='flatplane'?.52:.34;
    this.large=clamp((p.stroke-100)/83,0,1);
    const mode=(hz,ms)=>new PortMode(sr,hz,ms*.001);
    // Two collector resonances follow the actual cylinder order, including
    // adjacent firings on one bank. The pressure sum survives a mono mix.
    this.bankA=mode((this.opposed?141:102)/size,11*size);
    this.bankB=mode((this.opposed?167:116)/size,10*size);
    this.stack=mode(109/size,7.4*size);
    this.pipe=mode(211*(1-.09*p.manifold)/size,6.3*size);
    this.bark=mode(435/size,4.7*size);
    this.lip=mode(924/size,2.3*size);
    this.head=mode(1080*scale,3.4/scale);
    this.liner=mode(2190*scale,1.75/scale);
    this.ping=mode(4090*scale,1.3/scale);
    this.skirt=mode(545*scale,4.5/scale);
    this.pump=mode((p.mechanical?2970:3570)*scale,1.5);
    this.seat=mode(1610*scale,1.9);
    this.inlet=mode(322*(1+.21*p.runner)/size,6.2*size);
    this.chest=mode(144/size,10*size);
    this.slap=mode((p.mechanical?815:1360)*scale,2.1/scale);
    this.valve=mode((p.mechanical?4220:2400)*scale,1.7/scale);
    this.bell=mode(6120*scale,1.1);
    this.caseLow=mode(375*scale,4/scale);
    // Air continues through an unthrottled diesel with the injectors off.
    // Compression reactions excite the crankcase even on a trailing throttle.
    this.compression=mode(176/size,(p.mechanical?3.9:6.4)*size);
    // Short, overlapping bands of structural noise rather than a sustained
    // tone. The VE pump and the much larger unit-injected six ring differently.
    this.cover=mode(p.mechanical?1190:645,1.7);
    this.rocker=mode(p.mechanical?1020:915,1.2);
    this.bed=mode(p.mechanical?405:248,3.2);
    this.clatter=0;this.engage=0;this.snap=0;this.meshPhase=0;
    // Broad compressor / duct resonances. Turbulence excites these bands
    // after spool-up and persists briefly after the rack closes.
    this.diffuser=mode(1380,1.25);
    this.scroll=mode(1810,1.16);
    this.tip=mode(4740,.64);
    this.plenum=mode(943,1.25);
    this.returnAir=0;
    this.mechGain=p.system==='indirect'?1.08:p.mechanical?1.45:p.system==='rail'?.34+.36*this.large:this.large*1.15;
    this.driveLevel=p.drive==='chain'?.8:p.drive==='belt_chain'?.7:1;
    this.tappetLevel=p.head==='dohc'?.83:1;
    this.secondWhirl=0;
    this.drive=mode(380*scale,4.1);
    this.starterGear=mode(405*scale,4.8);
    this.pinion=mode(930*scale,3.1);
    this.wasCranking=false;this.clunk=0;this.motor=0;
    this.caseLP=0;this.pipeLP=0;this.motion=0;
    this.airMass=1;this.freewheel=0;this.vent=0;this.ventTail=0;this.fanPhase=0;this.fanWind=0;
    this.retarder=mode(320/size,5.6);
    this.brakeEdge=mode(740/size,3.5);
    this.gearCase=mode(540*scale,3.7);
    this.slow=0;this.spray=0;this.tick=0;this.hunt=0;
    this.phase=0;this.drift=0;this.air=0;this.metal=0;
    this.blow=0;this.ring=0;this.whirl=0;this.turbo=0;this.seed=7591;
    // Valve and pump impacts continue on fuel cut.
    // Store fractional event positions and advance them in firing intervals.
    // A valve can close more than half a four-stroke cycle after injection.
    // Keep its slot alive for large cylinder counts too.
    this.queue=Array.from({length:Math.max(4,Math.ceil(.57*p.cylinders))},()=>({bank:0,front:-1,open:-1,seat:-1,slap:-1,tap:-1,release:-1,braking:0,side:0,charge:0,hit:0,trim:1}));
  }
  noise(){
    this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0;
    return this.seed/2147483648-1;
  }
  render(e,outputs){
    const [left,intake,block,right,air]=outputs,p=e.profile,t=e.target,d=t.diesel;
    const sr=e.sr, tau=2*Math.PI;
    const follow=1-Math.exp(-1/(sr*.026)),fade=1-Math.exp(-1/(sr*.012));
    const envelope=Math.exp(-1/(sr*.006)),impact=Math.exp(-1/(sr*.0026));
    const airPole=1-Math.exp(-tau*2350/sr),metalPole=1-Math.exp(-tau*5400/sr);
    const rpm=finite(t.rpm,p.idle,0,p.redline),dose=finite(d?.dose,0,0,1.5);
    const airMass=finite(d?.airCharge,1,.3,3);
    const release=clamp((d?.brakeNm??0)/(p.cylinders*(p.bore/100)**2*p.stroke*.18),0,1.5);
    const texture=finite(t.texture,.62,0,1),cold=finite(t.cold,0,0,1);
    const intakeLevel=finite(t.intakeLevel,1,0,2.2),turboLevel=finite(t.turboLevel,.6,0,2.2);
    const cut=t.fuelCut||t.ignitionCut||!d||d.mg<=0;
    const sprayStrength=cut?0:Math.min(1,dose/.045);
    const turbo=p.charged?finite(t.shaftRpm,0,0,220000)/p.turboRpm:0;
    const large=this.large, pump=p.mechanical, pd=p.system==='unit' && p.cylinders===4;
    const delay=finite(d?.delayDeg,3,0,30),advance=finite(d?.advance,8,-5,30);
    const duration=finite(d?.duration,10,4,50),pilot=finite(d?.pilot,0,0,.15);
    const rise=finite(d?.rise,1,0,28);
    const cranking=!!d?.cranking, catching=1-(d?.catchFraction??1);
    if(cranking!==this.wasCranking){
      if(cranking)this.engage=Math.round(.055*sr);
      else {this.clunk=2.2;this.snap=1.3;}
      if(cranking){
        e.rpm=rpm;this.phase=.62;this.drift=0;
        for(const q of this.queue)q.front=q.open=q.seat=q.slap=q.tap=q.release=-1;
      }
      this.wasCranking=cranking;
    }
    if(d?.held && !e.events)e.rpm=rpm;
    const step=p.cylinders/720;
    const blockPole=1-Math.exp(-tau*(pump?2900:2080)/sr),pipePole=1-Math.exp(-tau*1850/sr);
    const motion=clamp((rpm-p.idle)/(p.redline-p.idle),0,1);
    const velocity=Math.pow(motion,.74);
    const decay=Math.exp(-1/(sr*(pump?.005:.0065)));
    const wear=this.mechGain*(.77+.41*texture);
    const breathing=(p.open?1.62:1)*(1+.075*p.runner);
    const camTap=(1+.17*Math.abs(p.cam))*this.tappetLevel;
    for(let i=0;i<left.length;i++){
      e.active+=((t.active?1:0)-e.active)*fade;
      e.rpm+=(rpm-e.rpm)*follow;
      e.load+=((cut?0:Math.max(0,dose-.067))-e.load)*follow;
      this.airMass+=(airMass-this.airMass)*follow;
      this.vent+=(release-this.vent)*fade;
      this.freewheel+=((cranking?0:1-sprayStrength)-this.freewheel)*fade;
      this.turbo+=(turbo-this.turbo)*follow;
      this.motion+=(velocity-this.motion)*follow;
      const speed=e.rpm/p.redline, hz=e.rpm/60*p.cylinders*.5;
      const inc=hz/sr*(1+this.drift);
      this.phase+=inc;
      let bank=0,vent=0,squeeze=0,injection=0,front=0,open=0,seat=0,slap=0,tap=0;
      if(this.phase>=1){
        this.phase--;
        const index=e.events%p.cylinders, q=this.queue[e.events%this.queue.length];
        q.bank=p.sides?.[index]??0;
        const wobble=this.noise(),idle=clamp((p.idle*1.65-e.rpm)/(p.idle*.65),0,1);
        // Repeatable cylinder balance and small cycle-to-cycle changes.
        const scatter=(pump?.31:pd?.172:.21)+cold*.13;
        const balance=(1+catching*wobble*.51)*(1+scatter*(Math.sin(index*2.399)+wobble*(.31+idle*.67)));
        // Small differences in the transmission of each impact from front
        // to rear of the block keep the cam cadence audible at constant speed.
        q.trim=1+.41*Math.cos(index*tau/p.cylinders)+.19*wobble;
        this.hunt=.78*this.hunt+.22*this.noise();
        const jitter=this.noise()*(1+idle*(pump?6:3));
        q.slap=(advance+8+large*6+jitter)*step;
        q.release=Math.max(1,advance-2)*step;
        q.braking=this.vent*(.94+.1*wobble);
        q.tap=(pd?52+jitter*3:pump?72+jitter*2:39+jitter*3)*step;
        this.drift=d?.held?0:this.hunt*(.005+(pd?.125:.022)*idle)+wobble*(.005+idle*(pd?.054:pump?.021:.014)+cold*.019);
        squeeze=(this.motion+.95*catching)*(.74+.31*speed)*(.93+.14*wobble);
        injection=sprayStrength*balance*(pump?1.15:pd?1:.76)*p.nozzle;
        q.front=Math.max(.4,delay+jitter*.28)*step;
        q.open=(advance+132-6*p.cam+duration*.13+1.7*wobble)*step;
        q.seat=(advance+365+jitter*2)*step;
        q.hit=(p.system==='indirect'?.72:p.system==='rail'?.87:1)*sprayStrength*balance*(.41+Math.sqrt(rise*.11))*(1+.55*cold)*(1-1.6*pilot)*q.trim;
        // Skirt reversal follows piston speed and side thrust. Only the
        // pressure-driven portion disappears when the rack closes.
        const pistonSpeed=p.stroke*e.rpm/30000;
        q.side=q.hit+(.14+.064*pistonSpeed+.62*this.freewheel)*this.motion*(1+.28*cold)*q.trim;
        // Pumping pulses depend on through-flow, not net shaft work.
        const airVelocity=this.motion*Math.sqrt(this.airMass)*(pd?1:.76+.24*this.motion);
        const pumped=.16+.12*speed+(pd?.95:pump?.65:.64)*airVelocity*(1-.34*Math.min(1,e.load));
        const fired=(1.18+.15*large)*e.load*(1+.004*(duration-15));
        q.charge=balance*(pumped+fired*(1-.41*this.motion));
        e.lastPulseAmplitude=q.hit;
        e.events++;
      }
      for(let j=0;j<this.queue.length;j++){
        const q=this.queue[j];
        if(q.front>=0 && (q.front-=inc)<0)front+=q.hit;
        if(q.release>=0 && (q.release-=inc)<0)vent+=q.braking;
        if(q.open>=0 && (q.open-=inc)<0){open+=q.charge;bank+=q.charge*q.bank;}
        if(q.seat>=0 && (q.seat-=inc)<0)seat+=q.trim;
        if(q.slap>=0 && (q.slap-=inc)<0)slap+=q.side*(.58+.44*this.noise());
        if(q.tap>=0 && (q.tap-=inc)<0)tap+=q.trim*(.55+.48*this.noise());
      }
      const white=this.noise();
      this.air+=(white-this.air)*airPole;
      this.metal+=(white-this.metal)*metalPole;
      const hiss=this.metal-this.air;
      this.slow+=.032*(this.air-this.slow);
      this.spray=this.spray*impact+slap+.5*seat;
      this.tick=this.tick*impact+tap;
      this.ring=this.ring*impact+front+.34*injection;
      this.blow=this.blow*envelope+open;
      // Long, low-frequency expansion and a turbulent pressure front. The
      // relative level of the two grows with delivered work at fixed RPM.
      const tail=(pump?.47:.83)*this.stack.tick(open)+.61*this.pipe.tick(open)+
        (.37+.36*e.load)*this.bark.tick(open)+(.21+.21*e.load)*this.lip.tick(open);
      const flow=(this.air+.68*this.slow)*this.blow*(.34+.7*e.load+.14*this.motion)*(.43+.8*texture);
      const casing=this.skirt.tick(front)*.52+this.head.tick(front)*.68+
        this.liner.tick(front)*(.62+.26*texture)+this.ping.tick(front)*(.14+.21*texture);
      const gear=this.driveLevel*this.pump.tick(injection)*(pump?.58:.42)+this.seat.tick(seat)*(.21+.04*p.valves);
      const slapSound=this.slap.tick(slap)*.64+this.bell.tick(slap)*.29+this.caseLow.tick(slap)*.4;
      const taps=this.valve.tick(tap)*camTap*(pump?.53:pd?.36:.4);
      const chatter=slapSound+taps+hiss*(this.tick+this.spray)*1.56;
      const shaft=tau*((e.events%p.cylinders)+this.phase)*2/p.cylinders;
      const rattle=hiss*this.ring*(.84+1.37*texture);
      const vibration=this.chest.tick(open)*(.13+.24*large)+
        (Math.sin(shaft)+.43*Math.sin(shaft*2))*(.041+.095*large)*(.5+e.load);
      const rotating=(pump?.46:.78)*this.compression.tick(squeeze)+.48*this.drive.tick(squeeze)+
        this.motion*(.105*Math.sin(shaft*2)+.065*Math.sin(shaft*3));
      const filling=breathing*(this.inlet.tick(open)+this.air*(.06+.19*this.motion+.31*e.load));
      // Retain the rise in event density at speed. Separate headroom for
      // sustained firing from inertia-driven impacts on a motored engine.
      const norm=Math.sqrt(38/Math.max(26,hz));
      const motionGain=1+this.motion*(1-Math.min(1,e.load));
      const mechanicalGain=norm*(1+(pump?.44:.59)*(motionGain-1)*this.motion);
      this.ventTail=this.ventTail*impact+vent;
      const brakePulse=this.retarder.tick(vent)*2.3+this.brakeEdge.tick(vent)*2+
        this.ventTail*(this.air*5+2.2*hiss);
      const growl=norm*((tail+flow)*(1+.24*(motionGain-1))+brakePulse)+vibration;
      const mesh=this.gearCase.tick((tap+.42*seat)*this.motion)*(.21+.18*large);
      // Shaft-driven cooling fan, strongest on the industrial six. Blade
      // passage modulates broadband airflow rather than a pure whistle.
      this.fanPhase=(this.fanPhase+e.rpm*(pd?0:pump?7:9)/(60*sr))%1;
      this.fanWind+=(this.air-this.fanWind)*airPole*.19;
      const fan=(pd?0:pump?.8:1.65)*this.motion*speed*
        (this.fanWind+.32*this.air)*(.92+.23*Math.sin(tau*this.fanPhase));
      // Short solenoid impacts and rough gear noise pulse with the starter
      // load. The pinion disengages as the first cylinders fire.
      this.motor+=((cranking?1:0)-this.motor)*fade;
      this.meshPhase=(this.meshPhase+e.rpm*(pump?106:126)/(sr*60))%1;
      if(this.engage>0 && --this.engage===0){this.clunk=2.6;this.snap=2.7;}
      this.snap*=envelope;
      const grinding=this.motor*(.38+.22*Math.sin(tau*this.phase))*(white+.42*this.air+
        .14*Math.sin(tau*this.meshPhase+1.45*Math.sin(tau*this.phase)))+this.snap*white;
      this.clatter=this.clatter*decay+.52*vent+.74*front+.36*slap+.24*seat+.22*tap+.35*squeeze;
      const surface=white*(this.clatter+.12*this.motion)*Math.sqrt(48000/sr);
      const casting=this.cover.tick(.19*surface+.46*front+.35*slap)+
        this.rocker.tick(.185*surface+.32*tap+.22*seat)+this.bed.tick(.074*surface+.31*front+.15*squeeze);
      const impacts=wear*(pump?1:.83+.17*e.load)*(casting+surface*(pump?.91:.55)+this.ring*hiss*2.35);
      const starter=this.starterGear.tick(this.clunk+grinding*.08)+
        this.pinion.tick(this.clunk*.63+grinding*.145)+grinding*1.24;
      this.clunk=0;
      const rolling=1+this.freewheel*this.motion*(pump?.46:pd?.2:.29);
      const structure=starter+fan+mechanicalGain*rolling*(mesh+impacts+.85*casing+gear+.72*rattle+vibration*.68+chatter+rotating);
      this.caseLP+=(structure-this.caseLP)*blockPole;
      this.pipeLP+=(growl-this.pipeLP)*pipePole;
      const collectorA=p.sides?this.bankA.tick((open-bank)*.5):0;
      const collectorB=p.sides?this.bankB.tick((open+bank)*.5):0;
      const split=e.active*norm*this.bankGain*.057;
      const exhaust=e.active*(.042+.009*large+.008*speed)*(.22*growl+.78*this.pipeLP)*(1+(pd?.23:.06)*this.motion*(1-Math.min(e.load,1)));
      const mechanical=e.active*(.062+.018*large)*(.32*structure+.68*this.caseLP);
      const induction=e.active*intakeLevel*.049*mechanicalGain*filling;
      this.whirl=(this.whirl+this.turbo*p.turboRpm/(60*sr))%1;
      let whistle=Math.sin(tau*this.whirl)+.33*Math.sin(tau*2*this.whirl);
      if(p.twins){
        this.secondWhirl=(this.secondWhirl+this.turbo*p.turboRpm*1.017/(60*sr))%1;
        const second=p.sequential?clamp((speed-.4)/.23,0,1):1;
        whistle=(1-.28*second)*whistle+.51*second*Math.sin(tau*this.secondWhirl);
      }
      let rush=0;
      if(large>.65){
        // Turbine pitch follows shaft speed. Keep the louder, diffuse rush
        // under load independent from the pitched component on coast-down.
        const spill=Math.max(0,this.turbo-e.load);
        this.returnAir+=(spill-this.returnAir)*follow;
        const turbulence=white*Math.sqrt(48000/sr)*(.94+.06*Math.sin(tau*this.whirl));
        const band=.24*this.plenum.tick(turbulence)+.17*this.diffuser.tick(turbulence)+
          .19*this.scroll.tick(turbulence)+.17*this.tip.tick(turbulence);
        rush=(.16+.84*this.turbo)*(.96*e.load+1.34*this.returnAir)*(.044*band+.081*hiss);
      }
      const spool=e.active*turboLevel*this.turbo*(p.open?1.32:1)*(1-.1*p.vane)*
        ((pd?.023:pump?.016:.019)*(.17+.52*e.load)*whistle+.085*this.air+rush);
      e.transitionL*=1-fade;e.transitionR*=1-fade;e.transitionI*=1-fade;e.transitionM*=1-fade;e.transitionP*=1-fade;
      left[i]=e.lastL=exhaust+split*(collectorA+.27*collectorB)+e.transitionL;
      e.lastR=exhaust+split*(collectorB+.27*collectorA)+e.transitionR;if(right)right[i]=e.lastR;
      intake[i]=e.lastI=induction+e.transitionI;
      block[i]=e.lastM=mechanical+e.transitionM;
      e.lastProp=spool+e.transitionP;if(air)air[i]=e.lastProp;
    }
  }
}

// Starter shaft, gear case and unlit cylinders. Driven by the same shaft
// and cylinder events as the exhaust, except during free inertia wind-up.
class AircraftMechanics {
  constructor(p,sr){
    this.sr=sr;this.seed=331+p.cylinders;
    const size=clamp(Math.sqrt(p.perCylinderL),.68,1.85);
    this.caseMode=new PortMode(sr,347/size,.012);
    this.lash=new PortMode(sr,1190/size,.005);
    this.chest=new PortMode(sr,125/size,.010);
    this.port=new PortMode(sr,(p.openStubs?213:156)/size,.008);
    this.hub=new PortMode(sr,168/size,.014);
    this.bark=new PortMode(sr,(p.openStubs?335:195)/size,.016);
    this.uneven=p.radial?.52:p.rotary?.6:.34;
    this.burst=this.breath=this.roller=0;
    this.valve=p.sleeve?.28:1;
    this.gain=clamp(size,.82,1.33)*Math.sqrt(6/p.cylinders);
    this.follow=1-Math.exp(-1/(sr*.023));
    this.fast=1-Math.exp(-2*Math.PI*1950/sr);
    this.slow=1-Math.exp(-2*Math.PI*180/sr);
    this.release=Math.exp(-1/(sr*.028));
    this.speed=this.fastNoise=this.slowNoise=this.body=this.mesh=this.wander=0;
    this.hit=this.pump=this.stroke=this.chatter=this.tail=0;
    this.pressure=this.pulseLow=0;
    this.pulseDecay=Math.exp(-1/(sr*.012));
    this.state='running';this.engaged=false;this.first=false;
  }
  noise(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/2147483648-1;}
  update(t){
    const engaged=t.starterEngaged??(t.starter>0 && t.rpm>0);
    const state=t.aircraftState??(t.starter>0?(engaged?'cranking':'energizing'):
      t.firing===0?(t.rpm?'stopping':'stopped'):(t.firing??1)<1?'catching':'running');
    if(state!==this.state){
      if(state==='stopping'||state==='stopped')this.burst=this.breath=0;
      if(state==='energizing'||state==='cranking')this.hit+=.38;
      if(state==='catching')this.first=true;
      if(state==='stopping')this.hit+=.32;
      if(state==='stopped'&&this.state==='stopping')this.hit+=.23;
      this.state=state;
    }
    if(engaged!==this.engaged)this.hit+=engaged?.76:-.46;
    this.engaged=engaged;
    if(state!=='stopped'&&state!=='running')this.tail=this.sr*.42;
  }
  catchStrength(firing){
    if(firing===0)return 0;
    const lit=this.first||this.noise()*.5+.5<firing;
    this.first=false;
    if(lit){
      this.burst=this.gain*(1-firing)**1.5*(.9+.36*this.noise());
      this.breath=Math.min(1.2,this.breath+this.burst);
    }
    return lit?1+(1-firing)*(1.4+.45*this.noise()):0;
  }
  compress(rpm,unlit){
    const level=unlit*this.gain*(.82+this.uneven*this.noise())*clamp(rpm/85,0,1);
    this.stroke+=level*clamp(1.04-rpm/1520,.15,1);
    this.pump=Math.min(1.55,this.pump+level*.85);
    this.pressure+=level*.34;
  }
  sample(t,rpm){
    if(this.state==='running'||this.state==='stopped')this.tail--;
    const n=this.noise();
    this.fastNoise+=(n-this.fastNoise)*this.fast;
    this.slowNoise+=(this.fastNoise-this.slowNoise)*this.slow;
    this.body+=(this.slowNoise-this.body)*this.slow;
    const band=this.fastNoise-this.slowNoise;
    // Brush noise and short, irregular contact impulses. A loaded pinion
    // slows down as each compression comes round. No sustained sine tone.
    const motor=this.state==='stopped'?0:(t.starterSpeed??t.starter??0);
    this.speed+=(motor-this.speed)*this.follow;
    this.wander+=(n-this.wander)*this.follow;
    const free=t.starterType==='inertia'&&!this.engaged;
    const speed=this.speed*(1+this.wander*1.8-.09*this.pump);
    this.mesh+=speed*(free?268:186)/this.sr;
    this.roller+=speed*(free?99:76)/this.sr;
    let bearing=0;
    if(this.roller>=1){this.roller-=1+.16*n;bearing=speed*(.21+.11*n);}
    let tooth=0;
    if(this.mesh>=1){this.mesh-=1+.135*n;tooth=speed*(.096+.067*n);}
    const drive=speed*(free?.67:.63);
    this.chatter+=Math.abs(this.hit);
    // Round off each compression impulse before radiating it through the
    // case. Distinct slow chuffs merge into airflow at flight RPM.
    this.pressure*=this.pulseDecay;
    this.pulseLow+=(this.pressure-this.pulseLow)*this.slow;
    const strike=this.hit*.72+this.stroke*.106+tooth;
    const casing=this.caseMode.tick(strike+band*(this.pump*.003+drive*.011));
    const gear=this.lash.tick(this.hit+tooth*.62+this.stroke*.13*this.valve);
    const hub=this.hub.tick(bearing);
    const chest=this.chest.tick(this.stroke+.72*this.hit);
    const bark=this.bark.tick(this.burst);
    const rush=this.breath*(.027*band+.22*this.body);
    const port=this.port.tick(this.stroke);
    this.block=.37*casing+.16*gear+.15*chest+.32*hub+.33*(this.pressure-this.pulseLow)+band*(.145*drive+.25*this.chatter+.031*this.valve*this.pump)
      +this.slowNoise*.46*drive;
    this.inlet=this.pump*(.049*band+.33*this.body)+port*.046;
    this.puff=.0055*port+.0035*chest+this.pump*(.075*this.body+.0014*band)+.056*bark+rush;
    this.burst=0;this.breath*=this.release;
    this.wash=this.body*this.pump*clamp(rpm/1200,0,1);
    this.hit=this.stroke=0;this.chatter*=this.release;this.pump*=this.release;
  }
}

// Marine sound is coupled to the cylinder clock. Water in the outlet can
// discharge after ignition stops. Neither a hull nor a prop is an air rotor.
class MarineVoice {
  constructor(p,sr){
    this.sr=sr;this.redline=p.redline;this.seed=4091+p.cylinders;
    this.small=p.twoStroke&&p.displacementL<.4;
    this.hand=p.hotBulb||this.small||p.cylinders<=2;
    this.water=p.wet||p.submerged;
    this.hot=p.hotBulb;
    const size=clamp(p.perCylinderL**.32,.56,1.7);
    this.crankAngle=this.flutter=this.oil=this.impulse=0;
    this.speedFactor=clamp(1.7/p.cylinders,.12,1);
    this.bearing=new PortMode(sr,396/size,.009);
    this.manifold=new PortMode(sr,clamp(145/size,73,250),.041);
    this.plume=new PortMode(sr,clamp(83/size,47,120),.047);
    this.weight=clamp(Math.sqrt(3/p.cylinders),.35,1.32);
    this.crank=new PortMode(sr,235/size,.011);
    this.caseMode=new PortMode(sr,670/size,.005);
    this.bed=new PortMode(sr,105/size,.021);
    this.throat=new PortMode(sr,173/size,.022);
    this.stack=new PortMode(sr,clamp(195/(.7+p.tailpipe*.42),64,310),.016);
    this.gulps=[95,136,202,283].map(hz=>new PortMode(sr,hz/Math.sqrt(size),.011));
    const pole=hz=>1-Math.exp(-2*Math.PI*hz/sr);
    this.broad=pole(1250);this.mid=pole(340);this.deep=pole(115);
    this.fall=Math.exp(-1/(.042*sr));this.long=Math.exp(-1/(.113*sr));
    this.brush=this.band=this.low=this.waterMass=this.bubbles=0;
    this.hit=this.motor=this.mesh=this.stroke=this.fire=this.vent=this.tick=0;
    this.lash=this.delay=this.late=this.knock=this.wake=0;
    this.mode='running';this.first=false;this.gear=undefined;
  }
  noise(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/2147483648-1;}
  update(m){
    const mode=m?.state??'running';
    if(mode!==this.mode){
      if(mode==='cranking')this.hit+=.47;
      if(mode==='catching'){this.first=true;this.hit-=.25;}
      if(mode==='coasting')this.hit+=.24;
      if(mode==='stopped'&&this.mode==='coasting')this.hit+=.38;
      this.mode=mode;
    }
    if(m&&this.gear!==undefined&&this.gear!==m.neutral&&mode==='running')this.hit+=.48;
    this.gear=m?.neutral;
  }
  catchStrength(f){
    if(!f)return 0;
    const lit=this.first||this.noise()*.5+.5<f;
    this.first=false;
    return lit?1+(1-f)*1.15:0;
  }
  event(rpm,amplitude){
    const strength=this.weight*(.87+.21*this.noise());
    const pressure=strength*clamp(rpm/75,0,1)*clamp(1.18-rpm/2300,.27,1);
    this.stroke+=pressure;
    const energy=Math.min(1.6,Math.max(0,amplitude))*strength;
    this.fire+=energy;
    this.knock+=energy*(this.hot?1.6:.55);
    this.flutter=.58*this.flutter+.42*this.noise();
    this.vent=Math.min(2,this.vent+pressure*.81+energy*.53);
    // Unloaded bearing knock on the return stroke and delayed discharge
    // through the water jacket. A paired twin shares the same impulse.
    if(!this.delay)this.delay=Math.round(this.sr*clamp(19/Math.max(1,rpm),.012,.17));
    this.late+=pressure*.65+energy*.26;
    if(this.water)this.waterMass=Math.min(1.55,this.waterMass+.92*energy+.12*pressure);
  }
  sample(t,rpm,propLoad){
    const n=this.noise();
    this.brush+=(n-this.brush)*this.broad;
    this.band+=(this.brush-this.band)*this.mid;
    this.low+=(this.band-this.low)*this.deep;
    const hiss=this.brush-this.band;
    const motion=clamp(rpm/130,0,1),speed=clamp(rpm/this.redline,0,1);
    const m=t.marine;
    this.motor+=((m?.starterSpeed??0)-this.motor)/(this.sr*.021);
    this.mesh+=this.motor*(this.small?94:this.hand?27:210)/this.sr;
    this.crankAngle=(this.crankAngle+rpm/(60*this.sr))%1;
    const strokePhase=.5+.5*Math.cos(2*Math.PI*this.crankAngle);
    const rotating=motion*(.18+.82*strokePhase**3)*this.speedFactor;
    // A slow flywheel exposes bearings and the hollow return stroke
    // between firings. The casing responds to each distinct pressure rise.
    this.oil+=(this.low-this.oil)*this.deep*.42;
    this.impulse=this.fire+this.impulse*this.fall;
    let contact=0;
    if(this.mesh>1){this.mesh-=1+.23*n;contact=this.motor*(this.hand?.21+.11*n:.15+.072*n);}
    if(this.delay&&--this.delay===0){
      this.lash=this.late;this.late=0;
      if(this.water)this.bubbles=Math.min(1.4,this.bubbles+this.waterMass);
    }
    const impulse=this.hit+this.stroke*.25+this.fire*.36+contact*.55;
    const caseHit=this.caseMode.tick(impulse+.45*this.lash+contact);
    const iron=this.crank.tick(this.hit+.24*this.stroke+contact+.17*this.lash);
    const bearing=this.bearing.tick(.32*this.lash+.13*this.hit+.01*hiss*rotating);
    const gulp=this.manifold.tick((this.lash*.44+this.fire*.57)*(1+this.flutter*.48));
    const plume=this.plume.tick(this.fire*.65+this.stroke*.19);
    const body=this.bed.tick(impulse+.22*this.lash);
    const stack=this.stack.tick(this.fire+.18*this.stroke);
    const breath=this.throat.tick(.41*this.stroke+.25*this.lash);
    this.tick+=Math.abs(this.hit)+.26*this.lash;
    this.wake+=(propLoad*motion-this.wake)/(this.sr*.12);
    this.block=.23*caseHit+.33*iron+.18*body+.22*bearing+
      hiss*(.18*this.tick+.086*this.knock+.048*this.motor)+this.band*(.14*this.motor+.025*motion+.15*rotating);
    this.inlet=.112*breath+this.vent*(.062*hiss+.32*this.low)+rotating*.43*this.low;
    this.pressure=stack*(this.hot?.046:.013)+this.speedFactor*(.019*gulp+.025*plume)
      +this.vent*(.044*this.low+.002*hiss)+.054*this.oil*rotating
      +this.oil*Math.min(1.4,this.impulse)*.18;
    this.splash=0;
    if(this.water){
      // Finite clusters of bubbles, with different sizes and intervals.
      const chance=this.bubbles*(62+42*speed)/this.sr;
      const bubble=this.noise()+1<2*chance?Math.floor((this.noise()+1)*2):-1;
      for(let k=0;k<4;k++)this.splash+=this.gulps[k].tick(k===bubble?this.bubbles*(.5+.4*this.noise()):0);
      this.splash=.013*this.splash+this.bubbles*(.022*this.band+.003*hiss);
    }
    this.splash+=this.wake*(.039*this.low+.008*this.band);
    this.hit=this.fire=this.stroke=this.lash=0;
    this.vent*=this.long;this.tick*=this.fall;this.knock*=this.fall;
    this.waterMass*=this.long;this.bubbles*=this.long;
  }
}

// Starter, compression and key-off sounds share the existing firing order.
// Separate random sequence so brush noise cannot alter the running voice.
class PetrolMechanics {
  constructor(p,sr){
    this.sr=sr;this.seed=31257;
    this.rotary=p.layout==='rotary2';
    const scale=this.rotary?1.14:clamp(88/(p.boreMm||86),.74,1.28);
    this.size=1/scale;
    this.teeth=this.rotary?108:Math.round(132/scale);
    this.mass=new PortMode(sr,89*scale,.010);
    this.housing=new PortMode(sr,236*scale,.006);
    this.drive=new PortMode(sr,470*scale,.003);
    this.latch=new PortMode(sr,1420*scale,.002);
    this.pipe=new PortMode(sr,71*scale,.013);
    this.rate=1-Math.exp(-1/(.017*sr));
    this.decay=Math.exp(-1/(.032*sr));
    this.armature=this.phase=this.contact=this.kick=this.breath=this.pulse=this.motor=this.brush=0;
    this.gain=1;
  }
  noise(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/2147483648-1;
  }
  update(s){
    if(s?.state!==this.state){
      if(s?.state==='cranking')this.contact+=.42;
      if(s?.state==='catching')this.first=true;
      if(s?.state==='coasting')this.contact+=.06;
      if(s?.state==='stopped'&&this.state==='coasting'){this.kick+=.29;this.contact+=.12;}
      this.state=s?.state;
    }
    if(this.engaged&&!s?.starterSpeed)this.contact+=.21;
    this.engaged=!!s?.starterSpeed;
  }
  catchStrength(firing){
    if(!firing)return 0;
    if(this.first){this.first=false;return 1.48;}
    return (1+this.noise())*.5>firing?0:.83+.35*firing+.18*this.noise();
  }
  stroke(s,rpm,hit){
    const speed=clamp(rpm/2300,0,1);
    const force=(1-s.firing)*(.85+.15*this.noise());
    this.kick+=force*(this.rotary?.105:.14)*(1-.54*speed);
    this.breath+=force*.86;
    this.pulse+=force*(.046+.028*speed)+hit*(1-s.firing)*.48;
  }
  mix(e,out,i){
    const s=e.target.petrol,[left,air,block,right]=out;
    const rpm=e.rpm, speed=clamp(rpm/1500,0,1);
    // Preserve valve train and pumping whilst turning, let the last exhaust
    // pulse decay naturally, then suppress the steady model's idle noise.
    const wanted=s.firing?1:s.state==='coasting'?.12+.40*speed:0;
    this.gain+=(wanted-this.gain)*this.rate;
    this.motor+=(s.starterSpeed-this.motor)*this.rate*(s.starterSpeed?1:.35);
    const n=this.noise();
    this.brush+=.21*(n-this.brush);
    const strain=clamp(this.breath,0,1);
    // The armature slows under each compression, then briefly freewheels
    // when the pinion disengages. Keep its harmonics below the gear hiss.
    const rotation=this.motor*(this.rotary?305:213)*(1-.31*strain+.09*this.brush);
    this.armature=(this.armature+rotation/this.sr)%1;
    const angle=2*Math.PI*this.armature;
    const whirr=(Math.sin(angle)+.46*Math.sin(2*angle)+.18*Math.sin(3*angle))*(.74+.42*n);
    this.phase+=rpm*this.teeth/(60*this.sr)*(1+.19*n-.24*strain);
    let tooth=0;
    if(this.phase>=1){this.phase--;tooth=(.55+.45*n)*this.motor;}
    const buzz=this.motor*(.42+.92*strain);
    const low=this.mass.tick(this.kick+this.contact*.16);
    const mid=this.housing.tick(this.kick*.36+this.contact*.55+buzz*.008*n);
    const gear=this.drive.tick(.105*tooth*(.48+strain)+.014*buzz*n);
    const click=this.latch.tick(this.contact+.18*this.kick+.020*buzz*n);
    const exhaust=this.pipe.tick(this.pulse)*e.active*.24;
    const caseNote=(.21*low+.22*mid+.24*gear+.32*click+buzz*(.06*this.brush+.036*whirr))*this.size;
    const moving=this.breath*(.043+.024*speed)+.018*buzz;
    left[i]=left[i]*this.gain+exhaust;
    if(right)right[i]=right[i]*this.gain+exhaust;
    air[i]=air[i]*this.gain+e.active*moving*this.brush;
    block[i]=block[i]*this.gain+e.active*caseNote;
    this.kick=this.contact=this.pulse=0;
    this.breath*=this.decay;
  }
}

export class EngineAcousticModel {
  constructor(sr=48000){this.sr=sr;this.phase=0;this.slot=0;this.events=0;this.seed=713;this.rpm=900;this.throttle=0;this.load=0;this.active=0;this.fuel=1;this.cut=false;this.target={rpm:900,throttle:0,load:0,active:false};this.configure(acousticProfileFor({engineLayout:'i4'}));this.huntPhase=0;this.drivePhase=0;this.pumpPhase=0;this.injectorEnv=0;this.pumpEnv=0;this.rippleRpm=0;this.lastPulseAmplitude=0;}
  configure(profile){
    if(this.profile?.id===profile.id)return;
    this.transitionL=this.lastL??0;this.transitionR=this.lastR??0;
    this.transitionP=this.lastProp??0;
    this.transitionI=this.lastI??0;this.transitionM=this.lastM??0;this.active=0;
    this.profile=profile;this.slot=0;this.phase=0;this.index=0;
    this.boat=profile.marine?new MarineVoice(profile,this.sr):null;
    this.petrolStart=profile.car||profile.layout==='rotary2'?new PetrolMechanics(profile,this.sr):null;
    this.airStart=profile.plane?new AircraftMechanics(profile,this.sr):null;
    this.special=profile.layout==='compression'?new CompressionVoice(profile,this.sr):
      profile.layout==='rotary2'?new WankelVoice(profile,this.sr):null;
    if(this.special){this.fuel=1;this.events=0;return;}
    this.slow=new Float64Array(profile.cylinders);this.fast=new Float64Array(profile.cylinders);this.pulseDecay=new Float64Array(profile.cylinders);
    this.flowNoise=new Float64Array(profile.cylinders);
    this.cylinderMixture=new Float64Array(profile.cylinders);
    this.afterDelay=new Float64Array(profile.cylinders);this.afterEnergy=new Float64Array(profile.cylinders);
    this.valveEnvelope=new Float64Array(profile.cylinders);this.valveDelay=new Float64Array(profile.cylinders);
    this.compressionLow=0;this.bankCharge=[0,0,0];this.valveRing1=0;this.valveRing2=0;this.gearNoise=0;this.shaftDrift=0;this.dischargeFlow=0;this.exhaustEnvelope=0;this.marineLow=[0,0];this.waterLow=0;this.hotKnock=0;
    this.intakeWave=profile.car?intakeWave(profile):null;
    this.chargePeak=0;this.lastPedal=0;this.liftWindow=0;this.pumping=0;
    this.skirtMode=new PortMode(this.sr,clamp(470/Math.sqrt(profile.perCylinderL),160,1150),.0034);
    this.motored=0;this.skirtHit=0;this.seatEnv=0;this.carDrift=0;this.heat=.25;
    this.burn=1;this.late=0;this.rich=0;
    if(profile.car){this.cut=false;this.fuel=1;}
    this.lastControlThrottle=0;this.releaseFuel=0;this.afterfireCount=0;
    this.bankBody=Array(profile.bankCount).fill(0);
    this.cylinderTrim=Array.from({length:profile.cylinders},(_,c)=>1+profile.scatter*.6*Math.sin((c+1)*2.3999632297));
    this.bufferSize=Math.max(4096,2**Math.ceil(Math.log2(this.sr*.05)));
    this.voicing=exhaustVoicing(profile,this.sr);
    this.orderLine=profile.gasFlow?new Float32Array(this.bufferSize):null;
    this.cycle=profile.cycleModel?new PressureCycle(profile,this.sr,this.bufferSize):null;
    this.runnerLine=profile.car?new Float32Array(this.bufferSize):null;
    this.delays=profile.runners.map(length=>(length+profile.collector)*this.sr/520);
    // A central branch on a cast V6 manifold has a shorter route to the outlet.
    // Equal-length headers retain their specified lengths.
    const branches=profile.cycleModel && profile.layout==='v6' && profile.castManifold
      ? [1.37,1,.61,.61,1,1.37] : null;
    this.reflections=profile.runners.map((length,i)=>length*2*this.sr/520*(branches?.[i]??1));
    this.lines=Array.from({length:profile.cylinders},()=>new Float32Array(this.bufferSize));
    this.collectors=Array.from({length:profile.bankCount},()=>new Float32Array(this.bufferSize));
    this.farBankLine=new Float32Array(this.bufferSize);
    this.propPhase=0;this.rotorPhase=0;this.propNoiseLow=0;this.blipGain=1;this.propRpm=0;this.bladeHz=0;
    this.vtc=0;this.resonatorX1=0;this.resonatorX2=0;this.resonatorY1=0;this.resonatorY2=0;this.silencerLow=Array.from({length:profile.bankCount},()=>[0,0]);this.silencerLines=Array.from({length:profile.bankCount*2},()=>new Float32Array(this.bufferSize));
    this.crossoverLow=0;this.low=Array(profile.bankCount).fill(0);this.hpX=Array(profile.bankCount).fill(0);this.hpY=Array(profile.bankCount).fill(0);this.intakeLow=0;this.intakeHigh=0;this.mechLow=0;
  }
  update(message){
    if(message.components?.id)this.configure(message.components);
    if(this.petrolStart){
      this.petrolStart.update(message.petrol);
      if(message.petrol?.firing===0){
        this.lastPulseAmplitude=0;
        if(message.rpm<40){this.rpm=message.rpm;this.carDrift=0;}
      }
    }
    if(this.special){this.target={...this.target,...message};return;}
    if(this.profile.aircraftSource&&this.profile.injection==='carb'&&Number.isFinite(message.throttle)){
      // Stored manifold fuel gives a brief over-rich exhaust on a sharp lift.
      // No random bangs at steady power, no imported recordings, no power boost.
      const drop=this.lastControlThrottle-clamp(message.throttle,0,1);
      if(drop>.18&&this.rpm>this.profile.idle*1.4)this.releaseFuel=clamp(this.releaseFuel+drop,0,1);
      this.lastControlThrottle=clamp(message.throttle,0,1);
    }
    this.target={...this.target,...message};
    if(this.boat){
      this.boat.update(this.target.marine);
      if(this.target.firing===0){
        this.lastPulseAmplitude=0;
        if(this.target.rpm<40){this.rpm=this.target.rpm;this.shaftDrift=0;}
      }
    }
    if(this.airStart){
      if((message.rpm===0 || (message.aircraftState==='cranking' && message.rpm<40)) && message.firing===0){
        this.rpm=message.rpm;this.shaftDrift=0;
      }
      this.airStart.update(this.target);
      if(this.target.firing===0)this.lastPulseAmplitude=0;
    }
    if(this.target.firing===0||(this.profile.rotary&&this.target.rotaryBlip)){
      // Ignition cut must also cancel queued afterfires. Valve/rotation/propeller
      // layers continue; releasing the cut restores combustion through blipGain.
      this.releaseFuel=0;this.afterDelay.fill(0);this.afterEnergy.fill(0);
    }
  }
  noise(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/2147483648-1;}
  render(outputs){
    const [exhaust,intake,mechanical,right,propeller]=outputs,n=exhaust.length,p=this.profile,sr=this.sr,t=this.target;
    if(!t.active && this.active<1e-6){outputs.forEach(channel=>channel?.fill(0));return;}
    if(this.special)return this.special.render(this,outputs);
    const smoothing=1-Math.exp(-1/(sr*.035)),fade=1-Math.exp(-1/(sr*.025)),transitionDecay=Math.exp(-1/(sr*.012));
    const speed=520; // assumed mean exhaust acoustic speed, m/s
    const cycle=this.cycle,gas=cycle?.exchange,voice=this.voicing;
    const six=cycle && p.layout==='v6';
    const boxer=gas && p.layout==='flat6';
    const flatEight=gas && p.layout==='v8' && !p.crossplane;
    const blownTwelve=gas && p.layout==='v12' && p.turbo;
    const bodyRoll=1-Math.exp(-2*Math.PI*(blownTwelve?360:620)/sr);
    const four=cycle && p.layout==='i4' && p.turbo;
    const balance=cycle?p.bankBalance:0;
    const balancedEight=gas && p.crossplane && balance>0;
    const gasIntake=p.turbo?1:six?.45:p.crossplane&&p.bankBalance<.3?.35:1;
    const inductionMix=p.layout==='v8'?clamp(balance*2,0,1):1;
    // Fade only the two broadband inlet sources. The airbox, runner pulses
    // and turbo use separate paths, even with the rush completely muted.
    const rushTarget=finite(t.intakeRush,DEFAULT_INTAKE_RUSH,0,1);
    if(gas && gas.rush===undefined)gas.rush=rushTarget;
    const intakeLevel=clamp(t.intakeLevel??1,0,2.2);
    // A V6 pair of three-cylinder banks radiates an audible half firing order.
    // Shape the arrival and strength at each outlet, leaving crank timing intact.
    const bankGrit=six ? .67 : 2.89-1.66*balance;
    const runnerDecay=Math.exp(-1/(sr*.003));
    const runnerTune=2*runnerDecay*Math.cos(2*Math.PI*343/(4*(p.intakeRunner+.035)*sr));
    const inletSeat=((360+(p.valveTiming?.eo??45)+(p.valveTiming?.ic??45))*p.cylinders/720)%1;
    const runnerEcho=2*p.intakeRunner*sr/343;
    const seatAngle=(180+(p.valveTiming?.eo??45)+(p.valveTiming?.ec??p.overlap*.5))*p.cylinders/720;
    const seatPhase=seatAngle%1;
    const heatFollow=1-Math.exp(-1/(sr*.38)),driftDecay=Math.exp(-1/(sr*.085));
    const peakDecay=Math.exp(-1/(sr*.16)),pumpRelease=Math.exp(-1/(sr*.004));
    const carFlowLp=1-Math.exp(-2*Math.PI*(p.turbo?1250:2400)/sr);
    const {delays,reflections}=this;
    const tailDelay=p.tailpipe*2*sr/speed;
    const restriction=p.exhaust==='restrictive'?.65:p.exhaust==='race'?1.3:p.exhaust==='performance'?1.08:1;
    const catalyst=p.catalyst==='none'?1.15:p.catalyst==='high_flow'?1.06:.95;
    const highBank=p.plane&&p.layout==='v12';
    const doubleRow=p.plane&&(p.layout==='radial14'||p.layout==='radial18');
    const exhaustBandwidth=2*Math.PI*p.cutoff*restriction*catalyst/sr;
    const hp=Math.exp(-2*Math.PI*32/sr);
    const slowDecay=Math.exp(-1/(sr*p.pulseMs*.001)),fastDecay=Math.exp(-1/(sr*.00035));
    // A lightly filled cylinder has a softer pressure front at the same speed.
    const lightFrontDecay=Math.exp(-1/(sr*.00078)),loadedFrontDecay=Math.exp(-1/(sr*.00030));
    const intakeCutoff=(850+550/p.intakeRunner)*(p.airCleaner==='airbox'?.70:p.airCleaner==='trumpets'?1.3:1);
    const intakeLp=1-Math.exp(-2*Math.PI*intakeCutoff/sr),intakeHp=1-Math.exp(-2*Math.PI*300/sr);
    // Helmholtz approximation: neck area / (plenum volume * effective length).
    // Geometry is editable and estimated until measured for the installation.
    const resonance=clamp(343/(2*Math.PI)*Math.sqrt((Math.PI*(p.intakeBore*.001/2)**2)/(p.plenum*.001*(p.intakePipe+.85*p.intakeBore*.001))),35,900);
    const radius=Math.exp(-Math.PI*resonance/(2*sr)),resA=2*radius*Math.cos(2*Math.PI*resonance/sr),resB=radius*radius;
    const silencerDelay=Math.cbrt(p.silencerVolume*.001)*2*sr/speed;
    const silencerLp=1-Math.exp(-2*Math.PI*(1800/Math.sqrt(p.silencerVolume/8))/sr);
    const injectionGain=p.injection==='direct'?.0035:p.injection==='dual'?.0025:p.injection==='port'?.0009:p.injection==='tbi'?.0013:0;
    const tickDecay=Math.exp(-1/(sr*.0012)),pumpDecay=Math.exp(-1/(sr*.0018));
    const flowLp=1-Math.exp(-2*Math.PI*(p.aircraftSource?900/Math.sqrt(p.perCylinderL):2400)/sr);
    const unevenBanks=p.plane&&(p.layout==='v12'||doubleRow);
    const workingRadial=p.plane&&p.layout==='radial9';
    const bigProp=unevenBanks||workingRadial||(p.plane&&p.layout==='w12');
    const courier=p.plane&&p.layout==='i6';
    const flatTwin=p.plane&&p.layout==='flat2';
    const halfwayRpm=(p.idle+p.redline)*.5;
    const shortCollector=p.plane&&p.layout==='radial5';
    const releaseDecay=Math.exp(-1/(sr*.42));
    const gearLp=1-Math.exp(-2*Math.PI*650/sr);
    const bodyLp=1-Math.exp(-2*Math.PI*210/sr);
    // Water follows the exhaust envelope over several firings at working speed.
    const flowDecay=Math.exp(-1/(sr*(.18+.04*p.tailpipe)));
    const flowAttack=1-Math.exp(-1/(sr*.075));
    const waterCut=1-Math.exp(-2*Math.PI*(p.submerged?760:1400)/sr);
    const exhaustCut=1-Math.exp(-2*Math.PI*(p.submerged?320:p.wet?950:7000)/sr);
    const valveDecay=Math.exp(-1/(sr*(p.radial?.004:.002)));
    const valveRadius=Math.exp(-1/(sr*.0035)),valveB=valveRadius*valveRadius;
    const valveA=2*valveRadius*Math.cos(2*Math.PI*clamp(1900/Math.sqrt(p.perCylinderL),650,3100)/sr);
    const inertiaScale=clamp(.18/p.flywheel,.3,2.4);
    const overlapFactor=Math.pow(clamp((p.idleOverlap-8)/55,0,1),1.25);
    for(let i=0;i<n;i++){
      const upperRpm=p.plane?clamp((this.rpm/p.redline-.72)/.28,0,1):0;
      const topCut=doubleRow?.58:highBank?1-.34*upperRpm:1;
      const lp=1-Math.exp(-exhaustBandwidth*topCut);
      this.rpm+=(clamp(t.rpm??900,0,14000)-this.rpm)*smoothing;
      this.throttle+=(clamp(t.throttle??0,0,1)-this.throttle)*smoothing;
      this.load+=(clamp(t.load??0,0,1)-this.load)*smoothing;
      this.blipGain+=((p.rotary&&t.rotaryBlip?0:1)-this.blipGain)*fade;
      this.rotorPhase=(this.rotorPhase+this.rpm/60/sr)%1;
      this.active+=((t.active?1:0)-this.active)*fade;
      if(p.car&&typeof t.fuelCut==='boolean')this.cut=t.fuelCut;
      else if(p.injection==='carb'||p.hotBulb)this.cut=false;
      else if(this.throttle<.035&&this.rpm>1900)this.cut=true;
      else if(this.throttle>.065||this.rpm<1400)this.cut=false;
      this.fuel+=((this.cut?0:1)-this.fuel)*fade;
      if(p.car){
        this.burn+=((t.burn??1)-this.burn)*smoothing;
        this.late+=((t.late??0)-this.late)*smoothing;
        this.rich+=((t.rich??0)-this.rich)*smoothing;
        this.carDrift*=driftDecay;
        this.heat+=(this.load+.12*this.late-this.heat)*heatFollow;
        // A fast closure after sustained load leaves a small, finite film.
        // Follow the smoothed pedal so behaviour is independent of UI cadence.
        this.chargePeak=Math.max(this.load,this.chargePeak*peakDecay);
        this.lastPedal=Math.max(this.throttle,this.lastPedal*(1-1/(sr*.38)));
        if(this.lastPedal-this.throttle>.31&&this.chargePeak>.23&&this.rpm>p.idle*2){
          const film=p.injection==='carb'?1:p.injection==='direct'?.24:.62;
          const damping=p.catalyst==='stock'?.5:p.catalyst==='none'?1:.75;
          this.releaseFuel=film*damping*this.chargePeak*(.55+.65*this.rich+.4*this.late)*p.texture;
          this.liftWindow=sr*.32;
          this.lastPedal=this.throttle;
        }
        if(this.liftWindow>0)this.liftWindow--;
        if(this.liftWindow<=0||this.throttle>.55||this.cut||t.firing===0)this.releaseFuel=0;
        this.releaseFuel*=releaseDecay;
      }
      const moving=cycle?clamp((this.rpm-p.idle-110)/1000,0,1):0;
      const filling=moving*clamp(this.throttle*2.2,0,1);
      const turbineBody=four?filling*(1-.11*clamp(this.rpm/p.redline,0,1)):0;
      const idleBlend=clamp(1-(this.rpm-p.idle-150)/1200,0,1)*clamp(1-this.throttle/.4,0,1);
      const vtcTarget=p.vtcMode==='on'?p.vtcAdvance:p.vtcMode==='auto'&&this.rpm>=1050&&this.rpm<=5700&&this.load>.5?p.vtcAdvance:0;
      this.vtc+=(vtcTarget-this.vtc)*smoothing;
      const lope=overlapFactor*idleBlend;
      const aircraftIdle=p.aircraftSource?clamp(1-(this.rpm-p.idle)/Math.max(200,p.redline*.42),0,1):0;
      if(p.aircraftSource){
        this.releaseFuel*=releaseDecay;
        // Slowly changing mixture balance, rather than a repeating wobble LFO.
        this.shaftDrift+=(0-this.shaftDrift)/(sr*.18);
      }
      this.huntPhase=(this.huntPhase+this.rpm/240/sr)%1;
      const hunt=Math.sin(this.huntPhase*2*Math.PI);
      this.rippleRpm=this.rpm*lope*.07*inertiaScale*hunt;
      if(cycle)cycle.advance(this);
      if(gas)gas.advance(cycle,this);
      const eventRpm=t.petrol&&t.rpm===0?0:Math.max(0,this.rpm+(gas?gas.rpmDelta:0)+this.rippleRpm+(cycle?cycle.rpmRipple-cycle.slope:0)+(p.aircraftSource?this.shaftDrift:this.carDrift));
      const uneven=this.boat && t.marine ? this.boat.speedFactor*(1-clamp(this.rpm/p.redline,0,1)):0;
      const ripple=uneven?uneven*(.057*Math.sin(2*Math.PI*this.boat.crankAngle)+.054*this.boat.flutter):0;
      const step=eventRpm*(1+ripple)/(p.twoStroke?60:120)*p.cylinders/sr;
      if(p.car&&((this.phase<=seatPhase&&this.phase+step>seatPhase)||this.phase+step>1+seatPhase))this.seatEnv=1;
      if(cycle&&((this.phase<=inletSeat&&this.phase+step>inletSeat)||this.phase+step>1+inletSeat))cycle.intakeSeat=1;
      this.skirtHit=0;
      this.phase+=step;
      for(let burst=0;burst<p.cylinders&&this.phase>=(p.eventGaps?.[this.slot]??1);burst++){
        this.phase-=p.eventGaps?.[this.slot]??1;const cylinder=this.slot;
        let variation=1+this.noise()*(.015+p.texture*.02+lope*.48)+lope*.30*hunt;
        if(p.aircraftSource){
          this.cylinderMixture[cylinder]=this.cylinderMixture[cylinder]*.65+this.noise()*.35;
          variation*=this.cylinderTrim[cylinder]*(1+this.cylinderMixture[cylinder]*p.scatter*(1+aircraftIdle*2));
          this.shaftDrift+=this.noise()*this.rpm*p.scatter*.012*(.3+aircraftIdle)*inertiaScale;
          // Occasional soft combustion at idle; never arbitrary missing cylinders
          // at rated power. Texture=0 disables this illustrative unevenness.
          if(this.noise()+1<aircraftIdle*p.scatter*.12)variation*=.45;
        }
        // A slowly recovering charge imbalance follows the physical banks.
        // Keep the crank firing intervals intact as individual burns soften.
        if(unevenBanks||workingRadial||courier||(p.plane&&p.layout==='w12')){
          const bank=p.banks[cylinder];
          const strength=unevenBanks?.85:workingRadial?.62:courier?.42:.30;
          this.bankCharge[bank]=.88*this.bankCharge[bank]+.12*this.noise();
          const bankRoar=p.layout==='v12'||p.layout==='w12'||doubleRow;
          const lowSpeedWeight=clamp(1-this.rpm/halfwayRpm,0,1);
          const bankDepth=bankRoar?1.8+2.2*lowSpeedWeight:1;
          variation*=1+p.texture*strength*(bankDepth*this.bankCharge[bank]+.42*this.noise());
          if(bankRoar){
            // Keep each bank's firing accents tied to the four-stroke cycle.
            const strokeAccent=Math.cos(2*Math.PI*cylinder/p.cylinders);
            variation*=1+p.texture*(.28+.55*lowSpeedWeight)*strokeAccent;
          }
          if(this.noise()+1<strength*p.texture*(.025+.09*aircraftIdle))variation*=.48;
        }
        if(p.car){
          const runnerBias=p.runners[cylinder]/p.runners[0]-1;
          const balance=.018*Math.sin((cylinder+1)*2.39996)+.08*runnerBias;
          // Cylinder-specific mixture has memory across successive cycles.
          const memory=this.cylinderMixture[cylinder]=.72*this.cylinderMixture[cylinder]+.28*this.noise();
          const scatter=p.texture*(.095+.12*idleBlend+.23*(1-this.burn)+.09*this.load);
          variation*=1+balance*p.texture*(1+lope)*(1-.55*this.load)+memory*scatter;
          variation*=(.55+.45*this.burn)*(1+.10*this.late);
          this.carDrift=clamp(this.carDrift+memory*scatter*inertiaScale*(18+65*idleBlend)*this.fuel,-28,28);
          if(cycle){
            const imbalance=.16*Math.cos((cylinder+.4)*2.398)+.27*runnerBias;
            variation*=clamp(1+p.texture*(imbalance+memory*(.34+.26*idleBlend+.32*cycle.cold)),.52,1.46);
          }
          if(four){
            // Successive cylinders see slightly different residual charge. The
            // low-frequency envelope grows under boost, without shifting pitch.
            const highFlow=filling*clamp(((t.mapKpa??100)-90)/110,0,1);
            variation*=1+highFlow*p.texture*(.48*memory+.14*runnerBias);
          }
          this.pumping+=1/Math.sqrt(p.cylinders);
          if(this.releaseFuel>.01&&this.throttle<.36&&this.noise()+1<this.releaseFuel*.76){
            this.afterDelay[cylinder]=sr*(.009+.009*(1+this.noise()));
            this.afterEnergy[cylinder]=Math.min(.38,this.releaseFuel*.72);
            this.releaseFuel*=.32;
          }
        }
        const volume=clamp(Math.sqrt(p.perCylinderL/.55),.65,1.5)*clamp((p.compression/10)**.25,.85,1.18);
        const limiter=cycle&&typeof t.limiterActive==="boolean"?1:!p.plane&&!p.marine&&t.referenceSweep!==true&&this.rpm>=p.redline-50 && Math.floor(this.events/p.cylinders)%2===0?0:1;
        // Direction reversal is locked to the crank, even during a missed burn.
        const relative=clamp((this.rpm-p.idle)/Math.max(1,p.redline-p.idle),0,1);
        this.skirtHit+=relative*relative*volume/Math.sqrt(p.cylinders);
        const firing=t.ignitionCut?0:clamp(t.firing??1,0,1);
        const catches=firing===1?1:t.petrol?this.petrolStart.catchStrength(firing):this.airStart?this.airStart.catchStrength(firing):this.boat?this.boat.catchStrength(firing):(this.noise()+1)/2<firing?(.6+.4*firing):0;
        let amplitude=catches*(.20+this.load*.80)*this.fuel*variation*volume*limiter*this.blipGain;
        if(cycle){
          const energy=cycle.fire(cylinder,this,catches*(this.cut?0:this.fuel)*limiter,variation);
          if(this.cut)amplitude=0;
          if(cycle.residue>.025 && !this.cut && t.firing!==0 && this.afterDelay[cylinder]<=0 &&
             this.noise()+1<.26*cycle.residue*p.texture){
            this.afterDelay[cylinder]=sr*(.021+.01*this.noise());
            this.afterEnergy[cylinder]=cycle.residue*(p.catalyst==='stock'?.14:.32)*clamp(cycle.gas/540,0,1);
          }
          amplitude*=energy;
          if(six){
            // Alternating pulses with a small repeatable accent across the three pairs.
            const pair=cylinder<2 ? 1.37 : cylinder<4 ? .68 : .95;
            amplitude*=pair*(p.banks[cylinder]===0?1.15:.83);
          }
          // A motored engine still moves air. This is a pumping pulse, with
          // no indicated work, injector event or ignition during a hard cut.
          if(!t.petrol&&t.fuelCut===true)amplitude+=cycle.coast*(.21+.36*relative+(p.turbo?.22:0)*relative**2)*volume;
          if(!t.petrol&&t.ignitionCut)amplitude+=.14*volume;
        }
        if(this.boat&&t.marine)amplitude*=1+uneven*(.28*this.boat.flutter+.10*this.boat.noise());
        if(t.petrol)this.petrolStart.stroke(t.petrol,this.rpm,amplitude);
        this.lastPulseAmplitude=amplitude;
        if(this.airStart?.tail>0)this.airStart.compress(this.rpm,1-firing);
        if(p.marine){
          this.boat.event(this.rpm,amplitude);
          if(p.wet||p.submerged){
            this.dischargeFlow=Math.min(1,this.dischargeFlow+amplitude*.3/Math.sqrt(p.cylinders));
          }
          if(p.hotBulb)this.hotKnock+=amplitude*.7;
        }
        if(p.car){
          // Bound the pressure tail by exhaust duration as crank speed rises.
          const valveMs=(p.valveTiming?.exhaustDuration??240)*1000/(6*Math.max(1,this.rpm));
          const width=Math.min(p.pulseMs*(.88+.22*this.load+.15*this.late),valveMs*.64);
          const short=cycle?Math.min(1,(.44+.32*(1-this.load))*(1-.25*this.rpm/p.redline)):1;
          // A turbine spreads the initial blowdown over a longer interval.
          const release=short+(1-short)*(four ? turbineBody : six ? .38 : 0);
          this.pulseDecay[cylinder]=Math.exp(-1/(sr*.001*width*release*(1+.11*this.noise()*p.texture)));
        }else if(!p.turbo)this.pulseDecay[cylinder]=Math.exp(-1/(sr*p.pulseMs*.001*(1+this.noise()*(p.aircraftSource?.22:.06)*p.texture)));
        if((p.aircraftSource||(p.plane&&(t.firing??1)<1))&&!p.twoStroke){
          this.valveDelay[cylinder]=sr*60/Math.max(60,this.rpm)*.65;
          if(p.injection==='carb'&&!(p.rotary&&t.rotaryBlip)&&this.releaseFuel>.04&&this.afterDelay[cylinder]<=0&&this.noise()+1<this.releaseFuel*.28*p.texture){
            this.afterDelay[cylinder]=sr*(.012+(this.noise()+1)*.018);
            this.afterEnergy[cylinder]=(.2+.4*this.releaseFuel)*volume*this.fuel;
          }
        }
        if((!cycle||!this.cut)&&(!(p.plane||p.marine||t.petrol)||firing>0))this.injectorEnv+=this.fuel;
        this.slow[cylinder]+=amplitude;this.fast[cylinder]+=amplitude;
        this.slot=(this.slot+1)%p.cylinders;this.events++;
      }
      // Effective gas speed rises gradually with exhaust heat. Fractional
      // delay reads allow the pipe modes to move without stepped pitch jumps.
      const travel=cycle?cycle.travel:p.car?520/(460+110*this.heat):1;
      const front=cycle?Math.exp(-1/(sr*(.000085+.00021*(1-this.load)+
        (four ? .00037*turbineBody : six ? .00008 : 0)))):p.car?
        lightFrontDecay+(loadedFrontDecay-lightFrontDecay)*this.load:fastDecay;
      const grit=cycle ? (p.turbo ? 1.1+.7*cycle.reversion+(four ? .68*filling : 0) : p.banked ? bankGrit : 1.06) : 1;
      let bank0=0,bank1=0,bank2=0,intakeExcitation=0;
      for(let c=0;c<p.cylinders;c++){
        this.slow[c]*=this.pulseDecay[c]||slowDecay;this.fast[c]*=front;
        // The turbine attenuates both the pulse and its turbulent pressure front.
        if((p.aircraftSource||p.car)&&t.firing!==0&&this.afterDelay[c]>0){
          this.afterDelay[c]--;
          if(this.afterDelay[c]<=0){this.slow[c]+=this.afterEnergy[c];this.fast[c]+=this.afterEnergy[c];this.afterfireCount++;}
        }
        const envelope=this.slow[c]-this.fast[c];
        const upperRange=p.plane?clamp((this.rpm-halfwayRpm)/(p.redline-halfwayRpm),0,1):0;
        const turbulence=p.car?(.05+.21*this.load+.1*this.late)*p.texture*(p.turbo?.78:1):p.turbo?0:(p.aircraftSource?.22+.30*this.load:.025+.045*this.load)*p.texture*(bigProp?1-.72*upperRange:1);
        let flow=turbulence?this.noise():0;
        if(p.car){
          this.flowNoise[c]+=(flow-this.flowNoise[c])*carFlowLp;
          flow=this.flowNoise[c]*2.6;
        }else if(p.aircraftSource){this.flowNoise[c]+=(flow-this.flowNoise[c])*flowLp;flow=this.flowNoise[c]*3;}
        const pulse=envelope*(1+flow*turbulence*grit)*(flatTwin?1.12:1);
        if(cycle){
          let primary=cycle.primary(c,gas?gas.exhaust(c,pulse,flow):pulse,this.index,reflections[c]*.5*travel);
          if(voice)primary*=1+voice.weights[c]*moving*(.35+.65*this.load);
          if(p.banks[c]===0)bank0+=primary;else if(p.banks[c]===2)bank2+=primary;else bank1+=primary;
          continue;
        }
        const line=this.lines[c];line[this.index]=pulse;
        const d=(delays[c]+p.banks[c]*.25*sr/speed)*travel,r=reflections[c]*travel;
        const stubDelay=p.runners[c]*sr/speed;
        // An open pipe still has a port, an open-end pressure inversion and
        // repeat travel. Removing the collector must not remove the pipe itself.
        let arriving=p.openStubs?(read(line,this.index,stubDelay)-.25*read(line,this.index,stubDelay+r)+.09*read(line,this.index,stubDelay+2*r)):read(line,this.index,d)-.32*read(line,this.index,d+r)+.10*read(line,this.index,d+r*2);
        if(p.firingPositions){
          const angle=2*Math.PI*(p.firingPositions[c]/p.cylinders+(p.rotary?this.rotorPhase:0));
          // Stationary radial outlets have fixed orientation; a rotary's outlets
          // rotate with its cylinders. This radiation approximation is unmeasured.
          arriving*=.8+.2*Math.cos(angle);
        }
        if(p.banks[c]===0)bank0+=arriving;else if(p.banks[c]===2)bank2+=arriving;else bank1+=arriving;
        if(p.car)continue;
        if(p.valveTiming){
          const v=p.valveTiming,crank=((this.events%p.cylinders+this.phase)/p.cylinders*720-c*720/p.cylinders+720)%720;
          const lift=valveLiftAt(crank,360-v.io-this.vtc,v.intakeDuration,v.inletLift)/9;
          intakeExcitation+=lift*(.25+this.load*.75);
        }else intakeExcitation+=this.slow[c];
      }
      for(let b=0;b<p.bankCount;b++){
        const rawBank=b===0?bank0:b===1?bank1:bank2;
        const direct=cycle?cycle.junction(b,rawBank,this.index,travel):rawBank;
        const echo=cycle||p.openStubs?0:read(this.collectors[b],this.index,(tailDelay+b*.3*sr/speed)*travel);
        this.collectors[b][this.index]=direct+echo*(shortCollector?.07:.23);
        const courierTop=courier?clamp((this.rpm-halfwayRpm)/(p.redline-halfwayRpm),0,1):0;
        let filtered=direct+echo*(shortCollector?.14:.35-.29*courierTop);
        for(let stage=0;stage<p.silencerCount;stage++){
          const line=this.silencerLines[b*2+stage];line[this.index]=filtered;
          // Serial expansion chambers: delayed negative reflection and loss.
          const reflected=filtered-.28*read(line,this.index,silencerDelay*(1+stage*.25));
          this.silencerLow[b][stage]+=(reflected-this.silencerLow[b][stage])*silencerLp;
          filtered=.72*this.silencerLow[b][stage]+.12*reflected;
        }
        this.low[b]+=(filtered-this.low[b])*lp;
      }
      for(let b=0;b<p.bankCount;b++){
        const raw=this.low[b]/Math.sqrt(p.cylinders)*(p.turbo?.60:1);
        const y=hp*(this.hpY[b]+raw-this.hpX[b]);this.hpX[b]=raw;this.hpY[b]=y;
      }
      let outputL=this.hpY[0]+(this.hpY[2]??0)*.707,outputR=this.hpY[1]+(this.hpY[2]??0)*.707;
      if(doubleRow){
        // Rear row radiates through the front row and collector. Emphasise
        // the individual cylinder rows while retaining the shaft speed.
        this.bankBody[1]+=(outputR-this.bankBody[1])*bodyLp;
        outputR=.16*outputR+.28*this.bankBody[1];
        this.bankBody[0]+=(outputL-this.bankBody[0])*bodyLp;
        outputL=.80*outputL+.86*this.bankBody[0];
      }
      if(cycle && p.banked){
        // Opposite-bank outlets reach the microphone at different times.
        // Use a representative 22 cm offset to retain the bank accents in mono.
        this.farBankLine[this.index]=outputR;
        const offset=voice ? voice.path : six ? .00122 : boxer ? .00168 : blownTwelve ? .00136 : .00065-.00053*balance;
        outputR=(.89+.10*balance)*read(this.farBankLine,this.index,sr*offset);
        if(six){
          // Keep the lower bank note through the midrange without a bed of hiss.
          this.bankBody[0]+=(outputL-this.bankBody[0])*bodyLp;
          this.bankBody[1]+=(outputR-this.bankBody[1])*bodyLp;
          outputL+=.58*this.bankBody[0];
          outputR+=.28*this.bankBody[1];
        }
      }
      if(voice){
        // At idle the maximum one-event delay fits in the pipe buffer.
        // Keep inline engines centred and use only the common stereo signal
        // for banked engines so the effect survives a mono fold-down.
        const period=sr*120/(p.cylinders*Math.max(600,this.rpm));
        const mid=p.banked?(outputL+outputR)*.5:outputL;
        this.orderLine[this.index]=mid;
        const contrast=mid-read(this.orderLine,this.index,period);
        const even=mid+read(this.orderLine,this.index,.5*period);
        voice.body+=(mid-voice.body)*voice.pole;
        voice.upper+=(even-voice.upper)*voice.pole;
        const high=clamp(this.rpm/p.redline,0,1);
        const colour=moving*(.28+.72*this.load)*(1-cycle.coast)*(
          voice.contrast*contrast+voice.low*voice.body+
          voice.edge*(.4+.6*high)*(even-voice.upper));
        outputL+=colour;
        if(p.banked)outputR+=colour;
      }else if(boxer || flatEight || blownTwelve || balancedEight){
        // Accentuate orders already present in the exhaust. A one-event
        // difference exposes alternating banks. A half-event sum emphasises
        // even harmonics. Apply the same colour to both sides for mono.
        const period=sr*120/(p.cylinders*Math.max(600,this.rpm));
        const mid=(outputL+outputR)*.5;
        this.orderLine[this.index]=mid;
        const past=read(this.orderLine,this.index,flatEight?.5*period:period);
        const order=flatEight?mid+past:mid-past;
        this.bankBody[0]+=(order-this.bankBody[0])*bodyRoll;
        this.bankBody[1]+=(mid-this.bankBody[1])*bodyRoll;
        const strength=moving*(.32+.68*this.load);
        let colour;
        if(balancedEight){
          // Balance pipes blend successive pulses on modern cross-plane
          // systems. A zero balance leaves the classic uneven beat intact.
          colour=-.62*balance*order;
        }else if(boxer){
          // Separated triples retain the low uneven bank note and a dry edge.
          colour=.68*this.bankBody[0]+.24*order-.28*mid;
        }else if(flatEight){
          // A short flat-plane system favours the upper pressure fronts.
          colour=(.38+.42*clamp(this.rpm/p.redline,0,1))*(order-.65*this.bankBody[0])-.10*mid;
        }else{
          // Turbines soften the front, leaving the two six-cylinder groups.
          colour=1.25*this.bankBody[0]+1.05*this.bankBody[1]-.48*mid;
        }
        outputL+=strength*colour;
        outputR+=strength*colour;
      }
      if(p.aircraftBank){
        // Retain the low exhaust-bank order at actual engine RPM. V12s have
        // six pulses per bank per two revolutions (N/20 Hz); smaller V engines
        // keep their own count and existing flat-/cross-plane bank sequence.
        for(let b=0;b<2;b++)this.bankBody[b]+=(this.hpY[b]-this.bankBody[b])*bodyLp;
        outputL+=this.bankBody[0]*.45;outputR+=this.bankBody[1]*.45;
        // Approximate off-axis observer: the far bank arrives through a longer
        // air path. Coincident opposite-phase banks cancel their low order when
        // summed to mono. Bore-scaled separation is illustrative, not measured.
        this.farBankLine[this.index]=outputR;
        outputR=.88*read(this.farBankLine,this.index,p.bankPathM*sr/343);
      }
      if(p.crossover==='x'){
        const l=outputL,r=outputR;outputL=l*.65+r*.35;outputR=r*.65+l*.35;
      } else if(p.crossover==='h'){
        this.crossoverLow+=(outputL-outputR-(this.crossoverLow??0))*.02;
        const balance=this.crossoverLow*.10;outputL-=balance;outputR+=balance;
      }
      const stereo=p.banked&&right;
      const crossfeed=p.aircraftBank?.12:.35;
      exhaust[i]=(stereo?outputL+outputR*crossfeed:outputL+outputR)*this.active*.75;
      if(right)right[i]=(stereo?outputR+outputL*crossfeed:outputL+outputR)*this.active*.75;
      const air=this.noise();
      this.intakeLow+=(air*(.18+intakeExcitation)-this.intakeLow)*intakeLp;
      this.intakeHigh+=(this.intakeLow-this.intakeHigh)*intakeHp;
      const lift=p.lift!=='none'?1+(p.lift==='aggressive'?.4:.2)*clamp((this.rpm-p.liftRpm+250)/600,0,1):1;
      const cleanerGain=p.airCleaner==='airbox'?.72:p.airCleaner==='trumpets'?1.3:1.1;
      const secondary=p.injection==='carb'&&p.carbSecondary==='progressive'?(.75+.65*clamp((this.throttle-.5)/.4,0,1)):1;
      const intakeGain=p.intake==='itb'?1.25:p.intake==='dualrunner'?(this.rpm>4500?1.12:1):1;
      let excitation=this.intakeLow-this.intakeHigh;
      if(gas){
        gas.rush+=(rushTarget-gas.rush)*fade;
        excitation*=gas.rush;
      }
      if(p.car){
        const pos=((this.phase+this.vtc*p.cylinders/720)%1)*512;
        const j=Math.floor(pos),wave=this.intakeWave;
        const demand=wave[j]+(wave[j+1]-wave[j])*(pos-j);
        const attack=cycle?cycle.tipIn:0;
        const pressure=demand*(.28+.72*this.load+.40*attack)*Math.min(1,this.rpm/3000);
        excitation*=1+.85*attack;
        const reflected=read(this.runnerLine,this.index,runnerEcho);
        this.runnerLine[this.index]=pressure-.34*reflected;
        excitation=excitation*(.75+Math.abs(demand)*1.7)+.86*(pressure-.52*reflected);
        if(cycle && inductionMix){
          // Let each inlet pressure change excite the quarter-wave runner mode.
          // The induction note breathes with the valve events and tip-in.
          const drive=pressure-.64*reflected;
          const mode=(1-runnerDecay)*(drive-cycle.lastDrive)+runnerTune*cycle.runnerY-
            runnerDecay*runnerDecay*cycle.runnerPrev;
          cycle.lastDrive=drive;
          cycle.runnerPrev=cycle.runnerY;
          cycle.runnerY=mode;
          excitation+=filling*inductionMix*((six ? .26 : four ? .21 : .06+balance)*drive+(.47+balance)*mode);
        }
      }
      const resonated=(1-resB)*.5*(excitation-this.resonatorX2)+resA*this.resonatorY1-resB*this.resonatorY2;
      this.resonatorX2=this.resonatorX1;this.resonatorX1=excitation;
      this.resonatorY2=this.resonatorY1;this.resonatorY1=resonated;
      // Tame broadband induction rush on large multi-bank and radial engines.
      const intakeThrottle=bigProp?Math.min(this.throttle,.5):this.throttle;
      const intakeRpmTrim=bigProp?Math.min(1,halfwayRpm/Math.max(1,this.rpm)):1;
      intake[i]=(excitation+resonated*.6)*(p.plane?clamp(t.firing??1,0,1)*clamp(this.rpm/300,0,1):1)*intakeThrottle*intakeRpmTrim*lift*cleanerGain*secondary*intakeGain*this.active*.075;
      if(cycle){
        // Keep turbo bypass on the air bus so the induction fader only changes the inlet.
        if(gas){
          const inlet=gas.inletSound(this,cycle,air,resonance)*intakeGain*lift;
          intake[i]+=(inlet-.33*intake[i])*gasIntake;
        }
        // Keep the pulse train clear of the common airbox response.
        if(voice)intake[i]*=1+(voice.air-1)*filling;
        if(boxer)intake[i]*=1-.35*filling;
        if(blownTwelve)intake[i]*=1-.55*filling;
        intake[i]*=intakeLevel;
      }
      let releaseSound=0;
      if(cycle&&p.turbo){
        const flutter=(t.flutter??0)*(.5+.5*Math.cos(2*Math.PI*cycle.flutterPhase))**3;
        const hiss=(t.relief??0)*clamp((t.pipePsi??0)/10,0,1);
        releaseSound=(gas&&p.turbo?gas.compressor(this):0)+(air-this.mechLow)*(.052*flutter+.048*hiss)*this.active*(t.turboLevel??1);
      }
      this.mechLow+=(air-this.mechLow)*.08;
      this.injectorEnv*=tickDecay;this.pumpEnv*=pumpDecay;
      this.pumpPhase+=this.rpm/120*3/sr;
      if(this.pumpPhase>=1){this.pumpPhase-=1;if(p.injection==='direct'||p.injection==='dual')this.pumpEnv=1;}
      this.drivePhase=(this.drivePhase+this.rpm/60*(p.camDrive==='gear'?12:6)/sr)%1;
      const valveNoise=(air-this.mechLow)*(p.sleeve?.35:1)*(.002+this.rpm/14000*.007)*(p.valvetrain==='ohv'?1.15:1)*(.7+p.texture*.6);
      const injectorTick=air*this.injectorEnv*injectionGain+air*this.pumpEnv*injectionGain*.5;
      let drive=Math.sin(this.drivePhase*2*Math.PI)*(p.camDrive==='gear'?.0035:p.camDrive==='chain'?.0006:p.camDrive==='belt_chain'?.0003:0);
      let mechanicalDetail=0;
      if(p.aircraftSource||(p.plane&&(t.firing??1)<1)){
        let strikes=0;
        for(let c=0;c<p.cylinders;c++){
          if(this.valveDelay[c]>0){this.valveDelay[c]--;if(this.valveDelay[c]<=0)this.valveEnvelope[c]=.7+.3*this.noise();}
          this.valveEnvelope[c]*=valveDecay;strikes+=this.valveEnvelope[c];
        }
        const impact=air*strikes/Math.sqrt(p.cylinders)*(p.sleeve?.08:1)*(p.rotary?Math.sqrt(p.valves/2):1);
        const ring=(1-valveB)*impact+valveA*this.valveRing1-valveB*this.valveRing2;
        this.valveRing2=this.valveRing1;this.valveRing1=ring;
        this.gearNoise+=(air-this.gearNoise)*gearLp;
        const exposure=p.radial?1.8+.85*aircraftIdle:p.rotary?1.8:p.valvetrain==='ohv'?1.1:.65;
        mechanicalDetail=(impact*.019+ring*.045)*exposure*(.5+.5*p.texture);
        // A quiet gear mesh with broadband tooth contact, not a pure siren.
        drive=drive*.22+this.gearNoise*(p.camDrive==='gear'?.003:0);
      }
      if(p.car){
        this.seatEnv*=valveDecay;
        this.pumping*=pumpRelease;
        const impact=this.seatEnv*(air-this.mechLow)*Math.sqrt(p.valves/4);
        const ring=(1-valveB)*impact+valveA*this.valveRing1-valveB*this.valveRing2;
        this.valveRing2=this.valveRing1;this.valveRing1=ring;
        // Mechanical pumping continues through lift-off without firing.
        this.compressionLow+=(this.pumping-this.compressionLow)*bodyLp;
        const coast=(this.pumping-this.compressionLow)*(.014+.16*(1-this.fuel));
        // Retain the 85 Hz bleed in the automotive pumping filter.
        this.compressionLow+=(0-this.compressionLow)*(1-Math.exp(-2*Math.PI*85/sr));
        mechanicalDetail=coast+(.009*impact+.028*ring)*(p.valvetrain==='ohv'?1.35:1)*(.5+p.texture);
      }
      if(cycle)mechanicalDetail+=cycle.mechanical(this,air);
      if(gas)mechanicalDetail+=gas.mechanical(this,air);
      const skirt=this.skirtMode.tick(this.skirtHit);
      const closed=clamp(1-4*(t.throttle??1),0,1)*clamp((this.rpm-p.idle-200)/800,0,1);
      this.motored+=(Math.max(1-this.fuel,closed)-this.motored)*smoothing;
      mechanicalDetail+=skirt*.138*this.motored;
      const rotating=clamp(this.rpm/120,0,1);
      mechanical[i]=(valveNoise+injectorTick+drive+mechanicalDetail)*rotating*this.active;
      if(p.marine){
        const boat=this.boat;
        boat.sample(t,this.rpm,clamp(t.marine?.load??0,0,1.5));
        // Port-controlled two-strokes have no poppet-valve or cam-drive layer.
        this.hotKnock*=Math.exp(-1/(sr*.009));
        const machinery=p.twoStroke?(boat.brush*this.hotKnock*.06+this.mechLow*.004+skirt*.138*this.motored)*rotating*this.active:mechanical[i];
        mechanical[i]=(machinery+boat.block*this.active)*(1-p.enclosure*.78);
        intake[i]=(intake[i]*rotating+boat.inlet*this.active)*(1-p.enclosure*.65);
        exhaust[i]+=boat.pressure*this.active;
        if(right)right[i]+=boat.pressure*this.active;
        this.dischargeFlow*=flowDecay;
        this.exhaustEnvelope+=(this.dischargeFlow-this.exhaustEnvelope)*flowAttack;
        this.waterLow+=(air-this.waterLow)*waterCut;
        // One quiet wash for the outlet. Submersion softens it further.
        const wash=(boat.splash*(p.submerged?1:.68)+this.waterLow*this.exhaustEnvelope*(p.submerged?.004:.006))*this.active;
        const absorption=(p.wet?.68:1)*(p.submerged?.45:1);
        this.marineLow[0]+=(exhaust[i]-this.marineLow[0])*exhaustCut;
        exhaust[i]=this.marineLow[0]*absorption+wash;
        if(right){this.marineLow[1]+=(right[i]-this.marineLow[1])*exhaustCut;right[i]=this.marineLow[1]*absorption+wash;}
      }
      let propSound=releaseSound;
      this.propRpm=this.rpm*p.propRatio;this.bladeHz=this.propRpm/60*p.propBlades;
      if(p.propeller){
        this.propPhase=(this.propPhase+this.bladeHz/sr)%1;
        // Limit stochastic wash (including bandwidth) to the halfway operating
        // point. The blade phase still follows actual shaft speed.
        const washRpm=Math.min(this.rpm,halfwayRpm);
        const tipSpeed=Math.hypot(Math.PI*p.propDiameter*washRpm*p.propRatio/60,Math.min(30,clamp(t.airspeed??0,0,150)));
        const tipMach=tipSpeed/343;
        const fraction=clamp(this.rpm/p.redline,0,1.2),loading=.15+.85*this.throttle;
        const noise=this.noise();
        this.propNoiseLow+=(noise-this.propNoiseLow)*(1-Math.exp(-2*Math.PI*(350+Math.min(tipMach,1.3)*3500)/sr));
        const angle=2*Math.PI*this.propPhase;
        const blade=Math.sin(2*Math.PI*this.propPhase)+.3*Math.sin(4*Math.PI*this.propPhase);
        const bladeWake=p.aircraftBank&&p.cylinders===12 ? .45+.9*(.5+.5*Math.cos(angle))**3 : 1;
        const wash=doubleRow?.04+.05*(.5+.5*Math.cos(angle))**2:bigProp?.16+.20*(.5+.5*Math.cos(angle))**2:bladeWake;
        const washLevel=(washRpm/p.redline)**2*Math.min(loading,.575);
        const bladeLevel=fraction*fraction*loading;
        propSound=(blade*(bigProp?.035:.055)*bladeLevel+wash*this.propNoiseLow*(.025+.13*clamp((tipMach-.6)/.4,0,1))*washLevel)*p.propLevel*this.active;
      }
      if(this.airStart?.tail>0){
        const a=this.airStart;
        a.sample(t,this.rpm);
        mechanical[i]+=a.block*this.active;
        intake[i]+=a.inlet*this.active;
        exhaust[i]+=a.puff*this.active;
        if(right)right[i]+=a.puff*this.active;
        if(p.propeller)propSound+=a.wash*(.20+.56*(.5+.5*Math.cos(2*Math.PI*this.propPhase))**3)*p.propLevel*this.active;
      }
      this.transitionP*=transitionDecay;
      // With the older four-channel API the intake transition already contains
      // its propeller contribution. Only the separate output needs this tail.
      if(propeller)propeller[i]=propSound+this.transitionP;else intake[i]+=propSound;
      this.lastProp=propeller?propeller[i]:propSound;
      const tail=transitionDecay;
      this.transitionL*=tail;this.transitionR*=tail;this.transitionI*=tail;this.transitionM*=tail;
      exhaust[i]+=this.transitionL;if(right)right[i]+=this.transitionR;
      intake[i]+=this.transitionI;mechanical[i]+=this.transitionM;
      if(t.petrol)this.petrolStart.mix(this,outputs,i);
      this.lastL=exhaust[i];this.lastR=right?right[i]:exhaust[i];this.lastI=intake[i];this.lastM=mechanical[i];
      this.index=(this.index+1)%this.bufferSize;
    }
  }
}

if(typeof registerProcessor==='function') {
  class EngineAcousticProcessor extends AudioWorkletProcessor {
    constructor(){super();this.engine=new EngineAcousticModel(sampleRate);this.port.onmessage=event=>this.engine.update(event.data);this.port.postMessage({type:"ready"});}
    process(_inputs,outputs){if(outputs.length<3||!outputs[0][0])return true;this.engine.render([outputs[0][0],outputs[1][0],outputs[2][0],outputs[0][1],outputs[3]?.[0]]);return true;}
  }
  registerProcessor('apex-engine-acoustics',EngineAcousticProcessor);
}



