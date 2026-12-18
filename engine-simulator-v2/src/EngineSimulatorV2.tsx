import {CompressorTrace} from './components/CompressorTrace';
import {tunerBuilds,tunerNames} from './data/tunerBuilds';
import {TransmissionPanel} from './components/Transmission';
import {boxes,setup,vehicleLabel,type Transmission} from './lib/transmissions';
import {petrolPoint, stepPetrol, switchPetrol, type PetrolCycle} from './lib/petrolDrive';
import {marinePoint, marineState, stepMarine, switchMarine, type MarineState, type MarineOutput} from './lib/marineDrive';
import { EngineStartCycle } from './lib/engineStartCycle.js';
import {pilotFraction, dieselLayouts, dieselSpeeds, dieselSystems, fitDiesel, diesels, dieselPresets, solveDiesel, brakeDemand, brakeTestSeconds, type DieselId} from './lib/diesel';
import { silencers } from './lib/carExhaust';
import {Drive} from './components/Drive';
import {rotaryPresets, rotary, injectorCount, engines, rotaryVE, type RotorId} from './lib/wankel';
import {schedule,changeGear,shiftCutTime,coupledRpm, newRoad, stepRoad, wheelRatio,type RoadState} from './lib/roadLoad';
import {advanceHeat, startingHeat, portFuel, rotorStep, type Heat, type Rotor} from "./lib/driveDynamics";
import { JumoBench } from './components/JumoBench';
import { isTurboId,mapFor,turboParts, boostRequest, matchedBoost, MAX_BOOST_PSI } from "./lib/turboBoost";
import { engineCalibrations, calibrationById, calibrationForPreset, calibrationFits, calibrationSignature, chargeCorrection } from "./data/engineCalibrations";
import { compressorMaps, mapEfficiency, correctedFlow, type CompressorMapKey } from "./data/compressorMaps";
import { WATTS_PER_HP, NM_PER_LBFT, PA_PER_PSI, KG_S_TO_LB_MIN, powerHpFromTorque, torqueFromPowerHp, bmepPsiFromTorque, fuelProperties, mixtureEfficiency, ignitionEfficiency, injectorCcFromFuel, angularAccelerationRpmS, throttleAfterStep, advanceManifoldKpa, overrunCut } from "./lib/powertrainMath";
import { expandFactoryPresets, manufacturerReferences } from "./data/factoryEngines";
import { boatPresets } from "./data/boatEngines";
import { planePresets, planeAudioReferences } from "./data/planeEngines";
import { documentedAcoustics } from "./data/documentedAcoustics";
import { acousticProfileFor, DEFAULT_INTAKE_RUSH } from "./lib/engineAcousticProcessor.js";
import { useEngineAudio, createProceduralSampleBuffer } from "./lib/engineAudio.js";
import { clamp, lerp, smoothStep, engineLayouts } from "./lib/engineAudioPrimitives";
import React, { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { PerformancePlot, type Channel } from './components/PerformancePlot';
import { Play, Pause, Gauge, Volume2, VolumeX, RotateCcw, ChevronDown, ChevronLeft, ChevronRight, Save, X, Pin, Box, Square, Info, Undo2 } from 'lucide-react';

const EngineWorkspace = React.lazy(() => import('./components/EngineWorkspace'));

type InductionType = "na" | "turbo" | "supercharger";
type EngineLayout = "rotary2" | "single" | "i2" | "flat2" | "radial5" | "radial7" | "radial9" | "radial14" | "radial18" | "rotary9" | "w12" | "i3" | "i4" | "i5" | "i6" | "v4" | "v6" | "flat4" | "flat6" | "v8" | "v10" | "v12";
type TurboFamily = "small" | "medium" | "large";
type BlowerType = "roots" | "twinscrew" | "centrifugal";
type ChargeReleaseMode = "none" | "recirc" | "dump";
type ValvetrainLayout = "ohv" | "sohc" | "dohc";
type VvtMode = "none" | "intake" | "dual";
type LiftSystem = "none" | "mild" | "aggressive";
type IntakeType = "plenum" | "variable" | "dualrunner" | "itb";
type RunnerLength = "long" | "medium" | "short";
type InjectionType = "carb" | "tbi" | "port" | "direct" | "dual";
type FuelType = "regular" | "premium" | "e30" | "e85" | "race";
type ExhaustType = "restrictive" | "street" | "performance" | "race";
type HeaderType = "cast" | "shorty" | "fourtwoone" | "fourone" | "equal" | "unequal";
type FrictionClass = "economy" | "normal" | "performance" | "race";
type TurboArchitecture = "single" | "twinscroll" | "sequential" | "vgt";
type TurboBearing = "journal" | "ball";
type TurbineAR = "small" | "medium" | "large";
type IntercoolerType = "none" | "sidemount" | "small_fmic" | "large_fmic" | "water_air";
type V8CrankType = "crossplane" | "flatplane";
type MicPosition = "tunnel" | "garage" | "open" | "track" | "dyno_room" | "cockpit" | "engine_bay" | "intake_side" | "rear_exhaust" | "runway" | "roadside";
type GraphMode = "live" | "dyno";
type GraphPage = "power" | "diagnostics";
type DiagnosticMetricKey = "vePct" | "mapKpa" | "chargeTempC" | "airLbMin" | "injectorCc" | "compressorEffPct" | "densityRatio" | "bmepPsi" | "targetAfr" | "pr" | "eventHz";
type ControlTab = "transmission" | "head" | "fuel" | "boats" | "planes" | "library" | "save" | "details" | "engine" | "induction" | "environment" | "audio";
type FiringSoundMode = "stock" | "even" | "crossplane_i4" | "bigbang_i4" | "cp3_triple" | "bigbang_v4" | "oddfire_v6" | "lopey_v8";
type ApplicationType = "car" | "plane" | "boat";

export type SimConfig = {
  dieselId?:DieselId;
  dieselInjection?:keyof typeof dieselSystems;
  compressionBrake?:boolean;
  dieselFlywheel?:'light'|'stock'|'heavy';
  dieselTurbo?:'quick'|'stock'|'flow';
  dieselCam?:'stock'|'torque'|'high';
  dieselNozzle?:'stock'|'plus'|'race';
  dieselPump?:'stock'|'sport'|'race';
  dieselPilot?:number;
  dieselFuel?:number;
  dieselTiming?:number;
  dieselBoost?:number;
  rotaryId?:RotorId;
  rotaryScale?:number;
  rotorCount?:number;
  rotorCc?:number;
  rotarySecondary?:boolean;
  turboPart?:keyof typeof turboParts;
  portInjectorCc?:number;
  injectorBar?:number;
  rotaryInjectorCc?:number;
  porting?:number;
  // Visual construction metadata; does not change the power or acoustic solver.
  visualModel?: { orientation?: 'upright' | 'inverted'; cooling?: 'air' | 'water'; style?: 'modern' | 'period'; rotaryVariant?: 'leRhone9C' | 'leRhone9J' | 'clerget9B' | 'monosoupape' };
  engineCycle?: "four" | "two";
  marineCombustion?: "spark" | "hot_bulb";
  marineExhaust?: "dry" | "wet";
  marineOutlet?: "above" | "submerged";
  marineEnclosure?: number;
  marinePropLoad?: number;
  marineRatedRpm?: number;
  marineRatedHp?: number;
  marinePowerScale?: number;
  marineFiring?: "even" | "paired" | "uneven_twin";
  planeRatedRpm?: number;
  planePowerScale?: number;
  propellerEnabled?: boolean;
  propellerBlades?: number;
  propellerDiameterM?: number;
  propellerRatio?: number;
  starterType?: "auto" | "electric" | "inertia";
  propellerLoudness?: number;
  rotaryBlip?: boolean;
  sleeveValves?: boolean;
  planeExhaust?: "stubs" | "collector";
  audioModel?: "gas-v3" | "legacy" | "acoustic" | "component-v1";
  blockMaterial?: "iron"|"alloy";
  primaryBoreMm?: number;
  collectorBoreMm?: number;
  chargePipeL?: number;
  limitMode?: "fuel"|"spark";
  airCleaner?: "auto" | "airbox" | "open_filter" | "trumpets";
  carbSecondary?: "progressive" | "synchronous";
  camDrive?: "belt" | "chain" | "gear" | "belt_chain";
  intakePipeM?: number;
  intakeBoreMm?: number;
  intakePlenumL?: number;
  silencerCount?: number;
  silencerVolumeL?: number;
  valveEvents?: {inletOpen:number;inletClose:number;exhaustOpen:number;exhaustClose:number;inletLiftMm:number;exhaustLiftMm:number};
  intakeCamAdvanceDeg?: number;
  acousticVtcMode?: "off" | "on" | "auto";
  exhaustCrossover?: "none" | "h" | "x";
  catalyst?: "stock" | "high_flow" | "none";
  camOverlapDeg?: number;
  flywheelInertiaKgM2?: number;
  exhaustRunnerM?: number;
  collectorLengthM?: number;
  tailpipeLengthM?: number;
  calibrationId?: string;
  calibrationEnabled?: boolean;
  compressorMap?: CompressorMapKey;
  transmission?:Transmission;
  gameMeta?: { name: string };
  applicationType: ApplicationType;
  engineLayout: EngineLayout;
  induction: InductionType;
  bore: number;
  stroke: number;
  compressionRatio: number;
  valvesPerCylinder: 1 | 2 | 3 | 4 | 5;
  valvetrainLayout: ValvetrainLayout;
  v8Crank: V8CrankType;
  vvtMode: VvtMode;
  liftSystem: LiftSystem;
  liftSwitchRpm: number;
  intakeType: IntakeType;
  runnerLength: RunnerLength;
  injectionType: InjectionType;
  fuelType: FuelType;
  exhaustType: ExhaustType;
  headerType: HeaderType;
  frictionClass: FrictionClass;
  camAggression: number;
  exhaustFlow: number;
  topEndFlowBias: number;
  altitude: number;
  ambientTemp: number;
  humidity: number;
  intakeOffsetM?: number;
  exhaustOffsetM?: number;
  vehicleSpeedKph: number;
  dynoRollerInertia: number;
  dynoBrakeLoad: number;
  redline: number;
  idleRpm: number;
  turboFamily: TurboFamily;
  turboCount?: number;
  turboSpoolStartRpm?: number;
  turboSpoolFullRpm?: number;
  turboArchitecture: TurboArchitecture;
  priorHousing?: Exclude<TurboArchitecture,'sequential'>;
  turboBearing: TurboBearing;
  turbineAR: TurbineAR;
  blowerType: BlowerType;
  boostControl: number;
  targetBoostPsi?: number;
  spoolReferenceFamily?: TurboFamily;
  spoolReferenceCount?: 1 | 2;
  boostOnsetBias: number;
  boostTaperBias: number;
  chargeReleaseMode: ChargeReleaseMode;
  antiSurge: number;
  firingSoundMode: FiringSoundMode;
  wastegateBasePsi: number;
  superchargerDriveRatio: number;
  scBoostCap: number;
  intercoolerType: IntercoolerType;
  icCoreSize: number;
  engineLoudness: number;
  intakeLoudness?: number;
  intakeRush?: number;
  gasWeight?: number;
  bankBalance?: number;
  turboLoudness: number;
  superchargerLoudness: number;
  soundTexture: number;
  micPosition: MicPosition;
  roomSize: number;
  cinemaMode: boolean;
};

type LiveCharge = {
  rotor?: Rotor;
  limiter?: boolean;
  film?: number;
  manifoldKpa: number;
  headPsi: number;
  fuelCut: boolean;
  induction: InductionType;
};

export type RuntimeState = {
  petrol?:PetrolCycle;
  marine?:MarineState;
  aircraft?:EngineStartCycle;
  held?:boolean;
  loadTest?:number;
  dieselStart?:number;
  road?: RoadState;
  heat?: Heat;
  shift?: number;
  charge?: LiveCharge;
  rpm: number;
  throttle: number;
  afr: number;
  ignitionDeg: number;
};

export type SolvePoint = {
  petrol?:PetrolCycle;
  marine?:MarineOutput;
  aircraft?:EngineStartCycle;
  diesel?:{mg:number;load:number;brakeNm:number;airCharge:number;dose:number;cranking:boolean;catchFraction:number;pilot:number;delayMs:number;delayDeg:number;advance:number;rise:number;duration:number;held:boolean};
  road?: RoadState;
  ambientKpa:number;
  rotor?: Rotor;
  thermal?: Heat;
  fuelFilm: number;
  residualFlow: number;
  ignitionCut: boolean;
  limiterActive: boolean;
  cold: number;
  headPsi: number;
  fuelCut: boolean;
  burnEfficiency: number;
  timingRetard: number;
  chargeCorrection: number;
  correctedAirLbMin: number;
  compressorMapStatus: "generic" | "low-pr" | "sampled" | "outside-sampled-region";
  indicatedHp: number;
  frictionTorqueLbFt: number;
  pumpingTorqueLbFt: number;
  driveLossHp: number;
  fuelFlowKgHr: number;
  brakeThermalEfficiency: number;
  lambda: number;
  actualAfr: number;
  ignitionDeg: number;
  rpm: number;
  dispL: number;
  mapKpa: number;
  boostPsi: number;
  boostLimit?: string;
  pr: number;
  compressorEff: number;
  chargeTempC: number;
  densityRatio: number;
  ve: number;
  airLbMin: number;
  cfm: number;
  brakeHp: number;
  torqueLbFt: number;
  bmepPsi: number;
  injectorCc: number;
  targetAfr: number;
  shaftSignal: number;
  valveLimit: number;
  eventHz: number;
};

export type SweepRow = SolvePoint & { time?: number };
export type EnginePreset = { name: string; manufacturer?: string; nominalLitres?: number; setupKind?: "existing" | "illustrative"; config: Partial<SimConfig>; referenceName?: string; category?: string; era?: string; source?: string; referenceHp?: number; referenceRpm?: number; ratingAltitudeM?: number; evidence?: string; group?: "tuner" | "diesel" | "wankel" | "boat" | "plane" | "factory" | "custom" | "saved" };

const PA_TO_PSI = 1 / PA_PER_PSI;
const KELVIN = 273.15;
const R_AIR = 287.05;
const GAMMA_AIR = 1.4;

const fmt = (n: number, d = 0) => (Number.isFinite(n) ? n.toFixed(d).replace(/^-0(\.0+)?$/, '0$1') : "—");

function engineSpec(config:SimConfig){
 const r=rotary(config);
 return r?{label:r.rotors+'-rotor Wankel',cylinders:r.rotors,firingFactor:r.rotors}:engineLayouts[config.engineLayout];
}
function resolveIdleRpm(config: SimConfig) {
  if(config.dieselId)return config.idleRpm;
  if(rotary(config))return clamp(config.idleRpm,550,2200);
  if(config.applicationType==='boat')return clamp(config.idleRpm,100,Math.min(1000,config.redline*.7));
  if(config.applicationType==='plane')return clamp(config.idleRpm,350,Math.min(1000,config.redline*.65));
  let base = 800;
  switch (config.engineLayout) {
    case "i3": base = 850; break;
    case "i4": base = 800; break;
    case "i5": base = 820; break;
    case "i6": base = 720; break;
    case "v4": base = 820; break;
    case "v6": base = 720; break;
    case "flat4": base = 780; break;
    case "flat6": base = 780; break;
    case "v8": base = config.v8Crank === "flatplane" ? 860 : 650; break;
    case "v10": base = 760; break;
    case "v12": base = 640; break;
  }
  if (config.induction === "turbo") base += 20;
  if (config.induction === "supercharger") base += 15;
  if (config.liftSystem === "mild") base += 35;
  if (config.liftSystem === "aggressive") base += 85;
  if (config.intakeType === "itb") base += 30;
  if (config.injectionType === "carb") base += 35;
  if (config.valvetrainLayout === "ohv") base -= 20;
  const trim = (config.idleRpm ?? 900) - 900;
  return clamp(base + trim, 600, 1100);
}

const turboFamilies: Record<TurboFamily, { label: string; effPeak: number; spoolStart: number; spoolFull: number; topEndHold: number; whistleScale: number; lowRpmFactor: number }> = {
  small: { label: "Small / fast spool", effPeak: 0.74, spoolStart: 1700, spoolFull: 3200, topEndHold: 0.93, whistleScale: 1.18, lowRpmFactor: 0.92 },
  medium: { label: "Medium road turbo", effPeak: 0.77, spoolStart: 2500, spoolFull: 4500, topEndHold: 1.0, whistleScale: 1.0, lowRpmFactor: 0.8 },
  large: { label: "Large / laggier", effPeak: 0.79, spoolStart: 3400, spoolFull: 6200, topEndHold: 1.1, whistleScale: 0.82, lowRpmFactor: 0.66 },
};

const blowerTypes: Record<BlowerType, { label: string; eff: number; dragScale: number; soundScale: number }> = {
  roots: { label: "Roots", eff: 0.58, dragScale: 1.12, soundScale: 0.95 },
  twinscrew: { label: "Twin-screw", eff: 0.68, dragScale: 0.92, soundScale: 1.05 },
  centrifugal: { label: "Centrifugal", eff: 0.72, dragScale: 0.72, soundScale: 1.15 },
};


const legacyPresets: EnginePreset[] = [
  {
    name: "Saabish turbo",
    group: "custom",
    config: { engineLayout: "i4", induction: "turbo", bore: 90, stroke: 90, compressionRatio: 9.2, v8Crank: "crossplane", turboFamily: "medium", wastegateBasePsi: 11, boostControl: 0.68, camAggression: 0.44, exhaustFlow: 0.55, redline: 7200, turboArchitecture: "single", turboBearing: "ball", turbineAR: "medium", intercoolerType: "large_fmic", icCoreSize: 0.82, chargeReleaseMode: "dump" },
  },
  {
    name: "B204R",
    group: "factory",
    config: { engineLayout: "i4", induction: "turbo", bore: 90, stroke: 78, compressionRatio: 9.2, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 10, boostControl: 0.25, camAggression: 0.32, exhaustFlow: 0.42, redline: 6500, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.52, chargeReleaseMode: "recirc" },
  },
  {
    name: "B234R",
    group: "factory",
    config: { engineLayout: "i4", induction: "turbo", bore: 90, stroke: 90, compressionRatio: 9.25, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 11, boostControl: 0.28, camAggression: 0.34, exhaustFlow: 0.44, redline: 6200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.56, chargeReleaseMode: "recirc" },
  },
  {
    name: "SR20DET",
    group: "factory",
    config: { engineLayout: "i4", induction: "turbo", bore: 86, stroke: 86, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 9, boostControl: 0.22, camAggression: 0.42, exhaustFlow: 0.46, redline: 7000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.54, chargeReleaseMode: "recirc" },
  },
  {
    name: "1UZFE",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 87.5, stroke: 82.5, compressionRatio: 10.0, v8Crank: "crossplane", camAggression: 0.34, exhaustFlow: 0.46, redline: 6200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "variable", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "M113 5.0",
    group: "factory",
    config: {
      applicationType: "car",
      engineLayout: "v8",
      induction: "na",
      bore: 97,
      stroke: 84,
      compressionRatio: 10,
      valvesPerCylinder: 3,
      valvetrainLayout: "sohc",
      v8Crank: "crossplane",
      vvtMode: "none",
      liftSystem: "none",
      liftSwitchRpm: 6200,
      intakeType: "plenum",
      runnerLength: "long",
      injectionType: "port",
      fuelType: "premium",
      exhaustType: "restrictive",
      headerType: "cast",
      frictionClass: "economy",
      camAggression: 0.18,
      exhaustFlow: 0.28,
      topEndFlowBias: 0.39,
      altitude: 0,
      ambientTemp: 20,
      humidity: 0.45,
      vehicleSpeedKph: 0,
      dynoRollerInertia: 85,
      dynoBrakeLoad: 26,
      redline: 6100,
      idleRpm: 900,
      turboFamily: "small",
      turboArchitecture: "single",
      turboBearing: "journal",
      turbineAR: "small",
      blowerType: "roots",
      boostControl: 0.2,
      boostOnsetBias: 0,
      boostTaperBias: 0,
      chargeReleaseMode: "recirc",
      antiSurge: 0.26,
      firingSoundMode: "stock",
      wastegateBasePsi: 12,
      superchargerDriveRatio: 2,
      scBoostCap: 10,
      intercoolerType: "water_air",
      icCoreSize: 0.82,
      engineLoudness: 1,
      turboLoudness: 0.52,
      superchargerLoudness: 0.88,
      soundTexture: 0.62,
      micPosition: "dyno_room",
      roomSize: 0.55,
      cinemaMode: true,
    },
  },
  {
    name: "2ZZ-GE",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 82, stroke: 85, compressionRatio: 11.5, v8Crank: "crossplane", camAggression: 0.64, exhaustFlow: 0.56, redline: 8200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "aggressive", liftSwitchRpm: 6200, intakeType: "dualrunner", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "2ZZ SC",
    group: "custom",
    config: { engineLayout: "i4", induction: "supercharger", blowerType: "roots", bore: 82, stroke: 85, compressionRatio: 11.0, v8Crank: "crossplane", camAggression: 0.66, exhaustFlow: 0.58, redline: 8000, superchargerDriveRatio: 1.8, scBoostCap: 9.5, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "aggressive", liftSwitchRpm: 6000, intakeType: "dualrunner", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "G16E-GTS",
    group: "factory",
    config: { engineLayout: "i3", induction: "turbo", bore: 87.5, stroke: 89.7, compressionRatio: 10.5, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "ball", turbineAR: "medium", wastegateBasePsi: 18, boostControl: 0.18, camAggression: 0.44, exhaustFlow: 0.50, redline: 7200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "direct", fuelType: "premium", exhaustType: "performance", headerType: "cast", frictionClass: "performance", intercoolerType: "large_fmic", icCoreSize: 0.74, chargeReleaseMode: "recirc" },
  },
  {
    name: "2JZ-GTE",
    group: "factory",
    config: { engineLayout: "i6", induction: "turbo", bore: 86, stroke: 86, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "medium", turboArchitecture: "sequential", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 11, boostControl: 0.18, camAggression: 0.38, exhaustFlow: 0.48, redline: 6800, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "large_fmic", icCoreSize: 0.72, chargeReleaseMode: "recirc" },
  },
  {
    name: "Ford Cologne V4",
    group: "factory",
    config: { engineLayout: "v4", induction: "na", bore: 93.7, stroke: 72.4, compressionRatio: 9.0, v8Crank: "crossplane", camAggression: 0.24, exhaustFlow: 0.34, redline: 5800, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "carb", fuelType: "regular", exhaustType: "restrictive", headerType: "cast", frictionClass: "economy" },
  },
  {
    name: "Viper V10",
    group: "factory",
    config: { engineLayout: "v10", induction: "na", bore: 103, stroke: 100.6, compressionRatio: 10.2, v8Crank: "crossplane", camAggression: 0.30, exhaustFlow: 0.48, redline: 6200, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "M275 V12TT",
    group: "factory",
    config: { engineLayout: "v12", induction: "turbo", turboCount: 2, bore: 82, stroke: 87, compressionRatio: 9.0, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "small", wastegateBasePsi: 12, boostControl: 0.20, camAggression: 0.24, exhaustFlow: 0.40, redline: 6000, valvesPerCylinder: 3, valvetrainLayout: "sohc", vvtMode: "intake", liftSystem: "none", intakeType: "variable", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "water_air", icCoreSize: 0.82, chargeReleaseMode: "recirc" },
  },
  {
    name: "Volvo 5 pot",
    group: "factory",
    config: { engineLayout: "i5", induction: "turbo", bore: 83, stroke: 93.2, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "medium", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 9, boostControl: 0.22, camAggression: 0.32, exhaustFlow: 0.44, redline: 6800, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.56, chargeReleaseMode: "recirc", antiSurge: 0.18 },
  },
  {
    name: "Honda K20A",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 86, stroke: 86, compressionRatio: 11.7, v8Crank: "crossplane", camAggression: 0.66, exhaustFlow: 0.60, redline: 8600, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "aggressive", liftSwitchRpm: 5800, intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "fourone", frictionClass: "performance" },
  },
  {
    name: "Honda F20C",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 87, stroke: 84, compressionRatio: 11.7, v8Crank: "crossplane", camAggression: 0.78, exhaustFlow: 0.66, redline: 9000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "aggressive", liftSwitchRpm: 6000, intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "fourone", frictionClass: "performance" },
  },
  {
    name: "Audi 2.5 TFSI",
    group: "factory",
    config: { engineLayout: "i5", induction: "turbo", bore: 82.5, stroke: 92.8, compressionRatio: 10.0, v8Crank: "crossplane", turboFamily: "medium", turboArchitecture: "single", turboBearing: "ball", turbineAR: "medium", wastegateBasePsi: 18, boostControl: 0.18, camAggression: 0.44, exhaustFlow: 0.50, redline: 7000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "direct", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance", intercoolerType: "large_fmic", icCoreSize: 0.76, chargeReleaseMode: "recirc", antiSurge: 0.26 },
  },
  {
    name: "Ford Coyote 5.0",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 92.2, stroke: 92.7, compressionRatio: 12.0, v8Crank: "crossplane", camAggression: 0.56, exhaustFlow: 0.58, redline: 7600, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "variable", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance" },
  },
  {
    name: "LS7 7.0",
    group: "factory",
    config: { bankBalance: .56, engineLayout: "v8", induction: "na", bore: 104.8, stroke: 101.6, compressionRatio: 11.0, v8Crank: "crossplane", camAggression: 0.42, exhaustFlow: 0.54, redline: 7100, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "shorty", frictionClass: "performance" },
  },
  {
    name: "Ferrari 458 4.5",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 94, stroke: 81, compressionRatio: 12.5, v8Crank: "flatplane", camAggression: 0.86, exhaustFlow: 0.74, redline: 9000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "direct", fuelType: "premium", exhaustType: "race", headerType: "equal", frictionClass: "race" },
  },
  {
    name: "911 GT3 4.0",
    group: "factory",
    config: { engineLayout: "flat6", induction: "na", bore: 102, stroke: 81.5, compressionRatio: 13.3, v8Crank: "crossplane", camAggression: 0.86, exhaustFlow: 0.72, redline: 9000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "direct", fuelType: "premium", exhaustType: "race", headerType: "equal", frictionClass: "race" },
  },
  {
    name: "Ford Flathead V8",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 77.8, stroke: 95.3, compressionRatio: 6.8, v8Crank: "crossplane", camAggression: 0.08, exhaustFlow: 0.16, redline: 4200, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "carb", fuelType: "regular", exhaustType: "restrictive", headerType: "cast", frictionClass: "economy" },
  },
  {
    name: "Chevy Small-Block 350",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 101.6, stroke: 88.4, compressionRatio: 9.0, v8Crank: "crossplane", camAggression: 0.18, exhaustFlow: 0.28, redline: 5600, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "carb", fuelType: "regular", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "426 Hemi",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 108, stroke: 95.3, compressionRatio: 10.3, v8Crank: "crossplane", camAggression: 0.28, exhaustFlow: 0.38, redline: 6200, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "carb", fuelType: "premium", exhaustType: "performance", headerType: "shorty", frictionClass: "normal" },
  },
  {
    name: "BMW M30B35",
    group: "factory",
    config: { engineLayout: "i6", induction: "na", bore: 92, stroke: 86, compressionRatio: 9.0, v8Crank: "crossplane", camAggression: 0.22, exhaustFlow: 0.34, redline: 6400, valvesPerCylinder: 2, valvetrainLayout: "sohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal" },
  },
  {
    name: "Alfa Busso 3.0",
    group: "factory",
    config: { engineLayout: "v6", induction: "na", bore: 93, stroke: 72.6, compressionRatio: 10.0, v8Crank: "crossplane", camAggression: 0.34, exhaustFlow: 0.40, redline: 7200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "variable", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance" },
  },
  {
    name: "Nissan RB26DETT",
    group: "factory",
    config: { engineLayout: "i6", induction: "turbo", turboCount: 2, bore: 86, stroke: 73.7, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "sequential", turboBearing: "journal", turbineAR: "small", wastegateBasePsi: 10, boostControl: 0.20, camAggression: 0.40, exhaustFlow: 0.48, redline: 8000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance", intercoolerType: "large_fmic", icCoreSize: 0.74, chargeReleaseMode: "recirc" },
  },
  {
    name: "Toyota 4A-GE 20V",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 81, stroke: 77, compressionRatio: 11.0, v8Crank: "crossplane", camAggression: 0.54, exhaustFlow: 0.48, redline: 8200, valvesPerCylinder: 5, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "fourone", frictionClass: "performance" },
  },
  {
    name: "Toyota 3S-GTE",
    group: "factory",
    config: { engineLayout: "i4", induction: "turbo", bore: 86, stroke: 86, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 11, boostControl: 0.20, camAggression: 0.34, exhaustFlow: 0.42, redline: 7000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.58, chargeReleaseMode: "recirc" },
  },
  {
    name: "Mitsubishi 4G63T",
    group: "factory",
    config: { engineLayout: "i4", induction: "turbo", bore: 85, stroke: 88, compressionRatio: 8.8, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 11, boostControl: 0.22, camAggression: 0.38, exhaustFlow: 0.44, redline: 7500, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "cast", frictionClass: "normal", intercoolerType: "large_fmic", icCoreSize: 0.70, chargeReleaseMode: "recirc" },
  },
  {
    name: "Subaru EJ257",
    group: "factory",
    config: { engineLayout: "flat4", induction: "turbo", bore: 99.5, stroke: 79, compressionRatio: 8.2, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 11, boostControl: 0.18, camAggression: 0.34, exhaustFlow: 0.40, redline: 6700, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "unequal" },
  },
  {
    name: "Honda B16B",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 81, stroke: 77.4, compressionRatio: 10.8, v8Crank: "crossplane", camAggression: 0.64, exhaustFlow: 0.56, redline: 8600, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "aggressive", liftSwitchRpm: 5800, intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "fourone", frictionClass: "performance" },
  },
  {
    name: "Honda K24A",
    group: "factory",
    config: { engineLayout: "i4", induction: "na", bore: 87, stroke: 99, compressionRatio: 11.0, v8Crank: "crossplane", camAggression: 0.40, exhaustFlow: 0.44, redline: 7600, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "mild", liftSwitchRpm: 5200, intakeType: "dualrunner", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "fourtwoone", frictionClass: "normal" },
  },
  {
    name: "BMW S54B32",
    group: "factory",
    config: { engineLayout: "i6", induction: "na", bore: 87, stroke: 91, compressionRatio: 11.5, v8Crank: "crossplane", camAggression: 0.66, exhaustFlow: 0.60, redline: 8000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance" },
  },
  {
    name: "BMW S65 4.0",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 92, stroke: 75.2, compressionRatio: 12.0, v8Crank: "flatplane", camAggression: 0.82, exhaustFlow: 0.70, redline: 8400, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "race", headerType: "equal", frictionClass: "race" },
  },
  {
    name: "BMW N54",
    group: "factory",
    config: { engineLayout: "i6", induction: "turbo", bore: 84, stroke: 89.6, compressionRatio: 10.2, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "sequential", turboBearing: "journal", turbineAR: "small", wastegateBasePsi: 8, boostControl: 0.18, camAggression: 0.30, exhaustFlow: 0.40, redline: 7000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "direct", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "large_fmic", icCoreSize: 0.68, chargeReleaseMode: "recirc" },
  },
  {
    name: "Nissan VG30DETT",
    group: "factory",
    config: { engineLayout: "v6", induction: "turbo", turboCount: 2, bore: 87, stroke: 83, compressionRatio: 8.5, v8Crank: "crossplane", turboFamily: "small", turboArchitecture: "sequential", turboBearing: "journal", turbineAR: "small", wastegateBasePsi: 9, boostControl: 0.18, camAggression: 0.36, exhaustFlow: 0.42, redline: 7000, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "small_fmic", icCoreSize: 0.62, chargeReleaseMode: "recirc" },
  },
  {
    name: "Buick 3800 SC",
    group: "factory",
    config: { engineLayout: "v6", induction: "supercharger", blowerType: "roots", bore: 96.5, stroke: 86.4, compressionRatio: 8.5, v8Crank: "crossplane", camAggression: 0.20, exhaustFlow: 0.28, redline: 6200, superchargerDriveRatio: 1.65, scBoostCap: 8.5, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "none" },
  },
  {
    name: "Porsche 930 3.3",
    group: "factory",
    config: { engineLayout: "flat6", induction: "turbo", bore: 97, stroke: 74.4, compressionRatio: 7.0, v8Crank: "crossplane", turboFamily: "medium", turboArchitecture: "single", turboBearing: "journal", turbineAR: "large", wastegateBasePsi: 10, boostControl: 0.14, camAggression: 0.28, exhaustFlow: 0.36, redline: 6700, valvesPerCylinder: 2, valvetrainLayout: "sohc", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "medium", injectionType: "tbi", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "sidemount", icCoreSize: 0.56, chargeReleaseMode: "none", antiSurge: 0.08 },
  },
  {
    name: "Ford Barra 4.0T",
    group: "factory",
    config: { engineLayout: "i6", induction: "turbo", bore: 92.3, stroke: 99.3, compressionRatio: 8.7, v8Crank: "crossplane", turboFamily: "medium", turboArchitecture: "single", turboBearing: "journal", turbineAR: "medium", wastegateBasePsi: 9, boostControl: 0.24, camAggression: 0.26, exhaustFlow: 0.38, redline: 6250, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "street", headerType: "cast", frictionClass: "normal", intercoolerType: "large_fmic", icCoreSize: 0.74, chargeReleaseMode: "recirc" },
  },
  {
    name: "Jaguar AJ133 5.0 SC",
    group: "factory",
    config: { engineLayout: "v8", induction: "supercharger", blowerType: "twinscrew", bore: 92.5, stroke: 93, compressionRatio: 9.5, v8Crank: "crossplane", camAggression: 0.42, exhaustFlow: 0.52, redline: 7000, superchargerDriveRatio: 1.75, scBoostCap: 11.5, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "variable", runnerLength: "medium", injectionType: "direct", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance", intercoolerType: "water_air", icCoreSize: 0.84 },
  },
  {
    name: "Lexus 2UR-GSE",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 94, stroke: 89.5, compressionRatio: 12.3, v8Crank: "crossplane", camAggression: 0.58, exhaustFlow: 0.60, redline: 7600, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "mild", liftSwitchRpm: 5600, intakeType: "itb", runnerLength: "short", injectionType: "dual", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance" },
  },
  {
    name: "Toyota 1LR-GUE",
    group: "factory",
    config: { engineLayout: "v10", induction: "na", bore: 88, stroke: 79, compressionRatio: 12.0, v8Crank: "crossplane", camAggression: 0.86, exhaustFlow: 0.78, redline: 9200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "itb", runnerLength: "short", injectionType: "port", fuelType: "premium", exhaustType: "race", headerType: "equal", frictionClass: "race" },
  },
  {
    name: "AMG M156 6.2",
    group: "factory",
    config: { engineLayout: "v8", induction: "na", bore: 102.2, stroke: 94.6, compressionRatio: 11.3, v8Crank: "crossplane", camAggression: 0.46, exhaustFlow: 0.56, redline: 7200, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "intake", liftSystem: "none", intakeType: "variable", runnerLength: "medium", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "equal", frictionClass: "performance" },
  },
  {
    name: "Chevrolet LS3 6.2",
    group: "factory",
    config: { bankBalance: .56, engineLayout: "v8", induction: "na", bore: 103.25, stroke: 92, compressionRatio: 10.7, v8Crank: "crossplane", camAggression: 0.30, exhaustFlow: 0.42, redline: 6600, valvesPerCylinder: 2, valvetrainLayout: "ohv", vvtMode: "none", liftSystem: "none", intakeType: "plenum", runnerLength: "long", injectionType: "port", fuelType: "premium", exhaustType: "performance", headerType: "shorty", frictionClass: "normal" },
  },
  {
    name: "McLaren M838T",
    group: "factory",
    config: { engineLayout: "v8", induction: "turbo", turboCount: 2, bore: 93, stroke: 69.9, compressionRatio: 8.7, v8Crank: "flatplane", turboFamily: "medium", turboArchitecture: "twinscroll", turboBearing: "ball", turbineAR: "medium", wastegateBasePsi: 12, boostControl: 0.24, camAggression: 0.62, exhaustFlow: 0.62, redline: 8500, valvesPerCylinder: 4, valvetrainLayout: "dohc", vvtMode: "dual", liftSystem: "none", intakeType: "plenum", runnerLength: "short", injectionType: "direct", fuelType: "premium", exhaustType: "race", headerType: "equal", frictionClass: "race", intercoolerType: "water_air", icCoreSize: 0.82, chargeReleaseMode: "recirc" },
  },
];

