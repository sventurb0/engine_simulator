import { EngineAcousticModel, acousticProfileFor } from "../src/lib/engineAcousticProcessor.js";
import { build } from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url).pathname;
const bundlePath = root + 'node_modules/.cache/rotary-test.mjs';
fs.mkdirSync(root + 'node_modules/.cache', { recursive: true });
await build({
  stdin: {
    contents:
      fs.readFileSync(root + 'src/EngineSimulatorV2.tsx', 'utf8') +
      '\nexport {createEngineAssembly} from "./lib/engineAssemblyScene";export {rotorLayout as layout,rotaryAcoustics} from "./lib/wankel";export {injectorCount,rotaryPresets,configForPreset,rotary,boatPresets,presets,defaultConfig,sanitizeConfig,solvePoint,solveDynoPoint,buildDynoSweep,stepRuntime,atmosphere};',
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
for (const p of m.rotaryPresets) {
  const c = m.configForPreset(p),
    r = m.rotary(c);
  const pt = m.solveDynoPoint(c, r.rpm);
  const curve = m.buildDynoSweep(c);
  const peak = curve.reduce((a, b) => (a.brakeHp > b.brakeHp ? a : b));
  console.log(p.name, 'rating', pt.brakeHp.toFixed(2), 'peak', peak.brakeHp.toFixed(1), peak.rpm, 'scale', c.rotaryScale);
  assert.ok(Math.abs(pt.brakeHp - p.referenceHp) < 0.001);
  assert.ok(Math.abs(pt.dispL - (r.cc * r.rotors) / 1000) < 0.00001);
  assert.equal(pt.eventHz, (r.rpm / 60) * r.rotors);
  assert.ok(curve.every((a) => Number.isFinite(a.brakeHp)));
  for (const porting of [0, 100]) {
    const custom = { ...c, redline: 18000, porting };
    for (let rpm = 1500; rpm <= 18000; rpm += 500) {
      const q = m.solveDynoPoint(custom, rpm);
      assert.ok(q.ve > 0 && q.airLbMin > 0 && Number.isFinite(q.brakeHp));
    }
  }
  let runtime = { rpm: c.idleRpm, throttle: 0, afr: 13.1, ignitionDeg: 24 };
  for (let i = 0; i < 600; i++) runtime = m.stepRuntime(c, runtime, i < 400 ? 1 : 0, 1 / 120);
  assert.ok(Number.isFinite(runtime.rpm) && runtime.rpm > 0 && runtime.rpm <= c.redline);
  assert.equal(m.sanitizeConfig(JSON.parse(JSON.stringify(c))).rotaryId, c.rotaryId);
  assert.ok(m.solveDynoPoint({ ...c, porting: 100 }, r.rpm).brakeHp > pt.brakeHp);
}
for (const p of m.boatPresets.filter((p) => p.config.engineCycle === 'two')) {
  const c = m.configForPreset(p),
    rpm = p.referenceRpm;
  assert.ok(m.solveDynoPoint({ ...c, porting: 100 }, rpm).brakeHp > m.solveDynoPoint(c, rpm).brakeHp);
}

// A saved custom stack must use the same stations for geometry, charge
// calculations and ignition pulse rate. Exercise every fuel delivery option.
const fd = m.configForPreset(m.rotaryPresets.find((p) => p.config.rotaryId === 'fd'));
const tune = { ...fd, rotorCount: 3, rotorCc: 610, rotaryInjectorCc: 1350 };
const copy = m.sanitizeConfig(JSON.parse(JSON.stringify(tune)));
assert.equal(copy.rotorCount, 3);
assert.equal(copy.rotorCc, 610);
assert.equal(copy.rotaryInjectorCc, 1350);
assert.equal(m.solveDynoPoint(copy, 6000).eventHz, 300);
assert.equal(m.solveDynoPoint(copy, 6000).dispL, 1.83);
const full = m.solveDynoPoint(fd, 6500);
const limited = m.solveDynoPoint({ ...fd, rotaryInjectorCc: 100 }, 6500);
assert.ok(limited.lambda > full.lambda && limited.brakeHp < full.brakeHp);
assert.equal(full.injectorCc, limited.injectorCc);
assert.equal(m.solveDynoPoint({ ...fd, rotarySecondary: false }, 6500).injectorCc, full.injectorCc * 2);
for (const [field, value] of Object.entries({
  runnerLength: 'long',
  intakeType: 'itb',
  headerType: 'equal',
  exhaustType: 'race',
  frictionClass: 'race',
  topEndFlowBias: 1,
})) {
  assert.notEqual(m.solveDynoPoint({ ...fd, [field]: value }, 6500).brakeHp, full.brakeHp, field);
}
function check(c) {
  const assembly = m.createEngineAssembly(c, { colour: '#9b3535', cover: 'ribbed' });
  const { root, update, plan } = assembly;
  const view = { style: 'workshop', hidden: new Set(), mode: 'assembled', selected: null, cut: 0.5, axis: 'z', explode: 0.65 };
  assert.equal(plan.count, m.rotary(c).rotors);
  assert.equal(plan.cycle, 6 * Math.PI);
  assert.equal(
    plan.parts.some((p) => p.id === 'valvetrain'),
    false,
  );
  assert.ok(!assembly.bounds.isEmpty());
  const { ports, width, pitch } = m.layout(c);
  assert.equal(ports.length, m.rotary(c).rotors);
  assert.ok(pitch > width);
  update(0, view);
  const pulley = root.getObjectByName('Pulley');
  const start = pulley.rotation.z;
  update(1, view, 3);
  assert.notEqual(start, pulley.rotation.z);
  root.updateMatrixWorld(true);
  const counts = {},
    rotors = [],
    surfaces = new Map();
  root.traverse((o) => {
    counts[o.name] = (counts[o.name] ?? 0) + 1;
    if (o.userData.mechanism === 'rotor') rotors.push(o);
    if (!o.isMesh || o.userData.effect) return;
    let parent = o.parent;
    while (parent && !parent.userData.part) parent = parent.parent;
    assert.ok(parent);
    if (!surfaces.has(parent.userData.part)) surfaces.set(parent.userData.part, []);
    surfaces.get(parent.userData.part).push(o.material);
    assert.ok(o.matrixWorld.elements.every(Number.isFinite));
    for (const attr of ['position', 'normal']) assert.ok(o.geometry.attributes[attr].array.every(Number.isFinite), attr);
  });
  assert.equal(rotors.length, plan.count);
  for (const p of plan.parts) assert.ok(surfaces.get(p.id)?.length, p.label + ' missing');
  assert.ok(surfaces.get('block').some((m) => m.bumpMap && m.vertexColors));
  const baseline = rotors[0].rotation.z;
  const state = {
    config: c,
    rpm: 4200,
    running: true,
    throttle: 0.7,
    speed: 0.02,
    flow: true,
    firing: true,
    combustion: true,
    boostPsi: 4,
    shaftSignal: 0.65,
    compressorEff: 0.7,
    chargeTempC: 42,
    pr: 1.3,
  };
  update(4, { ...view, style: 'xray' }, 2, true, state, 0.016);
  assert.ok(Math.abs(rotors[0].rotation.z - baseline - 1) < 1e-7);
  assert.ok(surfaces.get('block').every((m) => m.transparent));
  assert.ok(surfaces.get('pistons').every((m) => !m.transparent));
  update(5, { ...view, mode: 'cutaway', style: 'engineering' }, 3, true, state, 0.016);
  assert.ok(surfaces.get('block').every((m) => m.clippingPlanes.length === 1));
  update(6, { ...view, mode: 'exploded', hidden: new Set(['covers']) }, 4, true, state, 0.016);
  root.traverse((o) => {
    if (o.userData.part === 'covers') assert.equal(o.visible, false);
  });
  assembly.setColour('#010203');
  assert.ok(surfaces.get('covers').some((m) => m.color.getHex() === 0x010203));
  assembly.dispose();
  assert.equal(counts.Injector ?? 0, m.injectorCount(c));
  assert.equal(counts.Turbo ?? 0, c.induction === 'turbo' ? c.turboCount : 0);
}
for (const p of m.rotaryPresets) check(m.configForPreset(p));
check({...fd,exhaustType:'race',silencerCount:2,silencerVolumeL:25});
check({...fd,exhaustType:'street',silencerCount:0});
for (let i = 0; i < 20; i++) {
  const c = {
    ...fd,
    rotorCount: 1 + (i % 4),
    rotorCc: i % 2 ? 850 : 400,
    injectionType: ['carb', 'tbi', 'port', 'dual', 'direct'][i % 5],
    induction: ['na', 'supercharger', 'turbo', 'turbo', 'supercharger'][Math.floor(i / 4)],
    turboCount: 1 + (i % 2),
    blowerType: ['roots', 'twinscrew', 'centrifugal'][i % 3],
    headerType: i % 4 === 3 ? 'fourtwoone' : 'equal',
    intercoolerType: ['none', 'sidemount', 'small_fmic', 'water_air', 'large_fmic'][i % 5],
    intakeType: ['itb', 'plenum', 'dualrunner', 'variable'][i % 4],
  };
  check(c);
}
console.log('PASS five factory assemblies and 20 custom builds, fuelling, camera-independent kinematics and hardware response');

// Exercise the production processor in worklet-size blocks. Measure both the
// actual audio envelope and firing variation, independent of master volume.
const rms = a => Math.sqrt(a.reduce((sum,x) => sum + x*x,0)/a.length);
const variation = a => {
  const mean = a.reduce((sum,x) => sum + x,0)/a.length;
  return rms(a.map(x => x-mean))/mean;
};
function audition(config, porting, rpm, sampleRate=48000) {
  const components = m.rotaryAcoustics(config);
  const model = new EngineAcousticModel(sampleRate);
  const load = rpm === config.idleRpm ? 0 : 1;
  model.update({ components, rpm, load, throttle:load, porting, active:true });
  const audio = Array.from({length:5},()=>new Float32Array(128));
  const pulses = [], envelope = [], mono = [];
  const blocks = Math.ceil(sampleRate/128);
  let initialEvents = 0;
  for (let i=0; i<blocks*2; i++) {
    const last = model.events;
    model.render(audio);
    if (i < blocks) { initialEvents=model.events; continue; }
    if (last !== model.events) pulses.push(model.lastPulseAmplitude);
    mono.push(...audio[0]);
    if (i%8 === 0) envelope.push(rms(mono.slice(-1024)));
    for (const bus of audio) assert.ok(bus.every(x=>Math.abs(x)<1), 'bounded, finite samples');
  }
  assert.ok(rms(mono)>.001);
  const hz = (model.events-initialEvents)*sampleRate/(128*blocks);
  if (rpm>5500) {
    const expected=rpm*components.rotors/60;
    assert.ok(Math.abs(hz-expected)<2,'one expansion per rotor per turn');
    // Check the pitched audio too. An event counter alone cannot detect a
    // regression to the fixed low-frequency thump used by the old source.
    const tone = order => {
      let real=0, imaginary=0;
      for (let i=0; i<mono.length; i++) {
        const phase=2*Math.PI*expected*order*i/sampleRate;
        real+=Math.cos(phase)*mono[i];
        imaginary+=Math.sin(phase)*mono[i];
      }
      return 2*Math.hypot(real,imaginary)/mono.length;
    };
    assert.ok(tone(2)+tone(3)+tone(4) > .12*rms(mono),'audible upper firing orders');
  }
  return { model, audio, pulseCV:variation(pulses), envelopeCV:variation(envelope) };
}
for (const preset of m.rotaryPresets) {
  const config=m.configForPreset(preset);
  assert.equal(config.audioModel,'acoustic');
  assert.equal(m.sanitizeConfig({...config,audioModel:'legacy'}).audioModel,'acoustic');
  const idle=[0,50,100].map(port=>audition(config,port,config.idleRpm));
  for (const metric of ['pulseCV','envelopeCV']) {
    assert.ok(idle[0][metric]<idle[1][metric] && idle[1][metric]<idle[2][metric],preset.name+' idle '+metric);
  }
  const top=audition(config,100,config.redline-100,44100);
  assert.ok(top.pulseCV<.09);
  assert.ok(top.envelopeCV<idle[2].envelopeCV*.4);
  console.log(preset.name,'idle envelope CV 0/50/100%',idle.map(x=>x.envelopeCV.toFixed(2)),'top',top.envelopeCV.toFixed(2));
}
const runUp=[0,50,100].map(port=>audition(fd,port,2700).pulseCV);
assert.ok(runUp[0]<runUp[1] && runUp[1]<runUp[2] && runUp[2]>.25);
const {model,audio}=audition(tune,100,7000);
const before=model.events;
model.update({porting:0,ignitionCut:true});
for(let i=0;i<100;i++) model.render(audio);
assert.ok(model.events>before && model.lastPulseAmplitude<.001,'shaft turns through shift cut');
model.update({ignitionCut:false,fuelCut:true});
model.render(audio);
assert.ok(model.lastPulseAmplitude<.001);
model.update({components:acousticProfileFor({engineLayout:'i4'}),fuelCut:false});
for(let i=0;i<100;i++) model.render(audio);
assert.ok(audio[0].every(Number.isFinite) && rms(audio[0])>0);
console.log('PASS rotary sound, live porting, overrun, shift cut and return to piston audio');
