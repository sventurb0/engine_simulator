import type { EnginePreset, SimConfig } from '../EngineSimulatorV2';

const nsu = 'https://www.nsu4.nl/deutsch/d2technischedaten.html';
export const engines = {
  spider: { name: 'NSU Spider', rotors: 1, cc: 497.5, ps: 50, rpm: 6000, compression: 8.6, limit: 6800, url: nsu },
  ro80: { name: 'NSU Ro 80', rotors: 2, cc: 497.5, ps: 115, rpm: 5500, compression: 9, limit: 6500, url: nsu },
  cosmo: {
    name: 'Mazda Cosmo Sport 10A',
    rotors: 2,
    cc: 491,
    ps: 110,
    rpm: 7000,
    compression: 9.4,
    limit: 7800,
    url: 'https://filecache.mediaroom.com/mr5mr_mazdaca/210703/download/Mazda_Rotary%20Press_Information%202017.pdf#page=15',
  },
  fd: {
    name: 'Mazda RX-7 13B-REW',
    rotors: 2,
    cc: 654,
    ps: 280,
    rpm: 6500,
    compression: 9,
    limit: 8000,
    url: 'https://kurumacatalog.com/wp-content/uploads/2023/08/2002_Mazda_RX-7_catalog_jp.pdf#page=21',
  },
  race: {
    name: 'Mazda 787B R26B',
    rotors: 4,
    cc: 654,
    ps: 700,
    rpm: 9000,
    compression: 10,
    limit: 9800,
    url: 'https://www.mazda.com/en/experience/mspr/motorsports/lemans/r26b/',
  },
};
export type RotorId = keyof typeof engines;
export const rotaryPresets: EnginePreset[] = Object.entries(engines).map(([key, r]) => ({
  name: r.name,
  manufacturer: r.name.split(' ')[0],
  group: 'wankel',
  category: 'Wankel',
  nominalLitres: (r.rotors * r.cc) / 1000,
  referenceHp: r.ps * 0.98632007,
  referenceRpm: r.rpm,
  config: {
    applicationType: 'car',
    engineLayout: 'rotary2',
    rotaryId: key as RotorId,
    redline: r.limit,
    turboSpoolStartRpm: key === 'fd' ? 1800 : undefined,
    turboSpoolFullRpm: key === 'fd' ? 4000 : undefined,
    induction: key === 'fd' ? 'turbo' : 'na',
    turboFamily: key === 'fd' ? 'small' : 'medium',
    turboArchitecture: key === 'fd' ? 'sequential' : 'single',
    intakeType: key === 'race' ? 'variable' : 'plenum',
    runnerLength: key === 'race' ? 'short' : key === 'fd' ? 'medium' : 'long',
    rotarySecondary: key === 'fd',
    headerType: key === 'race' ? 'fourone' : 'cast',
    turboCount: key === 'fd' ? 2 : 1,
    intercoolerType: key === 'fd' ? 'sidemount' : 'none',
    injectionType: key === 'fd' || key === 'race' ? 'port' : 'carb',
    compressionRatio: r.compression,
    idleRpm: key === 'race' ? 1450 : 900,
    exhaustType: key === 'race' ? 'race' : 'street',
    flywheelInertiaKgM2: 0.08 + 0.025 * r.rotors,
    porting: 0,
    firingSoundMode: 'even',
    audioModel: 'acoustic',
  },
}));
export function rotary(c: Partial<SimConfig>) {
  if (c.engineLayout !== 'rotary2') return;
  const stock = engines[c.rotaryId ?? 'cosmo'];
  return { ...stock, rotors: c.rotorCount ?? stock.rotors, cc: c.rotorCc ?? stock.cc };
}

// Resolve the same effective hardware as the simulation. Porting and texture
// are live controls, so dragging either slider never rebuilds the resonators.
export function rotaryAcoustics(c: SimConfig) {
  const r = rotary(c);
  if (!r) return;
  const hardware = {
    layout: 'rotary2',
    rotors: r.rotors,
    cc: r.cc,
    idle: c.idleRpm ?? 900,
    redline: c.redline ?? r.limit,
    turbo: c.induction === 'turbo',
    carb: c.injectionType === 'carb',
    stacks: individualThrottles(c),
    intake: c.intakeType,
    runners: c.runnerLength,
    header: c.headerType,
    exhaust: c.exhaustType,
  };
  return { ...hardware, id: JSON.stringify(hardware) };
}

export function individualThrottles(c: SimConfig) {
  return c.intakeType === 'itb' || (c.intakeType === 'variable' && c.rotaryId === 'race');
}

export function injectorCount(c: SimConfig) {
  const n = rotary(c)!.rotors;
  if (c.injectionType === 'carb') return 0;
  if (c.injectionType === 'tbi') return individualThrottles(c) ? n : 1;
  return n * (c.injectionType === 'dual' || (c.injectionType === 'port' && c.rotarySecondary) ? 2 : 1);
}
// A face finishes a cycle in three shaft revolutions. Three faces give one
// intake and one expansion per rotor and shaft revolution. Catalogue cc is
// the volume change of ONE face, multiplied by the number of rotors.
export function rotaryVE(
  c: SimConfig,
  rpm: number,
  hw: {
    peakRpmShift: number;
    veWidthMult: number;
    lowFloorAdj: number;
    vePeakAdj: number;
    exhaustAdj: number;
    topEndHoldAdj: number;
  },
) {
  const rated = rotary(c)!.rpm,
    speed = rpm / rated,
    port = (c.porting ?? 0) / 100;
  // Blend the shared intake and exhaust corrections by shaft speed.
  // Scale the resonance shift to the base engine, independently of its limiter.
  const high = Math.min(1, speed ** 2);
  const wave = Math.exp(-(((speed - 0.68 - 0.12 * port - hw.peakRpmShift / rated) / (0.54 * hw.veWidthMult)) ** 2));
  const breathing =
    hw.lowFloorAdj * (1 - high) +
    hw.vePeakAdj * wave +
    high * (hw.exhaustAdj + hw.topEndHoldAdj * 0.45 + (c.headerType === 'shorty' ? 0.014 : 0) + 0.12 * (c.topEndFlowBias - 0.5));
  const top = Math.max(0, speed - 0.86);
  // The cutoff slider can go well beyond the design speed. Restrict
  // extrapolation so an over-rev cannot produce negative mass flow.
  return (
    Math.max(0.12, 0.57 + 0.34 * wave - 0.58 * top * top) *
    (1 + breathing + port * (0.27 * speed - 0.135) + 0.11 * (c.exhaustFlow - 0.5))
  );
}
export function rotorPoint(angle: number, radius = 1, eccentric = 0.145) {
  return [
    radius * Math.cos(angle) + eccentric * Math.cos(3 * angle),
    radius * Math.sin(angle) + eccentric * Math.sin(3 * angle),
  ] as const;
}

// One unit is roughly 100 mm. The front iron is the datum. Sweep is
// proportional to housing width with the same eccentricity and tip radius.
export function rotorLayout(c: SimConfig) {
  const { rotors, cc } = rotary(c)!;
  const width = (0.765 * cc) / 654,
    pitch = width + 0.185;
  const ports = Array.from({ length: rotors }, (_, i) => -i * pitch - width / 2);
  const rear = -pitch * rotors;
  return { width, pitch, ports, rear, mid: (ports[0] + ports[rotors - 1]) / 2 };
}
