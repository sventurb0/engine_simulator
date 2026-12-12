import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { acousticProfileFor } from '../src/lib/engineAcousticProcessor.js';

const { outputFiles } = await build({
  stdin: {
    contents: `
    export * from './engineAssembly';
    export {engineLayouts} from './engineAudioPrimitives';
  `,
    resolveDir: fileURLToPath(new URL('../src/lib/', import.meta.url)),
    loader: 'ts',
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
});
const { TAU, planAssembly, cylinderMotion, valveLayout, valveEvent, valveLift, engineLayouts } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const close = (a, b, name) => assert.ok(Math.abs(a - b) < 1e-8, name + ': ' + a + ' vs ' + b);
const base = {
  applicationType: 'car',
  bore: 90,
  stroke: 90,
  engineCycle: 'four',
  engineLayout: 'i4',
  induction: 'na',
  v8Crank: 'crossplane',
  valvetrainLayout: 'dohc',
  valvesPerCylinder: 4,
};
const angles = { flat2: 180, flat4: 180, flat6: 180, v4: 90, v6: 60, v8: 90, v10: 72, v12: 60, w12: 60 };
const rad = Math.PI / 180;
let solves = 0;
for (const engineLayout of Object.keys(engineLayouts)) {
  for (const [bore, stroke] of [
    [90, 90],
    [30, 300],
    [250, 30],
    [112, 170],
  ]) {
    const config = { ...base, engineLayout, bore, stroke };
    const p = planAssembly(config);
    const sequence = [...p.cylinders].sort((a, b) => a.firing - b.firing);
    const acoustic = acousticProfileFor(config);
    if (angles[engineLayout]) close(Math.abs(p.cylinders[0].angle - p.cylinders[1].angle), angles[engineLayout] * rad, 'Bank spacing');
    if (p.radial) assert.equal(p.cylinders.filter((c) => c.master).length, p.rows, 'One master per row');
    for (const [slot, c] of sequence.entries()) {
      close(c.firing, (slot * p.cycle) / p.count, 'Even four-stroke cadence');
      if (p.radial) close(c.angle, (acoustic.firingPositions[slot] * TAU) / p.count, 'Matches acoustic firing position');
      const tdc = cylinderMotion(p, c, c.firing).pistonY;
      close(tdc, p.rod + p.radius, 'Nominal firing TDC');
      if (p.flat) {
        const opposite = p.cylinders[c.index ^ 1];
        close(Math.cos(c.throwPhase - opposite.throwPhase), -1, 'Boxer uses opposed throws');
        assert.notEqual(c.z, opposite.z);
      }
      if (['v8', 'v10', 'v12', 'w12'].includes(engineLayout))
        close(Math.cos(c.throwPhase - p.cylinders[c.index - c.bank].throwPhase), 1, 'Shared journal');
      const link = p.knuckleRadius > 0 && !c.master;
      const master = p.cylinders.find((other) => other.master && other.row === c.row);
      const state = cylinderMotion(p, c, 0);
      let previous = tdc;
      for (let deg = 0; deg <= 720; deg++) {
        const angle = c.firing + deg * rad;
        assert.equal(cylinderMotion(p, c, angle, state), state);
        const { pinX, pinY, pistonY } = state;
        close(Math.hypot(pinX, pistonY - pinY), c.rodLength, 'Rigid conrod');
        assert.ok(pistonY <= tdc + 1e-9 && pistonY - p.pistonHeight / 2 >= p.barrelBase - 1e-9, 'Skirt stays in barrel');
        assert.ok(Math.abs(pistonY - previous) < p.radius * 0.04, 'No jumps through dead centres');
        previous = pistonY;
        if (link) {
          // Transform the joint back into the master rod's moving frame.
          const m = cylinderMotion(p, master, angle);
          const delta = c.angle - master.angle;
          const dx = pinX * Math.cos(delta) + pinY * Math.sin(delta) - m.pinX;
          const dy = pinY * Math.cos(delta) - pinX * Math.sin(delta) - m.pinY;
          const swing = Math.atan2(-m.pinX, m.pistonY - m.pinY);
          close(dx * Math.cos(swing) - dy * Math.sin(swing), p.knuckleRadius * Math.sin(c.knuckleAngle), 'Fixed knuckle X');
          close(dy * Math.cos(swing) + dx * Math.sin(swing), p.knuckleRadius * Math.cos(c.knuckleAngle), 'Fixed knuckle Y');
        } else {
          close(Math.hypot(pinX, pinY), p.radius, 'Crankpin throw radius');
          if (deg === 180) close(tdc - pistonY, stroke / 100, 'Specified stroke');
        }
        solves++;
      }
    }
  }
}

for (const engineLayout of ['i2', 'flat2'])
  for (const [engineCycle, marineFiring, phase] of [
    ['four', 'even', TAU],
    ['four', 'paired', 0],
    ['four', 'uneven_twin', Math.PI],
    ['two', 'even', Math.PI],
    ['two', 'paired', 0],
  ]) {
    const p = planAssembly({ ...base, engineLayout, engineCycle, marineFiring, applicationType: 'boat' });
    close(p.cylinders[1].firing, phase, 'Marine firing control');
  }
for (const rotaryVariant of ['leRhone9C', 'leRhone9J', 'monosoupape', 'clerget9B']) {
  const config = {
    ...base,
    engineLayout: 'rotary9',
    valvesPerCylinder: rotaryVariant === 'monosoupape' ? 1 : 2,
    visualModel: { rotaryVariant },
  };
  const p = planAssembly(config);
  if (rotaryVariant.startsWith('leRhone')) {
    assert.equal(new Set(p.cylinders.slice(1).map((c) => c.shoeRadius)).size, 3);
    for (let i = 0; i < 720; i++)
      close(valveLift(config, i * rad, true) * valveLift(config, i * rad, false), 0, 'Push-pull rocker cannot open both valves');
  } else assert.ok(p.knuckleRadius > 0 && !p.shoeRadii.length);
}

for (const valvesPerCylinder of [1, 2, 3, 4, 5])
  for (const valvetrainLayout of ['ohv', 'sohc', 'dohc']) {
    const config = { ...base, valvesPerCylinder, valvetrainLayout, bore: 60, camOverlapDeg: 100 };
    const seats = valveLayout(config);
    for (let i = 0; i < 720; i++) {
      const centres = seats.map((s) => ({
        x: s.x + Math.sin(s.tilt) * valveLift(config, i * rad, s.inlet),
        z: s.z,
        r: s.radius,
      }));
      for (const [j, seat] of centres.entries()) {
        assert.ok(Math.hypot(seat.x, seat.z) + seat.r < config.bore / 200, 'Valve clears bore');
        for (const other of centres.slice(j + 1)) {
          assert.ok(Math.hypot(seat.x - other.x, seat.z - other.z) > seat.r + other.r, 'Valve head envelopes do not intersect');
        }
      }
    }
  }
for (const acousticVtcMode of ['off', 'on']) {
  const config = {
    ...base,
    acousticVtcMode,
    intakeCamAdvanceDeg: 20,
    valveEvents: {
      inletOpen: -6,
      inletClose: 66,
      exhaustOpen: 53,
      exhaustClose: 7,
      inletLiftMm: 9.2,
      exhaustLiftMm: 9.2,
    },
  };
  const valve = valveEvent(config, true);
  close(valve.open, (acousticVtcMode === 'off' ? 366 : 346) * rad, 'Signed SR20DET inlet event');
  close(valve.duration, 240 * rad, 'Duration is invariant to advance');
  close(valveLift(config, valve.open + valve.duration / 2, true), 0.092, 'Documented peak lift');
}
console.log(
  'PASS:',
  Object.keys(engineLayouts).length,
  'layouts,',
  solves,
  'rigid linkage samples, radial firing, rotary shoes, marine twins, valve motion and clearance',
);
