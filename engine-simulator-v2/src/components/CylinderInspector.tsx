import { createPortal } from 'react-dom';
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import type { SimConfig } from '../EngineSimulatorV2';
import { TAU, type AssemblyPlan } from '../lib/engineAssembly';
import { createCylinderProbe, engineAngleFor, firingOrder, fourStrokes, lastIgnition, twoStrokes } from '../lib/cylinderInspection';
import './cylinder-inspector.css';

export type CylinderInspectorHandle = {
  sample(angleRad: number, rpm: number, firing: boolean, advanceDeg: number): void;
};
type Props = {
  config: SimConfig;
  plan: AssemblyPlan;
  selected: number | null;
  detailHost: HTMLElement | null;
  onSelect: (index: number | null) => void;
  onSeek: (angleDegrees: number) => void;
};

function setLabel(node: HTMLElement | null, value: string) {
  if (node && node.textContent !== value) node.textContent = value;
}

const CylinderInspector = forwardRef<CylinderInspectorHandle, Props>(function CylinderInspector(
  { config, plan, selected, detailHost, onSelect, onSeek },
  ref,
) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const phase = useRef<HTMLSpanElement>(null);
  const position = useRef<HTMLElement>(null);
  const speed = useRef<HTMLElement>(null);
  const inlet = useRef<HTMLElement>(null);
  const exhaust = useRef<HTMLElement>(null);
  const spark = useRef<HTMLButtonElement>(null);
  const order = useMemo(() => firingOrder(plan), [plan]);
  const probe = useMemo(() => createCylinderProbe(plan, config), [plan, config]);
  const current = selected === null ? null : plan.cylinders[selected];
  const twoStroke = plan.cycle === TAU;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const paired = order.length === 2 && order[0].firing === order[1].firing;
  const strokes = twoStroke ? twoStrokes : fourStrokes;
  const timing = twoStroke
    ? 'Illustrative port timing'
    : config.sleeveValves
      ? 'Illustrative sleeve timing'
      : config.valvesPerCylinder === 1
        ? 'Transfer ports · exhaust valve'
        : config.acousticVtcMode === 'auto'
          ? 'Base timing · no automatic advance'
          : config.valveEvents
            ? 'Configured events · estimated lift curve'
            : 'Estimated valve timing';
  const latest = useRef({ angle: 0, rpm: 0, firing: false, advance: 0 });

  // Sample in the existing render loop. The model keeps running while only
  // the small readouts and event markers change, with no React state writes.
  const handle = useMemo<CylinderInspectorHandle>(
    () => ({
      sample(angle, rpm, firing, advanceDeg) {
        const live = latest.current;
        live.angle = angle;
        live.rpm = rpm;
        live.firing = firing;
        live.advance = hotBulb || !Number.isFinite(advanceDeg) ? 0 : advanceDeg;
        const active = firing ? lastIgnition(order, plan.cycle, angle, live.advance) : -1;
        for (const c of order) {
          const btn = buttons.current[c.index];
          const lit = Math.abs(c.firing - active) < 1e-8;
          if (btn && btn.hasAttribute('data-fired') !== lit) btn.toggleAttribute('data-fired', lit);
        }
        if (!current || !strip.current) return;
        const data = probe(current, angle, rpm);
        const percent = (100 * data.localDeg) / (180 * strokes.length);
        strip.current.style.setProperty('--ci-position', percent + '%');
        const stage = Math.floor(data.localDeg / 180);
        for (let i = 0; i < strokes.length; i++) {
          const item = strip.current.children[i];
          if (item.hasAttribute('data-active') !== (i === stage)) item.toggleAttribute('data-active', i === stage);
        }
        setLabel(phase.current, data.phase + ' · ' + data.localDeg.toFixed(0) + '°');
        setLabel(position.current, data.positionMm.toFixed(1));
        setLabel(speed.current, Math.abs(data.speedMps).toFixed(2));
        if (data.inletMm !== null) setLabel(inlet.current, data.inletMm.toFixed(2));
        if (data.exhaustMm !== null) setLabel(exhaust.current, data.exhaustMm.toFixed(2));
        if (!hotBulb)
          setLabel(spark.current, 'Spark ' + Math.abs(live.advance).toFixed(1) + '° ' + (live.advance >= 0 ? 'BTDC' : 'ATDC'));
      },
    }),
    [order, probe, current, plan.cycle, strokes, hotBulb],
  );
  useImperativeHandle(ref, () => handle, [handle]);
  useLayoutEffect(() => {
    // Switching cylinders on a frozen model must update without another frame.
    const { angle, rpm, firing, advance } = latest.current;
    handle.sample(angle, rpm, firing, advance);
  }, [handle, detailHost]);

  const seek = (degrees: number) => {
    if (current) onSeek(engineAngleFor(plan, current, degrees));
  };
  return (
    <section className="ew-ci" aria-label="Cylinder inspection">
      <div className="ew-ci-order">
        <span>{paired ? 'Paired firing' : 'Firing order'}</span>
        <div className="ew-ci-buttons" role="group" aria-label="Select a cylinder in firing order">
          {order.map((c) => (
            <button
              type="button"
              key={c.index}
              ref={(el) => {
                buttons.current[c.index] = el;
              }}
              title={
                'Inspect cylinder ' + (c.index + 1) + ' · compression top dead centre at ' + ((c.firing * 360) / TAU).toFixed(1) + '°'
              }
              aria-label={'Inspect cylinder ' + (c.index + 1)}
              aria-pressed={current?.index === c.index}
              onClick={() => onSelect(c.index === current?.index ? null : c.index)}
            >
              {c.index + 1}
            </button>
          ))}
        </div>
        <small>
          <i />
          Last ignition
        </small>
      </div>
      {current && detailHost && createPortal(
        <div className="ew-ci-detail">
          <div className="ew-ci-heading">
            <strong>Cylinder {current.index + 1}</strong>
            <span ref={phase} title="Local angle from this cylinder’s compression top dead centre" />
            <button type="button" onClick={() => onSelect(null)}>
              Close
            </button>
          </div>
          <div className="ew-ci-phases" ref={strip} role="group" aria-label="Pause at the middle of a stroke">
            {strokes.map((name, i) => (
              <button
                key={name}
                type="button"
                data-phase={name}
                onClick={() => seek(i * 180 + 90)}
                title={'Pause at ' + (i * 180 + 90) + '° in this cylinder'}
              >
                {name}
              </button>
            ))}
          </div>
          <dl className="ew-ci-metrics">
            <div>
              <dt title="Piston travel from top dead centre">Below TDC</dt>
              <dd>
                <b ref={position} /> mm
              </dd>
            </div>
            <div>
              <dt title="Instantaneous piston speed at the displayed RPM, independent of animation speed">Piston speed</dt>
              <dd>
                <b ref={speed} /> m/s
              </dd>
            </div>
            {twoStroke || config.sleeveValves ? (
              <div>
                <dt>Gas exchange</dt>
                <dd>{twoStroke ? 'Piston ports' : 'Sleeve valves'}</dd>
              </div>
            ) : (
              <>
                {config.valvesPerCylinder > 1 && (
                  <div>
                    <dt>Intake lift</dt>
                    <dd>
                      <b ref={inlet} /> mm
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Exhaust lift</dt>
                  <dd>
                    <b ref={exhaust} /> mm
                  </dd>
                </div>
              </>
            )}
          </dl>
          <div className="ew-ci-links">
            <button type="button" title="Pause at compression top dead centre" onClick={() => seek(0)}>
              Compression TDC
            </button>
            {!hotBulb && (
              <button
                type="button"
                ref={spark}
                title="Pause at the configured ignition angle"
                onClick={() => seek(-latest.current.advance)}
              />
            )}
            <span>
              {hotBulb ? 'Hot-bulb ignition · ' : ''}
              {timing}
            </span>
          </div>
        </div>, detailHost
      )}
    </section>
  );
});
export default CylinderInspector;
