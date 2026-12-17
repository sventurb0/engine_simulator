import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';

type Profile = 'b234r' | '4age' | 'ls3' | 'merlin';
type Finish = { colour: string; cover: 'smooth' | 'classic' | 'ribbed' };
const finishes: Record<Profile, Finish> = {
  b234r: { colour: '#343840', cover: 'smooth' },
  '4age': { colour: '#292e35', cover: 'smooth' },
  ls3: { colour: '#8c9296', cover: 'smooth' },
  merlin: { colour: '#24272b', cover: 'classic' },
};

// Match exact catalogue identities, and retain hardware only while it fits the
// head and block. Calibration identity survives renaming a saved car.
export function engineProfile(config: SimConfig): Profile | null {
  const { engineLayout: layout, valvetrainLayout: cams, valvesPerCylinder: valves, applicationType: use } = config;
  if (config.engineCycle === 'two' || config.sleeveValves || config.visualModel?.cooling === 'air') return null;
  const name = config.gameMeta?.name;
  if (use === 'car' && layout === 'i4' && cams === 'dohc') {
    if (valves === 4 && (config.calibrationId === 'b234r-my95' || name === 'B234R')) return 'b234r';
    if (valves === 5 && name === 'Toyota 4A-GE 20V') return '4age';
  }
  if (
    use === 'car' &&
    layout === 'v8' &&
    cams === 'ohv' &&
    valves === 2 &&
    (config.calibrationId === 'ls3-2021-crate' || name === 'Chevrolet LS3 6.2')
  )
    return 'ls3';
  if (
    use === 'plane' &&
    layout === 'v12' &&
    cams === 'sohc' &&
    valves === 4 &&
    (name === 'Rolls-Royce Merlin III' || name === 'Packard V-1650-7 Merlin')
  )
    return 'merlin';
  return null;
}

export function profileFinish(config: SimConfig) {
  if(config.engineLayout==='rotary2'){
    const rotaryFinishes:Record<NonNullable<SimConfig['rotaryId']>,Finish>={
      spider:{colour:'#343c45',cover:'smooth'},
      ro80:{colour:'#425553',cover:'classic'},
      cosmo:{colour:'#29445d',cover:'classic'},
      fd:{colour:'#9b3535',cover:'ribbed'},
      race:{colour:'#166c58',cover:'ribbed'},
    };
    return rotaryFinishes[config.rotaryId??'cosmo'];
  }
  const id = engineProfile(config);
  return id ? finishes[id] : undefined;
}

// Everything below is in bore units. The profile inherits cylinder spacing,
// rod length, bank offsets, inspection visibility and the normal cut planes.
type Context = InductionSceneContext;
type Cylinders = AssemblyPlan['cylinders'];
function bankFrame(plan: AssemblyPlan, cylinders: Cylinders) {
  const b = plan.bore;
  const zs = cylinders.map((c) => c.z / b);
  const centre = (zs[0] + zs[zs.length - 1]) / 2,
    end = zs[zs.length - 1] + 0.54;
  return { zs, centre, end, length: 2 * (end - centre), angle: cylinders[0].angle, deck: plan.deck / b };
}

export function profilePlenum(config: SimConfig) {
  if (config.induction !== 'na' || config.intakeType !== 'plenum') return null;
  const id = engineProfile(config);
  if (id === 'ls3' && config.injectionType === 'port' && ['auto', 'airbox'].includes(config.airCleaner ?? 'auto')) return id;
  if (id === 'merlin' && config.injectionType === 'carb' && config.airCleaner === 'open_filter') return id;
  return null;
}

