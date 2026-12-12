import { buildCharge, ductMesh, filletDuct } from './engineCharge';
import { buildDownpipe } from './engineExhaust';
import type { FlowKind } from './engineBoostEffects';
import { rotorMesh, rotorSpec } from './blowerGeometry';
import { inductionPorts } from './enginePlumbing';
import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, PartId } from './engineAssembly';

type XYZ = [number, number, number];
type Material = THREE.MeshStandardMaterial;
export type InductionSceneContext = {
  part: (id: PartId, angle?: number, offset?: THREE.Vector3) => THREE.Group;
  moving: (parent: THREE.Object3D) => THREE.Group;
  mesh: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: Material, x?: number, y?: number, z?: number) => THREE.Mesh;
  box: (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    material: Material,
    x?: number,
    y?: number,
    z?: number,
    rounded?: boolean,
  ) => THREE.Mesh;
  cyl: (
    parent: THREE.Object3D,
    radius: number,
    height: number,
    material: Material,
    x?: number,
    y?: number,
    z?: number,
    axis?: 'x' | 'y' | 'z',
    segments?: number,
  ) => THREE.Mesh;
  ring: (
    parent: THREE.Object3D,
    radius: number,
    thickness: number,
    material: Material,
    x?: number,
    y?: number,
    z?: number,
    horizontal?: boolean,
  ) => THREE.Mesh;
  pipe: (parent: THREE.Object3D, points: number[][], radius: number, material: Material) => THREE.Mesh;
  materials: {
    aluminium: Material;
    steel: Material;
    iron: Material;
    dark: Material;
    brass: Material;
    rubber: Material;
    exhaustMetal: Material;
  };
  updates: ((angle: number, turboPhase?: number) => void)[];
  front: number;
  rear: number;
};

// The positions are representative installations. A twin-scroll is one divided
// turbine, and a centrifugal blower has a mechanical drive instead of a turbine.
export function inductionLayout(config: SimConfig, plan: AssemblyPlan) {
  const b = plan.bore;
  const isTurbo = config.induction === 'turbo';
  const count = plan.rotating
    ? 0
    : isTurbo
      ? config.turboArchitecture === 'sequential'
        ? 2
        : config.turboCount === 2
          ? 2
          : 1
      : config.induction === 'supercharger'
        ? 1
        : 0;
  const banked = !plan.radial && plan.bankCount > 1;
  const maxAngle = banked ? Math.max(...plan.cylinders.map((c) => Math.abs(c.angle))) : 0;
  const externalX = plan.radial ? plan.deck + 1.85 * b : banked ? Math.sin(maxAngle) * plan.deck + b * 1.65 : b * 2.85;
  const { intakePorts, exhaustPorts, exhaustScrollPorts } = inductionPorts(config, plan);
  const radius = b * (config.turboFamily === 'small' ? 0.54 : config.turboFamily === 'large' ? 0.69 : 0.61);
  // Locate the turbine by its vertical inlet flange. The shaft and the cold
  // housing then follow on the same axis. A second inline turbo sits outboard
  // so that the first downpipe passes behind its intake bell.
  const units = Array.from({ length: count }, (_, i) => {
    const portIndex = i ? exhaustPorts.length - 1 : 0;
    const flange = exhaustPorts[portIndex];
    const side = flange[0] < 0 ? -1 : 1;
    const size = radius * (config.turboArchitecture === 'sequential' ? (i ? 1.06 : 0.91) : 1);
    const hotSize = size * (config.turbineAR === 'small' ? 0.79 : config.turbineAR === 'large' ? 0.98 : 0.88);
    const stagger = !banked && count === 2;
    const inlet: XYZ = plan.radial
      ? [externalX + i * 1.36 * b, plan.deck * 0.47, (i ? 1 : -1) * b * 0.95]
      : [
          flange[0] + (stagger && i ? b * 1.18 : 0),
          flange[1] - (stagger && i ? 0.32 * b : 0),
          flange[2] + (stagger && exhaustPorts.length === 1 ? (i ? 1 : -1) * b * 1.06 : 0),
        ];
    // Boxer exhausts leave below the heads. Bring the turbine up behind
    // the bank on a rising feed, clear of the cylinder and flywheel.
    if (plan.flat) inlet.splice(0, 3, side * (plan.deck + 0.43 * b), 0.78 * b, plan.length / 2 + 1.33 * b);
    const centre: XYZ = [
      inlet[0] + side * 0.94 * hotSize,
      inlet[1] + (plan.flat ? 1 : -1) * Math.max(0.78 * b, hotSize * 1.32),
      inlet[2] - 0.63 * b,
    ];
    return {
      centre,
      inlet,
      portIndex,
      radius: size,
      hotSize,
      role:
        count === 1
          ? 'single'
          : config.turboArchitecture === 'sequential'
            ? i
              ? 'secondary'
              : 'primary'
            : 'parallel-bank-' + (i + 1),
    };
  });
  return { isTurbo, count, banked, units, intakePorts, exhaustPorts, exhaustScrollPorts, radius, externalX };
}

