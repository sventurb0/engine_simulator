import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';
import type { FlowKind } from './engineBoostEffects';

type P = [number, number, number];
type Route = (group: THREE.Group, name: string, points: P[], r: number, metal: THREE.MeshStandardMaterial, flow?: FlowKind) => unknown;

// A drawing consists of straight centre lines meeting at theoretical corners.
// Trim both legs of each elbow by the same distance and fit a tangent arc.
// This keeps long runs straight, prevents spline overshoot through the belt,
// and lets the airflow animation use the very same samples as the duct.
export function filletDuct(points: P[], radius: number): P[] {
  const v = points.map((p) => new THREE.Vector3(...p)).filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-6);
  const path: P[] = [points[0]];
  for (let i = 1; i < v.length - 1; i++) {
    const p = v[i],
      a = p.clone().sub(v[i - 1]),
      d = v[i + 1].clone().sub(p);
    const lenA = a.length(),
      lenD = d.length();
    a.normalize();
    d.normalize();
    const turn = a.angleTo(d);
    if (turn < 0.01) continue;
    const trim = Math.min(
      3 * radius * Math.tan(turn * 0.5),
      lenA * (i === 1 ? 0.81 : 0.47),
      lenD * (i === v.length - 2 ? 0.81 : 0.47),
    );
    const handle = (((trim * 4) / 3) * Math.tan(turn * 0.25)) / Math.tan(turn * 0.5);
    const arc = new THREE.CubicBezierCurve3(
      p.clone().addScaledVector(a, -trim),
      p.clone().addScaledVector(a, handle - trim),
      p.clone().addScaledVector(d, trim - handle),
      p.clone().addScaledVector(d, trim),
    );
    for (const pt of arc.getPoints(Math.max(2, Math.ceil(turn * 3.8)))) path.push(pt.toArray());
  }
  path.push(points[points.length - 1]);
  return path;
}

