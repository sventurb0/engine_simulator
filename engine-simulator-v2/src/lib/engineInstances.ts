import * as THREE from 'three';
import type { PartId } from './engineAssembly';

// Compaction bakes a local transform into each buffer. Compare local surfaces,
// since equal vertex counts alone would conflate inlet and exhaust dimensions.
function sameSurface(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  for (const name of ['position', 'normal']) {
    const x = a.getAttribute(name).array,
      y = b.getAttribute(name).array;
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 1e-6) return false;
  }
  return true;
}

type Entry = { id: PartId; group: THREE.Group };
type Candidate = { sample: THREE.Mesh; sources: THREE.Group[]; id: PartId };
export function instanceMechanisms(parts: Entry[], body: THREE.Group, makePart: (id: PartId) => THREE.Group) {
  const buckets = new Map<string, Candidate[]>();
  for (const { id, group } of parts) {
    if (group.parent !== body || group.scale.x < 0 || (id !== 'pistons' && id !== 'valvetrain')) continue;
    for (const source of group.children) {
      if (!(source instanceof THREE.Group) || !source.userData.mechanism) continue;
      for (const child of [...source.children]) {
        if (!(child instanceof THREE.Mesh)) continue;
        const key = [id, source.userData.mechanism, child.material.id, child.geometry.attributes.position.count].join('/');
        let list = buckets.get(key);
        if (!list) buckets.set(key, (list = []));
        let match = list.find((v) => sameSurface(v.sample.geometry, child.geometry));
        if (!match) {
          match = { sample: child, sources: [], id };
          list.push(match);
        }
        child.removeFromParent();
        match.sources.push(source);
      }
    }
  }
  const batches: { mesh: THREE.InstancedMesh; sources: THREE.Group[] }[] = [];
  const containers = new Map<PartId, THREE.Group>();
  for (const list of buckets.values())
    for (const { id, sample, sources } of list) {
      if (sources.length === 1) {
        sources[0].add(sample);
        continue;
      }
      let parent = containers.get(id);
      if (!parent) containers.set(id, (parent = makePart(id)));
      const mesh = new THREE.InstancedMesh(sample.geometry, sample.material, sources.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.name = sources[0].userData.mechanism;
      mesh.userData.cylinders = sources.map((source) => source.userData.cylinderIndex);
      parent.add(mesh);
      batches.push({ mesh, sources });
    }

  // Retain local joint frames for measurements and animation. Only the draw
  // operation is shared. Both transforms are relative to the revolving body.
  const matrix = new THREE.Matrix4();
  function sync() {
    for (const { mesh, sources } of batches) {
      for (let i = 0; i < sources.length; i++) {
        const source = sources[i],
          bank = source.parent!;
        bank.updateMatrix();
        source.updateMatrix();
        mesh.setMatrixAt(i, matrix.multiplyMatrices(bank.matrix, source.matrix));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingBox = null;
      mesh.boundingSphere = null;
    }
  }
  return {
    sync,
    dispose() {
      for (const batch of batches) batch.mesh.dispose();
    },
  };
}
