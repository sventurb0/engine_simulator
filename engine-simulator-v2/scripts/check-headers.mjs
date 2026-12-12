import { Group } from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/header-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
    export { presets, configForPreset, defaultConfig };
    export { planAssembly } from './lib/engineAssembly';
    export { buildHeaders, headerEndpoints } from './lib/engineHeaders';`,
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
const { presets, configForPreset, defaultConfig, planAssembly, buildHeaders, headerEndpoints } = await import(pathToFileURL(out).href);
let banks = 0,
  pairs = 0,
  splitCount = 0;
function verify(config) {
  const plan = planAssembly(config);
  if (plan.radial) return;
  for (let bank = 0; bank < plan.bankCount; bank++) {
    const cylinders = plan.cylinders.filter((c) => c.bank === bank);
    const turbo = config.induction === 'turbo';
    const name = [config.gameMeta?.name, config.headerType, config.induction, bank].join(' / ');
    const headers = new Group();
    const paths = [];
    buildHeaders(config, plan, cylinders, {
      headers,
      materials: {},
      box() {},
      cyl() {},
      mesh(_parent, geo) {
        assert.ok(geo.attributes.position.array.every(Number.isFinite), name);
        if (geo.type === 'TubeGeometry') {
          const { path, radius } = geo.parameters;
          if (path.getPoint(0).x < 0.9) paths.push({ points: path.getSpacedPoints(96), radius });
        }
        geo.dispose();
      },
    });
    banks++;
    if (!turbo && config.applicationType === 'plane' && config.planeExhaust === 'stubs') {
      assert.equal(headers.userData.collectors, undefined, name);
      assert.equal(paths.length, cylinders.length, name);
      continue;
    }
    const { exhaust, scrolls, parallel } = headerEndpoints(config, plan, cylinders);
    const split = turbo && config.turboArchitecture === 'twinscroll';
    const ports = split ? scrolls : parallel.length ? parallel : [exhaust];
    assert.deepEqual(headers.userData.collectors, ports, name);
    if (split) {
      const byPhase = headers.userData.scrollLanes.sort(
        (a, b) => plan.cylinders[a.cylinder].firing - plan.cylinders[b.cylinder].firing,
      );
      assert.deepEqual(
        byPhase.map((s) => s.lane),
        cylinders.map((_, i) => i % 2),
        name,
      );
      splitCount++;
    }
    if (config.headerType === 'cast' && turbo && plan.bankCount === 1 && config.engineCycle !== 'two') {
      assert.ok(exhaust[0] <= 1.56 * plan.bore + 1e-7, name);
      assert.ok(Math.abs(exhaust[1] - plan.deck) < 0.36 * plan.bore, name);
    }
    // A common gallery intentionally joins branches on cast manifolds and
    // the W centre bank. Check only separate primary tubes prior to merging.
    if (config.headerType === 'cast' || (plan.bankCount === 3 && cylinders[0].angle === 0)) continue;
    assert.equal(paths.length, cylinders.length, name);
    for (const [i, a] of paths.entries())
      for (const b of paths.slice(0, i)) {
        const spacing = (a.radius + b.radius) ** 2;
        for (const p of a.points) for (const q of b.points) assert.ok(p.distanceToSquared(q) >= spacing, name + ' primary clearance');
        pairs++;
      }
  }
}
try {
  for (const p of presets) verify(configForPreset(p));
  for (const induction of ['na', 'turbo'])
    for (const headerType of ['cast', 'shorty', 'fourone', 'fourtwoone', 'equal', 'unequal'])
      verify({ ...defaultConfig, engineLayout: 'i4', induction, headerType, turboArchitecture: 'single', turboCount: 1 });
  assert.ok(pairs > 0 && splitCount > 0);
  console.log('PASS', banks, 'header banks,', pairs, 'sampled tubular primary pairs and', splitCount, 'divided manifolds');
} finally {
  await fs.rm(out, { force: true });
}
