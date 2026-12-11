// Shared between the Engine Simulator aircraft catalogue and Rivet's runtime.
export interface PistonInstallation {
  name: string;
  layout: 'rotary9'|'radial9'|'radial18'|'v8'|'v12'|'i6';
  hp: number;
  rpm: number;
  bore: number;
  stroke: number;
  compression: number;
  blades: 2|3|4;
  ratio: number;
  diameter: number;
  exhaust: 'stubs'|'collector';
  runner: number;
  collector: number;
  tailpipe: number;
  texture: number;
  source: string;
}
const usaf='https://www.nationalmuseum.af.mil/Visit/Museum-Exhibits/Fact-Sheets/Display/Article/';
export const pistonInstallations:Record<string,PistonInstallation> = {
  camel:{name:'Clerget 9B',layout:'rotary9',hp:130,rpm:1250,bore:120,stroke:160,compression:4,blades:2,ratio:1,diameter:2.59,exhaust:'stubs',runner:.24,collector:.30,tailpipe:.50,texture:.67,source:'https://www.rafmuseum.org.uk/research/collections/sopwith-f1-camel/'},
  dr1:{name:'Oberursel Ur.II',layout:'rotary9',hp:110,rpm:1200,bore:112,stroke:170,compression:4.5,blades:2,ratio:1,diameter:2.62,exhaust:'stubs',runner:.15,collector:.30,tailpipe:.50,texture:.78,source:usaf+'197402/fokker-dr-i/'},
  spad13:{name:'Hispano-Suiza 8Be',layout:'v8',hp:220,rpm:2200,bore:120,stroke:130,compression:5.3,blades:2,ratio:.75,diameter:2.50,exhaust:'collector',runner:.35,collector:.72,tailpipe:.65,texture:.40,source:usaf+'197399/spad-xiii-c1/'},
  se5a:{name:'Wolseley Viper W.4a',layout:'v8',hp:200,rpm:2000,bore:120,stroke:130,compression:5.6,blades:2,ratio:1,diameter:2.40,exhaust:'collector',runner:.46,collector:.94,tailpipe:.88,texture:.51,source:'https://yorkshireairmuseum.org/royal-aircraft-factory-se-5a/'},
  nieuport17:{name:'Le Rhône 9J',layout:'rotary9',hp:110,rpm:1200,bore:112,stroke:170,compression:4.7,blades:2,ratio:1,diameter:2.42,exhaust:'stubs',runner:.19,collector:.30,tailpipe:.50,texture:.57,source:'https://oldrhinebeck.org/nieuport-17/'},
  albatros:{name:'Mercedes D.IIIa',layout:'i6',hp:180,rpm:1400,bore:140,stroke:160,compression:4.6,blades:2,ratio:1,diameter:2.75,exhaust:'collector',runner:.45,collector:.86,tailpipe:1.32,texture:.53,source:'https://airandspace.si.edu/collection-objects/albatros-dva/nasm_A19500092000'},
  bulldog:{name:'Bristol Jupiter VIIF',layout:'radial9',hp:490,rpm:2000,bore:146,stroke:190,compression:5.3,blades:2,ratio:1,diameter:2.90,exhaust:'collector',runner:.27,collector:.69,tailpipe:.82,texture:.59,source:'https://www.rafmuseum.org.uk/research/collections/bristol-bulldog-mkiia/'},
  p26:{name:'Pratt & Whitney R-1340-27 Wasp',layout:'radial9',hp:500,rpm:2200,bore:146,stroke:146,compression:6,blades:2,ratio:1,diameter:2.75,exhaust:'collector',runner:.34,collector:.88,tailpipe:1.15,texture:.45,source:usaf+'198089/boeing-p-26a/'},
  spitfire:{name:'Rolls-Royce Merlin III',layout:'v12',hp:1030,rpm:3000,bore:137.16,stroke:152.4,compression:6,blades:3,ratio:.477,diameter:3.0,exhaust:'stubs',runner:.18,collector:.30,tailpipe:.50,texture:.56,source:'https://www.rafmuseum.org.uk/documents/LargePrintGuides/BoB_Guides/LPG_Battle_of_Britain_Cosford_web.pdf'},
  p47:{name:'Pratt & Whitney R-2800-59 Double Wasp',layout:'radial18',hp:2000,rpm:2700,bore:146.05,stroke:152.4,compression:6.65,blades:4,ratio:.5,diameter:3.65,exhaust:'collector',runner:.38,collector:1.18,tailpipe:2.4,texture:.54,source:usaf+'196277/republic-p-47d-razorback-version/'},
  p51:{name:'Packard V-1650-7 Merlin',layout:'v12',hp:1490,rpm:3000,bore:137.16,stroke:152.4,compression:6,blades:4,ratio:.479,diameter:3.40,exhaust:'stubs',runner:.29,collector:.30,tailpipe:.50,texture:.49,source:usaf+'196263/north-american-p-51d-mustang/'},
};
export const jumo004B = {
  name:'Junkers Jumo 004B', thrustN:8807, ratedRpm:8700, compressors:8,
  chambers:6, stages:1, source:'https://www.si.edu/object/engine-jumo-004-messerschmitt-me-262a-1a-schwalbe-swallow-turbojet%3Anasm_A19600328003',
};
export const cylinderCount:Record<PistonInstallation['layout'],number>={rotary9:9,radial9:9,radial18:18,v8:8,v12:12,i6:6};
export function aircraftAcousticConfig(e:PistonInstallation) {
  return {
    applicationType:'plane',engineLayout:e.layout,bore:e.bore,stroke:e.stroke,compressionRatio:e.compression,
    redline:e.rpm,acousticIdleRpm:Math.max(420,e.rpm*.29),valvetrainLayout:e.layout==='v12'?'sohc':'ohv',
    valvesPerCylinder:e.layout==='v12'?4:2,v8Crank:'flatplane',headerType:'equal',exhaustType:'performance',
    planeExhaust:e.exhaust,exhaustRunnerM:e.runner,collectorLengthM:e.collector,tailpipeLengthM:e.tailpipe,
    propellerEnabled:true,propellerBlades:e.blades,propellerRatio:e.ratio,propellerDiameterM:e.diameter,propellerLoudness:.55,
    soundTexture:e.texture,injectionType:'carb',intakeType:'plenum',airCleaner:'open_filter',
    camAggression:e.layout==='v12'?.31:.18,camOverlapDeg:6,camDrive:'gear',catalyst:'none',exhaustCrossover:'none',
  } as const;
}