const production=expandFactoryPresets(legacyPresets);
const presets = [...production,...tunerBuilds(production),...planePresets,...boatPresets];

const defaultConfig: SimConfig = {
  audioModel: "gas-v3", airCleaner:"auto",carbSecondary:"progressive",camDrive:"chain",exhaustCrossover:"none",catalyst:"stock",flywheelInertiaKgM2:.18,
  compressorMap: "generic",
  calibrationEnabled: true,
  gameMeta: { name: "Saabish turbo" },
  applicationType: "car",
  engineLayout: "i4",
  induction: "turbo",
  bore: 90,
  stroke: 90,
  compressionRatio: 9.2,
  valvesPerCylinder: 4,
  valvetrainLayout: "dohc",
  v8Crank: "crossplane",
  vvtMode: "none",
  liftSystem: "none",
  liftSwitchRpm: 6200,
  intakeType: "plenum",
  runnerLength: "medium",
  injectionType: "port",
  fuelType: "premium",
  exhaustType: "street",
  headerType: "cast",
  frictionClass: "normal",
  camAggression: 0.44,
  exhaustFlow: 0.55,
  topEndFlowBias: 0.5,
  altitude: 0,
  ambientTemp: 20,
  humidity: 0.45,
  vehicleSpeedKph: 0,
  dynoRollerInertia: 85,
  dynoBrakeLoad: 26,
  redline: 7200,
  idleRpm: 900,
  turboFamily: "medium",
  turboArchitecture: "single",
  turboBearing: "journal",
  turbineAR: "medium",
  blowerType: "roots",
  boostControl: 0.68,
  boostOnsetBias: 0,
  boostTaperBias: 0,
  chargeReleaseMode: "recirc",
  antiSurge: 0.15,
  firingSoundMode: "stock",
  wastegateBasePsi: 11,
  superchargerDriveRatio: 2.0,
  scBoostCap: 10,
  intercoolerType: "small_fmic",
  icCoreSize: 0.76,
  engineLoudness: 1.0, intakeLoudness: 1, intakeRush:DEFAULT_INTAKE_RUSH,
  turboLoudness: 0.52,
  superchargerLoudness: 0.88,
  soundTexture: 0.62,
  micPosition: "dyno_room",
  roomSize: 0.55,
  cinemaMode: true,
};

function sanitizeConfig(config: Partial<SimConfig>): SimConfig {
  const diesel=dieselPresets.find(p=>p.config.dieselId===config.dieselId);
  if(diesel)config=fitDiesel(config,diesel);
  return {
    ...defaultConfig,
    ...config,
    transmission:config.transmission?setup({...defaultConfig,...config}):undefined,
    dieselId:diesel?.config.dieselId,
    wastegateBasePsi:Number.isFinite(config.wastegateBasePsi)?clamp(config.wastegateBasePsi!,0,MAX_BOOST_PSI):defaultConfig.wastegateBasePsi,
    boostControl:Number.isFinite(config.boostControl)?clamp(config.boostControl!,0,1):defaultConfig.boostControl,
    targetBoostPsi:Number.isFinite(config.targetBoostPsi)?clamp(config.targetBoostPsi!,0,MAX_BOOST_PSI):undefined,
    spoolReferenceFamily:Number.isFinite(config.turboSpoolStartRpm)?coerceOption(config.spoolReferenceFamily??config.turboFamily,turboFamilyValues,defaultConfig.turboFamily):undefined,
    spoolReferenceCount:Number.isFinite(config.turboSpoolStartRpm)?((config.spoolReferenceCount??config.turboCount)===2?2:1):undefined,
    dieselFuel:Number.isFinite(config.dieselFuel)?clamp(config.dieselFuel!,.65,1.2):undefined,
    dieselBoost:Number.isFinite(config.dieselBoost)?clamp(config.dieselBoost!,.6,MAX_BOOST_PSI/(config.dieselId&&diesel?diesels[config.dieselId].boost||12:12)):undefined,
    dieselTiming:Number.isFinite(config.dieselTiming)?clamp(config.dieselTiming!,-5,5):undefined,
    dieselPilot:Number.isFinite(config.dieselPilot)&&(config.dieselInjection==='rail'||config.dieselInjection==='unit')?clamp(config.dieselPilot!,0,.15):undefined,
    rotaryId:config.engineLayout==='rotary2'&&config.rotaryId&&Object.prototype.hasOwnProperty.call(engines,config.rotaryId)?config.rotaryId:undefined,
    rotorCount:Number.isFinite(config.rotorCount)?clamp(Math.round(config.rotorCount!),1,4):undefined,
    rotorCc:Number.isFinite(config.rotorCc)?clamp(config.rotorCc!,400,850):undefined,
    rotarySecondary:config.engineLayout==='rotary2'?config.rotarySecondary===true:undefined,
    turboPart:isTurboId(config.turboPart)?config.turboPart:undefined,
    portInjectorCc:Number.isFinite(config.portInjectorCc)?clamp(config.portInjectorCc!,100,4000):undefined,
    injectorBar:Number.isFinite(config.injectorBar)?clamp(config.injectorBar!,2,5):3,
    rotaryInjectorCc:config.engineLayout==='rotary2'&&Number.isFinite(config.rotaryInjectorCc)?clamp(config.rotaryInjectorCc!,100,4000):undefined,
    rotaryScale:Number.isFinite(config.rotaryScale)?clamp(config.rotaryScale!, .1,4):undefined,
    porting:Number.isFinite(config.porting)?clamp(config.porting!,0,100):0,
    visualModel: config.visualModel && typeof config.visualModel === 'object' ? {
      orientation: coerceOption(config.visualModel.orientation, ['upright','inverted'] as const, 'upright'),
      cooling: coerceOption(config.visualModel.cooling, ['air','water'] as const, 'water'),
      style: coerceOption(config.visualModel.style, ['modern','period'] as const, 'modern'),
      ...(config.visualModel.rotaryVariant && ['leRhone9C','leRhone9J','clerget9B','monosoupape'].includes(config.visualModel.rotaryVariant)
        ? { rotaryVariant: config.visualModel.rotaryVariant } : {}),
    } : undefined,
    applicationType: config.engineLayout==='rotary2'?'car':coerceOption(config.applicationType,["car","plane","boat"] as const,"car"),
    engineCycle: config.engineLayout!=='rotary2'&&config.applicationType==='boat'&&config.engineCycle==='two'?'two':'four',
    marineCombustion: config.marineCombustion==='hot_bulb'?'hot_bulb':'spark',
    marineExhaust: config.marineExhaust==='dry'?'dry':'wet',
    marineOutlet: config.marineOutlet==='submerged'?'submerged':'above',
    marineFiring: config.engineCycle==='two'&&config.marineFiring==='uneven_twin'?'even':coerceOption(config.marineFiring,["even","paired","uneven_twin"] as const,"even"),
    marineEnclosure: Number.isFinite(config.marineEnclosure)?clamp(config.marineEnclosure!,0,1):.4,
    marinePropLoad: Number.isFinite(config.marinePropLoad)?clamp(config.marinePropLoad!,0,1.5):1,
    marineRatedHp: Number.isFinite(config.marineRatedHp)?clamp(config.marineRatedHp!,1,5000):undefined,
    marineRatedRpm: Number.isFinite(config.marineRatedRpm)?clamp(config.marineRatedRpm!,200,4500):undefined,
    marinePowerScale: Number.isFinite(config.marinePowerScale)?clamp(config.marinePowerScale!,.01,8):undefined,
    planeRatedRpm: Number.isFinite(config.planeRatedRpm)?clamp(config.planeRatedRpm!,800,4000):undefined,
    planePowerScale: Number.isFinite(config.planePowerScale)?clamp(config.planePowerScale!,.05,6):undefined,
    propellerEnabled: config.applicationType==='plane'&&config.propellerEnabled!==false,
    propellerBlades: Math.round(Number.isFinite(config.propellerBlades)?clamp(config.propellerBlades!,2,4):2),
    propellerDiameterM: Number.isFinite(config.propellerDiameterM)?clamp(config.propellerDiameterM!,.8,4.5):2,
    propellerRatio: Number.isFinite(config.propellerRatio)?clamp(config.propellerRatio!,.25,1):1,
    starterType: coerceOption(config.starterType,["auto","electric","inertia"] as const,"auto"),
    propellerLoudness: Number.isFinite(config.propellerLoudness)?clamp(config.propellerLoudness!,0,1.5):.6,
    rotaryBlip: config.applicationType==='plane'&&config.rotaryBlip===true,
    sleeveValves: config.sleeveValves===true,
    planeExhaust: coerceOption(config.planeExhaust,["stubs","collector"] as const,config.applicationType==='plane'?'collector':'stubs'),
    audioModel: diesel||config.engineLayout==='rotary2'?'acoustic':config.applicationType==='plane'||config.applicationType==='boat'?'acoustic':
      coerceOption(config.audioModel,['gas-v3','acoustic','component-v1','legacy'] as const,'gas-v3'),
    gasWeight: Number.isFinite(config.gasWeight)?clamp(config.gasWeight!,.25,.85):undefined,
    bankBalance: Number.isFinite(config.bankBalance)?clamp(config.bankBalance!,0,1):undefined,
    intakeRush: Number.isFinite(config.intakeRush)?clamp(config.intakeRush!,0,1):DEFAULT_INTAKE_RUSH,
    intakeLoudness: Number.isFinite(config.intakeLoudness)?clamp(config.intakeLoudness!,0,2.2):1,
    blockMaterial: config.blockMaterial==='iron'||config.blockMaterial==='alloy'?config.blockMaterial:undefined,
    primaryBoreMm: Number.isFinite(config.primaryBoreMm)?clamp(config.primaryBoreMm!,22,80):undefined,
    collectorBoreMm: Number.isFinite(config.collectorBoreMm)?clamp(config.collectorBoreMm!,32,125):undefined,
    chargePipeL: Number.isFinite(config.chargePipeL)?clamp(config.chargePipeL!,1,14):undefined,
    limitMode: config.limitMode==='spark'?'spark':'fuel',
    airCleaner: coerceOption(config.airCleaner,["auto","airbox","open_filter","trumpets"] as const,"auto"),
    carbSecondary: coerceOption(config.carbSecondary,["progressive","synchronous"] as const,"progressive"),
    camDrive: coerceOption(config.camDrive,["belt","chain","gear","belt_chain"] as const,"chain"),
    exhaustCrossover: coerceOption(config.exhaustCrossover,["none","h","x"] as const,"none"),
    catalyst: coerceOption(config.catalyst,["stock","high_flow","none"] as const,"stock"),
    intakePipeM: Number.isFinite(config.intakePipeM)?clamp(config.intakePipeM!,.1,2):undefined,
    intakeBoreMm: Number.isFinite(config.intakeBoreMm)?clamp(config.intakeBoreMm!,30,120):undefined,
    intakePlenumL: Number.isFinite(config.intakePlenumL)?clamp(config.intakePlenumL!,.3,config.applicationType!=='car'?40:8):undefined,
    silencerCount: Number.isFinite(config.silencerCount)?Math.round(clamp(config.silencerCount!,0,2)):undefined,
    silencerVolumeL: Number.isFinite(config.silencerVolumeL)?clamp(config.silencerVolumeL!,1,25):undefined,
    intakeCamAdvanceDeg: Number.isFinite(config.intakeCamAdvanceDeg)?clamp(config.intakeCamAdvanceDeg!,0,40):undefined,
    acousticVtcMode: coerceOption(config.acousticVtcMode,["off","on","auto"] as const,"off"),
    valveEvents: config.valveEvents && Object.values(config.valveEvents).length===6 && Object.values(config.valveEvents).every(Number.isFinite)?config.valveEvents:undefined,
    camOverlapDeg: Number.isFinite(config.camOverlapDeg)?clamp(config.camOverlapDeg!,0,100):undefined,
    flywheelInertiaKgM2: Number.isFinite(config.flywheelInertiaKgM2)?clamp(config.flywheelInertiaKgM2!,.04,diesel?200:config.applicationType==='boat'?20:1):.18,
    exhaustRunnerM: Number.isFinite(config.exhaustRunnerM)?clamp(config.exhaustRunnerM!,.15,1.5):undefined,
    collectorLengthM: Number.isFinite(config.collectorLengthM)?clamp(config.collectorLengthM!,.3,3):undefined,
    tailpipeLengthM: Number.isFinite(config.tailpipeLengthM)?clamp(config.tailpipeLengthM!,.5,5):undefined,
    compressorMap: isTurboId(config.turboPart)?mapFor(config.turboPart):coerceOption(config.compressorMap, ["generic","g25-550","gtx3071r-gen2"] as const, "generic"),
    calibrationId: calibrationById(config.calibrationId)?.id,
    calibrationEnabled: config.calibrationEnabled !== false,
    engineLayout: coerceOption(config.engineLayout, engineLayoutValues, defaultConfig.engineLayout),
    induction: coerceOption(config.induction, inductionValues, defaultConfig.induction),
    valvetrainLayout: coerceOption(config.valvetrainLayout, valvetrainValues, defaultConfig.valvetrainLayout),
    v8Crank: coerceOption(config.v8Crank, v8CrankValues, defaultConfig.v8Crank),
    vvtMode: coerceOption(config.vvtMode, vvtValues, defaultConfig.vvtMode),
    liftSystem: coerceOption(config.liftSystem, liftSystemValues, defaultConfig.liftSystem),
    intakeType: coerceOption(config.intakeType, intakeValues, defaultConfig.intakeType),
    runnerLength: coerceOption(config.runnerLength, runnerLengthValues, defaultConfig.runnerLength),
    injectionType: coerceOption(config.injectionType, injectionValues, defaultConfig.injectionType),
    fuelType: coerceOption(config.fuelType, fuelValues, defaultConfig.fuelType),
    exhaustType: coerceOption(config.exhaustType, exhaustValues, defaultConfig.exhaustType),
    headerType: coerceOption(config.headerType, headerValues, defaultConfig.headerType),
    frictionClass: coerceOption(config.frictionClass, frictionValues, defaultConfig.frictionClass),
    turboCount: config.turboArchitecture==='sequential'||config.turboCount===2?2:1,
    turboSpoolStartRpm: Number.isFinite(config.turboSpoolStartRpm)?clamp(config.turboSpoolStartRpm!,600,10000):undefined,
    turboSpoolFullRpm: Number.isFinite(config.turboSpoolFullRpm)?clamp(config.turboSpoolFullRpm!,800,12000):undefined,
    turboFamily: coerceOption(config.turboFamily, turboFamilyValues, defaultConfig.turboFamily),
    priorHousing: config.priorHousing==='vgt'||config.priorHousing==='twinscroll'?config.priorHousing:undefined,
    turboArchitecture: coerceOption(config.turboArchitecture, turboArchitectureValues, defaultConfig.turboArchitecture),
    turboBearing: coerceOption(config.turboBearing, turboBearingValues, defaultConfig.turboBearing),
    turbineAR: coerceOption(config.turbineAR, turbineArValues, defaultConfig.turbineAR),
    blowerType: coerceOption(config.blowerType, blowerValues, defaultConfig.blowerType),
    chargeReleaseMode: coerceOption(config.chargeReleaseMode, chargeReleaseValues, defaultConfig.chargeReleaseMode),
    firingSoundMode: coerceOption(config.firingSoundMode, firingModeValues, defaultConfig.firingSoundMode),
    intercoolerType: coerceOption(config.intercoolerType, intercoolerValues, defaultConfig.intercoolerType),
    intakeOffsetM: Number.isFinite(config.intakeOffsetM)?clamp(config.intakeOffsetM!,-2.5,2.5):1.4,
    exhaustOffsetM: Number.isFinite(config.exhaustOffsetM)?clamp(config.exhaustOffsetM!,-2.5,2.5):-1.6,
    micPosition: coerceOption(config.micPosition, micValues, defaultConfig.micPosition),
    valvesPerCylinder: [1, 2, 3, 4, 5].includes(config.valvesPerCylinder as number) ? (config.valvesPerCylinder as 1 | 2 | 3 | 4 | 5) : defaultConfig.valvesPerCylinder,
    cinemaMode: typeof config.cinemaMode === "boolean" ? config.cinemaMode : defaultConfig.cinemaMode,
  };
}

function configForPreset(preset:EnginePreset):SimConfig {
  if(preset.group==='wankel'){
    const c=sanitizeConfig({...defaultConfig,...preset.config,gameMeta:{name:preset.name},calibrationEnabled:false});
    let lo=.1,hi=4;
    for(let i=0;i<36;i++){
      const mid=(lo+hi)/2;
      if(solveDynoPoint(c,preset.referenceRpm!,mid).brakeHp<preset.referenceHp!)lo=mid;else hi=mid;
    }
    return {...c,rotaryScale:(lo+hi)/2};
  }
  if(preset.group==='plane'||preset.group==='boat'){
    const c=sanitizeConfig({...defaultConfig,...preset.config,applicationType:preset.group,audioModel:'acoustic',calibrationId:undefined,calibrationEnabled:false,gameMeta:{name:preset.name}});
    // Fixed upstream charge coefficient at the representative rating. Tuneable
    // components still affect power; no runtime torque clamp or name dispatch.
    let lo=preset.group==='boat'?.01:.05,hi=preset.group==='boat'?8:6;
    for(let i=0;i<45;i++){const mid=(lo+hi)/2;if(solveDynoPoint(c,preset.referenceRpm!,mid).brakeHp<preset.referenceHp!)lo=mid;else hi=mid;}
    return preset.group==='boat'?{...c,marinePowerScale:(lo+hi)/2}:{...c,planePowerScale:(lo+hi)/2};
  }
  const profile=preset.group==='factory'?calibrationForPreset(preset.name):undefined;
  const c=sanitizeConfig({...defaultConfig,...preset.config,...profile?.overrides,
    ...(profile?{calibrationId:profile.id,calibrationEnabled:true}:{}), gameMeta:{name:preset.name},applicationType:preset.config.applicationType??'car'});
  return c.applicationType==='car'?{...c,transmission:setup(c)}:c;
}

function sanitizePreset(preset: unknown): EnginePreset | null {
  if (!preset || typeof preset !== "object") return null;
  const candidate = preset as Partial<EnginePreset> & { config?: Partial<SimConfig> };
  if (typeof candidate.name !== "string" || !candidate.name.trim() || !candidate.config) return null;
  return {
    name: candidate.name.trim(),
    group: "saved",
    config: sanitizeConfig(candidate.config),
  };
}

const defaultRuntime: RuntimeState = { rpm: 820, throttle: 0, afr: 13.1, ignitionDeg: 24 };

const UI = {
  select: "rounded-2xl border-slate-700 bg-slate-900 text-slate-100",
  buttonPrimary: "rounded-2xl border border-blue-300/25 bg-blue-400 text-slate-950 hover:bg-blue-300 font-semibold",
  buttonSecondary: "rounded-2xl border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700 font-medium",
  buttonOutline: "rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800 font-medium",
};

const diagnosticMetricMeta: Record<DiagnosticMetricKey, { label: string; color: string; formatter: (v: number) => string }> = {
  vePct: { label: "VE %", color: "#a78bfa", formatter: (v) => `${fmt(v, 0)} %` },
  mapKpa: { label: "MAP kPa", color: "#f59e0b", formatter: (v) => `${fmt(v, 0)} kPa` },
  chargeTempC: { label: "Charge temp", color: "#fb7185", formatter: (v) => `${fmt(v, 1)} °C` },
  airLbMin: { label: "Airflow", color: "#22c55e", formatter: (v) => `${fmt(v, 1)} lb/min` },
  injectorCc: { label: "Injector", color: "#38bdf8", formatter: (v) => `${fmt(v, 0)} cc/min` },
  compressorEffPct: { label: "Compressor eff", color: "#f97316", formatter: (v) => `${fmt(v, 1)} %` },
  densityRatio: { label: "Density ratio", color: "#eab308", formatter: (v) => fmt(v, 2) },
  bmepPsi: { label: "BMEP", color: "#f43f5e", formatter: (v) => `${fmt(v, 0)} psi` },
  targetAfr: { label: "Target AFR", color: "#14b8a6", formatter: (v) => fmt(v, 2) },
  pr: { label: "Pressure ratio", color: "#60a5fa", formatter: (v) => fmt(v, 2) },
  eventHz: { label: "Fire events", color: "#c084fc", formatter: (v) => `${fmt(v, 1)} Hz` },
};

const storageKey = "engine-sim-user-presets";
const engineLayoutValues = ["rotary2","single","i2","flat2","radial5","radial7","radial9","radial14","radial18","rotary9","w12","i3", "i4", "i5", "i6", "v4", "v6", "flat4", "flat6", "v8", "v10", "v12"] as const;
const inductionValues = ["na", "turbo", "supercharger"] as const;
const valvetrainValues = ["ohv", "sohc", "dohc"] as const;
const v8CrankValues = ["crossplane", "flatplane"] as const;
const vvtValues = ["none", "intake", "dual"] as const;
const liftSystemValues = ["none", "mild", "aggressive"] as const;
const intakeValues = ["plenum", "variable", "dualrunner", "itb"] as const;
const runnerLengthValues = ["long", "medium", "short"] as const;
const injectionValues = ["carb", "tbi", "port", "direct", "dual"] as const;
const fuelValues = ["regular", "premium", "e30", "e85", "race"] as const;
const exhaustValues = ["restrictive", "street", "performance", "race"] as const;
const headerValues = ["cast", "shorty", "fourtwoone", "fourone", "equal", "unequal"] as const;
const frictionValues = ["economy", "normal", "performance", "race"] as const;
const turboFamilyValues = ["small", "medium", "large"] as const;
const turboArchitectureValues = ["single", "twinscroll", "sequential", "vgt"] as const;
const turboBearingValues = ["journal", "ball"] as const;
const turbineArValues = ["small", "medium", "large"] as const;
const blowerValues = ["roots", "twinscrew", "centrifugal"] as const;
const chargeReleaseValues = ["none", "recirc", "dump"] as const;
const firingModeValues = ["stock", "even", "crossplane_i4", "bigbang_i4", "cp3_triple", "bigbang_v4", "oddfire_v6", "lopey_v8"] as const;
const intercoolerValues = ["none", "sidemount", "small_fmic", "large_fmic", "water_air"] as const;
const micValues = ["tunnel","garage","open","track","dyno_room", "cockpit", "engine_bay", "intake_side", "rear_exhaust", "runway", "roadside"] as const;

function coerceOption<T extends string>(value: unknown, options: readonly T[], fallback: T) {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}


function atmosphere(altitudeM: number, ambientC: number, humidity: number) {
  const T = ambientC + KELVIN;
  const T0 = 288.15;
  const p0 = 101325;
  const lapse = 0.0065;
  const p = p0 * Math.pow(1 - (lapse * altitudeM) / T0, 5.25588);
  const sat = 610.78 * Math.exp((17.2694 * ambientC) / (ambientC + 237.3));
  const pv = Math.min(p * 0.95, clamp(humidity, 0, 1) * sat);
  const pd = Math.max(1000, p - pv);
  const rho = pd / (287.05 * T) + pv / (461.495 * T);
  return { pressurePa: p, pressurePsi: p * PA_TO_PSI, density: rho, dryAirFraction: (p-pv)/p, tempK: T };
}

function displacementLitres(boreMm: number, strokeMm: number, cylinders: number) {
  const boreM = boreMm / 1000;
  const strokeM = strokeMm / 1000;
  return (Math.PI / 4) * boreM * boreM * strokeM * cylinders * 1000;
}

function squareBias(boreMm: number, strokeMm: number) {
  const ratio = boreMm / Math.max(strokeMm, 1);
  return { oversquare: ratio > 1.06, undersquare: ratio < 0.94, ratio };
}

function valvetrainCeiling(config: SimConfig) {
  if(rotary(config))return config.redline;
  if(config.applicationType==='boat')return config.marineRatedRpm??config.redline;
  if(config.applicationType==='plane')return config.planeRatedRpm??config.redline;
  const shape = squareBias(config.bore, config.stroke);
  const hw = getHardwareState(config, config.liftSwitchRpm + 250);
  const flowBiasRpm = (config.topEndFlowBias - 0.5) * 1700;
  if (config.induction === "na") {
    return 5850 + config.camAggression * 2250 + flowBiasRpm + hw.rpmCeilingAdj + (shape.oversquare ? 380 : 0) - (shape.undersquare ? 200 : 0);
  }
  if (config.induction === "supercharger") {
    return 5550 + config.camAggression * 1850 + flowBiasRpm + hw.rpmCeilingAdj + (config.blowerType === "centrifugal" ? 380 : 0);
  }
  return 5700 + config.camAggression * 2000 + flowBiasRpm + hw.rpmCeilingAdj + (config.turboFamily === "large" ? 320 : config.turboFamily === "small" ? -120 : 0) + (shape.oversquare ? 240 : 0);
}

function estimateVE(config: SimConfig, rpm: number, mapKpa: number, dispL: number) {
  if(rotary(config))return rotaryVE(config,rpm,getHardwareState(config,rpm));
  if(config.engineCycle==='two'){
    const speed=rpm/(config.marineRatedRpm??config.redline);
    return clamp((.69+.12*Math.exp(-(((speed-.78)/.55)**2)))*(1+(config.porting??0)/100*(.29*speed-.14)+.08*(config.exhaustFlow-.5)),.35,1.2);
  }
  const shape = squareBias(config.bore, config.stroke);
  const hw = getHardwareState(config, rpm);
  if(config.applicationType!=='car'){
    const rated=(config.applicationType==='boat'?config.marineRatedRpm:config.planeRatedRpm)??config.redline;
    return clamp((.68+.12*Math.exp(-Math.pow((rpm-rated*.78)/(rated*.55),2)))*(1+config.camAggression*.1+hw.vePeakAdj),.35,1.15);
  }
  const isLargeNa = config.induction === "na" && dispL >= 3.8;

  const peakRpm = ((config.induction === "na"
    ? 3700 + config.camAggression * 1780 + (shape.oversquare ? 340 : 0) - (shape.undersquare ? 280 : 0) - (dispL >= 4 ? 180 : 0)
    : config.turboFamily === "small"
      ? 3300 + config.camAggression * 1000
      : config.turboFamily === "medium"
        ? 4000 + config.camAggression * 1100
        : 5000 + config.camAggression * 900) + hw.peakRpmShift);

  const width = ((config.induction === "na"
    ? 2900 - config.camAggression * 150 + (shape.undersquare ? 240 : 0) + (dispL >= 4 ? 220 : 0)
    : config.turboFamily === "large" ? 2350 : 2050) * hw.veWidthMult);

  let basePeak: number;
  if (config.induction === "na") {
    basePeak = 0.82 + config.compressionRatio * 0.006 + config.camAggression * 0.095 + config.exhaustFlow * 0.055 + (shape.oversquare ? 0.02 : 0) + (dispL >= 4 ? 0.03 : 0) + hw.vePeakAdj + hw.exhaustAdj;
  } else if (config.induction === "supercharger") {
    basePeak = 0.93 + config.compressionRatio * 0.004 + config.camAggression * 0.08 + config.exhaustFlow * 0.05 + hw.vePeakAdj + hw.exhaustAdj;
  } else {
    basePeak = 0.91 + config.compressionRatio * 0.004 + config.exhaustFlow * 0.10 + config.camAggression * 0.08 + (config.turboFamily === "large" ? 0.02 : 0) + hw.vePeakAdj + hw.exhaustAdj;
  }

  // Smoothly saturate port efficiency without flattening the torque peak.
  basePeak = 0.65 + 0.47 * Math.tanh((basePeak - 0.65) / 0.47);
  const rpmShape = Math.exp(-Math.pow((rpm - peakRpm) / Math.max(width, 900), 2));
  const lowFloor = ((config.induction === "na"
    ? clamp(0.69 + (dispL >= 4 ? 0.08 : 0) + (shape.undersquare ? 0.03 : 0), 0.65, 0.85)
    : turboFamilies[config.turboFamily].lowRpmFactor) + hw.lowFloorAdj);
  const effectiveFloor = Math.min(lowFloor, basePeak * 0.88);
  const veBase = effectiveFloor + (basePeak - effectiveFloor) * rpmShape;

  const loadFactor = config.induction === "na"
    ? clamp(0.86 + (mapKpa - 30) / 92, 0.72, isLargeNa ? 1.06 : 1.04)
    : config.induction === "supercharger"
      ? clamp(0.83 + (mapKpa - 50) / 175, 0.73, 1.05)
      : clamp(0.82 + (mapKpa - 60) / 180, 0.72, 1.06);

  const sizeFactor = dispL > 4 ? 1.01 : dispL < 2 ? 1.02 : 1.0;
  return clamp(veBase * loadFactor * sizeFactor, 0.40, 1.16);
}

