import { DEFAULT_INTAKE_RUSH } from "./engineAcousticProcessor.js";
import { WATTS_PER_HP } from "./powertrainMath";
import { clamp } from './engineAudioPrimitives';

// Preserve the established combustion voices; this is a separate induction layer.
// Mesh orders are sound-design approximations, not measured blower specifications.
export function blowerVoice(config, point, throttle, sampleRate = 48000) {
  const loudness = clamp(config.superchargerLoudness ?? 0.88, 0, 1.8);
  const shaftHz = Math.max(0, point.rpm) * Math.max(0, config.superchargerDriveRatio ?? 1) / 60;
  const centrifugal = config.blowerType === 'centrifugal';
  const order = centrifugal ? 12 : config.blowerType === 'twinscrew' ? 5 : 6;
  const frequency = clamp(shaftHz * order, 80, Math.min(9000, sampleRate * 0.2));
  const load = clamp(throttle, 0, 1);
  const boost = clamp((point.boostPsi ?? 0) / Math.max(1, config.scBoostCap ?? 8), 0, 1);
  const rowDamping=config.applicationType==='plane'&&config.engineLayout==='radial14'?.08:1;
  const gain = config.induction === 'supercharger'
    ? loudness * rowDamping * (centrifugal ? 0.010 : 0.014) * load * (0.25 + 0.75 * boost)
    : 0;
  return { frequency, gain, harmonicGain: gain * (centrifugal ? 0.14 : 0.28) };
}

export function releaseVoice(config, strength) {
  const mode = config.chargeReleaseMode ?? 'recirc';
  const amount = clamp(strength, 0.05, 1.45);
  const pressureVoice=config.applicationType==='car'&&['acoustic','gas-v3'].includes(config.audioModel);
  const level=clamp(config.turboLoudness??.7,0,pressureVoice?2.2:1.8)*(pressureVoice?14:1);
  if (mode === 'none') {
    // No valve hiss. A restrained flutter illustration, reduced by anti-surge.
    return { sample: 'flutter', gain: 0.018 * amount * level * (1 - clamp(config.antiSurge ?? 0, 0, 1)), rate: 0.78, filterType: 'bandpass', filterFreq: 1150, q: 1.0 };
  }
  if (mode === 'dump') return { sample: 'dumpSharp', gain: 0.045 * amount * level, rate: 0.95, filterType: 'highpass', filterFreq: 1500, q: 0.7 };
  return { sample: 'saabDump', gain: 0.026 * amount * level, rate: 0.72, filterType: 'lowpass', filterFreq: 1100, q: 0.7 };
}

// Missed pulses must be skipped rather than replayed in a burst after a UI stall.
export const recoverFireTime = (next, now) => next < now + 0.005 ? now + 0.005 : next;


// Loaded compressor sound: pressure ratio and per-turbo airflow proxy control
// frequency/energy. Blade-pass frequency is an approximation without a speed map.
export function turboVoice(config,point,throttle,sampleRate=48000) {
 const pressureVoice=config.applicationType==='car'&&['acoustic','gas-v3'].includes(config.audioModel);
 const level=clamp(config.turboLoudness??.7,0,pressureVoice?2.2:1.8),boost=Math.max(0,point.boostPsi??0);
 const pressure=clamp(boost/14.5,0,2),flow=clamp((point.airLbMin??0)/(config.turboCount??1)/25,0,2);
 const loaded=clamp(throttle,0,1)*Math.sqrt(pressure)*(.4+.6*Math.sqrt(flow));
 const enclosure=config.airCleaner==='open_filter'||config.airCleaner==='trumpets'?1.3:.85;
 const amount=config.induction==='turbo'?level*loaded*enclosure:0;
 // Stored head keeps pitch moving during unloading. The whistle stays
 // underneath the pressure-driven broadband sound.
 const rotor=clamp((point.headPsi??boost)/14.5,0,2);
 const coast=config.induction==='turbo'?level*Math.sqrt(Math.max(0,rotor-pressure))*(1-throttle):0;
 const pitch=point.rotor && ['acoustic','gas-v3'].includes(config.audioModel)
   ? 1.05*point.rotor.rpm/60 + 350*Math.sqrt(flow) : 1550+2400*Math.sqrt(rotor)+850*Math.sqrt(flow);
 const frequency=clamp(pitch,1000,Math.min(8500,sampleRate*.2));
 if(pressureVoice){
   // The loaded compressor hiss is part of the inlet rush. Keep rotor
   // harmonics and lift-off independent when the inlet noise is muted.
   const rush=config.audioModel==='gas-v3'?clamp(config.intakeRush??DEFAULT_INTAKE_RUSH,0,1):1;
   const air=Math.tanh(amount*1.18),tail=Math.tanh(coast);
   return {frequency,hissGain:air*.31*rush+tail*.15,whineGain:air*.26+tail*.085,toneGain:air*.054+tail*.015};
 }
 return {frequency,hissGain:amount*.050+coast*.010,whineGain:amount*.048+coast*.012,toneGain:amount*.0007};
}

// Convert indicated work per cycle to a dimensionless pressure signal. The
// reference is illustrative. Work already includes mixture and spark losses.
export function carVoice(point) {
  const imepBar = point.indicatedHp * WATTS_PER_HP * 120 /
    (Math.max(1, point.rpm) * Math.max(.1, point.dispL) * 100);
  const work = Number.isFinite(imepBar) ? imepBar : (point.mapKpa / 100) * 11;
  return {
    // Retain sensitivity above atmospheric filling on boosted engines.
    load: clamp((work - 1.8) / (13 + .71 * Math.max(0, work - 10)), 0, 1),
    fuelCut: point.fuelCut,
    limiterActive: point.limiterActive,
    ignitionCut: point.ignitionCut,
    residual: clamp((point.residualFlow??0)*110,0,1),
    cold: point.cold??0,
    wallC: point.thermal?.wall,
    exhaustC: point.thermal?.exhaust,
    lambda: point.lambda,
    mapKpa: point.mapKpa, ambientKpa:point.ambientKpa, chargeTempC:point.chargeTempC,
    ignitionDeg: point.ignitionDeg,
    driveNm:point.road?.transmittedNm??0, shaftRpm:point.rotor?.rpm??0,
    airKgS:(point.airLbMin??0)*.00755987,
    gate:point.rotor?.gate??0,
    relief:point.rotor?.release??0,
    flutter:point.rotor?.flutter??0,
    pipePsi:point.rotor?.pipePsi??0,
    burn: clamp(point.burnEfficiency ?? 1, 0, 1),
    late: clamp((point.timingRetard ?? 0) / 30, 0, 1),
    rich: clamp((1 - (point.lambda ?? 1)) / .25, 0, 1),
  };
}

// One valve discharge per lift. A pressure taper at constant throttle, or
// multiple scheduler ticks during the same closure, cannot retrigger it.
export function releaseOnLift(state, throttle, boost, rpm) {
  // After a release, require a fresh pedal opening before arming again.
  if (throttle > state.previous + .005) state.discharged = false;
  if (!state.discharged && throttle > .5 && throttle >= state.previous && boost > 1.3) {
    state.armed = true;
    state.peak = throttle;
  }
  const drop = state.peak - throttle;
  state.previous = throttle;
  if (!state.armed || drop < .24) return 0;
  state.armed = false;
  state.discharged = true;
  return rpm > 1900 && boost > 1.3 ? clamp(Math.sqrt(boost / 12) * (.65 + drop), .12, 1.45) : 0;
}
