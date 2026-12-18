import type {EnginePreset,SimConfig} from '../EngineSimulatorV2';

// Illustrative starting builds. Settings model a combination, not a factory rating.
export function tunerBuilds(stock:EnginePreset[]):EnginePreset[]{
  function build(base:string,name:string,changes:Partial<SimConfig>):EnginePreset{
    const p=stock.find(row=>row.name===base);
    if(!p)throw new Error('Missing tuner donor '+base);
    return {...p,name,group:'tuner',setupKind:'illustrative',config:{...p.config,
      turboSpoolStartRpm:undefined,turboSpoolFullRpm:undefined,...changes}};
  }
  const boosted:Partial<SimConfig>={induction:'turbo',turboFamily:'medium',turboBearing:'ball',turboArchitecture:'single',
    turboCount:1,intercoolerType:'large_fmic',injectionType:'port',compressionRatio:9,targetBoostPsi:15,wastegateBasePsi:7,
    exhaustType:'performance',exhaustFlow:.7,fuelType:'premium',headerType:'cast'};
  return [
    build('Toyota 4A-GE 20V','4A-GE 16V',{valvesPerCylinder:4,vvtMode:'none',compressionRatio:9.4,intakeType:'plenum',redline:7600}),
    build('4G64 2.4','4G64 / 4G63 DOHC turbo',{...boosted,bore:86.5,stroke:100,redline:7000,valvetrainLayout:'dohc',valvesPerCylinder:4,targetBoostPsi:20}),
    build('D16Z6','D16Z6 turbo',{...boosted,bore:75,stroke:90,valvetrainLayout:'sohc',turboFamily:'small',targetBoostPsi:10}),
    build('Honda K24A','K24 / K20 turbo',{...boosted,bore:87,stroke:99,vvtMode:'intake',redline:7800}),
    build('M50B25','M50B25 turbo',{...boosted,bore:84,stroke:75}),
    build('1UZFE','1UZ-FE parallel twins',{...boosted,bore:87.5,stroke:82.5,turboCount:2,turboFamily:'small',targetBoostPsi:10}),
    build('AGU 1.8T','AGU 1.8T big turbo',{...boosted,bore:81,stroke:86.4,valvesPerCylinder:5,targetBoostPsi:22}),
    build('B234R','B234R · 2 bar project',{...boosted,targetBoostPsi:29,redline:7000,compressionRatio:9.25}),
  ];
}
export const tunerNames=/4A-GE|4G6[34]|B234R|B204R|K20|K24|B16|B18C|D16|1UZ|[12]JZ|SR20|RB2[56]|1\.8T|M50B25|B58B30|BMW N54|LS3|13B-REW|PD130|Coyote|EJ20|EJ25/i;