function estimateFrictionTorque(config: SimConfig, rpm: number, dispL: number, cylinders: number) {
  const hw = getHardwareState(config, rpm);
  return (4 + dispL * 1.8 + cylinders * 0.4 + rpm * 0.0015 + rpm * rpm * 0.0000001) * hw.frictionScale;
}

function mbtTimingAdvance(rpm: number, mapKpa: number) {
  const lowLoad = 34 - smoothStep(rpm, 2600, 7000) * 9;
  const highLoad = 19 - smoothStep(rpm, 2600, 7000) * 9;
  return lerp(lowLoad, highLoad, clamp((mapKpa - 40) / 180, 0, 1));
}

function fuelTargetAfr(induction: InductionType, load: number, fuelType: FuelType) {
  return fuelProperties(fuelType).stoich * lerp(1, induction === 'na' ? 0.88 : 0.80, load);
}

function compressorEfficiency(pr: number, family: TurboFamily) {
  const fam = turboFamilies[family];
  const prCenter = family === "small" ? 1.5 : family === "medium" ? 1.72 : 2.0;
  const prPenalty = Math.pow((pr - prCenter) / 0.42, 2);
  return clamp(fam.effPeak - 0.08 * prPenalty, 0.58, fam.effPeak);
}

function intercoolerEffectiveness(type: IntercoolerType, coreSize: number, vehicleSpeedKph: number) {
  const flowFactor = 0.34 + 0.66 * smoothStep(vehicleSpeedKph, 0, 120);
  const typeBase = type === "none" ? 0 : type === "sidemount" ? 0.53 : type === "small_fmic" ? 0.61 : type === "large_fmic" ? 0.72 : 0.78;
  const speedBias = type === "water_air" ? 0.05 : 0;
  return type === "none" ? 0 : clamp(typeBase + coreSize * 0.18 + flowFactor * 0.10 + speedBias, 0.45, 0.93);
}

function pressureDropAcrossIC(type: IntercoolerType, boostPsi: number, coreSize: number) {
  if (type === "none") return 0;
  const typeScale = type === "sidemount" ? 1.0 : type === "small_fmic" ? 1.08 : type === "large_fmic" ? 1.22 : 0.72;
  return clamp((0.20 + Math.pow(Math.max(boostPsi, 0) / 18, 1.0) * (0.90 - coreSize * 0.45)) * typeScale, 0.10, 2.2);
}

function superchargerPressureRatio(type: BlowerType, driveRatio: number, rpm: number, throttle: number, capPsi: number) {
  const capPR = 1 + capPsi / 14.7;
  const speedShape = type === "centrifugal" ? Math.pow(clamp(rpm / 7000, 0, 1.2), 1.7) : 0.44 + 0.56 * clamp(rpm / 6500, 0, 1.1);
  const pr = 1 + (capPR - 1) * speedShape * Math.pow(throttle, 1.2) * clamp(driveRatio / 2.2, 0.45, 1.5);
  return clamp(pr, 1, capPR);
}

function getHardwareState(config: SimConfig, rpm: number) {
  const liftBlend = config.liftSystem === "none" ? 0 : smoothStep(rpm, config.liftSwitchRpm - 450, config.liftSwitchRpm + 250) * (config.liftSystem === "mild" ? 0.55 : 1.0);

  const hw = {
    vePeakAdj: 0,
    veWidthMult: 1,
    lowFloorAdj: 0,
    peakRpmShift: 0,
    rpmCeilingAdj: 0,
    timingBonus: 0,
    chargeTempRelief: 0,
    spoolStartAdj: 0,
    spoolFullAdj: 0,
    topEndHoldAdj: 0,
    compressorEffAdj: 0,
    frictionScale: 1,
    exhaustAdj: 0,
  };

  if (!rotary(config)) {
    switch (config.valvesPerCylinder) {
      case 2:
        hw.vePeakAdj -= 0.055; hw.lowFloorAdj += 0.09; hw.peakRpmShift -= 380; hw.rpmCeilingAdj -= 650; break;
      case 3:
        hw.vePeakAdj -= 0.02; hw.lowFloorAdj += 0.04; hw.peakRpmShift -= 160; hw.rpmCeilingAdj -= 180; break;
      case 4:
        hw.vePeakAdj += 0.015; hw.rpmCeilingAdj += 120; break;
      case 5:
        hw.vePeakAdj += 0.03; hw.lowFloorAdj -= 0.015; hw.peakRpmShift += 180; hw.rpmCeilingAdj += 260; break;
    }

    switch (config.valvetrainLayout) {
      case "ohv":
        hw.vePeakAdj -= 0.03; hw.peakRpmShift -= 260; hw.rpmCeilingAdj -= 520; hw.frictionScale *= 1.05; break;
      case "sohc":
        hw.peakRpmShift -= 80; hw.rpmCeilingAdj -= 120; break;
      case "dohc":
        hw.vePeakAdj += 0.02; hw.peakRpmShift += 120; hw.rpmCeilingAdj += 260; break;
    }

    switch (config.vvtMode) {
      case "intake":
        hw.lowFloorAdj += 0.035; hw.veWidthMult *= 1.08; hw.timingBonus += 0.7; break;
      case "dual":
        hw.lowFloorAdj += 0.06; hw.veWidthMult *= 1.14; hw.timingBonus += 1.4; hw.peakRpmShift += 70; break;
    }

    if (config.liftSystem !== "none") {
      hw.vePeakAdj += liftBlend * (config.liftSystem === "mild" ? 0.025 : 0.055);
      hw.peakRpmShift += liftBlend * (config.liftSystem === "mild" ? 180 : 360);
      hw.rpmCeilingAdj += liftBlend * (config.liftSystem === "mild" ? 180 : 320);
      hw.lowFloorAdj -= (1 - liftBlend) * (config.liftSystem === "mild" ? 0.008 : 0.018);
    }
  }

  switch (config.intakeType) {
    case "variable":
      hw.lowFloorAdj += 0.04; hw.veWidthMult *= 1.10; break;
    case "dualrunner":
      hw.lowFloorAdj += 0.025; hw.veWidthMult *= 1.07; break;
    case "itb":
      hw.vePeakAdj += 0.03; hw.lowFloorAdj -= 0.015; hw.peakRpmShift += 220; hw.rpmCeilingAdj += 120; break;
  }

  switch (config.runnerLength) {
    case "long":
      hw.lowFloorAdj += 0.04; hw.peakRpmShift -= 220; break;
    case "short":
      hw.lowFloorAdj -= 0.02; hw.vePeakAdj += 0.02; hw.peakRpmShift += 220; break;
  }

  switch (config.injectionType) {
    case "carb":
      hw.lowFloorAdj -= 0.03; hw.timingBonus -= 1.6; hw.chargeTempRelief -= 0.02; break;
    case "tbi":
      hw.lowFloorAdj -= 0.015; hw.timingBonus -= 0.8; break;
    case "direct":
      hw.timingBonus += 1.6; hw.chargeTempRelief += 0.05; break;
    case "dual":
      hw.timingBonus += 2.1; hw.chargeTempRelief += 0.07; hw.vePeakAdj += 0.01; break;
  }

  switch (config.fuelType) {
    case "regular":
      hw.timingBonus -= 2.0; break;
    case "e30":
      hw.timingBonus += 1.1; hw.chargeTempRelief += 0.04; break;
    case "e85":
      hw.timingBonus += 3.0; hw.chargeTempRelief += 0.10; break;
    case "race":
      hw.timingBonus += 4.0; hw.chargeTempRelief += 0.06; hw.vePeakAdj += 0.01; break;
  }

  switch (config.exhaustType) {
    case "restrictive":
      hw.exhaustAdj -= 0.05; hw.topEndHoldAdj -= 0.04; break;
    case "performance":
      hw.exhaustAdj += 0.03; hw.topEndHoldAdj += 0.02; break;
    case "race":
      hw.exhaustAdj += 0.06; hw.topEndHoldAdj += 0.05; break;
  }

  switch (config.headerType) {
    case "shorty":
      break;
    case "fourtwoone":
      hw.veWidthMult *= 1.04; break;
    case "fourone":
      hw.vePeakAdj += 0.02; hw.peakRpmShift += 240; break;
    case "equal":
      hw.vePeakAdj += 0.02; hw.exhaustAdj += 0.01; break;
    case "unequal":
      hw.vePeakAdj -= 0.01; hw.veWidthMult *= 1.02; hw.exhaustAdj -= 0.005; break;
  }

  switch (config.frictionClass) {
    case "economy": hw.frictionScale *= 1.08; break;
    case "performance": hw.frictionScale *= 0.96; break;
    case "race": hw.frictionScale *= 0.92; break;
  }

  if (config.induction === "turbo") {
    switch (config.turboArchitecture) {
      case "twinscroll": hw.spoolStartAdj -= 240; hw.spoolFullAdj -= 330; hw.compressorEffAdj += 0.01; break;
      case "sequential": hw.spoolStartAdj -= 420; hw.spoolFullAdj -= 560; hw.topEndHoldAdj -= 0.02; break;
      case "vgt": hw.spoolStartAdj -= 300; hw.spoolFullAdj -= 420; hw.compressorEffAdj += 0.015; hw.topEndHoldAdj += 0.03; break;
    }
    if (config.turboBearing === "ball") {
      hw.spoolStartAdj -= 180; hw.spoolFullAdj -= 280;
    }
    switch (config.turbineAR) {
      case "small": hw.spoolStartAdj -= 260; hw.spoolFullAdj -= 340; hw.topEndHoldAdj -= 0.05; break;
      case "large": hw.spoolStartAdj += 240; hw.spoolFullAdj += 340; hw.topEndHoldAdj += 0.06; break;
    }
  }

  return hw;
}

function hasSpoolReference(c:SimConfig){
  return c.turboSpoolStartRpm!==undefined && (c.spoolReferenceFamily??c.turboFamily)===c.turboFamily
    && (c.spoolReferenceCount??c.turboCount??1)===(c.turboCount??1);
}

const flowSources:Record<number,string>={
  450:'https://rrrshop.co.uk/products/bosch-453cc-injector-0280155968',
  630:'https://aluperformance.com/product/siemens-deka-630cc-injectors-60lb-h-107961-ev1/',
  875:'https://aluperformance.com/product/siemens-deka-875cc-injectors-80lb-h-107961-ev1/',
  980:'https://www.speedingparts.co.uk/p/fuel-system-an-fittings/fuel-system/injectors/injectors-1588/bosch-injector-980cc.html',
  510:'https://www.vivaperformance.com/bosch-0280158117-fuel-injector-upgrade-s40-v50-c30-c70/',
  1065:'https://injectordynamics.com/injectors/id1050-xds/',
  1335:'https://injectordynamics.com/injectors/id1300-xds/',
  1725:'https://shop.wedontlift.com/products/injector-dynamics-id-1700-x-series'
};
const portParts=[
  [450,'Bosch Green Giant'],[510,'Bosch 0 280 158 117'],
  [630,'Siemens Deka 630'],[875,'Siemens Deka 875'],[980,'Bosch EV14 0 280 158 040'],
  [1065,'ID1050-XDS'],[1335,'ID1300-XDS'],[1725,'ID1700x']] as const;
function portFlow(c:SimConfig){
  return c.applicationType==='car'&&!c.dieselId&&c.injectionType==='port'&&c.portInjectorCc
    ?c.portInjectorCc*Math.sqrt((c.injectorBar??3)/3):undefined;
}
function solvePoint(config: SimConfig, runtime: RuntimeState, chargeScaleOverride?: number, dt = 0): SolvePoint {
  const q=combustionPoint(config,runtime,chargeScaleOverride,dt);
  if(runtime.petrol)return petrolPoint(runtime,q);
  if(config.applicationType!=='boat'||chargeScaleOverride!==undefined)return q;
  const rated=config.marineRatedRpm??config.redline;
  const reference=config.marineRatedHp?torqueFromPowerHp(config.marineRatedHp,rated)
    : Math.max(1,solveDynoPoint(config,rated).torqueLbFt);
  const full=runtime.throttle>=1?q:combustionPoint(config,{...runtime,throttle:1});
  return marinePoint(config,runtime,resolveIdleRpm(config),q,full,reference);
}

function combustionPoint(config: SimConfig, runtime: RuntimeState, chargeScaleOverride?: number, dt = 0): SolvePoint {
  const engine = engineSpec(config), spec=rotary(config);
  if(config.applicationType==='plane' && runtime.aircraft){
    // Use the regular operating point for gas properties, but never impose
    // its idle floor on the shaft or report power from an unlit cylinder.
    const aircraft=runtime.aircraft;
    const {rpm,firing}=aircraft;
    const q=solvePoint(config,{...runtime,aircraft:undefined,rpm,throttle:0},chargeScaleOverride,dt);
    const speed=clamp(rpm/resolveIdleRpm(config),0,1);
    const power=firing*speed;
    return {...q,aircraft,rpm,ignitionCut:!firing,eventHz:rpm*engine.cylinders/120,
      torqueLbFt:q.torqueLbFt*firing,bmepPsi:q.bmepPsi*firing,brakeHp:q.brakeHp*power,
      indicatedHp:q.indicatedHp*power,fuelFlowKgHr:q.fuelFlowKgHr*power,
      mapKpa:lerp(q.ambientKpa,q.mapKpa,speed),boostPsi:q.boostPsi*speed,
      cfm:q.cfm*speed,airLbMin:q.airLbMin*speed,shaftSignal:q.shaftSignal*speed};
  }
  const atm = atmosphere(config.altitude, config.ambientTemp, config.humidity);
  if(config.dieselId)return solveDiesel(config,runtime,atm,dt);
  const dispL = spec ? spec.cc*spec.rotors/1000 : displacementLitres(config.bore, config.stroke, engine.cylinders);
  const dispM3 = dispL / 1000;
  const throttle = clamp(runtime.throttle, 0, 1);
  const rpm = clamp(runtime.rpm, resolveIdleRpm(config), config.redline);
  const hw = getHardwareState(config, rpm);
  const chargeScale = chargeScaleOverride ?? (spec?(config.rotaryScale??1):config.applicationType==='boat'?(config.marinePowerScale??1):config.applicationType==='plane'?(config.planePowerScale??1):chargeCorrection(config,rpm));

  const car = config.applicationType === 'car';
  const previous = car && runtime.charge?.induction === config.induction ? runtime.charge : undefined;
  const thermal=car?runtime.heat:undefined;
  const cold=thermal?clamp((80-thermal.oil)/65,0,1):0;
  const limiterActive=car&&!!previous&&(rpm>=config.redline-32||(previous.limiter===true&&rpm>=config.redline-145));
  const keyedOff=runtime.petrol?.firing===0;
  const ignitionCut=keyedOff||car&&((runtime.shift??0)>0||(limiterActive&&(config.limitMode==='spark'||config.injectionType==='carb')));
  const fuelCut = keyedOff || (limiterActive&&!ignitionCut)||!runtime.petrol && car && config.injectionType !== 'carb' &&
    overrunCut(previous?.fuelCut ?? false, throttle, rpm, resolveIdleRpm(config));
  const cyclesPerSec = rpm / (spec || config.engineCycle==='two' ? 60 : 120);
  const compressors = config.induction!=='turbo'?1:config.turboArchitecture==='sequential'
    ?1+smoothStep(rpm,config.redline*.54,config.redline*.77):config.turboCount??1;
  let rotor:Rotor|undefined;
  let boostLimit:string|undefined;
  let headPsi = 0;
  let boostPsi = 0;
  let pr = 1;
  let compressorEff = 1;
  let preIcTempK = atm.tempK;
  let driveLossHp = 0;
  let shaftSignal = 0;

  if (config.induction === "turbo") {
    const fam = turboFamilies[config.turboFamily];
    const onsetShift = config.boostOnsetBias;
    // Family represents compressor/turbine size, not engine displacement.
    // Scale the 2 L single-turbo reference by exhaust flow per parallel turbo.
    // This is a steady loaded envelope, not a transient shaft-speed simulation.
    // Sequential systems start on one turbine. Blend in the secondary's
    // flow share without moving the primary's spool threshold mid-pull.
    const primaryCount=config.turboArchitecture==='sequential'?1:compressors;
    const flowScale=clamp(Math.pow(2*primaryCount/dispL,.65),.45,1.8);
    // A donor's loaded envelope belongs to its original turbo size and count.
    const sizing=config.turboPart?turboParts[config.turboPart]:fam;
    const reference = hasSpoolReference(config);
    const start = reference ? config.turboSpoolStartRpm : undefined;
    const full = reference ? config.turboSpoolFullRpm : undefined;
    const spoolStart = Math.max(600, (start??sizing.spoolStart*flowScale)+hw.spoolStartAdj*flowScale+onsetShift);
    const spoolFull = Math.max(spoolStart + 200, (full??sizing.spoolFull*flowScale)+hw.spoolFullAdj*flowScale+onsetShift);
    const spool = smoothStep(rpm, spoolStart, spoolFull);

    const holdBias = config.boostTaperBias * 0.45;
    const topEndHold = 1 + smoothStep(rpm, spoolFull, config.redline - 200) * ((fam.topEndHold + holdBias + hw.topEndHoldAdj) - 1);
    const hold = Math.max(.78,topEndHold);
    let loaded = boostRequest(config)*spool*hold;
    if(car){
      const baseVE = estimateVE(config,rpm,atm.pressurePa/1000,dispL)*chargeScale;
      const flow = dispM3*cyclesPerSec*baseVE*atm.pressurePa/(R_AIR*atm.tempK)*atm.dryAirFraction;
      const matched = matchedBoost(config,atm.pressurePsi,
        correctedFlow(flow*KG_S_TO_LB_MIN/compressors,atm.tempK,atm.pressurePa),spool,hold);
      loaded = matched.psi;
      boostLimit = matched.limit;
    }
    const target = loaded * Math.pow(throttle,1.4);
    if(car){
      rotor=rotorStep(config,previous?.rotor,target,atm.pressurePsi,atm.tempK,throttle,dispL,
        rpm,thermal?.exhaust??550,!fuelCut&&!ignitionCut,previous?dt:0);
    }
    headPsi = rotor?.headPsi ?? target;
    boostPsi = previous && rotor ? Math.min(target,rotor.pipePsi) : target;
    pr = (atm.pressurePsi + boostPsi) / atm.pressurePsi;
    compressorEff = clamp(compressorEfficiency(pr, config.turboFamily) + hw.compressorEffAdj, 0.4, 0.9);
    preIcTempK = atm.tempK * (1 + (Math.pow(pr, (GAMMA_AIR - 1) / GAMMA_AIR) - 1) / compressorEff);
    shaftSignal = rotor?clamp(rotor.rpm/165000,0,1):spool;
  }

  if (config.induction === "supercharger") {
    pr = superchargerPressureRatio(config.blowerType, config.superchargerDriveRatio, rpm, throttle, config.scBoostCap);
    boostPsi = Math.max(0, (pr - 1) * atm.pressurePsi);
    compressorEff = blowerTypes[config.blowerType].eff;
    preIcTempK = atm.tempK * (1 + (Math.pow(pr, (GAMMA_AIR - 1) / GAMMA_AIR) - 1) / compressorEff);
    shaftSignal = clamp((rpm / config.redline) * config.superchargerDriveRatio * 0.6, 0, 1.4);
  }

  // Fast-idle air bypass opens on first fire without moving the driver's pedal.
  const bypass=runtime.petrol?.state==='catching'&&!runtime.petrol.relight
    ? (.15+.08*cold)*Math.exp(-runtime.petrol.time/.38) : 0;
  const vacuumMapKpa = lerp(26, atm.pressurePa / 1000 - 2, Math.pow(Math.max(throttle,bypass), 0.60));
  const boostedMapKpa = (atm.pressurePsi + boostPsi) / PA_TO_PSI / 1000;
  const mapKpaRaw = config.induction === "na" ? vacuumMapKpa : lerp(vacuumMapKpa, boostedMapKpa, Math.pow(throttle, 0.76));

  const icEff = intercoolerEffectiveness(config.intercoolerType, config.icCoreSize, car&&runtime.road?runtime.road.speed*3.6:config.vehicleSpeedKph);
  const icDropPsi = pressureDropAcrossIC(config.intercoolerType, boostPsi, config.icCoreSize) * smoothStep(boostPsi, 0, 1) * throttle * throttle;
  const targetMap = Math.max(25, mapKpaRaw - (config.induction === 'na' ? 0 : icDropPsi * 6.894757));
  const valveLimit = valvetrainCeiling(config);
  const topEndBias = config.topEndFlowBias - 0.5;
  const flowFalloff = 1 - smoothStep(rpm, valveLimit, valveLimit + 1800) * (0.45 - topEndBias * 0.12);
  const plenumL = config.intakePlenumL ?? dispL * .8;
  const mapKpa = previous ? advanceManifoldKpa(previous.manifoldKpa, targetMap, dt,
    plenumL, spec?2*dispL:dispL, rpm, estimateVE(config,rpm,previous.manifoldKpa,dispL) * flowFalloff * chargeScale) : targetMap;
  const ve = estimateVE(config,rpm,mapKpa,dispL) * flowFalloff * chargeScale;
  const genericEfficiency=compressorEff;
  let compressorMapStatus:SolvePoint['compressorMapStatus']='generic';
  let chargeTempK=config.induction==='na'?atm.tempK:atm.tempK+(preIcTempK-atm.tempK)*(1-icEff);
  if(config.induction==='turbo' && config.compressorMap && config.compressorMap!=='generic') {
    compressorMapStatus=pr<1.5?'low-pr':'outside-sampled-region';
    for(let iteration=0;iteration<16;iteration++) {
      const estimateKgS=dispM3*cyclesPerSec*ve*(mapKpa*1000)/(R_AIR*chargeTempK)*atm.dryAirFraction;
      const flow=correctedFlow(estimateKgS*KG_S_TO_LB_MIN/compressors,atm.tempK,atm.pressurePa);
      const eff=mapEfficiency(config.compressorMap,flow,pr);
      compressorEff=eff??genericEfficiency;
      compressorMapStatus=eff!==null?'sampled':pr<1.5?'low-pr':'outside-sampled-region';
      preIcTempK=atm.tempK*(1+(Math.pow(pr,(GAMMA_AIR-1)/GAMMA_AIR)-1)/compressorEff);
      const nextTemp=atm.tempK+(preIcTempK-atm.tempK)*(1-icEff);
      chargeTempK=(chargeTempK+nextTemp)/2;
    }
    // A map boundary can make the iteration alternate between sampled and
    // generic efficiency. Never report an unconverged operating point as sampled.
    const finalFlow=correctedFlow(dispM3*cyclesPerSec*ve*(mapKpa*1000)/(R_AIR*chargeTempK)*atm.dryAirFraction*KG_S_TO_LB_MIN/compressors,atm.tempK,atm.pressurePa);
    const finalEfficiency=mapEfficiency(config.compressorMap,finalFlow,pr);
    if(compressorMapStatus==='sampled'&&(finalEfficiency===null||Math.abs(finalEfficiency-compressorEff)>.0005)){
      compressorEff=genericEfficiency;compressorMapStatus='outside-sampled-region';
      preIcTempK=atm.tempK*(1+(Math.pow(pr,(GAMMA_AIR-1)/GAMMA_AIR)-1)/compressorEff);
      chargeTempK=atm.tempK+(preIcTempK-atm.tempK)*(1-icEff);
    }
  }

  if(thermal)chargeTempK+=Math.max(0,thermal.intake-config.ambientTemp);
  const intakeVolumeM3S = dispM3 * cyclesPerSec * ve;
  const airMassKgS = intakeVolumeM3S * (mapKpa * 1000) / (R_AIR * chargeTempK) * atm.dryAirFraction;
  const airLbMin = airMassKgS * KG_S_TO_LB_MIN;
  if(rotor)rotor={...rotor,massFlow:airMassKgS/compressors,efficiency:compressorEff};
  const load = clamp(mapKpa / (atm.pressurePa / 1000), 0, 1);
  const fuel = fuelProperties(config.fuelType);
  const targetAfr = fuelTargetAfr(config.induction, load, config.fuelType);
  // Runtime AFR uses the familiar gasoline scale; lambda transfers across fuel blends.
  const commandedLambda=Math.max(.35,runtime.afr/14.7)/(1+.11*cold);
  const demandKgS=fuelCut?0:airMassKgS/(commandedLambda*fuel.stoich);
  const injectors=spec?injectorCount(config):engine.cylinders;
  // Size against unconstrained demand. A manually fitted set can run out
  // of flow at 85% duty, even if low-speed operation is unaffected.
  const fitted=spec?config.rotaryInjectorCc:portFlow(config);
  const capacityKgS=injectors && fitted
    ? fitted * injectors * .85 * fuel.densityKgL / 60000 : Infinity;
  const fuelMassKgS=Math.min(capacityKgS,demandKgS);
  const delivery=car&&previous?portFuel(config,previous.film,fuelMassKgS,cold,dt):{supply:fuelMassKgS,film:0};
  const supplied=fuelCut?0:delivery.supply;
  const lambda=supplied>0&&(previous||fuelMassKgS<demandKgS)?clamp(airMassKgS/(supplied*fuel.stoich),.35,2):commandedLambda;
  const actualAfr=lambda*fuel.stoich;
  const combustibleFuelKgS = Math.min(supplied, airMassKgS / fuel.stoich);
  const mbt = mbtTimingAdvance(rpm, mapKpa);
  const timingRetard = mbt - (runtime.ignitionDeg + hw.timingBonus);
  const timingEff = ignitionEfficiency(runtime.ignitionDeg + hw.timingBonus, mbt);
  const afrEff = mixtureEfficiency(lambda, targetAfr / fuel.stoich);
  const chargeTempPenalty = clamp(1 - Math.max(0, chargeTempK - 323) * (0.0013 - hw.chargeTempRelief * 0.0005), 0.75, 1.0);
  // Semi-empirical indicated efficiency: compression changes cycle efficiency,
  // while airflow/VE supplies the speed and hardware effects. No torque floor.
  const cycleEfficiency = (1 - Math.pow(config.compressionRatio, -0.30)) / (1 - Math.pow(10, -0.30));
  const indicatedEfficiency = (spec ? .82 : 1)*clamp(0.34 * cycleEfficiency, 0.26, 0.42) * timingEff * afrEff * chargeTempPenalty;
  const indicatedWatts = (ignitionCut?0:1) * combustibleFuelKgS * fuel.lowerHeatingValue * indicatedEfficiency * (config.engineLayout==='rotary9'&&config.rotaryBlip?0:1);
  const indicatedHp = indicatedWatts / WATTS_PER_HP;
  const frictionTorqueLbFt = (spec?dispL*(5+rpm*.0018)*hw.frictionScale:estimateFrictionTorque(config, rpm, dispL, engine.cylinders))*(1+.48*cold);
  const pumpingTorqueLbFt = Math.max(0, atm.pressurePa - mapKpa * 1000) * dispM3 / ((spec||config.engineCycle==='two'?2:4) * Math.PI * NM_PER_LBFT);
  // Compressor drive power comes from air mass and enthalpy rise, not boost alone.
  if (config.induction === 'supercharger') {
    driveLossHp = airMassKgS * 1005 * Math.max(0, preIcTempK - atm.tempK) / (0.9 * WATTS_PER_HP);
  }
  const finalTorqueLbFt = torqueFromPowerHp(indicatedHp - driveLossHp, rpm) - frictionTorqueLbFt - pumpingTorqueLbFt;
  const brakeHp = powerHpFromTorque(finalTorqueLbFt, rpm);
  const bmepPsi = bmepPsiFromTorque(finalTorqueLbFt, dispL)/(spec||config.engineCycle==='two'?2:1);
  const injectorCc = injectors ? injectorCcFromFuel(demandKgS, fuel.densityKgL, injectors) : 0;
  const fuelFlowKgHr = fuelMassKgS * 3600;
  const brakeThermalEfficiency = Math.max(0, brakeHp * WATTS_PER_HP) / Math.max(1, supplied * fuel.lowerHeatingValue);
  const densityRatio = (mapKpa * 1000 / chargeTempK) / (atm.pressurePa / atm.tempK);
  const cfm = airMassKgS / 1.225 * 60 / 0.028316846592; // standard dry-air volume
  const eventHz = (rpm / 60) * engine.firingFactor * (config.applicationType==='boat'&&config.engineCycle==='two'?2:1);
  boostPsi = Math.max(0, (mapKpa * 1000 - atm.pressurePa) / PA_PER_PSI);

  return {
    road:car?runtime.road:undefined,ambientKpa:atm.pressurePa/1000,rotor,thermal,cold,limiterActive,ignitionCut,fuelFilm:delivery.film,
    residualFlow:Math.max(0,delivery.supply-(ignitionCut||fuelCut?0:fuelMassKgS)),
    headPsi, boostLimit, fuelCut, timingRetard, burnEfficiency: timingEff * afrEff * chargeTempPenalty,
    chargeCorrection:chargeScale, correctedAirLbMin:correctedFlow(airLbMin/compressors,atm.tempK,atm.pressurePa), compressorMapStatus,
    indicatedHp, frictionTorqueLbFt, pumpingTorqueLbFt, driveLossHp, fuelFlowKgHr, brakeThermalEfficiency, lambda, actualAfr, ignitionDeg: runtime.ignitionDeg,
    rpm,
    dispL,
    mapKpa,
    boostPsi,
    pr,
    compressorEff,
    chargeTempC: chargeTempK - KELVIN,
    densityRatio,
    ve,
    airLbMin,
    cfm,
    brakeHp,
    torqueLbFt: finalTorqueLbFt,
    bmepPsi,
    injectorCc,
    targetAfr,
    shaftSignal,
    valveLimit,
    eventHz,
  };
}

function solveDynoPoint(config: SimConfig, rpm: number, chargeScaleOverride?: number): SolvePoint {
  if(config.dieselId)return combustionPoint(config,{...defaultRuntime,rpm,throttle:1,held:true});
  const probe = combustionPoint(config, {rpm, throttle:1, afr:12.9, ignitionDeg:24},chargeScaleOverride);
  const fuel = fuelProperties(config.fuelType);
  const hw = getHardwareState(config,rpm);
  return combustionPoint(config, {rpm, throttle:1, afr:probe.targetAfr / fuel.stoich * 14.7,
    ignitionDeg:mbtTimingAdvance(rpm,probe.mapKpa)-hw.timingBonus},chargeScaleOverride);
}

function buildDynoSweep(config: SimConfig) {
  const rows: SweepRow[] = [];
  const start = config.dieselId||config.applicationType!=='car'?resolveIdleRpm(config):Math.max(1200, resolveIdleRpm(config));
  for (let rpm = start; rpm < config.redline; rpm += config.dieselId||config.applicationType!=='car'?25:100) rows.push(solveDynoPoint(config,rpm));
  rows.push(solveDynoPoint(config,config.redline));
  if(config.dieselId){
    const d=dieselSpeeds(config);
    for(const rpm of [d.peakRpm,d.rated])if(!rows.some(row=>row.rpm===rpm))rows.push(solveDynoPoint(config,rpm));
  }
  if(config.applicationType==='plane'&&config.planeRatedRpm&&!rows.some(row=>row.rpm===config.planeRatedRpm))rows.push(solveDynoPoint(config,config.planeRatedRpm));
  const profile=config.calibrationEnabled===false?undefined:calibrationById(config.calibrationId);
  for(const point of profile?.points??[])if(point.rpm>=start && point.rpm<=config.redline && !rows.some(row=>row.rpm===point.rpm))rows.push(solveDynoPoint(config,point.rpm));
  return rows.sort((a,b)=>a.rpm-b.rpm);
}

