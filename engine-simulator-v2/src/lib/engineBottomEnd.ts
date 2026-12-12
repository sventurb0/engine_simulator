import * as THREE from 'three';
import type { AssemblyPlan, Cylinder } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';

type Context = Pick<InductionSceneContext, 'mesh' | 'cyl' | 'box' | 'moving' | 'materials'>;
type Profile = [number, number][];
// Cross-sections in (radius, axial distance). Lathe segments follow
// the axis of the bearing or barrel.
export function turned(profile: Profile, segments = 24, axis: 'z' | 'y' = 'z') {
  const geometry = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  return geometry;
}

function plate(points: Profile, width: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2);
}

export function bottomEnd(plan: AssemblyPlan, ctx: Context) {
  const {
    mesh,
    cyl,
    moving,
    materials: { steel, dark, brass },
  } = ctx;
  const { bore: b, radius: r, radial } = plan;
  const bearing = (parent: THREE.Group, inner: number, outer: number, width: number, y: number, z = 0) => {
    const h = width / 2;
    return mesh(
      parent,
      turned(
        [
          [inner, -h],
          [outer * 0.95, -h],
          [outer, -h * 0.82],
          [outer, h * 0.82],
          [outer * 0.95, h],
          [inner, h],
          [inner, -h],
        ],
        16,
      ),
      steel,
      0,
      y,
      z,
    );
  };

  // Each row has one journal per distinct throw, with the webs OUTSIDE the
  // bearing stack. Main journals stop at the cheeks, leaving room for the rod.
  function crank(shaft: THREE.Group, nose: number, tail: number) {
    const journals: { phase: number; start: number; end: number }[] = [];
    for (const c of [...plan.cylinders].sort((x, y) => x.z - y.z)) {
      if (radial && !c.master) continue;
      const half = b * (radial ? 0.183 : 0.09);
      const last = journals[journals.length - 1];
      if (last && c.z - last.end < b * 0.16 && Math.cos(c.throwPhase - last.phase) > 0.999999) {
        last.end = c.z + half;
      } else journals.push({ phase: c.throwPhase, start: c.z - half, end: c.z + half });
    }
    const web = b * (plan.bankOffset > 0.25 * b ? 0.068 : 0.108);
    let cursor = nose;
    const main = (end: number) => {
      if (end <= cursor) return;
      if (plan.rotating && end === tail) {
        mesh(
          shaft,
          turned([
            [0.082 * b, cursor],
            [0.165 * b, cursor],
            [0.165 * b, end],
            [0.082 * b, end],
            [0.082 * b, cursor],
          ]),
          steel,
        );
      } else cyl(shaft, b * 0.165, end - cursor, steel, 0, 0, (cursor + end) / 2, 'z');
    };
    for (const { phase, start, end } of journals) {
      main(start - web);
      const cheek = new THREE.Group();
      cheek.rotation.z = -phase;
      shaft.add(cheek);
      cyl(cheek, 0.14 * b, end - start, steel, 0, r, (start + end) / 2, 'z');
      const depth = Math.min(r * 0.75 + b * 0.19, r + b * 0.08);
      const profile: Profile = [
        [-0.19 * b, r + 0.06 * b],
        [-0.12 * b, r + 0.16 * b],
        [0.12 * b, r + 0.16 * b],
        [0.19 * b, r + 0.06 * b],
        [0.205 * b, 0],
        [0.36 * b, -depth * 0.58],
        [0.33 * b, -depth * 0.83],
        [0.18 * b, -depth],
        [-0.18 * b, -depth],
        [-0.33 * b, -depth * 0.83],
        [-0.36 * b, -depth * 0.58],
        [-0.205 * b, 0],
      ];
      for (const z of [start - web / 2, end + web / 2]) mesh(cheek, plate(profile, web), dark, 0, 0, z);
      cursor = end + web;
    }
    main(tail);
    shaft.userData.journals = journals;
  }

  function pistonAndRod(c: Cylinder, piston: THREE.Group, rod: THREE.Group) {
    const h = plan.pistonHeight / 2;
    // Hollow skirt, crown, separate compression and oil-control rings.
    mesh(
      piston,
      turned(
        [
          [0.41 * b, -h],
          [0.477 * b, -h],
          [0.49 * b, -h + 0.035 * b],
          [0.49 * b, h - 0.025 * b],
          [0.476 * b, h],
          [0, h],
          [0, h - 0.09 * b],
          [0.41 * b, h - 0.09 * b],
          [0.41 * b, -h],
        ],
        24,
        'y',
      ),
      steel,
    );
    for (const d of [0.064, 0.125, 0.192]) cyl(piston, b * 0.497, b * (d > 0.18 ? 0.04 : 0.023), dark, 0, h - d * b, 0, 'y', 24);
    for (const side of [-1, 1]) cyl(piston, b * 0.136, b * 0.265, steel, 0, 0, side * 0.304 * b, 'z', 14);
    cyl(piston, b * 0.082, b * 0.984, dark, 0, 0, 0, 'z', 14);
    const half = c.rodLength / 2;
    const link = radial && !c.master;
    const y0 = -half + (c.shoeRadius || (link ? 0.049 : radial ? 0.161 : 0.183) * b);
    const y1 = half - b * 0.102;
    const foot = b * (link ? 0.038 : 0.095);
    // Forged web and two raised flanges taper toward the small end.
    mesh(
      rod,
      plate(
        [
          [-foot, y0],
          [foot, y0],
          [b * 0.06, y1],
          [-b * 0.06, y1],
        ],
        0.065 * b,
      ),
      steel,
    );
    for (const sign of [-1, 1]) {
      const x = sign * foot,
        u = sign * b * 0.06,
        edge = sign * b * 0.021;
      mesh(
        rod,
        plate(
          [
            [x, y0],
            [u, y1],
            [u - edge, y1],
            [x - edge, y0],
          ],
          0.12 * b,
        ),
        steel,
      );
    }
    bearing(rod, 0.083 * b, 0.129 * b, 0.15 * b, half).name = 'Gudgeon pin eye';
    if (!radial) {
      bearing(rod, 0.141 * b, 0.222 * b, 0.164 * b, -half).name = 'Big end';
      for (const side of [-1, 1]) cyl(rod, 0.035 * b, 0.17 * b, steel, side * 0.208 * b, -half - 0.03 * b, 0, 'y', 6);
    } else if (c.master) {
      const outer = (plan.shoeRadii[0] || plan.knuckleRadius) + 0.081 * b;
      for (const side of [-1, 1]) bearing(rod, 0.141 * b, outer, 0.057 * b, -half, side * 0.122 * b);
      bearing(rod, 0.141 * b, 0.18 * b, 0.19 * b, -half);
      // Bridge the two master cheeks at the neck. The other links are
      // thinner and articulate in the clear space between these plates.
      ctx.box(rod, 0.111 * b, 0.255 * b, 0.214 * b, steel, 0, -half + 0.305 * b, 0);
      for (const other of plan.cylinders) {
        if (other.row !== c.row || other.master) continue;
        if (other.shoeRadius) continue;
        const pin = moving(rod);
        pin.userData.mechanism = 'knuckle-pin';
        pin.userData.cylinderIndex = other.index;
        pin.position.set(
          Math.sin(other.knuckleAngle) * plan.knuckleRadius,
          Math.cos(other.knuckleAngle) * plan.knuckleRadius - half,
          0,
        );

        cyl(pin, 0.038 * b, 0.316 * b, brass, 0, 0, 0, 'z', 12);
      }
      if (plan.cylinders.some((v) => v.shoeRadius > 0))
        for (const radius of plan.shoeRadii) {
          mesh(rod, new THREE.RingGeometry(radius - 0.028 * b, radius + 0.028 * b, 32), dark, 0, -half, -0.151 * b);
        }
    } else if (c.shoeRadius) {
      const shoe = moving(rod);
      shoe.userData.mechanism = 'sliding-shoe';
      shoe.userData.cylinderIndex = c.index;
      shoe.position.y = -half;
      mesh(
        shoe,
        new THREE.RingGeometry(c.shoeRadius - 0.025 * b, c.shoeRadius + 0.025 * b, 8, 1, Math.PI / 2 - 0.2, 0.4),
        brass,
        0,
        0,
        -0.154 * b,
      );
      cyl(shoe, b * 0.024, b * 0.255, brass, 0, c.shoeRadius, -0.027 * b, 'z', 10);
    } else bearing(rod, 0.039 * b, 0.072 * b, 0.12 * b, -half);
  }
  return { crank, pistonAndRod };
}
