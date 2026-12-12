import type { SimConfig } from '../EngineSimulatorV2';
import { engineLayouts } from './engineAudioPrimitives';

export const TAU = Math.PI * 2;
export type PartId =
  | 'block'
  | 'crank'
  | 'pistons'
  | 'head'
  | 'valvetrain'
  | 'covers'
  | 'intake'
  | 'fuel'
  | 'headers'
  | 'induction'
  | 'intercooler'
  | 'exhaust';
export type Cylinder = {
  index: number;
  bank: number;
  row: number;
  angle: number;
  z: number;
  firing: number;
  // All phases are clockwise from +Y in the crankcase frame.
  throwPhase: number;
  master: boolean;
  rodLength: number;
  knuckleAngle: number;
  shoeRadius: number;
};
export type AssemblyPlan = ReturnType<typeof planAssembly>;
// Indices follow axial stations first, then banks, from the nose.
// A boxer pair reaches TDC together on opposite throws. The V10 uses
// representative even firing on five 72° shared pins. V6 and V4 require
// split pins here. No OEM bank-angle or journal table is stored.
const orders: Record<string, number[]> = {
  single: [0],
  i2: [0, 1],
  i3: [0, 2, 1],
  i4: [0, 2, 3, 1],
  i5: [0, 1, 3, 4, 2],
  i6: [0, 4, 2, 5, 1, 3],
  flat2: [0, 1],
  flat4: [0, 2, 1, 3],
  flat6: [0, 3, 4, 1, 2, 5],
  v4: [0, 2, 1, 3],
  v6: [0, 3, 4, 1, 2, 5],
  v8: [0, 7, 3, 2, 5, 4, 6, 1],
  v10: [0, 1, 4, 5, 8, 9, 2, 3, 6, 7],
  v12: [0, 3, 2, 5, 4, 11, 10, 9, 8, 7, 6, 1],
  w12: [0, 5, 4, 3, 11, 10, 9, 8, 7, 6, 2, 1],
};

// Le Rhône 9C/9J (and Ur.II) slippers run in three tracks around a common
// crankpin. Clerget and Gnome installations use pinned links instead.
// https://enginehistory.org/Piston/NMUSAF_PistonEngineTour.pdf#page=13
function usesSlippers(config: SimConfig) {
  return (
    config.engineLayout === 'rotary9' &&
    config.valvesPerCylinder === 2 &&
    config.visualModel?.rotaryVariant !== 'clerget9B' &&
    config.visualModel?.rotaryVariant !== 'monosoupape'
  );
}

function radialOrder(count: number, rows: number) {
  const size = count / rows;
  if (rows === 1) return Array.from({ length: count }, (_, slot) => (2 * slot) % size);
  // The second row is staggered half a barrel and its throw is 180° away.
  return Array.from({ length: count }, (_, slot) => (slot % 2 ? size + ((slot + Math.floor(size / 2)) % size) : slot % size));
}

