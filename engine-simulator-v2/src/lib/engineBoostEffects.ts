import * as THREE from 'three';
import type { SimConfig } from '../EngineSimulatorV2';
import type { AssemblyPlan, PartId } from './engineAssembly';
import type { AssemblyView } from './engineAssemblyScene';
import type { VisualState } from './enginePresentation';

const controlPsi = { small: 6, medium: 10, large: 14 };
const unit = (x: number) => Math.min(1, Math.max(0, x));
function approach(value: number, target: number, dt: number, tau: number) {
  return value + (target - value) * -Math.expm1(-dt / tau);
}

// Compress the estimated rotor speed for inspection. Retain the normalised
// envelope for the other installations without a live rotor state.
export function turboDisplayRate(previousHz: number, state: VisualState, dt: number) {
  if(state.rotor && state.running && state.rpm>0)
    return approach(previousHz,84*unit(state.rotor.rpm/170000),dt,.035);
  const target =
    state.running && state.rpm > 0 && state.firing ? 4 + 80 * unit(state.shaftSignal) * Math.sqrt(unit(state.throttle)) : 0;
  const rate = approach(previousHz, target, dt, target > previousHz ? 0.16 : 0.66);
  return target === 0 && rate < 0.1 ? 0 : rate;
}

export type FlowKind = 'fresh' | 'compressor' | 'hot' | 'cooler' | 'cooled' | 'exhaust' | 'gate' | 'release' | 'bypass';
type Path = { swept?: boolean; kind: FlowKind; points: [number, number, number][] };
type Actuator = 'gate' | 'release' | 'vane' | 'bypass';

export class BoostMotion {
  gate = 0;
  vane = 0;
  release = 0;
  bypass = 0;
  heat = 0;
  phase = 0;
  hotC = 0;
  private pressure = 0;
  private throttle = 0;
  private lift = 0;

  advance(state: VisualState, dt: number) {
    const { config: c, throttle, boostPsi } = state;
    const active = state.running && state.firing;
    const load = active ? unit(state.rpm / c.redline) * unit(throttle) : 0;
    const limit = c.wastegateBasePsi + c.boostControl * controlPsi[c.turboFamily];
    const pressure = active ? Math.max(0, boostPsi) : 0;
    // Hold a short pressure history so a throttle step can open the valve
    // even when the steady-state boost sample has already fallen to zero.
    if (dt > 0 && this.throttle - throttle > 0.14 && this.pressure > 1 && c.chargeReleaseMode !== 'none')
      this.lift = unit(this.pressure / 5);
    this.lift *= Math.exp(-dt / 0.32);
    this.release = approach(this.release, this.lift, dt, 0.046);
    this.pressure = approach(this.pressure, pressure, dt, 0.17);
    this.throttle = approach(this.throttle, throttle, dt, 0.13);
    this.gate = approach(this.gate, unit((pressure / Math.max(1, limit) - 0.68) / 0.29), dt, 0.09);
    if(state.rotor && state.running){
      this.release=state.rotor.release;
      this.gate=state.rotor.gate;
    }
    this.vane = approach(this.vane, active ? unit(state.shaftSignal * throttle) : 0, dt, 0.11);
    this.bypass = approach(this.bypass, unit((0.65 - throttle) * 2), dt, 0.12);
    this.heat = approach(this.heat, unit((load - 0.22) / 0.53), dt, active ? 3.1 : 1.7);
    const ambient = c.ambientTemp;
    this.hotC = ambient + ((ambient + 273.15) * (Math.pow(Math.max(1, state.pr), 2 / 7) - 1)) / Math.max(0.4, state.compressorEff);
    if (state.running && state.rpm > 0) this.phase += dt * (0.4 + 0.6 * state.speed) * (0.85 + 2.4 * load);
  }
}

const fresh = new THREE.Color('#48c7ff'),
  compressed = new THREE.Color('#ffc04c'),
  gas = new THREE.Color('#ff6134');

