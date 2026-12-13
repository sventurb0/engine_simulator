// Supply a deterministic control clock while Chromium renders the production mix.
// The worklet's normal render method supplies the four native graph inputs.
import {useEngineAudio} from '../../src/lib/engineAudio.js';
import {EngineAcousticModel} from '../../src/lib/engineAcousticProcessor.js';

globalThis.renderTrace=async function({name,rpm,pedal,modelName='acoustic',tuning={},roadGear}){
  let clock=0, cursor=0, id=0, seed=42, model, stems;
  const refs=[], effects=[], pending=[], intervals=new Map(), timers=[];
  Math.random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  globalThis.__audioHooks={
    useRef(value){
      const i=cursor++;
      return refs[i]??(refs[i]={current:value});
    },
    useEffect(effect,deps){
      const i=cursor++, old=effects[i];
      if(!old||deps.some((d,j)=>d!==old.deps[j])){
        pending.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:effect()};});
      }
    }
  };
  const native=new OfflineAudioContext(2,48000*9,48000);
  window.AudioContext=function(){
    return new Proxy(native,{get(target,key){
      if(key==='audioWorklet')return {addModule:()=>Promise.resolve()};
      if(key==='currentTime')return clock;
      if(key==='state')return 'running';
      if(['resume','suspend','close'].includes(key))return async()=>{};
      const value=Reflect.get(target,key,target);
      return typeof value==='function'?value.bind(target):value;
    }});
  };
  window.setInterval=fn=>{intervals.set(++id,fn);return id;};
  window.clearInterval=key=>intervals.delete(key);
  window.setTimeout=(fn,ms)=>timers.push({at:clock+ms/1000,fn});
  window.AudioWorkletNode=function(){
    model=new EngineAcousticModel(48000);
    stems=[2,1,1,1].map(ch=>({buffer:native.createBuffer(ch,9*48000,48000)}));
    return {port:{postMessage(msg){model.update(msg);}},connect(to,i){stems[i].to=to;}};
  };
  const cfg=app.configForPreset(app.presets.find(p=>p.name===name&&['factory','custom'].includes(p.group)));
  const idle=app.resolveIdleRpm(cfg);
  const config={...cfg,...tuning,audioModel:modelName,micPosition:'dyno_room',acousticIdleRpm:idle};
  let runtime={rpm:idle,throttle:0,afr:13.1,ignitionDeg:24};
  if(roadGear!==undefined){
    const road=app.newRoad(roadGear);
    if(roadGear){
      road.engagement=1;
      road.speed=rpm[0]*Math.PI/30/app.wheelRatio(road);
    }
    runtime={...runtime,rpm:rpm[0],road};
    globalThis.telemetry=[];
  }
  async function update(){
    cursor=0;
    useEngineAudio(config,app.solvePoint(config,runtime),true,runtime.throttle);
    pending.splice(0).forEach(f=>f());
    await Promise.resolve();
    await Promise.resolve();
  }
  await update();
  await new Promise(r=>queueMicrotask(r));
  const tracks=[stems[0].buffer.getChannelData(0),stems[1].buffer.getChannelData(0),
    stems[2].buffer.getChannelData(0),stems[0].buffer.getChannelData(1),stems[3].buffer.getChannelData(0)];
  for(let tick=0;tick<rpm.length;tick++){
    clock=tick/120;
    while(timers.length && timers[0].at<=clock)timers.shift().fn();
    runtime=app.stepRuntime(config,runtime,pedal[tick],1/120);
    if(roadGear===undefined)runtime.rpm=rpm[tick];
    else if(tick%6===0){
      const point=app.solvePoint(config,runtime);
      globalThis.telemetry.push([Math.round(runtime.rpm),Number(point.boostPsi.toFixed(1)),
        Math.round(runtime.road.speed*2.23694)]);
    }
    if(tick===0||Math.floor(tick*50/120)!==Math.floor((tick-1)*50/120)){
      await update();
      for(const fn of intervals.values())fn();
    }
    model.render(tracks.map(t=>t.subarray(tick*400,(tick+1)*400)));
  }
  for(const stem of stems){
    const source=native.createBufferSource();
    source.buffer=stem.buffer;
    source.connect(stem.to);
    source.start(0);
  }
  const buffer=await native.startRendering();
  const left=buffer.getChannelData(0),right=buffer.getChannelData(1);
  const samples=new Float32Array(left.length*2);
  for(let i=0;i<left.length;i++){
    samples[2*i]=left[i];
    samples[2*i+1]=right[i];
  }
  const bytes=new Uint8Array(samples.buffer);
  let raw='';
  for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(raw);
};