// One scene unit is 100 mm. Unknown bank angles and firing orders are representative.
// Firing-sound overrides deliberately do not change physical crank geometry.
export function planAssembly(config: SimConfig) {
  const layout = config.engineLayout;
  const count = engineLayouts[layout].cylinders;
  const radial = layout.startsWith('radial') || layout === 'rotary9';
  const rows = layout === 'radial14' || layout === 'radial18' ? 2 : 1;
  const rotating = layout === 'rotary9';
  const flat = layout.startsWith('flat');
  const bankCount = radial ? count : layout === 'w12' ? 3 : flat || layout.startsWith('v') ? 2 : 1;
  const perBank = count / bankCount;
  const bore = config.bore / 100;
  const radius = config.stroke / 200;
  const rowSize = count / rows;
  const halfAngle = flat
    ? Math.PI / 2
    : layout === 'v10'
      ? Math.PI / 5
      : ['v6', 'v12', 'w12'].includes(layout)
        ? Math.PI / 6
        : Math.PI / 4;
  const shared = ['v8', 'v10', 'v12', 'w12'].includes(layout);
  const bankOffset = radial || bankCount === 1 ? 0 : bore * (shared ? 0.2 : 0.34);
  const shoeRadii = usesSlippers(config) ? [0.36, 0.285, 0.21].map((k) => k * bore) : [];
  const knuckleRadius = radial && !shoeRadii.length ? bore * 0.36 : 0;
  // Keep adjacent cylinder skirts and radial cooling fins clear at the
  // crankcase, including custom short strokes with large bores.
  const barrelBase = radial
    ? Math.max(radius + bore * 0.49, (bore * 0.64) / Math.tan(Math.PI / rowSize))
    : Math.max(radius + bore * 0.26, bore * 0.58, bankCount > 1 ? (bore * 0.67) / Math.tan(halfAngle) : 0);
  const rod = Math.max(radius * 3.4, bore * 1.45, barrelBase + radius + bore * (radial ? 0.45 : 0.31));
  const pistonHeight = bore * 0.62;
  const deck = radius + rod + pistonHeight / 2 + bore * 0.08;
  const pitch = bore * 1.2;
  const length = radial ? pitch * (rows + 0.3) : pitch * perBank + bore * 0.12 + (bankCount - 1) * bankOffset;
  const cycle = config.engineCycle === 'two' ? TAU : TAU * 2;
  // Match the worklet's interleaved physical positions, alternating rows on
  // 14/18-cylinder radials and skipping one barrel on single-row four strokes.
  const order = radial
    ? radialOrder(count, rows)
    : layout === 'v8' && config.v8Crank === 'flatplane'
      ? [0, 3, 4, 7, 6, 5, 2, 1]
      : orders[layout];
  const cylinders: Cylinder[] = Array.from({ length: count }, (_, index) => {
    const bank = radial ? index : index % bankCount;
    const row = Math.floor(index / (radial ? rowSize : bankCount));
    const spoke = index % rowSize;
    const relativeAngle = (TAU * spoke) / rowSize;
    const angle = radial
      ? relativeAngle + (row * Math.PI) / rowSize
      : layout === 'w12'
        ? ((1 - bank) * Math.PI) / 3
        : bankCount === 2
          ? (bank === 0 ? -1 : 1) * (layout === 'v8' || layout === 'v12' ? -1 : 1) * halfAngle
          : 0;
    const slot = order.indexOf(index);
    let firing = (slot * TAU * 2) / count;
    // A two-stroke fires at every compression TDC. Marine twins can also
    // select simultaneous firing or a four-stroke 180/540 cadence.
    if (config.engineCycle === 'two') firing = radial || shared ? firing % TAU : (slot * TAU) / count;
    if (config.applicationType === 'boat' && count === 2) {
      if (config.marineFiring === 'paired') firing = 0;
      if (config.marineFiring === 'uneven_twin' && config.engineCycle !== 'two') firing = index * Math.PI;
    }
    const z = radial ? (row - (rows - 1) / 2) * pitch : (row - (perBank - 1) / 2) * pitch + (bank - (bankCount - 1) / 2) * bankOffset;
    const master = radial && spoke === 0;
    const throwPhase = radial ? -row * Math.PI : angle - firing;
    // Clock each pin to compensate for the master rod's swing precisely at
    // that barrel's firing TDC. Link lengths and flange radius are inferred.
    const knuckleAngle = radial ? relativeAngle + Math.asin((radius * Math.sin(relativeAngle)) / rod) : 0;
    const rodLength = master ? rod : rod - knuckleRadius;
    const shoeRadius = !master && shoeRadii.length ? shoeRadii[(spoke - 1) % 3] : 0;
    return { index, bank, row, angle, z, firing, throwPhase, master, rodLength, knuckleAngle, shoeRadius };
  });
  const parts: { id: PartId; label: string; detail: string }[] = [
    {
      id: 'block',
      label: radial ? 'Case & cylinders' : 'Block & sump',
      detail: radial
        ? `${rows}-row radial crankcase and finned barrels`
        : `${engineLayouts[layout].label} · ${config.bore.toFixed(0)} × ${config.stroke.toFixed(0)} mm`,
    },
    {
      id: 'crank',
      label: 'Crankshaft',
      detail: shoeRadii.length
        ? 'Fixed crankpin · three concentric slipper tracks'
        : radial
          ? 'Master rod and articulated links per row'
          : layout === 'v8'
            ? `${config.v8Crank} crank`
            : 'Crank throws and counterweights',
    },
    { id: 'pistons', label: 'Pistons & rods', detail: `${count} pistons · slider-crank motion` },
    {
      id: 'head',
      label: 'Cylinder heads',
      detail:
        config.engineCycle === 'two'
          ? 'Ported two-stroke cylinders'
          : config.sleeveValves
            ? 'Sleeve-valve heads'
            : `${config.valvesPerCylinder} valves per cylinder`,
    },
  ];
  if (config.engineCycle !== 'two')
    parts.push({
      id: 'valvetrain',
      label: config.sleeveValves ? 'Sleeve valves' : 'Valve gear',
      detail: config.sleeveValves
        ? 'Illustrative reciprocating sleeves'
        : radial
          ? 'Cam ring, pushrods and exposed rockers'
          : `${config.valvetrainLayout.toUpperCase()} · half-speed cam drive`,
    });
  parts.push(
    {
      id: 'covers',
      label: radial ? 'Rocker caps' : config.engineCycle === 'two' ? 'Head covers' : 'Valve covers',
      detail: radial ? 'Period rocker caps and exposed valve gear' : 'Cosmetic finish and cover style',
    },
    {
      id: 'intake',
      label: 'Intake',
      detail: rotating
        ? config.valvesPerCylinder === 1
          ? 'Crankcase transfer ports'
          : 'Individual pipes from the rotating crankcase'
        : `${config.intakeType} · ${config.runnerLength} runners`,
    },
    {
      id: 'fuel',
      label: config.marineCombustion === 'hot_bulb' ? 'Fuel system' : 'Fuel & ignition',
      detail: rotating
        ? config.valvesPerCylinder === 1
          ? 'Fixed fuel/air feed through hollow shaft'
          : 'Fixed carburettor and hollow shaft'
        : config.injectionType === 'carb'
          ? 'Carburettor'
          : config.injectionType + ' injection',
    },
    {
      id: 'headers',
      label: rotating ? 'Open exhaust ports' : 'Headers',
      detail: rotating
        ? 'Individual cylinder exhaust outlets; no rotating collector or tailpipe'
        : `${config.headerType} · ${config.applicationType === 'plane' ? (config.planeExhaust ?? 'stubs') : config.exhaustType}`,
    },
  );
  if (!rotating && config.induction !== 'na')
    parts.push({
      id: 'induction',
      label: config.induction === 'turbo' ? 'Turbochargers' : 'Supercharger',
      detail:
        config.induction === 'turbo'
          ? `${config.turboArchitecture === 'sequential' || config.turboCount === 2 ? 2 : 1} × ${config.turboFamily} · ${config.turboArchitecture}`
          : config.blowerType,
    });
  if (!rotating && config.induction !== 'na' && config.intercoolerType !== 'none')
    parts.push({ id: 'intercooler', label: 'Intercooler', detail: config.intercoolerType.replace(/_/g, ' ') });
  if (!rotating && (config.induction === 'turbo' || !(config.applicationType === 'plane' && config.planeExhaust === 'stubs')))
    parts.push({
      id: 'exhaust',
      label: 'Exhaust',
      detail:
        config.applicationType === 'boat'
          ? `${config.marineExhaust ?? 'wet'} marine exhaust`
          : `${config.exhaustType} · ${config.silencerCount ?? 0} silencer(s)`,
    });
  return {
    layout,
    count,
    radial,
    rows,
    rotating,
    flat,
    bankCount,
    bankOffset,
    barrelBase,
    knuckleRadius,
    shoeRadii,
    perBank,
    bore,
    radius,
    rod,
    pistonHeight,
    deck,
    pitch,
    length,
    cycle,
    cylinders,
    parts,
  };
}

