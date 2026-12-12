import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/combustion-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
await build({
  stdin: {
    contents: `
      export { Group, Matrix4 } from 'three';
      export { engineLayouts } from './lib/engineAudioPrimitives';
      export { planAssembly, cylinderMotion, valveLift, valveEvent, TAU } from './lib/engineAssembly';
      export { buildCombustion,chargeCycle } from './lib/engineCombustion';`,
    resolveDir: root + 'src',
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
});
const { Group, Matrix4, engineLayouts, planAssembly, cylinderMotion, valveLift, valveEvent, TAU, buildCombustion, chargeCycle } =
  await import(pathToFileURL(out).href);
await fs.unlink(out);
const base = {
  engineLayout: 'single',
  applicationType: 'car',
  valvetrainLayout: 'dohc',
  valvesPerCylinder: 5,
  engineCycle: 'four',
  induction: 'na',
  bore: 81,
  stroke: 77,
  camOverlapDeg: 24,
};
const state = { rpm: 800, throttle: 0.33, ignitionDeg: 24, running: true, firing: true, combustion: true };
const view = { mode: 'cutaway', hidden: new Set() };
const two = { ...base, engineCycle: 'two' };
const hot = { ...two, applicationType: 'boat', marineCombustion: 'hot_bulb' };
const mono = { ...base, engineLayout: 'rotary9', valvesPerCylinder: 1 };
const sleeve = { ...base, engineLayout: 'radial14', sleeveValves: true };
const timed = {
  ...base,
  valveEvents: { inletOpen: 26, inletClose: 52, inletLiftMm: 8, exhaustOpen: 40, exhaustClose: 19, exhaustLiftMm: 9 },
};
const cases = [
  ...Object.keys(engineLayouts).map((engineLayout) => ({ ...base, engineLayout })),
  ...[1, 2, 3, 4].map((valvesPerCylinder) => ({ ...base, valvesPerCylinder })),
  two,
  hot,
  mono,
  sleeve,
  timed,
  { ...mono, valvesPerCylinder: 2 },
];
const rad = TAU / 360;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const pose = new Matrix4();
let samples = 0;
for (const config of cases) {
  const plan = planAssembly(config);
  const sample = chargeCycle(config, plan);
  const rootGroup = new Group(),
    parent = new Group();
  parent.userData.role = plan.rotating ? 'rotating-case' : 'stationary-case';
  rootGroup.add(parent);
  const effects = buildCombustion(config, plan, rootGroup);
  const [particles, volume] = parent.children;
  assert.equal(volume.userData.effect, true);
  assert.equal(particles.userData.effect, true);
  assert.ok((volume.geometry.index.count * plan.count) / 3 <= 1000);
  for (let j = 0; j <= 144; j++) {
    const angle = (plan.cycle * j) / 144;
    effects.update(angle, view, state, 0);
    assert.equal(volume.count, plan.count);
    assert.ok(volume.visible);
    const positions = particles.geometry.attributes.position;
    const count = particles.geometry.drawRange.count;
    assert.ok(count <= positions.count);
    for (let k = 0; k < count * 3; k++) assert.ok(Number.isFinite(positions.array[k]));
    for (const c of plan.cylinders) {
      const { pistonY, cycleAngle } = cylinderMotion(plan, c, angle);
      const gas = sample(cycleAngle, state);
      if (plan.cycle !== TAU && config.valvesPerCylinder > 1 && !config.sleeveValves) {
        for (const inlet of [true, false]) {
          const event = valveEvent(config, inlet);
          near((inlet ? gas.intake : gas.exhaust) * event.peak, valveLift(config, cycleAngle, inlet));
        }
      }
      volume.getMatrixAt(c.index, pose);
      const m = pose.elements;
      const crown = pistonY + plan.pistonHeight * 0.5 + 0.004 * plan.bore;
      near(m[12] - m[4] / 2, Math.sin(c.angle) * crown);
      near(m[13] - m[5] / 2, Math.cos(c.angle) * crown);
      near(m[14], c.z);
      const attr = volume.geometry.attributes.charge;
      near(attr.getY(c.index), gas.front);
      near(attr.getZ(c.index), gas.heat);
      assert.ok(volume.geometry.attributes.source.getW(c.index) > 0);
      samples++;
    }
  }
  if (config === hot) {
    assert.equal(sample(0, state).flash, 0);
    assert.equal(sample(0, state).heat, 1);
  } else {
    for (const ignitionDeg of [-8, 0, 24, 38]) {
      const start = (plan.cycle - ignitionDeg * rad) % plan.cycle;
      assert.equal(sample(start - 0.5 * rad, { ...state, ignitionDeg }).flash, 0);
      assert.equal(sample(start, { ...state, ignitionDeg }).flash, 1);
      assert.equal(sample(start, { ...state, ignitionDeg, firing: false }).heat, 0);
    }
  }
  if (config === two) {
    assert.equal(sample(180 * rad, state).intake, 1);
    assert.equal(sample(180 * rad, state).exhaust, 1);
    assert.equal(sample(120 * rad, state).intake, 0);
  }
  if (config === mono) {
    assert.equal(sample(540 * rad, state).intake, 1);
    assert.equal(sample(180 * rad, state).intake, 0);
    assert.ok(sample(400 * rad, state).exhaust > 0, 'the single valve remains open for intake air');
    assert.equal(sample(451 * rad, state).exhaust, 0);
  }
  if (config === timed) {
    // Three intake jets on admission, two exhaust jets on blowdown.
    effects.update(450 * rad, view, state, 0);
    const jets = particles.geometry.drawRange.count;
    assert.ok(jets > 0);
    const positions = particles.geometry.attributes.position;
    const frozen = positions.array.slice(0, 3 * jets);
    effects.update(250 * rad, view, { ...state, rpm: 9000 }, 1 / 60);
    assert.equal(particles.geometry.drawRange.count, (jets * 2) / 3);
    effects.update(450 * rad, view, state, 0);
    assert.deepEqual(positions.array.slice(0, 3 * jets), frozen, 'scrubbing reproduces the entire stream');
    effects.update(696 * rad, view, state, 0);
    assert.equal(particles.geometry.drawRange.count, 1, 'spark gap fires at the live advance');
    effects.update(696 * rad, view, { ...state, firing: false }, 0);
    assert.equal(particles.geometry.drawRange.count, 0, 'cut ignition suppresses the flash');
  }
  effects.update(0, view, { ...state, rpm: 0, firing: false }, 0);
  assert.equal(particles.visible, false);
  for (const v of [{ mode: 'assembled' }, { mode: 'exploded' }, { hidden: new Set(['pistons']) }]) {
    effects.update(0, { ...view, ...v }, state, 0);
    assert.equal(volume.visible, false);
    assert.equal(particles.visible, false);
  }
  effects.update(0, view, { ...state, combustion: false }, 0);
  assert.equal(volume.visible, false);
  let disposed = 0;
  for (const item of [particles.geometry, particles.material, volume.geometry, volume.material, volume])
    item.addEventListener('dispose', () => disposed++);
  effects.dispose();
  assert.equal(disposed, 5);
  assert.equal(parent.children.length, 0);
}
console.log(`Combustion passed · ${cases.length} configurations · ${samples} cylinder poses · spark, charge, ports and disposal`);
