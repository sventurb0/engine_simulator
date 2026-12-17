import {timingPlane} from './clearance';
import { engineProfile } from './engineProfiles';
import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import { TAU, cylinderCycle, valveEvent, valveLayout, valveLift, type AssemblyPlan, type Cylinder } from './engineAssembly';
import type { InductionSceneContext } from './engineInductionScene';

type HeadContext = Pick<InductionSceneContext, 'mesh' | 'moving' | 'cyl' | 'box' | 'front' | 'rear' | 'updates' | 'materials'>;
type Wheel = { x: number; y: number; radius: number };
const V = THREE.Vector3;

// The external tangent of two pulleys is where their support functions agree.
// A sampled outer envelope keeps the straight runs tangent even on offset banks.
function beltContour(wheels: Wheel[], offset: number) {
  const loop: THREE.Vector2[] = [];
  let previous: Wheel | undefined;
  for (let i = -1; i <= 80; i++) {
    const a = (TAU * i) / 80,
      x = Math.cos(a),
      y = Math.sin(a);
    const support = (w: Wheel) => w.x * x + w.y * y + w.radius;
    const contact = wheels.reduce((left, right) => (support(left) > support(right) ? left : right));
    const point = (w: Wheel) => new THREE.Vector2(w.x + x * (w.radius + offset), w.y + y * (w.radius + offset));
    if (previous && previous !== contact) loop.push(point(previous));
    if (i >= 0) loop.push(point(contact));
    previous = contact;
  }
  return loop;
}

