import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/profiles-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      '\nexport { presets, configForPreset, sanitizeConfig };\nexport { createEngineAssembly } from "./lib/engineAssemblyScene";\nexport { engineProfile, profilePlenum, profileFinish } from "./lib/engineProfiles";',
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
const { presets, configForPreset, sanitizeConfig, createEngineAssembly, engineProfile, profilePlenum, profileFinish } = await import(
  pathToFileURL(out).href
);

const expected = new Map([
  ['B234R', ['b234r', 'trionic-cassette']],
  ['Toyota 4A-GE 20V', ['4age', 'cam-distributor']],
  ['Chevrolet LS3 6.2', ['ls3', 'ls-coil-bank']],
  ['Rolls-Royce Merlin III', ['merlin', 'merlin-dual-ignition']],
  ['Packard V-1650-7 Merlin', ['merlin', 'merlin-dual-ignition']],
]);
const view = { mode: 'assembled', cut: 0.5, axis: 'x', explode: 0.8, selected: null, hidden: new Set() };
let count = 0;
try {
  for (const p of presets) {
    const c = configForPreset(p);
    const entry = expected.get(p.name);
    assert.equal(engineProfile(c), entry?.[0] ?? null, p.name);
    if (!entry) continue;
    count++;
    const [id, role] = entry;
    const saved = sanitizeConfig(JSON.parse(JSON.stringify(c)));
    assert.equal(engineProfile(saved), id);
    assert.equal(engineProfile({ ...c, engineLayout: 'i6' }), null);
    assert.equal(engineProfile({ ...c, valvesPerCylinder: 1 }), null);
    assert.equal(engineProfile({ ...c, engineCycle: 'two' }), null);
    assert.equal(engineProfile({ ...c, gameMeta: { name: p.name + ' copy' }, calibrationId: undefined }), null);
    assert.equal(profilePlenum({ ...c, induction: 'turbo' }), null);
    assert.equal(profilePlenum({ ...c, intakeType: 'variable' }), null);
    assert.equal(profilePlenum({ ...c, airCleaner: 'trumpets' }), null);
    assert.equal(profilePlenum(c), ['merlin', 'ls3'].includes(id) ? id : null);
    const a = createEngineAssembly(c, profileFinish(c));
    a.update(0.29, view);
    a.root.updateMatrixWorld(true);
    const parts = [];
    a.root.traverse((o) => {
      if (o.userData.role || o.userData.accessory || o.userData.part) parts.push(o);
    });
    const groups = parts.filter((o) => o.userData.role === role);
    assert.equal(groups.length, a.plan.bankCount, p.name);
    assert.ok(!parts.some((o) => o.userData.accessory === 'ignition-harness'));
    for (const o of groups) {
      assert.equal(o.userData.part, 'fuel');
      assert.ok(o.children.some((child) => child.isMesh));
      for (const child of o.children)
        if (child.isMesh) {
          assert.ok(child.geometry.attributes.position.array.every(Number.isFinite));
          assert.ok(child.geometry.attributes.normal.array.every(Number.isFinite));
        }
    }
    if (id === '4age') assert.ok(parts.some((o) => o.userData.role === 'throttle-linkage'));
    if (profilePlenum(c)) {
      const manifolds = parts.filter((o) => o.userData.role === id + '-manifold');
      const elbows = parts.filter((o) => o.userData.part === 'intake' && !o.userData.role);
      assert.equal(manifolds.length, 2);
      const b = a.plan.bore;
      for (const cylinder of a.plan.cylinders) {
        const angle = Math.abs(cylinder.angle);
        const reach = Math.max(1.08 * b, Math.min(1.6 * b, (a.plan.deck + 0.6 * b) * Math.tan(angle) - 0.55 * b));
        const height = a.plan.deck + 0.37 * b;
        const x = Math.sign(cylinder.angle) * (height * Math.sin(angle) - reach * Math.cos(angle));
        const y = height * Math.cos(angle) + reach * Math.sin(angle);
        // Measure actual batched vertices on both sides of the runner junction.
        for (const elements of [manifolds, elbows]) {
          const point = a.root.position.clone();
          let closest = Infinity;
          for (const group of elements)
            for (const child of group.children) {
              if (!child.isMesh) continue;
              const vertices = child.geometry.attributes.position;
              for (let i = 0; i < vertices.count; i++) {
                point.fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld);
                closest = Math.min(closest, Math.hypot(point.x - x, point.y - y, point.z - cylinder.z));
              }
            }
          assert.ok(closest < 0.17 * b, p.name + ' runner ' + cylinder.index + ' joins the shared intake');
        }
      }
    }
    if (id === 'merlin') {
      const hub = parts.find((o) => o.userData.role === 'propeller-hub');
      assert.ok(parts.some((o) => o.userData.role === 'merlin-reduction-case'));
      assert.ok(Math.abs(hub.position.y / a.plan.bore - 0.96) < 1e-6);
      assert.ok(Math.abs(hub.position.z / a.plan.bore + 1.05) < 1e-6);
      assert.ok(Math.abs(hub.rotation.z + 0.29 * c.propellerRatio) < 1e-6);
    }
    a.update(1.77, { ...view, hidden: new Set(['fuel']) });
    assert.ok(groups.every((o) => !o.visible));
    a.dispose();
  }
  assert.equal(count, expected.size);
  console.log(
    'PASS',
    count,
    'profiled engines, custom component fallbacks and inspection visibility across',
    presets.length,
    'presets',
  );
} finally {
  await fs.rm(out, { force: true });
}
