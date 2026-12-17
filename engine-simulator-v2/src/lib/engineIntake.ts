import * as THREE from 'three';
import { turned } from './engineBottomEnd';
import { buildProfileIntake, engineProfile, profilePlenum } from './engineProfiles';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, Cylinder } from './engineAssembly';
import type { Plumbing } from './enginePlumbing';

type Point = [number, number, number];

function arrangement(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[]) {
  const { bore: b, deck, bankCount, flat } = plan;
  const angle = Math.abs(cylinders[0].angle);
  const individual = config.intakeType === 'itb' || config.airCleaner === 'trumpets';
  const open = individual && config.induction === 'na' && !['airbox', 'open_filter'].includes(config.airCleaner ?? 'auto');
  const centreFeed = config.injectionType === 'carb' || config.injectionType === 'tbi';
  const blower = config.induction === 'supercharger' && config.blowerType !== 'centrifugal' && bankCount < 3;
  const shared = bankCount === 2 && !open && !profilePlenum(config);
  const narrow = shared && angle < 0.58;
  // The intake coordinate system is the cylinder bank for sidedraught and open
  // stacks. Two banks share a single casting in the unrotated crank frame.
  const x = shared ? 0 : bankCount === 3 ? -1.22 * b : blower ? -1.65 * b : -1.6 * b;
  const y = shared ? (flat ? b * (blower ? 1.61 : 1.58) : deck + (blower ? 0.45 : 0.48) * b) : deck + b * (blower ? 0.45 : 0.58);
  const z0 = shared ? -plan.length * 0.5 + 0.16 * b : cylinders[0].z - 0.41 * b;
  const z1 = shared ? -z0 : cylinders[cylinders.length - 1].z + 0.41 * b;
  const width = b * (shared ? (narrow ? 0.365 : flat ? 0.59 : 0.55) : bankCount === 3 ? 0.25 : 0.395);
  const height = b * (blower ? 0.27 : shared ? 0.345 : 0.37);
  const flange: Point = blower ? [x, y + 0.32 * b, 0] : [x, y, z0 - 0.51 * b];
  const aft =
    config.applicationType === 'plane' &&
    config.induction === 'supercharger' &&
    config.blowerType === 'centrifugal' &&
    config.intercoolerType === 'none' &&
    bankCount < 3;
  return { angle, aft, individual, open, centreFeed, blower, shared, narrow, x, y, z0, z1, width, height, flange };
}
type Arrangement = ReturnType<typeof arrangement>;

// Convert the common flange back to the bank's local coordinates. The caller
// transforms the result to world space once, together with the exhaust ports.
export function intakeEndpoint(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[]): Point {
  const { shared, angle, flange, aft } = arrangement(config, plan, cylinders);
  if (aft) flange[2] *= -1;
  return shared ? [-Math.sin(angle) * flange[1], Math.cos(angle) * flange[1], flange[2]] : flange;
}

