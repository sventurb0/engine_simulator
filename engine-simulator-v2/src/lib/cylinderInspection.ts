import type { SimConfig } from '../EngineSimulatorV2';
import { cylinderMotion, TAU, valveEvent, valveLift, type AssemblyPlan, type Cylinder } from './engineAssembly';

const rad = Math.PI / 180;
const wrap = (degrees: number, period: number) => ((degrees % period) + period) % period;

export const fourStrokes = ['Expansion', 'Exhaust', 'Intake', 'Compression'];
export const twoStrokes = ['Downstroke', 'Upstroke'];

// These are nominal cycle phases. Actual poppet opening can straddle a stroke
// boundary. Two-stroke port windows follow the representative gas animation.
export function cyclePhase(degrees: number, twoStroke: boolean) {
  if (!twoStroke) return fourStrokes[Math.floor(degrees / 180)];
  if (degrees < 110) return 'Expansion';
  if (degrees < 125) return 'Exhaust';
  if (degrees < 235) return 'Scavenging';
  return 'Compression';
}

export function firingOrder(plan: AssemblyPlan) {
  return [...plan.cylinders].sort((a, b) => a.firing - b.firing || a.index - b.index);
}

export function engineAngleFor(plan: AssemblyPlan, cylinder: Cylinder, localDegrees: number) {
  return wrap(cylinder.firing / rad + localDegrees, plan.cycle / rad);
}

// Return a crank angle rather than an index, so a paired marine twin lights
// both cylinders together. The sequence is relative to the crankcase.
export function lastIgnition(order: Cylinder[], cycle: number, angle: number, advanceDeg: number) {
  // Round-off on a scrubbed event should not leave the previous cylinder lit.
  const phase = wrap(angle + advanceDeg * rad + 1e-9, cycle);
  for (let i = order.length - 1; i >= 0; i--) if (order[i].firing <= phase) return order[i].firing;
  return order[order.length - 1].firing;
}

export function createCylinderProbe(plan: AssemblyPlan, config: SimConfig) {
  const inlet = valveEvent(config, true);
  const exhaust = valveEvent(config, false);
  const twoStroke = plan.cycle === TAU;
  const poppet = !twoStroke && !config.sleeveValves;
  const h = 1e-4;
  const pose = { pinX: 0, pinY: 0, pistonY: 0, cycleAngle: 0 };
  const out = { phase: '', localDeg: 0, positionMm: 0, speedMps: 0, inletMm: null as number | null, exhaustMm: null as number | null };

  // Differentiate the actual joint solution with respect to crank angle.
  // This covers offset radial links and avoids display speed, frame spacing
  // and 720° wrap errors. One scene unit is 100 mm. Positive is towards TDC.
  return (c: Cylinder, angle: number, rpm: number) => {
    const before = cylinderMotion(plan, c, angle - h, pose).pistonY;
    const after = cylinderMotion(plan, c, angle + h, pose).pistonY;
    const { cycleAngle, pistonY } = cylinderMotion(plan, c, angle, pose);
    out.localDeg = wrap(Math.round((cycleAngle / rad) * 1e7) / 1e7, plan.cycle / rad);
    out.phase = cyclePhase(out.localDeg, twoStroke);
    out.positionMm = Math.max(0, (plan.rod + plan.radius - pistonY) * 100);
    out.speedMps = (((after - before) / (2 * h)) * 0.1 * rpm * TAU) / 60;
    out.inletMm = poppet && config.valvesPerCylinder > 1 ? valveLift(config, cycleAngle, true, inlet) * 100 : null;
    out.exhaustMm = poppet ? valveLift(config, cycleAngle, false, exhaust) * 100 : null;
    return out;
  };
}
