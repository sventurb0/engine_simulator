import type { AssemblyPlan } from './engineAssembly';

// The big-end bolts reach hypot(.208 + .035, .03 + .085) bore units
// from the journal. Include a casting margin around the entire swept circle.
export function crankEnvelope(plan: AssemblyPlan) {
  const b = plan.bore;
  return plan.radius + 0.315 * b;
}
// Put the most recessed bank on the innermost track. The crank pulley remains
// common to all tracks, with a separate belt or chain plane for each bank.
export function timingPlane(plan: AssemblyPlan, bank: number) {
  return -plan.length / 2 - plan.bore * (0.105 + 0.084 * (plan.bankCount - 1 - bank));
}
