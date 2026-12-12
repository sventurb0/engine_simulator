import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './engineAssembly';
      export * from './cylinderInspection';
      export {engineLayouts} from './engineAudioPrimitives';`,
    resolveDir: fileURLToPath(new URL('../src/lib/', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  format: 'esm',
  write: false,
  bundle: true,
});
const {
  planAssembly,
  engineLayouts,
  TAU,
  cylinderMotion,
  valveLift,
  firingOrder,
  createCylinderProbe,
  engineAngleFor,
  lastIgnition,
  cyclePhase,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const config = {
  bore: 86,
  stroke: 86,
  v8Crank: 'crossplane',
  engineCycle: 'four',
  applicationType: 'car',
  engineLayout: 'i4',
  induction: 'na',
  valvetrainLayout: 'dohc',
  valvesPerCylinder: 5,
};
const close = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, x + ' ≠ ' + y);
const rad = TAU / 360;
let checks = 0;
for (const engineLayout of Object.keys(engineLayouts)) {
  const cfg = { ...config, engineLayout };
  const p = planAssembly(cfg),
    probe = createCylinderProbe(p, cfg),
    order = firingOrder(p);
  assert.equal(order.length, p.count);
  for (const c of order) {
    const event = engineAngleFor(p, c, -23.5) * rad;
    close(lastIgnition(order, p.cycle, event, 23.5), c.firing);
    const tdc = probe(c, c.firing, 6000);
    close(tdc.positionMm, 0);
    close(tdc.speedMps, 0);
    for (let degrees = 0; degrees < 720; degrees += 5) {
      // Seek from the inspector using the actual crank reference.
      const angle = engineAngleFor(p, c, degrees) * rad;
      const data = probe(c, angle, 4500);
      close(data.localDeg, degrees);
      assert.equal(data.phase, ['Expansion', 'Exhaust', 'Intake', 'Compression'][Math.floor(degrees / 180)]);
      close(data.inletMm, valveLift(cfg, degrees * rad, true) * 100);
      close(data.exhaustMm, valveLift(cfg, degrees * rad, false) * 100);
      const y = cylinderMotion(p, c, angle).pistonY;
      close(data.positionMm, (p.radius + p.rod - y) * 100);
      // At 4,500 rpm a 1 µs measurement should match a local moving average.
      const delta = 0.5e-6 * 75 * TAU;
      const travel = cylinderMotion(p, c, angle + delta).pistonY - cylinderMotion(p, c, angle - delta).pistonY;
      close(data.speedMps, travel * 1e5, 3e-6);
      close(probe(c, angle, 0).speedMps, 0);
      checks++;
    }
  }
}
for (const extra of [
  { engineCycle: 'two', applicationType: 'boat', engineLayout: 'i2', marineFiring: 'paired' },
  { sleeveValves: true, engineLayout: 'radial14' },
  { valvesPerCylinder: 1, engineLayout: 'rotary9' },
]) {
  const cfg = { ...config, ...extra },
    p = planAssembly(cfg),
    probe = createCylinderProbe(p, cfg);
  const result = probe(p.cylinders[0], 2, 700);
  assert.equal(result.inletMm, null);
  assert.equal(result.exhaustMm === null, cfg.valvesPerCylinder !== 1);
  if (cfg.marineFiring === 'paired') {
    for (const c of p.cylinders) close(c.firing, lastIgnition(firingOrder(p), p.cycle, 1, 0));
    close(engineAngleFor(p, p.cylinders[0], -12), 348);
    assert.deepEqual(
      [0, 110, 125, 235].map((d) => cyclePhase(d, true)),
      ['Expansion', 'Exhaust', 'Scavenging', 'Compression'],
    );
  }
}
console.log(
  'PASS:',
  Object.keys(engineLayouts).length,
  'layouts,',
  checks,
  'cylinder inspections, simultaneous marine firing, sleeve and transfer ports',
);
