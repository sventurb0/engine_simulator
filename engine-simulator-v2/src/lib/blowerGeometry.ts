import * as THREE from 'three';

const tau = 2 * Math.PI;

// Generate a matched cycloidal pair. A rolling circle producing an addendum on
// one wheel also generates its mate's dedendum. Different rolling radii make
// the screw driver convex and its mate deeply fluted. All dimensions are in
// fractions of centre distance. Phase zero puts the drive tip on the -X ray.
export function rotorSpec(screw: boolean, follower: boolean, gear = false) {
  const teeth = screw && follower ? 5 : 3;
  const pitch = screw ? teeth / 8 : 0.5;
  const ratio = follower ? -3 / teeth : 1;
  const lobes = teeth * (gear ? 5 : 1);
  const period = pitch / lobes;
  const rise = period * (screw && !gear ? (follower ? 0.24 : 0.76) : 0.5);
  const twist = gear ? 0 : -(screw ? Math.PI * 1.3 : Math.PI / 3) * ratio;
  const phase = follower ? -Math.PI / lobes : Math.PI;
  return { lobes, pitch, rise, twist, ratio, phase, gear, outer: pitch + 2 * rise };
}

type Profile = ReturnType<typeof rotorSpec>;

export function rotorOutline({ lobes, pitch, rise, gear }: Profile) {
  const points: THREE.Vector2[] = [];
  const clearance = gear ? 0.994 : 0.982;
  const fall = pitch / lobes - rise;
  const n = gear ? 5 : 14;
  for (let i = 0; i < lobes; i++) {
    let base = tau * (i / lobes - rise / pitch / 2);
    for (const r of [rise, -fall]) {
      for (let j = 0; j < n; j++) {
        const t = (((tau * j) / n) * Math.abs(r)) / pitch;
        const a = base + t,
          h = base + (t * (pitch + r)) / r;
        points.push(
          new THREE.Vector2((pitch + r) * Math.cos(a) - r * Math.cos(h), (pitch + r) * Math.sin(a) - r * Math.sin(h)).multiplyScalar(
            clearance,
          ),
        );
      }
      base += (tau * Math.abs(r)) / pitch;
    }
  }
  return points;
}

export function rotorMesh(spec: Profile, distance: number, length: number) {
  const outline = rotorOutline(spec),
    vertices: number[] = [],
    faces: number[] = [];
  const n = outline.length,
    depth = Math.max(1, Math.ceil(Math.abs(spec.twist) * 8));
  for (let k = 0; k <= depth; k++) {
    const phi = (spec.twist * k) / depth,
      c = Math.cos(phi),
      s = Math.sin(phi);
    outline.forEach(({ x, y }, i) => {
      vertices.push(distance * (x * c - y * s), distance * (x * s + y * c), length * (k / depth - 0.5));
      if (k === depth) return;
      const a = k * n + i,
        b = k * n + ((i + 1) % n);
      faces.push(a, b, a + n, a + n, b, b + n);
    });
  }
  // Duplicate the perimeter for the flat end faces to retain a crisp edge.
  for (const layer of [0, depth]) {
    const offset = vertices.length / 3;
    vertices.push(...vertices.slice(layer * n * 3, (layer + 1) * n * 3));
    vertices.push(0, 0, length * (layer / depth - 0.5));
    for (let i = 0; i < n; i++) {
      const a = offset + i,
        b = offset + ((i + 1) % n);
      if (layer) faces.push(a, b, offset + n);
      else faces.push(b, a, offset + n);
    }
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  mesh.setIndex(faces);
  mesh.computeVertexNormals();
  return mesh;
}
