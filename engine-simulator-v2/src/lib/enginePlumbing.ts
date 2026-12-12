import * as THREE from 'three';
import { buildProfileIntake } from './engineProfiles';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, Cylinder } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';

type Point = [number, number, number];

// All bank geometry is expressed in the same bore-scaled frame as the heads.
// Keep the two plenums apart in the valley even with short-stroke engines.
function intakeReach(plan: AssemblyPlan, angle: number) {
  const b = plan.bore;
  if (plan.bankCount === 3) return b * 1.22;
  if (plan.bankCount === 1 || plan.flat) return b * 1.6;
  return Math.max(1.08 * b, Math.min(1.6 * b, (plan.deck + b * 0.6) * Math.tan(Math.abs(angle)) - b * 0.55));
}

function bankPorts(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[]) {
  const b = plan.bore,
    angle = cylinders[0].angle;
  const centre = (cylinders[0].z + cylinders[cylinders.length - 1].z) / 2;
  const length = plan.pitch * (cylinders.length - 1) + b * 1.08;
  const middle = plan.bankCount === 3 && Math.abs(angle) < 0.001;
  const reach = middle ? 1.1 : config.headerType === 'cast' ? 0.95 : config.headerType === 'shorty' ? 1.2 : 1.7;
  const intake: Point = [-intakeReach(plan, angle), plan.deck + b * 0.6, centre - length / 2];
  // The W centre bank must exit behind the engine instead of through its neighbour.
  const clearance = plan.bankCount === 1 ? plan.radius + b * 0.48 : Math.max(b * 1.52, plan.radius + b * 1.04);
  const exhaust: Point = middle
    ? [b * 1.2, plan.deck + b * 0.16, plan.length / 2 + b * 0.46]
    : [Math.max(b * (reach + 0.25), clearance), b * 0.2, centre + length * 0.35];
  const scrolls = [-1, 1].map(
    (lane) => [exhaust[0], exhaust[1] + (middle ? b * 0.17 * lane : 0), exhaust[2] + (middle ? 0 : b * 0.18 * lane)] as Point,
  );
  return { angle, centre, length, intake, exhaust, scrolls, middle, reach };
}

// Shared physical connection points. A mirrored bank is reflected before rotation,
// just like the scene hierarchy. Sort the entire port set together by bank.
export function inductionPorts(config: SimConfig, plan: AssemblyPlan) {
  const b = plan.bore;
  if (plan.radial) {
    const z = plan.length / 2 + b;
    return {
      intakePorts: [[0, -b * 1.1, plan.length / 2 + b * 0.6] as Point],
      exhaustPorts: [[b * 1.3, 0, z] as Point],
      exhaustScrollPorts: [[-1, 1].map((lane) => [b * 1.3, 0, z + lane * b * 0.18] as Point)],
    };
  }
  const banks = Array.from({ length: plan.bankCount }, (_, i) => {
    const { angle, intake, exhaust, scrolls } = bankPorts(
      config,
      plan,
      plan.cylinders.filter((c) => c.bank === i),
    );
    const transform = ([localX, y, z]: Point): Point => {
      const x = angle < 0 ? -localX : localX;
      return [x * Math.cos(angle) + y * Math.sin(angle), -x * Math.sin(angle) + y * Math.cos(angle), z];
    };
    return { intake: transform(intake), exhaust: transform(exhaust), scrolls: scrolls.map(transform), angle };
  }).sort((a, d) => d.angle - a.angle);
  return {
    intakePorts: banks.map((p) => p.intake),
    exhaustPorts: banks.map((p) => p.exhaust),
    exhaustScrollPorts: banks.map((p) => p.scrolls),
  };
}

