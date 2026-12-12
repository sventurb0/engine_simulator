import * as THREE from 'three';
import { buildHeaders, headerEndpoints } from './engineHeaders';
import { buildIntake, intakeEndpoint } from './engineIntake';
import { buildTail } from './engineExhaust';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, Cylinder } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';

type Point = [number, number, number];

function worldPort(angle: number, [localX, y, z]: Point): Point {
  const x = angle < 0 ? -localX : localX;
  return [x * Math.cos(angle) + y * Math.sin(angle), -x * Math.sin(angle) + y * Math.cos(angle), z];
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
    const cylinders = plan.cylinders.filter((c) => c.bank === i);
    const angle = cylinders[0].angle;
    const endpoints = headerEndpoints(config, plan, cylinders);
    const { exhaust, scrolls } = endpoints;
    const parallel = (endpoints as { parallel?: Point[] }).parallel ?? [];
    const transform = (p: Point) => worldPort(angle, p);
    return {
      parallel: parallel.map(transform),
      intake: transform(intakeEndpoint(config, plan, cylinders)),
      exhaust: transform(exhaust),
      scrolls: scrolls.map(transform),
      angle,
    };
  }).sort((a, d) => d.angle - a.angle);
  return {
    // Both banks may feed a single casting. Keep one physical throttle socket.
    intakePorts: banks
      .map((p) => p.intake)
      .filter((p, i, all) => !all.slice(0, i).some((q) => p.every((v, k) => Math.abs(v - q[k]) < 1e-6))),
    exhaustPorts: banks.flatMap((p) => (p.parallel.length ? p.parallel : [p.exhaust])),
    exhaustScrollPorts: banks.map((p) => p.scrolls),
  };
}

export type Plumbing = Pick<InductionSceneContext, 'part' | 'mesh' | 'pipe' | 'cyl' | 'box' | 'ring' | 'front' | 'rear'> & {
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
    [[-b * 0.5, y, c.z], [-b * reach, y, c.z], ...pass(-1, reach), [-b * 0.33, deck - b * 0.54, rear + b * 0.29], ringPort],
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
  buildIntake(config, plan, cylinders, ctx);
  buildHeaders(config, plan, cylinders, ctx);
  if (config.induction === 'turbo' || (config.applicationType === 'plane' && config.planeExhaust === 'stubs')) return;
  const angle = cylinders[0].angle;
  const start = worldPort(angle, headerEndpoints(config, plan, cylinders).exhaust);
  buildTail(config, plan, ctx, start, angle, plan.bankCount === 3 && angle === 0);
}
