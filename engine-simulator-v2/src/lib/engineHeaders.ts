import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, Cylinder } from './engineAssembly';
import type { Plumbing } from './enginePlumbing';
type Point = [number, number, number];

// Compute both halves of a joint from one datum in the cylinder head frame.
// Under a turbo the joint faces down in engine coordinates even on an angled
// bank. Otherwise a longitudinal outlet joins the front pipe just aft of the
// last cylinder. The third bank on a W has to clear its neighbour first.
export function headerEndpoints(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[]) {
  const { bore: b } = plan;
  const first = cylinders[0],
    last = cylinders[cylinders.length - 1];
  const centre = (first.z + last.z) / 2;
  const middle = plan.bankCount === 3 && first.angle === 0;
  const cast = config.headerType === 'cast',
    short = config.headerType === 'shorty';
  const turbo = config.induction === 'turbo';
  const height = portHeight(config, plan);
  const reach = cast ? 1.38 : short ? 1.58 : 1.84;
  const drop = cast ? 0.52 : short ? 0.77 : 1.16;
  const exhaust: Point = middle
    ? [1.12 * b, height - (turbo ? 0.52 : 0.17) * b, plan.length / 2 + 0.65 * b]
    : turbo
      ? [(reach + (config.turboFamily === 'large' ? 0.18 : 0)) * b, height - (plan.flat ? 0.14 : drop) * b, centre + 0.25 * b]
      : [
          (cast ? 1.17 : short ? 1.29 : 1.53) * b,
          height - (cast ? 0.3 : short ? 0.87 : plan.flat ? 0.65 : 1.67) * b,
          last.z + 0.2 * b,
        ];
  const scrolls: Point[] = [-1, 1].map((lane) => [exhaust[0], exhaust[1], exhaust[2] + lane * 0.15 * b]);
  const dual =
    turbo &&
    plan.bankCount === 1 &&
    cylinders.length > 1 &&
    config.turboArchitecture !== 'twinscroll' &&
    (config.turboCount === 2 || config.turboArchitecture === 'sequential');
  const parallel: Point[] = dual ? [-1, 1].map((index) => [exhaust[0], exhaust[1], centre + index * b * 1.06]) : [];
  return { exhaust, scrolls, parallel };
}