type Plumbing = Pick<InductionSceneContext, 'part' | 'mesh' | 'pipe' | 'cyl' | 'box' | 'ring' | 'front' | 'rear'> & {
  materials: InductionSceneContext['materials'] & { copper: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
  intake: THREE.Group;
  headers: THREE.Group;
  fuel: THREE.Group;
};

// A radial's pipes return aft to collector rings. On a rotary both ends of an
// induction pipe are part of the revolving assembly and exhaust vents locally.
function radialPorts(config: SimConfig, plan: AssemblyPlan, c: Cylinder, ctx: Plumbing) {
  const { bore: b, deck } = plan;
  const { intake, headers, materials: m, pipe, cyl, ring, box, front, rear } = ctx;
  const y = deck + b * 0.17;
  if (plan.rotating) {
    if (config.valvesPerCylinder === 1) {
      // Monosoupape ports become uncovered near bottom dead centre.
      const level = plan.rod - plan.radius + plan.pistonHeight / 2 + b * 0.08;
      for (const side of [-1, 1])
        for (const z of [-0.16, 0, 0.16]) cyl(intake, b * 0.061, b * 0.085, m.dark, side * b * 0.5, level, c.z + b * z, 'x', 8);
      intake.userData.role = 'rotary-transfer-ports';
    } else {
      const aft = ['leRhone9J', 'clerget9B'].includes(config.visualModel?.rotaryVariant ?? '');
      const z = aft ? rear - b * 0.06 : front + b * 0.08;
      const base = plan.barrelBase * 0.76;
      const tube = config.visualModel?.rotaryVariant === 'clerget9B' ? m.steel : m.copper;
      pipe(
        intake,
        [
          [-b * 0.47, y, c.z],
          [-b * 0.74, y, c.z],
          [-b * 0.78, deck - b * 0.17, z * 0.75],
          [-b * 0.47, (deck + base) / 2, z],
          [-b * 0.2, base, z],
        ],
        b * 0.107,
        tube,
      );
      if (aft) cyl(intake, b * 0.135, b * 0.32, tube, -b * 0.2, base, z - b * 0.11, 'z', 14);
      else box(intake, b * 0.24, b * 0.24, b * 0.34, tube, -b * 0.2, base, z + b * 0.09, true);
      intake.userData.role = aft ? 'rear-round-induction' : 'front-square-induction';
    }
    cyl(headers, b * 0.13, b * 0.09, m.dark, b * 0.55, y, c.z, 'x', 16);
    const lip = ring(headers, b * 0.135, b * 0.021, m.exhaustMetal, b * 0.59, y, c.z, false);
    lip.rotation.y = Math.PI / 2;
    headers.userData.role = 'rotary-open-exhaust-ports';
    return;
  }

  const reach = config.runnerLength === 'long' ? 1 : config.runnerLength === 'short' ? 0.73 : 0.86;
  // A front-row branch must cross the rear row in the gap between its
  // staggered heads. A diagonal straight to the collector crosses a barrel.
  const first = plan.rows === 2 && c.row === 0;
  const pass = (side: number, spread: number) =>
    first
      ? [
          [side * b * spread, y, c.z + b * 0.27],
          [side * b * 0.39, y, c.z + b * 0.72],
          [side * b * 0.28, deck, rear - b * 0.33],
        ]
      : [[side * b * spread, deck - b * 0.17, c.z + b * 0.56]];
  const ringPort = [0, b * 1.1, rear + b * 0.35];
  intake.userData.ringPort = ringPort;
  pipe(
    intake,
    [
      [-b * 0.5, y, c.z],
      [-b * reach, y, c.z],
      ...pass(-1, reach),
      [-b * 0.33, deck - b * 0.54, rear + b * 0.29],
      ringPort,
    ],
    b * 0.1,
    m.aluminium,
  );
  const stub = config.applicationType === 'plane' && config.planeExhaust === 'stubs' && config.induction !== 'turbo';
  const split = config.induction === 'turbo' && config.turboArchitecture === 'twinscroll';
  const rank = plan.cylinders.filter((q) => q.firing < c.firing).length;
  const lane = rank % 2;
  const z = rear + b * 0.75 + (split ? (lane ? 1 : -1) * b * 0.18 : 0);
  const bends = stub
    ? [...pass(1, 0.83), [first ? b * 0.29 : b * 0.85, deck - b * 0.11, first ? rear : c.z + b * 0.89]]
    : [...pass(1, 0.86), [b * 0.38, deck - b * 0.36, z], [0, b * 1.3, z]];
  pipe(headers, [[b * 0.49, y, c.z], [b * 0.75, y, c.z], ...bends], b * 0.103, m.exhaustMetal);
  if (!stub) headers.userData.ringPort = bends[bends.length - 1];
  if (split) headers.userData.scrollLanes = [{ cylinder: c.index, lane, worldPort: [b * 1.3, 0, z] }];
}

export function buildBankPlumbing(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[], ctx: Plumbing) {
  if (plan.radial) return radialPorts(config, plan, cylinders[0], ctx);
  const { intake, fuel, headers, mesh, box, pipe, cyl, ring, materials: m, rear } = ctx;
  const { bore: b, deck } = plan;
  const { centre, length, intake: port, exhaust, scrolls, middle, reach, angle } = bankPorts(config, plan, cylinders);
  const [ix, iy] = port;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const boosted = config.induction !== 'na';
  const throttles = config.intakeType === 'itb' || config.airCleaner === 'trumpets';
  const open = throttles && !boosted && config.airCleaner !== 'airbox' && config.airCleaner !== 'open_filter';
  const split = config.induction === 'turbo' && config.turboArchitecture === 'twinscroll';
  const stub = config.applicationType === 'plane' && config.planeExhaust === 'stubs' && config.induction !== 'turbo';
  const paired = config.headerType === 'fourtwoone' && cylinders.length > 2 && !split && !stub && !middle;
  const cast = config.headerType === 'cast';
  const centralFuel = config.injectionType === 'carb' || config.injectionType === 'tbi';
  const portInjection = config.injectionType === 'port' || config.injectionType === 'dual';
  const directInjection = config.injectionType === 'direct' || config.injectionType === 'dual';
  const baseY = config.engineCycle === 'two' ? plan.rod - plan.radius + plan.pistonHeight / 2 + b * 0.15 : deck + b * 0.17;
  const run = config.runnerLength === 'long' ? 0.45 : config.runnerLength === 'short' ? 0.02 : 0.19;
  const byFiring = [...cylinders].sort((a, d) => a.firing - d.firing);
  const pairs = Math.ceil(cylinders.length / 2);
  // Pair cylinders half a firing sequence apart. Separate the secondary
  // entries even when both pairs have the same mean axial position.
  const pairPorts: Point[] = !paired
    ? []
    : Array.from({ length: pairs }, (_, index) => [exhaust[0], b * 0.66, centre + ((index - (pairs - 1) / 2) * length) / pairs]);
  const ohv = config.valvetrainLayout === 'ohv';
  const railX = -b * (ohv ? 0.977 : 0.78);
  const intakeWidth = Math.max(0.34 * b, Math.min(b * 0.66, (-ix + railX - b * 0.09) * 1.91));
  if (!hotBulb) {
    if (!open && !buildProfileIntake(config, plan, cylinders, ctx, ix, iy - b * 0.23)) {
      box(intake, intakeWidth, b * 0.53, length, m.aluminium, ix, iy, centre, true);
      box(intake, intakeWidth + b * 0.018, b * 0.036, length * 0.99, m.steel, ix, iy + b * 0.14, centre);
      if (boosted || !centralFuel) cyl(intake, b * 0.19, b * 0.14, m.steel, ix, iy, port[2], 'z');
      intake.userData.chargePort = port;
      if (centralFuel && boosted) {
        // Blow-through metering body is coaxial with the incoming charge.
        cyl(fuel, b * 0.215, b * 0.16, config.injectionType === 'carb' ? m.brass : m.steel, ix, iy, port[2] - b * 0.07, 'z', 16);
        box(fuel, b * 0.14, b * 0.14, b * 0.14, m.dark, ix, iy + b * 0.205, port[2] - b * 0.07, true);
      } else if (centralFuel) {
        const carb = config.injectionType === 'carb';
        box(fuel, b * 0.42, b * 0.28, b * 0.54, carb ? m.brass : m.steel, ix, iy + b * 0.38, centre, true);
        if (carb) {
          for (const side of [-1, 1])
            cyl(
              fuel,
              (side < 0 && config.carbSecondary !== 'synchronous' ? 0.078 : 0.11) * b,
              b * 0.14,
              m.brass,
              ix,
              iy + b * 0.56,
              centre + side * b * 0.13,
            );
        } else cyl(fuel, b * 0.07, b * 0.2, m.blue, ix + b * 0.21, iy + b * 0.42, centre, 'x');
      }
      if (!boosted) {
        const top = iy + (centralFuel ? b * 0.5 : 0);
        const enclosed =
          config.airCleaner === 'airbox' || (config.applicationType === 'car' && config.airCleaner !== 'open_filter' && !centralFuel);
        // The throttle feeds the plenum. Central fuel mixers sit above it;
        // port/direct fuel engines draw through the front flange.
        const z = centralFuel ? centre : port[2] - b * 0.25;
        const y = centralFuel ? top + b * 0.21 : iy;
        const axis = centralFuel ? 'y' : 'z';
        if (enclosed) box(intake, b * 0.54, b * 0.42, b * 0.54, m.rubber, ix, y, z, true);
        else {
          cyl(intake, b * 0.25, b * 0.4, m.dark, ix, y, z, axis, 20);
          for (const d of [-0.19, -0.11, -0.03, 0.05, 0.13, 0.19])
            cyl(intake, b * 0.264, b * 0.026, m.steel, ix, y + (centralFuel ? d * b : 0), z + (centralFuel ? 0 : d * b), axis, 16);
        }
      }
    }
    if (portInjection) cyl(fuel, b * 0.052, length * 0.94, m.brass, railX, deck + b * 0.5, centre, 'z', 14);
    if (directInjection) cyl(fuel, b * 0.043, length * 0.94, m.steel, railX, deck + b * 0.73, centre, 'z', 14);
  }

  for (const [i, c] of cylinders.entries()) {
    if (hotBulb) {
      cyl(intake, b * 0.16, b * 0.36, m.iron, -b * 0.91, b * 0.15, c.z, 'x');
      cyl(intake, b * 0.125, b * 0.015, m.dark, -b * 1.09, b * 0.15, c.z, 'x');
    } else {
      const start: Point = [-b * 0.51, baseY, c.z];
      const end: Point = [ix, iy - (open ? 0 : b * 0.23), c.z];
      const bend = Math.min(-ix - b * 0.15, -railX);
      const shoulder = Math.min(baseY, deck + b * 0.13) - run * b;
      const points = [
        start,
        [-b * 0.68, baseY, c.z],
        [-bend, shoulder, c.z],
        [(ix - bend) * 0.5, shoulder - b * 0.035, c.z],
        [ix, shoulder + b * 0.045, c.z],
        end,
      ];
      pipe(intake, points, b * 0.111, m.aluminium);
      cyl(intake, b * 0.15, b * 0.08, m.steel, -b * 0.676, baseY, c.z, 'x', 14);
      if (config.intakeType === 'variable' || config.intakeType === 'dualrunner') {
        // A parallel bypass takes the short route to the same inlet flange.
        const offset = config.intakeType === 'variable' ? 0.24 : 0.31;
        pipe(
          intake,
          [
            [-b * 0.69, baseY, c.z],
            [-bend, baseY, c.z + b * offset],
            [ix, iy - b * 0.22, c.z + (open ? 0 : b * offset)],
          ],
          b * 0.085,
          m.aluminium,
        );
        if (config.intakeType === 'variable') cyl(intake, b * 0.055, b * 0.29, m.brass, -bend, baseY, c.z + b * offset, 'x', 10);
      }
      if (throttles) {
        const y = open ? iy : iy - b * 0.36;
        cyl(intake, b * 0.133, b * 0.15, m.steel, ix, y, c.z, 'y', 16);
        cyl(intake, b * 0.028, b * 0.36, m.brass, ix, y, c.z, 'x', 10);
        if (centralFuel && open)
          box(fuel, b * 0.19, b * 0.12, b * 0.14, config.injectionType === 'carb' ? m.brass : m.blue, ix - b * 0.14, y, c.z, true);
        if (open) {
          mesh(intake, new THREE.CylinderGeometry(b * 0.223, b * 0.12, b * 0.26, 20, 1, true), m.brass, ix, y + b * 0.2, c.z);
          ring(intake, b * 0.223, b * 0.018, m.steel, ix, y + b * 0.33, c.z);
        }
      }
      if (portInjection) {
        const upperY = deck + b * 0.5;
        const endY = shoulder + b * 0.025;
        cyl(fuel, b * 0.047, upperY - endY, m.steel, railX, (upperY + endY) / 2, c.z, 'y', 12);
        box(fuel, b * 0.13, b * 0.11, b * 0.14, m.dark, railX, upperY - b * 0.09, c.z);
      }
      if (directInjection) {
        // Side-feed the chamber from a separate high-pressure rail.
        const z = c.z + b * 0.29;
        pipe(
          fuel,
          [
            [railX, deck + b * 0.73, z],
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

    const y = baseY;
    const rank = byFiring.indexOf(c),
      lane = rank % 2;
    const start: Point = [b * 0.53, y, c.z];
    cyl(headers, b * 0.154, b * 0.085, m.exhaustMetal, b * 0.665, y, c.z, 'x', 16);
    if (stub) {
      pipe(
        headers,
        [start, [b * 0.85, y, c.z], [b * 1.03, y - b * 0.12, c.z + b * 0.21], [b * 1.08, y - b * 0.15, c.z + b * 0.59]],
        b * 0.12,
        m.exhaustMetal,
      );
      continue;
    }
    const target = split ? scrolls[lane] : paired ? pairPorts[rank % pairs] : exhaust;
    if (split) (headers.userData.scrollLanes ??= []).push({ cylinder: c.index, lane, localPort: target });
    const tube = (cast ? 0.127 : 0.1) * b;
    const distance = Math.abs(target[2] - c.z);
    const arc =
      config.headerType === 'unequal'
        ? (i % 3) * 0.26
        : config.headerType === 'equal'
          ? Math.max(0, 0.48 - (distance / length) * 0.55)
          : 0;
    const path = middle
      ? [start, [b * 0.9, y, c.z], [b * 1.2, target[1], c.z + b * 0.19], target]
      : [
          start,
          [b * 0.8, y, c.z],
          [b * (reach + arc), y - b * 0.35, c.z],
          [target[0] + b * arc, Math.max(target[1] + b * 0.22, y * 0.47), c.z + (target[2] - c.z) * 0.31],
          target,
        ];
    pipe(headers, path, tube, m.exhaustMetal);
  }
  for (const p of pairPorts) pipe(headers, [p, [p[0] + b * 0.24, b * 0.28, p[2]], exhaust], b * 0.137, m.exhaustMetal);
  if (!stub) headers.userData.collectors = split ? scrolls : [exhaust];
  if (config.induction === 'turbo' || stub) return;
  // Common exhaust frame below both banks. Horizontal boxers cannot use a
  // mirrored inline tailpipe because it would emerge on the opposite bank.
  const side = angle < 0 ? -1 : 1;
  const tail = ctx.part('exhaust', 0, new THREE.Vector3(side * b * 1.1, -b * 0.48, 0));
  const x = middle ? 0 : side * b * (plan.flat ? 1.26 : 2.05);
  const y = middle ? -b * 1.83 : plan.bankCount > 1 ? -b * 1.49 : -b * 0.61;
  const start: Point = [
    side * exhaust[0] * Math.cos(angle) + exhaust[1] * Math.sin(angle),
    -side * exhaust[0] * Math.sin(angle) + exhaust[1] * Math.cos(angle),
    exhaust[2],
  ];
  const radius = b * { restrictive: 0.118, street: 0.145, performance: 0.162, race: 0.184 }[config.exhaustType];
  const firstZ = middle ? rear + b * 1.18 : rear;
  const join: Point = [x, y, firstZ];
  const bend = middle
    ? [
        [b * 1.25, b * 1.1, rear + b * 0.74],
        [b * 1.26, -b * 0.93, rear + b * 0.93],
      ]
    : [[x, y, start[2] + (firstZ - start[2]) * 0.57]];
  pipe(tail, [start, ...bend, join], radius, m.exhaustMetal);
  const crossover = plan.bankCount === 2 ? config.exhaustCrossover : 'none';
  const cross = crossover === 'x',
    hPipe = crossover === 'h';
  const outX = cross ? -x : x;
  let next = firstZ;
  if (cross) {
    pipe(
      tail,
      [join, [x * 0.84, y, next + b * 0.25], [0, y, next + b * 0.81], [-x * 0.84, y, next + b * 1.37], [-x, y, next + b * 1.62]],
      radius,
      m.exhaustMetal,
    );
    next += b * 1.62;
  } else if (hPipe) {
    if (side === 1) cyl(tail, radius * 0.82, 2 * x, m.exhaustMetal, 0, y, next + b * 0.29, 'x');
    next += b * 0.58;
  }
  if (config.applicationType === 'car' && config.catalyst !== 'none') {
    const length = b * (config.catalyst === 'high_flow' ? 0.42 : 0.66);
    cyl(tail, radius * 1.48, length, m.exhaustMetal, outX, y, next + length / 2, 'z', 18);
    next += length + b * 0.08;
  }
  if (config.applicationType === 'boat' && config.marineExhaust !== 'dry') {
    cyl(tail, b * 0.245, b * 0.6, m.steel, outX, y, next + b * 0.3, 'z');
    pipe(
      tail,
      [
        [side * b * 0.6, -b * 0.22, rear - b * 0.42],
        [outX, y + b * 0.48, next],
        [outX, y + b * 0.18, next + b * 0.22],
      ],
      b * 0.063,
      m.rubber,
    );
    cyl(tail, b * 0.085, b * 0.16, m.brass, outX, y + b * 0.29, next + b * 0.22);
    next += b * 0.68;
  }
  for (let j = 0; j < (config.silencerCount ?? 0); j++) {
    const size = Math.cbrt((config.silencerVolumeL ?? 8) / 8);
    const r = b * (0.18 + 0.117 * size);
    const length = b * (0.33 + 0.48 * size);
    cyl(tail, r, length, m.steel, outX, y, next + length / 2, 'z', 20);
    for (const z of [next, next + length]) cyl(tail, r + b * 0.014, b * 0.033, m.exhaustMetal, outX, y, z, 'z', 20);
    next += length + b * 0.08;
  }
  const from = cross ? firstZ + b * 1.62 : firstZ;
  const submerged = config.applicationType === 'boat' && config.marineOutlet === 'submerged';
  const tip = next + b * 0.44;
  const path = [
    [outX, y, from],
    [outX, y, tip],
  ];
  if (submerged) path.push([outX, y - b * 0.22, tip + b * 0.24], [outX, y - b * 0.63, tip + b * 0.24]);
  pipe(tail, path, radius, m.exhaustMetal);
  tail.userData.exhaustInlet = start;
}
