import { useEffect, useRef, type ReactNode } from 'react';
import { clamp } from '../lib/engineAudioPrimitives';
import {boxes,count,hasAuto,type Transmission} from "../lib/transmissions";
import { gearRatio, type RoadState, coupledRpm } from '../lib/roadLoad';
function Dial({
  value,
  min,
  max,
  step,
  unit,
  label,
  colour,
  warning,
  digits = 0,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
  colour: string;
  warning?: number;
  digits?: number;
}) {
  const angle = (n: number) => -132 + 264 * clamp((n - min) / (max - min), 0, 1);
  const pt = (n: number, r: number) => {
    const a = (angle(n) * Math.PI) / 180;
    return [120 + Math.sin(a) * r, 119 - Math.cos(a) * r];
  };
  const arc = (a: number, b: number) =>
    'M' + pt(a, 102) + ' A102 102 0 ' + (angle(b) - angle(a) > 180 ? 1 : 0) + ' 1 ' + pt(b, 102);
  const c = warning && value >= warning ? '#ff8072' : colour;
  const ticks = Math.round((max - min) / step) * 4;
  return (
    <svg viewBox="0 0 240 222" role="img" aria-label={label + ' ' + value.toFixed(digits) + ' ' + unit}>
      <circle cx="120" cy="119" r="100" fill="#0b1825" />
      <g fill="none" strokeWidth="6">
        <path d={arc(min, max)} stroke="#273e52" />
        {warning && <path d={arc(warning, max)} stroke="#bd4a47" />}
        {value !== 0 && <path d={arc(Math.min(value, 0), Math.max(value, 0))} stroke={c} />}
      </g>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const n = min + (i * step) / 4,
          [x, y] = pt(n, 76);
        return (
          <g key={i}>
            <path
              d={'M' + pt(n, 95) + ' L' + pt(n, i % 4 ? 91 : 85)}
              stroke={i % 4 ? '#557086' : '#c4d7e4'}
              strokeWidth={i % 4 ? 1 : 1.8}
            />
            {!(i % 4) && (
              <text x={x} y={y + 4} fontSize="11" textAnchor="middle" fill="#bdd0df">
                {n}
              </text>
            )}
          </g>
        );
      })}
      <path d="M116 118 L120 23 L124 118Z" transform={'rotate(' + angle(value) + ' 120 119)'} fill={c} />
      <circle cx="120" cy="119" r="8" fill="#2d4859" stroke={c} strokeWidth="3" />
      <g textAnchor="middle">
        <text x="120" y="161" fill="white" fontWeight="700" fontSize="28">
          {value.toFixed(digits)}
        </text>
        <text x="120" y="180" fontSize="11" fill={c}>
          {unit}
        </text>
        <text x="120" y="212" fontSize="11" fontWeight="600" letterSpacing="1.2" fill="#adbfce">
          {label}
        </text>
      </g>
    </svg>
  );
}
type Props = {
  rpm: number;
  redline: number;
  pressure: number;
  maxBoost: number;
  car: boolean;
  marine: boolean;
  neutral?: boolean;
  propLoad?: number;
  setNeutral?: (neutral:boolean)=>void;
  road?: RoadState;
  transmission:Transmission;
  openTransmission:()=>void;
  mode:(automatic:boolean)=>void;
  gear: (i: number) => void;
  shift: boolean;
  brake: (value: number) => void;
  loadControl?: boolean;
  throttle: number;
  pedal: (n: number) => void;
  active: boolean;
  children: ReactNode;
  limit: boolean;
  running: boolean;
};
export function Drive(p: Props) {
  const road = p.road,
    gear = road?.gear ?? -1;
  const box=boxes[p.transmission.id], top=count(box), variable=box.kind==='cvt';
  const allowed = (g: number) =>
    !p.shift && g >= -1 && g <= top && (!road || g <= 0 || coupledRpm({ ...road, gear: g }) <= p.redline - 100);
  const gasButton = useRef<number | null>(null);
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => {
    if (!p.active) return;
    let gas = false,
      braking = false;
    function release() {
      if (gas || gasButton.current !== null) latest.current.pedal(0);
      gasButton.current = null;
      if (braking) latest.current.brake(0);
      gas = braking = false;
    }
    const down = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement &&
          e.target.matches('input:not([type=range]):not([type=checkbox]),select,textarea,[contenteditable]'))
      )
        return;
      const a = latest.current,
        g = a.road?.gear ?? -1;
      if (e.code === 'KeyW') {
        gas = true;
        a.pedal(1);
      }
      if (e.code === 'KeyS' && a.road) {
        braking = true;
        a.brake(1);
      }
      if(a.marine && !e.repeat && (e.code==='KeyN'||e.code==='KeyG'))a.setNeutral?.(e.code==='KeyN');
      if (!a.car || a.shift || e.repeat) return;
      if (e.code === 'KeyE' && g < count(boxes[a.transmission.id])) a.gear(Math.max(1, g + 1));
      if (e.code === 'KeyQ' && g > 0) a.gear(g - 1);
      if (/^Digit[0-9]$/.test(e.code)) a.gear(+e.code.slice(-1));
    };
    function up(e: KeyboardEvent) {
      if (gas && e.code === 'KeyW') {
        gas = false;
        latest.current.pedal(0);
      }
      if (braking && e.code === 'KeyS') {
        braking = false;
        latest.current.brake(0);
      }
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      release();
    };
  }, [p.active]);
  const step = p.redline <= 2200 ? 250 : p.redline <= 3300 ? 500 : p.redline > 10000 ? 2000 : 1000;
  const scale = Math.ceil((p.redline + step * 0.15) / step) * step;
  const pressure = Math.round(p.pressure * 10) / 10;
  const boostMax = Math.max(15, Math.ceil((p.maxBoost + 1) / 5) * 5);
  const speed = (road?.speed ?? 0) * 2.23694;
  function lift() {
    if (gasButton.current !== null) {
      gasButton.current = null;
      p.pedal(0);
    }
  }
  return (
    <section className="cockpit">
      <div className="dial-row">
        <Dial
          value={p.rpm}
          min={0}
          max={scale}
          step={step}
          label="ENGINE SPEED"
          unit="rpm"
          warning={p.redline}
          colour="#5ce2bd"
        />
        <div className="gear-window">
          <small>{p.car ? 'GEAR' : 'DRIVE'}</small>
          <strong>{!p.car ? (p.marine ? (p.neutral?'N':'P') : '–') : gear === -1 ? '–' : gear ? variable?'D':gear : 'N'}</strong>
          <span>
            {!p.running
              ? 'Paused'
              : p.limit
                ? 'Limiter'
                : p.shift
                  ? 'Shifting'
                  : p.marine
                    ? (p.neutral?'Neutral':'Propeller')
                    : !road
                      ? 'Bench'
                      : gear
                        ? gearRatio(road).toFixed(3) + ' ∶ 1'
                        : 'Neutral'}
          </span>
          {road && <b>{speed.toFixed(0)} mph</b>}
        </div>
        {p.marine && p.propLoad!==undefined ?
          <Dial value={100*p.propLoad} min={0} max={150} step={25} label="PROP LOAD" unit="%"
            warning={100} colour="#81bcff"/> :
        <Dial
          value={pressure}
          min={-15}
          max={boostMax}
          step={5}
          digits={1}
          label={pressure < 0 ? 'VACUUM' : 'BOOST'}
          unit="psi"
          colour={pressure < 0 ? '#81bcff' : '#ffbf68'}
        />}
      </div>
      {p.car && (
        <>
        <div className="drive-box">
          <button aria-label="Transmission" onClick={p.openTransmission}>Transmission · {box.name} ↗</button>
          {hasAuto(box)&&<div className="tx-mode">{['Manual','Auto'].map((label,i)=>
            <button key={label} aria-pressed={(road?.automatic??p.transmission.automatic)===!!i} onClick={()=>p.mode(!!i)}>{label}</button>)}</div>}
        </div>
        <div className="shifter" aria-label="Gear selection" style={{gridTemplateColumns:'1.65fr repeat('+(top+1)+',minmax(0,1fr))'}}>
          {Array.from({length:top+2},(_,i)=>i-1).map((i) => (
            <button
              key={i}
              aria-label={i === -1 ? 'Test bench' : i ? variable?'CVT drive':'Gear ' + i : 'Neutral'}
              aria-pressed={gear === i}
              disabled={!allowed(i)}
              onClick={() => p.gear(i)}
            >
              {i === -1 ? 'Bench' : i ? variable?'D':i : 'N'}
            </button>
          ))}
        </div></>
      )}
      <div className="pedals">
        <label>
          {p.loadControl ? "Load" : "Throttle"}
          <input
            aria-label={p.loadControl ? "Load" : "Throttle"}
            type="range"
            min="0"
            max="100"
            value={Math.round(p.throttle * 100)}
            onChange={(e) => p.pedal(+e.target.value / 100)}
          />
          <b>{Math.round(p.throttle * 100)}%</b>
        </label>
        <button
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            gasButton.current = e.pointerId;
            p.pedal(1);
          }}
          onLostPointerCapture={lift}
          onPointerUp={lift}
          onPointerCancel={lift}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              gasButton.current = 0;
              p.pedal(1);
            }
          }}
          onKeyUp={lift}
          onBlur={lift}
        >
          {p.loadControl ? "Hold full load" : "Hold full throttle"}
        </button>
        {p.car && (
          <>
            <label>
              Brake
              <input
                aria-label="Road brake"
                type="range"
                min="0"
                max="100"
                disabled={!road}
                value={Math.round((road?.brake ?? 0) * 100)}
                onChange={(e) => p.brake(+e.target.value / 100)}
              />
              <b>{Math.round((road?.brake ?? 0) * 100)}%</b>
            </label>
            <div className="paddles">
              <button disabled={gear < 1 || !allowed(gear - 1)} onClick={() => p.gear(gear - 1)}>
                {variable?'N':'− Down'}
              </button>
              <button disabled={!allowed(gear + 1)} onClick={() => p.gear(Math.max(1, gear + 1))}>
                {variable?'D':'+ Up'}
              </button>
            </div>
          </>
        )}
      </div>
      {p.marine && <small className="key-hint">W throttle　 N neutral　 G in gear</small>}
      {p.car && <small className="key-hint">W throttle　 S brake　 {variable?'0 neutral　 1 drive':'Q / E shift　 0 neutral　 1–'+top+' gears'}</small>}
      {p.children}
    </section>
  );
}
