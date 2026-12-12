import * as THREE from 'three';
import type { PartId } from './engineAssembly';
import type { FinishMode } from './enginePresentation';

const colours: Record<PartId, string> = {
  crank: '#d1a268',
  pistons: '#d9e3eb',
  valvetrain: '#70bdab',
  intake: '#518db5',
  headers: '#be7855',
  exhaust: '#956f5e',
  fuel: '#afa47a',
  induction: '#7497b3',
  intercooler: '#98bfcb',
  covers: '#507981',
  block: '#526577',
  head: '#90a3b4',
};

// Bake short-range occlusion into the static castings. A bounded voxel grid
// avoids expensive ray queries, per-frame shadow maps and screen-space passes.
// Only the assembled static pose contributes. Moving mechanisms stay unshaded.
function bakeContact(root: THREE.Group, bounds: THREE.Box3, bore: number) {
  const objects: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || !o.geometry.attributes.normal) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.moving) return;
    objects.push(o);
  });
  const origin = bounds.min,
    cell = Math.max(0.115 * bore, ...bounds.getSize(new THREE.Vector3()).divideScalar(90).toArray());
  const size = 100,
    grid = new Uint8Array(size ** 3);
  const v = new THREE.Vector3(),
    n = new THREE.Vector3(),
    normal = new THREE.Matrix3();
  const index = (x: number, y: number, z: number) => 4 + Math.floor(x) + size * (4 + Math.floor(y) + size * (4 + Math.floor(z)));
  for (const shade of [false, true])
    for (const mesh of objects) {
      const geo = mesh.geometry,
        pos = geo.attributes.position;
      const attr = shade ? new THREE.Uint8BufferAttribute(pos.count * 3, 3, true) : null;
      normal.getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(origin).divideScalar(cell);
        if (!attr) {
          grid[index(v.x, v.y, v.z)] = 1;
          continue;
        }
        n.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(normal).normalize();
        const x = v.x + 1.45 * n.x,
          y = v.y + 1.45 * n.y,
          z = v.z + 1.45 * n.z;
        const occlusion =
          grid[index(x, y, z)] * 2 +
          grid[index(x + 0.82, y, z)] +
          grid[index(x - 0.82, y, z)] +
          grid[index(x, y + 0.82, z)] +
          grid[index(x, y - 0.82, z)] +
          grid[index(x, y, z + 0.82)] +
          grid[index(x, y, z - 0.82)];
        const value = 1 - 0.052 * occlusion;
        attr.setXYZ(i, value, value, value);
      }
      if (attr) geo.setAttribute('color', attr);
    }
  // A material can also be shared by an unshaded pulley, gear or shaft.
  const shaded = new Set(objects.map((m) => m.material));
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && shaded.has(o.material) && !o.geometry.attributes.color) {
      const bytes = new Uint8Array(o.geometry.attributes.position.count * 3).fill(255);
      o.geometry.setAttribute('color', new THREE.Uint8BufferAttribute(bytes, 3, true));
    }
  });
  return shaded;
}

export function createFinish(
  root: THREE.Group,
  bounds: THREE.Box3,
  bore: number,
  parts: Map<PartId, Set<THREE.MeshStandardMaterial>>,
  shells: Set<THREE.MeshStandardMaterial>,
  paint: Set<THREE.MeshStandardMaterial>,
) {
  const shaded = bakeContact(root, bounds, bore);
  const entries = Array.from(parts).flatMap(([id, ms]) =>
    Array.from(ms, (m) => ({
      id,
      m,
      colour: m.color.clone(),
      rough: m.roughness,
      metal: m.metalness,
      side: m.side,
      bump: m.bumpScale,
      ghost: !['crank', 'pistons', 'valvetrain', 'induction'].includes(id) || shells.has(m),
    })),
  );
  let previous: FinishMode | undefined;
  return {
    colour(hex: string) {
      for (const e of entries)
        if (paint.has(e.m)) {
          e.colour.set(hex);
          if (previous !== 'engineering') e.m.color.copy(e.colour);
        }
    },
    apply(mode: FinishMode) {
      if (mode === previous) return;
      previous = mode;
      for (const { m, id, colour, metal, rough, side, bump, ghost } of entries) {
        const xray = mode === 'xray' && ghost,
          diagram = mode === 'engineering';
        m.color.copy(colour);
        if (diagram && metal > 0.15) m.color.lerp(new THREE.Color(colours[id]), 0.73);
        if (xray) m.color.set('#80bfdc');
        m.roughness = diagram ? 0.67 : rough;
        m.metalness = diagram ? 0.18 : xray ? 0.12 : metal;
        m.bumpScale = diagram ? 0 : bump;
        m.vertexColors = mode === 'workshop' && shaded.has(m);
        m.transparent = xray;
        m.depthWrite = !xray;
        m.side = xray ? THREE.FrontSide : side;
        m.opacity = xray ? (shells.has(m) ? 0.105 : 0.15) : 1;
        m.needsUpdate = true;
      }
    },
  };
}