function timingDrive(
  ctx: HeadContext,
  config: SimConfig,
  gear: THREE.Group,
  b: number,
  cams: Wheel[],
  z: number,
  otherEnd: number,
  mirrored: boolean,
) {
  const {
    moving,
    mesh,
    cyl,
    materials: { steel, dark, rubber, brass },
    updates,
  } = ctx;
  const direction = mirrored ? 1 : -1;
  function wheel({ x, y, radius }: Wheel, ratio: number, depth: number) {
    const member = moving(gear);
    member.userData.mechanism = ratio === 1 ? 'crank-sprocket' : ratio < 0 ? 'idler' : 'cam-sprocket';
    member.position.set(x, y, depth);
    cyl(member, radius, b * 0.052, dark, 0, 0, 0, 'z', 32);
    cyl(member, radius * 0.82, b * 0.056, steel, 0, 0, 0, 'z', 24);
    cyl(member, radius * 0.32, b * 0.068, dark, 0, 0, 0, 'z', 6);
    for (let n = 0; n < 6; n++) {
      const a = (TAU * n) / 6;
      cyl(
        member,
        radius * 0.17,
        b * 0.058,
        n === 0 ? brass : dark,
        Math.sin(a) * radius * 0.59,
        Math.cos(a) * radius * 0.59,
        0,
        'z',
        10,
      );
    }
    updates.push((angle) => {
      member.rotation.z = direction * angle * ratio;
    });
  }
  function loop(path: Wheel[], depth: number, chain: boolean) {
    const contour = new THREE.Shape(beltContour(path, b * 0.028));
    contour.holes.push(new THREE.Path(beltContour(path, 0).reverse()));
    const band = mesh(
      gear,
      new THREE.ExtrudeGeometry(contour, { depth: b * 0.054, bevelEnabled: false }),
      chain ? steel : rubber,
      0,
      0,
      depth - b * 0.027,
    );
    band.name = chain ? 'Timing chain' : 'Timing belt';
    // Rollers are indicated by recesses down the centre of the chain.
    if (chain) {
      const groove = new THREE.Shape(beltContour(path, b * 0.019));
      groove.holes.push(new THREE.Path(beltContour(path, b * 0.009).reverse()));
      mesh(gear, new THREE.ShapeGeometry(groove), dark, 0, 0, depth - b * 0.028);
    }
  }
  const crank = { x: 0, y: 0, radius: cams[0].radius / 2 };
  if (config.camDrive === 'gear') {
    // Integer tooth counts and one common pitch. Solve module from the
    // distance to the first cam, then offset the inter-cam idler to suit.
    const distance = Math.hypot(cams[0].x, cams[0].y);
    const count = 2 * Math.floor(distance / b / 1.2) + 1;
    const idlerTeeth = Math.max(10, Math.round((distance / (0.015 * b) - 24) / count));
    const module = distance / (24 + count * idlerTeeth);
    const radius = (module * idlerTeeth) / 2;
    const path = [{ x: 0, y: 0, teeth: 16 }];
    for (let i = 0; i < count; i++) {
      const t = (8 * module + (2 * i + 1) * radius) / distance;
      path.push({ x: cams[0].x * t, y: cams[0].y * t, teeth: idlerTeeth });
    }
    path.push({ ...cams[0], teeth: 32 });
    if (cams.length === 2) {
      const half = cams[1].x;
      const teeth = Math.ceil((2 * half) / module - 32);
      const y = cams[1].y + Math.sqrt(((16 + teeth / 2) * module) ** 2 - half ** 2);
      path.push({ x: 0, y, teeth }, { ...cams[1], teeth: 32 });
    }
    let phase = 0;
    for (const [i, { x, y, teeth }] of path.entries()) {
      if (i) {
        const prev = path[i - 1];
        const a = Math.atan2(x - prev.x, y - prev.y);
        phase = (Math.PI - (a + phase) * prev.teeth) / teeth - (a + Math.PI);
      }
      const member = moving(gear);
      const idler = !!i && i !== count + 1 && i !== path.length - 1;
      const ratio = ((i % 2 ? -1 : 1) * 16) / teeth;
      const offset = phase;
      Object.assign(member.userData, { mechanism: idler ? 'idler' : i ? 'cam-sprocket' : 'crank-sprocket', teeth, ratio });
      member.position.set(x, y, z);
      const pitch = (teeth * module) / 2;
      const outline = new THREE.Shape();
      for (let j = 0; j < teeth; j++) {
        for (const [f, r] of [
          [-0.31, -1.1],
          [-0.14, 0.84],
          [0.14, 0.84],
          [0.31, -1.1],
        ]) {
          const angle = ((j + f) * TAU) / teeth,
            radial = pitch + r * module;
          const px = Math.sin(angle) * radial,
            py = Math.cos(angle) * radial;
          if (j === 0 && f === -0.31) outline.moveTo(px, py);
          else outline.lineTo(px, py);
        }
      }
      outline.closePath();
      if (teeth >= 18)
        for (let j = 0; j < 5; j++) {
          const hole = new THREE.Path(),
            a = (TAU * j) / 5;
          hole.absarc(Math.sin(a) * pitch * 0.55, Math.cos(a) * pitch * 0.55, pitch * 0.18, 0, TAU, false);
          outline.holes.push(hole);
        }
      mesh(
        member,
        new THREE.ExtrudeGeometry(outline, { depth: b * 0.051, bevelEnabled: false, curveSegments: 4 }),
        idler ? steel : dark,
        0,
        0,
        -b * 0.0255,
      );
      if (idler) cyl(gear, 0.033 * b, ctx.front + b * .36 - z, dark, x, y, (ctx.front + z + b * .36) / 2, 'z', 10);
      else cyl(member, b * 0.039, b * 0.07, brass, 0, 0, 0, 'z', 6);
      updates.push((angle) => {
        member.rotation.z = offset + direction * angle * ratio;
      });
    }
    return;
  }
  const mixed = config.camDrive === 'belt_chain' && cams.length === 2;
  wheel(crank, 1, z);
  const driven = mixed ? cams.slice(-1) : cams;
  driven.forEach((w) => wheel(w, 0.5, z));
  loop([crank, ...driven], z, config.camDrive === 'chain');
  if (mixed) {
    const reverse = cams.map((c) => ({ ...c, radius: b * 0.145 }));
    reverse.forEach((w) => wheel(w, 0.5, otherEnd));
    loop(reverse, otherEnd, true);
  }
}

// Cam profiles sample the actual lift law at half crank speed. The active
// point faces down onto a bucket or up into a pushrod tappet.
function lobe(config: SimConfig, c: Cylinder, inlet: boolean, scale: number, b: number, mirrored: boolean, ohv: boolean) {
  const points: THREE.Vector2[] = [];
  const event = valveEvent(config, inlet);
  for (let i = 0; i < 48; i++) {
    const a = (TAU * i) / 48;
    const t = (mirrored ? 1 : -1) * 2 * (a - (ohv ? 0 : Math.PI));
    const r = b * 0.079 + valveLift(config, t - c.firing, inlet, event) * scale;
    points.push(new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r));
  }
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: b * 0.072, bevelEnabled: false });
}

