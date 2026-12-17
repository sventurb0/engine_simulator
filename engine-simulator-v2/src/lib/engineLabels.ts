import * as THREE from 'three';
import type { AssemblyPlan, PartId } from './engineAssembly';
import type { AssemblyView } from './engineAssemblyScene';

// Sample real vertices of each compacted part. Choose a point towards the
// camera from those remaining after clipping, including moving instances.
export function engineLabels(root: THREE.Group, plan: AssemblyPlan) {
  const pistons: THREE.Object3D[] = [];
  const parts = plan.parts.map(({ id, label }) => ({ id, label, mesh: null as THREE.Mesh | null, count: 0, x: 0, y: 0 }));
  root.traverse((o) => {
    if (o.userData.mechanism === 'piston'||o.userData.mechanism==='rotor') pistons[o.userData.cylinderIndex] = o;
    if (!(o instanceof THREE.Mesh) || o.userData.effect) return;
    let p = o.parent;
    while (p && !p.userData.part) p = p.parent;
    const part = parts.find((a) => a.id === p?.userData.part);
    if (part && o.geometry.attributes.position.count > part.count) {
      part.count = o.geometry.attributes.position.count;
      part.mesh = o;
    }
  });
  const v = new THREE.Vector3(),
    m = new THREE.Matrix4(),
    instance = new THREE.Matrix4();
  const priority: PartId[] = [
    'induction',
    'pistons',
    'covers',
    'valvetrain',
    'headers',
    'block',
    'crank',
    'intake',
    'intercooler',
    'head',
    'exhaust',
    'fuel',
  ];
  parts.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
  const left: typeof parts = [],
    right: typeof parts = [];
  let drawn = false;
  return (canvas: HTMLCanvasElement, camera: THREE.Camera, view: AssemblyView, show: boolean) => {
    const { cylinder, hidden } = view;
    if (!drawn && !show && cylinder == null) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      d = Math.min(window.devicePixelRatio || 1, 1.5);
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawn = false;
    if (view.inspectCaseAngle != null) return;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    if (show) {
      left.length = right.length = 0;
      const limit = w < 500 ? 2 : 4;
      for (const part of parts) {
        const { id, mesh, count } = part;
        if (!mesh || hidden.has(id)) continue;
        if (id === 'pistons' && !hidden.has('block') && view.mode === 'assembled' && view.style !== 'xray') continue;
        const plane = (mesh.material as THREE.MeshStandardMaterial).clippingPlanes?.[0];
        m.copy(mesh.matrixWorld);
        if (mesh instanceof THREE.InstancedMesh) {
          const i = cylinder == null ? -1 : mesh.userData.cylinders?.indexOf(cylinder);
          mesh.getMatrixAt(i >= 0 ? i : 0, instance);
          m.multiply(instance);
        }
        let best = Infinity;
        for (let i = 0; i < count; i += Math.ceil(count / 80)) {
          v.fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(m);
          if (plane && plane.distanceToPoint(v) < 0) continue;
          const dist = v.distanceToSquared(camera.position);
          if (dist >= best) continue;
          v.project(camera);
          if (Math.abs(v.z) > 1 || Math.abs(v.x) > 0.94 || Math.abs(v.y) > 0.9) continue;
          best = dist;
          part.x = ((1 + v.x) * w) / 2;
          part.y = ((1 - v.y) * h) / 2;
        }
        if (best === Infinity) continue;
        const side = part.x < w / 2 ? left : right;
        if (side.length < limit) side.push(part);
        if (right.length === limit && left.length === limit) break;
      }
      for (const side of [left, right]) {
        side.sort((a, b) => a.y - b.y);
        const isLeft = side === left;
        let end = 60;
        for (const [i, item] of side.entries()) {
          const y = Math.min(h - 50 - 32 * (side.length - i - 1), Math.max(item.y, end + 32));
          end = y;
          const label = item.label;
          const width = Math.min(w * 0.32, ctx.measureText(label).width + 18),
            x = isLeft ? 10 : w - 10 - width;
          const edge = isLeft ? x + width : x;
          ctx.strokeStyle = '#a5d2e5b0';
          ctx.fillStyle = '#b7e9fc';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(edge, y);
          ctx.lineTo(edge + (isLeft ? 10 : -10), y);
          ctx.lineTo(item.x, item.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(item.x, item.y, 2.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0b1b2aea';
          ctx.beginPath();
          ctx.roundRect(x, y - 12, width, 24, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#daebfa';
          ctx.textAlign = 'left';
          ctx.fillText(label, x + 8, y, width - 16);
          drawn = true;
        }
      }
    }
    if (cylinder != null && pistons[cylinder] && !hidden.has('pistons')) {
      pistons[cylinder].getWorldPosition(v).project(camera);
      if (Math.abs(v.z) > 1) return;
      const x = ((1 + v.x) * w) / 2,
        y = ((1 - v.y) * h) / 2;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, 2 * Math.PI);
      ctx.fillStyle = '#102534d9';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffcd7c';
      ctx.stroke();
      ctx.fillStyle = '#ffda91';
      ctx.textAlign = 'center';
      ctx.fillText(String(cylinder + 1), x, y);
      drawn = true;
    }
  };
}
