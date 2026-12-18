import type {SimConfig} from '../EngineSimulatorV2';
import {swapIdeas,swaps,axle,boxes,fit,hasAuto,isMatched,matched,pairings,setup,speedMph,types,type Transmission} from '../lib/transmissions';

export function TransmissionPanel({config,change,drive,choose}:{config:SimConfig;choose:(name:string)=>void;change:(t:Transmission)=>void;drive:()=>void}){
  const t=setup(config),b=boxes[t.id],linked=pairings(config),reference=isMatched(t);
  const ideas=swapIdeas(t.origin).filter(id=>!linked.includes(id));
  const variable=b.kind==='cvt',rpm=config.redline;
  const adjusted=t.finalDrive!==b.final||t.wheelRadius!==b.radius||t.massKg!==b.mass;
  const rows=b.gears.map((ratio,i)=>{
    const final=axle(b,t.finalDrive,i+1);
    return {ratio,final,mph:speedMph(rpm,final*ratio,t.wheelRadius)};
  });
  const maximum=rows[rows.length-1].mph;
  const options=(ids:string[])=>ids.map(id=>{
    const box=boxes[id];
    return <option value={id} key={id}>{box.name} · {box.kind==='cvt'?'CVT':box.gears.length+'-speed'}</option>;
  });
  const slider=(key:'finalDrive'|'wheelRadius'|'massKg',label:string,min:number,max:number,step:number,value:string)=>
    <label className="tx-range">{label}<output>{value}</output>
      <input type="range" aria-label={label} {...{min,max,step}} value={t[key]} onChange={e=>change({...t,[key]:+e.target.value})}/>
    </label>;
  return <section className="tx">
    <div className="tx-title"><b>Engine pairing</b><small>{reference?adjusted?'Modified pairing':'Reference gearbox':linked.includes(t.id)?'Suggested gearbox':'Custom swap'}</small></div>
    <select aria-label="Engine pairing" value={t.origin} onChange={e=>choose(e.target.value)}>
      {!matched.has(t.origin)&&<option value={t.origin}>{t.origin||'Custom engine'}</option>}
      {[...matched].sort(([a],[b])=>a.localeCompare(b)).map(([name,ids])=>
        <option key={name} value={name}>{name} · {boxes[ids[0]].name.split(' · ')[0]}</option>)}
    </select>
    <div className="tx-title"><b>Gearbox</b><small>Swaps keep tyres and mass</small></div>
    <select aria-label="Gearbox" value={t.id} onChange={e=>change(fit(config,e.target.value))}>
      <optgroup label={matched.has(t.origin)?'Matched to engine':'Suggested for this engine'}>{options(linked)}</optgroup>
      {ideas.length>0&&<optgroup label="Try with this engine">{options(ideas)}</optgroup>}
      <optgroup label="Popular swaps">{options(swaps.filter(id=>!linked.includes(id)&&!ideas.includes(id)))}</optgroup>
      {Object.entries(types).map(([kind,label])=>{
        const ids=Object.keys(boxes).filter(id=>!linked.includes(id)&&!swaps.includes(id)&&!ideas.includes(id)&&boxes[id].kind===kind);
        return ids.length?<optgroup key={kind} label={label+' swaps'}>{options(ids)}</optgroup>:null;
      })}
    </select>
    <div className="tx-title"><span>{types[b.kind]}{!variable&&' · '+Math.round(b.shift*1000)+' ms'}</span>
      {hasAuto(b)&&<div className="tx-mode">{['Manual','Auto'].map((label,i)=>
        <button key={label} aria-pressed={t.automatic===!!i} onClick={()=>change({...t,automatic:!!i})}>{label}</button>)}</div>}
    </div>
    <details className="fold"><summary>Compare swaps at 70 mph</summary>
      <p>Same tyres and engine limit. Swap final drives are editable examples. Each box uses its starting final drive unless selected. Speeds assume full engagement.</p>
      <table><thead><tr><th>Fit gearbox</th><th>Top rpm</th><th>2nd max</th></tr></thead>
        <tbody>{[...new Set([...linked,...ideas,...swaps,t.id])].map(id=>{
          const box=boxes[id], gear=box.gears.length,fd=id===t.id?t.finalDrive:box.final;
          if(box.kind==='cvt')return null;
          const top=box.gears[gear-1]*axle(box,fd,gear);
          return <tr key={id}><td><button aria-pressed={id===t.id} onClick={()=>change(fit(config,id))} disabled={id===t.id}>{box.name}</button></td>
            <td>{Math.round(70/speedMph(1,top,t.wheelRadius))}</td>
            <td>{Math.round(speedMph(rpm,box.gears[1]*fd,t.wheelRadius))} mph</td></tr>
        })}</tbody>
      </table>
    </details>
    <div className="tx-data">
      <div className="tx-title"><strong>{variable?'Ratio range':'Shift points'}</strong><span>At {rpm.toLocaleString('en-GB')} rpm</span></div>
      <svg viewBox="0 0 360 102" role="img" aria-label="Road speed versus engine speed at full engagement">
        {[12,48,84].map(y=><path key={y} d={'M 5 '+y+' H 355'} stroke="currentColor" opacity=".18" strokeDasharray="3 3"/>)}
        {variable?<path d={'M5 84 L'+(5+350*rows[0].mph/maximum)+' 12 H355 Z'} fill="#5ce2bd26" stroke="#5ce2bd"/>:
          rows.map(({mph},i)=>{
            const prev=rows[i-1]?.mph??0;
            const x=5+350*mph/maximum,y=84-72*prev/mph;
            return <g key={i}><path d={'M'+(5+350*prev/maximum)+' '+y+' L'+x+' 12'} stroke="#5ce2bd" strokeWidth="2.4"/>
              {i>0&&<path d={'M'+(5+350*prev/maximum)+' 12 V'+y} stroke="#7bbaff" strokeDasharray="2 2"/>}
              <text x={x-2} y="100" fill="currentColor" fontSize="11" textAnchor="end">{Math.round(mph)}</text></g>
          })}
      </svg>
      <table><thead><tr><th>Gear</th><th>Ratio</th><th>Final</th><th>mph</th>{!variable&&<th>Next rpm</th>}</tr></thead>
        <tbody>{rows.map((row,i)=><tr key={i}><td>{variable?i?'High':'Low':i+1}</td><td>{row.ratio.toFixed(3)}</td>
          <td>{row.final.toFixed(3)}</td><td>{row.mph.toFixed(1)}</td>
          {!variable&&<td>{rows[i+1]?Math.round(rpm*row.mph/rows[i+1].mph).toLocaleString('en-GB'):'—'}</td>}</tr>)}</tbody>
      </table>
      <p>{variable?'Drive varies the ratio continuously with road speed and throttle.':b.highFinal?'Fifth and sixth use a different final drive. ':t.id==='s2k'?'Final includes the 1.16 primary reduction. ':''} Speeds assume full engagement and exclude drag and power limits.</p>
    </div>
    <div className="tx-action"><button onClick={()=>change(setup(config,{id:linked[0]}))}>Restore pairing</button><button onClick={drive}>Open Drive →</button></div>
    {slider('finalDrive',b.highFinal?'Final drive · 1–4':'Final drive',2,6,.001,t.finalDrive.toFixed(3))}
    {slider('wheelRadius','Rolling radius',.22,.65,.001,Math.round(t.wheelRadius*1000)+' mm')}
    {slider('massKg','Vehicle mass',500,Math.max(3500,b.mass*2,t.massKg),10,t.massKg.toLocaleString('en-GB')+' kg')}
    <p>{b.source?<a href={b.source} target="_blank" rel="noreferrer">Gearing reference ↗</a>:'Illustrative gearing.'} Shift timing, vehicle mass and tyre radius are estimates. Swaps simulate ratios and controls without checking physical fit.</p>
  </section>;
}
