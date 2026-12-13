import { useLayoutEffect, useRef, useState } from 'react';
import type { SweepRow } from '../EngineSimulatorV2';

type Sample = SweepRow & { vePct: number; compressorEffPct: number };
type Metric = { [K in keyof Sample]-?: Sample[K] extends number | undefined ? K : never }[keyof Sample];
export type Channel = { key: Metric; colour: string; right?: boolean; dashed?: boolean };
type Props = {
  data: Sample[];
  scaleData: Sample[];
  channels: Channel[];
  reference?: SweepRow[];
  domain: [number, number];
  live: boolean;
  cursor: number;
  onSeek?: (rpm: number) => void;
};

function scale(values: number[]) {
  const low = Math.min(0, ...values);
  const high = Math.max(1, ...values);
  const rough = (high - low) / 5;
  const order = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find(m => m * order >= rough) ?? 10) * order;
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  return { min, max, ticks: Array.from({ length: Math.round((max-min)/step)+1 }, (_,i) => +(min+i*step).toFixed(3)) };
}

// Scale from the complete sweep so the graph doesn't jump as a pull progresses.
export function PerformancePlot({data, scaleData, channels, reference, domain, live, cursor, onSeek}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [size, resize] = useState([720,340]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect;
      if (width && height) resize([width,height]);
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const [width,height] = size;
  const right = channels.some(s=>s.right);
  const x0=44, x1=width-(right?45:24), y0=18, y1=height-32;
  const [lo,hi]=domain;
  const x=(v:number)=>x0+(x1-x0)*(v-lo)/Math.max(.01,hi-lo);
  const axis = (second:boolean) => scale([
    ...channels.filter(s=>!!s.right===second).flatMap(s=>scaleData.map(r=>r[s.key]??0)),
    ...(!second && reference ? reference.map(r=>r.brakeHp):[])
  ]);
  const leftScale=axis(false), rightScale=axis(true);
  function y(v:number,second=false) {
    const {min,max}=second?rightScale:leftScale;
    return y1-(v-min)/(max-min)*(y1-y0);
  }
  const divisions=width<410?2:width<680?4:6;
  const position=(r:SweepRow)=>live?(r.time??0):r.rpm;
  const points=(rows:SweepRow[],key:Metric,second=false)=>rows.map(row=>
    x(position(row)).toFixed(2)+','+y((row as Sample)[key]??0,second).toFixed(2)).join(' ');
  const seek=(event:React.PointerEvent<SVGSVGElement>)=>{
    if (!onSeek) return;
    const fraction=(event.clientX-event.currentTarget.getBoundingClientRect().left-x0)/(x1-x0);
    onSeek(Math.round(lo+Math.min(1,Math.max(0,fraction))*(hi-lo)));
  };
  return <div className="plot" ref={host}>
    <svg width="100%" height="100%" role={onSeek?'slider':'img'} aria-label={live?'Live trace over time':'Dyno curve by engine speed'}
      tabIndex={onSeek?0:undefined} aria-valuemin={onSeek?lo:undefined} aria-valuemax={onSeek?hi:undefined}
      aria-valuenow={onSeek?Math.round(cursor):undefined} aria-valuetext={onSeek?Math.round(cursor)+' rpm':undefined}
      onPointerDown={seek} onPointerMove={e=>{if(e.pointerType==='mouse'||e.buttons)seek(e)}}
      onKeyDown={e=>{
        if(!onSeek)return;
        const step=e.shiftKey?500:50;
        const next=({ArrowLeft:cursor-step,ArrowRight:cursor+step,Home:lo,End:hi} as Record<string,number>)[e.key];
        if(next!=null){e.preventDefault();onSeek(Math.max(lo,Math.min(hi,next)))}
      }}>
      <defs>
        <clipPath id="plot-clip"><rect x={x0-2} y={y0-5} width={Math.max(1,x1-x0+4)} height={Math.max(1,y1-y0+10)}/></clipPath>
        <linearGradient id="power-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={channels[0].colour} stopOpacity=".14"/><stop offset="1" stopColor={channels[0].colour} stopOpacity="0"/>
        </linearGradient>
      </defs>
      {leftScale.ticks.map(v=><g key={v}>
        <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} stroke="#2a4053"/>
        <text x={x0-9} y={y(v)+4} textAnchor="end">{v}</text>
      </g>)}
      {right && rightScale.ticks.map(v=><text key={v} x={x1+9} y={y(v,true)+4} fill={channels.find(s=>s.right)?.colour}>{v}</text>)}
      {Array.from({length:divisions+1},(_,i)=>{
        const v=lo+(hi-lo)*i/divisions;
        return <g key={i}><line x1={x(v)} x2={x(v)} y1={y0} y2={y1} stroke="#2a4053" strokeDasharray="3 4"/>
          <text x={x(v)} y={y1+23} textAnchor="middle">{live?v.toFixed(1):Math.round(v).toLocaleString('en-GB')}</text></g>
      })}
      <g clipPath="url(#plot-clip)">
        {data.length>1&&<polygon fill="url(#power-fill)" points={x(position(data[0]))+','+y1+' '+points(data,channels[0].key)+' '+x(position(data[data.length-1]))+','+y1}/>}
        {reference&&<polyline data-testid="baseline" points={points(reference,'brakeHp')} fill="none" stroke="#bdc9d5" strokeWidth="2.2" strokeDasharray="5 5"/>}
        {channels.map(s=><polyline key={s.key} fill="none" points={points(data,s.key,s.right)} stroke={s.colour} strokeWidth="2.8" strokeLinejoin="round" strokeDasharray={s.dashed?'9 4':undefined}/>)}
        {!live&&<line x1={x(cursor)} x2={x(cursor)} y1={y0} y2={y1} stroke="#bdd1e2" strokeDasharray="4 4"/>}
        {data.length>0&&channels.map(s=>{
          const row=live?data[data.length-1]:data.reduce((p,r)=>Math.abs(r.rpm-cursor)<Math.abs(p.rpm-cursor)?r:p);
          const next=data.find(r=>r.rpm>=cursor), prev=data[next?data.indexOf(next)-1:-1];
          const v=!live&&prev&&next ? (prev[s.key]??0)+((next[s.key]??0)-(prev[s.key]??0))*(cursor-prev.rpm)/(next.rpm-prev.rpm) : row[s.key]??0;
          return <circle key={s.key} cx={x(live?position(row):cursor)} cy={y(v,s.right)} r="4.6" fill={s.colour} stroke="#101f2e" strokeWidth="2"/>;
        })}
      </g>
    </svg>
    <div className="axis-caption">{live?'Time  /  seconds':'Engine speed  /  rpm'}</div>
  </div>;
}
