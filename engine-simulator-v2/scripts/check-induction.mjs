import assert from 'node:assert/strict';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/induction-check.mjs';
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      `
    export { defaultConfig };
    export { createEngineAssembly } from './lib/engineAssemblyScene';
    export { rotorSpec, rotorOutline, rotorMesh } from './lib/blowerGeometry';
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
const { defaultConfig, createEngineAssembly, rotorSpec, rotorOutline, rotorMesh } = await import(pathToFileURL(out).href);
await fs.rm(out);

let samples = 0;
for (const screw of [false, true])
  for (const gear of [false, true]) {
    const [driver, idler] = [false, true].map((follower) => rotorSpec(screw, follower, gear));
    assert.equal(driver.lobes * driver.twist + idler.lobes * idler.twist, 0);
    const first = rotorOutline(driver),
      second = rotorOutline(idler);
    const mesh = rotorMesh(driver, 0.49, 2);
    assert.ok([...mesh.attributes.position.array].every(Number.isFinite));
    mesh.dispose();
    // Shoot a radial ray from the other centre through each transformed vertex.
    // Its intersection with the opposite polygon must precede the vertex.
    for (let i = 0; i < 120; i++) {
      const phase = (((Math.PI * 2) / driver.lobes) * i) / 120;
      for (const [spec, mate, outline, other, dx] of [
        [driver, idler, first, second, 1],
        [idler, driver, second, first, -1],
      ]) {
        for (const vertex of outline) {
          const origin = { x: 0, y: 0 };
          const p = vertex.clone().rotateAround(origin, spec.phase + spec.ratio * phase);
          p.x += dx;
          p.rotateAround(origin, -mate.phase - mate.ratio * phase);
          let a = other.at(-1),
            outside = false;
          for (const b of other) {
            const m = a.cross(p),
              n = p.cross(b);
            if (m >= 0 && n >= 0) {
              outside = m + n > a.cross(b);
              break;
            }
            a = b;
          }
          assert.ok(outside, 'Opposing rotor or timing gear surfaces overlap');
          samples++;
        }
      }
    }
  }

const view = { mode: 'cutaway', axis: 'z', cut: 0, selected: 'induction', hidden: new Set(), explode: 0 };
let builds = 0;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
for (const blowerType of ['roots', 'twinscrew', 'centrifugal'])
  for (const ratio of [1, 1.65, 3]) {
    const scene = createEngineAssembly(
      { ...defaultConfig, induction: 'supercharger', blowerType, superchargerDriveRatio: ratio },
      { colour: '#903221', cover: 'smooth' },
    );
    const rotors = [];
    let pulley, wheel;
    scene.root.traverse((o) => {
      if (o.userData.mechanism === 'blower-rotor') rotors.push(o);
      if (o.userData.mechanism === 'blower-pulley') pulley = o;
      if (o.userData.mechanism === 'centrifugal-wheel') wheel = o;
    });
    for (const angle of [0, Math.PI / 6, Math.PI, 200 * Math.PI + 0.02]) {
      scene.update(angle, view);
      near(pulley.rotation.z, -angle * ratio);
      if (blowerType === 'centrifugal') {
        near(wheel.rotation.z, angle * ratio); // wheel Z faces forward, pulley's faces aft
        continue;
      }
      assert.equal(rotors.length, 2);
      near(rotors[0].rotation.z, -angle * ratio);
      near(rotors[1].rotation.z, angle * ratio * (blowerType === 'roots' ? 1 : 0.6));
      near(rotors[0].position.x, pulley.position.x);
      near(rotors[0].position.y, pulley.position.y);
    }
    scene.dispose();
    builds++;
  }
for (const turboArchitecture of ['single', 'sequential', 'twinscroll', 'vgt'])
  for (const engineLayout of ['i4', 'w12']) {
    const scene = createEngineAssembly(
      { ...defaultConfig, induction: 'turbo', turboArchitecture, engineLayout, turboCount: 2 },
      { colour: '#903221', cover: 'smooth' },
    );
    const shafts = [];
    scene.root.traverse((o) => {
      if (o.userData.mechanism === 'turbo-shaft') shafts.push(o);
    });
    assert.equal(shafts.length, 2);
    for (const phase of [0, 0.45, 1.2, 1.2, 8.3]) {
      scene.update(0.2, view, phase);
      for (const shaft of shafts) {
        near(shaft.rotation.z, phase);
        assert.ok(shaft.userData.turbineOffset > 0);
      }
    }
    scene.dispose();
    builds++;
  }
console.log(`PASS: ${samples} rotor/gear profile samples and ${builds} induction scene checks`);