function springGeometry(b: number) {
  const helix: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    helix.push(new V(Math.sin(TAU * 4 * t) * b * 0.069, t * b * 0.23, Math.cos(TAU * 4 * t) * b * 0.069));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 36, 0.011 * b, 4);
}

// A single sleeve both translates and oscillates. Leave four actual windows
// in the moving wall, so port registration is visible with the barrel hidden.
function sleeveValve(ctx: HeadContext, gear: THREE.Group, plan: AssemblyPlan, c: Cylinder) {
  const { bore: b, deck } = plan;
  const sleeve = ctx.moving(gear);
  sleeve.userData.mechanism = 'sleeve';
  sleeve.position.z = c.z;
  const h = 2 * plan.radius + b * 0.56;
  function wall(y: number, height: number, start = 0, arc = TAU) {
    ctx.mesh(
      sleeve,
      new THREE.CylinderGeometry(b * 0.499, b * 0.499, height, Math.ceil((32 * arc) / TAU), 1, true, start, arc),
      ctx.materials.brass,
      0,
      y,
    );
  }
  wall(-h / 2 - b * 0.27, h);
  wall(-b * 0.05, b * 0.1);
  for (let i = 0; i < 4; i++) wall(-b * 0.185, b * 0.17, (i * TAU) / 4 + 0.24, TAU / 4 - 0.48);
  ctx.updates.push((a) => {
    const phase = (a - c.firing) / 2;
    sleeve.position.y = deck + b * (0.04 + 0.105 * Math.cos(phase));
    sleeve.rotation.y = 0.35 * Math.sin(phase);
  });
}

