import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'node_modules/.cache/plumbing-check.mjs';
await fs.mkdir(root + 'node_modules/.cache', { recursive: true });
const app = await fs.readFile(root + 'src/EngineSimulatorV2.tsx', 'utf8');
await build({
  stdin: {
    contents:
      app +
      '\nexport { presets, configForPreset, defaultConfig, sanitizeConfig };\nexport { createEngineAssembly } from "./lib/engineAssemblyScene";\nexport { inductionLayout } from "./lib/engineInductionScene";',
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
const { presets, configForPreset, defaultConfig, sanitizeConfig, createEngineAssembly, inductionLayout } = await import(
  pathToFileURL(out).href
);
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const includesPoint = (points, p, reason) =>
  assert.ok(
    points.some((q) => distance(p, q) < 1e-7),
    reason,
  );
const world = (o, [x, y, z]) => {
  const e = o.matrixWorld.elements;
  return [0, 1, 2].map((i) => e[i] * x + e[4 + i] * y + e[8 + i] * z + e[12 + i]);
};
let built = 0;
function check(c, expectedRole) {
  const assembly = createEngineAssembly(c, { colour: '#9b3535', cover: 'classic' });
  const { plan, root } = assembly;
  const { intakePorts, exhaustPorts, exhaustScrollPorts } = inductionLayout(c, plan);
  const charge = [],
    outlets = [],
    inlets = [],
    roles = [],
    ringEnds = [];
  assembly.update(0.8, { mode: 'assembled', cut: 0.5, axis: 'x', explode: 0.8, selected: null, hidden: new Set() });
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const data = o.userData;
    if (data.chargePort) charge.push(world(o, data.chargePort));
    if (data.collectors) for (const p of data.collectors) outlets.push(world(o, p));
    if (data.exhaustInlet) inlets.push(world(o, data.exhaustInlet));
    if (data.ringPort) ringEnds.push({ intake: data.part === 'intake', point: world(o, data.ringPort) });
    if (data.role) roles.push(data.role);
    if (o.isMesh) {
      const geom = o.geometry;
      if (['headers', 'exhaust', 'intake', 'fuel'].includes(o.parent.userData.part)) {
        for (const name of ['position', 'normal'])
          assert.ok(geom.getAttribute(name).array.every(Number.isFinite), c.engineLayout + ' finite ' + name);
      }
    }
  });
  if (expectedRole) assert.equal(roles.filter((v) => v === expectedRole).length, 9, c.gameMeta?.name);
  if (plan.radial && !plan.rotating) {
    assert.equal(ringEnds.length, plan.count * 2);
    const split = c.induction === 'turbo' && c.turboArchitecture === 'twinscroll';
    for (const { intake, point } of ringEnds) {
      const [x,y,z] = point, radius = Math.hypot(x,y);
      const ports = intake ? intakePorts : split ? exhaustScrollPorts.flat() : exhaustPorts;
      assert.ok(ports.some(([px,py,pz]) => Math.hypot(Math.hypot(px,py)-radius,pz-z)<1e-7),
        'Every radial branch reaches its collector ring on ' + c.engineLayout);
    }
  }
  if (!plan.radial) {
    if (c.induction !== 'na') for (const p of intakePorts) includesPoint(charge, p, 'Forced intake connected for ' + c.engineLayout);
    const split = c.induction === 'turbo' && c.turboArchitecture === 'twinscroll';
    for (const p of split ? exhaustScrollPorts.flat() : exhaustPorts)
      includesPoint(outlets, p, 'Exhaust matched on ' + c.engineLayout);
    if (c.induction !== 'turbo') for (const p of outlets) includesPoint(inlets, p, 'Downpipe matched on ' + c.engineLayout);
  }
  assembly.dispose();
  built++;
}
try {
  const roles = {
    leRhone9C: 'front-square-induction',
    leRhone9J: 'rear-round-induction',
    monosoupape: 'rotary-transfer-ports',
    clerget9B: 'rear-round-induction',
  };
  for (const preset of presets.filter((p) => p.config.engineLayout === 'rotary9')) {
    const c = configForPreset(preset);
    const role = roles[c.visualModel?.rotaryVariant];
    assert.ok(role, preset.name);
    assert.equal(sanitizeConfig(JSON.parse(JSON.stringify(c))).visualModel.rotaryVariant, c.visualModel.rotaryVariant);
    check(c, role);
  }
  const layouts = [
    'single',
    'i2',
    'i3',
    'i4',
    'i5',
    'i6',
    'v4',
    'v6',
    'v8',
    'v10',
    'v12',
    'w12',
    'flat2',
    'flat4',
    'flat6',
    'radial5',
    'radial7',
    'radial9',
    'radial14',
    'radial18',
  ];
  for (const [i, engineLayout] of layouts.entries()) {
    const c = {
      ...defaultConfig,
      engineLayout,
      runnerLength: ['short', 'medium', 'long'][i % 3],
      injectionType: ['direct', 'port', 'dual', 'carb', 'tbi'][i % 5],
    };
    check({
      ...c,
      induction: 'na',
      exhaustCrossover: 'x',
      headerType: 'fourtwoone',
      silencerCount: 2,
      intakeType: ['itb', 'dualrunner', 'variable', 'plenum'][i % 4],
    });
    check({ ...c, induction: 'turbo', turboArchitecture: 'twinscroll', intakeType: 'itb', airCleaner: 'trumpets' });
    check({ ...c, induction: 'supercharger', blowerType: 'centrifugal', intakeType: 'variable', exhaustCrossover: 'h' });
  }
  console.log('PASS', built, 'plumbing assemblies including aircraft rotary variants and collector/charge registration');
} finally {
  await fs.rm(out, { force: true });
}
