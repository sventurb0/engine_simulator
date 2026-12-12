import assert from 'node:assert/strict';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/boost-effects-check.mjs';
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
    export { defaultConfig };
    export { createEngineAssembly } from './lib/engineAssemblyScene';
    export { BoostMotion, turboDisplayRate } from './lib/engineBoostEffects';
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
const { defaultConfig, createEngineAssembly, BoostMotion, turboDisplayRate } = await import(pathToFileURL(out).href);
await fs.rm(out);

const view = { mode: 'assembled', axis: 'z', cut: 0, selected: null, hidden: new Set(), explode: 0 };
const high = {
  config: defaultConfig,
  rpm: 6000,
  running: true,
  firing: true,
  throttle: 1,
  boostPsi: 23,
  pr: 2,
  chargeTempC: 47,
  compressorEff: 0.73,
  flow: true,
  speed: 0.02,
  shaftSignal: 1,
};
const lift = { ...high, throttle: 0, boostPsi: 0, pr: 1 };
const stopped = { ...lift, running: false, firing: false, rpm: 0 };
const motion = new BoostMotion();
motion.advance(high, 8);
assert.ok(motion.heat > 0.8 && motion.gate > 0.95 && motion.hotC > 100);
const frozen = { ...motion };
motion.advance(high, 0);
assert.deepEqual({ ...motion }, frozen);
motion.advance(lift, 0.1);
assert.ok(motion.release > 0.5 && motion.gate < 0.5 && motion.bypass > 0.4);
motion.advance(stopped, 6);
assert.ok(motion.heat < 0.05 && motion.release < 0.01 && motion.gate < 0.01);
const spun = turboDisplayRate(0, high, 2),
  coasting = turboDisplayRate(spun, lift, 0.1);
assert.equal(turboDisplayRate(spun, lift, 0), spun);
assert.ok(spun > 83 && coasting < spun && coasting > 50);
assert.equal(turboDisplayRate(coasting, stopped, 6), 0);

let builds = 0;
for (const options of [
  ...['roots', 'twinscrew', 'centrifugal'].map((blowerType) => ({ induction: 'supercharger', blowerType })),
  ...['single', 'sequential', 'twinscroll', 'vgt'].flatMap((turboArchitecture) =>
    ['none', 'recirc', 'dump'].map((chargeReleaseMode) => ({ induction: 'turbo', turboArchitecture, chargeReleaseMode })),
  ),
]) {
  const config = { ...defaultConfig, ...options };
  const scene = createEngineAssembly(config, { colour: '#903221', cover: 'smooth' });
  const all = (predicate) => {
    const found = [];
    scene.root.traverse((o) => {
      if (predicate(o)) found.push(o);
    });
    return found;
  };
  const get = (k) => all((o) => o.userData.actuator === k);
  const tick = (state, dt) => scene.update(0.2, view, 0, state.firing, { ...state, config }, dt);
  assert.equal(all((o) => o.isPoints && o.geometry.attributes.ahead).length, 0);
  const vanes = get('vane').map((o) => o.rotation.z);
  tick(high, 8);
  const turbo = config.induction === 'turbo';
  assert.equal(get('release').length > 0, turbo && config.chargeReleaseMode !== 'none');
  assert.equal(get('gate').length > 0, turbo && config.turboArchitecture !== 'vgt');
  assert.equal(get('vane').length > 0, turbo && config.turboArchitecture === 'vgt');
  assert.equal(get('bypass').length > 0, !turbo && config.blowerType !== 'centrifugal');
  for (const o of get('gate')) assert.ok(o.position.y > 0);
  get('vane').forEach((o, i) => assert.ok(o.rotation.z > vanes[i]));
  const arrows = all((o) => o.isPoints && o.geometry.attributes.ahead && o.userData.effect);
  assert.ok(arrows.length > 0);
  const original = arrows.map((o) => o.geometry.attributes.position.array.slice());
  tick(high, 0);
  for (const [i, o] of arrows.entries()) assert.deepEqual(o.geometry.attributes.position.array, original[i]);
  tick(lift, 0.1);
  for (const o of get('release')) assert.ok(o.position.y > 0);
  for (const o of get('bypass')) assert.ok(o.rotation.y > 0.4);
  for (const [i, o] of arrows.entries()) {
    const values = o.geometry.attributes.position.array;
    assert.ok(values.every(Number.isFinite));
    assert.notDeepEqual(values, original[i]);
  }
  tick(stopped, 6);
  assert.ok(arrows.every((o) => !o.visible));
  let disposed = 0;
  for (const o of arrows) for (const r of [o.geometry, o.material]) r.addEventListener('dispose', () => disposed++);
  scene.dispose();
  assert.equal(disposed, arrows.length * 2);
  builds++;
}
console.log('PASS: load, lift, coast, heat, freeze, routed arrows and disposal across ' + builds + ' induction configurations.');
