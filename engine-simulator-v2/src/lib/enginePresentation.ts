import type { SimConfig } from '../EngineSimulatorV2';

export type FinishMode = 'workshop' | 'engineering' | 'xray';
export type VisualState = {
  config: SimConfig;
  rpm: number;
  throttle: number;
  boostPsi: number;
  chargeTempC: number;
  shaftSignal: number;
  rotor?: Pick<import('./driveDynamics').Rotor,'rpm'|'gate'|'release'>;
  fuelCut?: boolean;
  ignitionCut?: boolean;
  pr: number;
  compressorEff: number;
  ignitionDeg: number;
  firing: boolean;
  running: boolean;
  combustion: boolean;
  flow: boolean;
  speed: number;
};