function stepRuntime(config: SimConfig, runtime: RuntimeState, targetThrottle: number, dt: number): RuntimeState {
  if(config.applicationType==='boat'){
    return stepMarine(config,runtime,targetThrottle,dt,resolveIdleRpm(config),solvePoint(config,runtime));
  }
  if(config.applicationType==='plane' && runtime.aircraft){
    if(runtime.aircraft.state==='stopped')return runtime;
    const aircraft=Object.assign(new EngineStartCycle(config),runtime.aircraft,{config});
    aircraft.step(dt,resolveIdleRpm(config));
    return {...runtime,rpm:aircraft.rpm,throttle:0,aircraft:aircraft.state==='running'?undefined:aircraft};
  }
  // Give the driver control as soon as the starter has dropped out and
  // the engine can sustain itself, even if idle has not yet settled.
  if(runtime.petrol?.state==='settling'&&targetThrottle>.02)runtime={...runtime,petrol:undefined};
  if(runtime.road&&!runtime.petrol&&runtime.road.automatic){
    const road=schedule(runtime.road,runtime.rpm,resolveIdleRpm(config),config.redline,targetThrottle,dt,
      config.dieselId?Math.min(config.redline,dieselSpeeds(config).rated*1.04):config.redline);
    runtime={...runtime,road,shift:Math.max(runtime.shift??0,shiftCutTime(road))};
  }
  const test=runtime.loadTest;
  const demand=runtime.petrol?0:test===undefined?targetThrottle:brakeDemand(test);
  // The heavy equipment governor brings fuel in progressively on tip-in.
  const tipIn=config.dieselId && diesels[config.dieselId].heavy && !runtime.held && demand>runtime.throttle;
  const throttle=tipIn?demand+(runtime.throttle-demand)*Math.exp(-dt/.32):
    throttleAfterStep(runtime.throttle,demand,dt);
  // Seed from the state before pedal movement, including a preset change at speed.
  let charge = runtime.charge;
  if (config.applicationType === 'car' && charge?.induction !== config.induction) {
    const initial = solvePoint(config, runtime);
    charge = {rotor:initial.rotor,manifoldKpa:initial.mapKpa, headPsi:initial.headPsi, fuelCut:initial.fuelCut, induction:config.induction};
  }
  const point = solvePoint(config,{...runtime,throttle,charge},undefined,dt);
  charge = config.applicationType === 'car'
    ? {rotor:point.rotor,film:point.fuelFilm,limiter:point.limiterActive,manifoldKpa:point.mapKpa, headPsi:point.headPsi, fuelCut:point.fuelCut, induction:config.induction}
    : undefined;
  if(runtime.petrol)return stepPetrol(config,{...runtime,charge},point,resolveIdleRpm(config),engineSpec(config).firingFactor,dt);
  const starting=config.dieselId && runtime.dieselStart!==undefined && !runtime.held && !runtime.road;
  // The smallest test stands have proportionally smaller bearings.
  const standScale=config.dieselId?Math.min(1,point.dispL):1;
  const brakeTorque = starting?0:config.dynoBrakeLoad + runtime.rpm * 0.00145*standScale;
  const shaftInertia=(config.flywheelInertiaKgM2??.18)+point.dispL*.07;
  const inertiaKgM2=shaftInertia+(starting?0:config.dynoRollerInertia*.018);
  let netTorque = point.torqueLbFt-brakeTorque;
  let reflectedInertia=0;
  if(config.applicationType==='plane'){
    // The light bench alone lets a big aero engine run to the limiter at
    // closed throttle. Balance residual idle torque, then load the shaft
    // along a fixed-pitch curve matched at the installed rated speed.
    const idle=resolveIdleRpm(config);
    const closed=throttle===0?point.torqueLbFt:solvePoint(config,{...runtime,throttle:0}).torqueLbFt;
    const floor=Math.max(0,closed);
    const coupled=config.propellerEnabled!==false;
    const top=config.planeRatedRpm??config.redline;
    const full=coupled?solvePoint(config,{...runtime,rpm:top,throttle:1}).torqueLbFt:0;
    const fraction=clamp((runtime.rpm**2-idle**2)/Math.max(1,top**2-idle**2),0,1.2);
    const resistance=Math.max(0,full-floor)*fraction;
    netTorque-=floor+resistance;
    if(coupled)reflectedInertia=.035*(config.propellerDiameterM??2)**5*(config.propellerRatio??1)**2;
  }
  const shift= Math.max(0,(runtime.shift??0)-dt);
  const ratio=shift>0?Math.pow(.75,dt/.16):1;
  const vehicle=config.applicationType==='car' && runtime.road
    ? stepRoad(runtime.road,runtime.rpm,point.torqueLbFt*NM_PER_LBFT,shaftInertia,
        resolveIdleRpm(config)+point.cold*(config.dieselId?90:330),(runtime.shift??0)>0,dt,throttle) : undefined;
  const rpm = vehicle?.rpm ?? (runtime.rpm + angularAccelerationRpmS(netTorque,inertiaKgM2+reflectedInertia)*dt)*ratio;
  const heat=config.applicationType==='car'?advanceHeat(runtime.heat??startingHeat(config.ambientTemp),
    config.ambientTemp,point.diesel?.load??point.densityRatio*.8,vehicle?vehicle.road.speed*3.6:config.vehicleSpeedKph,!point.fuelCut&&!point.ignitionCut,point.timingRetard,dt):undefined;
  const fastIdle=resolveIdleRpm(config)+Math.round(point.cold*(config.dieselId?90:330));
  if(starting){
    const elapsed=runtime.dieselStart!+dt;
    // A geared starter droops on compression. After first fire the same
    // torque and flywheel integrator as free revs carries the engine to idle.
    const motor=config.stroke>=150?155:config.stroke>=105?190:235;
    const cranked=motor*(1-Math.exp(-elapsed/.107))*(1-.105*Math.sin(elapsed*motor*Math.PI*engineLayouts[config.engineLayout].cylinders/60));
    const speed=point.diesel!.cranking?cranked:Math.max(rpm,motor*.82);
    // The governor may catch a heavy custom assembly without an overshoot.
    const caught=speed>=fastIdle*1.13 || (elapsed>4 && speed>=fastIdle*.985);
    return {...runtime,charge,heat,shift:0,throttle:0,rpm:speed,dieselStart:caught?undefined:elapsed};
  }
  // Idle regulation and rev limiting are explicit boundary models.
  return {...runtime, dieselStart:undefined, loadTest:test!==undefined&&test+dt<brakeTestSeconds?test+dt:undefined,
    road:vehicle?.road, throttle, charge, heat, shift, rpm:runtime.held?runtime.rpm:clamp(rpm,fastIdle,config.redline-25)};
}

// The plotted sweep is steady-state. The engine and its air path run on
// independently after release, without changing the graph or parked road car.
function releaseDyno(c:SimConfig, rpm:number):RuntimeState {
  const q=solveDynoPoint(c,rpm);
  return {...defaultRuntime,rpm:q.rpm,throttle:c.dieselId?0:1,ignitionDeg:q.ignitionDeg,
    charge:{rotor:q.rotor,headPsi:q.headPsi,manifoldKpa:q.mapKpa,
      induction:c.induction,fuelCut:false}};
}

function stepRundown(c:SimConfig, prev:RuntimeState, dt:number):RuntimeState {
  const idle=resolveIdleRpm(c);
  const next=stepRuntime(c,prev,0,dt);
  // A small residual stand drag finishes the rundown when the idle
  // governor catches or a carburettor continues to supply mixture.
  const span=c.redline-idle;
  const drop=clamp(prev.rpm-next.rpm,span*.063*dt,span*.68*dt);
  return {...next,rpm:Math.max(idle,prev.rpm-drop)};
}

const formatBoost=(psi:number)=>`${fmt(psi,1)} psi · ${fmt(psi/14.5038,2)} bar`;

// Run a short held-RPM pedal step through the same charge path as Drive.
// No audio, drivetrain or running simulation state is changed by this test.
function boostResponse(config:SimConfig, rpm:number) {
  const target=solveDynoPoint(config,rpm);
  if(target.boostPsi<.5)return '—';
  let state:RuntimeState={rpm,held:true,throttle:0,afr:target.targetAfr,ignitionDeg:target.ignitionDeg};
  for(let i=1;i<=360;i++){
    state=stepRuntime(config,state,1,1/120);
    if((state.charge?.manifoldKpa??0)>=target.ambientKpa+target.boostPsi*.9*PA_PER_PSI/1000)
      return fmt(i/120,2)+' s';
  }
  return '>3 s';
}

function BoostComparison({config,peak,sweep}:{config:SimConfig;peak:SolvePoint;sweep:SolvePoint[]}) {
  const {rpm,rows}=useMemo(()=>{
    const journal=config.turboBearing==='journal'?sweep:buildDynoSweep({...config,turboBearing:'journal'});
    const ball=config.turboBearing==='ball'?sweep:buildDynoSweep({...config,turboBearing:'ball'});
    // Hold both shafts at the same engine speed even when the user switches bearings.
    const threshold=.6*Math.max(...journal.map(p=>p.boostPsi));
    const rpm=Math.min(config.redline-200,Math.max(3500,journal.find(p=>p.boostPsi>=threshold)?.rpm??0));
    const rows=(['journal','ball'] as const).map(turboBearing=>{
      const c={...config,turboBearing};
      const points=turboBearing==='journal'?journal:ball;
      const max=Math.max(...points.map(p=>p.boostPsi));
      const onset=max>.5?points.find(p=>p.boostPsi>=.9*max)?.rpm:undefined;
      return {turboBearing,onset,response:boostResponse(c,rpm)};
    });
    return {rpm,rows};
  },[config,sweep]);
  return <div className="boost-comparison">
    <div><span>Peak manifold</span><strong>{formatBoost(peak.boostPsi)}</strong></div>
    <p>At {fmt(peak.rpm)} rpm · {peak.boostLimit?`Limited by ${peak.boostLimit.toLowerCase()}`:config.dieselId?'Loaded estimate':'After intercooler losses'}</p>
    <table aria-label="Loaded turbo response"><thead><tr><th>Bearing</th><th>90% of peak</th><th>Pedal to 90%</th></tr></thead>
      <tbody>{rows.map(({turboBearing,onset,response})=><tr key={turboBearing} data-active={config.turboBearing===turboBearing}>
        <th>{turboBearing==='journal'?'Journal':'Ball'}</th><td>{onset?fmt(onset)+' rpm':'—'}</td><td>{response}</td>
      </tr>)}</tbody>
    </table>
    <p>Full throttle from closed at {fmt(rpm)} rpm. Times use 90% of boost at that speed.</p>
  </div>;
}

const layoutGroups = [
  ['Inline', ['single','i2','i3','i4','i5','i6']],
  ['V', ['v4','v6','v8','v10','v12']],
  ['Flat', ['flat2','flat4','flat6']],
  ['Radial', ['radial5','radial7','radial9','radial14','radial18']],
  ['Other', ['w12','rotary9']],
] as const;
function LayoutPicker({value,change}:{value:EngineLayout;change:(k:EngineLayout)=>void}) {
  return <fieldset className="layout-picker">
    <legend>Engine layout <strong>{engineLayouts[value]?.label}</strong></legend>
    {layoutGroups.map(([group,keys])=><div key={group}><span>{group}</span>
      {keys.filter(k=>dieselLayouts.includes(k)).map(k=><button key={k} type="button"
        title={engineLayouts[k].label} aria-label={engineLayouts[k].label}
        aria-pressed={value===k} onClick={()=>change(k)}>
        {k==='rotary9'?'Rotary 9':k==='w12'?'W12':engineLayouts[k].cylinders}
      </button>)}
    </div>)}
  </fieldset>
}

function LabeledSlider({ label, value, onChange, min, max, step = 1, display }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; display: string }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between text-sm text-slate-300">
        <span>{label}</span>
        <span className="text-slate-400">{display}</span>
      </div>
      <Slider aria-label={label} value={[value]} min={min} max={max} step={step} onValueChange={(vals) => onChange(vals[0] ?? value)} />
    </div>
  );
}

function EngineInfoBar({ config, point }: { config: SimConfig; point: SolvePoint }) {
  const layout=engineSpec(config), spec=rotary(config);
  const disp=point.dispL;
  const items = [
    ["Layout", layout.label],
    [spec?"Rotors":"Cylinders", `${layout.cylinders}`],
    ["Capacity", `${fmt(disp, 1)} L`],
    ["Aspiration", config.induction.toUpperCase()],
    ["Compression", `${fmt(config.compressionRatio, 1)}:1`],
    ...(spec?[["Chamber volume",spec.cc+" cc"],["Rotor speed",fmt(point.rpm/3)+" rpm"]]:
      [[config.engineCycle==='two'?'Gas exchange':'Valvetrain',config.engineCycle==='two'?'Piston ports':config.sleeveValves?'Sleeves':config.valvetrainLayout.toUpperCase()],["Bore × stroke",fmt(config.bore)+" × "+fmt(config.stroke)+" mm"]]),
    ["Engine rpm", `${fmt(point.rpm, 0)} rpm`],
  ] as const;

  return (
    <div className="spec-grid">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-slate-700/70 bg-slate-900/70 p-3">
          <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">{value}</div>
        </div>
      ))}
    </div>
  );
}


function getFiringModeOptions(layout: EngineLayout) {
  switch (layout) {
    case "i3":
      return [
        { value: "stock", label: "Stock triple" },
        { value: "even", label: "Even 120°" },
        { value: "cp3_triple", label: "CP3-style uneven" },
      ] as const;
    case "i4":
      return [
        { value: "stock", label: "Stock i4" },
        { value: "even", label: "Even 180°" },
        { value: "crossplane_i4", label: "Crossplane i4" },
        { value: "bigbang_i4", label: "Big bang i4" },
      ] as const;
    case "v4":
      return [
        { value: "stock", label: "Stock V4" },
        { value: "even", label: "Even V4" },
        { value: "bigbang_v4", label: "Big bang V4" },
      ] as const;
    case "v6":
      return [
        { value: "stock", label: "Stock V6" },
        { value: "even", label: "Even-fire V6" },
        { value: "oddfire_v6", label: "Odd-fire V6" },
      ] as const;
    case "v8":
      return [
        { value: "stock", label: "Stock V8" },
        { value: "lopey_v8", label: "Lopey V8" },
      ] as const;
    default:
      return [
        { value: "stock", label: "Stock" },
        { value: "even", label: "Even" },
      ] as const;
  }
}

function runRuntimeSelfChecks() {
  const basicChecks = [
    clamp(5, 0, 4) === 4,
    Math.abs(lerp(10, 20, 0.5) - 15) < 1e-9,
    smoothStep(0.5, 0, 1) > 0 && smoothStep(0.5, 0, 1) < 1,
    typeof createProceduralSampleBuffer === "function",
  ];
  return basicChecks.every(Boolean);
}