// Join both sets of runners in the valley. Calculate the endpoints from the
// actual intake elbows, including the opposite handedness of the two banks.
export function buildProfileIntake(
  config: SimConfig,
  plan: AssemblyPlan,
  cylinders: Cylinders,
  ctx: Pick<Context, 'part' | 'cyl' | 'pipe' | 'box' | 'materials' | 'rear'>,
  ix: number,
  iy: number,
) {
  const id = profilePlenum(config);
  if (!id) return false;
  const b = plan.bore;
  const { angle, zs, end, length, centre } = bankFrame(plan, cylinders);
  const s = Math.sign(angle),
    a = Math.abs(angle);
  const x = (ix * Math.cos(a) + iy * Math.sin(a)) / b,
    y = (iy * Math.cos(a) - ix * Math.sin(a)) / b;
  const { part, cyl, pipe, box, materials: m } = ctx;
  const intake = part('intake', 0, new THREE.Vector3(0, b * 1.4, 0));
  intake.scale.setScalar(b);
  intake.userData.role = id + '-manifold';
  if (id === 'ls3') {
    const top = y + 0.42;
    for (const z of zs) {
      pipe(
        intake,
        [
          [s * x, y, z],
          [s * (x + 0.09), y + 0.24, z],
          [s * x, top + 0.23, z],
          [s * 0.56, top + 0.43, z],
          [s * 0.31, top + 0.46, z],
          [s * 0.18, top + 0.3, z],
        ],
        0.157,
        m.rubber,
      );
      cyl(intake, 0.164, 0.09, m.dark, s * x, y, z, 'y', 14);
    }
    if (s > 0) {
      const nose = -length / 2;
      box(intake, 1.26, 0.78, length, m.rubber, 0, top, 0, true);
      box(intake, 1.32, 0.05, length, m.dark, 0, top - 0.12, 0, true);
      box(intake, 0.38, 0.12, length - 0.17, m.dark, 0, top + 0.4, 0, true);
      cyl(intake, 0.438, 0.36, m.aluminium, 0, top, nose - 0.13, 'z', 28);
      box(intake, 0.31, 0.35, 0.33, m.dark, 0.47, top, nose - 0.13, true);
      cyl(intake, 0.36, 0.48, m.rubber, 0, top, nose - 0.54, 'z');
      for (const dz of [0.33, 0.42, 0.51, 0.6, 0.69])
        cyl(intake, 0.386, 0.041, dz === 0.33 ? m.steel : m.dark, 0, top, nose - dz, 'z');
      box(intake, 1.1, 0.83, 0.61, m.rubber, 0, top, nose - 1.04, true);
      box(intake, 1.16, 0.053, 0.67, m.dark, 0, top + 0.17, nose - 1.04);
    }
  } else {
    const rear = ctx.rear / b + 0.75,
      rail = Math.max(0.34, x);
    cyl(intake, 0.199, length, m.aluminium, s * rail, y + 0.18, centre, 'z');
    for (const z of zs) {
      cyl(intake, 0.145, 0.23, m.aluminium, s * x, y + 0.08, z);
      cyl(intake, 0.215, 0.085, m.steel, s * rail, y + 0.18, z, 'z');
    }
    pipe(
      intake,
      [
        [s * rail, y + 0.18, end - 0.04],
        [s * rail, y + 0.18, end + 0.28],
        [s * 0.21, y + 0.1, rear],
        [s * 0.12, y - 0.33, rear],
      ],
      0.18,
      m.aluminium,
    );
    if (s > 0) {
      const fuel = part('fuel', 0, new THREE.Vector3(0, b * 1.4, 0));
      fuel.scale.setScalar(b);
      box(fuel, 0.78, 0.56, 0.65, m.iron, 0, y - 0.55, rear, true);
      for (const side of [-1, 1]) cyl(fuel, 0.13, 0.38, m.brass, side * 0.22, y - 0.61, rear - 0.24);
      cyl(intake, 0.338, 0.42, m.dark, 0, y - 1, rear);
      for (const d of [0.82, 0.91, 1, 1.09, 1.18]) cyl(intake, 0.352, 0.032, m.steel, 0, y - d, rear);
    }
  }
  return true;
}

