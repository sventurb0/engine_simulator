// Synthetic room response for comparison. No measured room/cabin recording is claimed.
export function acousticRoomBuffer(ctx,position='dyno_room') {
  const cabin=position==='cockpit',tunnel=position==='tunnel',garage=position==='garage';
  const outside=position==='open'||position==='track';
  const duration=tunnel?1.75:garage?1.2:outside?.32:cabin?.22:.85;
  const decay=tunnel?.36:garage?.245:outside?.046:cabin?.035:.16;
  const buffer=ctx.createBuffer(2,Math.ceil(ctx.sampleRate*duration),ctx.sampleRate);
  let seed=91;
  for(let channel=0;channel<2;channel++){
    const data=buffer.getChannelData(channel);
    let previous=0;
    for(let i=0;i<data.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const time=i/ctx.sampleRate;
      if(time<(cabin?.004:.01))continue;
      const sample=seed/2147483648-1;
      previous+=(sample-previous)*(tunnel?.32:garage?.55:1);
      data[i]=previous*Math.exp(-time/decay)*.008;
    }
    const taps=tunnel?[[.012,.28],[.024,.24],[.049,.16],[.086,.14],[.16,.12],[.23,.09]]:
      garage?[[.008,.27],[.017,.18],[.031,.14],[.045,.09],[.075,.05]]:
      outside?[[.006,-.16],[.11,.025]]:cabin?[[.004,.24],[.009,.13],[.016,.08]]:[[.014,.22],[.029,.16],[.047,.11],[.073,.06]];
    for(const [time,gain] of taps)data[Math.round((time+channel*.0007)*ctx.sampleRate)]+=gain;
  }
  return buffer;
}
