import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import { TAU, type AssemblyPlan, type PartId } from './engineAssembly';
import { turned } from './engineBottomEnd';
import type { InductionSceneContext as Context } from './engineInductionScene';
import { engineProfile } from './engineProfiles';

type Wheel = { x: number; y: number; r: number };
type Material = THREE.MeshStandardMaterial;

// All local coordinates below use one bore as their unit. The part transforms
// own the scaling so even a moving pulley keeps a single rigid transform.
function assembly(ctx: Context, plan: AssemblyPlan, id: PartId, name: string) {
  const parent = ctx.part(id);
  parent.scale.setScalar(plan.bore);
  parent.userData.accessory = name;
  return parent;
}

function line(ctx: Context, parent: THREE.Group, points: number[][], radius: number, material: Material, steps = 8) {
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  ctx.mesh(parent, new THREE.TubeGeometry(path, steps, radius, 5), material);
}

function bearings(plan: AssemblyPlan, ctx: Context) {
  const parent = assembly(ctx, plan, 'crank', 'main-bearings');
  const {
    mesh,
    box,
    cyl,
    materials: { steel, iron, brass },
  } = ctx;
  const n = plan.radial ? plan.rows : plan.perBank;
  parent.userData.stations = n + 1;
  for (let i = 0; i <= n; i++) {
    const z = ((i - n * 0.5) * plan.pitch) / plan.bore;
    // The shortest mains are between split throws. Leave room for both webs.
    mesh(
      parent,
      turned(
        [
          [0.169, -0.074],
          [0.21, -0.074],
          [0.21, 0.074],
          [0.169, 0.074],
          [0.169, -0.074],
        ],
        16,
      ),
      brass,
      0,
      0,
      z,
    );
    if (plan.radial) continue;
    const cap = new THREE.LatheGeometry(
      [
        [0.207, -0.069],
        [0.269, -0.069],
        [0.291, -0.045],
        [0.291, 0.045],
        [0.269, 0.069],
        [0.207, 0.069],
        [0.207, -0.069],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      12,
      -Math.PI / 2,
      Math.PI,
    );
    mesh(parent, cap.rotateX(Math.PI / 2), iron, 0, 0, z);
    for (const sign of [-1, 1]) {
      box(parent, 0.211, 0.13, 0.14, iron, sign * 0.318, -0.065, z);
      box(parent, 0.21, 0.16, 0.14, iron, sign * 0.318, 0.084, z);
      cyl(parent, 0.051, 0.057, steel, sign * 0.352, -0.157, z, 'y', 6);
    }
  }
}

// For each span, n·(B-A)=rA-rB. Following those external tangent normals
// counterclockwise gives the exact wrap on each different-sized pulley.
function belt(wheels: Wheel[]) {
  const angles = wheels.map(({ x, y, r }, i) => {
    const next = wheels[(i + 1) % wheels.length];
    return Math.atan2(next.y - y, next.x - x) - Math.acos((r - next.r) / Math.hypot(next.x - x, next.y - y));
  });
  const vertices: number[] = [],
    indices: number[] = [];
  wheels.forEach(({ x, y, r }, i) => {
    const start = angles[(i + wheels.length - 1) % wheels.length];
    const arc = (angles[i] - start + TAU) % TAU;
    const segments = Math.ceil(arc * 8);
    for (let j = 0; j <= segments; j++) {
      const a = start + (arc * j) / segments,
        dx = Math.cos(a),
        dy = Math.sin(a);
      for (const [dr, dz] of [
        [0, -0.018],
        [0.019, -0.018],
        [0.019, 0.018],
        [0, 0.018],
      ])
        vertices.push(x + dx * (r + dr), y + dy * (r + dr), dz);
    }
  });
  const count = vertices.length / 3;
  for (let i = 0; i < count; i++) {
    const j = i % 4 === 3 ? i - 3 : i + 1,
      k = (i + 4) % count,
      l = (j + 4) % count;
    indices.push(i, k, j, j, k, l);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

function carDrive(plan: AssemblyPlan, ctx: Context, half: number, water: boolean) {
  const parent = assembly(ctx, plan, 'block', 'accessory-drive');
  const {
    box,
    mesh,
    cyl,
    moving,
    materials: { steel, aluminium, dark, rubber, brass },
  } = ctx;
  const z = ctx.front / plan.bore - 0.04;
  const crank = { x: 0, y: 0, r: 0.38 },
    alt = { x: half + 0.49, y: plan.flat ? -1.12 : -0.59, r: 0.168 };
  const pump = { x: plan.bankCount === 1 || plan.flat ? 0 : -0.57, y: 0.94, r: 0.284 };
  function driven({ x, y, r }: Wheel, role: string) {
    const hub = moving(parent);
    hub.position.set(x, y, z);
    hub.userData.role = role;
    hub.userData.radius = r;
    ctx.updates.push((angle) => {
      hub.rotation.z = (-angle * crank.r) / r;
    });
    mesh(
      hub,
      turned(
        [
          [0.04, -0.043],
          [r + 0.016, -0.043],
          [r + 0.016, -0.025],
          [r, -0.025],
          [r, 0.025],
          [r + 0.016, 0.025],
          [r + 0.016, 0.043],
          [0.04, 0.043],
        ],
        24,
      ),
      dark,
    );
    cyl(hub, 0.071, 0.243, steel, 0, 0, 0.057, 'z', 14);
    cyl(hub, 0.052, 0.033, steel, 0, 0, -0.079, 'z', 6);
    for (let i = 0; i < 4; i++)
      cyl(hub, 0.018, 0.017, steel, Math.cos((i * Math.PI) / 2) * r * 0.69, Math.sin((i * Math.PI) / 2) * r * 0.69, -0.05, 'z', 6);
    return hub;
  }
  mesh(parent, belt(water ? [crank, alt, pump] : [crank, alt]), rubber, 0, 0, z);
  const fan = driven(alt, 'alternator');
  // Cast end shields straddle a laminated stator. Open fan sits on the
  // spindle between the front shield and the belt sheave.
  const { x, y } = alt;
  mesh(
    parent,
    turned(
      [
        [0.07, 0.164],
        [0.334, 0.164],
        [0.41, 0.235],
        [0.41, 0.377],
        [0.384, 0.38],
        [0.384, 0.54],
        [0.405, 0.54],
        [0.405, 0.7],
        [0.34, 0.76],
        [0, 0.76],
      ],
      24,
    ),
    aluminium,
    x,
    y,
    z,
  );
  cyl(parent, 0.393, 0.137, dark, x, y, z + 0.462, 'z', 24);
  for (let i = 0; i < 14; i++) {
    const a = (TAU * i) / 14,
      dx = Math.cos(a),
      dy = Math.sin(a);
    box(parent, 0.129, 0.062, 0.016, dark, x + 0.247 * dx, y + 0.247 * dy, z + 0.16).rotation.z = a;
    box(parent, 0.021, 0.075, 0.099, dark, x + 0.408 * dx, y + 0.408 * dy, z + 0.301).rotation.z = a;
    box(fan, 0.191, 0.022, 0.069, steel, 0.208 * dx, 0.208 * dy, 0.107).rotation.z = a + 0.46;
  }
  cyl(fan, 0.135, 0.031, steel, 0, 0, 0.09, 'z', 20);
  // Boxer barrels occupy both sides of the crankcase. Their accessories
  // hang from the sump flange on dropped stays.
  if (plan.flat) box(parent, 0.17, 0.72, 0.29, aluminium, half - 0.024, -0.946, z + 0.535);
  for (const offset of [-0.15, 0.15]) {
    box(parent, 0.37, 0.127, 0.33, aluminium, half + 0.064, y + offset, z + 0.535);
    cyl(parent, 0.046, 0.104, steel, half + 0.096, y + offset, z + 0.34, 'z', 6);
  }
  if (water) {
    driven(pump, 'coolant-pump');
    const { x: px, y: py } = pump;
    mesh(
      parent,
      turned(
        [
          [0.06, 0.125],
          [0.14, 0.125],
          [0.229, 0.224],
          [0.267, 0.237],
          [0.267, 0.34],
          [0.3, 0.34],
          [0.3, 0.385],
          [0, 0.385],
        ],
        20,
      ),
      aluminium,
      px,
      py,
      z,
    );
    box(parent, 0.39, 0.68, 0.112, aluminium, px, py - 0.245, z + 0.421, true);
    for (const side of [-1, 1]) cyl(parent, 0.041, 0.06, steel, px + side * 0.202, py - 0.138, z + 0.245, 'z', 6);
    const bank = plan.cylinders.reduce((a, b) => (a.angle <= b.angle ? a : b));
    const h = plan.barrelBase / plan.bore + 0.49,
      tx = h * Math.sin(bank.angle),
      ty = h * Math.cos(bank.angle);
    const targetZ = bank.z / plan.bore - 0.493;
    const elbow = px - 0.39;
    line(
      ctx,
      parent,
      [
        [px - 0.14, py, z + 0.29],
        [elbow, py, z + 0.29],
        [elbow - 0.13, ty, z + 0.243],
        [tx, ty, z + 0.239],
        [tx, ty, targetZ],
      ],
      0.08,
      rubber,
      13,
    );
    cyl(parent, 0.102, 0.106, aluminium, tx, ty, targetZ - 0.026, 'z', 14);
    cyl(parent, 0.093, 0.044, steel, px - 0.289, py, z + 0.29, 'x', 14);
  }
  // The block's filter boss has a machined seat and a rolled can seam.
  const drop = plan.flat ? 0.403 : 0;
  const fx = -half - 0.212,
    fz = z + 1.07;
  box(parent, 0.55, 0.21, 0.41, aluminium, -half - 0.143, -0.382 - drop, fz, true);
  cyl(parent, 0.248, 0.065, steel, fx, -0.509 - drop, fz, 'y', 20);
  mesh(
    parent,
    turned(
      [
        [0, -0.67],
        [0.187, -0.67],
        [0.224, -0.636],
        [0.224, -0.091],
        [0.242, -0.084],
        [0.242, -0.05],
        [0.226, -0.049],
        [0.226, 0],
      ],
      20,
      'y',
    ),
    dark,
    fx,
    -0.53 - drop,
    fz,
  );
  cyl(parent, 0.095, 0.038, brass, fx, -1.211 - drop, fz, 'y', 6);
}

// A side-mounted pump with an enclosed drive leaves the propeller shaft and
// marine flywheel free. Its delivery line terminates on the last water jacket.
function servicePump(plan: AssemblyPlan, ctx: Context, half: number) {
  const parent = assembly(ctx, plan, 'block', 'service-pump');
  const {
    box,
    cyl,
    mesh,
    materials: { iron, brass, steel },
  } = ctx;
  const x = -half - 0.195,
    y = plan.flat ? -0.951 : -0.155,
    z = plan.length / (2 * plan.bore) - 0.346;
  box(parent, plan.flat ? 0.605 : 0.414, 0.515, 0.483, iron, -half - 0.101, y, z, true);
  mesh(
    parent,
    turned(
      [
        [0, -0.131],
        [0.197, -0.131],
        [0.257, -0.064],
        [0.257, 0.034],
        [0.228, 0.085],
        [0.228, 0.114],
        [0, 0.114],
      ],
      22,
    ).rotateY(Math.PI / 2),
    brass,
    x - 0.139,
    y,
    z,
  );
  for (let i = 0; i < 6; i++)
    cyl(parent, 0.028, 0.048, steel, x - 0.278, y + 0.172 * Math.cos((i * TAU) / 6), z + 0.172 * Math.sin((i * TAU) / 6), 'x', 6);
  const last = plan.cylinders.reduce((a, b) => (a.angle < b.angle ? a : b));
  const h = plan.barrelBase / plan.bore + 0.392;
  const tx = h * Math.sin(last.angle) - 0.625 * Math.cos(last.angle);
  const ty = h * Math.cos(last.angle) + 0.625 * Math.sin(last.angle);
  line(
    ctx,
    parent,
    [
      [x - 0.157, y - 0.151, z],
      [x - 0.157, y - 0.384, z],
      [x - 0.157, y - 0.418, z - 0.31],
      [x - 0.157, plan.flat ? -0.913 : Math.min(ty, 0.251), z - 0.31],
      [tx - 0.178 * Math.cos(last.angle), ty + 0.178 * Math.sin(last.angle), last.z / plan.bore],
      [tx, ty, last.z / plan.bore],
    ],
    0.046,
    brass,
    18,
  );
  cyl(parent, 0.083, 0.136, steel, tx, ty, last.z / plan.bore, 'x', 6).rotation.z = -last.angle + Math.PI / 2;
}

function radialHarness(plan: AssemblyPlan, ctx: Context) {
  const parent = assembly(ctx, plan, 'fuel', 'ignition-harness');
  const {
    mesh,
    cyl,
    box,
    materials: { dark, brass, rubber },
  } = ctx;
  const deck = plan.deck / plan.bore;
  const radius = Math.min(plan.barrelBase / plan.bore - 0.147, 0.918);
  parent.userData.leads = plan.count;
  for (let row = 0; row < plan.rows; row++) {
    const aft = row > 0 || plan.rows === 1;
    const face = aft ? ctx.rear / plan.bore - 0.128 : ctx.front / plan.bore + 0.112;
    mesh(parent, new THREE.TorusGeometry(radius, 0.049, 5, 28), dark, 0, 0, face);
    for (const c of plan.cylinders.filter((c) => c.row === row)) {
      const bank = new THREE.Group();
      bank.rotation.z = -c.angle;
      parent.add(bank);
      const z = c.z / plan.bore;
      // Follow the plug's existing 36° axis through its boot before turning.
      line(
        ctx,
        bank,
        [
          [-0.598, deck + 0.205, z + 0.436],
          [-0.704, deck + 0.205, z + 0.509],
          [-0.63, deck - 0.19, face],
          [-0.442, deck * 0.598, face],
          [-0.244, radius - 0.03, face],
        ],
        0.023,
        rubber,
        8,
      );
      cyl(bank, 0.044, 0.107, brass, -0.245, radius - 0.016, face, 'y', 6);
    }
    box(parent, 0.23, 0.166, 0.224, dark, 0, radius, face + (aft ? -0.078 : 0.078));
  }
}

function ignition(config: SimConfig, plan: AssemblyPlan, ctx: Context) {
  const parent = assembly(ctx, plan, 'fuel', 'ignition-harness');
  const {
    box,
    cyl,
    materials: { steel, dark, rubber, brass },
  } = ctx;
  const deck = plan.deck / plan.bore;
  const top = deck + (config.engineCycle === 'two' ? 0.54 : config.valvetrainLayout === 'ohv' ? 0.845 : 1.05);
  const air = config.visualModel?.cooling === 'air';
  const overhead = !air && config.engineCycle !== 'two' && config.valvetrainLayout === 'dohc' && config.valvesPerCylinder > 1;
  const period =
    config.applicationType !== 'car' ||
    config.injectionType === 'carb' ||
    config.injectionType === 'tbi' ||
    config.visualModel?.style === 'period';
  parent.userData.leads = plan.count;
  for (let i = 0; i < plan.bankCount; i++) {
    const bank = new THREE.Group();
    parent.add(bank);
    const row = plan.cylinders.filter((c) => c.bank === i);
    bank.rotation.z = -row[0].angle;
    const sign = air ? -1 : row[0].angle < 0 ? -1 : 1;
    const x = overhead ? -0.232 : sign * 0.391;
    const y = top + 0.093;
    const first = row[0].z / plan.bore,
      last = row[row.length - 1].z / plan.bore;
    cyl(bank, 0.041, last - first + 0.569, rubber, x, y, (first + last) / 2 + 0.135, 'z', 10);
    if (period) {
      cyl(bank, 0.147, 0.24, dark, x, top + 0.015, last + 0.43, 'y', 16);
      cyl(bank, 0.153, 0.04, brass, x, top + 0.075, last + 0.43, 'y', 16);
      cyl(bank, 0.069, 0.054, rubber, x, top + 0.146, last + 0.43, 'y', 10);
    } else box(bank, 0.166, 0.141, 0.223, dark, x, top + 0.048, last + 0.397);
    for (const c of row) {
      const z = c.z / plan.bore;
      if (overhead) {
        cyl(bank, 0.061, 0.848, dark, 0, top - 0.365, z, 'y', 10);
        cyl(bank, 0.103, 0.097, steel, 0, top + 0.025, z, 'y', 12);
        box(bank, 0.174, 0.115, 0.234, rubber, 0, top + 0.121, z);
        line(
          ctx,
          bank,
          [
            [0, top + 0.137, z],
            [x * 0.58, top + 0.137, z],
            [x, y, z + 0.091],
          ],
          0.026,
          dark,
          4,
        );
      } else {
        let terminal = [-0.598, deck + 0.205, z + 0.436];
        if (!air) {
          cyl(bank, 0.071, 0.131, steel, sign * 0.681, deck + 0.203, z - 0.322, 'x', 6);
          cyl(bank, 0.05, 0.125, brass, sign * 0.769, deck + 0.203, z - 0.322, 'x', 10);
          terminal = [sign * 0.825, deck + 0.203, z - 0.322];
        }
        const exitZ = terminal[2];
        line(
          ctx,
          bank,
          [
            terminal,
            [sign * 0.891, deck + 0.266, exitZ],
            [sign * 0.722, top - 0.017, exitZ],
            [sign * 0.547, top + 0.163, z + 0.043],
            [x, y, z],
          ],
          0.034,
          rubber,
        );
        box(bank, 0.121, 0.124, 0.154, dark, x, top + 0.057, z);
      }
      box(bank, 0.104, 0.115, 0.051, steel, x, top + 0.053, z - 0.106);
    }
  }
}

export function buildAccessories(config: SimConfig, plan: AssemblyPlan, ctx: Context) {
  bearings(plan, ctx);
  if (plan.radial) {
    if (!config.dieselId) radialHarness(plan, ctx);
    return;
  }
  const half = Math.max(
    0.745,
    plan.radius / plan.bore + 0.265,
    ...plan.cylinders.map((c) => (Math.abs(Math.sin(c.angle)) * plan.barrelBase) / plan.bore + 0.62 * Math.abs(Math.cos(c.angle))),
  );
  const hot = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const water = config.visualModel?.cooling !== 'air';
  if (config.applicationType === 'car') carDrive(plan, ctx, half, water);
  else if (water) servicePump(plan, ctx, half);
  if (!config.dieselId && !hot && !engineProfile(config)) ignition(config, plan, ctx);
}
