import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/accessories-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      '\nexport { presets, configForPreset, defaultConfig, sanitizeConfig };\nexport { createEngineAssembly } from "./lib/engineAssemblyScene";\nexport { engineProfile } from "./lib/engineProfiles";',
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
const { presets, configForPreset, defaultConfig, sanitizeConfig, createEngineAssembly, engineProfile } = await import(
  pathToFileURL(out).href
);
let built = 0,
  maxTriangles = 0,
  maxRadial = 0,
  maxDraws = 0;
function check(config) {
  const model = createEngineAssembly(config, { colour: '#863434', cover: 'classic' });
  const { root, plan } = model;
  try {
    const groups = {},
      wheels = [];
    let triangles = 0,
      draws = 0;
    root.traverse((o) => {
      if (!o.userData.accessory) return;
      groups[o.userData.accessory] = o;
      o.traverse((item) => {
        if (item.userData.radius && item.userData.moving) wheels.push(item);
        if (!item.isMesh) return;
        draws++;
        const geometry = item.geometry;
        const position = geometry.getAttribute('position');
        triangles += (geometry.index ?? position).count / 3;
        assert.ok(position.array.every(Number.isFinite));
        assert.ok(geometry.getAttribute('normal').array.every(Number.isFinite));
      });
    });
    assert.equal(groups['main-bearings'].userData.stations, 1 + (plan.radial ? plan.rows : plan.perBank));
    const hot = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
    assert.equal(groups['ignition-harness']?.userData.leads, hot || engineProfile(config) ? undefined : plan.count);
    const automotive = config.applicationType === 'car' && !plan.radial;
    const water = config.visualModel?.cooling !== 'air' && !plan.radial;
    assert.equal(Boolean(groups['service-pump']), water && !automotive);
    assert.equal(Boolean(groups['accessory-drive']), automotive);
    assert.deepEqual(
      wheels.map((w) => w.userData.role),
      automotive ? (water ? ['alternator', 'coolant-pump'] : ['alternator']) : [],
    );
    for (const angle of [0, 0.257, Math.PI / 2, Math.PI, 4 * Math.PI, 13.51, 13.51]) {
      model.update(angle, { mode: 'assembled', cut: 0.5, axis: 'x', explode: 0.8, selected: null, hidden: new Set() });
      for (const wheel of wheels) {
        assert.ok(Math.abs(wheel.rotation.z * wheel.userData.radius + angle * 0.38) < 1e-10);
      }
      if (plan.rotating) assert.equal(groups['ignition-harness'].parent.rotation.z, angle);
    }
    maxTriangles = Math.max(maxTriangles, triangles);
    maxDraws = Math.max(maxDraws, draws);
    if (plan.radial) maxRadial = Math.max(maxRadial, triangles);
    assert.ok(triangles < (plan.radial ? 4000 : 15000), config.engineLayout + ' ' + triangles);
    assert.ok(draws <= 20, config.engineLayout + ' ' + draws);
    built++;
  } finally {
    model.dispose();
  }
}
try {
  const layouts =
    'single i2 i3 i4 i5 i6 v4 v6 v8 v10 v12 w12 flat2 flat4 flat6 radial5 radial7 radial9 radial14 radial18 rotary9'.split(' ');
  for (const engineLayout of layouts) {
    for (const [valvetrainLayout, valvesPerCylinder] of [
      ['ohv', 2],
      ['dohc', 5],
    ]) {
      check({
        ...defaultConfig,
        engineLayout,
        valvesPerCylinder,
        valvetrainLayout,
        applicationType: /^r/.test(engineLayout) ? 'plane' : 'car',
      });
    }
  }
  for (const preset of presets) {
    const config = configForPreset(preset);
    if (engineProfile(config) || config.applicationType !== 'car' || config.visualModel?.cooling === 'air')
      check(sanitizeConfig(config));
  }
  check({ ...defaultConfig, visualModel: { cooling: 'air' } });
  console.log(
    'PASS',
    built,
    'hardware assemblies. Maximum',
    maxTriangles,
    'triangles (' + maxRadial + ' on radial),',
    maxDraws,
    'draws',
  );
} finally {
  await fs.rm(out, { force: true });
}
