// Axial turbine sound shared with the Engine Simulator's Jumo test bench.
// The broad air/combustion bands carry the level. Shaft and blade tones sit underneath.
export function makeJetCycles(sampleRate=22050, twin=true) {
  const length=sampleRate*2;
  const exhaust=new Float32Array(length), propeller=new Float32Array(length);
  let seed=7001, jetSlow=0, jetFast=0, intakeSlow=0, intakeFast=0;
  const pole=(hz:number)=>1-Math.exp(-Math.PI*2*hz/sampleRate);
  const jetLow=pole(42),jetHigh=pole(685),airLow=pole(170),airHigh=pole(1540);
  const tau=Math.PI*2;
  for(let i=0;i<length;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const white=seed/2147483648-1,time=i/sampleRate;
    jetFast+=(white-jetFast)*jetHigh;
    jetSlow+=(jetFast-jetSlow)*jetLow;
    intakeFast+=(white-intakeFast)*airHigh;
    intakeSlow+=(intakeFast-intakeSlow)*airLow;
    const tremor=1+.075*Math.sin(tau*13*time)+.055*Math.sin(tau*22.5*time);
    const core=Math.sin(tau*145*time)*.012+Math.sin(tau*580*time)*.009;
    const second=twin?Math.sin(tau*146.5*time)*.010+Math.sin(tau*586*time)*.006:0;
    exhaust[i]=(jetFast-jetSlow)*1.15*tremor + core + second;
    propeller[i]=(intakeFast-intakeSlow)*.46 + .008*Math.sin(tau*1160*time)
      +(twin?.006*Math.sin(tau*1172*time):0);
  }
  for(const channel of [exhaust,propeller]) {
    const fade=Math.round(sampleRate*.016);
    const difference=channel[length-1]-channel[0];
    for(let i=0;i<fade;i++) channel[length-fade+i]-=difference*(i/(fade-1))**2;
  }
  return {exhaust,propeller,sampleRate};
}

// Small auxiliary piston starter for the turbine bench. The slightly uneven
// firing train and the gear case run at a different speed to the main spool.
export function makeJetStarter(sampleRate:number) {
  const buffer=new Float32Array(sampleRate*2);
  let seed=37,phase=0,hit=0,caseNoise=0,body=0;
  const release=Math.exp(-1/(sampleRate*.008));
  const filter=1-Math.exp(-2*Math.PI*1450/sampleRate);
  for(let i=0;i<buffer.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const n=seed/2147483648-1;
    caseNoise+=(n-caseNoise)*filter;
    body+=(caseNoise-body)*filter*.16;
    phase+=88/sampleRate;
    if(phase>=1){phase-=1+n*.046;hit=.84+.16*n;}
    const thump=Math.sin(2*Math.PI*phase)+.35*Math.sin(4*Math.PI*phase);
    buffer[i]=hit*(thump*.42+caseNoise*.53)+body*.42;
    hit*=release;
  }
  const fade=Math.round(sampleRate*.005);
  for(let i=0;i<fade;i++){
    buffer[i]*=i/fade;
    buffer[buffer.length-1-i]*=i/fade;
  }
  return buffer;
}