export default function EngineSimulatorV2() {
  const startInBoats=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('section')==='boats';
  const startInPlanes=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('section')==='planes';
  const section=typeof window!=='undefined' && (new URLSearchParams(window.location.search).get('section') ?? document.documentElement.dataset.section);
  const turboDemo=section==='turbo';
  const transmissionDemo=section==='transmission'||section==='swaps';
  const petrolDemo=section==='petrol-start';
  const boatDemo=section==='marine-start';
  const aircraftDemo=section==='aircraft-start';
  const dieselLab=section==='diesel-lab';
  const dieselDemo=section==='diesel'||dieselLab;
  const auditionRotary=section==='wankel-audio';
  const startInRotaries=section==='wankel'||auditionRotary;
  const [config, commitConfig] = useState<SimConfig>(()=>(turboDemo||transmissionDemo)?configForPreset(presets.find(p=>p.name==='B234R')!):petrolDemo?configForPreset(presets.find(p=>p.name==='426 Hemi')!):boatDemo?configForPreset(boatPresets[0]):aircraftDemo?configForPreset(planePresets.find(p=>p.config.engineLayout==='radial18')!):dieselDemo?configForPreset(dieselPresets.find(p=>p.config.dieselId===(dieselLab?'powerstroke':'c18'))!):startInRotaries?configForPreset(rotaryPresets.find(p=>p.config.rotaryId==='fd')!):startInBoats?configForPreset(boatPresets[0]):startInPlanes?configForPreset(planePresets[0]):defaultConfig);
  const [runtime, setRuntime] = useState<RuntimeState>(()=>petrolDemo?switchPetrol({...defaultRuntime,rpm:0},false):boatDemo?{...defaultRuntime,rpm:0,marine:marineState('stopped')}:aircraftDemo?{...defaultRuntime,rpm:0,aircraft:new EngineStartCycle(config,false)}:dieselDemo||startInRotaries?{...defaultRuntime,rpm:config.idleRpm,throttle:0}:startInBoats?{...defaultRuntime,rpm:boatPresets[0].config.idleRpm!}:startInPlanes?{...defaultRuntime,rpm:planePresets[0].config.idleRpm!}:defaultRuntime);
  const [graphMode, setGraphMode] = useState<GraphMode>((dieselDemo&&!dieselLab)||auditionRotary||boatDemo||petrolDemo||aircraftDemo?"live":"dyno");
  const [graphPage, setGraphPage] = useState<GraphPage>("power");
  const [diagLeftMetric, setDiagLeftMetric] = useState<DiagnosticMetricKey>("vePct");
  const [diagRightMetric, setDiagRightMetric] = useState<DiagnosticMetricKey>("mapKpa");
  const aircraftPhase=runtime.aircraft?.state;
  const aircraftStatus=aircraftPhase==='energizing'?'Winding starter':aircraftPhase==='stopping'?'Ignition off · coasting':aircraftPhase?aircraftPhase[0].toUpperCase()+aircraftPhase.slice(1):'Running';
  const marinePhase=runtime.marine?.state??'running';
  const marineStatus=marinePhase==='coasting'?'Coasting':marinePhase[0].toUpperCase()+marinePhase.slice(1);
  const petrolCar=config.applicationType==='car'&&!config.dieselId;
  const petrolPhase=runtime.petrol?.state??'running';
  const petrolStatus=petrolPhase==='coasting'?'Ignition off · coasting':petrolPhase[0].toUpperCase()+petrolPhase.slice(1);
  const cycling=(petrolPhase!=='running'&&petrolPhase!=='stopped') || (!!aircraftPhase && aircraftPhase!=='stopped') || (marinePhase!=='running'&&marinePhase!=='stopped');
  const boatOff=marinePhase!=='running';
  const [passSerial,setPassSerial]=useState(0);
  const [holdSpeed,setHoldSpeed]=useState(false);
  const [holdRpm,setHoldRpm]=useState(config.applicationType==='boat'?resolveIdleRpm(config):dieselDemo?1500:2500);
  const [running, setRunning] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);

  const [tab,setTab]=useState<ControlTab|null>(section==='layouts'?'engine':turboDemo?'induction':transmissionDemo?'transmission':dieselLab?'engine':startInBoats?'boats':startInPlanes?'planes':null);
  const [inspect,setInspect]=useState(section==='wankel');
  const [baseline,setBaseline]=useState<{config:SimConfig; rows:SweepRow[]; peak:SweepRow}|null>(null);
  const [boostTrace,setBoostTrace]=useState(turboDemo);
  const [pull,setPull]=useState<'preview'|'complete'|'incomplete'>('preview');
  const [cleanConfig,setCleanConfig]=useState(config);
  const dragStart=useRef<SimConfig|null>(null);
  const [previous,setPrevious]=useState<SimConfig|null>(null);
  const [message,setMessage]=useState('');
  const [soundError,setSoundError]=useState('');
  const scrollPositions=useRef<Partial<Record<ControlTab,number>>>({});
  const panelBody=useRef<HTMLDivElement>(null);
  const panel=useRef<HTMLElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const lastTune=useRef<ControlTab>(turboDemo?'induction':transmissionDemo?'transmission':'engine');
  const choosingFromTune=useRef(false);
  const [narrow,setNarrow]=useState(()=>window.innerWidth<1200);
  useEffect(()=>{
    const query=window.matchMedia('(max-width:1199px)');
    const change=()=>setNarrow(query.matches);
    query.addEventListener('change',change);
    return ()=>query.removeEventListener('change',change);
  },[]);
  const [liveTrace, setLiveTrace] = useState<SweepRow[]>([]);
  const [liveThrottleTarget, setLiveThrottleTarget] = useState(defaultRuntime.throttle);
  const [sweepRunning, setSweepRunning] = useState(false);
  const [rundown,setRundown]=useState<RuntimeState|null>(null);
  const sweep = useMemo(() => buildDynoSweep(config), [config]);
  const [sweepCursor, setSweepCursor] = useState(()=>sweep.reduce((a,b)=>b.torqueLbFt>a.torqueLbFt?b:a).rpm);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "downloaded" | "blocked">("idle");
  const [presetSearch,setPresetSearch]=useState('');
  const [category,setCategory]=useState(dieselLab?'diesel':'all');
  const [manufacturer, setManufacturer] = useState("all");
  const [planeSearch,setPlaneSearch]=useState("");
  const [boatSearch,setBoatSearch]=useState("");
  const [savePresetName, setSavePresetName] = useState("");
  const [savedPresets, setSavedPresets] = useState<EnginePreset[]>(()=>{
    try {
      const data=JSON.parse(localStorage.getItem(storageKey)??'[]');
      return Array.isArray(data)?data.map(sanitizePreset).filter((p):p is EnginePreset=>!!p):[];
    } catch {return []}
  });
  const lastLiveTraceSampleRef = useRef(0);
  const liveSimulationTimeRef = useRef(0);

  const livePoint = useMemo(() => solvePoint(config, runtime), [config, runtime]);
  const cursor=clamp(sweepCursor,sweep[0].rpm,config.redline);
  const sweepPoint = useMemo(() => solveDynoPoint(config,cursor),[config,cursor]);
  const displayedPoint = useMemo(() => (graphMode === "dyno" ? sweepPoint : livePoint), [graphMode, sweepPoint, livePoint]);
  const displayedMetrics = { ...displayedPoint, vePct: displayedPoint.ve*100, compressorEffPct: displayedPoint.compressorEff*100 };
  const peakHp = useMemo(() => sweep.reduce((a, b) => (b.brakeHp > a.brakeHp ? b : a), sweep[0]), [sweep]);
  const peakTq = useMemo(() => sweep.reduce((a, b) => (b.torqueLbFt > a.torqueLbFt ? b : a), sweep[0]), [sweep]);
  const peakAirflow = useMemo(()=>sweep.reduce((a,b)=>a.airLbMin>b.airLbMin?a:b,sweep[0]),[sweep]);
  const peakInjector = useMemo(()=>sweep.reduce((a,b)=>a.injectorCc>b.injectorCc?a:b,sweep[0]),[sweep]);
  const fittedFlow=portFlow(config);
  const limitedAt=fittedFlow?sweep.find(p=>p.injectorCc>fittedFlow):undefined;
  const peakBoost = useMemo(() => sweep.reduce((a, b) => (b.boostPsi > a.boostPsi ? b : a), sweep[0]), [sweep]);
  const presetFilter = useMemo(() => presetSearch.trim().toLowerCase(), [presetSearch]);
  const allPresets = useMemo(() => [...presets,...rotaryPresets,...dieselPresets, ...savedPresets], [savedPresets]);
  const filteredPresets = useMemo(() => allPresets.filter((preset) => !presetFilter || `${preset.manufacturer ?? ""} ${preset.name} ${vehicleLabel(preset.name)} ${preset.group} ${preset.config.engineLayout} ${preset.config.induction} ${engineLayouts[preset.config.engineLayout!]?.label??""} ${preset.config.dieselId?diesels[preset.config.dieselId].system:""}`.toLowerCase().replace(/[\s-]/g,'').includes(presetFilter.replace(/[\s-]/g,''))), [allPresets, presetFilter]);
  const matching = useMemo(()=>filteredPresets.filter(p=>['factory','diesel','wankel','tuner'].includes(p.group??'')
    && (category==='all'||p.group===category||category==='tuner'&&tunerNames.test(p.name))),[filteredPresets,category]);
  const manufacturers=useMemo(()=>[...new Set(matching.map(p=>p.manufacturer!))].sort(),[matching]);
  const factoryPresets=matching.filter(p=>manufacturer==='all'||manufacturer===p.manufacturer);
  const visibleManufacturers=manufacturers.filter(name=>manufacturer==='all'||name===manufacturer);
  const activeCalibration=calibrationById(config.calibrationId);
  const activeFit=calibrationFits[config.calibrationId??''];
  const stockCalibration=!config.turboPart&&!fittedFlow&&activeFit?.baselineSignature===calibrationSignature(config);
  const installedTurbo=!config.dieselId&&config.turboPart?turboParts[config.turboPart]:undefined;
  const shaftPeak=installedTurbo?Math.max(...sweep.map(p=>p.rotor?.rpm??0)):0;
  const activeMap=config.compressorMap && config.compressorMap!=='generic'?compressorMaps[config.compressorMap]:undefined;
  const ratedTorque=activeCalibration?.points.find(p=>p.basis==='torque-rating');
  const ratedPower=activeCalibration?.points.find(p=>p.basis==='power-rating');
  const ratedHp=ratedPower?powerHpFromTorque(ratedPower.torqueNm/1.3558179483314004,ratedPower.rpm):0;
  const selectedPreset = allPresets.find(p=>p.name===config.gameMeta?.name);
  const customPresets = useMemo(() => filteredPresets.filter((p) => p.group === "custom"), [filteredPresets]);
  const userPresets = useMemo(() => filteredPresets.filter((p) => p.group === "saved" && p.config.applicationType!=='plane'&&p.config.applicationType!=='boat'), [filteredPresets]);

  const acousticHardware = useMemo(()=>config.dieselId?null:acousticProfileFor({...config,acousticIdleRpm:resolveIdleRpm(config)}),[config]);
  const pulling=graphMode==='dyno' && sweepRunning;
  const returning=graphMode==='dyno' && !pulling ? rundown : null;
  const coasting=!!returning && returning.rpm>resolveIdleRpm(config);
  const animationPoint=pulling?sweepPoint:returning?solvePoint(config,
    coasting?returning:{...defaultRuntime,rpm:resolveIdleRpm(config)}):livePoint;
  const animationThrottle=pulling?1:(returning??runtime).throttle;
  const { ensureAudio, acousticStatus } = useEngineAudio({...config,passSerial,
    referenceSweep:pulling,marineDrive:graphMode==="live",acousticIdleRpm:resolveIdleRpm(config)},
    animationPoint,audioEnabled && running,animationThrottle);

  useEffect(()=>{
    if(graphMode==='live'||sweepRunning)setRundown(null);
  },[graphMode,sweepRunning]);
  useEffect(()=>{
    if(!running || !coasting)return;
    const stand={...config,dynoRollerInertia:0,dynoBrakeLoad:0};
    let last=performance.now(),fraction=0;
    const id=window.setInterval(()=>{
      const now=performance.now();
      fraction+=Math.min(.1,(now-last)/1000)*120;
      last=now;
      const steps=Math.floor(fraction);
      fraction-=steps;
      if(steps)setRundown(prev=>{
        if(!prev)return null;
        let next=prev;
        for(let i=0;i<steps;i++)next=stepRundown(stand,next,1/120);
        return next;
      });
    },1000/60);
    return ()=>window.clearInterval(id);
  },[config,coasting,running]);

  useEffect(() => {
    runRuntimeSelfChecks();
  }, []);

  useEffect(() => {
    if (copyStatus === "idle") return;
    const id = window.setTimeout(() => setCopyStatus("idle"), 2200);
    return () => window.clearTimeout(id);
  }, [copyStatus]);


  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(savedPresets));
    } catch {
      setMessage('Storage unavailable. Export JSON to keep your preset.');
    }
  }, [savedPresets]);

  useEffect(() => {
    if (diagLeftMetric !== diagRightMetric) return;
    const fallback = (Object.keys(diagnosticMetricMeta).find((key) => key !== diagLeftMetric) ?? "mapKpa") as DiagnosticMetricKey;
    setDiagRightMetric(fallback);
  }, [diagLeftMetric, diagRightMetric]);

  useEffect(() => {
    if (!running || (graphMode !== 'live' && !cycling)) return;
    let last = performance.now();
    let accumulator = 0;
    const id = window.setInterval(() => {
      const now = performance.now();
      // Freeze rather than fast-forward a backgrounded tab. Integrate at 120 Hz.
      accumulator += Math.min(0.1,Math.max(0,(now-last)/1000));
      last=now;
      const steps=Math.floor((accumulator+1e-10)/(1/120));
      if (!steps) return;
      accumulator-=steps/120;
      liveSimulationTimeRef.current += steps/120;
      setRuntime(prev=>{
        let next=config.applicationType==='boat'?{...prev,held:holdSpeed}:config.dieselId?{...prev,held:holdSpeed,rpm:holdSpeed?clamp(holdRpm,config.idleRpm,config.redline-25):prev.rpm,
          loadTest:holdSpeed?prev.loadTest:undefined}:prev;
        for(let i=0;i<steps;i++) {
          next=stepRuntime(config,next,liveThrottleTarget,1/120);
          if(holdSpeed)next.rpm=clamp(holdRpm,resolveIdleRpm(config),config.applicationType==='boat'?config.redline:config.redline-25);
        }
        return next;
      });
    },1000/60);
    return ()=>window.clearInterval(id);
  },[config,running,graphMode,liveThrottleTarget,holdSpeed,holdRpm,cycling]);

  useEffect(() => {
    if (graphMode!=='live' || !running) return;
    const elapsed=liveSimulationTimeRef.current;
    if (elapsed-lastLiveTraceSampleRef.current < 1/30) return;
    lastLiveTraceSampleRef.current=elapsed;
    setLiveTrace(prev=>[...prev,{...livePoint,time:elapsed}].slice(-320));
  },[livePoint,graphMode,running]);

  useEffect(() => {
    if(!sweepRunning) return;
    let last=performance.now();
    let speed=sweep[0].rpm;
    const id=window.setInterval(()=>{
      const now=performance.now();
      const dt=Math.min(0.1,Math.max(0,(now-last)/1000));last=now;
      speed=Math.min(config.redline,speed+(config.dieselId?(config.redline-config.idleRpm)/7:config.applicationType!=='car'?config.redline*.12:420)*dt);
      setSweepCursor(speed);
      if(speed>=config.redline) {
        window.clearInterval(id);
        setRundown(releaseDyno(config,speed));
        setSweepRunning(false);setPull("complete");
      }
    },1000/60);
    return ()=>window.clearInterval(id);
  },[sweepRunning,config.redline,config.applicationType,sweep]);

  const graphData = useMemo(() => {
    if (graphMode === "live") return liveTrace;
    if (!sweepRunning) return sweep;
    const partial = sweep.filter((row) => row.rpm <= sweepCursor);
    return [...partial.filter(row=>row.rpm<sweepCursor),sweepPoint];
  }, [graphMode, liveTrace, sweep, sweepRunning, sweepCursor, sweepPoint]);

  const chartData = useMemo(() => graphData.map((row) => ({
    ...row,
    vePct: row.ve * 100,
    compressorEffPct: row.compressorEff * 100,
  })), [graphData]);
  const lastLiveTime = useMemo(() => Number((liveTrace[liveTrace.length - 1]?.time ?? 0).toFixed(2)), [liveTrace]);
  const liveTimeStart = useMemo(() => Math.max(0, lastLiveTime - 5), [lastLiveTime]);

  const applyPreset = (preset: EnginePreset, compare=graphMode==='live') => {
    setRundown(null);
    const nextConfig = configForPreset(preset);
    setHoldRpm(nextConfig.applicationType==='boat'?resolveIdleRpm(nextConfig):nextConfig.dieselId?1500:2500);
    if(!config.dieselId&&!nextConfig.dieselId&&!rotary(config)&&!rotary(nextConfig)&&preset.group!=='saved' && config.applicationType==='car' && nextConfig.applicationType==='car')nextConfig.audioModel=config.audioModel;
    if(compare && nextConfig.applicationType===config.applicationType) {
      nextConfig.micPosition=config.micPosition;
      if(!config.dieselId&&!nextConfig.dieselId&&!rotary(config)&&!rotary(nextConfig)&&preset.group!=='saved')nextConfig.audioModel=config.audioModel;
    }
    commitConfig(nextConfig);
    setCleanConfig(nextConfig);
    setPrevious(null);
    setHoldSpeed(false);
    setPull('preview');
    if(tuning || (choosing && choosingFromTune.current)){
      const nextTab=tuning ? tab : lastTune.current;
      const noCams=rotary(nextConfig)||nextConfig.engineCycle==='two'||nextConfig.sleeveValves;
      setTab((nextTab==='head'&&noCams)||(nextTab==='transmission'&&nextConfig.applicationType!=='car')?'engine':nextTab);
    } else if(tab!=='audio')closePanel();
    setSavePresetName('');
    setMessage('');
    const keepStopped=compare && nextConfig.applicationType==='plane' && aircraftPhase==='stopped';
    const keepBoatOff=compare && nextConfig.applicationType==='boat' && marinePhase==='stopped';
    const keepPetrolOff=compare&&nextConfig.applicationType==='car'&&!nextConfig.dieselId&&petrolPhase==='stopped';
    setRuntime(keepPetrolOff?switchPetrol({...defaultRuntime,rpm:0},false):keepBoatOff?{...defaultRuntime,rpm:0,marine:marineState('stopped',runtime.marine?.neutral)}:keepStopped ? {...defaultRuntime,rpm:0,aircraft:new EngineStartCycle(nextConfig,false)}
      : { ...defaultRuntime, rpm: compare?clamp(runtime.rpm,resolveIdleRpm(nextConfig),nextConfig.applicationType==='boat'?nextConfig.redline:nextConfig.redline-25):resolveIdleRpm(nextConfig), throttle: compare?runtime.throttle:0 });
    if(!compare||keepStopped||keepBoatOff||keepPetrolOff)setLiveThrottleTarget(0);
    lastLiveTraceSampleRef.current = 0; liveSimulationTimeRef.current = 0;
    setGraphMode(compare?"live":"dyno");
    setSweepRunning(false);
    setGraphPage("power");
    setSweepCursor(!nextConfig.dieselId&&nextConfig.applicationType==='car'?Math.max(1200, resolveIdleRpm(nextConfig)):resolveIdleRpm(nextConfig));
    setLiveTrace([]);
  };

  const saveCurrentPreset = () => {
    const baseName = savePresetName.trim() || `${config.dieselId?'Diesel ':''}${engineSpec(config).label} ${config.induction.toUpperCase()}`;
    let uniqueName=baseName;
    for(let i=2;allPresets.some(p=>p.name===uniqueName);i++) uniqueName=baseName+' '+i;
    const nextPreset: EnginePreset = { name: uniqueName, group: "saved", config: { ...sanitizeConfig(config),transmission:config.applicationType==='car'?setup(config):undefined } };
    setSavedPresets((prev) => [...prev.filter((preset) => preset.name !== uniqueName), nextPreset]);
    setSavePresetName(uniqueName);
    setCleanConfig(config);
    setMessage('Saved '+uniqueName);
  };

  const deleteSavedPreset = (name: string) => {
    setSavedPresets((prev) => prev.filter((preset) => preset.name !== name));
  };

  const setConfig = (change:React.SetStateAction<SimConfig>)=>{
    setPrevious(dragStart.current??config);
    commitConfig(prev=>{
      const next=typeof change==='function'?change(prev):change;
      return next.dieselId?sanitizeConfig(next):next;
    });
    if(rundown)setRundown(null);
    if(sweepRunning) setSweepRunning(false);
    setPull('preview');
    setMessage('');
  };
  const updateConfig = <K extends keyof SimConfig>(key: K, value: SimConfig[K]) => setConfig((prev) => ({
    ...prev, [key]: value,
    ...(key==='dieselInjection'?{dieselPilot:undefined}:{}),
    ...(rotary(prev)&&key==='rotorCount'&&Number(value)!==4&&['fourone','fourtwoone'].includes(prev.headerType)?{headerType:'equal' as const}:{}),
    ...(key==='engineCycle'&&value==='two'&&prev.marineFiring==='uneven_twin'?{marineFiring:'even' as const}:{}),
    ...(key==='valvetrainLayout'&&value!=='dohc'&&prev.camDrive==='belt_chain'?{camDrive:'chain' as const}:{}),
  }));
  const updateRuntime = <K extends keyof RuntimeState>(key: K, value: RuntimeState[K]) => {
    if (key === "throttle") {
      setGraphMode("live");
      setSweepRunning(false);
      setLiveThrottleTarget(Number(value));
      return;
    }
    setGraphMode("live");
    setSweepRunning(false);
    setRuntime((prev) => ({ ...prev, [key]: value }));
  };

  const exportPayload = useMemo(() => ({
    name: config.gameMeta?.name ?? `${engineSpec(config).label} ${config.induction}`,
    exportedAt: new Date().toISOString(),
    config:config.applicationType==='car'?{...config,transmission:setup(config)}:config,
  }), [config]);

  const exportConfigFile = () => {
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `engine-sim-${config.engineLayout}-${config.induction}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const fallbackCopyText = (text: string) => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    document.body.removeChild(textarea);
    return copied;
  };

  const copyConfigJson = async () => {
    const text = JSON.stringify({ name: exportPayload.name, config: exportPayload.config }, null, 2);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyStatus("copied");
        return;
      }
    } catch {
      // fall through
    }

    if (fallbackCopyText(text)) {
      setCopyStatus("copied");
      return;
    }

    exportConfigFile();
    setCopyStatus("downloaded");
  };

  const comparisonPresets=useMemo(()=>allPresets.filter(p=>(p.config.applicationType??(p.group==='boat'||p.group==='plane'?p.group:'car'))===config.applicationType),[allPresets,config.applicationType]);
  const compareIndex=comparisonPresets.findIndex(p=>p.name===config.gameMeta?.name);
  const stepEngine=(direction:number)=>applyPreset(comparisonPresets[(Math.max(0,compareIndex)+direction+comparisonPresets.length)%comparisonPresets.length],graphMode==="live");
  const transmission=useMemo(()=>setup(config),[config]);
  // Swapping hardware parks the road model on the bench. Mode changes
  // preserve vehicle speed, gear and engine state, including ignition off.
  const changeTransmission=(next:Transmission)=>{
    setConfig({...config,transmission:next});
    setLiveThrottleTarget(0);
    setRuntime(prev=>({...prev,shift:0,road:undefined,throttle:0}));
  };
  const driveMode=(automatic:boolean)=>{
    setConfig({...config,transmission:{...transmission,automatic}});
    setRuntime(prev=>prev.road?{...prev,road:{...prev.road,automatic}}:prev);
  };
  const resetTemperature=(cold:boolean)=>{
    setGraphMode('live');
    setRunning(true);
    setHoldSpeed(false);
    setSweepRunning(false);
    setLiveThrottleTarget(0);
    setLiveTrace([]);
    if(petrolCar&&runtime.petrol){
      setRuntime(prev=>({...prev,heat:startingHeat(config.ambientTemp,cold)}));
      return;
    }
    setRuntime(prev=>({...defaultRuntime,heat:startingHeat(config.ambientTemp,cold),rpm:resolveIdleRpm(config)+(cold?(config.dieselId?90:330):0),
      road:prev.road?newRoad(prev.road.gear,prev.road):undefined}));
  };
  const selectGear=(gear:number)=>{
    setGraphMode('live');setRunning(true);setHoldSpeed(false);setSweepRunning(false);
    setRuntime(prev=>{
      if(gear<0)return {...prev,road:undefined,shift:0};
      const old=prev.road??newRoad(0,transmission);
      const road=changeGear(old,gear,config.redline);
      if(road===old&&gear!==old.gear)return prev;
      // A paddle or number key while driving overrides automatic selection.
      if((old.gear||gear>1)&&gear&&road!==old)road.automatic=false;
      return {...prev,held:false,loadTest:undefined,road,shift:shiftCutTime(road)};
    });
  };
  const tuneRoad=(key:'massKg'|'finalDrive',value:number)=>{
    if(!runtime.road||(key==='finalDrive'&&coupledRpm({...runtime.road,[key]:value})>config.redline-100))return;
    setConfig({...config,transmission:{...transmission,[key]:value}});
    setRuntime(prev=>prev.road?{...prev,road:{...prev.road,[key]:value}}:prev);
  };
  const setBrake=(value:number)=>{
    setRuntime(prev=>{
      if(!prev.road)return prev;
      const road={...prev.road,brake:value};
      return {...prev,road};
    });
  };
  const listenerLabels={...(config.applicationType==='car'?{tunnel:'Tunnel',garage:'Parking garage',open:'Open air',track:'Trackside pass'}:{}),dyno_room:'Dyno room',cockpit:'Cockpit',engine_bay:'Engine bay',intake_side:'Intake side',rear_exhaust:'Rear exhaust',roadside:'Roadside',runway:'Runway flyby'};
  const setNeutral=(neutral:boolean)=>setRuntime(r=>({...r,marine:{...(r.marine??marineState()),neutral}}));
  const petrolControl=async(start:boolean)=>{
    if(start&&await ensureAudio())setAudioEnabled(true);
    setHoldSpeed(false);setRunning(true);setLiveThrottleTarget(0);
    setSweepRunning(false);setGraphMode('live');
    setRuntime(prev=>switchPetrol(prev,start));
  };
  const boatControl=async(start:boolean)=>{
    if(start&&await ensureAudio())setAudioEnabled(true);
    setHoldSpeed(false);setRunning(true);setLiveThrottleTarget(0);
    setSweepRunning(false);setGraphMode('live');
    setRuntime(prev=>switchMarine(prev,start));
  };
  const aircraftControl=async(start:boolean)=>{
    if(start){
      if(!await ensureAudio())return;
      setAudioEnabled(true);
    }
    setHoldSpeed(false);setRunning(true);setLiveThrottleTarget(0);
    setSweepRunning(false);setGraphMode('live');
    setRuntime(prev=>{
      const aircraft=start && !prev.aircraft ? new EngineStartCycle(config,false) :
        Object.assign(new EngineStartCycle(config),prev.aircraft,{config,rpm:prev.rpm});
      if(start)aircraft.start();else aircraft.stop();
      return {...defaultRuntime,aircraft,rpm:aircraft.rpm};
    });
  };

  const runSweep = async () => {
    if(runtime.aircraft||runtime.marine||runtime.petrol)setRuntime({...defaultRuntime,rpm:resolveIdleRpm(config)});
    window.scrollTo(0,0);
    setRunning(true);
    setInspect(false);
    if(!tuning)closePanel();
    setPull("preview");
    setGraphMode("dyno");
    setGraphPage("power");
    setSweepCursor((config.dieselId||config.applicationType!=='car'?resolveIdleRpm(config):Math.max(1200, resolveIdleRpm(config))));
    setSweepRunning(true);
    if (audioEnabled) await ensureAudio();
  };

  const copyStatusText = copyStatus === "copied" ? "Configuration copied" : copyStatus === "downloaded" ? "Clipboard blocked, JSON downloaded instead" : copyStatus === "blocked" ? "Copy blocked" : "";

  const live=graphMode==='live';
  const diagnostics=graphPage==='diagnostics';
  const compare=!diagnostics&&!live?baseline:null;
  const engineName=config.gameMeta?.name??'Custom engine';
  const layout=engineSpec(config), spec=rotary(config);
  const fitted=silencers(config);
  const exhaustControls=(
    <div className="grid gap-2">
      <div className="text-sm text-slate-300">Exhaust type</div>
      <Select value={config.exhaustType} onValueChange={(v: ExhaustType) => setConfig(current=>({
          ...current, exhaustType:v,
          ...(current.applicationType==='car'?{silencerCount:undefined,silencerVolumeL:undefined}:{})
        }))}>
        <SelectTrigger aria-label="Exhaust type" className={UI.select}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="restrictive">Restrictive stock</SelectItem>
          <SelectItem value="street">Good street</SelectItem>
          <SelectItem value="performance">Performance</SelectItem>
          <SelectItem value="race">Race</SelectItem>
        </SelectContent>
      </Select>
      {config.applicationType==='car'&&<>
        <LabeledSlider label="Silencers" min={0} max={2} value={fitted.count}
          onChange={v=>updateConfig('silencerCount',v)} display={fitted.count===0?'Open pipe':fitted.count+' per outlet'}/>
        {fitted.count>0&&<LabeledSlider label="Silencer chamber volume" min={1} max={25} step={.5} value={fitted.litres}
          onChange={v=>updateConfig('silencerVolumeL',v)} display={fmt(fitted.litres,1)+' L each'}/>}
        <p className="helper">Changing exhaust type fits its standard silencers. Larger chambers soften the rasp and reduce volume.</p>
        {(config.silencerCount!==undefined||config.silencerVolumeL!==undefined)&&
          <button className="justify-self-start text-xs text-sky-200 underline" onClick={()=>setConfig(current=>({
            ...current, silencerCount:undefined, silencerVolumeL:undefined
          }))}>Restore standard silencers</button>}
      </>}
    </div>
  );
  const ported=!!spec||config.engineCycle==='two';
  const diesel=config.dieselId?diesels[config.dieselId]:undefined;
  const comparison=config.applicationType==='car'&&config.induction==='turbo'
    ?<BoostComparison config={config} peak={peakBoost} sweep={sweep}/>:null;
  const mechanicalPump=config.dieselInjection==='mechanical'||config.dieselInjection==='indirect';
  const systemName=diesel && (config.dieselInjection===diesel.injection?diesel.system:dieselSystems[config.dieselInjection!]);
  const layoutPicker=<LayoutPicker value={config.engineLayout} change={v=>updateConfig('engineLayout',v)}/>;
  const turboMode=config.turboArchitecture==='sequential'?'sequential':config.turboCount===2?'parallel':'single';
  const partSelect=<K extends keyof SimConfig>(label:string,key:K,choices:Partial<Record<Extract<SimConfig[K],string>,string>>)=>(
    <div className="grid gap-1">
      <div className="text-sm text-slate-300">{label}</div>
      <Select value={String(config[key])} onValueChange={value=>updateConfig(key,value as SimConfig[K])}>
        <SelectTrigger aria-label={label} className={UI.select}><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(choices).map(([id,text])=>
          <SelectItem value={id} key={id}>{String(text)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  const hasCams=!ported&&!config.sleeveValves;
  const [trace,setTrace]=useState(false);
  const powerColour='#7bbaff', torqueColour='#ffc06e', boostColour='#56dfbb';
  const tuneTabs={engine:'Engine',...(config.applicationType==='car'?{transmission:'Transmission'}:{}),induction:'Boost',...(hasCams?{head:'Head'}:{}),fuel:'Fuel & flow',environment:'Test setup'};
  const libraryTabs={library:'Cars',boats:'Boats',planes:'Planes'};
  const libraryTab=config.applicationType==='boat'?'boats':config.applicationType==='plane'?'planes':'library';
  const choosing=!!tab&&tab in libraryTabs;
  const tuning=!!tab&&tab in tuneTabs;
  React.useEffect(()=>{if(tab==='head'&&!hasCams)setTab('engine')},[tab,hasCams]);
  const subTabs=choosing?libraryTabs:tuning?tuneTabs:null;
  const modal=narrow&&!tuning;
  const panelTitle=choosing?'Choose engine':tuning?'Tune':tab==='audio'?'Sound':tab==='save'?'Save and export':'Engine details';
  const dirty=useMemo(()=>JSON.stringify(config)!==JSON.stringify(cleanConfig),[config,cleanConfig]);
  const displayRpm=(n:number)=>Math.round(n).toLocaleString('en-GB')+' rpm';
  const delta=(v:number,d=1)=>(v>0?'+':'')+fmt(v,d)+' hp';
  const atCursor=compare&&cursor>=compare.rows[0].rpm&&cursor<=compare.config.redline?solveDynoPoint(compare.config,cursor):null;
  const fullChart=useMemo(()=>sweep.map(r=>({...r,vePct:r.ve*100,compressorEffPct:r.compressorEff*100})),[sweep]);
  const channels:Channel[]=diagnostics?[
    {key:diagLeftMetric,colour:diagnosticMetricMeta[diagLeftMetric].color},
    {key:diagRightMetric,colour:diagnosticMetricMeta[diagRightMetric].color,right:true,dashed:true}
  ]:[{key:'brakeHp',colour:powerColour}];
  if(!diagnostics&&!compare)channels.push({key:'torqueLbFt',colour:torqueColour,dashed:true});
  if(!diagnostics&&boostTrace&&config.induction!=='na')channels.push({key:'boostPsi',colour:boostColour,right:true});
  const valveLimit=valvetrainCeiling(config);
  const stopPull=()=>{
    if(sweepRunning){
      setRundown(releaseDyno(config,cursor));
      setSweepRunning(false);setPull('incomplete');
    }
  };
  function closePanel(){
    if(tab){
      setTab(null);
      const target=opener.current;
      requestAnimationFrame(()=>target?.focus({preventScroll:true}));
    }
  }
  function openPanel(next:ControlTab){
    if(next in libraryTabs && !choosing){
      choosingFromTune.current=tuning;
    }
    if(!tab)opener.current=document.activeElement as HTMLElement;
    if(narrow&&(next==='transmission'||tab==='transmission'||!(tuning&&next in tuneTabs)))window.scrollTo(0,0);
    if((next==='head'&&!hasCams)||(next==='transmission'&&config.applicationType!=='car'))next='engine';
    if(next in tuneTabs){lastTune.current=next;setInspect(false);stopPull();setGraphMode('dyno')}

    setTab(next);
  }
  React.useLayoutEffect(()=>{
    if(!tab)return;
    const endDrag=()=>{dragStart.current=null};
    window.addEventListener('pointerup',endDrag);
    window.addEventListener('pointercancel',endDrag);
    const body=panelBody.current!;
    body.scrollTop=scrollPositions.current[tab]??0;
    const focus=body.querySelector<HTMLInputElement>('input[type="text"],input[placeholder]');
    (choosing&&!narrow?focus:panel.current)?.focus({preventScroll:true});
    const key=(e:KeyboardEvent)=>{
      if(modal&&e.key==='Tab'&&panel.current?.contains(e.target as Node)){
        const focusable=Array.from(panel.current.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,summary,a[href],[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
        const first=focusable[0],last=focusable[focusable.length-1];
        if(e.shiftKey&&(e.target===first||e.target===panel.current)){e.preventDefault();last?.focus()}
        else if(!e.shiftKey&&e.target===last){e.preventDefault();first?.focus()}
      }
      if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('[data-state="open"][role="listbox"]'))closePanel();
    };
    window.addEventListener('keydown',key);
    return ()=>{
      window.removeEventListener('keydown',key);
      window.removeEventListener('pointerup',endDrag);
      window.removeEventListener('pointercancel',endDrag);
      endDrag();
    };
  },[tab,narrow]);
  const go=(mode:'dyno'|'live'|'inspect')=>{
    window.scrollTo(0,0);
    closePanel();
    setInspect(mode==='inspect');
    if(mode==='inspect')return;
    if(mode==='live'){stopPull();setTrace(false);setRunning(true)}
    setGraphMode(mode);
  };
  const toggleSound=async()=>{
    if(audioEnabled){setAudioEnabled(false);return}
    try{
      if(await ensureAudio()){setAudioEnabled(true);setSoundError('');return}
    }catch{/* Browser denied playback. */}
    setSoundError('Audio unavailable. Check sound permissions.');
  };
  async function importSetup(file:File){
    try{
      if(file.size>200000)throw new Error();
      const raw=JSON.parse(await file.text());
      const input=raw?.config;
      if(input?.gameMeta&&typeof input.gameMeta.name!=='string')throw new Error();
      if(!input||!engineLayoutValues.includes(input.engineLayout)||!inductionValues.includes(input.induction)
        ||!['bore','stroke','redline','compressionRatio'].every(k=>Number.isFinite(input[k])&&input[k]>0)
        ||input.redline>30000||input.redline<200||input.bore>400||input.stroke>500
        ||Object.entries(defaultConfig).some(([key,value])=>typeof value==='number'&&key in input&&!Number.isFinite(input[key])))throw new Error();
      const preset=sanitizePreset({name:String(raw.name||file.name),config:input});
      if(!preset)throw new Error();
      const candidate=configForPreset(preset);
      const minRpm=!candidate.dieselId&&candidate.applicationType==='car'?Math.max(1200,resolveIdleRpm(candidate)):resolveIdleRpm(candidate);
      if(minRpm>=candidate.redline||!buildDynoSweep(candidate).every(r=>[r.rpm,r.torqueLbFt,r.brakeHp,r.boostPsi].every(Number.isFinite)))throw new Error();
      applyPreset(preset,false);
    }catch{setMessage('Could not load this file. Choose a simulator JSON export.')}
  }
  const diagnosticPicker=(left:boolean)=>{
    const metric=left?diagLeftMetric:diagRightMetric;
    return <select aria-label={left?'Left axis':'Right axis'} style={{color:diagnosticMetricMeta[metric].color}}
      value={metric} onChange={e=>(left?setDiagLeftMetric:setDiagRightMetric)(e.target.value as DiagnosticMetricKey)}>
      {Object.entries(diagnosticMetricMeta).filter(([k])=>k!==(left?diagRightMetric:diagLeftMetric)).map(([k,m])=>
        <option key={k} value={k}>{left?'L':'R'} · {m.label}</option>)}
    </select>
  };
  const load=live?'Live':sweepRunning?'Sweep':'Cursor';
  const status=live?running?'Live trace':'Paused':sweepRunning?'Pull in progress':pull==='complete'?(coasting?'Rundown · '+displayRpm(animationPoint.rpm):'Pull complete'):pull==='incomplete'?'Pull stopped · full curve preview':'Simulated full load';
  const now=displayedPoint;
  const testing=runtime.loadTest!==undefined;
  const cancelTest=()=>setRuntime(r=>({...r,loadTest:undefined}));
  const driveControls=<div className="drive-controls">
    {diesel&&<div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
      <Button className={UI.buttonOutline} disabled={runtime.dieselStart!==undefined} onClick={async()=>{
        if(await ensureAudio())setAudioEnabled(true);
        setGraphMode('live');setSweepRunning(false);setRunning(true);setHoldSpeed(false);
        setLiveThrottleTarget(0);setRuntime(prev=>({...defaultRuntime,heat:prev.heat,rpm:0,dieselStart:0}));
      }}>{runtime.dieselStart===undefined?'Restart diesel':livePoint.diesel?.cranking?'Cranking…':'Catching…'}</Button>
      <Button className={UI.buttonPrimary} onClick={async()=>{
        if(testing){cancelTest();setLiveThrottleTarget(0);return;}
        if(await ensureAudio())setAudioEnabled(true);
        setGraphMode('live');setSweepRunning(false);setRunning(true);setHoldSpeed(true);setHoldRpm(1500);
        setLiveThrottleTarget(0);setRuntime({...defaultRuntime,rpm:1500,held:true,loadTest:0});
      }}>{testing?'Stop load test':'Run 1,500 rpm load test'}</Button>
      </div>
      {layout.cylinders>=6&&<label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={!!config.compressionBrake} onChange={e=>updateConfig('compressionBrake',e.target.checked)}/>
        Compression-release brake
        <span className="ml-auto text-sky-200">{livePoint.diesel?.brakeNm
          ? fmt(livePoint.diesel.brakeNm)+' Nm braking' : config.compressionBrake?'Armed on lift':'Off'}</span>
      </label>}
      <div className="text-xs text-sky-200 tabular-nums">{fmt((livePoint.diesel?.load??0)*100)}% load · {fmt(livePoint.diesel?.mg??0,1)} mg/stroke · {fmt(livePoint.torqueLbFt*NM_PER_LBFT)} Nm</div>
    </div>}
    {petrolCar&&<div className="flex flex-wrap items-center gap-2">
      <Button className={UI.buttonOutline} disabled={(cycling&&petrolPhase!=='coasting')||(petrolPhase==='running'&&!!runtime.road?.speed)}
        onClick={()=>petrolControl(true)}>
        {petrolPhase==='coasting'&&runtime.rpm>=200?'Relight':petrolPhase==='running'?'Restart engine':'Start engine'}
      </Button>
      <Button className={UI.buttonOutline} disabled={petrolPhase==='stopped'||petrolPhase==='coasting'}
        onClick={()=>petrolControl(false)}>Cut ignition</Button>
      <span role="status" className="text-xs text-sky-200">{petrolStatus}</span>
    </div>}
                {config.applicationType==='boat'&&<>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button className={UI.buttonOutline} disabled={marinePhase==='catching'||marinePhase==='cranking'} onClick={()=>boatControl(true)}>
                      {marinePhase==='coasting'&&runtime.rpm>75?'Restart':marinePhase==='running'?'Restart engine':'Start engine'}
                    </Button>
                    <Button className={UI.buttonOutline} disabled={marinePhase==='stopped'||marinePhase==='coasting'} onClick={()=>boatControl(false)}>
                      {config.marineCombustion==='hot_bulb'?'Cut fuel':'Cut ignition'}
                    </Button>
                    <span role="status" className="text-xs text-sky-200">{marineStatus}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {['Neutral','In gear'].map((label,i)=><Button key={label} className={(!!runtime.marine?.neutral===(i===0))?UI.buttonPrimary:UI.buttonOutline}
                      aria-pressed={!!runtime.marine?.neutral===(i===0)} onClick={()=>setNeutral(i===0)}>{label}</Button>)}
                    <span className="text-xs text-slate-300 tabular-nums">Prop torque {fmt((livePoint.marine?.propTorque??0)*NM_PER_LBFT,1)} Nm</span>
                  </div>
                </>}
                {config.applicationType==='plane'&&<div className="flex flex-wrap items-center gap-2">
                  <Button className={UI.buttonOutline} disabled={cycling&&aircraftPhase!=='stopping'} onClick={()=>aircraftControl(true)}>{aircraftPhase==='stopping'&&runtime.rpm>90?'Relight':'Start engine'}</Button>
                  <Button className={UI.buttonOutline} disabled={aircraftPhase==='stopped'||aircraftPhase==='stopping'} onClick={()=>aircraftControl(false)}>Cut ignition</Button>
                  <span className="text-xs text-sky-200" role="status">{aircraftStatus}</span>
                </div>}

                <label className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={boatOff||!!runtime.petrol||!!runtime.aircraft||testing||runtime.dieselStart!==undefined||!!runtime.road} checked={holdSpeed} onChange={e=>{setHoldSpeed(e.target.checked);setGraphMode('live');setSweepRunning(false)}}/>Hold RPM {holdSpeed&&<input disabled={testing} aria-label="Held engine speed" className="w-20 rounded bg-slate-800 px-2" type="number" min={resolveIdleRpm(config)} max={config.applicationType==='boat'?config.redline:config.redline-25} step={25} value={holdRpm} onBlur={()=>setHoldRpm(clamp(holdRpm,resolveIdleRpm(config),config.applicationType==='boat'?config.redline:config.redline-25))} onChange={e=>setHoldRpm(Number(e.target.value))}/>}<span className="ml-auto tabular-nums">{Math.round(runtime.rpm)} rpm</span></label>

                  {config.applicationType==='car' && graphMode==='live' && <div className="text-xs tabular-nums text-sky-200">
                    {fmt(livePoint.mapKpa,1)} kPa absolute · {livePoint.diesel?.cranking||petrolPhase==='cranking'?'Starter engaged':runtime.petrol?.firing===0?'Ignition off':livePoint.limiterActive?'Rev limiter':livePoint.ignitionCut?'Shift cut':livePoint.fuelCut ? 'Overrun fuel cut' : fmt(livePoint.fuelFlowKgHr,1)+' kg/h fuel'}
                  </div>}
    {config.applicationType==='car'&&runtime.road&&<details className="fold"><summary>Vehicle and rolling start</summary>
      <div className="grid gap-3 mt-3">
                      <div className="grid grid-cols-3 gap-2 tabular-nums text-xs text-slate-400">
                        <div>Speed<b className="block text-base text-sky-200">{fmt(runtime.road.speed*2.23694)} mph</b></div>
                        <div>{runtime.road.converter>1?'Converter':'Clutch'}<b className="block text-base text-slate-100">{runtime.road.converter>1?fmt(runtime.road.converter,2)+'×':fmt(runtime.road.engagement*100)+'%'}</b></div>
                        <div>Wheel torque<b className="block text-base text-slate-100">{fmt(runtime.road.wheelTorqueNm)} Nm</b></div>
                      </div>

                      <LabeledSlider label="Vehicle mass" min={500} max={Math.max(3500,2*boxes[transmission.id].mass,transmission.massKg)} step={10} value={runtime.road.massKg} onChange={v=>tuneRoad('massKg',v)} display={fmt(runtime.road.massKg)+' kg'}/>
                      <LabeledSlider label="Final drive" min={2} max={6} step={.001} value={runtime.road.finalDrive} onChange={v=>tuneRoad('finalDrive',v)} display={fmt(runtime.road.finalDrive,3)}/>
                          <Button className={UI.buttonOutline} disabled={!!runtime.petrol||!runtime.road.gear} onClick={()=>setRuntime(prev=>prev.road?{...prev,shift:0,rpm:Math.min(config.redline*.6,3000),road:{...prev.road,brake:0,engagement:1,speed:Math.min(config.redline*.6,3000)*Math.PI/30/wheelRatio(prev.road)}}:prev)}>Rolling start · {fmt(Math.min(config.redline*.6,3000))} rpm</Button>

                      <p className="text-xs text-slate-400">Start in first or use a rolling start. Set the gearbox, final drive and vehicle load in Transmission. Road speed sets intercooler airflow. Selecting the test bench restores Hold RPM and roller load.</p>

      </div></details>}
    {config.applicationType==='car'&&<details className="fold"><summary>Temperature and rev limiter</summary>
      <div className="grid gap-3 mt-3 text-sm">
                    <div className="flex items-center justify-between"><b>Engine temperature</b>
                      <span className="text-xs text-slate-400">{graphMode==='live'?'Live estimates':'Select a starting point'}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button className={UI.buttonOutline} variant="outline" onClick={()=>resetTemperature(true)}>Cold engine</Button>
                      <Button className={UI.buttonOutline} variant="outline" onClick={()=>resetTemperature(false)}>Warm engine</Button>
                    </div>
                    {graphMode==='live'&&livePoint.thermal&&<div className="grid grid-cols-2 gap-2 tabular-nums text-xs">
                      {[['Coolant',livePoint.thermal.water],['Oil',livePoint.thermal.oil],['Cylinder wall',livePoint.thermal.wall],
                        ['Exhaust',livePoint.thermal.exhaust],['Intake',livePoint.thermal.intake],['Charge',livePoint.chargeTempC]].map(([k,v])=>
                        <div className="flex justify-between gap-1 rounded bg-slate-800 px-2 py-2" key={k}><span className="text-slate-300">{k}</span><b>{fmt(Number(v))} °C</b></div>)}
                    </div>}
                    {graphMode==='live'&&livePoint.rotor&&<div className="rounded-lg bg-slate-800 p-2 text-xs tabular-nums">
                      <div className="text-sky-200">Turbo shaft · {fmt(livePoint.rotor.rpm)} rpm</div>
                      <div>Charge pipe {fmt(livePoint.rotor.pipePsi,1)} psi · Wastegate {fmt(livePoint.rotor.gate*100)}%</div>
                      <div>Release {fmt(livePoint.rotor.release*100)}% · Flutter {fmt(livePoint.rotor.flutter*100)}%</div>
                    </div>}
                    {!diesel&&<label className="grid gap-1">Rev limiter
                      <select className={UI.select} value={config.injectionType==='carb'?'spark':config.limitMode??'fuel'} disabled={config.injectionType==='carb'} onChange={e=>updateConfig('limitMode',e.target.value as 'spark'|'fuel')}>
                        <option value="fuel">Fuel cut</option><option value="spark">Ignition cut</option>
                      </select>
                    </label>}
                    {!runtime.road&&<><Button className={UI.buttonOutline} variant="outline" disabled={!!runtime.petrol||!!runtime.aircraft||!running||graphMode!=='live'||holdSpeed||!!runtime.shift||runtime.rpm<resolveIdleRpm(config)*1.45}
                      onClick={()=>setRuntime(prev=>({...prev,shift:.16}))}>Simulate upshift</Button>
                    <p className="text-xs text-slate-400">Cold and warm reset the live run. An upshift interrupts torque for 160 ms and reduces shaft speed by about a quarter. Release Hold RPM before shifting.</p></>}
      </div></details>}
    {!diesel&&<details className="fold"><summary>Mixture and ignition</summary><div className="grid gap-4 mt-4">
                        <LabeledSlider label="Mixture (gasoline-scale AFR)" value={runtime.afr} onChange={v=>updateRuntime("afr",v)} min={8} max={20} step={0.1} display={`${fmt(runtime.afr,1)} · λ ${fmt(runtime.afr/14.7,2)}`} />
                  <LabeledSlider label="Ignition advance" value={runtime.ignitionDeg} onChange={v=>updateRuntime("ignitionDeg",v)} min={0} max={45} step={1} display={`${fmt(runtime.ignitionDeg)}° BTDC`} />

      <p>Drive uses these values. Dyno uses the fuel target mixture and estimated best-torque timing.</p>
    </div></details>}
                        <Button className={UI.buttonOutline} variant="outline" onClick={() => { lastLiveTraceSampleRef.current = 0; liveSimulationTimeRef.current = 0; setRuntime({ ...defaultRuntime, rpm: resolveIdleRpm(config) }); setHoldSpeed(false);setLiveThrottleTarget(defaultRuntime.throttle); setLiveTrace([]); setSweepCursor(config.applicationType==='car'?1200:resolveIdleRpm(config)); setSweepRunning(false); }}>
                      <RotateCcw className="mr-2 h-4 w-4" /> Reset
                    </Button>

  </div>;
  const quickPick=<div className="quickpick">
   <button aria-label="Previous preset" onClick={()=>stepEngine(-1)}><ChevronLeft/></button>
   <select value={engineName} aria-label="Quick engine change" onChange={e=>{
    const next=allPresets.find(p=>p.name===e.target.value);
    if(next)applyPreset(next,false);
   }}>
     {!allPresets.some(p=>p.name===engineName)&&<option>{engineName}</option>}
     {['factory','tuner','diesel','wankel','custom','saved','boat','plane'].map(g=><optgroup key={g} label={g==='wankel'?'Wankel':g==='factory'?'Petrol':g[0].toUpperCase()+g.slice(1)}>
       {allPresets.filter(p=>p.group===g).map(p=><option value={p.name} key={p.name}>{p.name}</option>)}
     </optgroup>)}
   </select>
   <button aria-label="Next preset" onClick={()=>stepEngine(1)}><ChevronRight/></button>
  </div>;
  return <div className={'lab'+(inspect?' inspecting':'')+(tab?' with-panel':'')+(live?' driving':'')+(tuning?' tuning':'')}>
    <header className="lab-header" inert={!!tab&&modal}>
      <div className="lab-brand"><i/><b>Engine Simulator</b></div>
      <button className="chooser" aria-label={'Choose engine, '+engineName} onClick={()=>choosing?closePanel():openPanel(libraryTab)} aria-expanded={choosing}>
        <span><strong>{engineName}{dirty?' •':''}</strong><small>{fmt(livePoint.dispL,1)} L　/　{layout.label}　/　{config.induction==='na'?'NA':config.induction==='turbo'?'Turbo':'Supercharged'}</small></span><ChevronDown/>
      </button>
      <nav aria-label="Workspace">
        <button aria-pressed={!live&&!inspect&&!tuning} onClick={()=>go('dyno')}>Dyno</button>
        <button aria-pressed={live&&!inspect} onClick={()=>go('live')}>Drive</button>
        <button aria-pressed={tuning} onClick={()=>openPanel(lastTune.current)}>Tune</button>
        <button aria-pressed={inspect} onClick={()=>go('inspect')}>Inspect 3D</button>
      </nav>
      <div className="lab-actions">
        <button className="tool" title={running?"Pause simulation":"Resume simulation"} aria-label={running?'Pause simulation':'Resume simulation'} onClick={()=>{stopPull();setRunning(!running)}}>{running?<Pause/>:<Play/>}<span>{running?'Pause':'Resume'}</span></button>

        <div className="sound-pair"><button className="tool" aria-pressed={audioEnabled} title={audioEnabled?"Mute audio":"Enable audio"} aria-label={audioEnabled?'Mute audio':'Enable audio'} onClick={toggleSound}>{audioEnabled?<Volume2/>:<VolumeX/>}<span>{audioEnabled?'Audio on':'Audio off'}</span></button>
        <button className="tool" title="Sound settings" aria-label="Sound settings" aria-expanded={tab==='audio'} onClick={()=>tab==='audio'?closePanel():openPanel('audio')}><ChevronDown/></button></div>
        <button className="tool" title="Save and export" aria-label="Save and export" aria-expanded={tab==='save'} onClick={()=>tab==='save'?closePanel():openPanel('save')}><Save/><span>Save</span></button>
        <button className={'run'+(sweepRunning?' stopping':'')} onClick={()=>sweepRunning?stopPull():void runSweep()}>{sweepRunning?<Square/>:<Gauge/>}{sweepRunning?'Stop dyno':'Run dyno'}</button>
      </div>
    </header>
    {soundError&&<div role="alert">{soundError}<button onClick={()=>setSoundError('')}>Dismiss</button></div>}
    <main className="bench">
      {live&&!inspect&&!trace&&<Drive neutral={runtime.marine?.neutral} setNeutral={setNeutral} propLoad={config.induction==='na'?now.marine?.load:undefined} marine={config.applicationType==='boat'} maxBoost={peakBoost.boostPsi} rpm={now.rpm} redline={config.redline} pressure={(now.mapKpa-atmosphere(config.altitude,config.ambientTemp,config.humidity).pressurePa/1000)*1000/PA_PER_PSI}
       transmission={transmission} openTransmission={()=>openPanel('transmission')} mode={driveMode}
       car={config.applicationType==='car'} road={runtime.road} gear={selectGear} shift={!!runtime.shift||!!runtime.road?.change} brake={setBrake}
       loadControl={!!diesel&&holdSpeed} throttle={testing?brakeDemand(runtime.loadTest!):liveThrottleTarget}
       pedal={v=>{if(testing)cancelTest();setLiveThrottleTarget(v)}} active={!tab} limit={now.limiterActive} running={running}>
        <div className="drive-numbers"><span>Power <b>{fmt(now.brakeHp)} hp</b></span><span>Torque <b>{fmt(now.torqueLbFt)} lb-ft</b></span>
         <span>Intake <b>{fmt(now.chargeTempC)} °C</b></span><button onClick={()=>setTrace(true)}>Live graph ↗</button></div>
        {driveControls}
      </Drive>}
      {!inspect&&(!live||trace)&&<section className="readout" aria-label="Performance" inert={!!tab&&modal}>
        {live&&<button className="back-drive" onClick={()=>setTrace(false)}>← Back to driving controls</button>}
        <div className="numbers">
          {live?<>
            <Stat label="Engine speed" value={Math.round(now.rpm).toLocaleString('en-GB')} unit="rpm" sub={holdSpeed?'Holding speed':fmt(runtime.throttle*100)+'% throttle'}/>
            <Stat label="Live power" value={fmt(now.brakeHp)} unit="hp" colour={powerColour} sub={fmt(now.boostPsi,1)+' psi boost'}/>
            <Stat label="Live torque" value={fmt(now.torqueLbFt)} unit="lb-ft" colour={torqueColour} sub={fmt(now.chargeTempC,1)+' °C charge'}/>
          </>:<>
            <Stat label={compare?'Current peak':'Peak power'} value={fmt(peakHp.brakeHp)} unit="hp" colour={powerColour} sub={displayRpm(peakHp.rpm)}/>
            {compare?<>
              <Stat label="Baseline peak" value={fmt(compare.peak.brakeHp)} unit="hp" sub={displayRpm(compare.peak.rpm)}/>
              <Stat label="Peak change" value={delta(peakHp.brakeHp-compare.peak.brakeHp,1).replace(' hp','')} unit="hp" colour={boostColour} sub={compare.config.gameMeta?.name??'Pinned setup'}/>
            </>:<>
              <Stat label="Peak torque" value={fmt(peakTq.torqueLbFt)} unit="lb-ft" sub={displayRpm(peakTq.rpm)} colour={torqueColour}/>
              {config.induction==='na'?<Stat label="Peak airflow" value={fmt(peakAirflow.airLbMin,1)} unit="lb/min" sub={displayRpm(peakAirflow.rpm)}/>:<Stat label="Peak boost" value={fmt(peakBoost.boostPsi,1)} unit="psi" sub={displayRpm(peakBoost.rpm)}/>}
            </>}
          </>}
          <div className="pull-status">
            {!live&&<button className="tool" disabled={sweepRunning} onClick={()=>{setBaseline(baseline?null:{config,rows:sweep,peak:peakHp});setGraphPage('power')}}>{baseline?<X/>:<Pin/>}{baseline?'Clear baseline':'Pin as baseline'}</button>}
            <small role="status">{status}</small>
          </div>
        </div>
        <div className="plot-tools">
          <div className="modes"><button aria-pressed={!diagnostics} onClick={()=>setGraphPage('power')}>Power</button><button aria-pressed={diagnostics} onClick={()=>setGraphPage('diagnostics')}>Diagnostics</button></div>
          <div className="legend">{diagnostics?<>{diagnosticPicker(true)}{diagnosticPicker(false)}</>:<>
            <span>Power / hp</span><span className={compare?'pinned':''}>{compare?'Baseline / hp':'Torque / lb-ft'}</span>
            {config.induction!=='na'&&<button aria-pressed={boostTrace} onClick={()=>setBoostTrace(v=>!v)}>{boostTrace?'− Boost / psi':'+ Boost'}</button>}
          </>}</div>
        </div>
        <PerformancePlot data={chartData} scaleData={live?chartData:fullChart} channels={channels} live={live}
          reference={compare?.rows} cursor={cursor} onSeek={live||sweepRunning?undefined:setSweepCursor}
          domain={live?[liveTimeStart,Math.max(5,lastLiveTime)]:[sweep[0].rpm,config.redline]}/>
        <div className="cursor-bar">
          <span>{load} <b>{displayRpm(now.rpm)}</b></span>
          {diagnostics?[diagLeftMetric,diagRightMetric].map(k=><span key={k}>{diagnosticMetricMeta[k].label} <b style={{color:diagnosticMetricMeta[k].color}}>{diagnosticMetricMeta[k].formatter(displayedMetrics[k])}</b></span>):<>
            <b style={{color:powerColour}}>{fmt(now.brakeHp,1)} hp</b>
            {compare?atCursor?<><b>{fmt(atCursor.brakeHp,1)} hp</b><b style={{color:boostColour}}>Δ {delta(now.brakeHp-atCursor.brakeHp)}</b></>:<span>Outside baseline range</span>:<>
              <b style={{color:torqueColour}}>{fmt(now.torqueLbFt,1)} lb-ft</b><b>{fmt(now.boostPsi,1)} psi</b><b>{fmt(now.chargeTempC,1)} °C</b>
            </>}
          </>}
        </div>
        <div className="evidence">
          <button onClick={()=>openPanel('details')}><Info/>Engine details</button>
          <span>{activeCalibration&&config.calibrationEnabled!==false?(stockCalibration?'Source calibrated':'Modified setup'):selectedPreset?.setupKind==='illustrative'?'Approximate setup':'Simulated estimate'}{activeMap&&config.induction==='turbo'&&now.compressorMapStatus!=='sampled'?' · Map fallback':''}</span>
          {!live&&hasCams&&peakHp.rpm>valveLimit&&<span className="limit">Peak above {displayRpm(valveLimit)} valve limit</span>}
        </div>
      </section>}
      <section className="model-dock" inert={!!tab&&modal}>
        {tuning&&quickPick}
        <div className="model-title"><h2>Engine preview</h2><button className="tool" aria-label="Expand engine preview" onClick={()=>go('inspect')}><Box/>Inspect 3D</button></div>
        <React.Suspense fallback={<div className="preparing">Preparing engine…</div>}>
          <EngineWorkspace inspecting={inspect} config={config} rpm={animationPoint.rpm} shaftSignal={animationPoint.shaftSignal} point={animationPoint} throttle={animationThrottle} running={running} sweeping={sweepRunning}/>
        </React.Suspense>
        {!inspect&&!tuning&&(live?<div className="test-summary">
          <div className="section-heading">Live readings <span>{running?(petrolCar?petrolStatus:config.applicationType==='boat'?marineStatus:aircraftStatus):'Paused'}</span></div>
          <Detail label="Manifold pressure" value={fmt(now.mapKpa,1)+' kPa'}/>
          <Detail label="Airflow" value={fmt(now.airLbMin,1)+' lb/min'}/>
          <Detail label="Fuel flow" value={fmt(now.fuelFlowKgHr,1)+' kg/h'}/>
          {now.thermal&&<Detail label="Oil temperature" value={fmt(now.thermal.oil)+' °C'}/>}
          {spec&&<Detail label="Rotor speed" value={displayRpm(now.rpm/3)}/>}
        </div>:<div className="test-summary">
          <div className="section-heading">Test setup<button onClick={()=>openPanel('environment')}>Edit <ChevronRight/></button></div>
          <Detail label="Ambient temperature" value={fmt(config.ambientTemp)+' °C'}/>
          <Detail label="Graph cutoff" value={displayRpm(config.redline)}/>
          {spec?<Detail label="Rotor speed at cutoff" value={displayRpm(config.redline/3)}/>:<Detail label={hasCams?'Valvetrain ceiling':'Rated speed'} value={displayRpm(valveLimit)}/>}
        </div>)}
      </section>
      {tab&&modal&&<div className="sheet-backdrop" aria-hidden="true" onClick={closePanel}/>}
      {tab&&<aside className="drawer" ref={panel} role={modal?'dialog':'region'} aria-modal={modal||undefined} aria-label={panelTitle} tabIndex={-1}>
        <div className="drawer-title"><h2>{panelTitle}</h2>
          {tuning&&<button className="tool" disabled={!previous} onClick={()=>{if(previous){if(JSON.stringify(previous.transmission)!==JSON.stringify(config.transmission))setRuntime(r=>({...r,shift:0,road:undefined}));commitConfig(previous);setPrevious(null);stopPull();setPull('preview')}}}><Undo2/>Undo</button>}
          <button className="tool" aria-label="Close panel" onClick={closePanel}><X/></button>
        </div>
        {subTabs&&<div className="modes">{Object.entries(subTabs).map(([k,label])=><button key={k} aria-pressed={k===tab} onClick={()=>openPanel(k as ControlTab)}>{label}</button>)}</div>}

        <div className="settings" ref={panelBody} key={tab} onPointerDownCapture={()=>{dragStart.current=config}} onScroll={e=>scrollPositions.current[tab]=e.currentTarget.scrollTop}>
          {choosing&&<div className="switcher">
            <button className="tool" aria-label="Previous engine" onClick={()=>stepEngine(-1)}><ChevronLeft/></button>
            <span>{engineName}{dirty?' · Unsaved changes':''}</span>
            <button className="tool" aria-label="Next engine" onClick={()=>stepEngine(1)}><ChevronRight/></button>
          </div>}
                        {tab==='boats' && <div className="grid gap-4">
                <div><h3 className="font-semibold text-sky-300">Boats · engines through 1929</h3><p className="mt-2 text-xs text-slate-400">20 game engines based on produced marine engines and period aircraft conversions. Select an engine, enable Audio, then use Drive to hear it under propeller load.</p></div>
                <input aria-label="Find a boat engine" placeholder="Search game name, historical engine or type…" className={UI.select} value={boatSearch} onChange={e=>setBoatSearch(e.target.value)}/>
                {['Working singles & twins','Paraffin workboats','Launch fours & sixes','Outboards','Aircraft-powered racers'].map(category=>{const entries=boatPresets.filter(p=>p.category===category&&`${p.name} ${p.referenceName} ${p.category}`.toLowerCase().includes(boatSearch.toLowerCase()));return entries.length?<details open key={category} className="rounded-xl border border-slate-700 p-3"><summary className="cursor-pointer font-medium">{category} · {entries.length}</summary><div className="mt-2 grid gap-2">{entries.map(p=><button key={p.name} aria-pressed={config.gameMeta?.name===p.name} onClick={()=>applyPreset(p)} className={`rounded-lg border p-3 text-left ${config.gameMeta?.name===p.name?'border-sky-400 bg-sky-950':'border-slate-700 bg-slate-900'}`}><span className="block text-sm font-semibold">{p.name}</span><span className="block text-xs text-slate-400">{p.referenceName} · {p.era}<br/>{engineLayouts[p.config.engineLayout!].label} · {p.config.engineCycle==='two'?'Two-stroke':'Four-stroke'} · {p.referenceHp} hp reference</span></button>)}</div></details>:null;})}
                {selectedPreset?.group==='boat'&&<div className="rounded-xl border border-sky-800 p-3 text-xs text-slate-300"><strong>{selectedPreset.referenceName}</strong><p className="my-2">{selectedPreset.evidence}</p><p>Setup anchor: {selectedPreset.referenceHp} hp at {selectedPreset.referenceRpm} RPM. Estimated dimensions/RPM are identified above. Curves between ratings are inferred.</p><a className="block mt-2 text-sky-300 underline" href={selectedPreset.source} target="_blank" rel="noreferrer">Historical reference</a></div>}
                {savedPresets.some(p=>p.config.applicationType==='boat')&&<details open><summary>Saved boat setups</summary>{savedPresets.filter(p=>p.config.applicationType==='boat').map(p=><Button key={p.name} className={UI.buttonOutline} onClick={()=>applyPreset(p)}>{p.name}</Button>)}</details>}
</div>}
                        {tab==='planes' && <div className="grid gap-4">
                <div><h3 className="font-semibold text-sky-300">Aircraft engine collection</h3><p className="mt-2 text-xs text-slate-400">Interwar engines and the complete Rivet set, from First World War rotaries to the early Jumo turbojet. Audio and curves are procedural estimates.</p></div>
                <details className="rounded-xl border border-sky-900 bg-sky-950/30 p-3"><summary className="cursor-pointer text-sm font-medium text-sky-300">Real engine sound references</summary><p className="my-2 text-xs text-slate-400">Compare exhaust bark, idle unevenness and mechanical noise across real installations. These references guide the synthesis; they are not exact sound matches for every engine.</p><div className="grid gap-3">{planeAudioReferences.map(r=><div key={r.url}><a className="text-sm text-sky-300 underline" href={r.url} target="_blank" rel="noreferrer">{r.title}</a><p className="mt-1 text-xs text-slate-400">{r.note}</p></div>)}</div></details>
                <input aria-label="Find a plane engine" placeholder="Search engine, historical reference or layout…" className={UI.select} value={planeSearch} onChange={e=>setPlaneSearch(e.target.value)}/>
                {'junkers jumo 004b turbojet me 262 turbine'.includes(planeSearch.trim().toLowerCase())&&<JumoBench onStart={()=>setAudioEnabled(false)}/>}
                {['Inline','Flat','Radial','V','Rotary','W'].map(category=>{const entries=planePresets.filter(p=>p.category===category&&`${p.name} ${p.referenceName} ${p.category}`.toLowerCase().includes(planeSearch.toLowerCase()));return entries.length?<details open key={category} className="rounded-xl border border-slate-700 p-3"><summary className="cursor-pointer font-medium">{category} · {entries.length}</summary><div className="mt-2 grid gap-2">{entries.map(p=><button key={p.name} aria-pressed={config.gameMeta?.name===p.name} onClick={()=>applyPreset(p)} className={`rounded-lg border p-3 text-left ${config.gameMeta?.name===p.name?'border-sky-400 bg-sky-950':'border-slate-700 bg-slate-900'}`}><span className="block text-sm font-semibold">{p.name}</span><span className="block text-xs text-slate-400">{p.referenceName} · {p.era}<br/>{engineLayouts[p.config.engineLayout!].label} · {p.nominalLitres?.toFixed(1)} L · {p.referenceHp} hp reference</span></button>)}</div></details>:null;})}
                {selectedPreset?.group==='plane' && <div className="rounded-xl border border-sky-800 p-3 text-xs text-slate-300"><strong>{selectedPreset.referenceName}</strong><p className="my-2">{selectedPreset.evidence}</p><p>Reference: {selectedPreset.referenceHp} hp at {selectedPreset.referenceRpm} RPM; rating altitude {selectedPreset.ratingAltitudeM??0} m. The curve is normalised at this point; other RPMs remain inferred. Full throttle on a bench does not validate propeller thrust or flight performance.</p><a className="block mt-2 text-sky-300 underline" href={selectedPreset.source} target="_blank" rel="noreferrer">Historical reference</a></div>}
                {savedPresets.some(p=>p.config.applicationType==='plane')&&<details open><summary>Saved plane setups</summary>{savedPresets.filter(p=>p.config.applicationType==='plane').map(p=><Button key={p.name} className={UI.buttonOutline} onClick={()=>applyPreset(p)}>{p.name}</Button>)}</details>}
</div>}
                        {tab === 'library' && (
                <div className="grid gap-4">
                  <div className="grid gap-2">
                    <label htmlFor="engine-search" className="text-xs font-medium text-slate-300">Find an engine</label>
                    <input id="engine-search" value={presetSearch} onChange={e=>{setPresetSearch(e.target.value);setManufacturer("all")}} placeholder="Search any make, engine or layout…" className="h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm" />
                    <div className="engine-types engine-categories" role="group" aria-label="Engine type">
                      {[['all','All'],['tuner','Tuner'],['factory','Petrol'],['diesel','Diesel'],['wankel','Wankel']].map(([id,label])=>
                        <button key={id} aria-pressed={category===id} onClick={()=>{setCategory(id);setManufacturer('all');if(id==='all')setPresetSearch('')}}>{label}</button>)}
                    </div>
                    {category==='tuner'&&<p className="helper">Project builds use illustrative hardware and tune settings. Compare gearboxes under Transmission.</p>}
                    <label htmlFor="manufacturer" className="text-xs font-medium text-slate-300">Manufacturer</label>
                    <select id="manufacturer" value={manufacturer} onChange={e=>setManufacturer(e.target.value)} className="h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm">
                      <option value="all">All manufacturers</option>
                      {manufacturers.map(name=><option key={name} value={name}>{name} · {matching.filter(p=>p.manufacturer===name).length}</option>)}
                    </select>
                    <div className="text-xs text-slate-500">{factoryPresets.length} {factoryPresets.length===1?'result':'results'} · {visibleManufacturers.length} {visibleManufacturers.length===1?'make':'makes'}</div>
                  </div>
                  {activeCalibration && <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-slate-300"><div className="font-medium text-sky-300">{activeCalibration.evidence==='dyno-chart'?'Dyno curve fit':'Published rating anchors'}</div><div className="mt-1">{activeCalibration.variant}</div><div className="mt-1 text-slate-400">{config.calibrationEnabled===false?'Calibration disabled':stockCalibration?'Stock model baseline':'Modified hardware · base correction retained'}</div></div>}
                  {selectedPreset?.setupKind === 'illustrative' && <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-200">Approximate setup loaded. Nominal capacity and architecture identify the example; geometry, rev limit and tuning are illustrative.</div>}
                  <div className="grid gap-3">
                    {visibleManufacturers.map(make=><details key={`${category}-${make}-${manufacturer}-${Boolean(presetFilter)}`} open={manufacturer===make || Boolean(presetFilter) || category!=='all' || make===selectedPreset?.manufacturer} className="rounded-xl border border-slate-700/70 bg-slate-900/60">
                      <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-100">{make} <span className="float-right text-xs font-normal text-slate-400">{factoryPresets.filter(p=>p.manufacturer===make).length}</span></summary>
                      <div className="grid gap-1.5 px-2 pb-3">
                        {factoryPresets.filter(p=>p.manufacturer===make).map(preset=><button key={preset.name} onClick={()=>applyPreset(preset)} aria-pressed={config.gameMeta?.name===preset.name} className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${config.gameMeta?.name===preset.name ? 'border-sky-500/60 bg-sky-500/10' : 'border-transparent bg-slate-950/50 hover:border-slate-600'}`}>
                          <span className="engine-title">{preset.name}<small>{preset.group==='tuner'?'Project':preset.group==='diesel'?'Diesel':preset.group==='wankel'?'Wankel':'Petrol'}</small></span>
                          {vehicleLabel(preset.name)&&<span className="text-xs text-sky-300">{vehicleLabel(preset.name)}</span>}
                          <span className="mt-1 block text-xs text-slate-400">
                            {preset.group==='wankel'?`${rotary(preset.config)?.rotors} × ${rotary(preset.config)?.cc} cc`:
                              `${preset.nominalLitres?.toFixed(1)} L · ${engineLayouts[preset.config.engineLayout!]?.label}`} · {preset.config.induction==='na'?'Naturally aspirated':preset.config.induction==='turbo'?'Turbocharged':'Supercharged'}
                            {preset.referenceHp?` · ${fmt(preset.referenceHp)} hp`:calibrationForPreset(preset.name)?(calibrationForPreset(preset.name)?.evidence==='dyno-chart'?' · Dyno curve fit':' · Rating anchors'):preset.setupKind==='illustrative'?' · Approx. setup':''}
                          </span>
                        </button>)}
                        {manufacturerReferences[make] && factoryPresets.some(p=>p.manufacturer===make&&p.group==="factory") && <a className="px-3 pt-2 text-xs text-sky-400 hover:underline" href={manufacturerReferences[make].url} target="_blank" rel="noreferrer">{manufacturerReferences[make].label} ↗</a>}
                      </div>
                    </details>)}
                    {!visibleManufacturers.length && <p className="text-sm text-slate-400">No factory examples match. Try an engine code or manufacturer.</p>}
                  </div>
                  <details className="rounded-xl border border-slate-700/60 p-3 text-xs text-slate-400"><summary className="cursor-pointer">About these examples</summary><p className="mt-2">Real engine families and named factory applications, with approximate simulator setups. New entries use nominal displacement and estimated square bore/stroke geometry. Rev limits, boost, compression and tuning require individual verification. Only entries labelled Dyno curve fit or Rating anchors have source-based calibration; all other examples remain generic estimates. Related applications can share an engine family. Manufacturer links are background references, not verification of every setting.</p></details>
                  <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-3 grid gap-3">
                    <div className="text-sm font-semibold text-slate-200">Custom and tuned examples</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {customPresets.map((preset) => (
                        <Button key={preset.name} variant="secondary" className={`${UI.buttonSecondary} justify-start`} onClick={() => applyPreset(preset)}>
                          {preset.name}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-3 grid gap-3">
                    <div className="text-sm font-semibold text-slate-200">Saved presets</div>
                    {userPresets.length ? (
                      <div className="grid gap-2">
                        {userPresets.map((preset) => (
                          <div key={preset.name} className="grid grid-cols-[minmax(0,1fr)_90px] gap-2">
                            <Button variant="secondary" className={`${UI.buttonSecondary} justify-start`} onClick={() => applyPreset(preset)}>{preset.name}</Button>
                            <Button variant="outline" className={UI.buttonOutline} onClick={() => deleteSavedPreset(preset.name)}>Delete</Button>
                          </div>
                        ))}
                      </div>
                    ) : <div className="text-xs text-slate-400">No saved presets yet.</div>}
                  </div>

</div>)}
          {tab==='save'&&<>
            <p>{engineName}{dirty?' · Unsaved changes':''}</p>
                                <div className="mt-3 grid gap-2">
                      <input value={savePresetName} onChange={e=>setSavePresetName(e.target.value)} placeholder="Name your setup" aria-label="Preset name" className="h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm" />
                      <Button className={UI.buttonOutline} variant="outline" onClick={saveCurrentPreset}>Save current</Button>
                      <div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={exportConfigFile}>Export JSON</Button><Button variant="outline" onClick={copyConfigJson}>Copy JSON</Button></div>
                      {copyStatusText && <span className="text-xs text-slate-400">{copyStatusText}</span>}
                    </div>

            <label className="importer">Import setup from JSON<input type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void importSetup(f);e.target.value=''}}/></label>
            <p role="status">{message}</p>
          </>}
          {tab==='details'&&<div className="specs">
            <EngineInfoBar config={config} point={animationPoint}/>
            {spec&&<p>Stock reference · <a href={spec.url} target="_blank" rel="noreferrer">{spec.ps} PS at {displayRpm(spec.rpm)} ↗</a>. The rest of the curve is estimated. {config.induction==='turbo'&&config.turboCount===2?'Twin boost is modelled as a combined pair.':''}</p>}
                            {activeCalibration && <details className="rounded-xl border border-sky-500/30 p-3 text-sm text-slate-300"><summary className="cursor-pointer text-sky-300">Calibration evidence · {activeCalibration.evidence==='dyno-chart'?'Digitised dyno curve':'Published ratings only'}</summary><p className="mt-3">{activeCalibration.variant}. {activeCalibration.note}</p><p className="mt-2 text-xs text-slate-400">Fixed charge-flow correction fitted at 20°C, sea level, 45% humidity; this normalisation is assumed, not a reconstruction of the source test conditions. Rating-only profiles use an inferred charge-flow curve constrained by published peak power, torque and RPM. This is a fit assumption, not a measured curve. Chart profiles interpolate their measured anchors. Outside the fitted range the endpoint correction is held. Hardware and environment changes remain predictions. Matching fitted anchors is not independent validation.</p><a className="mt-2 block text-sky-400" href={activeCalibration.source} target="_blank" rel="noreferrer">{activeCalibration.sourceLabel} ↗</a>{ratedTorque && ratedPower && <div className="mt-3 overflow-x-auto"><p className="mb-2 text-xs text-slate-400">Peak comparison · current hardware and test conditions. Matching these ratings is calibration, not independent validation.</p><table className="w-full text-xs"><thead><tr><th>Peak</th><th>Published</th><th>Current model</th><th>Error</th></tr></thead><tbody><tr><td>Power</td><td>{fmt(ratedHp,1)} hp @ {ratedPower.rpm}</td><td>{fmt(peakHp.brakeHp,1)} hp @ {peakHp.rpm}</td><td>{fmt((peakHp.brakeHp/ratedHp-1)*100,1)}%</td></tr><tr><td>Torque</td><td>{fmt(ratedTorque.torqueNm,1)} Nm @ {ratedTorque.rpm}</td><td>{fmt(peakTq.torqueLbFt*1.3558179483314004,1)} Nm @ {peakTq.rpm}</td><td>{fmt((peakTq.torqueLbFt*1.3558179483314004/ratedTorque.torqueNm-1)*100,1)}%</td></tr></tbody></table></div>}<div className="mt-3 overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>RPM</th><th>Reference Nm</th><th>Current model Nm</th><th>Evidence</th></tr></thead><tbody>{activeCalibration.points.map(p=><tr key={p.rpm}><td>{p.rpm}</td><td>{fmt(p.torqueNm,1)}</td><td>{fmt(solveDynoPoint(config,p.rpm).torqueLbFt*1.3558179483314004,1)}</td><td>{p.validationOnly?'Chart holdout':p.basis}</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-slate-400">{activeCalibration.evidence==='dyno-chart'?'Chart reading tolerance approximately ±4%.':'Stock peaks are constrained to published maxima. Curve shape between ratings and modified-engine output remain unvalidated predictions.'}</p></details>}
                {activeMap && config.induction==='turbo' && <div className="rounded-xl border border-slate-700 p-3 text-sm"><div>{activeMap.name} · {displayedPoint.compressorMapStatus==='sampled'?'Inside sampled efficiency region':'Generic efficiency fallback'}</div><p className="text-xs text-slate-400">Corrected flow {fmt(displayedPoint.correctedAirLbMin,1)} lb/min · pressure ratio {fmt(displayedPoint.pr,2)} · compressor efficiency {fmt(displayedPoint.compressorEff*100,1)}%. Garrett reference: 545°R / 13.95 psia. Coarse interior efficiency samples only, approximately ±3 percentage points; no surge, choke, speed or turbine validation.</p><a className="text-xs text-sky-400" href={activeMap.image} target="_blank" rel="noreferrer">Open original manufacturer compressor map ↗</a></div>}

            <h3>Full-load estimates</h3>
            <Detail label="Peak horsepower" value={fmt(peakHp.brakeHp)+' hp'} sub={displayRpm(peakHp.rpm)}/>
            <Detail label="Peak torque" value={fmt(peakTq.torqueLbFt)+' lb-ft'} sub={displayRpm(peakTq.rpm)}/>
            <Detail label="Peak boost" value={fmt(peakBoost.boostPsi,1)+' psi'} sub={displayRpm(peakBoost.rpm)}/>
                          <Detail label="Peak airflow" value={`${fmt(peakAirflow.airLbMin, 1)} lb/min`} />
              {diesel?<Detail label="Peak fuel dose" value={fmt(Math.max(...sweep.map(p=>p.diesel!.mg)),1)+' mg/stroke'}/>:<Detail label="Peak injector" value={spec&&!injectorCount(config)?"Carburettor":`${fmt(peakInjector.injectorCc)} cc/min`} />}
              <Detail label="VE @ peak power" value={`${fmt(peakHp.ve * 100)} %`} />
              <Detail label="Compressor eff" value={`${fmt(peakHp.compressorEff * 100, 1)} %`} />
              <Detail label="Charge temp @ peak" value={`${fmt(peakHp.chargeTempC, 1)} °C`} />
              <Detail label="Density @ peak power" value={fmt(peakHp.densityRatio, 2)} />
              <Detail label="MAP @ peak power" value={`${fmt(peakHp.mapKpa, 0)} kPa`} />
              <Detail label={diesel?"AFR @ peak":"Target AFR @ peak"} value={fmt(diesel?peakHp.actualAfr:peakHp.targetAfr, 1)} />
              <Detail label="Fuel flow @ peak" value={`${fmt(peakHp.fuelFlowKgHr,1)} kg/h`} />
              <Detail label="Brake efficiency @ peak" value={`${fmt(peakHp.brakeThermalEfficiency*100,1)} %`} />

            <h3>{load} · {displayRpm(now.rpm)}</h3>
            <Detail label="Pressure ratio" value={fmt(now.pr,2)}/>
            <Detail label="BMEP" value={fmt(now.bmepPsi)+' psi'}/>
            <Detail label="Intercooler efficiency" value={fmt(intercoolerEffectiveness(config.intercoolerType,config.icCoreSize,config.vehicleSpeedKph)*100)+'%'}/>
          </div>}
          {tab==='transmission'&&<TransmissionPanel config={config} change={changeTransmission}
            choose={name=>{const preset=allPresets.find(p=>p.name===name);if(preset)applyPreset(preset,false)}}
            drive={()=>{
            go('live');
            if(!runtime.road)selectGear(1);
          }}/>}
          {tab==='engine'&&<>
                            {config.applicationType==='boat'&&<div className="grid gap-3 rounded-xl border border-slate-700 p-3"><h3 className="text-sm font-semibold">Marine installation</h3>
                  <label className="text-sm">Operating cycle<select aria-label="Marine operating cycle" className={UI.select} value={config.engineCycle??'four'} onChange={e=>updateConfig('engineCycle',e.target.value as SimConfig['engineCycle'])}><option value="four">Four-stroke</option><option value="two">Two-stroke</option></select></label>
                  <label className="text-sm">Exhaust cooling<select aria-label="Marine exhaust cooling" className={UI.select} value={config.marineExhaust??'wet'} onChange={e=>updateConfig('marineExhaust',e.target.value as SimConfig['marineExhaust'])}><option value="wet">Wet exhaust · water-cooled discharge</option><option value="dry">Dry exhaust</option></select></label>
                  <label className="text-sm">Exhaust outlet<select aria-label="Marine exhaust outlet" className={UI.select} value={config.marineOutlet??'above'} onChange={e=>updateConfig('marineOutlet',e.target.value as SimConfig['marineOutlet'])}><option value="above">Above water</option><option value="submerged">Submerged outlet</option></select></label>
                  {engineLayouts[config.engineLayout].cylinders===2&&<label className="text-sm">Twin firing<select aria-label="Marine twin firing" className={UI.select} value={config.marineFiring??'even'} onChange={e=>updateConfig('marineFiring',e.target.value as SimConfig['marineFiring'])}><option value="even">Evenly spaced</option><option value="paired">Simultaneous pair</option>{!ported&&<option value="uneven_twin">180° / 540° · four-stroke</option>}</select></label>}
                  <LabeledSlider label="Engine enclosure" value={config.marineEnclosure??.4} min={0} max={1} step={.05} onChange={v=>updateConfig('marineEnclosure',v)} display={`${fmt((config.marineEnclosure??.4)*100)} %`} />
                  <LabeledSlider label="Propeller load" value={config.marinePropLoad??1} min={0} max={1.5} step={.05} onChange={v=>updateConfig('marinePropLoad',v)} display={`${fmt((config.marinePropLoad??1)*100)} % · Drive mode`} />
                  <p className="text-xs text-slate-400">Wet exhaust and outlet depth shape the exhaust sound; enclosure muffles intake and machinery. Edit silencers and pipe lengths under Sound. In Drive, propeller resistance rises with RPM squared; 100% matches the reference engine at rated RPM. These installations are illustrative: water effects are acoustic approximations, with no hull, cavitation or boat-speed prediction. Hot-bulb and paraffin examples represent warm operation; their fuel thermodynamics are approximate.</p>
                </div>}

                            {config.applicationType==='plane' && <div className="grid gap-3 rounded-xl border border-slate-700 p-3"><h3 className="text-sm font-semibold">Propeller & aircraft sound</h3><label className="text-sm">Exhaust installation<select aria-label="Aircraft exhaust installation" className={UI.select} value={config.planeExhaust??'stubs'} onChange={e=>updateConfig('planeExhaust',e.target.value as SimConfig['planeExhaust'])}><option value="stubs">Individual short exhaust stubs</option><option value="collector">Collector and tailpipe</option></select></label><label className="text-sm"><input type="checkbox" checked={config.sleeveValves??false} onChange={e=>updateConfig('sleeveValves',e.target.checked)}/> Sleeve valves · reduced poppet-valve tick</label><p className="text-xs text-slate-400">Editable example installation. Prop RPM = engine RPM × reduction ratio. Propeller sound includes blade passage pulses and tip-speed noise.</p><label className="text-sm"><input type="checkbox" checked={config.propellerEnabled!==false} onChange={e=>updateConfig('propellerEnabled',e.target.checked)}/> Propeller sound</label>
                  <LabeledSlider label="Propeller blades" value={config.propellerBlades??2} min={2} max={4} step={1} onChange={v=>updateConfig('propellerBlades',v)} display={`${config.propellerBlades??2}`} />
                  <LabeledSlider label="Propeller reduction ratio" value={config.propellerRatio??1} min={.25} max={1} step={.01} onChange={v=>updateConfig('propellerRatio',v)} display={`${fmt(config.propellerRatio??1,2)} · ${fmt(displayedPoint.rpm*(config.propellerRatio??1))} prop RPM`} />
                  <LabeledSlider label="Propeller diameter" value={config.propellerDiameterM??2} min={.8} max={4.5} step={.05} onChange={v=>updateConfig('propellerDiameterM',v)} display={`${fmt(config.propellerDiameterM??2,2)} m · estimated`} />
                  <label className="grid gap-1 text-sm">Starter drive
                    <select className="rounded bg-slate-800 p-2" value={config.starterType??'auto'} onChange={e=>updateConfig('starterType',e.target.value as 'auto'|'electric'|'inertia')}>
                      <option value="auto">Factory starter</option><option value="electric">Electric geared motor</option><option value="inertia">Inertia flywheel</option>
                    </select>
                  </label>
                  <LabeledSlider label="Propeller loudness" value={config.propellerLoudness??.6} min={0} max={1.5} step={.05} onChange={v=>updateConfig('propellerLoudness',v)} display={`${fmt((config.propellerLoudness??.6)*100)} %`} />
                  {config.engineLayout==='rotary9'&&<label className="text-sm"><input type="checkbox" checked={config.rotaryBlip??false} onChange={e=>updateConfig('rotaryBlip',e.target.checked)}/> Hold ignition cut / blip · combustion stops, propeller coasts at simulated RPM</label>}
                  <p className="text-xs text-slate-400">Use Drive for throttle control, Test setup for altitude, and Sound for microphone position. The rotary ignition cut also removes combustion torque; full historical rotary controls and gyroscopic flight dynamics are not simulated.</p>
                </div>}

          </>}
            {diesel&&tuning&&<div className="flex items-center justify-between gap-2 mb-4 text-sm tabular-nums">
              <strong className="text-sky-200">{fmt(peakHp.brakeHp)} hp · {fmt(peakTq.torqueLbFt*NM_PER_LBFT)} Nm</strong>
              <button className="text-xs text-sky-300 underline" onClick={()=>setConfig(prev=>{
                const stock=dieselPresets.find(p=>p.config.dieselId===prev.dieselId)!.config;
                return {...prev,...stock,
                  turboLoudness:prev.turboLoudness,dynoBrakeLoad:prev.dynoBrakeLoad,dynoRollerInertia:prev.dynoRollerInertia,
                  compressionBrake:false,dieselBoost:undefined,dieselFuel:undefined,dieselPilot:undefined,dieselTiming:undefined,porting:0,
                  silencerCount:undefined,silencerVolumeL:undefined};
              })}>Restore stock parts</button>
            </div>}
            {diesel&&tab==='engine'&&<div className="grid gap-4">
              <div><h3>Core engine</h3>
                <p className="helper">Based on {diesel.name} · {systemName}</p>
                <a className="text-xs text-sky-300" href={diesel.source} target="_blank" rel="noreferrer">Stock · {fmt(diesel.ratedW/WATTS_PER_HP)} hp at {displayRpm(diesel.rated)} · {fmt(diesel.peakNm)} Nm ↗</a>
              </div>
              {layoutPicker}
              <p className="helper">{fmt(peakHp.dispL,2)} L · {layout.cylinders} cylinder{layout.cylinders===1?'':'s'} · {fmt(1000*peakHp.dispL/layout.cylinders)} cc each</p>
              {config.engineLayout==='v8'&&partSelect('V8 crank type','v8Crank',{crossplane:'Cross-plane',flatplane:'Flat-plane'})}
              {partSelect('Block material','blockMaterial',{iron:'Cast iron',alloy:'Aluminium alloy'})}
              {partSelect('Flywheel','dieselFlywheel',{light:'Lightweight',stock:'Factory',heavy:'Heavy duty'})}
              <p className="helper">{fmt(config.flywheelInertiaKgM2!,2)} kg·m² · A heavier flywheel slows the rise and fall of revs in Drive.</p>
              <LabeledSlider label="Bore" min={55} max={175} step={.1} value={config.bore} onChange={v=>updateConfig('bore',v)} display={fmt(config.bore,1)+' mm'}/>
              <LabeledSlider label="Stroke" min={55} max={210} step={.1} value={config.stroke} onChange={v=>updateConfig('stroke',v)} display={fmt(config.stroke,1)+' mm'}/>
              <LabeledSlider label="Compression ratio" min={13} max={25} step={.1} value={config.compressionRatio} onChange={v=>updateConfig('compressionRatio',v)} display={fmt(config.compressionRatio,1)+' ∶ 1'}/>
              <LabeledSlider label="Idle speed" min={450} max={Math.min(1300,Math.floor(config.redline*.55))} step={5} value={config.idleRpm} onChange={v=>updateConfig('idleRpm',v)} display={displayRpm(config.idleRpm)}/>
              <LabeledSlider label="RPM cutoff" min={1800} max={6500} step={25} value={config.redline} onChange={v=>updateConfig('redline',v)} display={displayRpm(config.redline)}/>
              <p className="helper">Governor tapers fuel from {displayRpm(dieselSpeeds(config).rated)}. Custom builds use estimated torque per cylinder from the donor. Hardware and sound are simulated.</p>
              <button className="jump" onClick={()=>openPanel('induction')}>Induction · {config.induction==='na'?'Naturally aspirated':config.induction==='turbo'?'Turbocharged':'Supercharged'} ›</button>
              <button className="jump" onClick={()=>openPanel('fuel')}>Injection and exhaust ›</button>
            </div>}
            {diesel&&tab==='head'&&<div className="grid gap-4">
              {partSelect('Camshaft','dieselCam',{stock:'Factory',torque:'Low-speed torque',high:'High lift'})}
              {partSelect('Intake runners','runnerLength',{long:'Long',medium:'Factory length',short:'Short'})}
              {partSelect('Air cleaner','airCleaner',{airbox:'Factory airbox',open_filter:'Open filter'})}
              <LabeledSlider label="Porting" min={0} max={100} step={5} value={config.porting??0} onChange={v=>updateConfig('porting',v)} display={(config.porting??0)+' %'}/>
              <p className="helper">Long runners favour low speeds. Short runners and larger ports trade low-speed torque for better breathing near rated speed.</p>
              <p className="text-sm text-sky-200">{fmt(peakHp.airLbMin,1)} lb/min at peak power · {fmt(peakHp.ve*100)}% VE</p>
            </div>}
                        {!diesel&&tab === "engine" && (
                <div className="grid gap-4">
                  {activeCalibration && <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={config.calibrationEnabled!==false} onChange={e=>updateConfig('calibrationEnabled',e.target.checked)} />Use source-based engine calibration</label>}
                  <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-4 grid gap-4">
                    <div className="text-sm font-semibold text-slate-200">Core engine</div>
                    {spec?<><div className="rotor-info"><strong>{spec.name}</strong><p>{spec.rotors} × {spec.cc} cc · {spec.rotors*spec.cc} cc total</p>
                      <a href={spec.url} target="_blank" rel="noreferrer">Stock rating · {spec.ps} PS at {displayRpm(spec.rpm)} ↗</a>
                      <p>One expansion per rotor per shaft turn. The curve is estimated from the stock rating. {config.induction==='turbo'&&config.turboCount===2&&'The two turbos share an estimated boost curve. Sequential changeover is simplified.'}</p></div>
                      <LabeledSlider label="Rotors" min={1} max={4} value={spec.rotors} onChange={v=>updateConfig('rotorCount',v)} display={String(spec.rotors)}/>
                      <LabeledSlider label="Swept volume per rotor" min={400} max={850} step={.5} value={spec.cc} onChange={v=>updateConfig('rotorCc',v)} display={spec.cc+' cc'}/>
                      <button className="jump" onClick={()=>openPanel('fuel')}>Intake, fuelling &amp; exhaust ›</button>
                      <button className="jump" onClick={()=>openPanel('induction')}>Induction · {config.induction==='na'?'Naturally aspirated':config.induction==='turbo'?'Turbocharged':'Supercharged'} ›</button>
                      </>:<>
                    {layoutPicker}
                    <button className="jump" onClick={()=>openPanel('induction')}>Induction · {config.induction==='na'?'Naturally aspirated':config.induction==='turbo'?'Turbocharged':'Supercharged'}  ›</button>
                    <LabeledSlider label="Bore" value={config.bore} onChange={(v) => updateConfig("bore", v)} min={config.applicationType==='boat'?30:60} max={config.applicationType!=='car'?250:110} step={0.1} display={`${fmt(config.bore, 1)} mm`} />
                    <LabeledSlider label="Stroke" value={config.stroke} onChange={(v) => updateConfig("stroke", v)} min={config.applicationType==='boat'?30:60} max={config.applicationType!=='car'?300:115} step={0.1} display={`${fmt(config.stroke, 1)} mm`} />
                    </>}
                    <LabeledSlider label="Compression ratio" value={config.compressionRatio} onChange={(v) => updateConfig("compressionRatio", v)} min={config.applicationType!=='car'?3.5:7.5} max={14} step={0.1} display={`${fmt(config.compressionRatio, 1)} : 1`} />
                    {config.engineLayout === "v8" ? (
                      <div className="grid gap-2">
                        <div className="text-sm text-slate-300">V8 crank type</div>
                        <Select value={config.v8Crank} onValueChange={(v: V8CrankType) => updateConfig("v8Crank", v)}>
                          <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="crossplane">Cross-plane muscle</SelectItem>
                            <SelectItem value="flatplane">Flat-plane exotic</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                    <LabeledSlider label="RPM cutoff" value={config.redline} onChange={(v) => updateConfig("redline", v)} min={config.applicationType==='boat'?200:config.applicationType==='plane'?1000:4000} max={config.applicationType!=='car'?4500:18000} step={config.applicationType==='boat'?25:100} display={`${fmt(config.redline, 0)} rpm`} />
                    {ported&&<><LabeledSlider label="Porting" min={0} max={100} step={5} value={config.porting??0} onChange={v=>updateConfig('porting',v)} display={(config.porting??0)+' %'}/>
                    <p className="helper">Larger ports help at high speed but cost low-speed torque. {spec?'More porting gives a deeper brap and keeps the engine lumpy for longer.':'Pin the stock curve to compare.'}</p></>}
                  </div>

                </div>)}
              {tab==='head'&&hasCams&&<div className="grid gap-4">
                <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Valves per cylinder</div>
                      <Select value={String(config.valvesPerCylinder)} onValueChange={(v) => updateConfig("valvesPerCylinder", Number(v) as 1 | 2 | 3 | 4 | 5)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {config.applicationType==='plane'&&<SelectItem value="1">1 valve + intake ports</SelectItem>}
                          <SelectItem value="2">2 valves</SelectItem>
                          <SelectItem value="3">3 valves</SelectItem>
                          <SelectItem value="4">4 valves</SelectItem>
                          <SelectItem value="5">5 valves</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Valvetrain layout</div>
                      <Select value={config.valvetrainLayout} onValueChange={(v: ValvetrainLayout) => updateConfig("valvetrainLayout", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ohv">OHV / pushrod</SelectItem>
                          <SelectItem value="sohc">SOHC</SelectItem>
                          <SelectItem value="dohc">DOHC</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Variable valve timing</div>
                      <Select value={config.vvtMode} onValueChange={(v: VvtMode) => updateConfig("vvtMode", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="intake">Intake VVT</SelectItem>
                          <SelectItem value="dual">Dual VVT</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Lift system</div>
                      <Select value={config.liftSystem} onValueChange={(v: LiftSystem) => updateConfig("liftSystem", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="mild">Mild switch-over</SelectItem>
                          <SelectItem value="aggressive">Aggressive high cam</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {config.liftSystem !== "none" ? <LabeledSlider label="Lift switch rpm" value={config.liftSwitchRpm} onChange={(v) => updateConfig("liftSwitchRpm", v)} min={diesel?500:3500} max={diesel?config.redline:8500} step={50} display={`${fmt(config.liftSwitchRpm, 0)} rpm`} /> : null}
                    <LabeledSlider label="Cam aggression" value={config.camAggression * 100} onChange={(v) => updateConfig("camAggression", v / 100)} min={0} max={100} display={`${fmt(config.camAggression * 100, 0)} %`} />
                <label>Cam drive<select aria-label="Cam drive" className={UI.select} value={config.camDrive} onChange={e=>updateConfig('camDrive',e.target.value as SimConfig['camDrive'])}>
                 <option value="chain">Chain</option><option value="belt">Belt</option><option value="gear">Gears</option>
                 {config.valvetrainLayout==='dohc'&&<option value="belt_chain">Belt and chain</option>}</select></label>
              </div>}

              {diesel&&tab==='fuel'&&<div className="grid gap-4">
                {partSelect('Injection system','dieselInjection',dieselSystems)}
              {partSelect('Injector nozzles','dieselNozzle',{stock:'Factory',plus:'High flow · +15%',race:'Competition · +32%'})}
                {partSelect(mechanicalPump?'Injection pump':config.dieselInjection==='rail'?'Rail calibration':'Unit injector calibration','dieselPump',
                  mechanicalPump?{stock:'Factory pump',sport:'High delivery pump',race:'Competition pump'}:
                    {stock:'Factory map',sport:'Torque map',race:'Maximum delivery map'})}
                <p className="helper">{fmt(peakHp.diesel!.mg,1)} mg/stroke at peak power · {fmt(peakHp.diesel!.duration,1)}° injection duration</p>
                <LabeledSlider label="Fuel delivery" min={65} max={120} value={Math.round((config.dieselFuel??1)*100)} onChange={v=>updateConfig('dieselFuel',v/100)} display={fmt((config.dieselFuel??1)*100)+'%'}/>
                <LabeledSlider label="Injection timing trim" min={-5} max={5} step={.5} value={config.dieselTiming??0} onChange={v=>updateConfig('dieselTiming',v)} display={fmt(config.dieselTiming??0,1)+'°'}/>
                {!mechanicalPump&&<LabeledSlider label="Pilot injection at idle" min={0} max={15} step={.5} value={pilotFraction(config)*100} onChange={v=>updateConfig('dieselPilot',v/100)} display={fmt(pilotFraction(config)*100,1)+'%'}/>}
                <p className="helper">Estimated injection settings. Available air limits maximum fuel delivery.</p>
                {partSelect('Exhaust manifold','headerType',{cast:'Cast log',shorty:'Short tubular',equal:'Equal length'})}
                {exhaustControls}
              </div>}
              {!diesel&&tab==='fuel'&&<div className="grid gap-4">
                  {(!ported||spec)&&<><div className="grid gap-2">
                      <div className="text-sm text-slate-300">Intake type</div>
                      <Select value={config.intakeType} onValueChange={(v: IntakeType) => updateConfig("intakeType", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="plenum">Fixed plenum</SelectItem>
                          <SelectItem value="variable">Variable-length intake</SelectItem>
                          <SelectItem value="dualrunner">Dual-runner intake</SelectItem>
                          <SelectItem value="itb">Individual throttle bodies</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Runner length</div>
                      <Select value={config.runnerLength} onValueChange={(v: RunnerLength) => updateConfig("runnerLength", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="long">Long</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="short">Short</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Injection type</div>
                      <Select value={config.injectionType} onValueChange={(v: InjectionType) => updateConfig("injectionType", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="carb">Carburettor</SelectItem>
                          <SelectItem value="tbi">Throttle-body injection</SelectItem>
                          <SelectItem value="port">Port injection</SelectItem>
                          <SelectItem value="direct">Direct injection</SelectItem>
                          <SelectItem value="dual">Dual injection</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>}
                    <div className="grid gap-2">
                      {!spec&&config.applicationType==='car'&&config.injectionType==='port'&&<div className="boost-comparison injector-fit grid gap-2">
                        <div><span>Port injectors · {layout.cylinders} cylinders</span><strong>{Math.ceil(peakInjector.injectorCc)} cc/min each</strong></div>
                        <p>Required at 85% duty · {fmt(peakInjector.rpm)} rpm · {fmt(peakInjector.injectorCc*.85*layout.cylinders*.06,1)} L/h demand</p>
                        <select aria-label="Port injectors" className={UI.select} value={config.portInjectorCc??0} onChange={e=>updateConfig('portInjectorCc',Number(e.target.value)||undefined)}>
                          <option value={0}>Automatic sizing</option>
                          {portParts.map(([flow,name])=><option key={flow} value={flow}>{name}{flow===630||flow===875?'':' · '+flow} cc/min</option>)}
                          {!portParts.some(([flow])=>flow===config.portInjectorCc)&&config.portInjectorCc&&<option value={config.portInjectorCc}>Custom · {config.portInjectorCc} cc/min</option>}
                          {config.portInjectorCc!==400&&<option value={400}>Fit custom 400 cc/min</option>}
                        </select>
                        {fittedFlow&&<>
                          <LabeledSlider label="Rated flow at 3 bar" min={100} max={4000} step={5} value={config.portInjectorCc!} onChange={v=>updateConfig('portInjectorCc',v)} display={config.portInjectorCc+' cc/min'}/>
                          <LabeledSlider label="Pressure differential" min={2} max={5} step={.1} value={config.injectorBar??3} onChange={v=>updateConfig('injectorBar',v)} display={fmt(config.injectorBar??3,1)+' bar'}/>
                          <div><span>Peak duty required</span><strong>{fmt(85*peakInjector.injectorCc/fittedFlow,1)}%</strong></div>
                          <p style={{color:limitedAt?'#ffc47a':'var(--accent)'}}>{limitedAt?'Fuel capped at 85% from '+fmt(limitedAt.rpm)+' rpm · dyno affected':'Within the 85% duty budget'}</p>
                          {(config.portInjectorCc===630||config.portInjectorCc===875)&&<p>Siemens Deka {config.portInjectorCc===630?'FI114961':'FI114992'} · nominal 3 bar rating. Adjust to your flow sheet.</p>}
                          {flowSources[config.portInjectorCc!]&&<a href={flowSources[config.portInjectorCc!]} target="_blank" rel="noreferrer" className="text-sky-300">Flow reference ↗</a>}
                          <p>{fmt(fittedFlow,0)} cc/min each at constant differential. Static estimates exclude pump limits, voltage, dead time and fuel-specific corrections.</p>
                        </>}
                      </div>}
                      {spec&&config.injectionType==='port'&&<label className="text-sm"><input type="checkbox" checked={!!config.rotarySecondary} onChange={e=>updateConfig('rotarySecondary',e.target.checked)}/> Secondary port injector per rotor</label>}
                      {spec&&injectorCount(config)>0&&<>
                        <p className="helper">{injectorCount(config)} × {fmt(Math.ceil(peakInjector.injectorCc))} cc/min minimum at 85% duty, assuming equal flow at peak demand.</p>
                        <label className="text-sm"><input type="checkbox" checked={config.rotaryInjectorCc!==undefined}
                          onChange={e=>updateConfig('rotaryInjectorCc',e.target.checked?clamp(Math.ceil(peakInjector.injectorCc/25)*25,100,4000):undefined)}/> Set injector size manually</label>
                        {config.rotaryInjectorCc!==undefined&&<>
                          <LabeledSlider label="Flow per injector" value={config.rotaryInjectorCc} min={100} max={4000} step={25} onChange={v=>updateConfig('rotaryInjectorCc',v)} display={config.rotaryInjectorCc+' cc/min'}/>
                          {peakInjector.injectorCc>config.rotaryInjectorCc&&<p className="text-sm text-amber-300">Fuel delivery limited at 85% duty. The dyno curve includes the lean mixture.</p>}
                        </>}
                      </>}
                      <div className="text-sm text-slate-300">Fuel type</div>
                      <Select value={config.fuelType} onValueChange={(v: FuelType) => updateConfig("fuelType", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="regular">Regular pump</SelectItem>
                          <SelectItem value="premium">Premium pump</SelectItem>
                          <SelectItem value="e30">E30 blend</SelectItem>
                          <SelectItem value="e85">E85</SelectItem>
                          <SelectItem value="race">Race fuel</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  {(!ported||spec)&&<>
                    {exhaustControls}
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Header / manifold</div>
                      <Select value={config.headerType} onValueChange={(v: HeaderType) => updateConfig("headerType", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cast">Cast manifold</SelectItem>
                          <SelectItem value="shorty">Shorty header</SelectItem>
                          {(!spec||spec.rotors===4)&&<SelectItem value="fourtwoone">4-2-1</SelectItem>}
                          {(!spec||spec.rotors===4)&&<SelectItem value="fourone">4-1</SelectItem>}
                          <SelectItem value="equal">Equal length</SelectItem>
                          <SelectItem value="unequal">Unequal length</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <div className="text-sm text-slate-300">Friction class</div>
                      <Select value={config.frictionClass} onValueChange={(v: FrictionClass) => updateConfig("frictionClass", v)}>
                        <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="economy">Economy</SelectItem>
                          <SelectItem value="normal">Normal</SelectItem>
                          <SelectItem value="performance">Performance</SelectItem>
                          <SelectItem value="race">Race</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>}

                  {(config.applicationType==='car'||ported)&&<LabeledSlider label="Exhaust flow trim" value={config.exhaustFlow * 100} onChange={(v) => updateConfig("exhaustFlow", v / 100)} min={0} max={100} display={`${fmt(config.exhaustFlow * 100, 0)} %`} />}
                  {(!ported||spec)&&config.applicationType==='car'&&<LabeledSlider label="Top-end flow bias" value={config.topEndFlowBias * 100} onChange={(v) => updateConfig("topEndFlowBias", v / 100)} min={0} max={100} display={`${fmt(config.topEndFlowBias * 100, 0)} %`} />}

                </div>
              }

            {tab==='induction'&&<div className="grid gap-4 boost-settings">
              {diesel&&config.engineLayout==='rotary9'?<p className="helper">The rotating cylinder assembly uses a naturally aspirated shaft feed.</p>:
                partSelect('Induction type','induction',{na:'Naturally aspirated',turbo:'Turbocharged',supercharger:'Supercharged'})}
              {config.induction==='turbo'&&<>
                <fieldset>
                  <legend>Turbo setup</legend>
                  <div className="engine-types">
                    {(['single','parallel','sequential'] as const).map(mode=>
                      <button type="button" key={mode} aria-pressed={mode===turboMode}
                        onClick={()=>setConfig(prev=>{
                          const housing=prev.turboArchitecture==='sequential'?prev.priorHousing??'single':prev.turboArchitecture;
                          return {...prev,turboCount:mode==='single'?1:2,priorHousing:mode==='sequential'?housing:undefined,
                            turboArchitecture:mode==='sequential'?'sequential':housing};
                        })}>
                        {{single:'Single',parallel:'Parallel twins',sequential:'Sequential twins'}[mode]}
                      </button>)}
                  </div>
                  <p className="helper">{turboMode==='single'?'One turbo receives the full exhaust flow.':
                    turboMode==='parallel'?'Two turbos share the flow. Size and housing apply to each.':
                    'Two turbos with an estimated earlier boost onset.'}</p>
                </fieldset>
                {!diesel&&config.applicationType==='car'&&<label className="grid gap-1 text-sm">Turbo model
                  <select className={UI.select} aria-label="Turbo model" value={config.turboPart??'generic'} onChange={e=>{
                    const id=e.target.value;
                    if(isTurboId(id))setConfig(c=>({...c,turboPart:id,compressorMap:mapFor(id),turboBearing:turboParts[id].bearing,
                      targetBoostPsi:boostRequest(c),turboFamily:turboParts[id].ratedFlow<40?'small':turboParts[id].ratedFlow>65?'large':'medium',turboSpoolStartRpm:undefined,turboSpoolFullRpm:undefined}));
                    else setConfig(c=>({...c,turboPart:undefined,compressorMap:'generic'}));
                  }}>
                    <option value="generic">Custom / generic family</option>
                    {Object.entries(turboParts).map(([id,m])=><option value={id} key={id}>{m.name}</option>)}
                  </select>
                </label>}
                <div className="turbo-parts">
                  {diesel?partSelect('Turbo family','dieselTurbo',{quick:'Quick spool',stock:'Factory turbo',flow:'High flow'}):
                    !installedTurbo&&partSelect('Turbo family','turboFamily',{small:'Small / fast spool',medium:'Medium road turbo',large:'Large / laggier'})}
                  {turboMode!=='sequential'&&partSelect('Turbine housing','turboArchitecture',{single:'Fixed geometry',twinscroll:'Twin-scroll',vgt:'Variable geometry'})}
                  {partSelect('Bearing type','turboBearing',{journal:'Journal',ball:'Ball bearing'})}
                  {partSelect('Turbine A/R','turbineAR',{small:config.turboPart==='gtx3071r-gen2'||config.turboPart==='gt2860rs'?'Small · ~0.64':'Small',medium:'Medium',large:'Large'})}
                </div>
                {diesel?
                <LabeledSlider label="Boost control" min={Math.round((diesel.boost||12)*6)/10} max={MAX_BOOST_PSI} step={.1}
                  value={(config.dieselBoost??1)*(diesel.boost||12)} onChange={v=>updateConfig('dieselBoost',v/(diesel.boost||12))}
                  display={formatBoost((config.dieselBoost??1)*(diesel.boost||12))}/>
                :
                        config.applicationType==='car'?
                          config.wastegateBasePsi>=MAX_BOOST_PSI?<p>Boost control · Spring at {formatBoost(MAX_BOOST_PSI)}</p>:
                          <LabeledSlider label="Boost control" value={boostRequest(config)} min={Math.min(MAX_BOOST_PSI-.1,Math.floor(config.wastegateBasePsi*10)/10)}
                            max={MAX_BOOST_PSI} step={.1} onChange={v=>updateConfig("targetBoostPsi",Math.max(config.wastegateBasePsi,v))}
                            display={formatBoost(boostRequest(config))}/>
                        :<>
                          <LabeledSlider label="Boost control" value={config.boostControl*100} min={0} max={100} onChange={v=>updateConfig("boostControl",v/100)} display={fmt(config.boostControl*100)+' %'}/>
                          <LabeledSlider label="Wastegate spring" value={config.wastegateBasePsi} onChange={v=>updateConfig("wastegateBasePsi",v)} min={3} max={20} step={.5} display={fmt(config.wastegateBasePsi,1)+' psi'}/>
                        </>}

                {comparison}
                {installedTurbo&&config.turboPart&&<div className="boost-comparison grid gap-1">
                  <div><span>Estimated shaft speed</span><strong style={{color:installedTurbo.speed!==undefined&&shaftPeak>installedTurbo.speed?'#ffc47a':undefined}}>{fmt(shaftPeak/1000,1)}{installedTurbo.speed?' / '+installedTurbo.speed/1000:''} krpm</strong></div>
                  {installedTurbo.speed!==undefined&&shaftPeak>installedTurbo.speed&&<p>Above published speed limit. Predicted boost may be unattainable.</p>}
                  <p>Peak power · {fmt(peakHp.correctedAirLbMin,1)} lb/min per active unit · PR {fmt(peakHp.pr,2)}</p>
                  <p>{activeMap?<>{peakHp.compressorMapStatus==='sampled'?'Sampled efficiency at peak power':'Generic efficiency at peak power'} · {sweep.filter(p=>p.compressorMapStatus==='sampled').length}/{sweep.length} samples inside map data</>:'Estimated efficiency · no sampled map for this model'}</p>
                  <CompressorTrace id={config.turboPart} points={sweep}/>
                  <p>Spool and flow limits are estimates. Surge and choke boundaries unverified. Changing model resets spool overrides.</p>
                  <a className="text-sky-300" href={installedTurbo.source} target="_blank" rel="noreferrer">Turbo reference ↗</a>
                </div>}
                <details className="fold"><summary>Turbo hardware and spool</summary><div className="grid gap-4 mt-4">
                        <LabeledSlider label="Boost onset bias" value={config.boostOnsetBias} onChange={(v) => updateConfig("boostOnsetBias", v)} min={-1200} max={1200} step={50} display={`${config.boostOnsetBias >= 0 ? "+" : ""}${fmt(config.boostOnsetBias, 0)} rpm`} />
                        <LabeledSlider label="Boost taper / hold" value={config.boostTaperBias * 100} onChange={(v) => updateConfig("boostTaperBias", v / 100)} min={-100} max={100} step={1} display={`${config.boostTaperBias >= 0 ? "+" : ""}${fmt(config.boostTaperBias * 100, 0)} %`} />
                        {config.applicationType==='car'&&<LabeledSlider label="Charge pipe volume per turbo" value={config.chargePipeL??(config.intercoolerType==='large_fmic'?6.2:3.4)}
                          min={1} max={14} step={.2} onChange={v=>updateConfig('chargePipeL',v)} display={fmt(config.chargePipeL??(config.intercoolerType==='large_fmic'?6.2:3.4),1)+' L'} />}
                  {diesel?
                <p className="helper">Quick-spool turbos build boost earlier and run out of flow sooner. Try a pull in Drive to hear the difference.</p>
                  :<>
                        {config.applicationType==='car'&&<>
                          <LabeledSlider label="Wastegate spring" value={config.wastegateBasePsi} onChange={v=>updateConfig("wastegateBasePsi",v)}
                            min={3} max={MAX_BOOST_PSI} step={.5} display={formatBoost(config.wastegateBasePsi)}/>
                          <p className="text-xs text-slate-400">The spring sets the minimum request. Boost control sets gauge pressure before the intercooler. Estimated limits depend on turbo size, airflow and ambient pressure.</p>
                        </>}
                        {!installedTurbo&&<label className="grid gap-2 text-sm text-slate-300">Compressor efficiency model
                        <select aria-label="Compressor efficiency model" value={config.compressorMap??'generic'} onChange={e=>updateConfig('compressorMap',e.target.value as CompressorMapKey)} className="h-11 rounded-xl border border-slate-700 bg-slate-950 px-3">
                          <option value="generic">Generic turbo family</option><option value="g25-550">Garrett G25-550 · sampled map</option><option value="gtx3071r-gen2">Garrett GTX3071R Gen II · sampled map</option>
                        </select>
                      </label>}
                      {activeMap && <div className="text-xs text-slate-400">Manual efficiency samples, approximately ±3 percentage points. Outside the sampled interior, the generic model is used. This does not verify surge, choke, shaft speed or turbine matching. <a className="text-sky-400" href={activeMap.source} target="_blank" rel="noreferrer">Manufacturer map ↗</a></div>}
                        <label className="text-sm flex gap-2"><input type="checkbox" checked={hasSpoolReference(config)} onChange={e=>setConfig(c=>({...c,spoolReferenceFamily:c.turboFamily,spoolReferenceCount:c.turboCount===2?2:1,turboSpoolStartRpm:e.target.checked?1200:undefined,turboSpoolFullRpm:e.target.checked?2500:undefined}))}/>Set loaded spool envelope</label>
                        {hasSpoolReference(config)&&config.turboSpoolStartRpm!==undefined && <><LabeledSlider label="Boost starts building" value={config.turboSpoolStartRpm} min={600} max={6000} step={50} onChange={v=>updateConfig('turboSpoolStartRpm',v)} display={`${fmt(config.turboSpoolStartRpm)} RPM · inferred unless measured`} /><LabeledSlider label="Full spool envelope" value={config.turboSpoolFullRpm??2500} min={800} max={8000} step={50} onChange={v=>updateConfig('turboSpoolFullRpm',v)} display={`${fmt(config.turboSpoolFullRpm??2500)} RPM · at least 200 RPM above onset`} /></>}
                        <p className="text-xs text-slate-400">Bearing and turbine settings adjust the base spool range. Changing size or count resets it to the displacement estimate. These simulations do not establish safe boost limits.</p>
                        <div className="grid gap-2">
                          <div className="text-sm text-slate-300">Charge release valve</div>
                          <Select value={config.chargeReleaseMode} onValueChange={(v: ChargeReleaseMode) => updateConfig("chargeReleaseMode", v)}>
                            <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="recirc">Recirculation valve</SelectItem>
                              <SelectItem value="dump">Dump valve</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <LabeledSlider label="Anti-surge control" value={config.antiSurge * 100} onChange={(v) => updateConfig("antiSurge", v / 100)} min={0} max={100} display={`${fmt(config.antiSurge * 100, 0)} %`} />
                  </>}
                </div></details>
              </>}
                    {config.induction === "supercharger" && (
                      <>
                        <div className="grid gap-2">
                          <div className="text-sm text-slate-300">Blower type</div>
                          <Select value={config.blowerType} onValueChange={(v: BlowerType) => updateConfig("blowerType", v)}>
                            <SelectTrigger aria-label="Blower type" className={UI.select}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.entries(blowerTypes).map(([key, value]) => <SelectItem key={key} value={key}>{value.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <LabeledSlider label="Supercharger drive ratio" value={config.superchargerDriveRatio} onChange={(v) => updateConfig("superchargerDriveRatio", v)} min={1} max={3} step={0.05} display={`${fmt(config.superchargerDriveRatio, 2)} : 1`} />
                        <LabeledSlider label="Supercharger boost cap" value={config.scBoostCap} onChange={(v) => updateConfig("scBoostCap", v)} min={3} max={20} step={0.5} display={`${fmt(config.scBoostCap, 1)} psi`} />
                      </>
                    )}
              {config.induction!=='na'&&<>
                {partSelect('Intercooler','intercoolerType',{none:'No intercooler',sidemount:'Side mount',small_fmic:diesel?'Factory air-to-air':'Small front mount',large_fmic:'Large front mount',water_air:'Water-to-air'})}
                  {config.intercoolerType!=='none'&&<LabeledSlider label="Intercooler core size" value={config.icCoreSize * 100} onChange={(v) => updateConfig("icCoreSize", v / 100)} min={20} max={100} display={`${fmt(config.icCoreSize * 100, 0)} %`} />}
                <p className="helper">At peak power · {formatBoost(peakHp.boostPsi)} · {fmt(peakHp.chargeTempC,1)} °C charge</p>
              </>}
            </div>}

              {tab === "environment" && (
                <div className="grid gap-4">
                  <LabeledSlider label="Ambient temperature" value={config.ambientTemp} onChange={(v) => updateConfig("ambientTemp", v)} min={-10} max={45} step={1} display={`${fmt(config.ambientTemp, 0)} °C`} />
                  <LabeledSlider label="Altitude" value={config.altitude} onChange={(v) => updateConfig("altitude", v)} min={0} max={3500} step={10} display={`${fmt(config.altitude, 0)} m`} />
                  <LabeledSlider label="Humidity" value={config.humidity * 100} onChange={(v) => updateConfig("humidity", v / 100)} min={0} max={100} display={`${fmt(config.humidity * 100, 0)} %`} />
                  {!runtime.road&&<><LabeledSlider label="Vehicle speed" value={config.vehicleSpeedKph} onChange={(v) => updateConfig("vehicleSpeedKph", v)} min={0} max={250} step={1} display={`${fmt(config.vehicleSpeedKph, 0)} km/h`} />
                  <p className="text-xs text-slate-400">Inertia and brake load affect acceleration in Drive. Reference dyno curves are steady-state estimates, independent of sweep speed.</p>
                  <LabeledSlider label="Dyno roller inertia" value={config.dynoRollerInertia} onChange={(v) => updateConfig("dynoRollerInertia", v)} min={diesel?0:20} max={140} step={1} display={`${fmt(config.dynoRollerInertia, 0)} · relative scale`} />
                  <LabeledSlider label="Dyno brake load" value={config.dynoBrakeLoad} onChange={(v) => updateConfig("dynoBrakeLoad", v)} min={0} max={1000} step={1} display={`${fmt(config.dynoBrakeLoad, 0)} lb-ft`} /></>}
                  {runtime.road&&<p className="text-xs text-slate-400">Road simulation is active. The Drive tab controls vehicle mass, gearing and braking.</p>}
                </div>
              )}


                        {tab === "audio" && (
                <div className="grid gap-4">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid flex-1 gap-1 text-xs text-slate-300">Listener
                    <select className="rounded bg-slate-800 p-2 text-sm" value={config.micPosition} onChange={e=>updateConfig('micPosition',e.target.value as MicPosition)}>
                      {Object.entries(listenerLabels).filter(([k])=>k!=='roadside'&&k!=='runway'||k===(config.applicationType==='plane'?'runway':config.applicationType==='car'?'roadside':'')).map(([k,v])=><option key={k} value={k}>{v}</option>)}

                    </select>

                  </label>
                  {config.applicationType!=='boat'&&<Button className={UI.buttonPrimary} onClick={async()=>{if(!await ensureAudio())return;setAudioEnabled(true);setRunning(true);setSweepRunning(false);setGraphMode('live');updateConfig('micPosition',config.applicationType==='plane'?'runway':'roadside');setPassSerial(n=>n+1);setInspect(false);closePanel()}}>{config.applicationType==='plane'?'Fly past':'Drive past'}</Button>}
                </div>
                  <div className="rounded-xl border border-sky-500/30 p-3 text-sm">
                     {diesel?<p>{systemName} · {acousticStatus==='ready'?'Diesel acoustics active':acousticStatus==='fallback'?'Basic audio fallback':'Enable audio to listen'}</p>:spec?<><p>Rotary exhaust · {spec.rotors} {spec.rotors===1?'pulse':'pulses'} per shaft turn. {acousticStatus==='ready'?'Rotary acoustics active':acousticStatus==='fallback'?'Basic audio fallback':acousticStatus==='loading'?'Loading audio…':'Audio off'}</p>
                     <LabeledSlider label="Porting" min={0} max={100} step={5} value={config.porting??0} onChange={v=>updateConfig('porting',v)} display={(config.porting??0)+' %'}/>
                     <p className="helper">Larger ports deepen the idle brap and delay the clean high-rev note. This also changes the torque curve.</p></>:<><label htmlFor="audio-model"  className="block mb-2 text-slate-300">Sound model</label>
                    <select id="audio-model" aria-label="Sound model" className={UI.select} value={config.audioModel??'gas-v3'} onChange={e=>updateConfig('audioModel',e.target.value as NonNullable<SimConfig['audioModel']>)}>
                      {config.applicationType==='car' && <option value="gas-v3">Gen 3 · Valve flow and induction · default</option>}
                      {config.applicationType==='car' && <option value="component-v1">Previous component sound</option>}
                      <option value="legacy" disabled={config.applicationType!=='car'}>Legacy engine voice</option>
                      <option value="acoustic" disabled={!acousticProfileFor(config)}>{config.applicationType==='car'?'Gen 2 · Cylinder pressure and exhaust waves':'Component acoustics · default'}</option>
                    </select>
                    {config.audioModel==='gas-v3'&&<p className="mt-2 text-xs text-sky-100">Valve flow, gas reversion and intake resonance are active. Try Saab B234R, then use Drive to compare neutral with fourth gear from a rolling start.</p>}
                    <p className="mt-2 text-xs text-slate-400">{acousticStatus==='ready'?'Component acoustics active':acousticStatus==='off'?'Audio is off · enable it to audition':acousticStatus==='loading'?'Loading acoustic model…':acousticStatus==='fallback'?'Acoustic model unavailable · established voice is playing':acousticStatus==='unsupported'?'This engine uses its established voice':'Legacy voice selected'}. Audio must be enabled to audition.</p>
                    {config.applicationType==='car'&&<div className="mt-3 flex flex-wrap gap-2">
                      {[
                        ['911 GT3 4.0','911 GT3'],['Ferrari 458 4.5','Ferrari 458'],['M275 V12TT','Mercedes V12'],
                        ['Saabish turbo','Saabish turbo'],['B234R','Saab B234R'],['Alfa Busso 3.0','Busso V6'],
                        ['Ford Coyote 5.0','Coyote V8'],['426 Hemi','426 Hemi'],['Chevrolet LS3 6.2','Chevrolet LS3'],
                        ['Honda F20C','Honda F20C'],['LS7 7.0','LS7'],['Mitsubishi 4G63T','4G63T']
                      ].map(([name,label])=><Button key={name} className={UI.buttonOutline} onClick={()=>{
                        const preset=presets.find(p=>p.name===name);
                        if(!preset)return;
                        applyPreset(preset);
                        if(config.audioModel==='legacy')commitConfig(current=>({...current,audioModel:'acoustic'}));
                      }}>Try {label}</Button>)}
                    </div>}
                    <details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer">Documented comparison setups · AGU / B204L / S14</summary>
                      <p className="my-2">These load specific variants. Hardware evidence is listed below; unmeasured pipe and chamber dimensions retain shared editable estimates. Boost and power figures are not newly calibrated.</p>
                      {documentedAcoustics.map(reference=><div key={reference.name} className="my-3"><Button className={UI.buttonOutline} onClick={()=>{const preset=presets.find(p=>p.name===reference.base);if(preset){applyPreset(preset);setConfig(sanitizeConfig({...configForPreset(preset),...reference.overrides,audioModel:config.audioModel==='gas-v3'?'gas-v3':'acoustic',calibrationId:undefined,calibrationEnabled:false,gameMeta:{name:reference.name}}));}}}>Load {reference.name}</Button><p className="mt-1">{reference.evidence}</p><a className="text-sky-300 underline" href={reference.source} target="_blank" rel="noreferrer">Factory documentation</a></div>)}
                    </details>
                    <p className="mt-2 text-xs text-slate-400">Sound follows the hardware below, not the engine name. Dimensions and cam overlap are inferred unless you set them. Room responses are synthetic; recordings have not validated accuracy.</p></>}
                  </div>

                  {config.applicationType==='car'&&exhaustControls}
                  {acousticHardware && <details open className="rounded-xl border border-slate-700 p-3 text-sm text-slate-300"><summary className="cursor-pointer">Acoustic components and assumptions</summary>
                    <p className="my-2 text-xs text-slate-400">{acousticHardware.cylinders} cylinders · {fmt(acousticHardware.displacementL,1)} L · {acousticHardware.banked?'Separate banks':'Single collector'} · {config.camOverlapDeg!==undefined?'set':acousticHardware.valveTiming?'lift-weighted estimate':'inferred'} idle overlap {fmt(acousticHardware.idleOverlap)}° · idle {fmt(resolveIdleRpm(config))} RPM. Existing cam, injection, intake, header and exhaust options are under Engine.</p>
                    <div className="grid gap-3">
                      <label>Air cleaner<select aria-label="Air cleaner" className={UI.select} value={config.airCleaner??'auto'} onChange={e=>updateConfig('airCleaner',e.target.value as SimConfig['airCleaner'])}><option value="auto">Infer from intake</option><option value="airbox">Enclosed airbox</option><option value="open_filter">Open filter</option><option value="trumpets">Open trumpets</option></select></label>
                      {hasCams&&<>
                      <label>Cam drive<select aria-label="Cam drive" className={UI.select} value={config.camDrive??'chain'} onChange={e=>updateConfig('camDrive',e.target.value as SimConfig['camDrive'])}><option value="chain">Chain · assumed</option><option value="belt">Belt</option><option value="belt_chain">Belt + short inter-cam chain</option><option value="gear">Gear drive</option></select></label>
                      </>}
                      {config.injectionType==='carb' && <label>Carb secondaries<select aria-label="Carb secondaries" className={UI.select} value={config.carbSecondary??'progressive'} onChange={e=>updateConfig('carbSecondary',e.target.value as SimConfig['carbSecondary'])}><option value="progressive">Progressive</option><option value="synchronous">Synchronous</option></select></label>}
                      {acousticHardware.banked && <label>Exhaust crossover<select aria-label="Exhaust crossover" className={UI.select} value={config.exhaustCrossover??'none'} onChange={e=>updateConfig('exhaustCrossover',e.target.value as SimConfig['exhaustCrossover'])}><option value="none">Independent banks · assumed</option><option value="h">H-pipe</option><option value="x">X-pipe</option></select></label>}
                      <label>Catalyst<select aria-label="Catalyst" className={UI.select} value={config.catalyst??'stock'} onChange={e=>updateConfig('catalyst',e.target.value as SimConfig['catalyst'])}><option value="stock">Stock · assumed</option><option value="high_flow">High flow</option><option value="none">None</option></select></label>
                      {hasCams&&<>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={config.camOverlapDeg!==undefined} onChange={e=>updateConfig('camOverlapDeg',e.target.checked?acousticHardware.overlap:undefined)}/>Set explicit cam overlap</label>
                      {config.camOverlapDeg!==undefined && <LabeledSlider label="Cam overlap" value={config.camOverlapDeg} min={0} max={100} onChange={v=>updateConfig('camOverlapDeg',v)} display={`${fmt(config.camOverlapDeg)}° · sound estimate`} />}
                      {acousticHardware.valveTiming && <div className="text-xs text-slate-400">Documented valve events: inlet opens {acousticHardware.valveTiming.io}° BTDC, closes {acousticHardware.valveTiming.ic}° ABDC; exhaust opens {acousticHardware.valveTiming.eo}° BBDC, closes {acousticHardware.valveTiming.ec}° ATDC. Negative opening means after TDC. Lift {acousticHardware.valveTiming.inletLift}/{acousticHardware.valveTiming.exhaustLift} mm. Geometric overlap {acousticHardware.valveTiming.geometricOverlap}° is not the idle-lope control; the lift curve is approximated. <Button className={UI.buttonOutline} onClick={()=>updateConfig('valveEvents',undefined)}>Use inferred valve timing</Button></div>}
                      {!!config.intakeCamAdvanceDeg && <label>Intake cam advance<select aria-label="Intake cam advance" className={UI.select} value={config.acousticVtcMode??'off'} onChange={e=>updateConfig('acousticVtcMode',e.target.value as SimConfig['acousticVtcMode'])}><option value="off">Base timing</option><option value="on">Advanced {config.intakeCamAdvanceDeg}°</option><option value="auto">Warm loaded sweep approximation</option></select><span className="text-xs text-slate-400">Auto assumes warm engine and moving vehicle; 1050–5700 RPM, estimated load above 50%. Full road-speed, coolant and low-speed ECU logic is not simulated.</span></label>}
                      </>}
                      <LabeledSlider label="Intake pipe length" value={acousticHardware.intakePipe} min={.1} max={2} step={.05} onChange={v=>updateConfig('intakePipeM',v)} display={`${fmt(acousticHardware.intakePipe,2)} m · estimated geometry`} />
                      <LabeledSlider label="Intake pipe bore" value={acousticHardware.intakeBore} min={30} max={120} step={1} onChange={v=>updateConfig('intakeBoreMm',v)} display={`${fmt(acousticHardware.intakeBore)} mm · estimated geometry`} />
                      <LabeledSlider label="Intake plenum volume" value={acousticHardware.plenum} min={.3} max={config.applicationType!=='car'?40:8} step={.1} onChange={v=>updateConfig('intakePlenumL',v)} display={`${fmt(acousticHardware.plenum,1)} L · estimated geometry`} />
                      {config.applicationType!=='car'&&<>
                      <LabeledSlider label="Serial exhaust silencers" value={acousticHardware.silencerCount} min={0} max={2} step={1} onChange={v=>updateConfig('silencerCount',v)} display={`${acousticHardware.silencerCount} · additional chamber model`} />
                      {!!acousticHardware.silencerCount && <LabeledSlider label="Silencer chamber volume" value={acousticHardware.silencerVolume} min={1} max={25} step={.5} onChange={v=>updateConfig('silencerVolumeL',v)} display={`${fmt(acousticHardware.silencerVolume,1)} L each · estimated`} />}
                      </>}
                      <LabeledSlider label="Flywheel inertia" value={config.flywheelInertiaKgM2??.18} min={.04} max={config.applicationType==='boat'?20:1} step={.02} onChange={v=>updateConfig('flywheelInertiaKgM2',v)} display={`${fmt(config.flywheelInertiaKgM2??.18,2)} kg·m² · affects Drive`} />
                      <LabeledSlider label="Idle speed trim" value={config.idleRpm} min={config.applicationType==='boat'?100:config.applicationType==='plane'?350:650} max={1200} step={10} onChange={v=>updateConfig('idleRpm',v)} display={`${fmt(resolveIdleRpm(config))} RPM resolved`} />
                      {config.applicationType==='car'&&(config.audioModel==='acoustic'||config.audioModel==='gas-v3')&&<>
                        <label className="grid gap-1">Block material
                          <select className={UI.select} value={config.blockMaterial??'auto'} onChange={e=>updateConfig('blockMaterial',e.target.value==='auto'?undefined:e.target.value as 'iron'|'alloy')}>
                            <option value="auto">Estimated · {acousticHardware.iron?'iron':'aluminium'}</option>
                            <option value="iron">Cast iron</option><option value="alloy">Aluminium alloy</option>
                          </select>
                        </label>
                        <LabeledSlider label="Primary bore" value={acousticHardware.primaryBore} min={22} max={80} step={1} onChange={v=>updateConfig('primaryBoreMm',v)} display={fmt(acousticHardware.primaryBore)+' mm'} />
                        <LabeledSlider label="Collector bore" value={acousticHardware.collectorBore} min={32} max={125} step={1} onChange={v=>updateConfig('collectorBoreMm',v)} display={fmt(acousticHardware.collectorBore)+' mm'} />
                      </>}
                      <LabeledSlider label="Exhaust runner length" value={config.exhaustRunnerM??acousticHardware.runners.reduce((a:number,b:number)=>a+b,0)/acousticHardware.cylinders} min={.15} max={1.5} step={.01} onChange={v=>updateConfig('exhaustRunnerM',v)} display={`${fmt(config.exhaustRunnerM??acousticHardware.runners.reduce((a:number,b:number)=>a+b,0)/acousticHardware.cylinders,2)} m · ${config.exhaustRunnerM===undefined?'inferred':'set'}`} />
                      <LabeledSlider label="Collector length" value={config.collectorLengthM??acousticHardware.collector} min={.3} max={3} step={.05} onChange={v=>updateConfig('collectorLengthM',v)} display={`${fmt(config.collectorLengthM??acousticHardware.collector,2)} m · ${config.collectorLengthM===undefined?'inferred':'set'}`} />
                      <LabeledSlider label="Tailpipe length" value={config.tailpipeLengthM??acousticHardware.tailpipe} min={.5} max={5} step={.05} onChange={v=>updateConfig('tailpipeLengthM',v)} display={`${fmt(config.tailpipeLengthM??acousticHardware.tailpipe,2)} m · ${config.tailpipeLengthM===undefined?'inferred':'set'}`} />
                      <Button className={UI.buttonOutline} onClick={()=>setConfig(current=>({...current,primaryBoreMm:undefined,collectorBoreMm:undefined,blockMaterial:undefined,exhaustRunnerM:undefined,collectorLengthM:undefined,tailpipeLengthM:undefined,intakePipeM:undefined,intakeBoreMm:undefined,intakePlenumL:undefined,...(current.applicationType!=='car'?{silencerVolumeL:undefined}:{}),camOverlapDeg:undefined}))}>Restore inferred dimensions and overlap</Button>
                    </div><p className="mt-2 text-xs text-slate-400">Plenum volume also affects live car throttle response. Flywheel inertia affects acceleration. Exhaust geometry, catalyst and overlap shape sound only. They do not recalibrate power figures. Documented seat timing uses an assumed lift curve to avoid exaggerated stock idle lope; explicit overlap remains a sound estimate. Aggressive effective overlap makes idle uneven; carbs alone do not add lope.</p>
                  </details>}
                  {config.audioModel==='legacy'&&!spec&&<>
                  <div className="grid gap-2">
                    <div className="text-sm text-slate-300">Legacy firing / pulse override</div>
                    <Select disabled={config.audioModel!=="legacy"} value={config.firingSoundMode} onValueChange={(v: FiringSoundMode) => updateConfig("firingSoundMode", v)}>
                      <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {getFiringModeOptions(config.engineLayout).map((option) => (
                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  </>}
                  <div className="grid gap-2">
                    <div className="text-sm text-slate-300">Microphone position</div>
                    <Select value={config.micPosition} onValueChange={(v: MicPosition) => updateConfig("micPosition", v)}>
                      <SelectTrigger className={UI.select}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {config.applicationType==='car'&&<>
                          <SelectItem value="garage">Parking garage</SelectItem><SelectItem value="tunnel">Tunnel</SelectItem>
                          <SelectItem value="open">Open air</SelectItem><SelectItem value="track">Trackside pass</SelectItem>
                        </>}
                        <SelectItem value="dyno_room">Dyno room</SelectItem>
                        {config.applicationType==="car" && <SelectItem value="roadside">Roadside</SelectItem>}
                        {config.applicationType==="plane" && <SelectItem value="runway">Runway flyby</SelectItem>}
                        <SelectItem value="cockpit">Cockpit</SelectItem>
                        <SelectItem value="engine_bay">Engine bay</SelectItem>
                        <SelectItem value="intake_side">Intake side</SelectItem>
                        <SelectItem value="rear_exhaust">Rear exhaust</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {config.applicationType==='car'&&<details className="text-xs text-slate-300"><summary className="cursor-pointer">Roadside source positions</summary><p className="my-2">Distance from the centre of the car. Positive values are towards the nose.</p>
                    <LabeledSlider label="Intake position" value={config.intakeOffsetM??1.4} min={-2.5} max={2.5} step={.1} onChange={v=>updateConfig('intakeOffsetM',v)} display={`${config.intakeOffsetM??1.4} m`}/>
                    <LabeledSlider label="Tailpipe position" value={config.exhaustOffsetM??-1.6} min={-2.5} max={2.5} step={.1} onChange={v=>updateConfig('exhaustOffsetM',v)} display={`${config.exhaustOffsetM??-1.6} m`}/>
                  </details>}
                  <details className="text-xs text-slate-400"><summary className="cursor-pointer">Reference listening checklist</summary><p className="mt-2">Use the same headphones and microphone position for both models. Compare a warm engine at idle, steady 2000/4000 RPM, a loaded sweep and closed-throttle coast-down. Free revving is a separate reference from an on-load dyno pull. Match playback loudness before judging tone. No reference recordings are bundled or claimed as validation; a recording of your own B234R is the best first comparison.</p></details>
                  <LabeledSlider label="Engine loudness" value={config.engineLoudness * 100} onChange={(v) => updateConfig("engineLoudness", v / 100)} min={20} max={160} display={`${fmt(config.engineLoudness * 100, 0)} %`} />
                  {config.applicationType==='car'&&(config.audioModel==='acoustic'||config.audioModel==='gas-v3')&&<>
                    {config.audioModel==='gas-v3'&&acousticHardware&&<>
                      <LabeledSlider label="Exhaust flow mix" value={Math.round(acousticHardware.gasWeight*100)} onChange={v=>updateConfig('gasWeight',v/100)} min={25} max={85} display={fmt(acousticHardware.gasWeight*100)+' %'}/>
                      <div className="text-xs text-slate-400">Raise for more exhaust flow under load. Lower for a stronger individual firing beat. <button className="underline text-sky-200" onClick={()=>updateConfig('gasWeight',undefined)}>Use engine default</button></div>
                    </>}
                    <LabeledSlider label="Induction loudness" value={Math.round((config.intakeLoudness??1)*100)} onChange={v=>updateConfig('intakeLoudness',v/100)} min={0} max={220} display={fmt((config.intakeLoudness??1)*100)+' %'}/>
                    {config.audioModel==='gas-v3'&&<>
                      <LabeledSlider label="Intake rush" value={Math.round((config.intakeRush??DEFAULT_INTAKE_RUSH)*100)} onChange={v=>updateConfig('intakeRush',v/100)} min={0} max={100} display={fmt((config.intakeRush??DEFAULT_INTAKE_RUSH)*100)+' %'}/>
                      <p className="text-xs text-slate-400">At 0% the air hiss is off. You’ll still hear the intake note, turbo spool and lift-off.</p>
                    </>}
                    {config.engineLayout==='v8'&&acousticHardware&&<><LabeledSlider label="V8 bank balance" value={Math.round(acousticHardware.bankBalance*100)} onChange={v=>updateConfig('bankBalance',v/100)} min={0} max={100} display={fmt(acousticHardware.bankBalance*100)+' %'}/>
                      <p className="text-xs text-slate-400">Lower for a heavier, uneven exhaust beat. Raise it for a smoother note with more induction under load.</p></>}
                  </>}
                  {config.induction==='turbo'&&<LabeledSlider label="Turbo loudness" value={Math.round(config.turboLoudness * 100)} onChange={(v) => updateConfig("turboLoudness", v / 100)} min={0} max={220} display={`${fmt(config.turboLoudness * 100, 0)} %`} />}
                  {config.induction==='supercharger'&&<LabeledSlider label="Supercharger loudness" value={config.superchargerLoudness * 100} onChange={(v) => updateConfig("superchargerLoudness", v / 100)} min={0} max={180} display={`${fmt(config.superchargerLoudness * 100, 0)} %`} />}
                  <LabeledSlider label="Sound texture" value={config.soundTexture * 100} onChange={(v) => updateConfig("soundTexture", v / 100)} min={0} max={100} display={`${fmt(config.soundTexture * 100, 0)} %`} />
                  <LabeledSlider label="Room size" value={config.roomSize * 100} onChange={(v) => updateConfig("roomSize", v / 100)} min={0} max={100} display={`${fmt(config.roomSize * 100, 0)} %`} />
                  {hasCams&&<div className="rounded-2xl border border-slate-700/60 bg-slate-900/80 p-3 text-sm text-slate-300">
                    Component acoustics: crank layout, cam, induction, injection and exhaust construction shape the sound. Try rear exhaust for the engine note, or engine bay for intake, injector and cam-drive detail. Legacy voices remain available.
                  </div>}
                </div>
              )}

        </div>
      </aside>}
    </main>
  </div>;
}

function Stat({label,value,unit,sub,colour}:{label:string;value:string;unit:string;sub:string;colour?:string}){
  return <div className="stat"><span>{label}</span><strong style={{color:colour}}>{value} <em>{unit}</em></strong><small title={sub}>{sub}</small></div>
}
function Detail({label,value,sub}:{label:string;value:string;sub?:string}){
  return <div className="detail"><span>{label}</span><b>{value} {sub&&<small>{sub}</small>}</b></div>
}
