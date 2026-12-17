import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyView } from './engineAssemblyScene';
import type { VisualState } from './enginePresentation';
import { cylinderMotion, valveEvent, valveLayout, valveLift, TAU, type AssemblyPlan } from './engineAssembly';

const radians = Math.PI / 180;
const smooth = THREE.MathUtils.smoothstep;
const cyan = new THREE.Color('#4ac6ff'),
  ember = new THREE.Color('#ff8751'),
  arc = new THREE.Color('#ecfcff');

// Burn duration and gas colours are explanatory. Phase comes from the same
// cylinder datum as the rod solver, so seeking and playing backwards agree.
export function chargeCycle(config: SimConfig, plan: AssemblyPlan) {
  const two = plan.cycle === TAU;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const transfer = !two && config.valvesPerCylinder === 1 && !config.sleeveValves;
  const inlet = valveEvent(config, true),
    exhaust = valveEvent(config, false);
  const result = { intake: 0, exhaust: 0, flash: 0, front: 0, heat: 0, spent: 0 };
  return (phase: number, state: VisualState) => {
    const degrees = phase / radians;
    const advance = hotBulb ? 0 : state.ignitionDeg;
    const elapsed = ((phase + plan.cycle + advance * radians + 1e-10) % plan.cycle) / radians;
    const lit = state.firing && state.rpm > 0;
    result.flash = lit && !config.dieselId && !hotBulb ? 1 - smooth(elapsed, 1, 13) : 0;
    result.front = lit ? 0.025 + 1.65 * smooth(elapsed, 0, 73) : 0;
    result.heat = lit ? 1 - smooth(elapsed, 29, 123 + advance) : 0;
    result.spent = lit ? smooth(elapsed, 24, 85) * (1 - smooth(elapsed, (two ? 135 : 303) + advance, (two ? 224 : 400) + advance)) : 0;
    if (two) {
      // Port opening intervals are representative of a loop-scavenged engine.
      result.intake = smooth(degrees, 125, 163) * (1 - smooth(degrees, 197, 235));
      result.exhaust = smooth(degrees, 110, 155) * (1 - smooth(degrees, 205, 250));
    } else {
      result.intake = transfer
        ? smooth(degrees, 501, 540) * (1 - smooth(degrees, 540, 575))
        : valveLift(config, phase, true, inlet) / Math.max(0.0001, inlet.peak);
      result.exhaust = valveLift(config, phase, false, exhaust) / Math.max(0.0001, exhaust.peak);
    }
    return result;
  };
}

// One low-cost bounding box per chamber. Integrate path length through the
// actual cylindrical volume instead of tinting a flat disc above the piston.
// All local shader distances are in bores measured down from the head face.
function gasMaterial(sparkIgnition: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { sparkIgnition: { value: sparkIgnition } },
    vertexShader: `
      attribute vec4 charge;
      attribute vec4 source;
      varying vec3 start, direction;
      varying vec4 phase, plug;
      void main() {
        mat4 axes = modelViewMatrix * instanceMatrix;
        vec4 p = axes * vec4(position,1.);
        float height = length(axes[1].xyz)/length(axes[0].xyz);
        start = vec3(position.x,(position.y-.5)*height,position.z);
        direction = vec3(dot(p.xyz,normalize(axes[0].xyz)),dot(p.xyz,normalize(axes[1].xyz)),dot(p.xyz,normalize(axes[2].xyz)));
        phase = charge;
        plug = source;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform bool sparkIgnition;
      varying vec3 start, direction;
      varying vec4 phase, plug;
      void main() {
        vec3 ray = normalize(direction);
        float denominator = max(.000001,dot(ray.xz,ray.xz));
        float k = dot(start.xz,ray.xz);
        float det = k*k - denominator*(dot(start.xz,start.xz)-.48*.48);
        if(det<=0.) discard;
        float entry = max(0.,(-k-sqrt(det))/denominator);
        float exitDist = (-k+sqrt(det))/denominator;
        if(abs(ray.y)>.00001) exitDist=min(exitDist,((ray.y>0.?0.:-plug.w)-start.y)/ray.y);
        if(entry>=exitDist) discard;
        vec3 a = start + ray*entry;
        float path = exitDist-entry;
        vec3 offset = a-plug.xyz;
        float nearest = clamp(-dot(offset,ray),0.,path);
        float d = length(offset+ray*nearest);
        // Spherical front lights progressively outward from the spark gap.
        float burn = (1.-smoothstep(phase.y-.036,phase.y+.022,d))*phase.z;
        float edge = (1.-smoothstep(0.,.054,abs(d-phase.y)))*phase.z;
        float flash = sparkIgnition ? (1.-smoothstep(.01,.12,d))*phase.z*(1.-smoothstep(.03,.19,phase.y)) : 0.;
        vec3 fresh = mix(vec3(.028,.40,1.),vec3(.32,.88,1.),phase.x);
        vec3 colour = mix(fresh,vec3(.83,.172,.067),phase.w);
        colour = mix(colour,vec3(1.,.38,.026),burn);
        colour = mix(colour,vec3(1.,.93,.53),edge);
        colour = mix(colour,vec3(.88,.98,1.),flash);
        float opacity = (1.-exp(-path*(.52+.84*phase.x+.64*burn)))*(.83-.29*phase.w+.19*burn);
        opacity=max(opacity,.8*max(edge,flash));
        gl_FragColor=vec4(colour,opacity);
        #include <colorspace_fragment>
      }`,
  });
}

function tracerMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { halfHeight: { value: 320 } },
    vertexShader: `
      uniform float halfHeight;
      attribute vec4 particle;
      varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(particle.w*halfHeight*projectionMatrix[1][1]/max(.001,-p.z),1.,64.);
        tint=particle.rgb;
      }`,
    fragmentShader: `
      varying vec3 tint;
      void main() {
        float r=length(gl_PointCoord-.5);
        if(r>.5) discard;
        gl_FragColor=vec4(tint,1.-smoothstep(.03,.5,r));
        #include <colorspace_fragment>
      }`,
  });
}

export function buildCombustion(config: SimConfig, plan: AssemblyPlan, root: THREE.Group) {
  const body = root.children.find((node) => node.userData.role === (plan.rotating ? 'rotating-case' : 'stationary-case'));
  if (!body) throw new Error('Engine body missing for combustion overlay');
  const { bore: b, deck, cylinders, count } = plan;
  const two = plan.cycle === TAU;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const sidePlug = plan.radial || config.visualModel?.cooling === 'air';
  const sample = chargeCycle(config, plan);
  const motion = cylinderMotion(plan, cylinders[0], 0);
  const seats = valveLayout(config);
  const mono = plan.rotating && !two && !config.sleeveValves && config.valvesPerCylinder === 1;
  const paths = seats.map((s) => ({
    inlet: s.inlet,
    x: s.x / b,
    z: s.z / b,
    radius: s.radius / b,
    seatHeight: 0.073 + (((s.inlet ? -1 : 1) * s.radius) / b) * Math.sin(s.tilt),
    low: false,
  }));
  if (mono) {
    // The Monosoupape draws fresh air back through the head valve on the
    // induction downstroke, then draws rich mixture through cylinder ports.
    for (const x of [-0.46, 0.46])
      for (const z of [-0.16, 0, 0.16]) paths.push({ inlet: true, x, z, radius: 0, seatHeight: 0, low: true });
  } else if (two || config.sleeveValves || config.valvesPerCylinder === 1)
    paths.push({ inlet: true, x: -0.48, z: 0, radius: 0, seatHeight: 0, low: true });
  if (two || config.sleeveValves) paths.push({ inlet: false, x: 0.48, z: 0, radius: 0, seatHeight: 0, low: true });

  const box = new THREE.BoxGeometry();
  const charge = new THREE.InstancedBufferAttribute(new Float32Array(4 * count), 4).setUsage(THREE.DynamicDrawUsage);
  const source = new THREE.InstancedBufferAttribute(new Float32Array(4 * count), 4).setUsage(THREE.DynamicDrawUsage);
  box.setAttribute('charge', charge);
  box.setAttribute('source', source);
  const volume = new THREE.InstancedMesh(box, gasMaterial(!hotBulb && !config.dieselId), count);
  volume.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  volume.name = 'Cylinder charge and flame front';
  volume.renderOrder = 5;
  const streaks = 10,
    capacity = count * (paths.length * streaks + 1);
  const geometry = new THREE.BufferGeometry();
  const locations = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colours = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', locations);
  geometry.setAttribute('particle', colours);
  const particles = new THREE.Points(geometry, tracerMaterial());
  const viewport = new THREE.Vector4();
  particles.onBeforeRender = (renderer) => {
    particles.material.uniforms.halfHeight.value = renderer.getCurrentViewport(viewport).w / 2;
  };
  particles.name = 'Intake, exhaust and ignition';
  particles.renderOrder = 6;
  for (const object of [particles, volume]) {
    object.visible = false;
    object.frustumCulled = false;
    object.userData.effect = true;
    object.raycast = () => {};
    body.add(object);
  }
  const transform = new THREE.Matrix4();
  const axes = cylinders.map((c) => ({
    sin: Math.sin(c.angle),
    cos: Math.cos(c.angle),
    mirror: !plan.radial && c.angle < 0 ? -1 : 1,
  }));
  const roof = deck + (hotBulb ? 0 : 0.053 * b);
  const stroke = 2 * plan.radius;
  let index = 0;
  function mark(i: number, x: number, y: number, z: number, tint: THREE.Color, size: number) {
    const { sin, cos } = axes[i];
    locations.setXYZ(index, x * cos + y * sin, y * cos - x * sin, z);
    colours.setXYZW(index, tint.r, tint.g, tint.b, size * b);
    index++;
  }
  function update(angle: number, view: AssemblyView, state: VisualState, _dt: number) {
    const enabled =
      state.combustion &&
      !view.hidden.has('pistons') &&
      view.mode !== 'exploded' &&
      view.inspectCaseAngle === undefined &&
      (view.mode === 'cutaway' || view.internals || view.style === 'xray' || view.hidden.has('block'));
    particles.visible = volume.visible = !!enabled;
    if (!enabled) return;
    index = 0;

    for (let i = 0; i < count; i++) {
      const c = cylinders[i];
      cylinderMotion(plan, c, angle, motion);
      const gas = sample(motion.cycleAngle, state);
      const crown = motion.pistonY + plan.pistonHeight * 0.5;
      const height = roof - crown - 0.004 * b;
      const density = 1 - smooth(height, 0.09 * b, stroke + 0.13 * b);
      const { sin, cos, mirror } = axes[i];
      const px = hotBulb ? -0.429 : sidePlug ? -0.31 : 0,
        pz = sidePlug ? 0.226 : 0;
      const mid = roof - height / 2;
      transform.set(cos * b, sin * height, 0, sin * mid, -sin * b, cos * height, 0, cos * mid, 0, 0, b, c.z, 0, 0, 0, 1);
      volume.setMatrixAt(i, transform);
      charge.setXYZW(i, density * (0.83 + 0.17 * state.throttle), gas.front, gas.heat, gas.spent);
      source.setXYZW(i, px, -0.012, pz, height / b);
      if (gas.flash > 0) mark(i, px * b, roof - 0.012 * b, c.z + pz * b, arc, 0.22 * gas.flash);
      if (state.rpm <= 0) continue;
      for (const port of paths) {
        const amount = port.inlet ? gas.intake : gas.exhaust;
        if (amount < 0.018) continue;
        const inflow = port.inlet || (mono && motion.cycleAngle >= TAU);
        const side = port.low ? Math.sign(port.x) : port.inlet ? -1 : 1;
        const tint = inflow || !state.firing ? cyan : ember;
        const level =
          two || (port.low && !config.sleeveValves)
            ? plan.rod - plan.radius + plan.pistonHeight / 2 + b * (two ? 0.15 : 0.08)
            : config.sleeveValves
              ? deck + b * (-0.145 + 0.105 * Math.cos(motion.cycleAngle / 2))
              : deck + b * 0.17;
        // A side port can only carry gas once the piston uncovers the window.
        if (port.low && level + 0.075 * b <= crown) continue;
        const windowHeight = port.low ? Math.max(level, crown + 0.018 * b) : deck + b * port.seatHeight;
        const windowAngle = port.low && config.sleeveValves ? 0.35 * Math.sin(motion.cycleAngle / 2) : 0;
        const gap = port.x + side * port.radius * 1.08;
        const valveX = gap * Math.cos(windowAngle);
        const valveZ = port.z - gap * Math.sin(windowAngle) * mirror;
        for (let j = 0; j < streaks; j++) {
          // A deterministic stream at each port. Reverse the path on exhaust.
          const t = ((motion.cycleAngle * 4) / TAU + (j + port.z + 0.5) / streaks) % 1;
          const u = inflow ? t : 1 - t;
          const throat = smooth(u, 0, 0.48),
            jet = smooth(u, 0.48, 1);
          const x = (side * 0.682 * (1 - throat) + valveX * throat) * (1 - 0.89 * smooth(u, port.low ? 0.48 : 0.63, 1));
          const y = level * (1 - throat) + windowHeight * throat;
          const target = port.low ? crown + height * 0.62 : crown + height * 0.31;
          // Show the upward and return legs of two-stroke scavenging as
          // separate paths, even when the two ports line up in side view.
          const loop = two ? side * 0.18 * Math.sin(Math.PI * jet) : 0;
          const z = valveZ * (mono ? 1 : throat) + loop + 0.022 * Math.sin(j * 2.5 + i);
          mark(i, x * mirror * b, y + (target - y) * jet, c.z + z * b, tint, (0.04 + 0.048 * amount) * Math.sin(Math.PI * u) ** 0.45);
        }
      }
    }
    volume.instanceMatrix.needsUpdate = true;
    charge.needsUpdate = source.needsUpdate = true;
    geometry.setDrawRange(0, index);
    particles.visible = index > 0;
    if (index > 0) locations.needsUpdate = colours.needsUpdate = true;
  }
  return {
    update,
    dispose() {
      volume.removeFromParent();
      particles.removeFromParent();
      volume.dispose();
      box.dispose();
      volume.material.dispose();
      geometry.dispose();
      particles.material.dispose();
    },
  };
}