export function buildValveGear(
  config: SimConfig,
  plan: AssemblyPlan,
  cylinders: Cylinder[],
  gear: THREE.Group,
  bankLength: number,
  centreZ: number,
  mirrored: boolean,
  ctx: HeadContext,
) {
  if (config.engineCycle === 'two') return;
  if (config.sleeveValves) {
    for (const c of cylinders) sleeveValve(ctx, gear, plan, c);
    return;
  }
  if (mirrored) gear.scale.x = -1;
  const { bore: b, radial, deck } = plan;
  const {
    front,
    mesh,
    cyl,
    box,
    moving,
    updates,
    materials: { steel, dark, brass, exhaustMetal },
  } = ctx;
  const ohv = !radial && config.valvetrainLayout === 'ohv';
  const twin = config.valvetrainLayout === 'dohc' && config.valvesPerCylinder > 1;
  const seats = valveLayout(config);
  const spring = springGeometry(b);
  const axial = [...seats].sort((a, b) => a.z - b.z);
  const camY = ohv ? Math.max(b * 0.84, plan.radius + b * 0.22) : deck + b * 0.774;
  const camXs = ohv ? [b * 0.78] : twin ? [-b * 0.347, b * 0.347] : [0];
  const driveZ = timingPlane(plan,cylinders[0].bank);
  const mixed = config.camDrive === 'belt_chain' && twin && !ohv;
  const end = centreZ + bankLength / 2 + (mixed ? 0.12 * b : 0);
  const shafts: THREE.Group[] = [];
  if (!radial) {
    for (const [i, x] of camXs.entries()) {
      const start = mixed && i === 0 ? centreZ - bankLength / 2 : driveZ;
      const shaft = moving(gear);
      shaft.position.set(x, camY, centreZ);
      shaft.userData.mechanism = 'camshaft';
      cyl(shaft, b * 0.055, end - start, steel, 0, 0, (end + start) / 2 - centreZ, 'z', 16);
      const face = centreZ - bankLength / 2;
      const nose = Math.min(face - b * 0.03, start + b * 0.052);
      const bearing = new THREE.Shape();
      bearing.absarc(0, 0, b * 0.137, 0, TAU, false);
      const clearance = new THREE.Path();
      clearance.absarc(0, 0, b * 0.06, 0, TAU, true);
      bearing.holes.push(clearance);
      mesh(
        gear,
        new THREE.ExtrudeGeometry(bearing, { depth: face - nose + b * 0.045, bevelEnabled: false, curveSegments: 12 }),
        ctx.materials.aluminium,
        x,
        camY,
        nose,
      );
      cyl(gear, b * 0.099, b * 0.041, dark, x, camY, nose, 'z', 18);
      for (let j = 0; j <= cylinders.length; j++) {
        const z =
          centreZ + bankLength * (j / cylinders.length - 0.5) + (j === 0 ? 0.065 * b : j === cylinders.length ? -0.065 * b : 0);
        cyl(gear, b * 0.09, 0.091 * b, brass, x, camY, z, 'z', 16);
        box(gear, b * 0.16, b * (ohv ? 0.16 : 0.4), 0.092 * b, dark, x - (ohv ? b * 0.09 : 0), camY - (ohv ? 0 : 0.225 * b), z);
      }
      updates.push((a) => {
        shaft.rotation.z = ((mirrored ? 1 : -1) * a) / 2;
      });
      shafts.push(shaft);
    }
    timingDrive(
      ctx,
      config,
      gear,
      b,
      camXs.map((x) => ({ x, y: camY, radius: b * 0.246 })),
      driveZ,
      end,
      mirrored,
    );
  }
  for (const c of cylinders) {
    const side = plan.rows === 2 && c.index >= plan.count / 2 ? 1 : -1;
    let phase = 0;
    updates.push((a) => {
      phase = cylinderCycle(plan, c, a);
    });
    const swing = plan.shoeRadii.length > 0;
    const driveBySide = new Set<boolean>();
    const inletEvent = valveEvent(config, true),
      exhaustEvent = valveEvent(config, false);
    for (const seat of seats) {
      const { inlet, tilt, index, radius } = seat;
      const sign = inlet ? -1 : 1;
      const z = c.z + seat.z,
        cosine = Math.cos(tilt),
        sine = Math.sin(tilt);
      const seatY = deck + b * 0.073;
      const length = (b * 0.558) / cosine;
      const stemX = seat.x - length * sine,
        stemY = seatY + b * 0.558;
      const valve = moving(gear);
      Object.assign(valve.userData, { mechanism: 'valve', cylinderIndex: c.index, valveIndex: index, inlet });
      valve.name = (inlet ? 'Intake' : 'Exhaust') + ' valve ' + (index + 1);
      valve.position.set(seat.x, seatY, z);
      valve.rotation.z = tilt;
      const profile = [
        [0, -0.005 * b],
        [radius * 0.64, -0.005 * b],
        [radius * 0.76, -0.015 * b],
        [radius * 0.93, -0.015 * b],
        [radius, -0.007 * b],
        [radius, 0.01 * b],
        [radius * 0.87, 0.022 * b],
        [0.044 * b, 0.05 * b],
        [0.026 * b, 0.085 * b],
        [0.026 * b, length - 0.035 * b],
        [0.088 * b, length - 0.035 * b],
        [0.088 * b, length - 0.016 * b],
        [0.029 * b, length - 0.016 * b],
        [0.029 * b, length],
        [0, length],
      ];
      mesh(
        valve,
        new THREE.LatheGeometry(
          profile.map(([r, y]) => new THREE.Vector2(r, y)),
          plan.count > 12 ? 16 : 28,
        ),
        inlet ? steel : exhaustMetal,
      );
      const guide = cyl(gear, 0.045 * b, b * 0.17, brass, seat.x - 0.22 * b * sine, seatY + 0.22 * b * cosine, z, 'y', 10);
      guide.rotation.z = tilt;
      const base = length - b * 0.265;
      const coil = moving(gear);
      coil.userData.mechanism = 'valve-spring';
      coil.position.set(seat.x - base * sine, seatY + base * cosine, z);
      coil.rotation.z = tilt;
      mesh(coil, spring, dark);
      cyl(gear, 0.089 * b, 0.02 * b, dark, coil.position.x, coil.position.y, z, 'y', 12).rotation.z = tilt;

      const camIndex = camXs.length === 2 && !inlet ? 1 : 0;
      const camX = camXs[camIndex];
      // Stagger SOHC fingers in the axial direction so intake and exhaust
      // lobes can never occupy the same station along their common shaft.
      const lane = ohv ? sign * b * 0.388 : twin ? seat.z : (axial.indexOf(seat) - (seats.length - 1) / 2) * b * 0.148;
      if (!radial && (!ohv || !driveBySide.has(inlet))) {
        mesh(shafts[camIndex], lobe(config, c, inlet, cosine, b, mirrored, ohv), dark, 0, 0, c.z - centreZ + lane - b * 0.036);
      }
      const follower = radial || ohv ? null : moving(gear);
      if (follower) {
        follower.userData.mechanism = 'cam-follower';
        follower.position.set(camX, stemY, c.z + lane);
        const dx = stemX - camX,
          dz = seat.z - lane;
        box(follower, Math.hypot(dx, dz) + 0.13 * b, 0.042 * b, b * 0.096, steel, dx / 2, 0.021 * b, dz / 2).rotation.y = -Math.atan2(
          dz,
          dx,
        );
        cyl(follower, 0.061 * b, 0.022 * b, steel, 0, b * 0.053, 0, 'y', 12);
      }
      updates.push(() => {
        const lift = valveLift(config, phase, inlet, inlet ? inletEvent : exhaustEvent);
        valve.position.set(seat.x + lift * sine, seatY - lift * cosine, z);
        coil.scale.y = 1 - lift / (b * 0.23);
        if (follower) follower.position.y = stemY - lift * cosine;
      });
      if (follower || driveBySide.has(inlet) || (swing && inlet)) continue;
      driveBySide.add(inlet);

      // A yoke spans multiple valves sharing a pushrod. Le Rhône uses one
      // push-pull rod and one central pivot for both valves.
      const row = seats.filter((s) => s.inlet === inlet);
      const x = row.reduce((p, s) => p + s.x - length * Math.sin(s.tilt), 0) / row.length;
      const pinX = swing ? 0 : radial ? sign * b * 0.55 : camX;
      const pivotX = swing ? 0 : (pinX + x) / 2;
      const outerX = swing ? -x : pinX;
      const plane = radial ? side * b * 0.752 : lane;
      const rocker = moving(gear);
      rocker.userData.mechanism = 'rocker';
      rocker.position.set(pivotX, stemY + 0.032 * b, c.z + plane);
      box(rocker, Math.abs(outerX - x) + 0.09 * b, b * 0.061, b * 0.084, steel);
      const span = Math.max(...row.map((s) => Math.abs(s.z)));
      for (const tip of swing ? [x, -x] : [x])
        box(
          rocker,
          0.084 * b,
          0.064 * b,
          Math.abs(plane) + span + 0.065 * b,
          steel,
          tip - pivotX,
          0,
          (plane - Math.sign(plane) * span) / 2 - plane,
        );
      cyl(gear, 0.053 * b, b * 0.14, brass, pivotX, rocker.position.y, c.z + plane, 'z', 12);
      box(gear, 0.095 * b, b * 0.27, b * 0.1, dark, pivotX, rocker.position.y - 0.136 * b, c.z + plane);
      if (radial) box(gear, 0.1 * b, b * 0.082, b * 0.56, dark, pivotX, deck + 0.39 * b, c.z + plane * 0.73);

      const rod = moving(gear);
      rod.userData.mechanism = 'pushrod';
      const rodX = swing ? x : outerX;

      const footX = radial ? Math.sign(rodX) * b * 0.159 : rodX;
      const footY = radial ? b * 0.724 : camY + b * 0.119;
      const ringFace = side > 0 ? ctx.rear + 0.025 * b : front - 0.025 * b;
      const footZ = radial ? ringFace + (swing || inlet ? -1 : 1) * b * 0.04 : c.z + lane;
      // Twin opposed tracks convert the exhaust cam's rise into inward
      // motion on the opposite end of the Le Rhône push-pull rod.
      const bell = swing ? moving(gear) : null;
      if (bell) {
        bell.position.set(0, footY, ringFace);
        cyl(gear, b * 0.042, b * 0.153, brass, 0, footY, ringFace, 'z', 10);
        box(bell, 0.356 * b, 0.059 * b, 0.054 * b, dark);
        cyl(bell, 0.046 * b, 0.061 * b, dark, -footX, 0, b * 0.04, 'z', 12);
      }
      const delta = new V(),
        up = new V(0, 1, 0);
      const fixedLength = Math.hypot(rodX - footX, rocker.position.y - footY, rocker.position.z - footZ);
      cyl(rod, b * 0.026, fixedLength, steel, 0, 0, 0, 'y', 10);
      cyl(rod, b * 0.047, b * 0.095, steel, 0, -fixedLength / 2, 0, 'y', 10);
      cyl(rod, b * 0.043, b * 0.068, steel, 0, fixedLength / 2, 0, 'y', 10);
      updates.push(() => {
        const travel =
          (valveLift(config, phase, inlet, inlet ? inletEvent : exhaustEvent) -
            (swing ? valveLift(config, phase, true, inletEvent) : 0)) *
          cosine;
        const theta = -Math.asin(THREE.MathUtils.clamp(travel / (x - pivotX), -0.99, 0.99));
        rocker.rotation.z = theta;
        const offset = (rodX - pivotX) * Math.sin(theta);
        const tx = pivotX + (rodX - pivotX) * Math.cos(theta),
          ty = rocker.position.y + offset,
          tz = rocker.position.z;
        const by = ty - Math.sqrt(Math.max(0, fixedLength ** 2 - (tx - footX) ** 2 - (tz - footZ) ** 2));
        if (bell) bell.rotation.z = Math.asin(THREE.MathUtils.clamp((by - footY) / footX, -1, 1));
        delta.set(tx - footX, ty - by, tz - footZ);
        rod.position.set((tx + footX) / 2, (ty + by) / 2, (tz + footZ) / 2);

        rod.quaternion.setFromUnitVectors(up, delta.normalize());
      });
    }
  }
}

