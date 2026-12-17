import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as THREE from 'three';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/exhaust-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
      export { presets, rotaryPresets, configForPreset, defaultConfig };
      export { silencers, exhaustResponse } from './lib/carExhaust';
      export { planAssembly } from './lib/engineAssembly';
      export { inductionLayout } from './lib/engineInductionScene';
      export { buildTail, buildDownpipe } from './lib/engineExhaust';
    `,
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
const { presets, rotaryPresets, silencers, exhaustResponse, configForPreset, defaultConfig, planAssembly, inductionLayout, buildDownpipe, buildTail } = await import(
  pathToFileURL(out).href
);
let runs = 0;
function inspect(config) {
  const plan = planAssembly(config);
  if (
    plan.rotating ||
    (config.induction !== 'turbo' && (plan.radial || (config.applicationType === 'plane' && config.planeExhaust === 'stubs')))
  )
    return;
  const b = plan.bore,
    rear = plan.length / 2 + b * 0.25;
  const layout = inductionLayout(config, plan);
  // Use production pipe points without constructing a complete WebGL scene.
  const group = { userData: {} },
    ctx = {
      rear,
      materials: {},
      part() {
        return group;
      },
      mesh() {
        return { rotation: {} };
      },
      cyl() {},
      pipe() {},
    };
  if (layout.isTurbo) {
    layout.units.forEach(({ centre: [x, y, z] }, i) => buildDownpipe(config, plan, ctx, group, [x, y, z + 0.85 * b], () => {}, i));
  } else {
    const angles = [...new Set(plan.cylinders.map((c) => c.angle))].sort((a, d) => d - a);
    layout.exhaustPorts.forEach((p, i) => buildTail(config, plan, ctx, p, angles[i], plan.bankCount === 3 && angles[i] === 0));
  }
  const label = [config.gameMeta?.name, config.engineLayout, config.induction, config.headerType].join(' ');
  const paths = [];
  assert.equal(group.userData.exhaustRuns.length, layout.isTurbo ? layout.units.length : plan.bankCount, label);
  for (const { path, radius } of group.userData.exhaustRuns) {
    runs++;
    const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
    const points = curve.getSpacedPoints(96);
    const hot = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
    for (const [i, p] of points.entries()) {
      if (i > 0 && i < points.length - 1) {
        const v = p.clone().sub(points[i - 1]),
          u = points[i + 1].clone().sub(p);
        const bendRadius = ((u.length() + v.length()) * 0.5) / u.angleTo(v);
        assert.ok(bendRadius > radius, label + ' folded bend');
      }
      if (config.applicationType !== 'plane' && Math.abs(p.z - rear - b * 0.25) < (hot ? 0.19 : 0.1) * b + radius)
        assert.ok(Math.hypot(p.x, p.y) > radius + b * (hot ? 1.39 : 0.83), label + ' flywheel clearance');
      if (i) assert.ok(p.z >= points[i - 1].z - 0.01 * b, label + ' reverses along the crank axis');
    }
    if (config.exhaustCrossover !== 'x')
      for (const other of paths) {
        const touches = points.some((p) => other.points.some((q) => p.distanceTo(q) < radius + other.radius));
        assert.ok(!touches, label + ' intersects another exhaust');
      }
    paths.push({ path, points, radius });
  }
  if (config.exhaustCrossover === 'x' && paths.length === 2) {
    const nodes = paths.map((run) => run.path.find(([x]) => Math.abs(x) < 1e-8));
    assert.ok(nodes.every(Boolean), label + ' X-pipe nodes');
    assert.deepEqual(nodes[0], nodes[1], label + ' crossing separated');
  }
}
try {
  const configs = presets.map(configForPreset);
  const cars = [...configs, ...rotaryPresets.map(configForPreset)].filter(c=>c.applicationType==='car');
  for (const car of cars) {
    for (const pedal of [0, .5, 1]) {
      const rpm = car.idleRpm + pedal*(car.redline-car.idleRpm);
      let previous = 0;
      for (const [exhaustType,count] of [['restrictive',2],['street',1],['performance',1],['race',0]]) {
        const c = {...car,exhaustType,silencerCount:undefined,silencerVolumeL:undefined};
        assert.equal(silencers(c).count,count);
        const response = exhaustResponse(c,rpm,pedal);
        assert.ok(response.gain>previous*1.25, car.gameMeta?.name+' '+exhaustType);
        previous=response.gain;
        assert.equal(response.chambers,count);
        assert.ok(Object.values(response).every(Number.isFinite));
        const chamber = (silencerCount,silencerVolumeL)=>exhaustResponse({...c,silencerCount,silencerVolumeL},rpm,pedal);
        const small=chamber(1,3), large=chamber(1,15);
        assert.ok(chamber(0,3).gain>small.gain && small.gain>large.gain && large.gain>chamber(2,15).gain);
        assert.ok(large.edge<small.edge && large.delay>small.delay);
        assert.deepEqual(chamber(0,1),chamber(0,25),'inactive chamber volume has no effect');
      }
    }
  }
  console.log('PASS',cars.length,'car exhaust responses at idle, part and full throttle');
  for (const config of configs) inspect(config);
  for (const engineLayout of new Set(configs.map((c) => c.engineLayout))) {
    for (const headerType of ['cast', 'shorty', 'fourone'])
      for (const induction of ['na', 'turbo']) inspect({ ...defaultConfig, engineLayout, induction, headerType });
    inspect({ ...defaultConfig, engineLayout, induction: 'turbo', turboCount: 2 });
  }
  for (const exhaustCrossover of ['x', 'h'])
    for (const engineLayout of ['flat6', 'v6', 'v8', 'v12'])
      for (const induction of ['na', 'turbo'])
        inspect({
          ...defaultConfig,
          engineLayout,
          exhaustCrossover,
          induction,
          turboCount: 2,
          silencerCount: 2,
          catalyst: 'high_flow',
        });
  console.log('PASS', runs, 'exhaust routes · 97 samples per pipe · bend, flywheel, direction and paired-line checks');
} finally {
  await fs.rm(out, { force: true });
}
