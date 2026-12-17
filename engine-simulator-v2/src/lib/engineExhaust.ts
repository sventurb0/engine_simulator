import { silencers } from './carExhaust';
import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';
import type { FlowKind } from './engineBoostEffects';
import { turned } from './engineBottomEnd';

type XYZ = [number, number, number];
type Context = Pick<InductionSceneContext, 'part' | 'pipe' | 'cyl' | 'materials' | 'mesh' | 'rear'>;
type Route = (
  group: THREE.Group,
  name: string,
  points: XYZ[],
  radius: number,
  material: THREE.MeshStandardMaterial,
  flow: FlowKind,
) => unknown;

function pipeRadius(config: SimConfig, b: number) {
  return b * { restrictive: 0.184, street: 0.232, performance: 0.263, race: 0.295 }[config.exhaustType];
}

// Two tangent elbows with a straight leg where space allows. Both sockets
// point aft. A shallow offset stays shallow rather than making a tight S.
function offset(points: XYZ[], target: XYZ) {
  const [x, y, z] = points[points.length - 1];
  const dx = target[0] - x,
    dy = target[1] - y,
    dz = target[2] - z;
  const d = Math.hypot(dx, dy);
  if (d > 1e-5) {
    const angle = Math.min(Math.PI / 2, 2 * Math.atan2(d, dz));
    const radius = dz / (2 * Math.sin(angle));
    const n = Math.max(2, Math.ceil(angle * 2.4));
    function station(i: number, reverse: boolean): XYZ {
      const a = (angle * i) / n,
        h = (radius * (1 - Math.cos(a))) / d,
        k = radius * Math.sin(a);
      return reverse ? [target[0] - h * dx, target[1] - h * dy, target[2] - k] : [x + h * dx, y + h * dy, z + k];
    }
    for (let i = 1; i <= n; i++) points.push(station(i, false));
    // Both arcs meet at the midpoint when the outlet offset is small.
    for (let i = d > dz * 1.08 ? n : n - 1; i > 0; i--) points.push(station(i, true));
  }
  points.push(target);
}