function directIgnition(ctx: Context, g: THREE.Group, bank: ReturnType<typeof bankFrame>) {
  const { cyl, pipe, box, materials: m } = ctx;
  const { deck, zs, centre, length } = bank;
  const y = deck + 1.05,
    span = length - 0.24;
  const red = new THREE.MeshStandardMaterial({ color: '#ad3029', roughness: 0.56, metalness: 0.25 });
  g.userData.role = 'trionic-cassette';
  for (const z of zs) cyl(g, 0.089, 0.119, m.rubber, 0, y - 0.023, z);
  box(g, 0.338, 0.067, span, m.rubber, 0, y + 0.012, centre, true);
  box(g, 0.362, 0.132, span, red, 0, y + 0.081, centre, true);
  for (const side of [-1, 1]) {
    box(g, 0.027, 0.031, span - 0.3, red, side * 0.133, y + 0.151, centre, true);
    for (const z of [centre - span / 2 + 0.1, centre + span / 2 - 0.1])
      cyl(g, 0.033, 0.042, m.steel, side * 0.102, y + 0.156, z, 'y', 6);
  }
  raised(ctx, g, 'DIRECT IGNITION', 0, y + 0.152, centre, 0.17);
  const plug = centre + span / 2;
  box(g, 0.236, 0.14, 0.25, m.dark, 0, y + 0.056, plug + 0.106, true);
  pipe(
    g,
    [
      [0, y + 0.055, plug + 0.21],
      [0, y + 0.04, plug + 0.43],
      [-0.17, y - 0.18, plug + 0.54],
      [-0.37, deck + 0.23, plug + 0.46],
      [-0.42, deck + 0.19, plug + 0.09],
    ],
    0.038,
    m.rubber,
  );
}

function twinCam(config: SimConfig, ctx: Context, g: THREE.Group, bank: ReturnType<typeof bankFrame>) {
  const { cyl, pipe, box, materials: m } = ctx;
  const { deck, zs, end, length, centre } = bank;
  const top = deck + 1.05,
    y = deck + 0.774;
  g.userData.role = 'cam-distributor';
  cyl(g, 0.176, 0.31, m.aluminium, -0.347, y, end + 0.127, 'z');
  cyl(g, 0.248, 0.31, m.rubber, -0.347, y, end + 0.371, 'z');
  cyl(g, 0.255, 0.04, m.steel, -0.347, y, end + 0.257, 'z');
  for (const [i, z] of zs.entries()) {
    const x = (1.5 - i) * 0.052,
      terminal = -0.347 + x * 1.8;
    const h = top + 0.045 + 0.012 * (3 - i);
    cyl(g, 0.078, 0.133, m.dark, 0, top - 0.005, z);
    cyl(g, 0.04, 0.12, m.dark, terminal, y + 0.136, end + 0.569, 'z', 12);
    pipe(
      g,
      [
        [0, top + 0.057, z],
        [x, h, z + 0.149],
        [x, h, (z + end) / 2],
        [x, h, end - 0.06],
        [x - 0.01, h, end + 0.56],
        [terminal, y + 0.23, end + 0.78],
        [terminal, y + 0.136, end + 0.608],
      ],
      0.021,
      m.rubber,
    );
  }
  for (const z of [centre + 0.55, centre + 1.77]) box(g, 0.257, 0.077, 0.094, m.dark, 0, top + 0.085, z, true);
  if (config.intakeType !== 'itb' && config.airCleaner !== 'trumpets') return;
  const open = config.induction === 'na' && !['open_filter', 'airbox'].includes(config.airCleaner ?? 'auto');
  const link = ctx.part('intake', 0, new THREE.Vector3(-1.3, 0.55, 0).multiplyScalar(g.scale.y));
  link.scale.copy(g.scale);
  link.userData.role = 'throttle-linkage';
  const level = deck + (open ? 0.6 : 0.24);
  cyl(link, 0.022, length - 0.59, m.steel, -1.816, level + 0.126, centre, 'z', 10);
  for (const z of zs) {
    cyl(link, 0.05, 0.085, m.steel, -1.786, level, z, 'x', 10);
    box(link, 0.041, 0.158, 0.055, m.brass, -1.816, level + 0.06, z);
  }
}

