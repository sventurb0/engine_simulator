import {useState} from 'react';
import type {SolvePoint} from '../EngineSimulatorV2';
import {mapFor,type TurboId} from '../lib/turboBoost';
import {compressorMaps} from '../data/compressorMaps';

export function CompressorTrace({id,points}:{id:TurboId;points:SolvePoint[]}){
  const [rpm,select]=useState(4500);
  const p=points.reduce((a,b)=>Math.abs(b.rpm-rpm)<Math.abs(a.rpm-rpm)?b:a);
  const map=mapFor(id);
  const slices=map==='generic'?[]:compressorMaps[map].slices;
  const end=Math.ceil(Math.max(60,...points.map(row=>row.correctedAirLbMin))/10)*10;
  const top=Math.ceil(Math.max(4,...points.map(row=>row.pr)));
  const x=(flow:number)=>30+270*flow/end;
  const y=(pr:number)=>142-120*(pr-1)/(top-1);
  const left=slices.map(s=>[x(s.samples[0][0]),y(s.pr)]);
  const right=slices.map(s=>[x(s.samples[s.samples.length-1][0]),y(s.pr)]).reverse();
  const sampled=p.compressorMapStatus==='sampled';
  return <section className="grid gap-2 mt-2">
    <svg viewBox="0 0 320 171" role="img" aria-label="Pressure ratio against corrected airflow at full throttle" style={{width:'100%',fontSize:10}}>
      <g fill="#a5bacc" stroke="#293d50">
        {Array.from({length:top},(_,i)=><g key={i}><path d={`M30 ${y(i+1)}H300`}/>
          <text stroke="none" x="14" y={y(i+1)+3}>{i+1}</text></g>)}
        {[0,.25,.5,.75,1].map(t=><g key={t}><path d={`M${x(t*end)} 22V142`}/>
          <text stroke="none" textAnchor="middle" x={x(t*end)} y="156">{t*end}</text></g>)}
        <text stroke="none" x="8" y="11">PR</text><text stroke="none" textAnchor="middle" x="165" y="169">Corrected flow · lb/min</text>
      </g>
      {slices.length>0&&<polygon points={[...left,...right].join(' ')} fill="#59a6ff26" stroke="#76baff" strokeDasharray="3 3"/>}
      {slices.map(s=>s.samples.map(([flow,eff])=><circle key={s.pr+'-'+flow} cx={x(flow)} cy={y(s.pr)} r={2} fill="#84beff" opacity={eff}>
        <title>{flow} lb/min · PR {s.pr} · {Math.round(eff*100)}%</title></circle>))}
      <polyline fill="none" stroke="#5ce2bd" strokeWidth="2" points={points.map(row=>[x(row.correctedAirLbMin),y(row.pr)]).join(' ')}/>
      <circle cx={x(p.correctedAirLbMin)} cy={y(p.pr)} r="4" fill={sampled?'white':'#ffc47a'} stroke="#09121e"/>
    </svg>
    <p>{slices.length>0&&<span style={{color:'#84beff'}}>Blue · sampled region</span>}　<span style={{color:'#5ce2bd'}}>Green · full throttle</span></p>
    <input type="range" aria-label="Compressor map RPM" min={0} max={points.length-1} aria-valuetext={p.rpm+" rpm"}
      value={points.indexOf(p)} step={1} onChange={e=>select(points[Number(e.target.value)].rpm)}/>
    <output>{p.rpm} rpm · {p.correctedAirLbMin.toFixed(1)} lb/min · PR {p.pr.toFixed(2)} · {Math.round(p.compressorEff*100)}% {sampled?'interpolated':'estimated'}</output>
  </section>;
}
