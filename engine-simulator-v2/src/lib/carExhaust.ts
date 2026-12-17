import type { SimConfig } from '../EngineSimulatorV2';

// Representative road systems. Bore and engine breathing still follow the
// existing exhaust selection. Chamber overrides are for sound and inspection.
const systems = {
  restrictive: { count: 2, litres: 12, outletDb: -3, edgeDb: -3 },
  street:      { count: 1, litres: 10, outletDb: -1, edgeDb: -1.5 },
  performance: { count: 1, litres:  5, outletDb: 2, edgeDb: 0 },
  race:        { count: 0, litres:  8, outletDb: 4, edgeDb: 2 },
};

export function silencers(c: SimConfig) {
  const system = systems[c.exhaustType] ?? systems.street;
  const car = c.applicationType === 'car';
  return {
    count: c.silencerCount ?? (car ? system.count : 0),
    litres: c.silencerVolumeL ?? (car ? system.litres : 8),
  };
}

// Relative mix values, not measured sound pressure. Apply to the exhaust
// after its nonlinear drive stage, before the room and master compressor.
// This keeps the intake, turbine, valvetrain and listener controls independent.
export function exhaustResponse(c: SimConfig, rpm: number, throttle: number) {
  if (c.applicationType !== 'car') return { gain: 1, edge: 0, body: 0, corner: 1200, chambers: 0, delay: 0 };
  const { count, litres } = silencers(c);
  const system = systems[c.exhaustType] ?? systems.street;
  const rotary = c.engineLayout === 'rotary2';
  const eight = c.engineLayout === 'v8';
  const idle = c.idleRpm || 900;
  const x = Math.max(0, Math.min(1, (rpm-idle) / Math.max(1200, (c.redline-idle)*.55)));
  const moving = x*x*(3-2*x);
  const flow = moving + (1-moving)*throttle*.45;
  const size = count ? Math.cbrt(litres/8) : 1;
  const loss = count * (0.45 + 2.8*size);
  const open = c.exhaustType === 'race' ? 1 : c.exhaustType === 'performance' ? .5 : 0;
  // The rotary pressure impulses sit much higher at closed throttle than
  // the piston source. Preserve their spacing and let an open outlet bark.
  const source = rotary ? (-11.5+5*open)*(1-flow) - 2*flow :
    (1-flow)*(3+open) + (eight ? 1.5+3*open*flow : 0);
  const db = system.outletDb + source - loss - 2*flow;
  return {
    gain: 10**(db/20),
    edge: system.edgeDb - count * (1.8+1.7*size),
    body: eight ? open*2.5 : 0,
    corner: 1250 / size,
    chambers: count,
    // Approximate round-trip travel in a chamber with this volume.
    delay: count ? 2*Math.cbrt(litres*.001)/520 : 0,
  };
}