function sweptVolute(radius: number, depth: number) {
  const vertices: number[] = [],
    uvs: number[] = [],
    indices: number[] = [],
    steps = 44,
    segments = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      angle = -1.33 * Math.PI + t * Math.PI * 1.83;
    const centre = radius * (0.68 + 0.26 * t),
      tube = radius * (0.12 + 0.17 * t);
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      vertices.push(
        Math.cos(angle) * (centre + tube * Math.cos(a)),
        Math.sin(angle) * (centre + tube * Math.cos(a)),
        Math.sin(a) * depth,
      );
      uvs.push(t, j / segments);
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j,
        c = a + segments + 1;
      indices.push(a, c, a + 1, a + 1, c, c + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildInductionScene(config: SimConfig, plan: AssemblyPlan, context: InductionSceneContext) {
  const layout = inductionLayout(config, plan);
  // The historical rotating case has open cylinder exhausts and a fixed
  // hollow crank feed. No collector or blower drive fits that installation.
  if (!layout.count) return layout;
  const driveRatio =
    Number.isFinite(config.superchargerDriveRatio) && config.superchargerDriveRatio > 0 ? config.superchargerDriveRatio : 1;
  const { part, moving, mesh, box, cyl, ring, pipe, updates, front, rear, materials: m } = context;
  const b = plan.bore,
    deck = plan.deck;
  const induction = part('induction', 0, new THREE.Vector3(b * 0.9, b * 0.35, 0));
  induction.name =
    config.induction === 'turbo'
      ? `${layout.count} ${config.turboArchitecture} turbocharger installation`
      : `${config.blowerType} mechanically driven supercharger`;
  induction.userData.induction = {
    kind: config.induction,
    architecture: config.induction === 'turbo' ? config.turboArchitecture : config.blowerType,
    count: layout.count,
  };
  const add = (p: XYZ, x = 0, y = 0, z = 0): XYZ => [p[0] + x, p[1] + y, p[2] + z];
  const outletPoints: XYZ[] = [];
  function trace(group: THREE.Group, kind: FlowKind, points: XYZ[]) {
    (group.userData.flowPaths ??= []).push({ kind, points });
  }
  function route(group: THREE.Group, name: string, points: XYZ[], radius: number, material = m.aluminium, flow?: FlowKind) {
    if (flow === 'exhaust' && name !== 'Turbine outlet to exhaust tailpipe' && points.length > 2 && !plan.radial) {
      const path = filletDuct(points, radius);
      const item = mesh(group, ductMesh(path, radius, 12), material);
      item.name = name;
      (group.userData.flowPaths ??= []).push({ kind: flow, points: path, swept: true });
      (group.userData.connections ??= []).push({ name, start: path[0], end: path[path.length - 1], path, radius });
      return item;
    }
    if (flow) trace(group, flow, points);
    // Short auxiliary branches need fewer longitudinal sections than the main pipes.
    const item =
      flow === 'release' || flow === 'gate'
        ? mesh(
            group,
            new THREE.TubeGeometry(
              new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))),
              2 * points.length,
              radius,
              6,
            ),
            material,
          )
        : pipe(group, points, radius, material);
    item.name = name;
    // Exact endpoint metadata survives geometry batching on its assembly group.
    const ports = group.userData.connections ?? (group.userData.connections = []);
    ports.push({ name, start: points[0], end: points[points.length - 1] });
    return item;
  }
  // An external spring/diaphragm valve. The poppet moves away from the
  // incoming seat towards the cap. Its stem and telltale move together.
  function poppet(parent: THREE.Group, seat: XYZ, kind: 'gate' | 'release') {
    const fixture = new THREE.Group();
    parent.add(fixture);
    fixture.position.set(...seat);
    if (kind === 'gate') fixture.rotation.x = Math.PI;
    const housing = kind === 'gate' ? m.iron : m.aluminium;
    cyl(fixture, b * 0.091, b * 0.12, housing, 0, 0.035 * b, 0, 'y', 10);
    cyl(fixture, b * 0.11, b * 0.085, m.dark, 0, 0.206 * b, 0, 'y', 10);
    cyl(fixture, b * 0.126, b * 0.023, m.steel, 0, 0.17 * b, 0, 'y', 10);
    const stem = moving(fixture);
    stem.name =
      kind === 'gate' ? 'External wastegate poppet' : config.chargeReleaseMode === 'dump' ? 'Blow-off poppet' : 'Recirculating poppet';

    stem.userData.actuator = kind;
    cyl(stem, b * 0.018, b * 0.264, m.brass, 0, b * 0.132, 0, 'y', 6);
    for (const h of [0, 0.26]) cyl(stem, b * 0.058, b * 0.018, m.brass, 0, b * h, 0, 'y', 8);
  }
  function tubeCoupling(group: THREE.Group, point: XYZ, radius: number, axis: 'z' | 'y' | 'x' = 'z') {
    cyl(group, radius * 1.1, b * 0.2, m.rubber, ...point, axis);
    for (const offset of [-0.075, 0.075]) {
      const p: XYZ = [...point];
      p[axis === 'x' ? 0 : axis === 'y' ? 1 : 2] += b * offset;
      const clamp = ring(group, radius * 1.13, b * 0.015, m.steel, ...p, axis === 'y');
      if (axis === 'x') clamp.rotation.y = Math.PI / 2;
    }
  }
  function filter(start: XYZ, direction: number, r: number) {
    const p = add(start, 0, 0, b * 0.3 * direction);
    trace(induction, 'fresh', [add(p, 0, 0, b * 0.38 * direction), start]);
    route(induction, 'Fresh-air inlet', [start, p], r);
    const end = add(p, 0, 0, b * 0.19 * direction);
    if (config.airCleaner === 'trumpets') {
      const mouth = mesh(induction, new THREE.CylinderGeometry(r * 1.38, r, b * 0.38, 22, 1, true), m.aluminium, ...end);
      mouth.rotation.x = (direction * Math.PI) / 2;
      ring(induction, r * 1.38, b * 0.024, m.aluminium, ...add(p, 0, 0, b * 0.38 * direction), false);
    } else if (config.airCleaner === 'airbox') {
      box(induction, r * 3, r * 2.7, b * 0.38, m.aluminium, ...end, true);
      cyl(induction, r * 0.8, b * 0.18, m.aluminium, ...add(end, 0, 0, b * 0.25 * direction), 'z');
    } else {
      cyl(induction, r * 1.28, b * 0.38, m.dark, ...end, 'z');
      for (let i = 0; i < 24; i++) {
        const a = (Math.PI * i) / 12;
        const rib = box(induction, r * 0.12, r * 0.09, b * 0.37, m.iron, ...add(end, r * 1.29 * Math.cos(a), r * 1.29 * Math.sin(a)));
        rib.rotation.z = a;
      }
      for (const side of [-1, 1]) cyl(induction, r * 1.35, b * 0.035, m.dark, ...add(end, 0, 0, side * b * 0.19), 'z');
    }
  }
  // Swept blades span a small inducer and a wider radial exducer. The
  // turbine faces aft on the same centreline and uses the opposite sweep.
  function blades(wheel: THREE.Group, r: number, z: number, hot: boolean) {
    const sign = hot ? 1 : -1,
      n = hot ? 11 : 8;
    const vertices: number[] = [],
      faces: number[] = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k <= 7; k++) {
        const t = k / 7,
          a = (Math.PI * 2 * i) / n + sign * t * t * 0.59;
        const inner = r * (0.09 + 0.45 * t ** 3),
          outer = r * (0.38 + 0.16 * t);
        const base = vertices.length / 3;
        for (const radius of [inner, outer])
          vertices.push(Math.cos(a) * radius, Math.sin(a) * radius, z + sign * r * (0.39 - 0.44 * t));
        if (k) faces.push(base - 2, base - 1, base, base, base - 1, base + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    mesh(wheel, geometry, hot ? m.exhaustMetal : m.steel);
    const profile = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7;
      return new THREE.Vector2(r * (0.09 + 0.45 * t ** 3), r * (0.39 - 0.44 * t));
    });
    profile.push(new THREE.Vector2(0, -r * 0.05));
    const hub = mesh(wheel, new THREE.LatheGeometry(profile.reverse(), 24), m.steel, 0, 0, z);
    hub.rotation.x = (sign * Math.PI) / 2;
    cyl(wheel, r * 0.11, r * 0.12, m.brass, 0, 0, z + sign * r * 0.4, 'z', 6);
  }
  function compressor(group: THREE.Group, centre: XYZ, radius: number, turbine: boolean) {
    const [x, y, z] = centre;
    const volute = mesh(group, sweptVolute(radius, radius * 0.29), m.aluminium, x, y, z);
    // Clock each compressor tangentially towards the charge pipe. The
    // discharge runs below the air filter rather than over the cam cover.
    const side = turbine && x < 0 ? -1 : 1;
    const down = turbine && config.intercoolerType !== 'water_air' ? -1 : 1;
    volute.rotation.z = (-side * Math.PI) / 2;
    volute.scale.x = side * down;
    const inlet = mesh(
      group,
      new THREE.CylinderGeometry(radius * 0.58, radius * 0.46, radius * 0.47, 32, 1, true),
      m.aluminium,
      x,
      y,
      z - radius * 0.25,
    );
    inlet.rotation.x = Math.PI / 2;
    ring(group, radius * 0.47, b * 0.021, m.aluminium, x, y, z - radius * 0.48, false);
    cyl(group, radius * 0.68, radius * 0.12, m.aluminium, x, y, z + radius * 0.15, 'z', 28);
    const wheel = moving(group);
    wheel.position.set(x, y, z);
    wheel.name = turbine ? 'Turbocharger shaft and both wheels' : 'Centrifugal compressor impeller';
    wheel.userData.impeller = true;
    wheel.userData.requiresSolvedShaftSpeed = false;
    blades(wheel, radius, 0, false);
    const outlet: XYZ = [x + side * radius * 0.94, y, z];
    const neck = add(outlet, 0, down * b * 0.39);
    const r = b * (layout.count === 2 ? 0.187 : 0.221);
    const nozzle = mesh(
      group,
      new THREE.CylinderGeometry(r, radius * 0.29, b * 0.39, 14),
      m.aluminium,
      ...add(outlet, 0, down * b * 0.195),
    );
    if (down < 0) nozzle.rotation.z = Math.PI;
    tubeCoupling(group, neck, r, 'y');
    const mouth = add(centre, 0, 0, -radius * 0.48);
    trace(group, 'compressor', [mouth, centre, add(centre, side * radius * 0.6, -down * radius * 0.35), outlet, neck]);
    return { inlet: mouth, outlet: neck, wheel };
  }
  function pulleyDrive(group: THREE.Group, centre: XYZ, ratio: number) {
    const crankRadius = b * 0.42,
      drivenRadius = crankRadius / ratio;
    const z = front - b * 0.55;
    const crank = moving(group);
    crank.position.set(0, 0, z);
    const driven = moving(group);
    driven.position.set(centre[0], centre[1], z);
    driven.userData.mechanism = 'blower-pulley';
    cyl(crank, b * 0.12, b * 0.55, m.steel, 0, 0, b * 0.275, 'z');
    for (const [p, radius] of [
      [crank, crankRadius],
      [driven, drivenRadius],
    ] as const) {
      cyl(p, radius, b * 0.14, m.dark, 0, 0, 0, 'z', 32);
      for (const side of [-1, 1]) cyl(p, radius + b * 0.018, b * 0.02, m.steel, 0, 0, side * b * 0.08, 'z', 32);
      cyl(p, radius * 0.37, b * 0.24, m.dark, 0, 0, 0, 'z', 6);
      for (let n = 0; n < 5; n++) {
        const a = n * Math.PI * 0.4;
        cyl(p, radius * 0.085, b * 0.21, m.brass, Math.cos(a) * radius * 0.65, Math.sin(a) * radius * 0.65, 0, 'z', 6);
      }
    }
    // Common external tangents plus exactly the contacting arcs. Sweep the
    // belt as a flat strip across both pulley grooves.
    const [x, y] = centre,
      direction = Math.atan2(y, x);
    const shift = Math.acos(THREE.MathUtils.clamp((crankRadius - drivenRadius) / Math.hypot(x, y), -1, 1));
    const belt = new THREE.Shape();
    belt.absarc(0, 0, crankRadius, direction + shift, direction + 2 * Math.PI - shift, false);
    belt.absarc(x, y, drivenRadius, direction - shift, direction + shift, false);
    belt.closePath();
    const band = new THREE.ExtrudeGeometry(belt, { depth: b * 0.135, bevelEnabled: false, curveSegments: 18 });
    // Only the perimeter is rubber. Remove extrusion caps so the belt is open.
    const wall = band.groups[1];
    const strip = new THREE.BufferGeometry();
    for (const key of ['position', 'normal', 'uv']) {
      const attr = band.getAttribute(key);
      strip.setAttribute(
        key,
        new THREE.Float32BufferAttribute(
          attr.array.slice(wall.start * attr.itemSize, (wall.start + wall.count) * attr.itemSize),
          attr.itemSize,
        ),
      );
    }
    band.dispose();
    mesh(group, strip, m.rubber, 0, 0, z - b * 0.0675);
    updates.push((angle) => {
      crank.rotation.z = -angle;
      driven.rotation.z = -angle * ratio;
    });
    return driven;
  }

  function crossover(start: XYZ, end: XYZ, lane = 0): XYZ[] {
    const y = -b * (1.72 + lane * 0.34);
    if (plan.flat) {
      const under = Math.min(start[1], end[1], y) - b * 0.33;
      return [start, [start[0], under, start[2]], [end[0], under, end[2]], end];
    }
    if (start[1] > deck)
      return [start, [b * (1.5 + lane * 0.3), deck, rear + b * 0.7], [b * (1.5 + lane * 0.3), 0, rear + b * 0.7], end];
    const z = rear + 0.35 * b + lane * 0.39 * b;
    return [
      start,
      [start[0], start[1] - 0.4 * b, start[2]],
      [start[0], y, z],
      [end[0], y, z],
      [end[0], y, end[2]],
      [end[0] - Math.sign(end[0]) * 0.42 * b, end[1] - 0.23 * b, end[2]],
      end,
    ];
  }

  if (layout.isTurbo) {
    const exhaust = part('exhaust', 0, new THREE.Vector3(b * 1.3, -b * 0.3, b * 0.7));
    exhaust.name = 'Turbine outlets and downpipes';
    for (const [index, unit] of layout.units.entries()) {
      const group = new THREE.Group();
      induction.add(group);
      group.name = `${unit.role} turbocharger`;
      group.userData.turbo = { role: unit.role, radius: unit.radius, architecture: config.turboArchitecture };
      const [x, y, z] = unit.centre,
        size = unit.radius;
      const side = Math.sign(x);
      const cold = compressor(group, unit.centre, size, true);
      outletPoints.push(cold.outlet);
      if (config.chargeReleaseMode !== 'none') {
        const seat = add(cold.outlet, side * b * 0.19, b * 0.2, -b * 0.34);
        poppet(group, seat, 'release');
        const exit = add(seat, 0, 0.05 * b);
        const branch: XYZ[] = [cold.outlet, add(seat, 0, -b * 0.15), seat, exit];
        if (config.chargeReleaseMode === 'recirc') {
          branch.push([x + side * size * 0.65, exit[1], cold.inlet[2] - b * 0.14], add(cold.inlet, 0, 0, -b * 0.14));
        } else {
          const tip = add(exit, 0, 0, -b * 0.28);
          branch.push(tip);
          mesh(
            group,
            new THREE.CylinderGeometry(b * 0.087, b * 0.056, b * 0.11, 10, 1, true),
            m.steel,
            ...add(tip, 0, 0, -b * 0.044),
          ).rotation.x = -Math.PI / 2;
        }
        route(
          group,
          config.chargeReleaseMode === 'dump' ? 'Atmospheric blow-off' : 'Charge recirculation to compressor inlet',
          branch,
          b * 0.052,
          m.aluminium,
          'release',
        );
      }
      const hotZ = z + b * 0.63,
        hotSize = unit.hotSize;
      const shaft = cold.wheel;
      shaft.userData.mechanism = 'turbo-shaft';
      shaft.userData.turbineOffset = hotZ - z;
      blades(shaft, hotSize * 0.78, hotZ - z, true);
      cyl(shaft, size * 0.066, hotZ - z, m.steel, 0, 0, (hotZ - z) / 2, 'z');
      updates.push((_, phase = 0) => {
        shaft.rotation.z = phase;
      });
      cyl(group, size * 0.32, b * 0.48, m.aluminium, x, y, z + b * 0.31, 'z');
      for (const offset of [0.2, 0.43]) {
        if (config.turboBearing === 'ball') {
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            mesh(
              group,
              new THREE.SphereGeometry(size * 0.051, 8, 6),
              m.steel,
              x + size * 0.14 * Math.cos(a),
              y + size * 0.14 * Math.sin(a),
              z + b * offset,
            );
          }
          ring(group, size * 0.2, size * 0.025, m.steel, x, y, z + b * offset, false);
        } else cyl(group, size * 0.14, b * 0.1, m.brass, x, y, z + b * offset, 'z');
      }
      const hot = mesh(group, sweptVolute(hotSize, hotSize * 0.27), m.iron, x, y, hotZ);
      hot.rotation.z = (side * Math.PI) / 2;
      const up = plan.flat ? -1 : 1;
      hot.scale.x = -side * up;
      cyl(group, hotSize * 0.63, hotSize * 0.12, m.iron, x, y, hotZ - hotSize * 0.15, 'z');
      const exit = mesh(
        group,
        new THREE.CylinderGeometry(b * 0.18, hotSize * 0.56, b * 0.22, 28, 1, true),
        m.iron,
        x,
        y,
        hotZ + b * 0.11,
      );
      exit.rotation.x = Math.PI / 2;
      ring(group, b * 0.18, b * 0.026, m.steel, x, y, hotZ + b * 0.22, false);
      const inlet = unit.inlet;
      const split = config.turboArchitecture === 'twinscroll';
      const inletWidth = split ? 0.55 : 0.42;
      const portHeight = inlet[1] - y;
      // Rectangular cast throat blends into a tangential entry on the
      // inboard side of the scroll. Bolt the mating flanges directly.
      box(group, 0.32 * b, Math.abs(portHeight), inletWidth * b * 0.82, m.iron, inlet[0], y + portHeight / 2, hotZ, true);
      box(group, 0.46 * b, b * 0.078, b * (inletWidth + 0.13), m.exhaustMetal, ...add(inlet, 0, -up * 0.039 * b));
      box(group, 0.46 * b, b * 0.018, b * (inletWidth + 0.13), m.dark, ...inlet);
      for (const dx of [-1, 1])
        for (const dz of [-1, 1])
          cyl(
            group,
            0.04 * b,
            0.12 * b,
            m.steel,
            ...add(inlet, dx * 0.18 * b, -up * 0.04 * b, dz * (inletWidth * 0.5 + 0.012) * b),
            'y',
            6,
          );
      group.userData.turbineSocket = inlet;
      group.userData.compressorSocket = cold.outlet;
      // Anchor oil lines at the adjacent bank, including the back face of
      // the horizontal cylinder block, instead of leaving them in space.
      const bankAngle = Math.abs(plan.cylinders[0].angle);
      const oilY = Math.min(deck - 0.19 * b, Math.max(plan.barrelBase + 0.13 * b, y + 0.32 * b));
      const station = THREE.MathUtils.clamp(z + 0.3 * b, -plan.length * 0.39, plan.length * 0.39);
      const oilPort: XYZ = plan.flat
        ? [side * (deck - 0.26 * b), 0.56 * b, station]
        : plan.radial
          ? [side * 0.58 * b, 0.58 * b, station]
          : [
              side * (Math.sin(bankAngle) * oilY + Math.cos(bankAngle) * 0.56 * b),
              Math.cos(bankAngle) * oilY - Math.sin(bankAngle) * 0.56 * b,
              station,
            ];
      route(
        group,
        'Turbocharger oil feed',
        [[x, y + size * 0.2, z + b * 0.3], [x - Math.sign(x) * b * 0.45, y + b * 0.55, z + b * 0.3], oilPort],
        b * 0.022,
        m.steel,
      );
      route(
        group,
        'Turbocharger oil return',
        [
          [x, y - size * 0.2, z + b * 0.3],
          [x - side * b * 0.31, Math.min(y - 0.28 * b, 0.05 * b), z + 0.3 * b],
          [side * b * 0.62, Math.min(-b * 0.33, Math.max(-0.93 * b, y - b * 0.4)), station],
        ],
        b * 0.05,
        m.dark,
      );
      const source = layout.exhaustPorts[unit.portIndex];
      const feed = (from: XYZ, to: XYZ, name: string, r: number) => {
        const matched = Math.hypot(...from.map((v, k) => v - to[k])) < 1e-5;
        // Even a direct flange has a short flow path within the neck.
        const end = add(to, 0, -up * 0.21 * b);
        if (plan.flat) {
          const path: XYZ[] = [from, add(from, 0, -0.33 * b), [to[0], from[1] - 0.33 * b, to[2]], end];
          route(induction, name, path, r, m.exhaustMetal, 'exhaust');
          return;
        }
        const via: XYZ = plan.radial ? [to[0], to[1] + b * 0.55, from[2]] : [from[0], from[1] - 0.22 * b, from[2]];
        route(
          induction,
          name,
          matched ? [from, end] : [from, via, [to[0], to[1] + b * 0.13, to[2]], to, end],
          r,
          m.exhaustMetal,
          'exhaust',
        );
      };
      if (split) {
        box(group, b * 0.32, b * 0.3, b * 0.035, m.steel, ...add(inlet, 0, -b * 0.15));
        for (const [lane, from] of layout.exhaustScrollPorts[unit.portIndex].entries()) {
          feed(from, add(inlet, 0, 0, (lane ? 1 : -1) * b * 0.15), 'Separated twin-scroll runner ' + (lane + 1), 0.099 * b);
          if (!index)
            for (const other of layout.exhaustScrollPorts.slice(1, layout.count === 1 ? undefined : -1)) {
              route(
                induction,
                'Opposite-bank separated scroll ' + (lane + 1) + ' crossover',
                crossover(other[lane], from, lane),
                b * 0.099,
                m.exhaustMetal,
                'exhaust',
              );
            }
        }
      } else {
        feed(source, inlet, 'Exhaust collector to turbine inlet', b * 0.145);
        if (!index)
          for (const other of layout.exhaustPorts.slice(1, layout.count === 1 ? undefined : -1)) {
            route(induction, 'Opposite-bank turbine crossover', crossover(other, source), b * 0.163, m.exhaustMetal, 'exhaust');
          }
      }
      if (config.turboArchitecture === 'vgt') {
        cyl(group, size * 0.21, b * 0.16, m.dark, x + side * size * 1.08, y + size * 0.1, hotZ);
        route(
          group,
          'VGT actuator linkage',
          [
            [x + side * size * 1.08, y + size * 0.1, hotZ],
            [x + side * size * 0.7, y + size * 0.5, hotZ],
          ],
          b * 0.025,
          m.steel,
        );
        for (let vane = 0; vane < 9; vane++) {
          const a = (vane * Math.PI * 2) / 9;
          const guide = moving(group);
          guide.position.set(x + Math.cos(a) * hotSize * 0.57, y + Math.sin(a) * hotSize * 0.57, hotZ);
          guide.userData.actuator = 'vane';
          box(guide, hotSize * 0.045, hotSize * 0.18, b * 0.06, m.steel);
          guide.rotation.z = a + 0.45;
        }
      } else {
        const seat: XYZ = [x - side * hotSize * 0.85, y + up * b * 0.27, hotZ + b * 0.38];
        // Exhaust enters above the seat and leaves laterally into the downpipe.
        poppet(group, seat, 'gate');
        route(
          group,
          'Wastegate bypass around turbine wheel',
          [add(inlet, 0, -up * b * 0.17), add(seat, 0, b * 0.22), seat, add(seat, 0, -b * 0.05), [x, y, hotZ + b * 0.36]],
          b * 0.064,
          m.exhaustMetal,
          'gate',
        );
      }
      const outlet: XYZ = [x, y, hotZ + b * 0.22];
      trace(group, 'exhaust', [
        inlet,
        [inlet[0], y, hotZ],
        [x - side * hotSize * 0.62, y - hotSize * 0.42, hotZ],
        [x, y, hotZ],
        outlet,
      ]);
      buildDownpipe(config, plan, context, exhaust, outlet, route, index);
      filter(cold.inlet, -1, size * 0.455);
    }
    if (config.turboArchitecture === 'sequential') {
      const a = layout.units[0].centre,
        c = layout.units[1].centre;
      const pivot: XYZ = layout.banked ? [0, -b * 1.6, rear + b * 0.55] : [c[0] + b * 0.8, b * 0.2, (a[2] + c[2]) / 2];
      const start = add(a, 0, -0.45 * b, 0.63 * b),
        end = add(c, 0, -0.45 * b, 0.63 * b);
      const path: XYZ[] = layout.banked
        ? [
            start,
            [a[0], pivot[1], start[2]],
            [a[0], pivot[1], pivot[2]],
            pivot,
            [c[0], pivot[1], pivot[2]],
            [c[0], pivot[1], end[2]],
            end,
          ]
        : [start, pivot, end];
      route(induction, 'Sequential turbine bypass crossover', path, b * 0.12, m.exhaustMetal);
      cyl(induction, b * 0.2, b * 0.25, m.dark, ...pivot, layout.banked ? 'x' : 'z');
    }
  } else if (config.blowerType === 'centrifugal') {
    const aircraft = config.applicationType === 'plane';
    const centre: XYZ = aircraft ? [0, 0, rear + b * 1.42] : [-layout.externalX, deck * 0.53, front + b * 0.65];
    // Rotate the complete compressor so the input comes from the gearbox
    // side, leaving an open intake facing aft. Its local Z now points forward.
    const casing = new THREE.Group();
    induction.add(casing);
    casing.position.set(...centre);
    casing.rotation.y = Math.PI;
    const cold = compressor(casing, [0, 0, 0], b * 0.64, false);
    outletPoints.push(add(centre, -cold.outlet[0], cold.outlet[1], -cold.outlet[2]));
    filter(add(centre, 0, 0, -cold.inlet[2]), 1, b * 0.29);
    const ratio = driveRatio;
    updates.push((a) => {
      cold.wheel.rotation.z = a * ratio;
    });
    cold.wheel.userData.mechanicalDriveRatio = ratio;
    cold.wheel.userData.mechanism = 'centrifugal-wheel';
    const start = aircraft ? rear + b * 0.03 : pulleyDrive(induction, centre, ratio).position.z;
    const depth = centre[2] - start;
    const gearbox = add(centre, 0, 0, -depth / 2);
    cyl(induction, b * 0.29, depth - b * 0.1, m.iron, ...gearbox, 'z');
    for (const dz of [-0.35, 0.35]) {
      cyl(induction, b * 0.33, b * 0.08, m.aluminium, ...add(gearbox, 0, 0, depth * dz), 'z');
    }
    cyl(cold.wheel, b * 0.07, depth, m.steel, 0, 0, depth / 2, 'z');
    if (!aircraft) {
      route(induction, 'Compressor support stay', [gearbox, [-b * 0.65, 0, front + b * 0.3]], b * 0.06, m.iron);
    }
  } else {
    const screw = config.blowerType === 'twinscrew',
      banked = layout.banked;
    const mount = layout.intakePorts[0];
    const pad = plan.bankCount <= 2 ? mount[1] : deck + 0.77 * b;
    const air = config.intercoolerType !== 'water_air' && config.intercoolerType !== 'none';
    const centre: XYZ = [banked ? 0 : -b * 1.65, pad + b * (air ? 1.34 : config.intercoolerType === 'none' ? 0.78 : 1.13), 0];
    const length = Math.max(b, Math.min(plan.length * 0.68, b * 3.5));
    const spacing = b * 0.49;
    const casingWidth = b * 1.32;
    const left = centre[0] - spacing / 2,
      right = left + spacing;
    // Two intersecting bores share a continuous side wall. End plates are
    // removable in cutaway, leaving both shafts and timing wheels exposed.
    const radii = [true, false].map((follower) => rotorSpec(screw, follower).outer * spacing + b * 0.04);
    function housing(outerOffset: number, innerOffset: number, depth: number) {
      const shell = new THREE.Shape();
      const cavity = new THREE.Path();
      for (const [path, offset] of [
        [shell, outerOffset],
        [cavity, innerOffset],
      ] as const) {
        const a = radii[0] + offset,
          d = radii[1] + offset;
        const cross = (a * a - d * d + spacing * spacing) / (2 * spacing);
        const alpha = Math.acos(cross / a),
          beta = Math.acos((spacing - cross) / d);
        path.absarc(-spacing / 2, 0, a, alpha, 2 * Math.PI - alpha, false);
        path.absarc(spacing / 2, 0, d, Math.PI + beta, 3 * Math.PI - beta, false);
        path.closePath();
      }
      shell.holes.push(cavity);
      return new THREE.ExtrudeGeometry(shell, { depth, bevelEnabled: false, curveSegments: 16 });
    }
    const caseDepth = length + b * 0.22;
    const geometry = housing(0, -b * 0.025, caseDepth);
    mesh(induction, geometry, m.aluminium, ...add(centre, 0, 0, -caseDepth / 2));
    for (const end of [-1, 1]) {
      const plate = add(centre, 0, 0, end * (caseDepth / 2 + b * 0.03));
      box(induction, casingWidth, b * 0.8, b * 0.075, m.iron, ...plate, true);
      for (const dx of [-0.56, 0, 0.56])
        for (const dy of [-0.31, 0.31]) {
          cyl(induction, b * 0.036, b * 0.04, m.aluminium, ...add(plate, dx * b, dy * b, end * b * 0.05), 'z', 6);
        }
    }
    // Follow the common outer envelope so each rib clears BOTH rotors.
    const rib = housing(0.017 * b, -0.005 * b, 0.025 * b);
    for (let i = 0; i < 6; i++) mesh(induction, rib, m.aluminium, ...add(centre, 0, 0, length * (i / 5 - 0.5) - 0.0125 * b));
    for (const follower of [false, true]) {
      const spec = rotorSpec(screw, follower);
      const rotor = moving(induction);
      rotor.position.set(follower ? left : right, centre[1], 0);
      rotor.name = screw ? `${follower ? 'Female five-flute' : 'Male three-flute'} screw rotor` : 'Three-lobe Roots rotor';
      rotor.userData.mechanism = 'blower-rotor';
      rotor.userData.profile = spec;
      const rotorBody = mesh(rotor, rotorMesh(spec, spacing, length), follower ? m.steel : m.brass);
      rotorBody.rotation.z = spec.phase;
      const gear = rotorSpec(screw, follower, true);
      const timing = mesh(rotor, rotorMesh(gear, spacing, b * 0.08), m.steel, 0, 0, -length / 2 - b * 0.06);
      timing.rotation.z = gear.phase;
      cyl(rotor, b * 0.067, length + b * 0.36, m.steel, 0, 0, 0, 'z');
      updates.push((a) => {
        rotor.rotation.z = -a * driveRatio * spec.ratio;
      });
    }
    const driven = pulleyDrive(induction, [right, centre[1], 0], driveRatio);
    const noseDepth = -caseDepth / 2 - driven.position.z;
    cyl(induction, b * 0.135, noseDepth - b * 0.1, m.iron, right, centre[1], driven.position.z + noseDepth / 2 + b * 0.05, 'z');
    cyl(driven, b * 0.065, noseDepth, m.steel, 0, 0, noseDepth / 2, 'z');
    const inlet = add(centre, 0, 0, caseDepth / 2 + b * 0.08);
    const intakeEnd = add(inlet, 0, 0, b * 0.46);
    cyl(induction, b * 0.225, b * 0.3, m.aluminium, ...add(inlet, 0, 0, b * 0.23), 'z', 18);
    for (const dz of [0.079, 0.377]) box(induction, b * 0.46, b * 0.46, b * 0.042, m.steel, ...add(inlet, 0, 0, b * dz), true);
    cyl(induction, b * 0.105, b * 0.15, m.dark, ...add(inlet, b * 0.24, 0, b * 0.24), 'x', 12);
    box(induction, b * 0.13, b * 0.23, b * 0.17, m.dark, ...add(inlet, b * 0.286, b * 0.06, b * 0.25));
    route(induction, 'Supercharger throttle inlet', [intakeEnd, add(inlet, 0, 0, b * 0.18), inlet], b * 0.18, m.aluminium, 'fresh');
    filter(intakeEnd, 1, b * 0.18);
    const outlet = add(centre, 0, -b * 0.41, 0);
    box(induction, b * 0.65, b * 0.34, b * 0.45, m.aluminium, ...add(outlet, 0, b * 0.04), true);
    outletPoints.push(add(outlet, 0, -0.14 * b));
    for (const direction of [-1, 1])
      trace(induction, 'compressor', [
        inlet,
        add(centre, direction * b * 0.48, b * 0.16, caseDepth * 0.32),
        add(centre, direction * b * 0.48, -b * 0.16, outlet[2]),
        outlet,
        outletPoints[0],
      ]);
    for (const dx of [-1, 1]) {
      const port = layout.intakePorts[dx < 0 ? layout.intakePorts.length - 1 : 0];
      route(induction, 'Blower mounting stay', [add(centre, b * dx * 0.51, -b * 0.24), [port[0], port[1], 0]], b * 0.052, m.iron);
    }
    // The bypass links the high pressure manifold to the inlet behind the throttle.
    const pivot = add(centre, b * 0.85, -b * 0.15, caseDepth * 0.33);
    route(
      induction,
      'Bypass return to supercharger inlet',
      [outlet, add(outlet, b * 0.85), pivot, add(inlet, b * 0.62), inlet],
      b * 0.07,
      m.aluminium,
      'bypass',
    );
    cyl(induction, b * 0.12, b * 0.22, m.iron, ...pivot, 'z');
    const flap = moving(induction);
    flap.name = 'Supercharger bypass butterfly';
    flap.userData.actuator = 'bypass';
    flap.position.set(...pivot);
    cyl(flap, b * 0.065, b * 0.012, m.brass, 0, 0, 0, 'z', 12);
    cyl(flap, b * 0.018, b * 0.3, m.brass, 0, b * 0.09, 0, 'y', 8);
    box(flap, b * 0.155, b * 0.032, b * 0.04, m.brass, b * 0.055, b * 0.23, 0);
  }

  buildCharge(config, plan, context, induction, layout.intakePorts, outletPoints, route);
  return layout;
}