function coilPacks(ctx: Context, g: THREE.Group, bank: ReturnType<typeof bankFrame>) {
  const { cyl, box, pipe, materials: m } = ctx;
  const { deck, zs, length, centre } = bank,
    top = deck + 0.845;
  g.userData.role = 'ls-coil-bank';
  const wire = new THREE.MeshStandardMaterial({ color: '#87372a', roughness: 0.72 });
  for (const x of [-0.24, 0.24]) box(g, 0.067, 0.088, length - 0.25, m.steel, x, top + 0.043, centre);
  for (const z of zs) {
    box(g, 0.77, 0.052, 0.45, m.aluminium, 0, top + 0.106, z, true);
    box(g, 0.54, 0.271, 0.398, m.rubber, 0, top + 0.228, z, true);
    box(g, 0.186, 0.106, 0.21, m.dark, -0.354, top + 0.236, z, true);
    cyl(g, 0.094, 0.253, m.dark, 0.392, top + 0.247, z, 'x');
    cyl(g, 0.061, 0.21, m.rubber, 0.574, top + 0.247, z, 'x');
    cyl(g, 0.066, 0.36, m.steel, 0.796, deck + 0.212, z - 0.285, 'x', 12);
    cyl(g, 0.083, 0.24, m.dark, 0.981, deck + 0.212, z - 0.285, 'x', 12);
    pipe(
      g,
      [
        [0.661, top + 0.247, z],
        [1.018, top + 0.152, z - 0.195],
        [1.213, top - 0.054, z - 0.285],
        [1.239, deck + 0.346, z - 0.285],
        [1.09, deck + 0.212, z - 0.285],
      ],
      0.04,
      wire,
    );
  }
  cyl(g, 0.043, length - 0.24, m.rubber, -0.443, top + 0.244, centre, 'z', 10);
}

function merlin(ctx: Context, g: THREE.Group, bank: ReturnType<typeof bankFrame>) {
  const { cyl, box, pipe, materials: m } = ctx;
  const { deck, zs, end, length, centre } = bank;
  g.userData.role = 'merlin-dual-ignition';
  const top = deck + 1.05;
  for (const sign of [-1, 1]) {
    box(g, 0.04, 0.051, length - 0.11, m.dark, sign * 0.286, top + 0.018, centre);
    cyl(g, 0.048, length + 0.22, m.steel, sign * 0.68, deck + 0.75, centre + 0.16, 'z', 12);
    pipe(
      g,
      [
        [sign * 0.68, deck + 0.75, end + 0.24],
        [sign * 0.61, deck + 0.74, end + 0.49],
        [sign * 0.23, deck + 0.57, end + 0.52],
        [0, deck + 0.47, end + 0.4],
      ],
      0.049,
      m.dark,
    );
    for (const z of zs) {
      const station = z - 0.29;
      cyl(g, 0.052, 0.214, m.steel, sign * 0.689, deck + 0.194, station, 'x', 10);
      pipe(
        g,
        [
          [sign * 0.769, deck + 0.194, station],
          [sign * 0.835, deck + 0.275, station],
          [sign * 0.827, deck + 0.635, station],
          [sign * 0.68, deck + 0.75, station],
        ],
        0.03,
        m.rubber,
      );
      cyl(g, 0.058, 0.077, m.dark, sign * 0.68, deck + 0.75, station, 'z', 10);
      cyl(g, 0.039, 0.04, m.steel, sign * 0.274, top + 0.052, z, 'y', 6);
    }
  }
  cyl(g, 0.175, 0.32, m.iron, 0, deck + 0.47, end + 0.134, 'z');
  cyl(g, 0.221, 0.167, m.dark, 0, deck + 0.47, end + 0.373, 'z');
}

function reductionCase(ctx: Context, b: number) {
  const { cyl, box, mesh, materials: m } = ctx;
  const nose = ctx.part('block', 0, new THREE.Vector3(0, 0, -b));
  nose.scale.setScalar(b);
  nose.userData.role = 'merlin-reduction-case';
  const z = ctx.front / b;
  cyl(nose, 0.468, 0.51, m.iron, 0, 0, z - 0.635, 'z', 28);
  cyl(nose, 0.093, 0.21, m.steel, 0, 0, z - 0.319, 'z');
  box(nose, 0.935, 1.01, 0.5, m.iron, 0, 0.47, z - 0.631, true);
  cyl(nose, 0.756, 0.51, m.iron, 0, 0.96, z - 0.641, 'z', 36);
  cyl(nose, 0.797, 0.071, m.steel, 0, 0.96, z - 0.896, 'z', 36);
  const cone = mesh(nose, new THREE.CylinderGeometry(0.357, 0.745, 0.388, 36), m.iron, 0, 0.96, z - 1.114);
  cone.rotation.x = -Math.PI / 2;
  cyl(nose, 0.398, 0.079, m.steel, 0, 0.96, z - 1.328, 'z', 28);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    cyl(nose, 0.042, 0.069, m.aluminium, 0.733 * Math.cos(a), 0.96 + 0.733 * Math.sin(a), z - 0.952, 'z', 6);
  }
}