// Closed cast air chest. Blend an oval nose into a rounded rectangular centre
// section, reducing the area gently as the single-ended manifold loses flow.
function plenumBody(pack: Arrangement, b: number, parallel: boolean) {
  const { z0, z1, width, height } = pack;
  const count = 20;
  const taper = parallel ? 1 : 0.85;
  const rings = [
    [z0, 0.72, 0.78],
    [z0 + 0.048 * b, 0.86, 0.89],
    [z0 + 0.16 * b, 1, 1],
    [z1 - 0.16 * b, taper, taper],
    [z1 - 0.055 * b, 0.89 * taper, 0.88 * taper],
    [z1, 0.72 * taper, 0.71 * taper],
  ];
  const vertices: number[] = [],
    faces: number[] = [];
  const radius = (p: number) => Math.sign(p) * Math.abs(p) ** 0.72;
  for (const [i, [z, sx, sy]] of rings.entries()) {
    for (let j = 0; j < count; j++) {
      const a = (2 * Math.PI * j) / count;
      vertices.push(width * sx * radius(Math.cos(a)), height * sy * radius(Math.sin(a)), z);
      if (i) {
        const v = i * count + j,
          w = i * count + ((j + 1) % count);
        faces.push(v - count, w - count, v, w - count, w, v);
      }
    }
  }
  const last = (rings.length - 1) * count;
  for (let j = 1; j < count - 1; j++) faces.push(0, j + 1, j, last, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

// Two tangent bends connect the horizontal head port and the vertical entry
// into a side plenum. A longer runner adds a central straight drop once the
// first elbow reaches 90°. Keep bend radius greater than the casting radius.
function sideRunner(b: number, inlet: Point, end: Point, drop: number): Point[] {
  const [x, y, z] = inlet,
    target = end[0];
  const span = -target - 0.742 * b;
  const r = Math.max(0.21 * b, Math.min(0.289 * b, span / 3));
  const max = Math.asin(Math.min(1, Math.max(0, (span / r - 1) * 0.5)));
  const a = Math.min(max, Math.acos(Math.max(0, 1 - drop / (2 * r))));
  const extra = a > Math.PI * 0.5 - 0.0001 ? Math.max(0, drop - 2 * r) : 0;
  const begin = target + r * (1 + 2 * Math.sin(a));
  const path: Point[] = [
    [x, y, z],
    [begin, y, z],
  ];
  for (let i = 1; i <= 4; i++) {
    const t = (i * a) / 4;
    path.push([begin - r * Math.sin(t), y - r * (1 - Math.cos(t)), z]);
  }
  const low = y - 2 * r * (1 - Math.cos(a)) - extra;
  if (extra > 0.005 * b) path.push([target + r * (1 + Math.sin(a)), low + r * (1 - Math.cos(a)), z]);
  for (let i = 1; i <= 7; i++) {
    const t = a - ((a + Math.PI / 2) * i) / 7;
    path.push([target + r * (1 + Math.sin(t)), low + r * (1 - Math.cos(t)), z]);
  }
  if (end[1] - low - r > 0.01 * b) path.push(end);
  return path;
}

function buildChest(config: SimConfig, plan: AssemblyPlan, ctx: Plumbing, p: Arrangement) {
  const { intake, fuel, box, cyl, mesh, materials: m } = ctx;
  const { bore: b } = plan;
  const { x, y, z0, z1, width, height, centreFeed, blower, individual, flange, shared } = p;
  const z = (z0 + z1) * 0.5,
    length = z1 - z0;
  const carb = config.injectionType === 'carb';
  const topMixer = centreFeed && config.induction === 'na' && !individual;
  const saab = engineProfile(config) === 'b234r';
  const material = shared && !centreFeed && config.applicationType === 'car' ? m.dark : m.aluminium;
  intake.userData.plenum = { flange, shared, blower };
  if (!topMixer) intake.userData.chargePort = flange;
  const chest = mesh(intake, plenumBody(p, b, topMixer || blower || saab), material, x, y, 0);
  chest.name = shared ? 'Common valley plenum' : 'Side intake plenum';
  // Saab B234 family two-piece inlet, split along the housing joint.
  if (saab || blower) {
    box(intake, width * 2.065, b * 0.049, length - 0.07 * b, material, x, y - 0.073 * b, z);
    box(intake, width * 2.04, b * 0.018, length - 0.085 * b, m.iron, x, y - 0.096 * b, z);
    for (const c of plan.cylinders)
      for (const side of [-1, 1]) cyl(intake, b * 0.035, b * 0.043, m.steel, x + side * width, y - 0.036 * b, c.z, 'y', 6);
  }
  if (blower) {
    box(
      intake,
      Math.min(width * 1.8, b * 0.74),
      0.16 * b,
      Math.min(length * 0.91, plan.length * 0.64),
      material,
      x,
      flange[1] - 0.08 * b,
      z,
    );
    return;
  }
  if (topMixer) {
    const top = y + height;
    box(intake, b * 0.65, b * 0.145, Math.min(length, b * 0.88), m.aluminium, x, top - b * 0.051, z);
    box(fuel, b * 0.56, b * 0.32, b * 0.57, carb ? m.brass : m.steel, x, top + 0.17 * b, z, true);
    for (const side of [-1, 1]) {
      const r = (carb && side < 0 && config.carbSecondary !== 'synchronous' ? 0.094 : 0.127) * b;
      cyl(fuel, r, b * 0.174, m.aluminium, x, top + 0.369 * b, z + side * 0.142 * b, 'y', 14);
      box(fuel, 0.19 * b, 0.215 * b, 0.43 * b, carb ? m.aluminium : m.dark, x + side * 0.337 * b, top + 0.172 * b, z);
    }
    const filterR = config.airCleaner === 'airbox' ? 0.803 * b : 0.51 * b;
    cyl(intake, filterR, b * 0.23, m.dark, x, top + b * 0.535, z, 'y', 24);
    for (const side of [-1, 1])
      cyl(intake, filterR + 0.022 * b, b * 0.037, m.aluminium, x, top + b * (0.535 + side * 0.116), z, 'y', 24);
    cyl(intake, 0.044 * b, 0.052 * b, m.steel, x, top + 0.688 * b, z, 'y', 6);
    return;
  }
  // The common throttle terminates exactly at the removable duct flange.
  // A sealed ITB air chest has a plain hose adaptor at the same location.
  const r = b * (p.narrow ? 0.235 : shared ? 0.318 : 0.25);
  const body = centreFeed && !individual ? fuel : intake;
  cyl(intake, r * 1.13, b * 0.107, m.aluminium, x, y, z0 - 0.026 * b, 'z', 20);
  cyl(body, r, b * 0.245, carb && !individual ? m.brass : m.aluminium, x, y, z0 - b * 0.187, 'z', 22);
  // A rolled hose bead and annular bore keep the mouth open in isolation.
  const neck = b * (config.induction === 'na' ? 0.207 : plan.bankCount === 3 ? 0.176 : 0.223);
  mesh(
    intake,
    turned(
      [
        [neck - 0.03 * b, 0.226 * b],
        [neck - 0.03 * b, 0],
        [neck, 0],
        [neck, 0.031 * b],
        [neck + 0.014 * b, 0.041 * b],
        [neck + 0.014 * b, 0.055 * b],
        [neck, 0.065 * b],
        [neck, 0.226 * b],
      ],
      20,
    ),
    m.steel,
    x,
    y,
    flange[2],
  );
  cyl(intake, neck - 0.027 * b, 0.012 * b, m.rubber, x, y, flange[2] + 0.19 * b, 'z', 16);
  if (!individual) {
    const actor = shared ? 1 : -1;
    const hub = x + actor * (r + 0.063 * b);
    cyl(body, 0.083 * b, 2 * r + 0.14 * b, m.steel, x, y, z0 - 0.184 * b, 'x', 12);
    cyl(body, 0.147 * b, 0.092 * b, m.dark, hub, y, z0 - 0.184 * b, 'x', 16);
    cyl(body, 0.049 * b, 0.11 * b, m.brass, hub, y, z0 - 0.184 * b, 'x', 8);
    box(body, 0.165 * b, 0.235 * b, 0.245 * b, m.iron, hub, y + 0.112 * b, z0 - 0.17 * b, true);
    if (centreFeed) box(fuel, 0.32 * b, 0.17 * b, 0.16 * b, m.dark, x, y + r, z0 - 0.181 * b);
  }
  if (config.induction !== 'na') return;
  // Bellows and band clamps bridge the service gap to the filter neck.
  const end = flange[2];
  cyl(intake, 0.207 * b, 0.42 * b, m.rubber, x, y, end - 0.204 * b, 'z', 18);
  for (let i = 0; i < 6; i++)
    cyl(intake, 0.226 * b, 0.028 * b, i === 0 || i === 5 ? m.steel : m.dark, x, y, end - (0.032 + 0.068 * i) * b, 'z', 16);
  if (config.airCleaner === 'airbox' || (config.airCleaner !== 'open_filter' && config.applicationType === 'car')) {
    box(intake, 0.87 * b, 0.67 * b, 0.528 * b, m.rubber, x, y, end - 0.66 * b, true);
    box(intake, 0.916 * b, 0.053 * b, 0.56 * b, m.dark, x, y + 0.127 * b, end - 0.66 * b);
    cyl(intake, 0.153 * b, 0.12 * b, m.dark, x, y, end - 0.96 * b, 'z', 14);
  } else {
    cyl(intake, 0.285 * b, 0.411 * b, m.dark, x, y, end - 0.61 * b, 'z', 20);
    for (let i = 0; i <= 6; i++)
      cyl(intake, 0.295 * b, 0.027 * b, i === 0 || i === 6 ? m.aluminium : m.iron, x, y, end - (0.41 + 0.066 * i) * b, 'z', 16);
  }
}

export function buildIntake(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[], ctx: Plumbing) {
  const { intake, fuel, mesh, box, pipe, cyl, ring, materials: m } = ctx;
  const { bore: b, deck } = plan;
  const p = arrangement(config, plan, cylinders);
  const { angle, open, individual, shared, centreFeed } = p;
  const side = Math.sign(cylinders[0].angle);
  const cA = Math.cos(angle),
    sA = Math.sin(angle);
  const centre = (cylinders[0].z + cylinders[cylinders.length - 1].z) / 2;
  const length = plan.pitch * (cylinders.length - 1) + b * 1.08;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  if (hotBulb) {
    for (const c of cylinders) {
      cyl(intake, b * 0.16, b * 0.36, m.iron, -b * 0.91, b * 0.15, c.z, 'x');
      cyl(intake, b * 0.125, b * 0.015, m.dark, -b * 1.09, b * 0.15, c.z, 'x');
    }
    return;
  }
  const portInjection = config.injectionType === 'port' || config.injectionType === 'dual';
  const directInjection = !config.dieselId && (config.injectionType === 'direct' || config.injectionType === 'dual');
  const baseY = config.engineCycle === 'two' ? plan.rod - plan.radius + plan.pistonHeight / 2 + b * 0.15 : deck + b * 0.17;
  const reach = Math.max(1.08 * b, Math.min(1.6 * b, (deck + b * 0.6) * Math.tan(angle) - b * 0.55));
  const profile = !open && buildProfileIntake(config, plan, cylinders, ctx, -reach, deck + 0.37 * b);
  if (!profile && !open) {
    if (p.aft) {
      // A rear centrifugal stage feeds the aft end of the symmetrical
      // runner array. Turn only the throttle chest and its metering body.
      if (!shared || side > 0) {
        const chest = ctx.part('intake', 0, new THREE.Vector3(0, b, 0));
        const metering = ctx.part('fuel', 0, new THREE.Vector3(0, b, 0));
        chest.scale.z = metering.scale.z = -1;
        buildChest(config, plan, { ...ctx, intake: chest, fuel: metering }, p);
      }
    } else if (!shared) buildChest(config, plan, ctx, p);
    else if (side > 0) {
      const chest = ctx.part('intake', 0, new THREE.Vector3(0, b * 1.23, 0));
      const metering = centreFeed ? ctx.part('fuel', 0, new THREE.Vector3(0, b * 1.23, 0)) : fuel;
      buildChest(config, plan, { ...ctx, intake: chest, fuel: metering }, p);
    }
  }
  const ohv = config.valvetrainLayout === 'ohv';
  const railX = -b * (ohv ? 0.951 : 0.858);
  const run = b * (config.runnerLength === 'long' ? 0.6 : config.runnerLength === 'short' ? 0.113 : 0.337);
  const radius = b * (p.narrow ? 0.138 : individual ? 0.156 : 0.168);
  const saab = engineProfile(config) === 'b234r';
  const drop = run + (saab ? 0.385 * b : 0);
  // The flange is common to all cylinders in this bank. Keep division between
  // the runners clear, even on the long-stroke and short two-stroke models.
  box(intake, b * 0.082, b * 0.407, length - 0.335 * b, m.aluminium, -b * 0.7, baseY, centre);
  if (portInjection) cyl(fuel, b * 0.054, length * 0.94, m.steel, railX, deck + b * 0.565, centre, 'z', 12);
  if (directInjection) cyl(fuel, b * 0.044, length * 0.94, m.steel, railX, deck + b * 0.758, centre, 'z', 14);
  for (const c of cylinders) {
    const z = c.z;
    const inlet: Point = [-0.606 * b, baseY, z],
      foot: Point = [-0.86 * b, baseY, z];
    let end: Point, path: Point[];
    if (shared) {
      // Transform the near wall of the common plenum back into the bank.
      // The approach follows the inward port axis then curves to a side entry.
      const local = (x: number, y: number): Point => [x * cA - y * sA, x * sA + y * cA, z];
      const outerX = baseY * sA + foot[0] * cA,
        outerY = baseY * cA - foot[0] * sA;
      const gap = Math.max(0, outerX - p.width);
      const arch = Math.min(gap * 0.41, run * 0.76);
      const enterY = p.y - (p.narrow ? 0.016 : 0.087) * b;
      end = local(p.width * 0.67, enterY);
      path = [inlet, foot, local(p.width + gap * 0.61, outerY + arch + 0.087 * b), local(p.width + gap * 0.25, enterY + arch), end];
    } else {
      const x = profile ? -reach : open && plan.bankCount === 2 && !plan.flat ? -Math.min(1.6 * b, reach) : p.x;
      const y = open ? deck + 0.6 * b : profile ? deck + 0.37 * b : p.y - p.height * 0.58;
      end = [x, y, z];
      path = sideRunner(b, inlet, end, drop);
    }
    const curve = new THREE.CatmullRomCurve3(path.map((point) => new THREE.Vector3(...point)));
    mesh(intake, new THREE.TubeGeometry(curve, shared ? 19 : 25, radius, 12), m.aluminium);
    (intake.userData.runners ??= []).push({ cylinder: c.index, head: inlet, entry: end, arcLength: curve.getLength() });
    cyl(intake, radius * 1.135, 0.125 * b, m.aluminium, -0.784 * b, baseY, z, 'x', 14);
    for (const s of [-1, 1]) cyl(intake, 0.04 * b, 0.056 * b, m.steel, -0.764 * b, baseY + s * 0.122 * b, z + s * 0.267 * b, 'x', 6);
    if (!shared && !open && !profile) {
      cyl(intake, radius * 1.142, 0.16 * b, m.aluminium, end[0], p.y - 0.36 * b, z, 'y', 14);
      if (saab) cyl(intake, radius * 1.24, 0.05 * b, m.steel, end[0], p.y - 0.405 * b, z, 'y', 14);
    }
    if (saab && !open) {
      for (const sign of [-1, 1]) {
        const boltZ = z + sign * b * 0.207;
        box(intake, b * 0.14, b * 0.284, b * 0.081, m.aluminium, end[0], p.y - 0.469 * b, boltZ);
        cyl(intake, b * 0.039, b * 0.059, m.steel, end[0], p.y - 0.621 * b, boltZ, 'y', 6);
      }
    }
    if (config.intakeType === 'variable' || config.intakeType === 'dualrunner') {
      const offset = b * (config.intakeType === 'variable' ? 0.275 : 0.329);
      const [u, v] = path[Math.floor(path.length / 2)];
      const yy = Math.max(v, baseY) + 0.081 * b;
      pipe(intake, [foot, [u, yy, z + offset], [end[0], end[1], z + offset * 0.55]], b * 0.093, m.aluminium);
      if (config.intakeType === 'variable') cyl(intake, b * 0.049, b * 0.245, m.brass, u, yy, z + offset, 'x', 10);
    }
    if (individual) {
      if (shared) {
        cyl(intake, radius * 1.1, 0.173 * b, m.steel, -0.884 * b, baseY, z, 'x', 16);
        cyl(intake, b * 0.026, b * 0.42, m.brass, -0.884 * b, baseY, z, 'z', 10);
      } else {
        const y = open ? end[1] : p.y - 0.36 * b;
        cyl(intake, b * 0.17, b * 0.17, m.steel, end[0], y, z, 'y', 16);
        cyl(intake, b * 0.028, b * 0.372, m.brass, end[0], y, z, 'x', 10);
        if (centreFeed && open)
          box(fuel, b * 0.19, b * 0.12, b * 0.14, config.injectionType === 'carb' ? m.brass : m.blue, end[0] - b * 0.14, y, z, true);
        if (open) {
          mesh(intake, new THREE.CylinderGeometry(b * 0.249, b * 0.15, b * 0.26, 20, 1, true), m.brass, end[0], y + b * 0.2, z);
          cyl(intake, 0.152 * b, 0.022 * b, m.dark, end[0], y + 0.094 * b, z, 'y', 18);
          ring(intake, b * 0.249, b * 0.018, m.steel, end[0], y + b * 0.33, z);
        }
      }
    }
    if (portInjection) {
      const top = deck + b * 0.565;
      cyl(fuel, b * 0.053, top - baseY, m.steel, railX, (top + baseY) * 0.5, z, 'y', 10);
      cyl(fuel, b * 0.079, b * 0.122, m.dark, railX, top - b * 0.099, z, 'y', 10);
      box(fuel, b * 0.127, b * 0.089, b * 0.121, m.dark, railX + 0.061 * b, top - 0.108 * b, z);
    }
    if (directInjection) {
      // Side-feed the chamber from a separate high-pressure rail.
      const z = c.z + b * 0.29;
      pipe(
        fuel,
        [
          [railX, deck + b * 0.758, z],
          [railX, deck + b * 0.38, z],
          [-b * 0.48, deck + b * 0.16, z],
          [-b * 0.31, deck + b * 0.03, z],
        ],
        b * 0.028,
        m.steel,
      );
      const nozzle = cyl(fuel, b * 0.049, b * 0.34, m.brass, -b * 0.58, deck + b * 0.21, z, 'y', 12);
      nozzle.rotation.z = Math.PI * 0.3;
      box(fuel, b * 0.1, b * 0.1, b * 0.1, m.dark, -b * 0.72, deck + b * 0.34, z);
    }
  }
}
