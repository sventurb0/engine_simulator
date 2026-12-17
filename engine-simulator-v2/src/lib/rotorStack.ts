import * as T from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyView } from './engineAssemblyScene';
import type { VisualState } from './enginePresentation';
import type { RotaryMaterials, RotaryPart } from './wankelAssembly';
import { rotorPoint, rotorLayout, rotary } from './wankel';

const tau = Math.PI * 2,
  e = 0.145;
const colours = [0x53bef8, 0xb699ff, 0xffa24e, 0xaab9c7];
const point = (a: number, r: number) => new T.Vector2(r * Math.cos(a), r * Math.sin(a));
const housing = (t: number) => new T.Vector2(...rotorPoint(t));
const face = (i: number, t: number) => {
  const a = (tau * i) / 3;
  return point(a, 1)
    .lerp(point(a + tau / 3, 1), t)
    .add(point(a + Math.PI / 3, 0.177 * 4 * t * (1 - t)));
};
const path = (f: (t: number) => T.Vector2, n = 120) => Array.from({ length: n }, (_, i) => f(i / n));
const phase = (a: number) => Math.floor(((((a + Math.PI / 2) % tau) + tau) % tau) / (Math.PI / 2)) % 4;

export function buildRotorStack(config: SimConfig, part: RotaryPart, materials: RotaryMaterials) {
  const { width, pitch } = rotorLayout(config);
  const spec = rotary(config)!;
  const { aluminium: alloy, iron, brass: gold, dark: black } = materials;
  function solid(group: T.Group, shape: T.Shape, depth: number, z: number, mat: T.Material) {
    const geo = new T.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSize: 0.006,
      bevelThickness: 0.006,
      bevelSegments: 1,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.z = z;
    group.add(mesh);
    return mesh;
  }
  function disc(group: T.Group, x: number, y: number, r: number, z: number, depth: number, m: T.Material, n = 22) {
    const mesh = solid(group, new T.Shape(path((t) => point(t * tau, r), n)), depth, z, m);
    mesh.position.x = x;
    mesh.position.y = y;
    return mesh;
  }
  const cavity = path((t) => housing(t * tau), 144);
  const rim = new T.Shape(cavity.map((v) => v.clone().multiplyScalar(1.222)));
  rim.holes.push(new T.Path([...cavity].reverse()));
  const plate = new T.Shape(cavity.map((v) => v.clone().multiplyScalar(1.2)));
  plate.holes.push(new T.Path(path((t) => point(-t * tau, 0.18))));
  const triangle = new T.Shape([0, 1, 2].flatMap((i) => path((t) => face(i, t), 36)));
  triangle.holes.push(new T.Path(path((t) => point(-t * tau, 0.37))));
  // Align zero shaft degrees with the start of intake on the marked face.
  const journalAngle = (angle: number, index: number) => angle - 1.25 * tau + (index * tau) / spec.rotors;
  const modules = Array.from({ length: spec.rotors }, (_, j) => {
    const separation = (j - (spec.rotors - 1) / 2) * 1.28;
    const body = part('block', [0, -0.64, separation]);
    const rotors = part('pistons', [0, 0.58, separation]);
    const journals = part('crank', [0, 0, separation]);
    for (const g of [body, rotors, journals]) g.userData.cylinderIndex = j;
    // The common renderer looks along +Z from the front drive.
    const station = (parent: T.Group) => {
      const node = new T.Group();
      node.position.z = -j * pitch;
      node.scale.z = width / 0.41;
      node.rotation.z = Math.PI / 2;
      parent.add(node);
      return node;
    };
    const sleeve = station(body);
    const unit = station(rotors);
    const rotor = new T.Group(),
      shaft = new T.Group();
    unit.add(rotor);
    station(journals).add(shaft);
    rotor.userData = { moving: true, mechanism: 'rotor', cylinderIndex: j };
    shaft.userData.moving = true;
    solid(sleeve, rim, 0.41, -0.41, alloy);
    solid(sleeve, plate, (0.177 * 0.41) / width, -0.41 - (0.18 * 0.41) / width, iron);
    for (let k = 0; k < 16; k++) {
      const v = housing((k * tau) / 16).multiplyScalar(1.114);
      disc(sleeve, v.x, v.y, 0.044, 0, 0.026, iron, 6);
      disc(sleeve, v.x, v.y, 0.019, 0.028, 0.01, alloy, 6);
    }
    for (let k = 0; k < 4; k++) solid(sleeve, rim, 0.015, -0.09 * (k + 1), iron).scale.set(1.018, 1.018, 1);
    solid(rotor, triangle, 0.36, -0.385, iron);
    for (let k = 0; k < 3; k++) {
      const a = (k * tau) / 3,
        v = point(a, 0.964);
      disc(rotor, v.x, v.y, 0.027, -0.383, 0.38, gold, 8);
      const pocket = point(a + Math.PI / 3, 0.529);
      const recess = disc(rotor, pocket.x, pocket.y, 0.086, -0.021, 0.015, black);
      recess.scale.y = 2.8;
      recess.rotation.z = a + Math.PI / 3;
      const u = point(a, 0.65);
      disc(rotor, u.x, u.y, 0.102, -0.016, 0.018, alloy);
      disc(rotor, u.x, u.y, 0.082, 0.002, 0.009, black);
    }
    const dot = point(Math.PI / 3, 0.443);
    disc(rotor, dot.x, dot.y, 0.041, 0, 0.022, gold);
    disc(shaft, e, 0, 0.355, -0.39, 0.37, alloy);
    disc(shaft, 0, 0, 0.166, -0.46, 0.55, black);
    disc(shaft, 0, 0, 0.119, 0.09, 0.022, alloy);
    disc(shaft, 0.082, 0, 0.019, 0.113, 0.007, gold);

    return { unit, rotor, shaft };
  });
  function move(angle: number) {
    modules.forEach(({ rotor, shaft }, j) => {
      const phi = journalAngle(angle, j);
      rotor.position.set(e * Math.cos(phi), e * Math.sin(phi), 0);
      rotor.rotation.z = phi / 3;
      shaft.rotation.z = phi;
    });
  }
  // Attach translucent chamber overlays after material batching. They
  // should never enter the model bounds, picking or contact shadows.
  function effects() {
    const chambers = modules.map(({ unit }) => {
      const pockets = [0, 1, 2].map(() => {
        const geometry = new T.BufferGeometry();
        const attr = new T.BufferAttribute(new Float32Array(41 * 6), 3);
        geometry.setAttribute('position', attr);
        const indices: number[] = [];
        for (let k = 0; k < 80; k += 2) indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        geometry.setIndex(indices);
        const material = new T.MeshBasicMaterial({ side: T.DoubleSide, transparent: true, opacity: 0.68 });
        const mesh = new T.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.userData.effect = true;
        mesh.visible = false;
        mesh.raycast = () => {};
        unit.add(mesh);
        return { mesh, material, attr };
      });

      return pockets;
    });
    return {
      update(angle: number, view: AssemblyView, state: VisualState, _dt: number) {
        const show =
          state.combustion &&
          view.mode !== 'exploded' &&
          !view.hidden.has('pistons') &&
          (view.internals ||
            view.mode === 'cutaway' ||
            view.style === 'xray' ||
            view.hidden.has('block') ||
            view.hidden.has('covers'));
        chambers.forEach((pockets, j) => {
          const phi = journalAngle(angle, j),
            t = phi / 3;
          const offset = point(phi, e);
          pockets.forEach(({ mesh, material, attr }, k) => {
            mesh.visible = !!show && (!view.internals || view.cylinder == null || j === view.cylinder);
            if (!mesh.visible) return;
            const which = phase(t + (k * tau) / 3 + Math.PI / 3);
            material.color.setHex(which === 2 && !state.firing ? 0x6092a3 : colours[which]);
            for (let m = 0; m <= 40; m++) {
              const v = housing(t + ((k + m / 40) * tau) / 3);
              const u = face(k, m / 40)
                .rotateAround(new T.Vector2(), t)
                .add(offset);
              attr.setXYZ(m * 2, v.x, v.y, -0.04);
              attr.setXYZ(m * 2 + 1, u.x, u.y, -0.04);
            }
            attr.needsUpdate = true;
          });
        });
      },
      dispose() {
        for (const row of chambers)
          for (const { mesh, material } of row) {
            mesh.geometry.dispose();
            material.dispose();
          }
      },
    };
  }
  return { move, effects };
}
