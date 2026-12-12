import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { Vector3 } from 'three';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/charge-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
export {presets, configForPreset,defaultConfig};
export {createEngineAssembly} from './lib/engineAssemblyScene';
export {inductionLayout} from './lib/engineInductionScene';`,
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
const { presets, configForPreset, defaultConfig, createEngineAssembly, inductionLayout } = await import(pathToFileURL(out).href);
const configs = presets.map(configForPreset).filter((c) => c.induction !== 'na');
const vec = (p) => new Vector3(...p);
const near = (p, q) => vec(p).distanceTo(vec(q)) < 1e-5;
let total = 0,
  bends = 0;
const faults = [];
function check(c, label) {
  const model = createEngineAssembly(c, { colour: '#363b40', cover: 'smooth' });
  const plan = model.plan,
    b = plan.bore;
  const layout = inductionLayout(c, plan);
  const connections = [],
    sockets = [];
  let cooler;
  model.root.traverse((o) => {
    if (o.userData.connections) connections.push(...o.userData.connections);
    if (o.userData.turbineSocket) sockets.push(o.userData);
    if (o.userData.chargeSockets) cooler = o.userData.chargeSockets;
    if (o.isMesh) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), label);
  });
  const pipes = connections.filter((r) => r.path && /charge|compressor outlet/i.test(r.name));
  const fail = (msg) => faults.push(label + ' ' + msg);
  if (c.induction === 'turbo') {
    assert.equal(sockets.length, layout.units.length);
    for (const [i, s] of sockets.entries()) {
      if (!plan.flat && !plan.radial && (!i || plan.bankCount > 1))
        assert.ok(near(s.turbineSocket, layout.exhaustPorts[layout.units[i].portIndex]), label + ' flange alignment');
      if (c.headerType === 'cast' && plan.bankCount === 1 && layout.count === 1)
        assert.ok(Math.abs(layout.units[i].centre[0]) / b < 2.4, label + ' cast turbine reach');
      assert.ok(
        pipes.some((p) => near(p.start, s.compressorSocket)),
        label + ' compressor outlet',
      );
    }
  }
  if (cooler) {
    if (sockets.length === 2 && cooler.inlets.length === 1) {
      const trunk = pipes.filter((r) => near(r.end, cooler.inlets[0]));
      assert.equal(trunk.length, 1, label + ' common trunk');
      assert.equal(pipes.filter((r) => near(r.end, trunk[0].start)).length, 2, label + ' junction');
    }
    for (const p of cooler.inlets)
      assert.ok(
        pipes.some((r) => near(p, r.end)),
        label + ' hot tank',
      );
    assert.ok(
      pipes.some((r) => near(cooler.outlet, r.start)),
      label + ' cold tank',
    );
  }
  if (layout.intakePorts.length === 1 && (c.induction === 'turbo' || c.blowerType === 'centrifugal'))
    assert.ok(
      pipes.some((p) => near(p.end, layout.intakePorts[0])),
      label + ' throttle connection',
    );
  for (const r of pipes) {
    const v = r.path.map(vec);
    for (let i = 1; i < v.length - 1; i++) {
      const u = v[i].clone().sub(v[i - 1]),
        w = v[i + 1].clone().sub(v[i]);
      const turn = u.angleTo(w);
      if (turn < 0.01) continue;
      const radius = (u.length() + w.length()) / (4 * Math.sin(turn / 2));
      if (radius < r.radius * 0.994) {
        fail('fold ' + r.name + ' ' + (radius / r.radius).toFixed(2) + ' ' + i);
        break;
      }
      bends++;
    }
    total++;
  }
  model.dispose();
}
try {
  for (const c of configs) check(c, c.gameMeta?.name);
  for (const intercoolerType of ['none', 'sidemount', 'large_fmic', 'small_fmic', 'water_air']) {
    for (const engineLayout of ['i6', 'v8']) {
      check(
        { ...defaultConfig, induction: 'turbo', turboCount: 2, intercoolerType, engineLayout },
        'twins/' + intercoolerType + '/' + engineLayout,
      );
    }
  }
  for (const intercoolerType of ['none', 'sidemount', 'large_fmic', 'small_fmic', 'water_air']) {
    for (const engineLayout of ['i4', 'v8', 'flat4']) {
      for (const induction of ['turbo', 'supercharger']) {
        check(
          { ...defaultConfig, induction, intercoolerType, engineLayout, blowerType: 'roots' },
          [induction, intercoolerType, engineLayout].join('/'),
        );
      }
    }
  }
  if (faults.length) throw Error(faults.length + ' faults\n' + faults.slice(0, 42).join('\n'));
  console.log('PASS', total, 'ducts,', bends, 'bend samples,', configs.length, 'boosted presets and 40 option combinations');
} finally {
  await fs.rm(out, { force: true });
}