// A radial needs a separate inlet and exhaust track at each row. The
// profile is indexed by angle relative to the master-cylinder tappet.
export function radialCams(config: SimConfig, plan: AssemblyPlan, gear: THREE.Group, ctx: HeadContext) {
  const b = plan.bore;
  const n = plan.count / plan.rows;
  const lobes = plan.rotating ? (n + 1) / 2 : (n - 1) / 2;
  const camRatio = (plan.rotating ? -1 : 1) / (lobes * 2);
  for (const master of plan.cylinders.filter((c) => c.master)) {
    const face = master.row ? ctx.rear + 0.025 * b : ctx.front - 0.025 * b;
    const cam = ctx.moving(gear);
    Object.assign(cam.userData, { mechanism: 'radial-cam-ring', lobeCount: lobes, camRatio });
    for (const inlet of config.valvesPerCylinder === 1 ? [false] : [false, true]) {
      const event = valveEvent(config, inlet);
      const opposite = valveEvent(config, !inlet);
      const followerAngle = master.angle + (inlet ? -1 : 1) * (plan.shoeRadii.length ? 1 : -1) * Math.atan2(0.159, 0.724);
      const path = new THREE.Shape();
      for (let i = 0; i < lobes * 36; i++) {
        const a = (i * TAU) / (lobes * 36);
        const cycle = (a - followerAngle) / camRatio - master.firing;
        const r =
          b * 0.697 +
          valveLift(config, cycle, inlet, event) -
          (plan.shoeRadii.length ? valveLift(config, cycle, !inlet, opposite) : 0);
        const x = Math.sin(a) * r,
          y = Math.cos(a) * r;
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, 0, b * 0.514, 0, TAU, false);
      path.holes.push(hole);
      ctx.mesh(
        cam,
        new THREE.ExtrudeGeometry(path, { depth: b * 0.068, bevelEnabled: false, curveSegments: 20 }),
        inlet ? ctx.materials.steel : ctx.materials.dark,
        0,
        0,
        face + (inlet ? -0.074 : 0.006) * b,
      );
    }
    ctx.updates.push((a) => {
      cam.rotation.z = a * camRatio;
    });
  }
}

