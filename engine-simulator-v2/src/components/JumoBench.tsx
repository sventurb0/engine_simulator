import { useEffect, useRef, useState } from 'react';
import { jumo004B } from '../data/aircraftInstallations';
import { makeJetCycles, makeJetStarter } from '../lib/aircraftJetAudio';

type Channels={starter:AudioBufferSourceNode; starterMix:GainNode; context:AudioContext; roar:AudioBufferSourceNode; intake:AudioBufferSourceNode; roarMix:GainNode; intakeMix:GainNode; output:GainNode};

export function JumoBench({ onStart }: {onStart:()=>void}) {
  const [enabled,setEnabled]=useState(true);
  const [running,setRunning]=useState(false);
  const [throttle,setThrottle]=useState(.30);
  const [spool,setSpool]=useState(0);
  const spoolRef=useRef(0);
  const audio=useRef<Channels|null>(null);
  const max=jumo004B.ratedRpm;
  const ignition=.125;
  const lit=running && spool>=ignition;
  useEffect(()=>{
    let frame=0;
    let previous=performance.now();
    const tick=(time:number)=>{
      const seconds=Math.min(.075,(time-previous)/1000);
      previous=time;
      const current=spoolRef.current;
      // Crank independently of the throttle until the combustor lights.
      const target=running ? current<ignition ? .49 : .36+.64*throttle : 0;
      const response=target>current ? (current<.50?5.5:3.2) : 2.8;
      const speed=current+(target-current)*(1-Math.exp(-seconds/response));
      const next=!running && speed<.003 ? 0 : speed;
      spoolRef.current=next;
      setSpool(next);
      const voice=audio.current;
      if(voice) {
        const now=voice.context.currentTime;
        const firing=running && next>=ignition;
        const assist=running?Math.min(1,Math.max(0,(.29-next)/.105)):0;
        const flare=firing?Math.exp(-(next-ignition)/.046):0;
        voice.starter.playbackRate.setTargetAtTime(.34+.82*Math.min(1,next/.17),now,.07);
        voice.starterMix.gain.setTargetAtTime(assist*.29,now,.075);
        voice.roar.playbackRate.setTargetAtTime(Math.max(.06,next+.36*flare),now,.05);
        voice.intake.playbackRate.setTargetAtTime(.16+.84*next,now,.05);
        const roar=firing?(.26+.62*throttle)*Math.min(1,next/.36)+.41*flare:0;
        voice.roarMix.gain.setTargetAtTime(roar,now,firing?.083:.052);
        // Fuel cuts immediately. The free spool keeps moving air.
        const airflow=running?next*(.13+.15*next):.57*next**.68;
        voice.intakeMix.gain.setTargetAtTime(airflow,now,.09);
        voice.output.gain.setTargetAtTime(enabled?.48:0,now,.045);
      }
      if(running||next>.001) frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[running,throttle,enabled]);
  useEffect(()=>()=>{void audio.current?.context.close().catch(()=>{}); audio.current=null;},[]);
  function start() {
    onStart();
    if(typeof AudioContext!=='undefined') {
      try {
        if(!audio.current) {
          const context=new AudioContext({latencyHint:'interactive'});
          const {sampleRate,exhaust,propeller}=makeJetCycles(22050,false);
          const output=context.createGain();
          output.gain.value=0;
          const filter=context.createBiquadFilter();
          filter.type='lowpass';
          filter.frequency.value=1700;
          output.connect(filter).connect(context.destination);
          const layer=(source:Float32Array)=>{
            const loop=context.createBufferSource(),mix=context.createGain();
            const buffer=context.createBuffer(1,source.length,sampleRate);
            buffer.getChannelData(0).set(source);
            loop.buffer=buffer;
            loop.loop=true;
            mix.gain.value=0;
            loop.connect(mix).connect(output);
            loop.start();
            return {loop,mix};
          };
          const roar=layer(exhaust),intake=layer(propeller),starter=layer(makeJetStarter(sampleRate));
          audio.current={context,starter:starter.loop,starterMix:starter.mix,roar:roar.loop,intake:intake.loop,roarMix:roar.mix,intakeMix:intake.mix,output};
        }
        void audio.current.context.resume().catch(()=>{});
      } catch {
        // The bench still runs when Web Audio is unavailable.
      }
    }
    setRunning(true);
  }
  return <section className="grid gap-3 rounded-xl border border-sky-800 p-3">
    <h3 className="font-semibold text-sky-300">{jumo004B.name}</h3>
    <p className="text-xs text-slate-400">Eight-stage axial compressor · six combustion chambers · one turbine stage. Me 262 installation uses two engines. This bench runs one.</p>
    <div className="grid grid-cols-2 gap-3 text-sm">
      <span>{Math.round(spool*max).toLocaleString()} RPM</span>
      <span>{(lit?jumo004B.thrustN*spool**2.6/1000:0).toFixed(2)} kN static thrust</span>
    </div>
    <div className="text-xs text-sky-200" role="status">{running?(lit?(spool<.29?'Light-off':'Running'):'Starter engaged'):spool>0?'Spooling down':'Stopped'}</div>
    <label className="grid gap-1 text-sm">Turbine throttle
      <input type="range" min={0} max={100} value={Math.round(throttle*100)} onChange={e=>setThrottle(Number(e.target.value)/100)}/>
    </label>
    <button type="button" className="rounded-lg border border-sky-500 px-3 py-2 text-sm" onClick={()=>running?setRunning(false):start()}>{running?'Stop turbine':'Start turbine'}</button>
    <label className="text-sm"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)} /> Turbine audio</label>
    <a className="text-xs text-sky-300 underline" href={jumo004B.source} target="_blank" rel="noreferrer">Smithsonian engine record</a>
  </section>;
}