export function cylinderCycle(plan: AssemblyPlan, cylinder: Cylinder, angle: number) {
  return (((angle - cylinder.firing) % plan.cycle) + plan.cycle) % plan.cycle;
}

export function cylinderMotion(
  plan: AssemblyPlan,
  cylinder: Cylinder,
  angle: number,
  out = { pinX: 0, pinY: 0, pistonY: 0, cycleAngle: 0 },
) {
  const crank = angle + cylinder.throwPhase;
  const phase = crank - cylinder.angle;
  let x = plan.radius * Math.sin(phase);
  let y = plan.radius * Math.cos(phase);
  if (plan.knuckleRadius && !cylinder.master) {
    // The flange swings with the master rod. Solve the slave rod against
    // the translating, rocking knuckle, not against the crankpin centre.
    // FAA-H-8083-32B, Powerplant, figures 1-11 and 1-12.
    const master = plan.cylinders[cylinder.row * (plan.count / plan.rows)];
    const swing = -Math.asin((plan.radius * Math.sin(crank - master.angle)) / plan.rod);
    const pinPhase = master.angle + swing + cylinder.knuckleAngle - cylinder.angle;
    x += plan.knuckleRadius * Math.sin(pinPhase);
    y += plan.knuckleRadius * Math.cos(pinPhase);
  }
  out.pinX = x;
  out.pinY = y;
  out.pistonY = y + Math.sqrt(cylinder.rodLength ** 2 - x ** 2);
  out.cycleAngle = cylinderCycle(plan, cylinder, angle);
  return out;
}