// The bottom of the head is open to the bore. An upper plate is pierced for
// guides, with a tapered seat behind each valve rather than a solid gasket.
export function headCasting(
  config: SimConfig,
  plan: AssemblyPlan,
  cylinders: Cylinder[],
  head: THREE.Group,
  bankLength: number,
  centreZ: number,
  mirrored: boolean,
  round: boolean,
  gasket: THREE.MeshStandardMaterial,
  ctx: HeadContext,
) {
  const { bore: b, deck } = plan;
  const {
    mesh,
    materials: { aluminium, iron },
  } = ctx;
  const seats = valveLayout(config);
  const sign = mirrored ? -1 : 1;
  function plate(y: number, h: number, colour: THREE.MeshStandardMaterial, roof: boolean) {
    const shape = new THREE.Shape();
    if (round) shape.absarc(0, 0, b * 0.534, 0, TAU, false);
    else {
      const w = 0.675 * b,
        d = bankLength / 2,
        r = 0.069 * b;
      shape.moveTo(w - r, d);
      shape.lineTo(-w + r, d);
      shape.quadraticCurveTo(-w, d, -w, d - r);
      shape.lineTo(-w, -d + r);
      shape.quadraticCurveTo(-w, -d, -w + r, -d);
      shape.lineTo(w - r, -d);
      shape.quadraticCurveTo(w, -d, w, -d + r);
      shape.lineTo(w, d - r);
      shape.quadraticCurveTo(w, d, w - r, d);
      shape.closePath();
    }
    const hole = (x: number, z: number, r: number) => {
      const hole = new THREE.Path();
      hole.absarc(x, centreZ - z, r, 0, TAU, true);
      shape.holes.push(hole);
    };
    for (const c of cylinders) {
      if (!roof) hole(0, c.z, b * 0.495);
      else for (const s of seats) hole(sign * (s.x - b * 0.196 * Math.tan(s.tilt)), c.z + s.z, b * 0.092);
    }
    mesh(
      head,
      new THREE.ExtrudeGeometry(shape, { depth: b * h, bevelEnabled: false, curveSegments: roof ? 6 : 28 }),
      colour,
      0,
      deck + b * y,
      centreZ,
    ).rotation.x = -Math.PI / 2;
  }
  plate(-0.008, 0.028, gasket, false);
  plate(0.02, 0.122, aluminium, false);
  plate(0.142, 0.219, aluminium, true);
  for (const c of cylinders)
    for (const s of seats) {
      const x = sign * s.x,
        tilt = sign * s.tilt;
      const cone = new THREE.CylinderGeometry(s.radius * 0.79, s.radius * 0.94, b * 0.114, plan.count > 12 ? 16 : 28, 1, true);
      const seat = mesh(head, cone, iron, x - b * 0.077 * Math.sin(tilt), deck + b * (0.073 + 0.077 * Math.cos(tilt)), c.z + s.z);
      seat.rotation.z = tilt;
    }
}

