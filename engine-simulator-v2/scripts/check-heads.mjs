import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/heads-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      '\nexport { presets, configForPreset, defaultConfig };\nexport { cylinderMotion, valveLift, valveLayout, TAU } from "./lib/engineAssembly";\nexport { createEngineAssembly } from "./lib/engineAssemblyScene";',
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
const { presets, configForPreset, defaultConfig, cylinderMotion, valveLift, valveLayout, TAU, createEngineAssembly } =
  await import(pathToFileURL(out).href);
const view = { mode: 'assembled', cut: 0.5, axis: 'x', explode: 0, hidden: new Set(), selected: null };
const cases = [];
for (const valvesPerCylinder of [1, 2, 3, 4, 5])
  for (const valvetrainLayout of ['ohv', 'sohc', 'dohc'])
    cases.push({ ...defaultConfig, engineLayout: 'single', induction: 'na', valvesPerCylinder, valvetrainLayout });
for (const camDrive of ['gear', 'chain', 'belt', 'belt_chain'])
  cases.push({ ...defaultConfig, camDrive, engineLayout: 'v6', induction: 'na', valvesPerCylinder: 5, valvetrainLayout: 'dohc' });
cases.push(
  ...presets.map(configForPreset).filter((c) => ['rotary9', 'radial14', 'radial18'].includes(c.engineLayout) || c.valveEvents),
);
let samples = 0;
const near = (x, y, message) => assert.ok(Math.abs(x - y) < 1e-7, message + ' ' + x + ' versus ' + y);
try {
  for (const config of cases) {
    const model = createEngineAssembly(config, { colour: '#969393', cover: 'ribbed' });
    const p = model.plan;
    const moving = {};
    model.root.traverse((o) => {
      if (o.userData.mechanism) (moving[o.userData.mechanism] ??= []).push(o);
    });
    const seats = valveLayout(config);
    const valves = moving.valve ?? [],
      springs = moving['valve-spring'] ?? [];
    assert.equal(valves.length, p.count * seats.length);
    assert.equal(springs.length, valves.length);
    if (p.radial && seats.length) {
      const expected = p.shoeRadii.length || seats.length === 1 ? 1 : 2;
      assert.equal(moving.pushrod.length, p.count * expected, 'pushrod count per cylinder');
      assert.equal(moving.rocker.length, p.count * expected, 'rocker count per cylinder');
      assert.equal(moving['radial-cam-ring'].length, p.rows);
    }
    if (config.sleeveValves) assert.equal(moving.sleeve.length, p.count);
    const gears = Object.values(moving)
      .flat()
      .filter((o) => o.userData.teeth);
    const initial = gears.map((o) => o.rotation.z);
    if (!p.radial && config.camDrive === 'gear') assert.ok(gears.length >= 3);
    for (let i = 0; i <= 144; i++) {
      const a = (TAU * 2 * i) / 144;
      model.update(a, view);
      for (const cam of moving.camshaft ?? []) near(Math.abs(cam.rotation.z), a / 2, 'half-speed cam');
      for (const [n, g] of gears.entries()) {
        near(Math.abs(g.rotation.z - initial[n]) * g.userData.teeth, a * 16, 'constant pitch speed');
      }
      for (const sleeve of moving.sleeve ?? []) assert.ok(Math.abs(sleeve.rotation.y) <= 0.351);
      for (const pushrod of moving.pushrod ?? []) {
        near(pushrod.scale.y, 1, 'rigid pushrod');
        near(pushrod.quaternion.length(), 1, 'normalised pushrod rotation');
      }
      for (const [n, v] of valves.entries()) {
        const c = p.cylinders[v.userData.cylinderIndex],
          seat = seats[v.userData.valveIndex];
        const state = cylinderMotion(p, c, a),
          lift = valveLift(config, state.cycleAngle, seat.inlet);
        near(v.position.y, p.deck + 0.073 * p.bore - lift * Math.cos(seat.tilt), 'vertical event');
        near(v.position.x, seat.x + lift * Math.sin(seat.tilt), 'stem direction');
        near(springs[n].scale.y, 1 - lift / (0.23 * p.bore), 'spring compression');
        const edge = v.position.y - 0.015 * p.bore - seat.radius * Math.abs(Math.sin(seat.tilt));
        assert.ok(edge > state.pistonY + p.pistonHeight / 2, 'lowest edge clears piston');
        for (let j = n + 1; j < valves.length; j++) {
          const peer = valves[j];
          if (peer.userData.cylinderIndex !== c.index) break;
          assert.ok(
            v.position.distanceTo(peer.position) > seat.radius + seats[peer.userData.valveIndex].radius,
            'valve discs clear',
          );
        }
        samples++;
      }
    }
    model.dispose();
  }
  console.log('PASS: ' + cases.length + ' head assemblies, ' + samples + ' valve poses over 720 degrees, 5-degree steps');
} finally {
  await fs.rm(out, { force: true });
}