const rad = Math.PI / 180;
// Signed opening and closing data match the acoustic model. The generic
// profile assumes a symmetric ramp. A single push-pull rocker needs zero
// overlap. Automatic acoustic advance has no solved cam pose, so use base timing.
export function valveEvent(config: SimConfig, intake: boolean) {
  const v = config.valveEvents;
  const pushPull = usesSlippers(config);
  const overlap = (config.camOverlapDeg ?? 20) / 2;
  const advance = intake && !pushPull && config.acousticVtcMode === 'on' ? (config.intakeCamAdvanceDeg ?? 0) : 0;
  const before = intake ? (pushPull ? 0 : (v?.inletOpen ?? overlap)) : (v?.exhaustOpen ?? 40);
  const after = intake
    ? (v?.inletClose ?? 40)
    : pushPull
      ? 0
      : (v?.exhaustClose ?? (config.engineLayout === 'rotary9' && config.valvesPerCylinder === 1 ? 90 : overlap));
  const open = ((intake ? 360 : 180) - before - advance) * rad;
  const duration = (180 + before + after) * rad;
  const peak = ((intake ? v?.inletLiftMm : v?.exhaustLiftMm) ?? Math.min(9, config.bore * 0.12)) / 100;
  return { open, duration, peak };
}

export function valveLift(config: SimConfig, cycleAngle: number, intake: boolean, event = valveEvent(config, intake)) {
  const elapsed = (((cycleAngle - event.open) % (TAU * 2)) + TAU * 2) % (TAU * 2);
  return elapsed < event.duration ? Math.sin((elapsed / event.duration) * Math.PI) ** 2 * event.peak : 0;
}

export type ValveSeat = { index: number; inlet: boolean; x: number; z: number; radius: number; tilt: number };

// Seat centres are distributed inside the bore rather than duplicated modulo two.
// Five-valve heads use a staggered three-inlet/two-exhaust arrangement. The
// dimensions are representative packaging; they are not a particular OEM head.
export function valveLayout(config: SimConfig): ValveSeat[] {
  if (config.engineCycle === 'two' || config.sleeveValves) return [];
  const b = config.bore / 100;
  const layouts: Record<number, [boolean, number, number, number][]> = {
    1: [[false, 0, 0, 0.2]],
    2: [
      [true, -0.23, 0, 0.19],
      [false, 0.23, 0, 0.17],
    ],
    3: [
      [true, -0.2, -0.19, 0.16],
      [true, -0.2, 0.19, 0.16],
      [false, 0.23, 0, 0.2],
    ],
    4: [
      [true, -0.22, -0.19, 0.16],
      [true, -0.22, 0.19, 0.16],
      [false, 0.22, -0.19, 0.14],
      [false, 0.22, 0.19, 0.14],
    ],
    5: [
      [true, -0.15, -0.26, 0.135],
      [true, -0.27, 0, 0.135],
      [true, -0.15, 0.26, 0.135],
      [false, 0.22, -0.19, 0.15],
      [false, 0.22, 0.19, 0.15],
    ],
  };
  return layouts[config.valvesPerCylinder].map(([inlet, x, z, radius], index) => ({
    index,
    inlet,
    x: x * b,
    z: z * b,
    radius: radius * b,
    // Representative FZ750 angles from Yamaha News 208, page 3.
    // https://global.yamaha-motor.com/jp/showroom/cp/library/yamaha_news_eng/pdf/index/208_YamahaNews_E_1984.pdf#page=3
    tilt:
      config.valvesPerCylinder === 1 || config.valvetrainLayout === 'ohv'
        ? 0
        : config.valvesPerCylinder === 5
          ? (inlet ? (z === 0 ? 11.5 : 17.25) : -13.75) * rad
          : (inlet ? 15 : -15) * rad,
  }));
}

// The cam rotates at -crank/2 in the renderer. Its eccentric tip must point
// towards the follower at the centre of the corresponding lift event.
export function camLobePhase(config: SimConfig, firing: number, inlet: boolean) {
  const event = valveEvent(config, inlet);
  return Math.PI - (firing + event.open + event.duration / 2) / 2;
}