// One draw per routed group. Project each tangent into the camera plane to
// keep small chevrons legible without adding moving arrow meshes or lights.
function arrows(parent: THREE.Object3D, paths: Path[], bore: number) {
  let count = 0;
  const routes = paths.map(({ points, kind, swept }) => {
    const v = points.map((p) => new THREE.Vector3(...p));
    const line = new THREE.CurvePath<THREE.Vector3>();
    if (swept) for (let i = 1; i < v.length; i++) line.add(new THREE.LineCurve3(v[i - 1], v[i]));
    const curve = swept ? line : new THREE.CatmullRomCurve3(v);
    const length = curve.getLength() / bore;
    const n = Math.max(1, Math.round(length / 1.08));
    count += n;
    return { kind, n, length: Math.max(0.6, length), lut: curve.getSpacedPoints(Math.max(16, n * 10)) };
  });
  const geometry = new THREE.BufferGeometry();
  function attribute(name: string) {
    const attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attr);
    return attr;
  }
  const positions = attribute('position'),
    ahead = attribute('ahead'),
    tint = attribute('tint');
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec3 ahead;
      attribute vec3 tint;
      varying vec2 axis;
      varying vec3 shade;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 tip=projectionMatrix*modelViewMatrix*vec4(ahead,1.);
        vec2 delta=tip.xy/tip.w-gl_Position.xy/gl_Position.w;
        delta.x*=projectionMatrix[1][1]/projectionMatrix[0][0];
        axis=delta/max(length(delta),.000001);
        gl_PointSize=15.;
        shade=tint;
      }`,
    fragmentShader: `
      varying vec2 axis;
      varying vec3 shade;
      void main(){
        vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.);
        float d=abs(dot(axis,p)+abs(dot(vec2(-axis.y,axis.x),p))*.8-.23);
        float edge=max(d-.16,length(p)-.6);
        gl_FragColor=vec4(mix(shade,vec3(.008),smoothstep(-.02,.10,edge)),.96*(1.-smoothstep(.10,.23,edge)));
        #include <colorspace_fragment>
      }`,
  });
  const markers = new THREE.Points(geometry, material);
  markers.frustumCulled = false;
  markers.userData.effect = true;
  markers.renderOrder = 50;
  markers.raycast = () => {};
  parent.add(markers);
  const color = new THREE.Color(),
    pos = new THREE.Vector3();
  return {
    markers,
    update(state: VisualState, motion: BoostMotion) {
      let index = 0;
      const hot = unit((motion.hotC - state.config.ambientTemp) / 85);
      const cooled = unit((state.chargeTempC - state.config.ambientTemp) / 85);
      for (const route of routes) {
        const { kind, n, lut } = route;
        if ((kind === 'release' || kind === 'bypass' || kind === 'gate') && motion[kind] < 0.08) continue;
        for (let i = 0; i < n; i++) {
          const t = (motion.phase / route.length + (i + 0.3) / n) % 1;
          const u = t * (lut.length - 1),
            j = Math.floor(u);
          pos.lerpVectors(lut[j], lut[j + 1], u - j);
          positions.setXYZ(index, pos.x, pos.y, pos.z);
          const tip = lut[Math.min(j + 2, lut.length - 1)];
          ahead.setXYZ(index, tip.x, tip.y, tip.z);
          if (kind === 'exhaust' || kind === 'gate') color.copy(gas);
          else {
            const temp =
              kind === 'fresh'
                ? 0
                : kind === 'compressor'
                  ? hot * t
                  : kind === 'cooled'
                    ? cooled
                    : kind === 'cooler'
                      ? hot + (cooled - hot) * t
                      : hot;
            color.copy(fresh).lerp(compressed, temp);
          }
          tint.setXYZ(index++, color.r, color.g, color.b);
        }
      }
      positions.needsUpdate = ahead.needsUpdate = tint.needsUpdate = true;
      geometry.setDrawRange(0, index);
    },
    dispose() {
      markers.removeFromParent();
      material.dispose();
      geometry.dispose();
    },
  };
}

export function buildBoostEffects(config: SimConfig, plan: AssemblyPlan, root: THREE.Object3D) {
  const motion = new BoostMotion();
  const moving: { group: THREE.Object3D; kind: Actuator; base: number }[] = [];
  const traces: THREE.Object3D[] = [];
  const overlays: ReturnType<typeof arrows>[] = [];
  const heat = new Map<THREE.MeshStandardMaterial, PartId>();
  root.traverse((o) => {
    const kind: Actuator = o.userData.actuator;
    if (kind) moving.push({ group: o, kind, base: o.rotation.z });
    if (o.userData.flowPaths) traces.push(o);
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    if (!m.userData.exhaust && !m.userData.iron) return;
    let node: THREE.Object3D | null = o;
    while (node && !node.userData.part) node = node.parent;
    const id = node?.userData.part;
    if (id === 'headers' || (id === 'induction' && config.induction === 'turbo')) heat.set(m, id);
  });
  const hotParts = Array.from(heat, ([material, id]) => ({ material, id }));
  return {
    update(_angle: number, view: AssemblyView, state: VisualState, dt: number) {
      motion.advance(state, dt);
      for (const { group, kind, base } of moving) {
        if (kind === 'vane') group.rotation.z = base + 0.76 * motion.vane;
        else if (kind === 'bypass') group.rotation.y = motion.bypass * Math.PI * 0.46;
        else group.position.y = motion[kind] * plan.bore * 0.058;
      }
      for (const { material, id } of hotParts) {
        if (id === view.selected) continue;
        const intensity = unit((motion.heat - 0.12) / 0.88);
        material.emissive.set(0xff3d0a);
        material.emissiveIntensity = 0.72 * intensity * intensity;
      }
      const visible = state.flow && state.running && state.rpm > 0 && view.mode !== 'exploded';
      if (visible && !overlays.length)
        for (const parent of traces) overlays.push(arrows(parent, parent.userData.flowPaths, plan.bore));
      for (const overlay of overlays) {
        overlay.markers.visible = visible;
        if (visible) overlay.update(state, motion);
      }
    },
    dispose() {
      for (const overlay of overlays) overlay.dispose();
    },
  };
}