// The complete vehicle floor is outside the scene. Show a close-coupled
// converter and a shortened representative silencer section along +Z.
function buildLine(
  config: SimConfig,
  plan: AssemblyPlan,
  ctx: Context,
  group: THREE.Group,
  start: XYZ,
  middle: boolean,
  route?: Route,
  index = 0,
) {
  const { bore: b } = plan;
  const { cyl, mesh, materials: m, rear } = ctx;
  const [sx, sy, sz] = start;
  const side = sx < 0 ? -1 : 1;
  const turbo = !!route;
  const boat = config.applicationType === 'boat';
  const plane = config.applicationType === 'plane';
  // One turbo combines the banks upstream and has only one outlet.
  const twin = turbo && (config.turboCount === 2 || config.turboArchitecture === 'sequential');
  const paired = plan.bankCount === 2 && (!turbo || twin);
  const crossover = paired ? config.exhaustCrossover : 'none';
  const crossing = crossover === 'x' || crossover === 'h';
  const hot = boat && config.marineCombustion === 'hot_bulb';
  const r = pipeRadius(config, b) * (paired ? 0.89 : 1);
  const shoulder = hot ? rear + b * 0.81 : sz + b * (turbo ? 0.32 : 0.21);
  const path: XYZ[] = [start, [sx, sy, shoulder]];
  const radial = plan.radial;
  // A radial has no longitudinal sump or vehicle floor to bend around.
  const direct = radial || (plane && !crossing);
  const compact = plan.bankCount === 1 && twin;
  const width = Math.max(
    0.745 * b,
    plan.radius + 0.265 * b,
    ...plan.cylinders.map((c) => Math.abs(Math.sin(c.angle)) * plan.barrelBase + 0.62 * b * Math.abs(Math.cos(c.angle))),
  );
  // Keep the legs beside the sump until clear of the bellhousing. On a W
  // the centre outlet passes behind the flywheel between the two outer legs.
  const lane = middle ? 0 : hot ? 1.79 * b : Math.max(width + r + 0.18 * b, 1.28 * b);
  let x = side * (compact ? Math.max(lane + (index ? 1.04 * b : 0), Math.abs(sx)) : lane);
  const y = direct
    ? sy
    : crossing
      ? -Math.max(plan.radius + 0.6 * b, 1.25 * b)
      : Math.min(-Math.max(plan.radius + 0.46 * b, 1.05 * b), sy);
  const turnZ = Math.max(shoulder, rear - (turbo ? 1.35 : 0.62) * b);
  if (direct) x = sx;
  if (!direct && turbo && turnZ > shoulder + 0.4 * b) path.push([sx, sy, turnZ]);
  let z = direct ? Math.max(rear + 0.5 * b, shoulder + 0.35 * b) : Math.max(rear + 0.65 * b, turnZ + 1.31 * b);
  if (!direct) offset(path, [x, y, z]);
  if (crossing) {
    // Cross downstream of the flywheel. Staggered head outlets meet at
    // one common axial station, so both legs share the same bridge.
    // Aft-mounted boxer turbos share the same shoulder behind the heads.
    const station = plan.flat && turbo ? z + 0.32 * b : rear + 1.85 * b;
    if (z < station - 0.05 * b) path.push([x, y, station]);
    z = station;
    if (crossover === 'h') {
      if (side > 0) cyl(group, r * 0.74, 2 * x, m.exhaustMetal, 0, y, z + 0.36 * b, 'x', 12);
      z += 0.74 * b;
      path.push([x, y, z]);
    } else {
      const run = Math.abs(x) * 1.18;
      path.push([x * 0.82, y, z + run * 0.36], [0, y, z + run], [-x * 0.82, y, z + run * 1.64], [-x, y, z + 2 * run]);
      if (side > 0) cyl(group, r * 1.18, 0.4 * b, m.exhaustMetal, 0, y, z + run, 'z', 12);
      x = -x;
      z += 2 * run;
    }
  }
  // Keep a visible joint between the removable collector and its exhaust.
  const shell = turbo ? 0.18 * b : r * 0.88;
  mesh(
    group,
    turned(
      [
        [shell, 0],
        [r * 1.22, 0],
        [r * 1.22, 0.065 * b],
        [r, 0.14 * b],
      ],
      12,
    ),
    m.steel,
    ...start,
  );
  z += b * 0.14;
  if (config.applicationType === 'car' && config.catalyst !== 'none') {
    const high = config.catalyst === 'high_flow';
    const length = (high ? 1.02 : 1.39) * b;
    const outer = Math.max(r * 1.49, b * (high ? 0.345 : 0.405));
    const profile: [number, number][] = [
      [r, 0],
      [outer * 0.92, 0.22 * b],
      [outer, 0.32 * b],
      [outer, length - 0.32 * b],
      [outer * 0.92, length - 0.22 * b],
      [r, length],
    ];
    mesh(group, turned(profile, radial ? 10 : 16), m.iron, x, y, z);
    for (const f of [0.32 * b, length - 0.32 * b])
      cyl(group, outer + 0.015 * b, 0.04 * b, m.steel, x, y, z + f, 'z', radial ? 10 : 16);
    z += length + 0.15 * b;
  }
  if (boat && config.marineExhaust !== 'dry') {
    const outer = r + 0.09 * b;
    cyl(group, outer, 0.64 * b, m.steel, x, y, z + 0.32 * b, 'z');
    ctx.pipe(
      group,
      [
        [side * width, -0.22 * b, rear - 0.42 * b],
        [x + 0.18 * b * side, y + 0.62 * b, rear - 0.06 * b],
        [x, y + 0.58 * b, z],
        [x, y + outer, z + 0.22 * b],
      ],
      0.061 * b,
      m.rubber,
    );
    cyl(group, 0.074 * b, 0.15 * b, m.brass, x, y + outer + 0.053 * b, z + 0.22 * b);
    z += 0.76 * b;
  }
  const fitted = silencers(config);
  for (let i = 0; i < fitted.count; i++) {
    const size = Math.cbrt(fitted.litres / 8);
    const outer = Math.max(r + 0.105 * b, b * (0.215 + 0.165 * size));
    const length = b * (0.49 + 0.95 * size);
    const rolled = outer + 0.025 * b;
    mesh(
      group,
      turned(
        [
          [r, 0],
          [outer, 0],
          [rolled, 0.025 * b],
          [rolled, 0.06 * b],
          [outer, 0.07 * b],
          [outer, length - 0.07 * b],
          [rolled, length - 0.06 * b],
          [rolled, length - 0.025 * b],
          [outer, length],
          [r, length],
        ],
        16,
      ),
      m.steel,
      x,
      y,
      z,
    );
    z += length + 0.14 * b;
  }
  const tip = z + b * (plane ? 0.22 : 0.36) + Math.min(5, config.tailpipeLengthM ?? 1) * 0.18 * b;
  path.push([x, y, tip]);
  const wet = boat && config.marineOutlet === 'submerged';
  if (wet) path.push([x, y - 0.16 * b, tip + 0.4 * b], [x, y - 0.54 * b, tip + 0.54 * b], [x, y - 0.97 * b, tip + 0.54 * b]);
  const end = path[path.length - 1];
  if (route) route(group, 'Turbine outlet to exhaust tailpipe', path, r, m.exhaustMetal, 'exhaust');
  else ctx.pipe(group, path, r, m.exhaustMetal);
  const rim = mesh(
    group,
    turned(
      [
        [r, 0],
        [r * 1.07, 0.025 * b],
        [r * 1.07, 0.07 * b],
        [r * 0.93, 0.07 * b],
        [r * 0.93, 0],
      ],
      radial ? 10 : 16,
    ),
    m.steel,
    ...end,
  );
  // Recessed soot-darkened inner skin keeps the outlet visibly hollow
  // even where the outer tubing is rendered double-sided in cutaway.
  const liner = mesh(
    group,
    turned(
      [
        [r * 0.93, 0.003 * b],
        [r * 0.93, -0.21 * b],
      ],
      radial ? 10 : 16,
    ),
    m.dark,
    ...end,
  );
  if (wet) liner.rotation.x = rim.rotation.x = Math.PI / 2;
  (group.userData.exhaustRuns ??= []).push({ path, radius: r });
}

export function buildTail(config: SimConfig, plan: AssemblyPlan, ctx: Context, start: XYZ, angle: number, middle: boolean) {
  const b = plan.bore;
  const tail = ctx.part('exhaust', 0, new THREE.Vector3((angle < 0 ? -1 : 1) * b * 1.1, -b * 0.48, 0));
  tail.userData.exhaustInlet = start;
  buildLine(config, plan, ctx, tail, start, middle);
}

export function buildDownpipe(
  config: SimConfig,
  plan: AssemblyPlan,
  ctx: Context,
  exhaust: THREE.Group,
  outlet: XYZ,
  route: Route,
  index: number,
) {
  buildLine(config, plan, ctx, exhaust, outlet, false, route, index);
}