export function ductMesh(path: P[], rad: number, segments = 14) {
  const vectors = path.map((p) => new THREE.Vector3(...p));
  // Explicit sections at the tangency points. A single long straight
  // section should not consume most of a tube's tessellation budget.
  const faces: number[] = [],
    vertices: number[] = [];
  let n = new THREE.Vector3();
  for (let i = 0; i < vectors.length; i++) {
    const v = vectors[i],
      a = v
        .clone()
        .sub(vectors[i - 1] ?? v)
        .normalize(),
      d = (vectors[i + 1] ?? v).clone().sub(v).normalize();
    const forward = a.add(d).normalize();
    if (!i) n.set(Math.abs(forward.x) < 0.8 ? 1 : 0, Math.abs(forward.x) < 0.8 ? 0 : 1, 0);
    n.addScaledVector(forward, -n.dot(forward)).normalize();
    const cross = forward.clone().cross(n);
    for (let j = 0; j < segments; j++) {
      const angle = (2 * Math.PI * j) / segments;
      const q = v
        .clone()
        .addScaledVector(n, rad * Math.cos(angle))
        .addScaledVector(cross, rad * Math.sin(angle));
      vertices.push(q.x, q.y, q.z);
      if (i) {
        const k = i * segments + j,
          l = i * segments + ((j + 1) % segments);
        faces.push(k - segments, l - segments, k, k, l - segments, l);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}

export function buildCharge(
  config: SimConfig,
  plan: AssemblyPlan,
  ctx: InductionSceneContext,
  induction: THREE.Group,
  ports: P[],
  outlets: P[],
  route: Route,
) {
  const { bore: b, deck, bankCount } = plan;
  const { front, rear, box, cyl, part, mesh, materials: m } = ctx;
  const turbo = config.induction === 'turbo';
  const blower = !turbo && config.blowerType !== 'centrifugal';
  const aircraft = !turbo && config.applicationType === 'plane' && !blower;
  const direct = blower && bankCount <= 2;
  const side = config.intercoolerType === 'sidemount',
    water = config.intercoolerType === 'water_air';
  const cooled = config.intercoolerType !== 'none';
  const core = cooled ? part('intercooler', 0, new THREE.Vector3(0, 0, -b * 1.4)) : induction;
  const target: P = ports.length === 1 ? ports[0] : [0, deck + b * 0.85, front - b * 0.86];
  const xDir = turbo || blower ? 1 : -1;
  const add = ([x, y, z]: P, dx = 0, dy = 0, dz = 0): P => [x + dx * b, y + dy * b, z + dz * b];
  const trace = (group: THREE.Group, kind: FlowKind, points: P[], swept = false) => {
    (group.userData.flowPaths ??= []).push({ kind, points, swept });
  };
  const socket = (p: P, axis: 'x' | 'y' | 'z', dir: number, r: number) => {
    const q: P = [...p],
      i = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
    q[i] += dir * 0.133 * b;
    cyl(core, r * 1.1, 0.29 * b, m.rubber, ...q, axis, 16);
    for (const offset of [0.035, 0.237]) {
      q[i] = p[i] + dir * offset * b;
      cyl(core, r * 1.125, 0.035 * b, m.steel, ...q, axis, 16);
    }
  };
  const nameOut = 'Intercooler cold-charge to intake manifold';
  const nameIn = water && blower ? 'Blower discharge to charge cooler' : 'Compressor hot-charge to intercooler';
  const r = b * 0.223;
  // The full-diameter metal bend stops at a rubber sleeve on each coupling.
  function duct(name: string, points: P[], kind: FlowKind, rad = r) {
    const path = filletDuct(points, rad);
    const coolant = kind === 'cooler';
    const geo = ductMesh(path, rad, plan.radial || coolant ? 8 : 14);
    const rubber = coolant || (config.headerType === 'cast' && turbo && config.intercoolerType !== 'large_fmic');
    mesh(core, geo, rubber ? (coolant ? m.rubber : m.dark) : m.steel);
    if (!coolant) trace(core, kind, path, true);
    (core.userData.connections ??= []).push({ name, start: path[0], end: path[path.length - 1], path, radius: rad });
  }
  const q = outlets[0];
  const pad = direct ? target[1] : deck;
  const stacked = direct && (water || !cooled);
  const inFeed: P[] = [];
  const size = 0.78 + 0.27 * config.icCoreSize;
  // Blown engines have a short adapter between rotors and manifold.
  // Water-cooled versions sandwich the brick between the two castings.
  // External cores require a divided outlet and return adapter.
  if (direct) {
    const bottom = target[1],
      top = q[1],
      height = top - bottom;
    const depth = Math.min(plan.length * 0.77, 2.35 * b);
    const group = stacked ? core : induction;
    const y = (top + bottom) / 2;
    const adapter: P = [target[0], y, 0];
    box(group, 1.04 * b, height, depth, m.iron, ...adapter, true);
    for (const face of [top, bottom]) box(group, 1.13 * b, b * 0.061, depth + 0.08 * b, m.aluminium, target[0], face, 0);
    if (!stacked) {
      box(group, 1.065 * b, b * 0.04, depth + 0.01 * b, m.steel, ...adapter);
      // Two separate sockets face forwards on either side of the snout.
      const out = add(adapter, 0.29, 0.126, (-depth / b) * 0.5);
      const ret = add(adapter, -0.29, -0.126, (-depth / b) * 0.5);
      for (const p of [out, ret]) {
        cyl(group, 0.225 * b, 0.24 * b, m.aluminium, ...add(p, 0, 0, -0.1), 'z', 14);
        socket(p, 'z', -1, 0.2 * b);
      }
      outlets[0] = out;
      trace(group, 'hot', [q, [out[0], out[1], 0], out]);
      inFeed.push(ret, [ret[0], ret[1], 0], target);
    }
  }
  const external = cooled && !water;
  const airIntakes: P[] = [];
  let airOut: P = target;
  const twin = outlets.length === 2 && bankCount > 1 && !plan.radial;
  if (external) {
    // The tank plane sits forward of the longest crank pulley. Side cores
    // stand vertically alongside the belt, front cores span the lower apron.
    const span = (side ? 1.64 : config.intercoolerType === 'large_fmic' ? 4.66 : 3.65) * b * size;
    const high = (side ? 1.32 : twin ? 1.54 : 1.26) * b * size;
    const depth = 0.5 * b;
    const origin: P = side ? [xDir * 2.28 * b, 0.44 * b, front - 1.09 * b] : [0, (twin ? -0.67 : -0.52) * b, front - 1.94 * b];
    core.name = side ? 'Vertical side-mount intercooler' : 'Front charge-air cooler';
    const frame = new THREE.Group();
    core.add(frame);
    frame.position.set(...origin);
    if (side) frame.rotation.z = -Math.PI * 0.5 * xDir;
    const world = (u: number, v: number, w: number): P =>
      side ? [origin[0] + xDir * v, origin[1] - xDir * u, origin[2] + w] : [origin[0] + u, origin[1] + v, origin[2] + w];
    const lean = plan.radial;
    box(frame, span, high, depth, m.dark, 0, 0, 0);
    const rows = lean ? 9 : Math.round((14 * high) / b);
    for (let i = 0; i < rows; i++) box(frame, span, b * 0.033, depth + b * 0.028, m.aluminium, 0, high * ((i + 0.5) / rows - 0.5), 0);
    for (const s of [-1, 1]) {
      box(frame, span + 0.03 * b, 0.065 * b, depth + 0.048 * b, m.steel, 0, s * high * 0.5, 0);
      // Pressed tanks with a rounded outer weld, separate hose sockets.
      box(frame, 0.55 * b, high + 0.04 * b, 0.59 * b, m.aluminium, s * (span * 0.5 + 0.259 * b), 0, 0, !lean);
      box(frame, 0.044 * b, high + 0.08 * b, 0.616 * b, m.steel, s * span * 0.5, 0, 0);
      box(frame, 0.22 * b, 0.125 * b, 0.18 * b, m.iron, s * span * 0.39, -high * 0.5 - 0.071 * b, 0);
    }
    const ox = span / 2 + 0.263 * b;
    const inlet = world(xDir * ox, 0, 0.284 * b);
    const exit = side ? world(-xDir * ox, -high * 0.5, 0) : world(-xDir * ox, 0, 0.284 * b);
    if (twin && !side) {
      // Twin entry on the lower row, common cold rail above the core.
      for (const s of [1, -1]) {
        const p = world(s * ox, -high * 0.23, 0.284 * b);
        airIntakes.push(p);
        trace(core, 'cooler', [p, world(s * ox, -high * 0.23, 0), world(s * ox, high * 0.46, 0), world(0, high * 0.46, 0)]);
      }
      box(frame, span + 0.64 * b, 0.4 * b, 0.5 * b, m.aluminium, 0, high * 0.46, 0, true);
      airOut = world(0, high * 0.46, 0.25 * b);
    } else {
      airIntakes.push(inlet);
      airOut = exit;
      trace(core, 'cooler', [inlet, world(xDir * ox, 0, 0), world(-xDir * ox, 0, 0), exit]);
    }
    for (const p of airIntakes) socket(p, 'z', 1, twin && !side ? 0.187 * b : r);
    socket(airOut, side ? 'x' : 'z', side ? -xDir : 1, r);
  } else if (water) {
    const w = direct ? 1.065 * b : b * 1.54 * size,
      h = direct ? q[1] - pad : 0.79 * b,
      d = direct ? Math.min(plan.length * 0.77, 2.35 * b) : 0.86 * b;
    const centre: P = direct ? [target[0], (pad + q[1]) / 2, 0] : [target[0], target[1], target[2] - b * 1.02];
    if (!direct) {
      box(core, w, h, d, m.aluminium, ...centre, true);
      airOut = add(centre, 0, 0, (d / b) * 0.5);
      for (const sign of twin ? [1, -1] : [xDir]) {
        const hot = add(centre, ((sign * w) / b) * 0.5);
        airIntakes.push(hot);
        socket(hot, 'x', sign, r);
      }
      socket(airOut, 'z', 1, r);
    }
    for (let i = -2; i <= 2; i++) box(core, w + 0.025 * b, 0.035 * b, d + 0.024 * b, m.steel, ...add(centre, 0, (h / b) * i * 0.155));
    const cooler: P = [0, -0.74 * b, front - 1.41 * b];
    const pump = add(cooler, 1.42, 0, 0.18);
    box(core, 2.1 * b, 0.86 * b, 0.26 * b, m.dark, ...cooler);
    for (let i = -4; i <= 4; i++) box(core, 2.12 * b, 0.045 * b, 0.29 * b, m.aluminium, ...add(cooler, 0, 0.09 * i));
    cyl(core, 0.208 * b, 0.46 * b, m.dark, ...pump, 'y', 14);
    const lines: P[] = [];
    for (const sign of [-1, 1]) {
      const p = add(centre, ((sign * w) / b) * 0.32, 0, (-d / b) * 0.5);
      cyl(core, 0.075 * b, 0.205 * b, m.brass, ...add(p, 0, 0, -0.084), 'z', 10);
      lines.push(add(p, 0, 0, -0.17));
    }
    const offset = Math.max(1.28 * b, Math.abs(target[0]) + b * 0.52);
    const z = front - (direct ? 1.1 : 1.91) * b;
    const inlet = add(cooler, -1.05),
      outlet = add(cooler, 1.05);
    duct(
      'Warm coolant return to low-temperature radiator',
      [lines[0], [lines[0][0], lines[0][1], z], [-offset, lines[0][1] - 0.26 * b, z], [-offset, inlet[1], z], inlet],
      'cooler',
      0.045 * b,
    );
    duct('Low-temperature radiator to circulation pump', [outlet, add(pump, 0, -0.1)], 'cooler', 0.05 * b);
    duct(
      'Pumped coolant feed to charge cooler',
      [add(pump, 0, 0.23), [pump[0], lines[1][1] - 0.26 * b, z], [lines[1][0], lines[1][1], z], lines[1]],
      'cooler',
      0.045 * b,
    );
    if (stacked) trace(core, 'cooler', [q, target]);
  }
  // All targets are defined at their exterior mating faces. Never use an
  // arbitrary intermediate point above the camshaft as a shared junction.
  if (stacked) {
    const mid = add(target, 0, (q[1] - target[1]) / (2 * b));
    duct(water ? nameIn : 'Compressor discharge to intake manifold', [q, water ? mid : target], 'hot', 0.17 * b);
    if (water) duct(nameOut, [mid, target], 'cooled', 0.17 * b);
  } else if (airIntakes.length) {
    core.userData.chargeSockets = { inlets: airIntakes, outlet: airOut };
    // Two smaller branch tubes feed one larger pipe at the first common
    // station. A dual-entry core instead accepts both branches separately.
    const common = outlets.length === 2 && airIntakes.length === 1;
    const junction = water ? add(airIntakes[0], 0.78) : add(airIntakes[0], 0, 0, side ? 0.56 : 0.97);
    for (const [i, p] of outlets.entries()) {
      const dest = common ? junction : airIntakes[i];
      const s = Math.sign(p[0]) || 1;
      const run: P[] = [p];
      if (direct) {
        const x = bankCount === 1 ? -0.54 * b : 1.13 * b;
        const z = front - (side ? 0.29 : 0.98) * b;
        run.push(add(p, 0, 0, -0.46), [x, p[1], front + 0.48 * b], [x, p[1], z], [dest[0], p[1] - 0.56 * b, z], [dest[0], dest[1], z]);
      } else if (turbo) {
        if (water) {
          run.push(add(p, 0, 0.58), [p[0], p[1] + 0.8 * b, front + 0.32 * b], [p[0] - 0.37 * b * s, dest[1], dest[2]]);
        } else {
          const level = Math.min(p[1] - 0.63 * b, dest[1]);
          const clearance = Math.max(2.11 * b, Math.abs(p[0]));
          run.push([s * clearance, level, p[2]], [s * clearance, level, front + 0.77 * b]);
          if (!common && (plan.flat || level < dest[1] - 0.57 * b)) {
            run.push([s * clearance, dest[1], front - 0.66 * b]);
          }
        }
      } else {
        run.push(add(p, 0, 0.55), [p[0], p[1] + 0.55 * b, front - 1.02 * b], [dest[0], dest[1], front - 1.02 * b]);
      }
      if (!water && !direct && !common) run.push(add(dest, 0, 0, side ? 0.45 : 0.54));
      run.push(dest);
      duct(common ? 'Parallel compressor outlet merge' : nameIn, run, 'hot', direct ? 0.2 * b : outlets.length > 1 ? 0.187 * b : r);
    }
    if (common) {
      duct(nameIn, [junction, airIntakes[0]], 'hot');
      mesh(core, new THREE.SphereGeometry(r * 1.08, 14, 8), m.steel, ...junction);
    }
    const cold: P[] = [airOut];
    if (inFeed.length) {
      const ret = inFeed[0];
      const x = bankCount === 1 ? -2.65 * b : -1.13 * b;
      const z = front - (side ? 1.16 : 0.98) * b;
      if (side) cold.push([x, airOut[1], z]);
      else cold.push([airOut[0], airOut[1], z], [airOut[0], ret[1] - 0.6 * b, z]);
      cold.push([x, ret[1], z], [x, ret[1], front + 0.36 * b], add(ret, 0, 0, -0.46), ret);
      trace(induction, 'cooled', inFeed);
    } else if (!water) {
      const z = front - 0.85 * b;
      if (side) {
        if (Math.abs(target[1] - airOut[1]) > 0.97 * b) cold.push([target[0], airOut[1], airOut[2]]);
        cold.push([target[0], target[1], airOut[2]], target);
      } else {
        cold.push([airOut[0], airOut[1], z]);
        if (Math.abs(airOut[0] - target[0]) > 0.96 * b) cold.push([airOut[0], target[1], z]);
        cold.push([target[0], target[1], z], target);
      }
    } else cold.push(target);
    duct(nameOut, cold, 'cooled', direct ? 0.2 * b : r);
  } else {
    const merge = outlets.length === 2;
    const junction: P = [target[0], target[1], front - b];
    for (const p of outlets) {
      const via: P[] = [];
      if (aircraft && plan.radial) via.push([-1.18 * b, 0, rear + 1.64 * b], [0, -1.1 * b, rear + 1.5 * b]);
      else if (aircraft) via.push(add(p, 0, 0.63), [target[0], target[1], p[2]]);
      else if (turbo)
        via.push(add(p, 0, -0.54), [p[0], p[1] - 0.54 * b, front - b], [p[0], target[1], front - b], ...(merge ? [] : [junction]));
      else via.push(add(p, 0, 0.6), [p[0], target[1], front - 1.1 * b], [target[0], target[1], front - 1.1 * b]);
      duct(
        merge ? 'Parallel compressor outlet merge' : 'Compressor discharge to intake manifold',
        [p, ...via, merge ? junction : target],
        'hot',
        merge ? 0.187 * b : r,
      );
    }
    if (merge) {
      duct('Compressor discharge to intake manifold', [junction, target], 'hot');
      mesh(core, new THREE.SphereGeometry(r * 1.08, 14, 8), m.steel, ...junction);
    }
  }
  if (!direct && !plan.radial) socket(target, 'z', aircraft && !cooled ? 1 : -1, ports.length === 1 ? r : b * 0.176);
  if (ports.length > 1)
    for (const port of ports)
      route(
        induction,
        'Charge distribution to bank plenum',
        [target, [port[0], port[1], target[2]], port],
        b * 0.176,
        m.aluminium,
        'cooled',
      );
}
