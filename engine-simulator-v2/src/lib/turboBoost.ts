import type { SimConfig } from '../EngineSimulatorV2';

export const MAX_BOOST_PSI = 43.5;
const trim = { small: 6, medium: 10, large: 14 };

// Keep the original spring + duty calibration on presets and saved builds
// until a pressure is requested explicitly.
export function boostRequest(c: SimConfig) {
  const psi = c.targetBoostPsi ?? c.wastegateBasePsi + c.boostControl * trim[c.turboFamily];
  return Math.min(MAX_BOOST_PSI, Math.max(c.wastegateBasePsi, psi));
}

// Generic matching estimates per compressor. Flow is corrected lb/min at
// ambient manifold pressure. These are separate from efficiency-map samples.
const families = {
  small:  { pr: 2.58, driveFlow: 7,  ratedFlow: 41 },
  medium: { pr: 3.35, driveFlow: 11, ratedFlow: 62 },
  large:  { pr: 4.35, driveFlow: 16, ratedFlow: 94 },
};

// Representative compressor dimensions. Pressure, flow and loaded spool
// envelopes are simulation estimates for a 2 L reference engine.
const garrett='https://www.garrettmotion.com/racing-and-performance/performance-catalog/turbo/';
function unit(name:string,source:string,mm:number,pr:number,driveFlow:number,ratedFlow:number,
  spoolStart:number,spoolFull:number,speed?:number,bearing:'journal'|'ball'='ball'){
  return {name,source,diameter:mm/1000,pr,driveFlow,ratedFlow,spoolStart,spoolFull,speed,bearing};
}
export const turboParts={
  'td04-15t':unit('MHI TD04HL-15T','https://www.kinugawaturbo.com/products/turbo-compressor-wheel-mitsubishi-td04hl-15t-saab-9-3-9-5-aero-4g63t-airtrek',56,2.65,6,30,1350,2550,undefined,'journal'),
  'td04-19t':unit('MHI TD04HL-19T','https://arashidynamics.com/products/9-3-9-5-td04hl-19t-7cm',58,2.95,7,38,1600,2950,undefined,'journal'),
  'gt2860rs':unit('Garrett GT28RS · GT2860RS','https://www.garrettmotion.com/wp-content/uploads/2018/05/Catalog-Volume-7_Rebrand_GAM.pdf#page=53',60,2.85,8,36,1950,3350),
  'gt2871r':unit('Garrett GT2871R','https://www.garrettmotion.com/wp-content/uploads/2022/07/Garrett_Performance_Catalog_Volume-9_2022.pdf#page=113',71,3.15,9,44,2220,3860),
  'gt3076r':unit('Garrett GT3076R','https://www.garrettmotion.com/wp-content/uploads/2021/03/Garrett_Performance_Turbocharger_Catalog_2021.pdf#page=32',76,3.38,15,55,3070,5250),
  'gtx2867r-gen2':unit('Garrett GTX2867R Gen II',garrett+'gtx2867r-gen-ii/',67,3.5,10,52,2380,4060,165000),
  'gtx3071r-gen2':unit('Garrett GTX3071R Gen II',garrett+'gtx3071r-gen-ii/',71,3.85,14,60,2840,4950,140000),
  'g25-550':unit('Garrett G25-550',garrett+'g-series-g25-550/',60,3.65,10,50,2200,3850,185000),
  'g25-660':unit('Garrett G25-660',garrett+'g-series-g25-660/',67,3.95,12,61,2470,4250,165000),
  'g30-770':unit('Garrett G30-770',garrett+'g-series-g30-770/',71,4.15,16,73,3050,5300,150000),
};
export type TurboId=keyof typeof turboParts;
export const isTurboId=(id:unknown):id is TurboId=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(turboParts,id);
export const mapFor=(id:TurboId)=>id==='g25-550'||id==='gtx3071r-gen2'?id:'generic';
export function matchedBoost(c: SimConfig, ambientPsi: number, flow: number, spool: number, hold: number) {
  const {pr, driveFlow, ratedFlow} = c.turboPart?turboParts[c.turboPart]:families[c.turboFamily];
  const pressure = ambientPsi * (pr - 1);
  const housing = c.turbineAR === 'small' ? 1.08 : c.turbineAR === 'large' ? .91 : 1;
  // Low flow limits turbine power. At high flow the available pressure
  // falls as the estimated boosted air demand exceeds the family rating.
  const exhaust = pressure * housing * (flow / driveFlow) ** 1.45;
  const compressor = pressure * (ratedFlow / Math.max(.01, flow * pr)) ** 1.3;
  const request = boostRequest(c);
  const commanded = Math.min(request,pressure) * spool * Math.min(1,hold);
  const available = Math.min(commanded, exhaust, compressor);
  const limit = available === exhaust ? 'Exhaust flow' : available === compressor ? 'Compressor flow'
    : spool < .99 ? 'Spool' : pressure < request ? 'Turbo pressure ratio' : hold < .99 ? 'Boost taper' : undefined;
  return { psi: available, limit };
}
