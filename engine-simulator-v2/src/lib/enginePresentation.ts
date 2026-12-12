import type { SimConfig } from '../EngineSimulatorV2';

export type FinishMode = 'workshop' | 'engineering' | 'xray';
export type VisualState = {
  config: SimConfig;
  rpm: number;
  throttle: number;
  boostPsi: number;
  chargeTempC: number;
  shaftSignal: number;
  pr: number;
  compressorEff: number;
  ignitionDeg: number;
  firing: boolean;
  running: boolean;
  combustion: boolean;
  flow: boolean;
  speed: number;
};