function portHeight(config: SimConfig, plan: AssemblyPlan) {
  const { bore: b, deck } = plan;
  return config.engineCycle === 'two' ? plan.rod - plan.radius + plan.pistonHeight / 2 + b * 0.15 : deck + 0.17 * b;
}
// Work in bore units relative to the port line. Sweeps end on defined axes
// rather than asking an interpolating spline to choose its bend at a flange.
export function buildHeaders(config: SimConfig, plan: AssemblyPlan, cylinders: Cylinder[], ctx: Plumbing) {
  const { headers, materials: m, cyl, box, mesh } = ctx;
  const { exhaust, scrolls, parallel } = headerEndpoints(config, plan, cylinders);
  const turbo = config.induction === 'turbo';
  const split = turbo && config.turboArchitecture === 'twinscroll';
  const stub = !turbo && config.applicationType === 'plane' && config.planeExhaust === 'stubs';
  const angle = Math.abs(cylinders[0].angle);
  const middle = plan.bankCount === 3 && angle === 0;
  const { bore: b } = plan;
  const y = portHeight(config, plan);
  const { headerType: kind } = config;
  const cast = kind === 'cast',
    short = kind === 'shorty';
  const paired = !parallel.length && kind === 'fourtwoone' && cylinders.length > 2 && !split && !middle;
  const metal = m.exhaustMetal;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const body = new THREE.Group();
  body.scale.setScalar(b);
  body.position.y = y;
  headers.add(body);
  const local = ([x, h, z]: Point) => v(x / b, (h - y) / b, z / b);
  const outlet = local(exhaust);
  const direction = turbo ? v(Math.sin(angle), -Math.cos(angle), 0) : v(0, 0, 1);
  const up = (p: THREE.Vector3, d: number) => p.clone().addScaledVector(direction, -d);
  const sorted = [...cylinders].sort((a, d) => a.firing - d.firing);
  const pairCount = Math.ceil(sorted.length / 2);

  function sweep(curve: THREE.Curve<THREE.Vector3>, r0: number, r1 = r0, n = 12) {
    const sides = cast ? 12 : 10;
    const g = new THREE.TubeGeometry(curve, n, r0, sides, false);
    if (r0 !== r1) {
      const pos = g.attributes.position;
      const centre = new THREE.Vector3(),
        vertex = new THREE.Vector3();
      for (let j = 1; j <= n; j++) {
        curve.getPointAt(j / n, centre);
        const scale = 1 + ((r1 / r0 - 1) * j) / n;
        for (let i = 0; i <= sides; i++) {
          const k = j * (sides + 1) + i;
          vertex.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(scale).add(centre);
          pos.setXYZ(k, vertex.x, vertex.y, vertex.z);
        }
      }
      g.computeVertexNormals();
    }
    mesh(body, g, metal);
  }

  // Compact paired bolt pads stop at the actual side face. The shorter
  // spigot also reaches the round heads of the air-cooled and hot-bulb sets.
  const round = config.visualModel?.cooling === 'air' || (config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb');
  const rx = round ? 0.55 : 0.71;
  const r = cast ? 0.156 : short ? 0.141 : 0.143;
  for (const c of cylinders) {
    const z = c.z / b;
    box(body, 0.08, 0.324, 0.528, metal, rx, 0, z, true);
    cyl(body, r + 0.021, 0.161, metal, rx + 0.018, 0, z, 'x', 14);
    for (const sign of [-1, 1]) cyl(body, 0.046, 0.057, m.steel, rx + 0.067, 0.066 * sign, z + sign * 0.207, 'x', 6);
    if (stub) {
      const tip = v(1.14, -0.118, z + 0.68);
      sweep(new THREE.CubicBezierCurve3(v(rx + 0.048, 0, z), v(1.09, 0, z), v(1.14, -0.118, z + 0.22), tip), 0.131, 0.122, 12);
      cyl(body, 0.111, 0.018, m.rubber, tip.x, tip.y, tip.z - 0.034, 'z', 14);
      cyl(body, 0.129, 0.036, metal, tip.x, tip.y, tip.z - 0.062, 'z', 14);
    }
  }
  if (stub) return;
  const dual = parallel.length > 0;
  const flanges = dual ? parallel : [exhaust];
  const channels = split ? scrolls : flanges;
  const channelOf = (c: Cylinder) =>
    dual ? Number(cylinders.indexOf(c) >= Math.ceil(cylinders.length / 2)) : sorted.indexOf(c) % channels.length;
  headers.userData.collectors = channels;
  if (split)
    headers.userData.scrollLanes = cylinders.map((c) => {
      const lane = sorted.indexOf(c) % 2;
      return { cylinder: c.index, lane, localPort: scrolls[lane] };
    });

  // Bolt and gasket faces are perpendicular to the actual turbine inlet.
  if (turbo) {
    for (const flange of flanges) {
      const joint = new THREE.Group();
      joint.position.copy(local(flange));
      joint.rotation.z = angle;
      body.add(joint);
      const d = split ? 0.76 : 0.59;
      box(joint, 0.54, 0.095, d, metal, 0, 0.049, 0, true);
      box(joint, 0.515, 0.014, d - 0.021, m.dark, 0, 0.002, 0);
      for (const dx of [-0.197, 0.197])
        for (const dz of [-1, 1]) cyl(joint, 0.043, 0.061, m.steel, dx, 0.12, dz * (d / 2 - 0.072), 'y', 6);
    }
  } else {
    cyl(body, 0.228, 0.082, metal, outlet.x, outlet.y, outlet.z - 0.041, 'z', 18);
    cyl(body, 0.237, 0.022, m.steel, outlet.x, outlet.y, outlet.z - 0.019, 'z', 18);
  }

  // An integral longitudinal gallery receives a short elbow from each
  // cylinder. Both outer branches sweep towards the throat. With a divided
  // turbine the two galleries run at different heights and stay separate.
  if (cast || middle) {
    for (const [lane, port] of channels.entries()) {
      const group = cylinders.filter((c) => channelOf(c) === lane);
      const tip = local(port);
      if (!group.length) continue;
      const x = middle ? 1.07 : turbo ? (split ? (lane ? 1.06 : 1.43) : 1.218) : 1.17;
      const h = split ? (lane ? -0.215 : 0.08) : turbo ? -0.108 : tip.y;
      const throat = v(x, h, tip.z);
      const radius = split ? 0.139 : 0.183;
      const primary = split ? 0.13 : 0.16;
      const line = new THREE.CurvePath<THREE.Vector3>();
      // Each end cylinder turns into the gallery. Construct one continuous
      // outside surface to avoid open seams between separate elbow meshes.
      const inlet = (z: number) => v(rx + 0.05, 0, z);
      const elbow = (z: number, sign: number, end: THREE.Vector3) => {
        const from = inlet(z);
        const controlA = v(x - 0.055, 0, z),
          controlB = v(x, h, z + 0.065 * sign);
        return sign > 0
          ? new THREE.CubicBezierCurve3(from, controlA, controlB, end)
          : new THREE.CubicBezierCurve3(end, controlB, controlA, from);
      };
      const first = group[0].z / b,
        last = group[group.length - 1].z / b;
      if (group.length === 1) {
        // A single or paired twin-turbo cylinder can feed a flange directly.
        const dx = Math.abs(tip.z - first);
        sweep(
          new THREE.CubicBezierCurve3(
            inlet(first),
            v(Math.min(tip.x, 1.22), 0, first),
            up(tip, Math.min(turbo ? 0.35 : 0.28, 0.16 + dx * 0.5)),
            tip,
          ),
          primary,
          radius,
          12,
        );
        continue;
      }
      const atFront = Math.min((tip.z - first) * 0.8, 0.52);
      const atRear = turbo ? Math.min((last - tip.z) * 0.8, 0.52) : 0;
      const frontJoin = throat.clone(),
        rearJoin = throat.clone();
      if (atFront > 0.06) {
        frontJoin.z = first + atFront;
        line.add(elbow(first, 1, frontJoin));
      }
      if (atRear > 0.06) rearJoin.z = last - atRear;
      if (frontJoin.distanceTo(rearJoin) > 0.001) line.add(new THREE.LineCurve3(frontJoin, rearJoin));
      if (atRear > 0.06) line.add(elbow(last, -1, rearJoin));
      sweep(line, radius, radius, Math.ceil(line.getLength() * 9));
      for (const c of group) {
        const z = c.z / b;
        if ((z === first && atFront > 0.06) || (z === last && atRear > 0.06)) continue;
        const d = THREE.MathUtils.clamp((tip.z - z) * 0.5, -0.23, 0.23);
        sweep(
          new THREE.CubicBezierCurve3(inlet(z), v(x - 0.2, 0, z), v(x - 0.14, h, z + d * 0.65), v(x - 0.02, h, z + d)),
          primary,
          radius * 0.87,
          9,
        );
      }
      if (turbo) {
        // Leave a little material over the T intersection, then flare to
        // the wider machined pad at the turbocharger mounting face.
        sweep(
          new THREE.CubicBezierCurve3(throat, throat.clone().addScaledVector(direction, 0.13), up(tip, 0.15), tip),
          radius * 0.9,
          split ? 0.139 : 0.211,
          9,
        );
      }
    }
    return;
  }
  // A rounded rectangular socket spans the whole bank of primary tubes
  // before lofting down to the circular secondary. This fills the valleys
  // between tangent tube walls and keeps a little overlap at both joints.
  function socket(start: THREE.Vector3, end: THREE.Vector3, cols: number, rows: number, rOut: number, spacing = 0.288) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 24, 1);
    const attr = g.attributes.position;
    const w = turbo ? v(Math.cos(angle), Math.sin(angle), 0) : v(1, 0, 0);
    const h = w.clone().cross(direction);
    const a = 0.161 + spacing * (cols - 1) * 0.5;
    const d = (split ? 0.145 : 0.161) + spacing * (rows - 1) * 0.5;
    const corner = (t: number) => Math.sign(t) * Math.pow(Math.abs(t), 0.5);
    const p = new THREE.Vector3();
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i),
        z = attr.getZ(i);
      if (attr.getY(i) > 0)
        p.copy(end)
          .addScaledVector(w, rOut * x)
          .addScaledVector(h, rOut * z);
      else
        p.copy(start)
          .addScaledVector(direction, -0.042)
          .addScaledVector(w, a * corner(x))
          .addScaledVector(h, d * corner(z));
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    g.computeVertexNormals();
    mesh(body, g, metal);
  }

  // A longitudinal bundle uses staggered socket rows. The earliest cylinders
  // turn onto the lowest tracks so runners from the next ports can pass above
  // them. On a 4-2-1 each firing pair has its own two-into-one secondary.
  const nj = paired ? pairCount : channels.length;
  for (let lane = 0; lane < nj; lane++) {
    const group = cylinders.filter((c) => (paired ? sorted.indexOf(c) % nj : channelOf(c)) === lane);
    if (!group.length) continue;
    const tip = paired ? outlet : local(channels[lane]);
    const track = (turbo && paired ? -1 : 1) * (lane - (nj - 1) * 0.5);
    const target = up(tip, paired ? (turbo ? 0.56 : 0.68) : 0.33);
    if (paired) target.x += 0.43 * track;
    if (split) {
      target.z += track * 0.44;
      target.y -= track * 0.12;
      target.x -= track * 0.06;
    }
    const cols = split ? group.length : Math.ceil(group.length / 2);
    const rows = Math.ceil(group.length / cols);
    for (const [i, c] of group.entries()) {
      const z = c.z / b;
      const f = group.length === 1 ? 0.5 : i / (group.length - 1);
      const p0 = v(rx + 0.05, 0, z);
      const exit = target.clone();
      const extra = kind === 'equal' ? 0.47 * f : kind === 'unequal' ? 0.23 * (i % 2) : 0;
      const path = new THREE.CurvePath<THREE.Vector3>();
      if (!turbo) {
        // The last runner loops slightly forward so its final turn can
        // meet the same axial tangent as the earlier primaries.
        const col = i % cols,
          row = Math.floor(i / cols);
        exit.x += (col - (cols - 1) / 2) * 0.288;
        exit.y += (group.length > 1 ? row - 0.5 : 0) * 0.288;
        const turn = short || plan.flat ? 0.35 : 0.64;
        const bend = v(exit.x + extra, -turn, Math.min(z + 0.07 - extra, exit.z - turn - 0.16));
        const section = bend.clone();
        section.y = exit.y;
        section.x = exit.x;
        section.z = Math.min(bend.z + turn + 0.17, exit.z - 0.05);
        const rise = Math.abs(exit.y - bend.y);
        const takeoff = p0.clone();
        takeoff.x += 0.45 * (bend.x - p0.x);
        const shoulder = bend.clone();
        shoulder.y += turn;
        const approach = bend.clone();
        approach.y -= rise * 0.63;
        const heel = section.clone();
        heel.z -= 0.54 * (section.z - bend.z);
        path.add(new THREE.CubicBezierCurve3(p0, takeoff, shoulder, bend));
        path.add(new THREE.CubicBezierCurve3(bend, approach, heel, section));
        path.add(new THREE.LineCurve3(section, exit));
      } else {
        // On a turbo the same staggered bundle turns onto the flange axis,
        // with the outermost primary of each half furthest from the head.
        const outer = Math.abs(f - 0.5) * 2;
        const col = split ? i : i < cols ? cols - 1 - i : i - cols;
        const offset = (col - (cols - 1) / 2) * 0.304;
        exit.x += Math.cos(angle) * offset;
        exit.y += Math.sin(angle) * offset;
        exit.z += rows > 1 ? (i >= cols ? 0.144 : -0.144) : 0;
        const sweepZ = exit.z - z;
        const bend = v(
          Math.max(1.12, exit.x - 0.22 + (outer > 0.7 ? extra : 0) + offset * 1.95),
          -0.13 - 0.31 * (1 - outer),
          z + 0.5 * sweepZ,
        );
        if (split) {
          bend.x -= track * 0.45;
          bend.y -= track * 0.59;
        }
        if (plan.flat) {
          bend.x = 1.12 + extra * 0.55;
          bend.y = 0.15 + offset + extra * 0.33;
        }
        const tangent = exit
          .clone()
          .sub(p0)
          .normalize()
          .multiplyScalar(Math.min(0.36, 0.35 * bend.distanceTo(exit)));
        path.add(new THREE.CubicBezierCurve3(p0, v(1.1, 0, z), bend.clone().sub(tangent), bend));
        path.add(new THREE.CubicBezierCurve3(bend, bend.clone().add(tangent), up(exit, 0.18), exit));
      }
      const primaryRadius = turbo ? 0.125 : 0.132;
      sweep(path, primaryRadius, primaryRadius, short ? 17 : 25);
    }

    if (paired) {
      const end = up(tip, 0.24);
      const neck = up(target, turbo ? -0.17 : -0.24);
      end.x += track * 0.347;
      socket(target, neck, cols, rows, 0.159);
      sweep(new THREE.CubicBezierCurve3(neck, up(neck, -0.06), up(end, 0.06), end), 0.159, 0.158, 5);
    } else socket(target, tip, cols, rows, split ? 0.135 : 0.193, turbo ? 0.304 : 0.288);
  }
  if (paired) socket(up(outlet, 0.24), outlet, pairCount, 1, 0.19, 0.347);
}