// A swept shell follows the cam banks, leaving a central channel for the
// plugs. Open underside and separate bearing bores keep cutaways legible.
export function valveCover(
  ctx: HeadContext,
  config: SimConfig,
  plan: AssemblyPlan,
  cylinders: Cylinder[],
  cover: THREE.Group,
  length: number,
  centre: number,
  top: number,
  style: string,
  paint: THREE.MeshStandardMaterial,
  gasket: THREE.MeshStandardMaterial,
) {
  const {
    mesh,
    cyl,
    box,
    materials: { aluminium, steel, rubber },
  } = ctx;
  const { bore: b, deck } = plan;
  const base = deck + 0.36 * b,
    h = (top - base) / b;
  const ohv = config.valvetrainLayout === 'ohv';
  const twin = !ohv && config.valvetrainLayout === 'dohc' && config.valvesPerCylinder > 1 && config.engineCycle !== 'two';
  const w = ohv ? 0.877 : 0.631;
  const r = Math.min(h * 0.42, style === 'classic' ? 0.23 : 0.169);
  const outline = new THREE.Shape();
  const side = (path: THREE.Shape) => {
    path.moveTo(-w * b, 0.054 * b);
    path.lineTo((-w + 0.036) * b, (h - r) * b);
    path.quadraticCurveTo((-w + 0.06) * b, h * b, (-w + r + 0.06) * b, h * b);
    if (twin) {
      path.lineTo(-0.275 * b, h * b);
      path.bezierCurveTo(-0.188 * b, h * b, -0.173 * b, (h - 0.126) * b, -0.112 * b, (h - 0.126) * b);
      path.lineTo(0.112 * b, (h - 0.126) * b);
      path.bezierCurveTo(0.173 * b, (h - 0.126) * b, 0.188 * b, h * b, 0.275 * b, h * b);
    }
    path.lineTo((w - r - 0.06) * b, h * b);
    path.quadraticCurveTo((w - 0.06) * b, h * b, (w - 0.036) * b, (h - r) * b);
    path.lineTo(w * b, 0.054 * b);
  };
  side(outline);
  outline.lineTo((w - 0.067) * b, 0.054 * b);
  outline.lineTo((w - 0.103) * b, (h - r) * b);
  outline.lineTo((w - r - 0.075) * b, (h - 0.049) * b);
  if (twin) {
    outline.lineTo(0.273 * b, (h - 0.049) * b);
    outline.lineTo(0.148 * b, (h - 0.184) * b);
    outline.lineTo(-0.148 * b, (h - 0.184) * b);
    outline.lineTo(-0.273 * b, (h - 0.049) * b);
  }
  outline.lineTo((-w + r + 0.075) * b, (h - 0.049) * b);
  outline.lineTo((-w + 0.103) * b, (h - r) * b);
  outline.lineTo((-w + 0.067) * b, 0.054 * b);
  outline.closePath();
  const shell = new THREE.ExtrudeGeometry(outline, {
    depth: length - 0.062 * b,
    bevelThickness: 0.013 * b,
    bevelSize: 0.009 * b,
    bevelSegments: 2,
    curveSegments: 5,
  });
  mesh(cover, shell, paint, 0, base, centre - length / 2 + 0.031 * b);
  for (const sign of [-1, 1]) {
    const end = new THREE.Shape();
    side(end);
    end.closePath();
    const endZ = centre + (sign * length) / 2;
    if (config.engineCycle !== 'two' && !ohv && !config.sleeveValves) {
      for (const x of twin ? [-0.347, 0.347] : [0]) {
        const hole = new THREE.Path();
        hole.absarc(x * b, 0.414 * b, 0.083 * b, 0, TAU, false);
        end.holes.push(hole);
        if (sign === 1 && config.camDrive !== 'belt_chain') {
          cyl(cover, b * 0.12, 0.05 * b, paint, x * b, base + 0.414 * b, endZ, 'z');
        }
      }
    }
    mesh(
      cover,
      new THREE.ExtrudeGeometry(end, { depth: b * 0.043, bevelEnabled: false, curveSegments: 7 }),
      paint,
      0,
      base,
      endZ - (sign > 0 ? 0.043 : 0) * b,
    );
    box(cover, 0.118 * b, 0.055 * b, length, paint, sign * (w - 0.022) * b, base + 0.047 * b, centre, true);
    box(cover, 0.134 * b, 0.032 * b, length, gasket, sign * (w - 0.022) * b, base + 0.009 * b, centre);
    box(cover, 2 * w * b, b * 0.069, 0.081 * b, paint, 0, base + 0.036 * b, endZ - sign * 0.041 * b, true);
    for (let i = 0; i <= cylinders.length; i++) {
      const z = centre + (i / cylinders.length - 0.5) * (length - 0.237 * b);
      const x = sign * (w + 0.025) * b;
      cyl(cover, b * 0.067, b * 0.102, paint, x, base + 0.051 * b, z, 'y', 12);
      cyl(cover, b * 0.044, b * 0.035, steel, x, base + 0.121 * b, z, 'y', 6);
    }
    if (style === 'ribbed')
      for (const offset of twin ? [0.288, 0.361] : [0.072, 0.164, 0.256]) {
        box(cover, b * 0.034, b * 0.033, length * 0.88, aluminium, sign * offset * b, top + 0.012 * b, centre, true);
      }
  }
  if (twin)
    for (const c of cylinders) {
      cyl(cover, b * 0.096, b * 0.056, rubber, 0, top - 0.102 * b, c.z, 'y', 20);
      cyl(cover, b * 0.068, b * 0.068, steel, 0, top - 0.078 * b, c.z, 'y', 12);
      cyl(cover, b * 0.048, b * 0.071, rubber, 0, top - 0.056 * b, c.z, 'y', 12);
    }
  if (['merlin', 'ls3'].includes(engineProfile(config) ?? '')) return;
  const x = (twin ? 0.327 : 0.199) * b,
    z = centre - length * 0.28;
  cyl(cover, b * 0.145, b * 0.071, paint, x, top + 0.018 * b, z, 'y', 24);
  cyl(cover, b * 0.138, b * 0.072, rubber, x, top + 0.082 * b, z, 'y', 24);
  box(cover, b * 0.226, b * 0.043, b * 0.059, rubber, x, top + 0.132 * b, z, true);
}
