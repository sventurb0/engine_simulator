import {buildWankel, type RotaryPart} from './wankelAssembly';
import {buildRotorStack} from './rotorStack';
import {rotorLayout} from './wankel';
import {crankEnvelope} from './clearance';
import { createFinish } from './engineFinish';
import { buildBoostEffects } from './engineBoostEffects';
import { buildCombustion } from './engineCombustion';
import { buildAccessories } from './engineAccessories';
import { engineProfile, buildProfiles } from './engineProfiles';
import type { VisualState } from './enginePresentation';
import { instanceMechanisms } from './engineInstances';
import { bottomEnd, turned } from './engineBottomEnd';
import { buildValveGear, headCasting, radialCams, valveCover } from './engineHeadScene';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildBankPlumbing } from './enginePlumbing';
import { buildInductionScene } from './engineInductionScene';
import type { SimConfig } from '../EngineSimulatorV2';
import { cylinderMotion, planAssembly, TAU, type PartId } from './engineAssembly';

export type AssemblyAppearance = { colour: string; cover: 'ribbed' | 'smooth' | 'classic' };
export type AssemblyView = {
  style?: import('./enginePresentation').FinishMode;
  internals?: boolean;
  cylinder?: number | null;
  mode: 'assembled' | 'cutaway' | 'exploded';
  cut: number;
  explode: number;
  axis: 'x' | 'z';
  hidden: Set<PartId>;
  selected: PartId | null;
  inspectCaseAngle?: number;
};
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function createEngineAssembly(config: SimConfig, appearance: AssemblyAppearance) {
  const plan = planAssembly(config);
  const airCooled = plan.radial || config.visualModel?.cooling === 'air';
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const twinScroll = config.induction === 'turbo' && config.turboArchitecture === 'twinscroll';
  const root = new THREE.Group();
  root.name = 'Engine assembly';
  root.rotation.z = config.visualModel?.orientation === 'inverted' ? Math.PI : 0;
  const body = new THREE.Group();
  root.add(body);
  body.name = plan.rotating ? 'Rotating crankcase and cylinders' : 'Stationary engine case';
  body.userData.role = plan.rotating ? 'rotating-case' : 'stationary-case';
  const fixed = new THREE.Group();
  root.add(fixed);
  fixed.name = 'Fixed shaft, mounting and fuel supply';
  fixed.userData.role = 'fixed-accessories';
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.MeshStandardMaterial>();
  const shells = new Set<THREE.MeshStandardMaterial>();
  const textures = new Set<THREE.Texture>();
  const parts: { id: PartId; group: THREE.Group; offset: THREE.Vector3; base: THREE.Vector3 }[] = [];
  const updates: ((angle: number, turboPhase?: number, firing?: boolean) => void)[] = [];
  const clip = new THREE.Plane(vec(-1, 0, 0), 0);
  function mat(colour: string, metalness: number, roughness: number, shell = false) {
    const value = new THREE.MeshStandardMaterial({ color: colour, metalness, roughness, side: THREE.DoubleSide });
    materials.add(value);
    if (shell) shells.add(value);
    return value;
  }
  const iron = config.dieselId && config.blockMaterial==='alloy'? mat('#89959e',.69,.48,true):mat('#434d54', 0.52, 0.63, true);
  const walnut = mat('#875537', 0.08, 0.49);
  const grain = new Uint8Array(64 * 64);
  for (let i = 0; i < grain.length; i++) grain[i] = 100 + ((i * 137 + (i >> 3) * 71) % 130);
  const castingTexture = new THREE.DataTexture(grain, 64, 64, THREE.RedFormat);
  castingTexture.wrapS = castingTexture.wrapT = THREE.RepeatWrapping;
  castingTexture.repeat.set(5, 5);
  castingTexture.needsUpdate = true;
  textures.add(castingTexture);
  iron.bumpMap = castingTexture;
  iron.bumpScale = 0.018;
  const aluminium = mat('#939fa6', 0.68, 0.47, true);
  const steel = mat('#a7b0b8', 0.83, 0.29);
  const dark = mat('#242a31', 0.55, 0.56);
  const brass = mat('#be9753', 0.78, 0.33);
  const copper = mat('#ad6238', 0.8, 0.39);
  const porcelain = mat('#d6d0bf', 0.08, 0.5);
  const rubber = mat('#111923', 0.12, 0.82);
  const exhaustMetal = mat(config.headerType === 'cast' ? '#625c57' : '#9b8170', 0.8, 0.4);
  const blue = mat('#3c709c', 0.55, 0.4);
  const paint = mat(appearance.colour, 0.4, 0.43, true);
  const gasket = mat('#171b21', 0.2, 0.8, true);
  exhaustMetal.userData.exhaust = true;
  iron.userData.iron = true;
  function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, x = 0, y = 0, z = 0) {
    geometries.add(geometry);
    const item = new THREE.Mesh(geometry, material);
    item.position.set(x, y, z);
    parent.add(item);
    return item;
  }
  function box(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    material: THREE.MeshStandardMaterial,
    x = 0,
    y = 0,
    z = 0,
    rounded = false,
  ) {
    return mesh(
      parent,
      rounded ? new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.12) : new THREE.BoxGeometry(w, h, d),
      material,
      x,
      y,
      z,
    );
  }
  function cyl(
    parent: THREE.Object3D,
    radius: number,
    height: number,
    material: THREE.MeshStandardMaterial,
    x = 0,
    y = 0,
    z = 0,
    axis: 'y' | 'z' | 'x' = 'y',
    segments = 20,
  ) {
    const item = mesh(parent, new THREE.CylinderGeometry(radius, radius, height, segments), material, x, y, z);
    if (axis === 'z') item.rotation.x = Math.PI / 2;
    if (axis === 'x') item.rotation.z = Math.PI / 2;
    return item;
  }
  function ring(
    parent: THREE.Object3D,
    radius: number,
    thickness: number,
    material: THREE.MeshStandardMaterial,
    x = 0,
    y = 0,
    z = 0,
    horizontal = true,
  ) {
    const item = mesh(parent, new THREE.TorusGeometry(radius, thickness, 6, 24), material, x, y, z);
    if (horizontal) item.rotation.x = Math.PI / 2;
    return item;
  }
  function pipe(parent: THREE.Object3D, points: number[][], radius: number, material: THREE.MeshStandardMaterial) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => vec(p[0], p[1], p[2])));
    return mesh(parent, new THREE.TubeGeometry(curve, Math.max(10, points.length * 5), radius, 8, false), material);
  }
  function part(id: PartId, angle = 0, offset = vec(0, 0, 0), stationary = false) {
    const group = new THREE.Group();
    group.rotation.z = -angle;
    group.userData.part = id;
    group.userData.stationary = stationary;
    (stationary ? fixed : body).add(group);
    // Offsets are expressed in the bank's local coordinates.
    offset.applyAxisAngle(vec(0, 0, 1), -angle);
    parts.push({ id, group, offset, base: group.position.clone() });
    return group;
  }
  function moving(parent: THREE.Object3D) {
    const group = new THREE.Group();
    group.userData.moving = true;
    parent.add(group);
    return group;
  }
  const b = plan.bore,
    r = plan.radius,
    deck = plan.deck;
  const front = -plan.length / 2 - b * 0.32;
  const rear = plan.length / 2 + b * 0.25;

  let stack:ReturnType<typeof buildRotorStack>|undefined;
  let hardware:ReturnType<typeof buildWankel>|undefined;
  if(plan.layout==='rotary2'){
    const {mid}=rotorLayout(config);
    const rotaryPart:RotaryPart=(id,offset)=>{
      const group=part(id,0,vec(...offset));
      // Convert the rotary builder's front-plate datum to the shared
      // centred shaft coordinates before compacting the subassemblies.
      group.scale.z=-1;
      parts[parts.length-1].base.z=group.position.z=mid;
      return group;
    };
    const palette={aluminium,steel,iron,dark,brass,rubber,exhaustMetal,paint,blue,porcelain,copper};
    hardware=buildWankel(config,rotaryPart,palette,appearance);
    stack=buildRotorStack(config,rotaryPart,palette);
    updates.push(stack.move);
    root.traverse(o=>{if(o instanceof THREE.Mesh)geometries.add(o.geometry)});
  }else buildReciprocating();

  function buildReciprocating(){
  // Crankcase and the bored cylinder banks are separate castings.
  const mechanics = bottomEnd(plan, {
    mesh,
    cyl,
    box,
    moving,
    materials: { aluminium, steel, iron, dark, brass, rubber, exhaustMetal },
  });
  const base = plan.barrelBase;
  const aircraft = config.applicationType === 'plane';
  const block = part('block', 0, vec(0, -b * 0.75, 0));
  if (plan.radial) {
    const lip = base + b * 0.115,
      face = front + b * 0.16,
      tail = rear - b * 0.17;
    mesh(
      block,
      turned(
        [
          [base - 0.08 * b, face],
          [lip - 0.04 * b, face],
          [lip, face + 0.04 * b],
          [lip, face + 0.13 * b],
          [base + 0.05 * b, face + 0.15 * b],
          [base + 0.05 * b, tail - 0.12 * b],
          [lip, tail - 0.1 * b],
          [lip, tail],
          [base - 0.08 * b, tail],
          [base - 0.08 * b, face],
        ],
        48,
      ),
      iron,
    );
    for (const z of [face, tail]) {
      const dir = z === face ? 1 : -1;
      mesh(
        block,
        turned(
          [
            [0.185 * b, 0],
            [lip - 0.09 * b, 0],
            [lip - 0.06 * b, 0.04 * b * dir],
            [lip - 0.06 * b, 0.1 * b * dir],
            [0.185 * b, 0.1 * b * dir],
            [0.185 * b, 0],
          ],
          44,
        ),
        aluminium,
        0,
        0,
        z,
      );
      ring(block, lip - 0.18 * b, 0.022 * b, iron, 0, 0, z, false);
      for (let i = 0; i < (plan.count / plan.rows) * 2; i++) {
        const a = ((i + 0.5) * Math.PI * plan.rows) / plan.count;
        cyl(
          block,
          0.047 * b,
          0.062 * b,
          steel,
          Math.sin(a) * (lip - 0.118 * b),
          Math.cos(a) * (lip - 0.118 * b),
          z - dir * 0.025 * b,
          'z',
          6,
        );
      }
    }
  } else {
    // The skirt meets the lower edge of every bank. A separate flange and
    // pressed sump bridge the bearing bed, even on a wide V or boxer.
    const half = Math.max(
      b * 0.745,
      crankEnvelope(plan),
      ...plan.cylinders.map((c) => Math.abs(Math.sin(c.angle)) * base + 0.62 * b * Math.abs(Math.cos(c.angle))),
    );
    const bottom = -Math.max(0.56 * b, crankEnvelope(plan));
    const top = Math.max(crankEnvelope(plan), ...plan.cylinders.map((c) => base * Math.cos(c.angle)));
    const d = plan.length;
    box(block, half * 2, top - bottom + 0.055 * b, d, iron, 0, (top + bottom) / 2, 0, true);
    for (const sign of [-1, 1]) {
      box(block, half * 2 + 0.035 * b, 0.11 * b, d + 0.045 * b, iron, 0, sign > 0 ? top - 0.045 * b : bottom, 0);
      cyl(block, b * 0.36, b * 0.108, aluminium, 0, 0, sign * (d / 2 + b * 0.05), 'z', 28);
      for (let i = 0; i <= plan.perBank; i++) {
        const z = (i - plan.perBank / 2) * plan.pitch;
        box(block, 0.066 * b, (top - bottom) * 0.86, 0.084 * b, iron, half * sign, (top + bottom) / 2, z);
        cyl(block, 0.04 * b, 0.078 * b, steel, sign * (half - 0.02 * b), bottom - 0.093 * b, z, 'y', 6);
      }
    }
    box(block, half * 2, 0.098 * b, d + 0.025 * b, aluminium, 0, bottom - 0.068 * b, 0);
    box(block, half * 1.79, b * 0.39, d * 0.97, aluminium, 0, bottom - 0.28 * b, 0, true);
    box(block, half * 1.6, b * 0.27, d * 0.58, aluminium, 0, bottom - 0.54 * b, -d * 0.165, true);
    for (let i = -3; i <= 3; i++) box(block, b * 0.046, b * 0.045, d * 0.51, iron, i * half * 0.205, bottom - 0.68 * b, -d * 0.165);
    if (hotBulb) {
      box(block, b * 2.4, b * 0.22, plan.length + b * 0.9, dark, 0, bottom - b * 0.78, 0);
      for (const x of [-1, 1])
        for (const z of [-1, 1]) cyl(block, b * 0.09, b * 0.12, steel, x * b, bottom - b * 0.62, z * plan.length * 0.5, 'y', 6);
    }
  }
  const crankPart = part('crank', 0, vec(0, 0, 0), plan.rotating);
  crankPart.userData.role = plan.rotating ? 'fixed-crankshaft' : 'crankshaft';
  const shaft = moving(crankPart);
  const nose = plan.rotating
    ? front + 0.24 * b
    : front -
      b *
        (aircraft || plan.radial
          ? 0.69
          : config.induction === 'supercharger'
            ? 0.57
            : hotBulb
              ? 0.22
              : 0.24 + 0.115 * (plan.bankCount - 1));
  mechanics.crank(shaft, nose, rear + b * (plan.rotating ? 0.389 : aircraft ? 0.03 : 0.35));
  if (!aircraft && !plan.radial) {
    const zFly = rear + b * 0.25;
    if (hotBulb) {
      for (const z of [zFly, front]) {
        cyl(shaft, b * 0.3, b * 0.42, dark, 0, 0, z, 'z');
        ring(shaft, b * 1.2, b * 0.19, iron, 0, 0, z, false);
        for (let i = 0; i < 3; i++) box(shaft, b * 0.14, b * 2.2, b * 0.18, dark, 0, 0, z).rotation.z = (i * Math.PI) / 3;
      }
    } else {
      mesh(
        shaft,
        turned(
          [
            [0.16 * b, -0.12 * b],
            [0.3 * b, -0.12 * b],
            [0.34 * b, -0.06 * b],
            [0.67 * b, -0.06 * b],
            [0.7 * b, -0.1 * b],
            [0.83 * b, -0.1 * b],
            [0.83 * b, 0.1 * b],
            [0.16 * b, 0.1 * b],
            [0.16 * b, -0.12 * b],
          ],
          44,
        ),
        dark,
        0,
        0,
        zFly,
      );
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        cyl(shaft, 0.048 * b, 0.235 * b, steel, Math.sin(a) * b * 0.245, Math.cos(a) * b * 0.245, zFly, 'z', 6);
      }
      ring(shaft, b * 0.79, b * 0.025, steel, 0, 0, zFly + 0.1 * b, false);
      cyl(shaft, b * 0.38, b * 0.16, dark, 0, 0, front, 'z', 32);
      for (const dz of [-0.08, 0, 0.08]) ring(shaft, 0.38 * b, b * 0.021, steel, 0, 0, front + dz * b, false);
      cyl(shaft, b * 0.09, b * 0.08, steel, 0, 0, nose - 0.01 * b, 'z', 6);
    }
  } else {
    // Aircraft output flange. The short exposed blade roots are part of
    // the hub, keeping full-size blades out of the inspection volume.
    const hub = moving(plan.rotating ? block : crankPart);
    hub.userData.role = 'propeller-hub';
    if (engineProfile(config) === 'merlin') hub.position.set(0, 0.96 * b, -1.05 * b);
    const ratio = plan.rotating ? 1 : (config.propellerRatio ?? 1);
    if (!plan.rotating)
      updates.push((a) => {
        hub.rotation.z = -a * ratio;
      });
    const z = front - b * 0.54;
    mesh(
      block,
      turned(
        [
          [0.18 * b, 0],
          [0.48 * b, 0],
          [0.48 * b, -0.135 * b],
          [0.3 * b, -0.36 * b],
          [0.24 * b, -0.42 * b],
          [0.18 * b, -0.42 * b],
          [0.18 * b, 0],
        ],
        32,
      ),
      aluminium,
      0,
      0,
      front + 0.16 * b,
    );
    cyl(hub, 0.217 * b, 0.44 * b, steel, 0, 0, z + 0.17 * b, 'z');
    if (config.propellerEnabled !== false) {
      const blades = config.propellerBlades ?? 2;
      for (let i = 0; i < blades; i++) {
        const a = (i * TAU) / blades;
        const root = box(
          hub,
          b * 0.28,
          b * 0.53,
          b * 0.182,
          plan.rotating ? walnut : dark,
          Math.sin(a) * b * 0.435,
          Math.cos(a) * b * 0.435,
          z,
          true,
        );
        root.rotation.z = -a;
      }
    }
    for (const side of [-1, 1]) cyl(hub, b * 0.39, b * 0.056, steel, 0, 0, z + side * b * 0.12, 'z', 28);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * TAU) / 8;
      cyl(hub, b * 0.044, b * 0.34, brass, b * 0.31 * Math.sin(a), b * 0.31 * Math.cos(a), z, 'z', 6);
    }
    cyl(hub, 0.13 * b, 0.12 * b, dark, 0, 0, z - 0.175 * b, 'z', 6);
  }
  if (plan.rotating) {
    const mount = part('block', 0, vec(0, 0, b * 0.7), true);
    mount.userData.role = 'fixed-engine-mount';
    const z = rear + b * 0.31;
    ring(mount, b * 0.78, b * 0.075, dark, 0, 0, z, false);
    cyl(mount, b * 0.255, b * 0.14, steel, 0, 0, z, 'z');
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      box(mount, 0.088 * b, 0.59 * b, 0.084 * b, dark, 0.49 * b * Math.sin(a), 0.49 * b * Math.cos(a), z).rotation.z = -a;
      cyl(mount, 0.057 * b, 0.17 * b, steel, 0.78 * b * Math.sin(a), 0.78 * b * Math.cos(a), z, 'z', 6);
    }
  }
  updates.push((angle) => {
    shaft.rotation.z = plan.rotating ? 0 : -angle;
  });

  const bankIds = [...new Set(plan.cylinders.map((c) => c.bank))];
  for (const bank of bankIds) {
    const cylinders = plan.cylinders.filter((c) => c.bank === bank);
    const angle = cylinders[0].angle;
    const radial = plan.radial;
    const centreZ = radial ? cylinders[0].z : (cylinders[0].z + cylinders[cylinders.length - 1].z) / 2;
    const bankLength = radial ? b * 1.06 : plan.pitch * (cylinders.length - 1) + b * 1.08;
    const bankBlock = part('block', angle, vec(0, -b * 0.45, 0));
    if (!airCooled) {
      const outline = new THREE.Shape();
      const halfW = b * 0.66,
        halfL = bankLength / 2;
      outline.moveTo(-halfW, -halfL);
      outline.lineTo(halfW, -halfL);
      outline.lineTo(halfW, halfL);
      outline.lineTo(-halfW, halfL);
      outline.closePath();
      for (const c of cylinders) {
        const hole = new THREE.Path();
        hole.absarc(0, -(c.z - centreZ), b * 0.505, 0, TAU, true);
        outline.holes.push(hole);
      }
      const height = deck - base;
      const casting = mesh(
        bankBlock,
        new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false, curveSegments: 14 }),
        iron,
        0,
        base,
        centreZ,
      );
      casting.rotation.x = -Math.PI / 2;
      for (const side of [-1, 1]) {
        for (const lip of [base + 0.035 * b, deck - 0.055 * b])
          box(bankBlock, 0.095 * b, 0.102 * b, bankLength + 0.025 * b, iron, side * 0.65 * b, lip, centreZ);
        for (const c of cylinders) {
          box(bankBlock, 0.055 * b, height - 0.048 * b, 0.082 * b, iron, side * 0.68 * b, base + height / 2, c.z - 0.41 * b);
          cyl(bankBlock, 0.164 * b, 0.044 * b, iron, side * 0.676 * b, base + height * 0.55, c.z, 'x');
          cyl(bankBlock, 0.131 * b, 0.026 * b, brass, side * 0.7 * b, base + height * 0.55, c.z, 'x');
          cyl(bankBlock, 0.11 * b, 0.018 * b, dark, side * 0.709 * b, base + height * 0.55, c.z, 'x');
          for (const y of [base + 0.1 * b, deck - 0.135 * b])
            cyl(bankBlock, 0.05 * b, 0.06 * b, steel, side * 0.712 * b, y, c.z - 0.41 * b, 'x', 6);
        }
      }
    }
    const head = part('head', angle, vec(0, b * 1.1, 0));
    const cover = part('covers', angle, vec(0, b * 1.9, 0));
    const valveGear = part('valvetrain', angle, vec(0, b * 1.45, 0));
    const intake = part('intake', angle, vec(-b * 1.3, b * 0.55, 0));
    const fuel = part('fuel', angle, vec(-b * 1.5, b * 0.75, 0));
    const headers = part('headers', angle, vec(b * 1.25, 0, 0));
    const pistons = part('pistons', angle);
    const mirrorBank = !radial && plan.bankCount > 1 && angle < 0;
    if (mirrorBank) for (const component of [intake, fuel, headers]) component.scale.x = -1;
    const headContext = {
      mesh,
      cyl,
      box,
      moving,
      front,
      rear,
      updates,
      materials: { aluminium, steel, iron, dark, brass, rubber, exhaustMetal },
    };
    const coverTop = deck + b * (config.engineCycle === 'two' ? 0.54 : config.valvetrainLayout === 'ohv' ? 0.845 : 1.05);
    if (airCooled || hotBulb) {
      for (const c of cylinders) {
        if (hotBulb) {
          cyl(head, b * 0.53, b * 0.36, iron, 0, deck + b * 0.18, c.z, 'y', 24);
          cyl(cover, b * 0.49, b * 0.065, aluminium, 0, deck + b * 0.392, c.z, 'y', 24);
          for (let i = 0; i < 6; i++)
            cyl(
              cover,
              b * 0.041,
              b * 0.076,
              steel,
              Math.sin((i * TAU) / 6) * b * 0.4,
              deck + b * 0.43,
              c.z + Math.cos((i * TAU) / 6) * b * 0.4,
              'y',
              6,
            );
          continue;
        }
        headCasting(config, plan, [c], head, bankLength, c.z, mirrorBank, true, gasket, headContext);
        for (let fin = 0; fin < 4; fin++)
          ring(head, b * (0.558 - fin * 0.007), b * 0.028, iron, 0, deck + b * (0.05 + fin * 0.085), c.z);
        if (radial) {
          const side = c.row ? 1 : -1;
          cyl(cover, b * 0.075, b * 0.08, steel, 0, deck + b * 0.397, c.z + side * b * 0.29);
        } else box(cover, b * 1.03, b * 0.09, b * 0.94, aluminium, 0, coverTop - b * 0.045, c.z, true);
        if (config.dieselId) continue;
        const plug = new THREE.Group();
        plug.position.set(-b * 0.39, deck + b * 0.205, c.z + b * 0.285);
        plug.rotation.y = Math.PI / 5;
        head.add(plug);
        cyl(plug, b * 0.071, b * 0.11, steel, -b * 0.053, 0, 0, 'x', 6);
        cyl(plug, b * 0.05, b * 0.135, porcelain, -b * 0.169, 0, 0, 'x', 12);
        cyl(plug, b * 0.03, b * 0.065, brass, -b * 0.265, 0, 0, 'x', 10);
      }
    } else {
      headCasting(config, plan, cylinders, head, bankLength, centreZ, mirrorBank, false, gasket, headContext);
      valveCover(headContext, config, plan, cylinders, cover, bankLength, centreZ, coverTop, appearance.cover, paint, gasket);
    }
    buildValveGear(config, plan, cylinders, valveGear, bankLength, centreZ, mirrorBank, headContext);

    for (const c of cylinders) {
      if (airCooled) {
        const height = deck - base;
        const barrel = mesh(
          bankBlock,
          turned(
            [
              [0.503 * b, 0],
              [0.54 * b, 0],
              [0.54 * b, height],
              [0.503 * b, height],
              [0.503 * b, 0],
            ],
            24,
            'y',
          ),
          aluminium,
          0,
          base,
          c.z,
        );
        barrel.name = 'Cylinder barrel';
        // Flat annular fins and a mounting flange, all joined to the liner.
        const finCount = Math.min(18, Math.max(8, Math.round(height / (0.089 * b))));
        for (let fin = 0; fin < finCount; fin++) {
          const y = base + 0.11 * b + (fin * (height - 0.115 * b)) / finCount;
          mesh(
            bankBlock,
            turned(
              [
                [0.534 * b, 0],
                [0.606 * b, 0],
                [0.606 * b, 0.023 * b],
                [0.534 * b, 0.023 * b],
              ],
              20,
              'y',
            ),
            iron,
            0,
            y,
            c.z,
          );
        }
        mesh(
          bankBlock,
          turned(
            [
              [0.51 * b, -0.06 * b],
              [0.605 * b, -0.06 * b],
              [0.605 * b, 0.09 * b],
              [0.51 * b, 0.09 * b],
            ],
            24,
            'y',
          ),
          iron,
          0,
          base,
          c.z,
        );
      }
      const piston = moving(pistons);
      piston.position.z = c.z;
      // Leave visible radial clearance to the oscillating, faceted sleeve wall.
      if (config.sleeveValves) piston.scale.set(0.982, 1, 0.982);
      piston.userData.mechanism = 'piston';
      piston.userData.cylinderIndex = c.index;
      const rod = moving(pistons);
      rod.userData.mechanism = 'conrod';
      rod.userData.cylinderIndex = c.index;
      mechanics.pistonAndRod(c, piston, rod);
      // A local datum for each bearing, including multiple rods on one journal.
      const crankThrow = moving(crankPart);
      crankThrow.position.z = c.z;
      crankThrow.userData.mechanism = 'crank-throw';
      crankThrow.userData.cylinderIndex = c.index;
      const state = cylinderMotion(plan, c, 0);
      updates.push((a, _turbo, firing) => {
        cylinderMotion(plan, c, a, state);
        piston.position.y = state.pistonY;
        rod.position.set(state.pinX / 2, (state.pinY + state.pistonY) / 2, c.z);
        rod.rotation.z = Math.atan2(state.pinX, state.pistonY - state.pinY);
        crankThrow.rotation.z = -(plan.rotating ? c.throwPhase : a + c.throwPhase);
      });
    }
    if(config.dieselId) {
      // The pump feeds individual hard lines, a shared high-pressure rail,
      // or the low-pressure gallery of cam-actuated unit injectors.
      const mechanical=config.dieselInjection==='mechanical'||config.dieselInjection==='indirect';
      const unit=config.dieselInjection==='unit';
      const feedX=(radial?-.4:-.49)*b, z0=cylinders[0].z;
      const y=radial?deck+.43*b:coverTop;
      const pumpZ=mechanical?centreZ:z0-.18*b;
      const pumpScale=config.dieselPump==='race'?1.23:config.dieselPump==='sport'?1.1:1;
      const diameter=b*(config.dieselNozzle==='race'?.093:config.dieselNozzle==='plus'?.084:.073);
      fuel.userData.role='diesel-injection';
      fuel.userData.injectors=cylinders.length;
      if(!radial){
        const pumpLength=mechanical?b*(.22+.13*cylinders.length):.32*b;
        box(fuel,.22*b*pumpScale,.16*b,pumpLength,iron,feedX,y+.08*b,pumpZ,true);
        cyl(fuel,.073*b*pumpScale,pumpLength+.05*b,steel,feedX,y+.08*b,pumpZ,'z',12);
        if(!mechanical) cyl(fuel,b*(unit?.034:.062),bankLength-.3*b,unit?copper:steel,feedX,y+.15*b,centreZ,'z');
      }
      for(const [i,c] of cylinders.entries()){
        const z=c.z, zFeed=mechanical?centreZ+(i-(cylinders.length-1)/2)*.13*b:z;
        const x=(radial?-.31:config.dieselInjection==='indirect'?-.23:-.09)*b;
        const stem=cyl(fuel,diameter,y-deck+.14*b,steel,x,(y+deck)/2+.09*b,z,'y',10);
        stem.name='Diesel injector '+(c.index+1);
        cyl(fuel,diameter*1.32,.061*b,brass,x,y+.054*b,z,'y',6);
        cyl(fuel,diameter*.84,.104*b,mechanical?steel:dark,x,y+.173*b,z,'y',10);
        if(!mechanical)box(fuel,.125*b,.082*b,.093*b,dark,x+.074*b,y+.18*b,z,true);
        cyl(fuel,.041*b,.082*b,brass,feedX,y+.16*b,zFeed,'y',6);
        pipe(fuel,[[feedX,y+.175*b,zFeed],[feedX+.028*b,y+.236*b,zFeed],
          [x-.135*b,y+.25*b,z],[x,y+.16*b,z]],(unit?.016:.021)*b,unit?rubber:steel);
      }
    }
    buildBankPlumbing(config, plan, cylinders, {
      intake,
      headers,
      fuel,
      part,
      mesh,
      pipe,
      box,
      ring,
      cyl,
      front,
      rear,
      materials: { aluminium, steel, iron, dark, brass, rubber, exhaustMetal, copper, blue },
    });
    if (hotBulb) {
      const bulb = mesh(fuel, new THREE.SphereGeometry(b * 0.4, 20, 12), exhaustMetal, -b * 0.85, deck + b * 0.18, centreZ);
      bulb.name = 'Hot-bulb combustion chamber';
      bulb.userData.role = 'hot-bulb';
      cyl(fuel, b * 0.16, b * 0.5, iron, -b * 0.62, deck + b * 0.18, centreZ, 'x');
      pipe(
        fuel,
        [
          [-b * 0.88, deck + b * 0.55, centreZ],
          [-b * 1.1, deck * 0.65, centreZ],
          [-b * 0.75, b * 0.35, centreZ],
        ],
        b * 0.028,
        brass,
      );
      cyl(fuel, b * 0.065, b * 0.18, brass, -b * 0.85, deck + b * 0.6, centreZ);
    }
  }

  if (plan.radial) {
    if (!plan.rotating) {
      const intake = part('intake', 0, vec(0, 0, b * 1.3));
      ring(intake, b * 1.1, b * 0.14, aluminium, 0, 0, rear + b * 0.35, false);
    }
    const fuel = part('fuel', 0, vec(0, -b, b * 1.4), plan.rotating);
    fuel.userData.role = plan.rotating ? 'fixed-fuel-feed' : 'radial-carburettor';
    if (plan.rotating) {
      mesh(
        fuel,
        turned([
          [0.082 * b, 0.33 * b],
          [0.13 * b, 0.33 * b],
          [0.13 * b, 1.075 * b],
          [0.082 * b, 1.075 * b],
          [0.082 * b, 0.33 * b],
        ]),
        brass,
        0,
        0,
        rear,
      );
      if (config.valvesPerCylinder > 1) box(fuel, b * 0.28, b * 0.35, b * 0.26, brass, 0, -b * 0.12, rear + b * 0.85, true);
      const inlet = mesh(fuel, new THREE.CylinderGeometry(b * 0.23, b * 0.13, b * 0.35, 20, 1, true), steel, 0, 0, rear + b * 1.15);
      inlet.rotation.x = Math.PI / 2;
      cyl(fuel, b * 0.035, b * 0.27, brass, b * 0.18, b * 0.12, rear + b * 0.85);
    } else {
      // Metering body sits on the induction ring. Keep it inboard of the
      // exhaust collector and clear of the supercharger drive on the axis.
      const injection = config.injectionType;
      const isCarb = injection === 'carb';
      fuel.userData.role = isCarb ? 'radial-carburettor' : 'radial-metering-body';
      box(fuel, b * 0.41, b * 0.32, b * 0.35, isCarb ? brass : steel, 0, -b * 0.91, rear + b * 0.35, true);
      if (config.induction === 'na') {
        cyl(fuel, b * 0.155, b * 0.36, steel, 0, -b * 0.84, rear + b * 0.605, 'z');
        if (config.airCleaner === 'airbox') box(fuel, b * 0.39, b * 0.35, b * 0.26, dark, 0, -b * 0.84, rear + b * 0.83, true);
        else ring(fuel, b * 0.151, b * 0.022, brass, 0, -b * 0.84, rear + b * 0.785, false);
      }
    }
    if (!plan.rotating && (config.applicationType !== 'plane' || config.planeExhaust !== 'stubs' || config.induction === 'turbo')) {
      const exhaust = part('exhaust', 0, vec(0, 0, b * 1.7));
      exhaust.name = 'Radial exhaust collector ring';
      exhaust.userData.role = 'upstream-exhaust-collector';
      for (const shift of twinScroll ? [-0.18, 0.18] : [0]) {
        ring(exhaust, b * 1.3, b * (twinScroll ? 0.12 : 0.16), exhaustMetal, 0, 0, rear + b * (0.75 + shift), false);
      }
      if (config.induction !== 'turbo')
        pipe(
          exhaust,
          [
            [b * 1.3, 0, rear + b * 0.75],
            [b * 1.8, -b * 0.5, rear + b * 0.95],
            [b * 2.5, -b, rear + b * 1.5],
          ],
          b * 0.19,
          exhaustMetal,
        );
    }
    if (!config.sleeveValves && config.engineCycle !== 'two') {
      const gear = part('valvetrain');
      gear.userData.role = 'central-cam-ring';
      radialCams(config, plan, gear, {
        mesh,
        cyl,
        box,
        moving,
        front,
        rear,
        updates,
        materials: { aluminium, steel, iron, dark, brass, rubber, exhaustMetal },
      });
    }
  }

  const engineContext = {
    part,
    moving,
    mesh,
    box,
    cyl,
    ring,
    pipe,
    materials: { aluminium, steel, iron, dark, brass, rubber, exhaustMetal },
    updates,
    front,
    rear,
  };
  buildInductionScene(config, plan, engineContext);
  buildProfiles(config, plan, engineContext);
  buildAccessories(config, plan, engineContext);
  }

  // Merge stationary geometry by material within each removable assembly.
  // Pistons, rods, cranks and valve mechanisms remain independent transforms.
  function compact(group: THREE.Group) {
    group.updateWorldMatrix(true, true);
    const inverse = group.matrixWorld.clone().invert();
    const buckets = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    const remove: THREE.Mesh[] = [];
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      for (let node: THREE.Object3D | null = object; node && node !== group; node = node.parent) if (node.userData.moving) return;
      const material = object.material as THREE.MeshStandardMaterial;
      const geometry = (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld),
      );
      // Parametric volutes/rotors do not require texture coordinates, whereas
      // the stock castings have them. Batching still needs matching attributes.
      if (!geometry.getAttribute('uv'))
        geometry.setAttribute(
          'uv',
          new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2),
        );
      if (!buckets.has(material)) buckets.set(material, []);
      buckets.get(material)!.push(geometry);
      remove.push(object);
    });
    remove.forEach((object) => object.removeFromParent());
    for (const [material, pieces] of buckets) {
      const merged = mergeGeometries(pieces, false);
      pieces.forEach((g) => g.dispose());
      if (!merged) throw new Error('Engine component geometry could not be combined');
      mesh(group, merged, material);
    }
  }
  for (const p of parts) {
    const movingGroups: THREE.Group[] = [];
    p.group.traverse((object) => {
      if (object instanceof THREE.Group && object.userData.moving) movingGroups.push(object);
    });
    movingGroups.forEach(compact);
    compact(p.group);
  }
  const instances = instanceMechanisms(parts, body, part);
  // Compaction and instancing replace the source buffers. Retain only geometry
  // actually attached to the scene, including shared springs and rotor profiles.
  const attached = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) attached.add(o.geometry);
  });
  for (const source of geometries)
    if (!attached.has(source)) {
      source.dispose();
      geometries.delete(source);
    }
  const finishes = new Set([paint]);
  const partMaterials = new Map<PartId, Set<THREE.MeshStandardMaterial>>();
  const clonesByPart = new Map<PartId, Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>>();
  for (const p of parts) {
    let clones = clonesByPart.get(p.id);
    if (!clones) clonesByPart.set(p.id, (clones = new Map()));
    p.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const original = object.material as THREE.MeshStandardMaterial;

      if (!clones.has(original)) {
        const clone = original.clone();
        materials.add(clone);
        if (original === paint) finishes.add(clone);
        // Keep each external pipe, its clamps and the cooler intact. Clip
        // the castings surrounding the moving mechanisms.
        if (
          (config.sleeveValves && p.id === 'valvetrain' && original === brass) ||
          ['block', 'covers', 'head'].includes(p.id) ||
          (p.id === 'induction' && shells.has(original))
        )
          shells.add(clone);
        clones.set(original, clone);
      }
      object.material = clones.get(original)!;
      if (!partMaterials.has(p.id)) partMaterials.set(p.id, new Set());
      partMaterials.get(p.id)!.add(object.material);
    });
  }
  updates.forEach((fn) => fn(0));
  instances.sync();
  const initialBounds = new THREE.Box3().setFromObject(root);
  const finish = createFinish(root, initialBounds, plan.bore, partMaterials, shells, finishes);
  const combustion = stack ? stack.effects() : buildCombustion(config, plan, root);
  const boost = buildBoostEffects(config, plan, root);
  let previousMode = '';
  let previousSelected: PartId | null | undefined;
  return {
    root,
    plan,
    bounds: initialBounds,
    setColour(colour: string) {
      finish.colour(colour);
    },
    update(angle: number, view: AssemblyView, turboPhase = 0, firing = true, state?: VisualState, dt = 0) {
      // Rotating-cylinder engines keep the crank fixed while their case revolves.
      // Use the same forward cycle phase for both architectures. On a rotary
      // the positive case rotation cancels the crank's relative -angle motion,
      // leaving its eccentric fixed without running the valve cycle backwards.
      // A chamber close-up uses the cylinder frame. Only head and valve
      // gear are visible there, so scrubbing keeps the selected bore in view.
      finish.apply(view.style ?? 'workshop');
      body.rotation.z = plan.rotating ? (view.inspectCaseAngle ?? angle) : 0;
      for (let i = 0; i < updates.length; i++) updates[i](angle, turboPhase, firing);
      hardware?.update(angle,state?.rpm??0,turboPhase,state?.throttle??0);
      for (const p of parts) {
        p.group.visible = !view.hidden.has(p.id) && !(p.id === 'valvetrain' && config.engineCycle === 'two');
        // Looking down the shaft at a selected rotor must not superimpose
        // neighbouring rotors or the rear flywheel on the tracked face.
        if(stack&&view.internals&&view.cylinder!=null){
          if(p.group.userData.flywheel || p.group.userData.cylinderIndex!==view.cylinder) p.group.visible=false;
        }
        p.group.position.copy(p.base).addScaledVector(p.offset, view.mode === 'exploded' ? view.explode : 0);
      }
      instances.sync();
      clip.normal.set(view.axis === 'x' ? -1 : 0, 0, view.axis === 'z' ? 1 : 0);
      const min = initialBounds.min[view.axis],
        max = initialBounds.max[view.axis];
      // Centre on the crank, independent of fitted intercoolers or tailpipes.
      // Remove the side facing the standard perspective camera first.
      const left = view.axis === 'x' ? min : -max;
      const right = view.axis === 'x' ? max : -min;
      clip.constant = view.cut < 0.5 ? left * (1 - 2 * view.cut) : right * (2 * view.cut - 1);
      if (previousMode !== view.mode) {
        shells.forEach((m) => {
          m.clippingPlanes = view.mode === 'cutaway' ? [clip] : [];
          m.needsUpdate = true;
        });
        previousMode = view.mode;
      }
      if (previousSelected !== view.selected) {
        for (const [id, values] of partMaterials)
          values.forEach((m) => {
            m.emissive.set(id === view.selected ? '#244f69' : '#000000');
            m.emissiveIntensity = id === view.selected ? 0.65 : 0;
          });
        previousSelected = view.selected;
      }
      if (state) {
        combustion.update(angle, view, state, dt);
        boost.update(angle, view, state, dt);
      }
    },
    dispose() {
      combustion.dispose();
      boost.dispose();
      instances.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
