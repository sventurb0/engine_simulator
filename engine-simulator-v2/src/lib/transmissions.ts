import type {SimConfig} from '../EngineSimulatorV2';

export type Kind='manual'|'auto'|'dct'|'amt'|'multi'|'cvt';
export const types:Record<Kind,string>={
  manual:'Manual',auto:'Torque converter',dct:'Dual clutch',
  amt:'Single-clutch semi-auto',multi:'Multi-clutch',cvt:'Continuously variable'
};
export type Gearbox={
  name:string; kind:Kind; gears:number[]; final:number; highFinal?:number;
  shift:number; radius:number; mass:number; source?:string;
};
// Forward ratios only. Time, rolling radius, vehicle load and shift schedules
// are simulation parameters. Source links describe the reference gearing.
const references={
  "e46": "https://www.press.bmwgroup.com/usa/article/attachment/T0022127EN_US/41385#page=3",
  "e92": "https://www.press.bmwgroup.com/canada/article/attachment/T0082661EN/136105#page=3",
  "sky": "https://global.nissannews.com/en/releases/skyline-and-skyline-gt-r-undergo-minor-model-change?origin=channel-d86001b90c951c68cb6cc402d7037f3d",
  "gr6": "https://xr793.com/wp-content/uploads/2022/10/2009-Nissan-GT-R-UK.pdf#page=24",
  "z350": "https://xr793.com/wp-content/uploads/2022/10/2006-Nissan-350Z-Specs-UK.pdf#page=6",
  "corvette": "https://www.theautochannel.com/news/2007/04/28/045772.html",
  "hemi": "https://over-drive-magazine.com/2024/03/04/1970-plymouth-mid-size-cars-fact-sheet/",
  "gt3": "https://newsroom.porsche.com/dam/jcr%3Aca1882c7-1588-4a2e-995c-fe19ef1281fc/pag-911-gt3-pdk-en.pdf.PDF#page=2",
  "nine": "https://pnr-prd2-pub1.newsroom.porsche.com/dam/jcr%3A46cb0e24-ad5a-489c-a404-52c678071d03/pag-911-gt3-mt-en.pdf#page=2",
  "ford": "https://media.ford.com/content/dam/lincolnmedia/lna/us/product/2016/2016-Ford-Mustang-Tech-Specs.pdf#page=2",
  "supra": "https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/Supra-Gen4-UK-launch-pack-1993.pdf#page=11",
  "v161": "https://www.toyota-supra.info/supra/v160-vs-v161/",
  "s2k": "https://hondanews.com/en-US/releases/release-4a111fc377fd37d93a2f73004c34c870-honda-s2000-transmission?downloadUrl=%2Fen-US%2Freleases%2Frelease-4a111fc377fd37d93a2f73004c34c870%2Fdownload&la=1"
} as const;
// Swap final drives are starting points, separate from sourced gearbox ratios.
const omega='https://workshop-manuals.com/opel/omega-b/k__clutch_and_transmission/manual_transmission_rear_wheel_drive/manual_transmission_r_25/r_28/r_30/specifications/transmission_ratio_manual_transmission_r_25/r_28/r_30/';
const toyota='https://www.supra-club.ru/ftp/faq/manuals/MKIII/R154_W58.pdf#page=2';
export const swaps=['r32','m3d','hp70','z','zf320','r25','r28','m58','w58','r154','magnum'];
export const boxes:Record<string,Gearbox>={
  r25:{name:'Omega · R25',kind:'manual',gears:[3.95,2.19,1.39,1,.85],final:3.9,shift:.27,radius:.31,mass:1600,source:omega},
  r28:{name:'Omega · R28',kind:'manual',gears:[3.81,2.11,1.34,1,.81],final:3.7,shift:.27,radius:.31,mass:1600,source:omega},
  m58:{name:'Volvo V70 AWD · M58L',kind:'manual',gears:[3.38,1.90,1.19,.87,.70],final:4.25,shift:.26,radius:.316,mass:1600,source:'https://www.volvoclub.org.uk/tech/data/V702000SeriesDataSheet-4.pdf#page=2'},
  w58:{name:'Toyota Supra · W58',kind:'manual',gears:[3.285,1.894,1.275,1,.783],final:4.3,shift:.25,radius:.31,mass:1500,source:toyota},
  r154:{name:'Toyota Supra · R154',kind:'manual',gears:[3.251,1.955,1.31,1,.753],final:3.73,shift:.26,radius:.31,mass:1500,source:toyota},
  magnum:{name:'Tremec · T56 Magnum wide',kind:'manual',gears:[2.97,2.10,1.46,1,.74,.50],final:3.73,shift:.23,radius:.33,mass:1600,source:'https://www.moderndriveline.com/resources/tremec-t-56-magnum-6-speed-transmission/'},
  zf320:{name:'BMW · ZF S5D 320Z',kind:'manual',gears:[4.21,2.49,1.66,1.24,1],final:3.15,shift:.23,radius:.314,mass:1450,source:'https://manuals.plus/m/6dc24d5992e145ba80f1a6147a82cb74c5ca02b639e5bb7cc9cab6682154e0c7.pdf#page=415'},
  hp70:{name:'ZF · 8HP70',kind:'auto',gears:[4.714,3.143,2.106,1.667,1.285,1,.839,.667],final:3.15,shift:.15,radius:.33,mass:1800,source:'https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST1501%20G12%20Complete%20Vehicle.pdf#page=127'},
  aero:{name:'9000 Aero · FM57',kind:'manual',gears:[12.21,6.35,4.03,3.22,2.54].map(n=>n/(83/23)),final:83/23,
    shift:.28,radius:.307,mass:1500,source:'https://drop.ceux.org/saab/9000_Manuals/00_1995/9000_0_2_Technical_Data_M1985-96_363911ENG.pdf#page=123'},
  // The DQ250 has two output shafts. 5th/6th use the lower reduction,
  // equivalent to 0.773/0.619 on a common 4.80 axle.
  r32:{name:'VW / Audi · DQ250 DSG (Golf R32)',kind:'dct',gears:[2.933,1.833,1.300,.975,1.030,.825],final:4.8,highFinal:3.6,
    shift:.065,radius:.315,mass:1550,source:'https://www.autoweb.com/volkswagen/r32/2008'},
  r32m:{name:'Golf R32 · 02Q',kind:'manual',gears:[3.357,2.087,1.469,1.088,1.108,.912],final:72/17,highFinal:72/22,
    shift:.23,radius:.315,mass:1550,source:'https://workshop-manuals.com/volkswagen/golf-mk5/power_transmission/6-speed_manual_gearbox_02q_four-wheel_drive/technical_data/gearbox_identification/identification_codes_assembly_allocation_capacities_golf/'},
  cl500:{name:'CL 500 · 722.6',kind:'auto',gears:[3.59,2.186,1.405,1,.831],final:2.82,
    shift:.32,radius:.327,mass:1900,source:'https://www.carenthusiast.com/ncar0210/merc_s.htm'},
  f355:{name:'F355 · F1',kind:'amt',gears:[3.07,2.16,1.61,1.27,1.03,.84],final:4.35,
    shift:.195,radius:.313,mass:1460,source:'https://supercarstats.com/cars/ferrari/f355_f1/'},
  f458:{name:'458 Italia · F1 DCT',kind:'dct',gears:[3.077,2.185,1.626,1.286,1.028,.839,.693],final:5.143,
    shift:.055,radius:.342,mass:1480,source:'https://www.manualslib.com/manual/1584687/Ferrari-458-Italia.html?page=740'},
  fd:{name:'RX-7 FD · R152',kind:'manual',gears:[3.483,2.015,1.391,1,.719],final:4.1,
    shift:.22,radius:.308,mass:1320,source:'https://www.rx7.net.nz/usspec.htm'},
  dc5:{name:'Integra Type R · DC5',kind:'manual',gears:[3.266,2.13,1.517,1.212,.972,.780],final:4.764,
    shift:.195,radius:.307,mass:1230,source:'https://motorsport.org.au/wpblob0fe832abcb/wp-content/uploads/docs/default-source/sporting-technical/group-3e/3-09-015-honda-integra-type-r-dc5.pdf#page=4'},
  tdi:{name:'1.9 TDI · 02M',kind:'manual',gears:[49/13,48/23,45/34,42/43,39/40,35/43],final:68/21,highFinal:68/26,
    shift:.26,radius:.303,mass:1360,source:'https://workshop-manuals.com/skoda/octavia-mk1/power_transmission/manual_gearbox_02m_02y/technical_data/identification_of_the_gearbox/identification_characters_aggregate_assignment_ratios_capacities/'},
  ram:{name:'Ram HD · NV4500',kind:'manual',gears:[5.61,3.04,1.67,1,.75],final:3.54,
    shift:.45,radius:.38,mass:2800,source:'https://www.dieselhub.com/transmission/nv4500.html'},
  m3:{name:'M3 E46 · Getrag 420G',kind:'manual',gears:[4.23,2.53,1.67,1.23,1,.83],final:3.62,
    shift:.23,radius:.323,mass:1570,source:references.e46},
  m3d:{name:'BMW M3 E92 · M DCT',kind:'dct',gears:[4.78,3.06,2.15,1.68,1.39,1.2,1],final:3.15,
    shift:.08,radius:.334,mass:1660,source:references.e92},
  m3m:{name:'M3 E92 · 6MT',kind:'manual',gears:[4.06,2.4,1.58,1.19,1,.87],final:3.85,
    shift:.22,radius:.334,mass:1660,source:references.e92},
  skyline:{name:'Skyline GT-R · R34',kind:'manual',gears:[3.827,2.36,1.685,1.312,1,.793],final:3.545,
    shift:.24,radius:.325,mass:1590,source:references.sky},
  gtr:{name:'GT-R · GR6',kind:'dct',gears:[4.056,2.301,1.595,1.248,1.001,.796],final:3.7,
    shift:.105,radius:.353,mass:1770,source:references.gr6},
  z:{name:'Nissan 350Z · CD009 family',kind:'manual',gears:[3.794,2.324,1.624,1.271,1,.794],final:3.538,
    shift:.23,radius:.326,mass:1530,source:references.z350},
  supra:{name:'Supra RZ · V161',kind:'manual',gears:[3.724,2.246,1.541,1.205,1,.818],final:3.266,
    shift:.23,radius:.32,mass:1510,source:references.v161},
  v160:{name:'Supra UK · V160',kind:'manual',gears:[3.827,2.36,1.685,1.312,1,.793],final:3.266,
    shift:.23,radius:.32,mass:1510,source:references.supra},
  c6:{name:'Corvette C6 · TR-6060',kind:'manual',gears:[2.66,1.78,1.30,1,.74,.50],final:3.42,
    shift:.24,radius:.339,mass:1490,source:references.corvette},
  z51:{name:'Corvette C6 · Z51',kind:'manual',gears:[2.97,2.07,1.43,1,.71,.57],final:3.42,
    shift:.24,radius:.339,mass:1490,source:references.corvette},
  c6a:{name:'Corvette C6 · 6L80',kind:'auto',gears:[4.03,2.36,1.53,1.15,.85,.67],final:2.56,
    shift:.25,radius:.339,mass:1490,source:references.corvette},
  hemi:{name:'Plymouth Hemi · A833',kind:'manual',gears:[2.44,1.77,1.34,1],final:3.54,
    shift:.32,radius:.335,mass:1760,source:references.hemi},
  pdk:{name:'911 GT3 · PDK',kind:'dct',gears:[3.75,2.38,1.72,1.34,1.11,.96,.84],final:4.54,
    shift:.06,radius:.357,mass:1450,source:references.gt3},
  gt3:{name:'911 GT3 · 6MT',kind:'manual',gears:[3.75,2.38,1.72,1.34,1.08,.88],final:4.30,
    shift:.2,radius:.357,mass:1450,source:references.nine},
  ford:{name:'Mustang GT · MT82',kind:'manual',gears:[3.657,2.43,1.686,1.315,1,.651],final:3.31,
    shift:.23,radius:.34,mass:1680,source:references.ford},
  forda:{name:'Mustang GT · 6R80',kind:'auto',gears:[4.17,2.34,1.52,1.14,.87,.69],final:3.15,
    shift:.25,radius:.34,mass:1680,source:references.ford},
  s2k:{name:'S2000 AP1 · 6MT',kind:'manual',gears:[3.133,2.045,1.481,1.161,.97,.81],final:4.1*1.16,
    shift:.19,radius:.31,mass:1280,source:references.s2k},
  road:{name:'Original road',kind:'manual',gears:[3.38,2.05,1.42,1.08,.86,.69],final:3.75,shift:.22,radius:.31,mass:1450},
  classic:{name:'Classic',kind:'manual',gears:[2.66,1.91,1.39,1],final:3.54,shift:.33,radius:.33,mass:1600},
  touring:{name:'Overdrive',kind:'manual',gears:[3.42,2.02,1.36,1,.79],final:3.89,shift:.26,radius:.307,mass:1320},
  sport:{name:'Sport',kind:'dct',gears:[3.75,2.38,1.71,1.32,1.05,.85,.68],final:3.9,shift:.075,radius:.33,mass:1580},
  grand:{name:'Grand touring',kind:'auto',gears:[4.71,3.14,2.11,1.67,1.29,1,.84,.67],final:3.15,shift:.19,radius:.331,mass:1760},
  heavy:{name:'Heavy duty',kind:'auto',gears:[5.2,3.52,2.48,1.88,1.37,1,.75],final:4.56,shift:.38,radius:.51,mass:9600},
  lst:{name:'Light Speed style',kind:'multi',gears:[4.15,3.16,2.49,1.98,1.58,1.26,1,.8,.64],final:3.25,shift:.042,radius:.345,mass:1440},
  cvt:{name:'Variable drive',kind:'cvt',gears:[2.62,.42],final:4.48,shift:0,radius:.308,mass:1370},
};
boxes.f355m={...boxes.f355,name:'F355 · Gated',kind:'manual',shift:.29};
boxes.smg={...boxes.m3,name:'M3 E46 · SMG II',kind:'amt',shift:.115};
export const matched=new Map<string,string[]>([
  ['BMW S54B32',['m3','smg']],['BMW S65 4.0',['m3d','m3m']],['Honda F20C',['s2k']],
  ['Nissan RB26DETT',['skyline']],['VR38DETT',['gtr']],['VQ35DE',['z']],['2JZ-GTE',['supra','v160']],
  ['Chevrolet LS3 6.2',['c6','z51','c6a']],['LS7 7.0',['c6']],['426 Hemi',['hemi']],
  ['911 GT3 4.0',['pdk','gt3']],['Ford Coyote 5.0',['ford','forda']],
  ['B234R',['aero']],['Golf R32 3.2 VR6',['r32','r32m']],['M113 5.0',['cl500']],
  ['F355 3.5',['f355','f355m']],['Ferrari 458 4.5',['f458']],['Honda K20A',['dc5']],
  ['Mazda RX-7 13B-REW',['fd']],['Volkswagen 1.9 TDI PD130',['tdi']],['Cummins 6BT 5.9',['ram']]
]);
export type Transmission={id:string; automatic:boolean; finalDrive:number; wheelRadius:number; massKg:number; origin:string};
export function pairings(c:SimConfig){
  const name=c.transmission?.origin||c.gameMeta?.name||'';
  const exact=matched.get(name);
  if(exact)return exact;
  // Families used only when there is no specific vehicle data.
  if(/^B234R ·/.test(name))return ['aero'];
  if(c.dieselId)return [c.redline<2600?'heavy':c.redline<3800?'grand':'touring'];
  if(/^(360 Modena|F430)/.test(name))return ['f355'];
  if(/^(Saabish turbo|B234L)/.test(name))return ['aero'];
  if(/^(488 |812 |R8 |McLaren|CJXC)/.test(name))return ['sport'];
  if(c.valvetrainLayout==='ohv'&&c.redline<6500)return ['classic'];
  if(c.engineLayout==='v12'||c.engineLayout==='w12'||c.engineLayout==='v8'&&c.redline<6800)return ['grand'];
  return [c.redline<=6600?'touring':'road'];
}
// Prioritise comparison candidates only. This is not a fitment database.
export function swapIdeas(name:string){
  if(/B234|B204|Saabish/.test(name))return ['r32','r28','r25','m3d'];
  if(/JZ|1UZ|4A-GE/.test(name))return ['w58','r154','z','m3d','hp70'];
  if(/M50|S54|B58|N54/.test(name))return ['zf320','m3d','hp70'];
  if(/LS[137]|Coyote|Barra/.test(name))return ['magnum','hp70','z'];
  if(/K20|K24|B16|B18|D16/.test(name))return ['dc5','z','m3d'];
  if(/4G6|1.8T|R32|TDI|VR6/.test(name))return ['r32','r32m','m3d'];
  if(/RB2|SR20|13B/.test(name))return ['z','r154','m3d'];
  return [];
}
export const vehicleLabel=(name:string)=>matched.get(name)?.map(id=>boxes[id].name).join(' / ')??'';
export const isMatched=(s:Transmission)=>matched.get(s.origin)?.includes(s.id)??false;
export const hasAuto=(box:Gearbox)=>box.kind!=='manual'&&box.kind!=='cvt';
export const count=(box:Gearbox)=>box.kind==='cvt'?1:box.gears.length;
export function setup(c:SimConfig,input:Partial<Transmission>|undefined=c.transmission):Transmission {
  const origin=typeof c.transmission?.origin==='string'?c.transmission.origin:c.gameMeta?.name??'';
  const id=typeof input?.id==='string'&&Object.prototype.hasOwnProperty.call(boxes,input.id)?input.id:pairings(c)[0];
  const b=boxes[id];
  const within=(x:number|undefined,def:number,lo:number,hi:number)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi?x:def;
  return {id,origin,automatic:b.kind==='cvt'||hasAuto(b)&&(typeof input?.automatic==='boolean'?input.automatic:b.kind!=='amt'),
    finalDrive:within(input?.finalDrive,b.final,2,6),wheelRadius:within(input?.wheelRadius,b.radius,.22,.65),massKg:within(input?.massKg,b.mass,500,24000)};
}
export function fit(c:SimConfig,id:string){
  const {origin,wheelRadius,massKg}=setup(c);
  return setup({...c,gameMeta:{name:origin},transmission:undefined},{id,wheelRadius,massKg});
}
export const axle=(b:Gearbox,final:number,gear:number)=>gear>=5&&b.highFinal?final*b.highFinal/b.final:final;
export const speedMph=(rpm:number,ratio:number,radius:number)=>rpm*2*Math.PI*radius/ratio*60/1609.344;