export function buildProfiles(config: SimConfig, plan: AssemblyPlan, ctx: Context) {
  const id = engineProfile(config);
  if (!id) return;
  const b = plan.bore;
  for (let i = 0; i < plan.bankCount; i++) {
    const bank = bankFrame(
      plan,
      plan.cylinders.filter((c) => c.bank === i),
    );
    const g = ctx.part('fuel', bank.angle, new THREE.Vector3(0, b * 2.45, 0));
    g.scale.set(bank.angle < 0 ? -b : b, b, b);
    if (id === 'b234r') directIgnition(ctx, g, bank);
    if (id === '4age') twinCam(config, ctx, g, bank);
    if (id === 'ls3') coilPacks(ctx, g, bank);
    if (id === '4age' || id === 'merlin') {
      const cover = ctx.part('covers', bank.angle, new THREE.Vector3(0, b * 1.9, 0));
      cover.scale.copy(g.scale);
      if (id === '4age') {
        ctx.box(cover, 0.206, 0.058, 2.3, ctx.materials.dark, -0.347, bank.deck + 1.07, bank.centre, true);
        raised(ctx, cover, 'TWIN CAM 20', -0.347, bank.deck + 1.104, bank.centre, 0.155);
      } else {
        const maker = config.gameMeta?.name === 'Rolls-Royce Merlin III' ? 'ROLLS-ROYCE' : 'MERLIN';
        ctx.box(cover, 0.438, 0.063, 4.22, ctx.materials.dark, 0, bank.deck + 1.072, bank.centre, true);
        raised(ctx, cover, maker, 0, bank.deck + 1.108, bank.centre, 0.314);
        merlin(ctx, g, bank);
        if (config.camDrive === 'gear') {
          // Existing idler pins enter this carrier behind the exposed gears.
          const carrier = ctx.part('block', bank.angle, new THREE.Vector3(0, 0, -b));
          carrier.scale.setScalar(b);
          const h = bank.deck + 0.774,
            z = ctx.front / b;
          ctx.box(carrier, 0.63, h, 0.294, ctx.materials.iron, 0, h / 2, z + 0.048, true);
          ctx.cyl(carrier, 0.321, 0.294, ctx.materials.iron, 0, h, z + 0.048, 'z');
          ctx.cyl(
            carrier,
            0.149,
            bank.centre - bank.length / 2 - z + 0.08,
            ctx.materials.iron,
            0,
            h,
            (bank.centre - bank.length / 2 + z) / 2,
            'z',
          );
        }
      }
    }
  }
  if (id === 'merlin') reductionCase(ctx, b);
}

// Small cast markings. Each path uses a 4 by 6 grid, so these remain ordinary
// batched metal surfaces in inspection views, without texture or font loads.
const strokes: Record<string, string> = {
  A: '06103046 1434',
  B: '0600304142330344453606',
  C: '4030100105163645',
  D: '06002041452606',
  E: '40000646 0333',
  G: '41301001051636454323',
  I: '2026 0646 0040',
  L: '000646',
  M: '0600234046',
  N: '06004640',
  O: '103041453616050110',
  R: '06003041423303 2346',
  S: '4030100102133344453606',
  T: '0040 2026',
  W: '0006234640',
  Y: '002340 2326',
  '-': '0343',
  '2': '01103041420646',
  '0': '103041453616050110',
};
function raised(ctx: Context, g: THREE.Group, text: string, x: number, y: number, z: number, height: number) {
  const pitch = height / 6,
    dir = Math.sign(g.scale.x);
  for (const [i, char] of [...text].entries()) {
    if (char === ' ') continue;
    for (const path of strokes[char].split(' ')) {
      for (let k = 0; k < path.length - 2; k += 2) {
        const u = +path[k],
          v = +path[k + 1],
          du = +path[k + 2] - u,
          dv = +path[k + 3] - v;
        const line = ctx.box(
          g,
          pitch * 0.84,
          0.018,
          pitch * (Math.hypot(du, dv) + 0.45),
          ctx.materials.aluminium,
          x + (v + dv / 2 - 3) * pitch,
          y,
          z - dir * ((i - (text.length - 1) / 2) * 6 + u + du / 2 - 2) * pitch,
        );
        line.rotation.y = Math.atan2(dv, -dir * du);
      }
    }
  }
}
