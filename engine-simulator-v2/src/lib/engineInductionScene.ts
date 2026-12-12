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
  const radius = b * (config.turboFamily === 'small' ? 0.43 : config.turboFamily === 'large' ? 0.66 : 0.54);
  const units = Array.from({ length: count }, (_, i) => ({
    // Parallel inline units need lateral clearance between the upstream
    // downpipe and the downstream fresh-air intake, even on a short block.
    centre: [
      banked && count === 2 ? (i ? -externalX : externalX) : externalX + (i && count === 2 ? b * 1.25 : 0),
      plan.deck * 0.47,
      count === 2 && !banked ? (i ? 1 : -1) * b * 0.88 : 0,
    ] as XYZ,
    radius: radius * (config.turboArchitecture === 'sequential' ? (i ? 1.1 : 0.86) : 1),
    role:
      count === 1 ? 'single' : config.turboArchitecture === 'sequential' ? (i ? 'secondary' : 'primary') : `parallel-bank-${i + 1}`,
  }));
  const { intakePorts, exhaustPorts, exhaustScrollPorts } = inductionPorts(config, plan);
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
      cyl(induction, r * 1.22, b * 0.38, m.aluminium, ...end, 'z');
      for (let i = 0; i < 24; i++) {
        const a = (Math.PI * i) / 12;
        const rib = box(
          induction,
          r * 0.12,
          r * 0.06,
          b * 0.37,
          m.aluminium,
          ...add(end, r * 1.23 * Math.cos(a), r * 1.23 * Math.sin(a)),
        );
        rib.rotation.z = a;
      }
      for (const side of [-1, 1]) cyl(induction, r * 1.33, b * 0.035, m.aluminium, ...add(end, 0, 0, side * b * 0.19), 'z');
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
    volute.rotation.z = -Math.PI / 2;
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
    const outlet: XYZ = [x + radius * 0.94, y, z];
    cyl(group, radius * 0.29, b * 0.33, m.aluminium, ...add(outlet, 0, b * 0.16));
    tubeCoupling(group, add(outlet, 0, b * 0.35), b * 0.15, 'y');
    const mouth = add(centre, 0, 0, -radius * 0.48);
    const neck = add(outlet, 0, b * 0.35);
    trace(group, 'compressor', [mouth, centre, add(centre, radius * 0.6, -radius * 0.35), outlet, neck]);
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
    const y = -b * (1.5 + lane * 0.3);
    if (start[1] > deck)
      return [start, [b * (1.5 + lane * 0.3), deck, rear + b * 0.7], [b * (1.5 + lane * 0.3), 0, rear + b * 0.7], end];
    return [start, [start[0], y, start[2]], [end[0], y, end[2]], end];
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
      const cold = compressor(group, unit.centre, size, true);
      outletPoints.push(cold.outlet);
      if (config.chargeReleaseMode !== 'none') {
        const seat = add(cold.outlet, b * 0.32, b * 0.15, -b * 0.32);
        poppet(group, seat, 'release');
        const exit = add(seat, 0, 0.05 * b);
        const branch: XYZ[] = [cold.outlet, add(seat, 0, -b * 0.15), seat, exit];
        if (config.chargeReleaseMode === 'recirc') {
          branch.push([x + size * 0.56, exit[1], cold.inlet[2] - b * 0.14], add(cold.inlet, 0, 0, -b * 0.14));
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
        hotSize = size * (config.turbineAR === 'small' ? 0.79 : config.turbineAR === 'large' ? 0.98 : 0.88);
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
      if (x < 0) hot.scale.x = -1;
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
      const inlet: XYZ = [x + Math.sign(x) * b * 0.28, y + hotSize * 0.94, hotZ];
      cyl(group, b * 0.15, b * 0.28, m.exhaustMetal, x + Math.sign(x) * b * 0.14, inlet[1], hotZ, 'x');
      route(
        group,
        'Turbocharger oil feed',
        [
          [x, y + size * 0.2, z + b * 0.3],
          [x - Math.sign(x) * b * 0.45, y + b * 0.55, z + b * 0.3],
          [Math.sign(x) * b * 0.53, b * 0.35, z * 0.55],
        ],
        b * 0.022,
        m.steel,
      );
      route(
        group,
        'Turbocharger gravity oil drain',
        [
          [x, y - size * 0.2, z + b * 0.3],
          [x - Math.sign(x) * b * 0.3, b * 0.05, z + b * 0.3],
          [Math.sign(x) * b * 0.6, -b * 0.3, z * 0.55],
        ],
        b * 0.05,
        m.dark,
      );
      const bank = layout.banked && layout.count === 2 ? (index ? layout.exhaustPorts.length - 1 : 0) : 0;
      const source = layout.exhaustPorts[bank];
      const split = config.turboArchitecture === 'twinscroll';
      if (split) {
        box(group, b * 0.16, b * 0.32, b * 0.43, m.exhaustMetal, ...inlet, true);
        box(group, b * 0.17, b * 0.33, b * 0.035, m.steel, ...inlet);
        const bankIndex = bank;
        for (const [laneIndex, laneSource] of layout.exhaustScrollPorts[bankIndex].entries()) {
          const lane = laneIndex ? 1 : -1;
          route(
            induction,
            `Separated twin-scroll runner ${laneIndex + 1}`,
            [
              laneSource,
              [x + Math.sign(x) * b, laneSource[1], laneSource[2]],
              [x + Math.sign(x) * b, inlet[1], hotZ + lane * b * 0.15],
              add(inlet, 0, 0, lane * b * 0.105),
            ],
            b * 0.085,
            m.exhaustMetal,
            'exhaust',
          );
          if (!index)
            for (const bankPorts of layout.exhaustScrollPorts.slice(1, layout.count === 1 ? undefined : -1)) {
              const otherSource = bankPorts[laneIndex];
              route(
                induction,
                `Opposite-bank separated scroll ${laneIndex + 1} crossover`,
                crossover(otherSource, laneSource, laneIndex),
                b * 0.085,
                m.exhaustMetal,
                'exhaust',
              );
            }
        }
      } else
        route(
          induction,
          'Exhaust collector to turbine inlet',
          [source, [x + Math.sign(x) * b * 0.9, source[1] + b * 0.3, source[2]], [x + Math.sign(x) * b * 0.95, inlet[1], hotZ], inlet],
          b * 0.14,
          m.exhaustMetal,
          'exhaust',
        );
      if (!split && layout.exhaustPorts.length > 1 && !index)
        for (const source2 of layout.exhaustPorts.slice(1, layout.count === 1 ? undefined : -1))
          route(induction, 'Opposite-bank turbine crossover', crossover(source2, source), b * 0.14, m.exhaustMetal, 'exhaust');
      if (config.turboArchitecture === 'vgt') {
        cyl(group, size * 0.21, b * 0.16, m.dark, x + size * 1.08, y + size * 0.1, hotZ);
        route(
          group,
          'VGT actuator linkage',
          [
            [x + size * 1.08, y + size * 0.1, hotZ],
            [x + size * 0.7, y + size * 0.5, hotZ],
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
        const seat: XYZ = [x + Math.sign(x) * (size + b * 0.23), y + size * 0.2, hotZ + b * 0.26];
        // Exhaust enters above the seat and leaves laterally into the downpipe.
        poppet(group, seat, 'gate');
        route(
          group,
          'Wastegate bypass around turbine wheel',
          [inlet, add(seat, 0, b * 0.2), seat, add(seat, 0, -b * 0.05), [x, y, hotZ + b * 0.36]],
          b * 0.064,
          m.exhaustMetal,
          'gate',
        );
      }
      const outlet: XYZ = [x, y, hotZ + b * 0.22];
      trace(group, 'exhaust', [
        inlet,
        [x, inlet[1], hotZ],
        [x - Math.sign(x) * hotSize * 0.6, y + hotSize * 0.42, hotZ],
        [x, y, hotZ],
        outlet,
      ]);
      const stop = Math.max(rear, hotZ + b * 1.25);
      const radius = b * { restrictive: 0.118, street: 0.145, performance: 0.162, race: 0.184 }[config.exhaustType];
      const yOut = -b * 0.6;
      let next = stop + b * 0.12;
      if (config.applicationType === 'car' && config.catalyst !== 'none') {
        const length = b * (config.catalyst === 'high_flow' ? 0.42 : 0.66);
        cyl(exhaust, radius * 1.48, length, m.exhaustMetal, x, yOut, next + length / 2, 'z');
        next += length + b * 0.08;
      }
      for (let s = 0; s < (config.silencerCount ?? 0); s++) {
        const size = Math.cbrt((config.silencerVolumeL ?? 8) / 8);
        const r = b * (0.18 + 0.117 * size),
          length = b * (0.33 + 0.48 * size);
        cyl(exhaust, r, length, m.steel, x, yOut, next + length / 2, 'z');
        for (const dz of [next, next + length]) cyl(exhaust, r + b * 0.014, b * 0.033, m.exhaustMetal, x, yOut, dz, 'z');
        next += length + b * 0.08;
      }
      const tail: XYZ = [x, yOut, next + b * (0.35 + 0.17 * (config.tailpipeLengthM ?? 1))];
      route(
        exhaust,
        'Turbine outlet to exhaust tailpipe',
        [outlet, [x, y, hotZ + b * 0.5], [x, yOut, stop], [x, yOut, stop + b * 0.1], tail],
        radius,
        m.exhaustMetal,
        'exhaust',
      );
      filter(cold.inlet, -1, size * 0.455);
    }
    if (config.turboArchitecture === 'sequential') {
      const a = layout.units[0].centre,
        c = layout.units[1].centre;
      const pivot: XYZ = layout.banked ? [0, -b * 1.6, rear + b * 0.55] : [c[0] + b * 0.8, b * 0.2, (a[2] + c[2]) / 2];
      const start = add(a, 0, -0.45 * b, 0.63 * b),
        end = add(c, 0, -0.45 * b, 0.63 * b);
      const path: XYZ[] = layout.banked ? [start, [a[0], pivot[1], rear], pivot, [c[0], pivot[1], rear], end] : [start, pivot, end];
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
    const centre: XYZ = [banked ? 0 : -b * 1.65, deck + b * (banked ? 1.68 : 1.85), 0];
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
    const intakeEnd = add(inlet, -b * 0.48, 0, b * 0.4);
    route(induction, 'Supercharger throttle inlet', [intakeEnd, add(inlet, 0, 0, b * 0.18), inlet], b * 0.18, m.aluminium, 'fresh');
    filter(intakeEnd, 1, b * 0.18);
    const outlet = add(centre, 0, -b * 0.41, screw ? -length * 0.32 : 0);
    box(induction, b * 0.65, b * 0.34, b * 0.45, m.aluminium, ...add(outlet, 0, b * 0.04), true);
    outletPoints.push(add(outlet, 0, 0, -b * 0.2));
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

  const positiveDisplacement = config.induction === 'supercharger' && config.blowerType !== 'centrifugal';
  const rearDrive = config.applicationType === 'plane' && config.induction === 'supercharger' && !positiveDisplacement;
  const chargeJoin: XYZ = outletPoints.length === 1 ? outletPoints[0] : [layout.units[0].centre[0], deck + b * 1.1, front - b * 0.88];
  if (outletPoints.length > 1)
    for (const source of outletPoints)
      route(
        induction,
        'Parallel compressor outlet merge',
        [source, add(source, 0, b * 0.48), [source[0], deck + b * 1.1, front - b * 0.68], chargeJoin],
        b * 0.15,
        m.aluminium,
        'hot',
      );
  const intakeJoin: XYZ = layout.intakePorts.length === 1 ? layout.intakePorts[0] : [0, deck + b * 0.65, front - b * 0.3];
  let finalCharge = chargeJoin;
  // Avoid the drive pulley and both belt runs at the front of the engine.
  // A positive-displacement blower discharges below, a volute upwards.
  function discharge(destination: XYZ): XYZ[] {
    if (rearDrive && plan.radial) return [chargeJoin, [-b * 1.12, 0, rear + b * 1.64], [0, -b * 1.1, rear + b * 1.5], destination];
    if (rearDrive) return [chargeJoin, [0, deck + b * 1.45, rear + b * 1.5], [0, deck + b * 1.45, front - b * 0.3], destination];
    if (positiveDisplacement) {
      const x = layout.banked ? b * 0.96 : -b * 2.15;
      return [chargeJoin, [x, chargeJoin[1], (chargeJoin[2] + front) / 2], [x, chargeJoin[1], front - b * 0.88], destination];
    }
    if (outletPoints.length > 1) return [chargeJoin, [chargeJoin[0], destination[1] + b * 0.48, front - b * 1.15], destination];
    const bend = add(chargeJoin, 0, b * 0.55);
    const approach: XYZ = [bend[0], bend[1], front - b * 0.9];
    return [chargeJoin, bend, approach, [approach[0], destination[1], front - b * 1.35], destination];
  }
  if (config.intercoolerType !== 'none') {
    const ic = part('intercooler', 0, new THREE.Vector3(0, 0, -b * 1.4));
    const water = config.intercoolerType === 'water_air',
      side = config.intercoolerType === 'sidemount';
    const width =
      b * (water ? 1.25 : side ? 1.25 : config.intercoolerType === 'large_fmic' ? 3.6 : 2.5) * (0.72 + 0.28 * config.icCoreSize);
    const centre: XYZ = water ? [0, deck + b * 0.85, front - b * 1.65] : [side ? -b * 2.8 : 0, b * 0.2, front - b * 1.5];
    ic.name = water
      ? 'Enclosed water-to-air charge cooler with coolant circuit'
      : `${side ? 'Side' : 'Front'}-mount air-to-air intercooler`;
    box(ic, width, b * (water ? 0.48 : 0.9), b * (water ? 1.15 : 0.36), m.aluminium, ...centre, true);
    if (water) {
      for (let fin = 0; fin < 9; fin++)
        box(ic, width * 0.8, b * 0.02, b * 0.85, m.dark, centre[0], centre[1] + (fin - 4) * b * 0.04, centre[2]);
      const coolantPorts: XYZ[] = [];
      for (const side of [-1, 1]) {
        cyl(ic, b * 0.06, b * 0.22, m.brass, centre[0] + side * width * 0.32, centre[1] + b * 0.35, centre[2]);
        coolantPorts.push([centre[0] + side * width * 0.32, centre[1] + b * 0.46, centre[2]]);
      }
      const coolantZ = centre[2] - b * 0.9,
        pump: XYZ = [centre[0] + b * 0.95, -b * 0.45, coolantZ];
      box(ic, b * 1.3, b * 0.65, b * 0.22, m.aluminium, centre[0], -b * 0.5, coolantZ, true);
      for (let row = 0; row < 8; row++)
        box(ic, b * 1.22, b * 0.015, b * 0.24, m.dark, centre[0], -b * 0.77 + row * b * 0.075, coolantZ);
      cyl(ic, b * 0.19, b * 0.3, m.dark, ...pump, 'z');
      const coolerIn: XYZ = [centre[0] + b * 0.68, -b * 0.5, coolantZ],
        coolerOut: XYZ = [centre[0] - b * 0.68, -b * 0.5, coolantZ];
      const pumpIn: XYZ = add(pump, 0, 0, -b * 0.15),
        pumpOut: XYZ = add(pump, 0, b * 0.19);
      route(
        ic,
        'Warm coolant return to low-temperature radiator',
        [
          coolantPorts[1],
          [centre[0] + b * 0.81, centre[1] + b * 0.62, coolantZ],
          [centre[0] + b * 0.68, b * 0.15, coolantZ],
          coolerIn,
        ],
        b * 0.045,
        m.rubber,
      );
      route(
        ic,
        'Low-temperature radiator to circulation pump',
        [coolerOut, [centre[0] - b, -b * 0.9, coolantZ - b * 0.3], pumpIn],
        b * 0.045,
        m.rubber,
      );
      route(
        ic,
        'Pumped coolant feed to charge cooler',
        [pumpOut, [centre[0], b * 0.25, coolantZ], [centre[0] - b * 0.86, centre[1] + b * 0.62, coolantZ], coolantPorts[0]],
        b * 0.045,
        m.rubber,
      );
    } else {
      for (let row = 0; row < 14; row++)
        box(ic, width * 0.85, b * 0.018, b * 0.38, m.dark, centre[0], centre[1] + b * (row / 16 - 0.4), centre[2]);
      for (const side of [-1, 1])
        box(ic, b * 0.19, b * 0.95, b * 0.43, m.aluminium, centre[0] + (side * width) / 2, centre[1], centre[2], true);
    }
    const sign = !layout.isTurbo && !layout.banked ? -1 : 1;
    const inPort: XYZ = add(centre, sign * (width / 2 + b * 0.09)),
      outPort: XYZ = add(centre, -sign * (width / 2 + b * 0.09));
    trace(ic, 'cooler', [inPort, outPort]);
    const entry = add(inPort, sign * b * 0.4);
    route(
      ic,
      water && positiveDisplacement ? 'Blower discharge to charge cooler' : 'Compressor hot-charge to intercooler',
      [...discharge(entry), inPort],
      b * 0.15,
      m.aluminium,
      'hot',
    );
    route(
      ic,
      'Intercooler cold-charge to intake manifold',
      [outPort, add(outPort, -sign * b * 0.37), [outPort[0] - sign * b * 0.45, intakeJoin[1], front - b * 0.85], intakeJoin],
      b * 0.15,
      m.aluminium,
      'cooled',
    );
    tubeCoupling(ic, inPort, b * 0.15, 'x');
    tubeCoupling(ic, outPort, b * 0.15, 'x');
    finalCharge = intakeJoin;
  } else {
    if (chargeJoin !== intakeJoin)
      route(induction, 'Compressor discharge to intake manifold', discharge(intakeJoin), b * 0.15, m.aluminium, 'hot');
    finalCharge = intakeJoin;
  }
  if (layout.intakePorts.length > 1)
    for (const target of layout.intakePorts)
      route(
        induction,
        'Charge distribution to bank plenum',
        [finalCharge, [target[0], finalCharge[1], front - b * 0.5], target],
        b * 0.14,
        m.aluminium,
        'cooled',
      );
  return layout;
}
