import { silencers } from './carExhaust';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ductMesh, filletDuct } from './engineCharge';
import { rotary, individualThrottles, rotorLayout } from './wankel';
import type { SimConfig } from '../EngineSimulatorV2';

type P = [number, number, number];
type M = T.MeshStandardMaterial;
type Axis = 'x' | 'y' | 'z';
const tau = Math.PI * 2;
import type { PartId } from './engineAssembly';
import type { AssemblyAppearance } from './engineAssemblyScene';

export type RotaryMaterials = Record<
  'aluminium' | 'steel' | 'iron' | 'dark' | 'brass' | 'rubber' | 'exhaustMetal' | 'paint' | 'blue' | 'porcelain' | 'copper',
  M
>;
export type RotaryPart = (id: PartId, offset: P) => T.Group;
export function buildWankel(c: SimConfig, part: RotaryPart, materials: RotaryMaterials, appearance: AssemblyAppearance) {
  const { width, ports, rear, mid } = rotorLayout(c);
  const { rotors } = rotary(c)!;
  const live: ((a: number, rpm: number, spin: number, throttle: number) => void)[] = [];

  function group(parent: T.Object3D, name: string, p: P = [0, 0, 0]) {
    const g = new T.Group();
    g.name = name;
    g.position.set(...p);
    parent.add(g);
    return g;
  }
  const drive = part('covers', [0, 0, -1.75]);
  const spark = part('head', [-1, 0, 0]);
  const intake = part('intake', [0, 1.35, 0]);
  const fuel = part('fuel', [0.65, 0.65, 0]);
  const headers = part('headers', [1, -0.18, 0]);
  const exhaust = part('exhaust', [1, -1, 1.22]);
  const base = part('block', [0, -1.1, 0]);
  const boost = c.induction === 'na' ? null : part('induction', [c.induction === 'turbo' ? 2 : -1.5, 0.36, 0]);
  const shaft = part('crank', [0, 0, 1.85]);
  shaft.userData.flywheel = true;
  const race = c.rotaryId === 'race',
    fd = c.rotaryId === 'fd',
    period = !race && !fd;
  const {
    aluminium: satin,
    steel: bright,
    dark,
    rubber,
    brass: bronze,
    exhaustMetal: hot,
    iron,
    copper: red,
    blue,
    porcelain: ceramic,
    paint: enamel,
  } = materials;
  function mesh(g: T.Object3D, geo: T.BufferGeometry, m: M, p: P) {
    const o = new T.Mesh(geo, m);
    o.position.set(...p);
    g.add(o);
    return o;
  }
  function box(g: T.Object3D, m: M, p: P, w: number, h: number, d: number, r = 0) {
    return mesh(g, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), m, p);
  }
  function cyl(g: T.Object3D, m: M, p: P, r: number, len: number, axis: Axis = 'z', n = 32, tip = r) {
    const o = mesh(g, new T.CylinderGeometry(tip, r, len, n), m, p);
    if (axis === 'z') o.rotation.x = Math.PI / 2;
    if (axis === 'x') o.rotation.z = -Math.PI / 2;
    return o;
  }
  function hoop(g: T.Object3D, m: M, p: P, r: number, t: number, axis: Axis = 'z') {
    const o = mesh(g, new T.TorusGeometry(r, t, 10, 40), m, p);
    if (axis === 'x') o.rotation.y = Math.PI / 2;
    if (axis === 'y') o.rotation.x = Math.PI / 2;
    return o;
  }
  function pipe(g: T.Object3D, m: M, r: number, ...path: P[]) {
    const points = filletDuct(path, r);
    const kind =
      g === headers || g === exhaust
        ? 'exhaust'
        : g === intake
          ? 'cooled'
          : (g === boost || g.parent === boost) && r > 0.12
            ? r > 0.15 && c.intercoolerType !== 'none'
              ? 'cooled'
              : 'hot'
            : null;
    if (kind) (g.userData.flowPaths ??= []).push({ points: g === intake ? points.slice().reverse() : points, swept: true, kind });
    return mesh(g, ductMesh(points, r, 20), m, [0, 0, 0]);
  }
  function studs(g: T.Object3D, x: number, y: number, z: number, r: number, n: number, size = 0.034) {
    for (let i = 0; i < n; i++)
      cyl(g, bright, [x + r * Math.cos((i * tau) / n), y + r * Math.sin((i * tau) / n), z], size, 0.044, 'z', 6);
  }
  function coupling(g: T.Object3D, p: P, r: number, axis: Axis = 'z', m = rubber) {
    cyl(g, m, p, r + 0.012, 0.155, axis);
    for (const s of [-1, 1]) {
      const q: P = [...p];
      q[axis === 'z' ? 2 : axis === 'x' ? 0 : 1] += s * 0.054;
      cyl(g, bright, q, r + 0.019, 0.024, axis);
    }
  }
  // Cast front cover, oil pan with bolted joint, flywheel and accessory drive.
  const cap = (g: T.Object3D, p: P, r: number, m: M) => mesh(g, new T.SphereGeometry(r, 24, 16), m, p);
  const panLength = -rear + 0.14;
  box(base, satin, [0, -1.31, mid], 1.3, 0.16, panLength, 0.06);
  box(base, dark, [0, -1.49, mid], 1.22, 0.31, panLength - 0.08, 0.085);
  for (let i = -3; i <= 3; i++) box(base, satin, [i * 0.145, -1.64, mid], 0.047, 0.048, panLength - 0.35, 0.012);
  for (const s of [-1, 1])
    for (let i = 0; i <= rotors * 2; i++) cyl(base, bright, [0.59 * s, -1.402, 0.1 + (rear * i) / (rotors * 2)], 0.036, 0.07, 'y', 6);
  const fly = group(shaft, 'Flywheel', [0, 0, rear - 0.08]);
  cyl(fly, dark, [0, 0, 0], 1.01, 0.17);
  cyl(fly, satin, [0, 0, -0.09], 0.925, 0.06);
  hoop(fly, bright, [0, 0, -0.12], 0.85, 0.034);
  studs(fly, 0, 0, -0.14, 0.34, 8, 0.059);
  for (let i = 0; i < 56; i++) {
    const a = (tau * i) / 56;
    box(fly, satin, [1.02 * Math.cos(a), 1.02 * Math.sin(a), 0], 0.065, 0.067, 0.12).rotation.z = a;
  }
  fly.userData.moving = true;
  live.push((a) => (fly.rotation.z = a));
  cyl(drive, enamel, [0, 0, 0.09], 0.95, 0.22);
  for (const s of [-1, 1]) {
    cyl(drive, enamel, [0, s * 0.61, 0.09], 0.64, 0.23);
    hoop(drive, dark, [0, s * 0.61, 0.193], 0.58, 0.018);
    studs(drive, 0, s * 0.61, 0.217, 0.553, 10, 0.042);
  }
  if (appearance.cover === 'classic') {
    hoop(drive, bright, [0, 0, 0.211], 0.82, 0.026);
    hoop(drive, bright, [0, 0, 0.211], 0.67, 0.02);
  }
  if (appearance.cover === 'ribbed')
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14;
      box(drive, satin, [0.65 * Math.cos(a), 0.65 * Math.sin(a), 0.218], 0.51, 0.049, 0.06, 0.014).rotation.z = a;
    }
  cyl(drive, dark, [0, 0, 0.265], 0.56, 0.12);
  studs(drive, 0, 0, 0.333, 0.49, 9);
  function pulley(x: number, y: number, r: number, z: number, ratio: number) {
    const g = group(drive, 'Pulley', [x, y, z]);
    cyl(g, dark, [0, 0, 0], r, 0.174);
    cyl(g, satin, [0, 0, 0.087], r * 0.89, 0.02);
    for (let i = -2; i <= 2; i++) hoop(g, bright, [0, 0, i * 0.038], r, 0.011);
    for (let i = 0; i < 6; i++)
      cyl(g, rubber, [0.62 * r * Math.cos((tau * i) / 6), 0.62 * r * Math.sin((tau * i) / 6), 0.101], r * 0.135, 0.012);
    cyl(g, bright, [0, 0, 0.11], r * 0.32, 0.07, 'z', 6);
    g.userData.moving = true;
    live.push((a) => (g.rotation.z = a * ratio));
  }
  // Common external tangents keep both runs seated on unequal pulleys.
  function belt(x: number, y: number, r: number, z: number) {
    const a = Math.atan2(y, x),
      b = Math.acos((0.43 - r) / Math.hypot(x, y));
    for (const t of [a - b, a + b]) {
      const u = new T.Vector2(Math.cos(t), Math.sin(t)),
        start = u.clone().multiplyScalar(0.443),
        end = u
          .clone()
          .multiplyScalar(r + 0.013)
          .add(new T.Vector2(x, y));
      box(drive, rubber, [(start.x + end.x) / 2, (start.y + end.y) / 2, z], start.distanceTo(end), 0.032, 0.081).rotation.z = end
        .sub(start)
        .angle();
    }
  }
  pulley(0, 0, 0.43, 0.424, 1);
  const ax = -1.078,
    ay = 0.65;
  box(drive, dark, [-0.68, 0.49, 0.07], 0.7, 0.38, 0.2, 0.055);
  cyl(drive, dark, [ax, ay, 0], 0.39, 0.62);
  for (const z of [-0.27, 0.23]) {
    cyl(drive, satin, [ax, ay, z], 0.407, 0.13);
    studs(drive, ax, ay, z + 0.071, 0.32, 6);
  }
  for (let i = 0; i < 18; i++) {
    const a = (tau * i) / 18;
    box(drive, satin, [ax + 0.39 * Math.cos(a), ay + 0.39 * Math.sin(a), 0], 0.059, 0.049, 0.45).rotation.z = a;
  }
  pulley(ax, ay, 0.19, 0.424, 0.43 / 0.19);
  belt(ax, ay, 0.19, 0.378);
  cyl(drive, dark, [0.18, 0.77, 0.28], 0.297, 0.24);
  pulley(0.18, 0.77, 0.246, 0.46, 0.43 / 0.246);
  belt(0.18, 0.77, 0.246, 0.471);
  pipe(drive, rubber, 0.097, [0.34, 0.8, 0.283], [0.65, 0.8, 0.283], [0.78, 0.99, 0.283], [0.78, 0.99, -0.25], [0.52, 0.99, -0.25]);
  coupling(drive, [0.78, 0.99, 0.05], 0.097);
  // Plugs, leads and coil pack on the side opposite the ports.
  box(spark, dark, [-1.06, -0.67, mid], 0.28, 0.34, -rear, 0.045);
  ports.forEach((z) => {
    for (const s of race ? [-1, 0, 1] : [-1, 1]) {
      const y = s * 0.23;
      cyl(spark, dark, [-1.082, y, z], 0.113, 0.137, 'x');
      cyl(spark, satin, [-1.14, y, z], 0.091, 0.118, 'x', 6);
      cyl(spark, ceramic, [-1.19, y, z], 0.068, 0.18, 'x');
      cyl(spark, rubber, [-1.32, y, z], 0.084, 0.16, 'x');
      pipe(
        spark,
        period ? rubber : red,
        0.029,
        [-1.37, y, z],
        [-1.53 - s * 0.084, y, z],
        [-1.53 - s * 0.084, -0.68, z + s * 0.125],
        [-1.16, -0.68, z + s * 0.125],
      );
    }
    cyl(spark, bright, [-1.198, -0.76, z], 0.035, 0.035, 'x', 6);
    for (const s of [-1, 1]) {
      box(base, satin, [s * 0.98, 0, z], 0.205, 1.55, width * 0.85, 0.07);
      for (let j = -1; j <= 1; j++) box(base, satin, [s * 1.084, 0, z + j * width * 0.27], 0.06, 1.47, 0.048, 0.018);
    }
  });
  box(drive, satin, [-0.533, -0.811, 0.152], 0.392, 0.418, 0.246, 0.062);
  cyl(drive, satin, [-0.59, -0.87, 0.27], 0.217, 0.22);
  cyl(drive, period ? dark : blue, [-0.59, -0.87, 0.553], 0.206, 0.46);
  hoop(drive, bright, [-0.59, -0.87, 0.37], 0.205, 0.013);
  cyl(drive, bright, [-0.59, -0.87, 0.787], 0.11, 0.016, 'z', 12);
  // Intake and metering. The raised runner ends share the same station
  // positions as the rotor housings, including custom three-rotor stacks.
  const rise = { long: 0.29, medium: 0.14, short: 0 }[c.runnerLength];
  const top = 1.56 + rise;
  const separate = individualThrottles(c);
  const open = separate && c.induction === 'na';
  const feedX = separate ? 0.86 : 0.06;
  const plenumDepth = Math.max(1.28, -rear + 0.14);
  const nose = mid + plenumDepth / 2;
  const radius = 0.14 + (0.037 * (c.porting ?? 0)) / 100;
  function injector(x: number, y: number, z: number, axis: Axis = 'y') {
    const g = group(fuel, 'Injector', [x, y, z]);
    if (axis === 'x') g.rotation.z = -Math.PI / 2;
    cyl(g, dark, [0, 0.07, 0], 0.067, 0.188, 'y');
    cyl(g, bronze, [0, 0.14, 0], 0.077, 0.05, 'y');
    cyl(g, !c.rotaryInjectorCc ? red : c.rotaryInjectorCc >= 1000 ? blue : dark, [0, 0.21, 0], 0.063, 0.11, 'y');
    box(g, rubber, [0.071, 0.113, 0], 0.105, 0.085, 0.095, 0.017);
  }
  function rail(x: number, y: number) {
    cyl(fuel, bright, [x, y, mid], 0.06, -rear + 0.04);
    for (const z of [mid + rear / 2, mid - rear / 2]) cyl(fuel, blue, [x, y, z], 0.082, 0.091, 'z', 6);
  }
  function throat(x: number, y: number, z: number, r: number) {
    const g = group(intake, 'Throttle', [x, y, z]);
    cyl(g, satin, [0, 0, 0], r, 0.23, 'y');
    hoop(g, bright, [0, 0.12, 0], r, 0.017, 'y');
    cyl(g, rubber, [0, 0.119, 0], r * 0.91, 0.008, 'y');
    cyl(g, bronze, [0, 0.145, 0], 0.025, r * 2.55, 'x');
    const blade = cyl(g, bronze, [0, 0.15, 0], r * 0.8, 0.012, 'y');
    blade.userData.moving = true;
    live.push((_a, _rpm, _spin, t) => (blade.rotation.x = t * 1.42));
    if (c.injectionType === 'carb') {
      box(fuel, bronze, [x + r, y, z], 0.207, 0.224, 0.24, 0.036);
      cyl(fuel, bright, [x + r, y + 0.124, z], 0.042, 0.036, 'y', 6);
    }
  }
  ports.forEach((z) => {
    box(intake, dark, [1.098, 0.537, z], 0.098, 0.515, 0.46, 0.054);
    const runner = (offset: number, r: number) => {
      const x = 1.34 + rise * 0.64 + offset;
      pipe(
        intake,
        period ? satin : bright,
        r,
        [0.99, 0.53, z + offset],
        [x, 0.53, z + offset],
        [x, top, z + offset],
        [feedX, top, z + offset],
      );
      coupling(intake, [1.15, 0.53, z + offset], r, 'x', period ? dark : rubber);
    };
    if (c.intakeType === 'dualrunner') {
      runner(-0.117, radius * 0.65);
      runner(0.117, radius * 0.65);
    } else runner(0, radius);
    if (c.intakeType === 'variable') {
      cyl(intake, dark, [1.34 + rise * 0.64, 1.01, z], radius + 0.018, 0.42, 'y');
      for (const h of [0.81, 1.21]) hoop(intake, bronze, [1.34 + rise * 0.64, h, z], radius + 0.016, 0.018, 'y');
    }
    if (c.injectionType === 'port' || c.injectionType === 'dual') {
      injector(1.15, 0.68, z);
      if (c.injectionType === 'port' && c.rotarySecondary) injector(1.34 + rise * 0.64, 1.133, z, 'x');
    }
    if (c.injectionType === 'direct' || c.injectionType === 'dual') injector(-0.684, 1.02, z);
    if (separate) {
      cyl(intake, satin, [feedX, top + 0.048, z], 0.161, 0.26, 'y');
      throat(feedX, top + 0.233, z, 0.176);
      if (c.injectionType === 'tbi') injector(feedX + 0.14, top + 0.262, z, 'x');
      if (open) {
        const g = group(intake, 'Velocity stack', [feedX, top + 0.385, z]);
        mesh(
          g,
          new T.LatheGeometry(
            [
              [0.16, 0],
              [0.16, 0.185],
              [0.185, 0.252],
              [0.248, 0.298],
              [0.25, 0.318],
              [0.224, 0.318],
              [0.173, 0.29],
              [0.136, 0.201],
              [0.136, 0],
            ].map(([x, y]) => new T.Vector2(x, y)),
            40,
          ),
          bright,
          [0, 0, 0],
        );
        hoop(g, bright, [0, 0.315, 0], 0.24, 0.016, 'y');
        cyl(g, dark, [0, 0.02, 0], 0.14, 0.011, 'y');
        if (c.intakeType === 'variable') {
          cyl(intake, bronze, [feedX, top + 0.458, z], 0.133, 0.17, 'y');
          g.userData.moving = true;
          live.push((_a, rpm) => (g.position.y = top + 0.38 + 0.15 * (1 - Math.min(1, rpm / 9000))));
        }
      }
    }
  });
  if (c.injectionType === 'direct' || c.injectionType === 'dual') rail(-0.684, 1.28);
  if (c.injectionType === 'port' || c.injectionType === 'dual') rail(1.15, 0.936);
  if (c.injectionType === 'port' && c.rotarySecondary) rail(1.59 + rise * 0.64, 1.133);
  if (c.injectionType === 'tbi' && separate) rail(feedX + 0.39, top + 0.262);
  const py = top + (separate ? 0.549 : 0.067);
  const carb = c.injectionType === 'carb';
  const inlet: P = [feedX, py, nose + 0.39];
  if (!open) {
    box(intake, carb ? satin : enamel, [feedX, py, mid], 0.89, carb ? 0.39 : 0.566, plenumDepth, 0.157);
    for (let i = -2; i <= 2; i++)
      box(intake, bright, [feedX + i * 0.122, py + (carb ? 0.193 : 0.282), mid], 0.044, 0.044, plenumDepth - 0.26, 0.018);
    for (const x of [-0.39, 0.39])
      for (const z of [nose - 0.24, nose - plenumDepth + 0.24]) cyl(intake, bright, [feedX + x, py + 0.166, z], 0.038, 0.102, 'y', 6);
    for (const s of [-1, 1]) {
      box(intake, dark, [feedX - 0.443, py + s * 0.099, mid], 0.021, 0.022, plenumDepth * 0.75, 0.009);
    }
    if (carb && !separate && c.induction === 'na') {
      throat(feedX, py + 0.291, mid, 0.205);
      const y = py + 0.54;
      cyl(intake, dark, [feedX, y, mid], 0.602, 0.225, 'y');
      for (let j = -2; j <= 2; j++) hoop(intake, satin, [feedX, y + j * 0.04, mid], 0.602, 0.009, 'y');
      for (const s of [-1, 1]) cyl(intake, enamel, [feedX, y + s * 0.125, mid], 0.64, 0.061, 'y');
      hoop(intake, bright, [feedX, y + 0.154, mid], 0.529, 0.016, 'y');
      cyl(intake, bright, [feedX, y + 0.167, mid], 0.082, 0.066, 'y', 6);
    } else {
      cyl(intake, satin, [feedX, py, nose + 0.126], 0.233, 0.37);
      coupling(intake, [feedX, py, nose + 0.31], 0.195);
      if (!separate) {
        cyl(intake, bronze, [feedX, py, nose + 0.15], 0.058, 0.602, 'x');
        box(carb ? fuel : intake, carb ? bronze : dark, [feedX - 0.275, py, nose + 0.147], 0.153, 0.22, 0.2, 0.03);
        if (c.injectionType === 'tbi') injector(feedX, py + 0.201, nose + 0.14);
      }
      if (c.induction === 'na') {
        cyl(intake, red, [feedX, py, nose + 0.62], 0.293, 0.48, 'z', 40, 0.216);
        for (let j = 0; j <= 8; j++) hoop(intake, dark, [feedX, py, nose + 0.397 + j * 0.057], 0.29 - j * 0.009, 0.012);
        cyl(intake, dark, [feedX, py, nose + 0.861], 0.233, 0.046);
      }
    }
  }
  // Bring primaries to the turbine inlets or to a naturally aspirated collector.
  const turbo = c.induction === 'turbo',
    count = turbo ? (c.turboCount ?? 1) : 1;
  const cast = c.headerType === 'cast',
    short = c.headerType === 'shorty';
  const metal = cast ? iron : hot;
  const bore = { restrictive: 0.12, street: 0.147, performance: 0.167, race: 0.185 }[c.exhaustType];
  const reach = cast ? 1.43 : short ? 1.595 : 1.86;
  const tx = reach + 0.28;
  const dz = Math.max(0.61, (ports[0] - mid) * 0.71);
  const stations = count === 2 ? [mid + dz, mid - dz] : [mid];
  const tubular = !turbo && !short && !cast && rotors > 1;
  const collector: P = tubular ? [reach + 0.04, -1.181, rear - 0.042] : [reach + 0.12, -0.94, mid];
  const split = !turbo && c.headerType === 'fourtwoone' && rotors === 4;
  const joins: P[] = split
    ? [
        [reach, -0.85, (ports[0] + ports[1]) / 2],
        [reach, -0.85, (ports[2] + ports[3]) / 2],
      ]
    : [collector];
  const bank = (j: number) => (j < rotors / 2 ? 0 : 1);
  ports.forEach((z, j) => {
    const end: P = turbo && rotors > 1 ? [tx, -0.695, stations[count === 1 ? 0 : bank(j)]] : joins[split ? bank(j) : 0];
    const x = reach + (c.headerType === 'unequal' && j % 2 ? 0.345 : 0);
    box(headers, metal, [1.054, -0.531, z], 0.14, 0.515, 0.457, 0.05);
    for (const s of [-1, 1]) cyl(headers, bright, [1.139, -0.531 + s * 0.19, z], 0.038, 0.058, 'x', 6);
    if (tubular && !split) {
      // Fan into a four-way bundle, keeping each primary distinct to the merge.
      const lane = rotors === 2 ? j : j % 2,
        height = j < 2 ? 0 : 1;
      const u = collector[0] + (lane - 0.5) * bore * 2.15,
        v = collector[1] + (height - 0.5) * bore * 2.15;
      pipe(headers, metal, bore, [1, -0.53, z], [x + (lane - 0.5) * 0.438, -0.53, z], [u, v, z], [u, v, rear + 0.028], collector);
    } else pipe(headers, metal, bore, [1, -0.53, z], [x, -0.53, z], [x, end[1], z], end);
    if (!cast) hoop(headers, bright, [1.185, -0.53, z], bore, 0.016, 'x');
  });
  if (split)
    joins.forEach((p, i) => {
      cap(headers, p, bore * 1.21, hot);
      pipe(
        headers,
        hot,
        bore * 1.24,
        p,
        [reach + (i - 0.5) * 0.49, -1.148, p[2]],
        [reach + (i - 0.5) * 0.49, -1.148, rear + 0.035],
        collector,
      );
    });
  const tailX = turbo ? tx : collector[0],
    tailY = turbo ? -1.26 : collector[1];
  const fitted = silencers(c);
  const scale = Math.cbrt(fitted.litres / 10);
  const length = 0.84 * scale;
  const spacing = length + 0.33;
  const first = rear - (tubular ? 0.49 : 0.17) - length / 2;
  const exit = fitted.count ? first - spacing * (fitted.count - 1) - length / 2 - 0.4 : rear - 0.83;
  const pipeR = bore * 1.295;
  const merge: P = [tailX, tailY, turbo ? mid : collector[2]];
  cap(exhaust, merge, pipeR, hot);
  pipe(exhaust, hot, pipeR, merge, [tailX, tailY, exit]);
  if (tubular) cyl(exhaust, hot, [tailX, tailY, merge[2] - 0.071], pipeR, 0.362, 'z', 32, bore * 2.37);
  hoop(exhaust, bright, [tailX, tailY, merge[2] - (tubular ? 0.262 : 0.195)], pipeR, 0.018);
  for (let stage = 0; stage < fitted.count; stage++) {
    const z = first - stage * spacing;
    const r = Math.max(pipeR + 0.058, 0.33 * scale);
    cyl(exhaust, satin, [tailX, tailY, z], r, length);
    for (const sign of [-1, 1]) {
      hoop(exhaust, bright, [tailX, tailY, z + sign * length * 0.425], r, 0.024);
      cyl(exhaust, satin, [tailX, tailY, z + sign * (length / 2 + 0.043)], sign === 1 ? r : pipeR, 0.102, 'z', 32, sign === 1 ? pipeR : r);
    }
  }
  hoop(exhaust, bright, [tailX, tailY, exit], pipeR, 0.021);
  cyl(exhaust, rubber, [tailX, tailY, exit + 0.04], pipeR * 0.935, 0.018);
  if (boost) {
    function compressor(p: P, r: number, axis: Axis) {
      const g = group(boost!, 'Compressor', p);
      if (axis === 'x') g.rotation.y = Math.PI / 2;
      hoop(g, satin, [0, 0, 0], r * 0.682, r * 0.339);
      cyl(g, dark, [0, 0, 0], r * 0.61, 0.314);
      cyl(g, rubber, [0, 0, 0.157], r * 0.52, 0.034);
      hoop(g, bright, [0, 0, 0.2], r * 0.474, 0.032);
      const wheel = group(g, 'Impeller', [0, 0, 0.19]);
      for (let i = 0; i < 11; i++) {
        const blade = group(wheel, 'Blade');
        blade.rotation.z = (tau * i) / 11;
        box(blade, bright, [r * 0.224, 0, 0], r * 0.394, 0.022, 0.094, 0.008).rotation.x = 0.62;
      }
      cyl(wheel, bronze, [0, 0, 0.03], 0.051, 0.11, 'z', 6);
      wheel.userData.moving = true;
      live.push((a, _rpm, spin) => (wheel.rotation.z = turbo ? spin : a * 5 * c.superchargerDriveRatio));
    }
    let source: P = [0, 0, 0];
    if (turbo) {
      const r = { small: 0.377, medium: 0.435, large: 0.504 }[c.turboFamily];
      const tr = r * { small: 0.77, medium: 0.86, large: 0.938 }[c.turbineAR];
      const ox = tx + 0.51;
      stations.forEach((z) => {
        const g = group(boost, 'Turbo');
        if (rotors === 1) {
          cap(headers, collector, bore, metal);
          pipe(headers, metal, bore, collector, [tx, -0.94, z], [tx, -0.69, z]);
        }
        cap(headers, [tx, -0.695, z], bore * 1.065, metal);
        pipe(headers, metal, bore * 1.07, [tx, -0.695, z], [tx, -0.202, z]);
        box(headers, iron, [tx, -0.382, z], 0.36, 0.084, 0.373, 0.029);
        hoop(g, iron, [tx, 0, z], tr * 0.64, tr * 0.39, 'x');
        cyl(g, iron, [tx, 0, z], tr * 0.62, 0.33, 'x');
        cyl(g, dark, [tx + 0.285, 0, z], 0.155, 0.297, 'x');
        hoop(g, bronze, [tx + 0.19, 0, z], 0.162, 0.024, 'x');
        compressor([ox, 0, z], r, 'x');
        // Narrow oil return to the side of the sump.
        const drainZ = Math.min(-0.08, Math.max(rear + 0.08, z));
        pipe(g, dark, 0.043, [tx + 0.243, 0, z], [tx + 0.243, -1.54, z], [0.85, -1.54, drainZ], [0.562, -1.54, drainZ]);
        pipe(
          exhaust,
          hot,
          bore * 1.075,
          [tx - 0.131, 0, z],
          [tx - 0.401, 0, z],
          [tx - 0.401, 0, z + 0.292],
          [tx - 0.401, -1.26, z + 0.292],
          [tx, -1.26, z + 0.292],
          [tx, -1.26, mid],
        );
        cyl(g, bright, [ox, 0.235, z + 0.34], 0.104, 0.263, 'x');
        pipe(g, bronze, 0.021, [ox, 0.235, z + 0.34], [tx, 0.235, z + 0.34], [tx, 0.18, z + 0.18]);
        if (c.turboArchitecture === 'twinscroll') hoop(g, satin, [tx, 0, z], tr, 0.016, 'x');
        pipe(g, bright, 0.132, [ox, 0.193, z], [ox, 0.71, z], [ox, 0.71, mid]);
        coupling(g, [ox, 0.492, z], 0.132, 'y', blue);
      });
      source = [ox, 0.71, mid];
      cap(boost, source, 0.145, bright);
      if (c.chargeReleaseMode !== 'none') {
        cyl(boost, dark, [ox + 0.145, 0.71, mid], 0.084, 0.351, 'x');
        cyl(boost, c.chargeReleaseMode === 'dump' ? red : blue, [ox + 0.318, 0.71, mid], 0.123, 0.119, 'x');
        if (c.chargeReleaseMode === 'recirc')
          pipe(
            boost,
            rubber,
            0.062,
            [ox + 0.361, 0.71, mid],
            [ox + 0.406, 0.71, stations[0]],
            [ox + 0.406, 0.266, stations[0]],
            [ox + 0.102, 0.266, stations[0]],
          );
      }
    } else if (c.induction === 'supercharger') {
      const sx = -1.85,
        sy = 0.78,
        ratio = c.superchargerDriveRatio;
      box(boost, dark, [-1.344, 0.99, -0.265], 1.375, 0.123, 0.291, 0.041);
      cyl(boost, satin, [sx, sy, 0.18], 0.114, 0.865);
      pulley(sx, sy, 0.43 / ratio, 0.618, ratio);
      pulley(0, 0, 0.43, 0.618, 1);
      belt(sx, sy, 0.43 / ratio, 0.618);
      if (c.blowerType === 'centrifugal') {
        compressor([sx, sy, -0.29], 0.483, 'z');
        source = [sx, sy + 0.334, -0.29];
      } else {
        const depth = c.blowerType === 'roots' ? 1.226 : 1.585;
        for (const s of [-1, 1]) {
          cyl(boost, satin, [sx + s * 0.189, sy, -depth / 2], 0.316, depth);
          hoop(boost, dark, [sx + s * 0.189, sy, 0], 0.284, 0.023);
          studs(boost, sx + s * 0.189, sy, 0.025, 0.23, 8);
        }
        for (let j = 1; j <= 9; j++) box(boost, satin, [sx, sy, (-j * depth) / 10], 1.015, 0.588, 0.058, 0.027);
        box(boost, dark, [sx, sy + 0.302, -depth / 2], 0.5, 0.153, 0.479, 0.039);
        source = [sx, sy + 0.344, -depth / 2];
        cyl(boost, dark, [sx, sy, -depth], 0.248, 0.167);
      }
    }
    {
      const sign = turbo ? 1 : -1;
      const front = c.intercoolerType === 'small_fmic' || c.intercoolerType === 'large_fmic';
      const fz = front ? 1.374 : source[2];
      let outlet = source;
      if (c.intercoolerType !== 'none') {
        const cooler = part('intercooler', [0, 0, -1.5]);
        const water = c.intercoolerType === 'water_air';
        const w = (front ? (c.intercoolerType === 'large_fmic' ? 2.16 : 1.57) : 0.746) * (0.79 + 0.37 * c.icCoreSize);
        const h = (front ? 0.825 : 0.514) * (0.76 + 0.42 * c.icCoreSize);
        const x = front ? sign * 0.45 : source[0],
          y = front ? -0.82 : source[1] + 0.634;
        box(cooler, dark, [x, y, fz], w, h, 0.28, 0.032);
        for (let i = 0; i <= 17; i++) box(cooler, satin, [x, y - h / 2 + (h * i) / 17, fz], w, 0.013, 0.306);
        for (const s of [-1, 1]) {
          box(cooler, water ? blue : bright, [x + (s * w) / 2, y, fz], 0.179, h + 0.046, 0.345, 0.057);
          box(cooler, satin, [x, y + (s * h) / 2, fz], w, 0.043, 0.353, 0.01);
        }
        const entry: P = [x + (sign * w) / 2, y, fz];
        outlet = [x - (sign * w) / 2, y, fz];
        cooler.userData.flowPaths = [{ points: [entry, outlet], kind: 'cooler', swept: true }];
        if (front) pipe(boost, bright, 0.131, source, [source[0], source[1], fz], [source[0], y, fz], entry);
        else pipe(boost, bright, 0.131, source, [entry[0], source[1], fz], entry);
      }
      const z = inlet[2] + 0.39;
      const routeX = front ? -sign * 1.615 : outlet[0];
      pipe(boost, bright, 0.159, outlet, [routeX, outlet[1], fz], [routeX, py, fz], [routeX, py, z], [feedX, py, z], inlet);
      if (Math.abs(routeX - feedX) > 0.886) coupling(boost, [feedX + Math.sign(routeX - feedX) * 0.446, py, z], 0.159, 'x', dark);
      if (front) coupling(boost, [routeX, 0.49, fz], 0.159, 'y', blue);
    }
  }
  return {
    update: (angle: number, rpm: number, spin: number, throttle: number) => live.forEach((fn) => fn(angle, rpm, spin, throttle)),
  };
}
