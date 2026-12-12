import { Triangle } from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/intake-check.mjs';
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
      export { presets, configForPreset };
      export { planAssembly } from './lib/engineAssembly';
      export { createEngineAssembly } from './lib/engineAssemblyScene';
      export { inductionPorts } from './lib/enginePlumbing';
      export { profilePlenum } from './lib/engineProfiles';`,
    resolveDir: root + 'src',
    loader: 'tsx',
  },
  tsconfig: root + 'tsconfig.app.json',
  bundle: true,
  platform: 'node',
  format: 'esm',
  loader: { '.css': 'empty' },
  outfile: out,
});
const { presets, configForPreset, planAssembly, createEngineAssembly, inductionPorts, profilePlenum } = await import(
  pathToFileURL(out).href
);
await fs.rm(out, { force: true });
const catalogue = presets.map(configForPreset);
let ports = 0,
  runners = 0,
  scenes = 0;
function checkFlange(config) {
  const plan = planAssembly(config);
  if (plan.radial || plan.bankCount === 3 || config.induction === 'na') return;
  const { intakePorts } = inductionPorts(config, plan);
  assert.equal(intakePorts.length, 1, 'Single charge inlet');
  const [x, y, z] = intakePorts[0];
  if (plan.bankCount === 2) assert.ok(Math.abs(x) < 1e-6, 'Shared valley plenum');
  if (config.induction === 'supercharger' && config.blowerType !== 'centrifugal') {
    assert.ok(
      Math.abs(z) < 1e-6 && Math.abs(y - (plan.flat ? 1.93 * plan.bore : plan.deck + 0.77 * plan.bore)) < 1e-6,
      'Under-blower platform',
    );
  } else if (config.applicationType === 'plane' && config.induction === 'supercharger' && config.intercoolerType === 'none') {
    assert.ok(z > plan.length * 0.5, 'Rear compressor feeds the aft end of the manifold');
  } else assert.ok(z < -plan.length * 0.5, 'Flange projects ahead of head');
  ports++;
}
function inspect(config) {
  const assembly = createEngineAssembly(config, { cover: 'ribbed', colour: '#633137' });
  const { root, plan } = assembly;
  const b = plan.bore;
  assembly.update(0.33, { hidden: new Set(), mode: 'assembled', selected: null, axis: 'x', cut: 0.5, explode: 0 });
  root.updateMatrixWorld(true);
  const elbows = [],
    chests = [];
  root.traverse((o) => {
    if (o.userData.plenum) chests.push(o);
    for (const runner of o.userData.runners ?? []) elbows.push([o, runner]);
  });
  const open =
    config.induction === 'na' &&
    (config.intakeType === 'itb' || config.airCleaner === 'trumpets') &&
    !['airbox', 'open_filter'].includes(config.airCleaner);
  assert.equal(elbows.length, plan.count);
  assert.equal(chests.length, open || profilePlenum(config) ? 0 : plan.bankCount === 3 ? 3 : 1);
  const lengths = [];
  for (const [elbow, runner] of elbows) {
    const c = plan.cylinders[runner.cylinder];
    assert.equal(runner.head[2], c.z);
    assert.equal(runner.entry[2], c.z);
    lengths.push(runner.arcLength);
    if (!chests.length) continue;
    // Check real batched surfaces on each side of the junction. For a lateral
    // entry offset from the centre of the chest, a lip must meet the elbow.
    const target = elbow.localToWorld(root.position.clone().fromArray(runner.entry));
    for (const groups of [[elbow], chests]) {
      const v = target.clone();
      let closest = Infinity;
      for (const group of groups)
        for (const mesh of group.children) {
          if (!mesh.isMesh) continue;
          const attr = mesh.geometry.attributes.position;
          const triangle = new Triangle();
          assert.equal(mesh.geometry.index, null);
          for (let k = 0; k < attr.count; k += 3) {
            triangle.a.fromBufferAttribute(attr, k).applyMatrix4(mesh.matrixWorld);
            triangle.b.fromBufferAttribute(attr, k + 1).applyMatrix4(mesh.matrixWorld);
            triangle.c.fromBufferAttribute(attr, k + 2).applyMatrix4(mesh.matrixWorld);
            triangle.closestPointToPoint(target, v);
            closest = Math.min(closest, v.distanceTo(target));
          }
        }
      assert.ok(closest < 0.205 * b, config.engineLayout + ' cylinder ' + runner.cylinder + ' at ' + closest / b + ' bores');
    }
    runners++;
  }
  assembly.dispose();
  scenes++;
  return lengths[0];
}
for (const c of catalogue) checkFlange(c);
for (const key of ['i3', 'i4', 'i5', 'i6', 'v4', 'v6', 'v8', 'v10', 'v12', 'flat4', 'flat6', 'w12']) {
  const c = catalogue.find((q) => q.engineLayout === key);
  for (const extra of [
    { induction: 'na', airCleaner: 'airbox', intakeType: 'plenum' },
    { induction: 'turbo', airCleaner: 'open_filter', intakeType: 'variable' },
    { induction: 'supercharger', blowerType: 'roots', intakeType: 'dualrunner' },
    { induction: 'na', intakeType: 'itb', airCleaner: 'trumpets' },
  ]) {
    const cfg = { ...c, ...extra };
    checkFlange(cfg);
    inspect(cfg);
  }
}
for (const name of ['B234R', 'Saabish turbo']) {
  const c = catalogue.find((q) => q.gameMeta?.name === name);
  if (!c) continue;
  const [s, m, l] = ['short', 'medium', 'long'].map((runnerLength) => inspect({ ...c, runnerLength }));
  assert.ok(s < m && m < l, 'Runner setting changes actual bend length');
}
console.log('PASS', ports, 'charge inlet checks,', runners, 'runner and plenum junctions across', scenes, 'assemblies');
