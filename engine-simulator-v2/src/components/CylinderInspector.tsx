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
  const rotary = plan.layout === 'rotary2';
  const span = rotary ? 270 : 180;
  const order = useMemo(
    () =>
      rotary
        ? firingOrder(plan)
            .map((c) => ({ ...c, firing: c.firing % TAU }))
            .sort((a, b) => a.firing - b.firing)
        : firingOrder(plan),
    [plan],
  );
  const first = rotary ? order.findIndex((c) => c.index === 0) : 0;
  const displayedOrder = first > 0 ? [...order.slice(first), ...order.slice(0, first)] : order;
  const probe = useMemo(() => (rotary ? null : createCylinderProbe(plan, config)), [plan, config]);
  const current = selected === null ? null : plan.cylinders[selected];
  const twoStroke = plan.cycle === TAU;
  const hotBulb = config.applicationType === 'boat' && config.marineCombustion === 'hot_bulb';
  const paired = order.length === 2 && order[0].firing === order[1].firing;
  const strokes = rotary ? ['Intake', 'Compression', 'Power', 'Exhaust'] : twoStroke ? twoStrokes : fourStrokes;
  const timing = rotary
    ? 'Tracked face · illustrative port timing'
    : twoStroke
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
        const active = firing ? lastIgnition(order, rotary ? TAU : plan.cycle, angle, live.advance) : -1;
        for (const c of order) {
          const btn = buttons.current[c.index];
          const lit = Math.abs(c.firing - active) < 1e-8;
          if (btn && btn.hasAttribute('data-fired') !== lit) btn.toggleAttribute('data-fired', lit);
        }
        if (!current || !strip.current) return;
        const localDeg = (((angle + current.throwPhase) % plan.cycle) * 360) / TAU;
        const data = probe
          ? probe(current, angle, rpm)
          : {
              localDeg,
              phase: strokes[Math.floor(localDeg / span) % 4],
              positionMm: 0,
              speedMps: 0,
              inletMm: null,
              exhaustMm: null,
            };
        const percent = (100 * data.localDeg) / (span * strokes.length);
        strip.current.style.setProperty('--ci-position', percent + '%');
        const stage = Math.floor(data.localDeg / span);
        for (let i = 0; i < strokes.length; i++) {
          const item = strip.current.children[i];
          if (item.hasAttribute('data-active') !== (i === stage)) item.toggleAttribute('data-active', i === stage);
        }
        setLabel(phase.current, data.phase + ' · ' + data.localDeg.toFixed(0) + '°');
        setLabel(position.current, rotary ? (data.localDeg / 3).toFixed(1) : data.positionMm.toFixed(1));
        setLabel(speed.current, rotary ? Math.round(rpm / 3).toLocaleString() : Math.abs(data.speedMps).toFixed(2));
        if (data.inletMm !== null) setLabel(inlet.current, data.inletMm.toFixed(2));
        if (data.exhaustMm !== null) setLabel(exhaust.current, data.exhaustMm.toFixed(2));
        if (!hotBulb)
          setLabel(spark.current, (config.dieselId?'Combustion ':'Spark ') + Math.abs(live.advance).toFixed(1) + '° ' + (live.advance >= 0 ? 'BTDC' : 'ATDC'));
      },
    }),
    [order, probe, current, plan.cycle, strokes, hotBulb, config.dieselId],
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
    <section className="ew-ci" aria-label={rotary ? 'Rotor inspection' : 'Cylinder inspection'}>
      <div className="ew-ci-order">
        <span>{paired ? 'Paired firing' : 'Firing order'}</span>
        <div
          className="ew-ci-buttons"
          role="group"
          aria-label={rotary ? 'Select a rotor in firing order' : 'Select a cylinder in firing order'}
        >
          {displayedOrder.map((c) => (
            <button
              type="button"
              key={c.index}
              ref={(el) => {
                buttons.current[c.index] = el;
              }}
              title={
                rotary
                  ? 'Inspect rotor ' + (c.index + 1)
                  : 'Inspect cylinder ' +
                    (c.index + 1) +
                    ' · compression top dead centre at ' +
                    ((c.firing * 360) / TAU).toFixed(1) +
                    '°'
              }
              aria-label={(rotary ? 'Inspect rotor ' : 'Inspect cylinder ') + (c.index + 1)}
              aria-pressed={current?.index === c.index}
              onClick={() => onSelect(c.index === current?.index ? null : c.index)}
            >
              {c.index + 1}
            </button>
          ))}
        </div>
        <small>
          <i />
          {config.dieselId?'Last combustion':'Last ignition'}
        </small>
      </div>
      {current &&
        detailHost &&
        createPortal(
          <div className="ew-ci-detail">
            <div className="ew-ci-heading">
              <strong>
                {rotary ? 'Rotor' : 'Cylinder'} {current.index + 1}
              </strong>
              <span
                ref={phase}
                title={
                  rotary ? 'Shaft angle from intake on this face' : 'Local angle from this cylinder’s compression top dead centre'
                }
              />
              <button type="button" onClick={() => onSelect(null)}>
                Close
              </button>
            </div>
            <div
              className="ew-ci-phases"
              ref={strip}
              role="group"
              aria-label={rotary ? 'Pause at the middle of a chamber phase' : 'Pause at the middle of a stroke'}
            >
              {strokes.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  data-phase={name === 'Power' ? 'Expansion' : name}
                  onClick={() => seek((i + 0.5) * span - (rotary ? 540 : 0))}
                  title={'Pause at ' + (i + 0.5) * span + (rotary ? '° on this face' : '° in this cylinder')}
                >
                  {name}
                </button>
              ))}
            </div>
            <dl className="ew-ci-metrics">
              {rotary ? (
                <>
                  <div>
                    <dt>Face rotation</dt>
                    <dd>
                      <b ref={position} />°
                    </dd>
                  </div>
                  <div>
                    <dt>Rotor speed</dt>
                    <dd>
                      <b ref={speed} /> rpm
                    </dd>
                  </div>
                </>
              ) : (
                <>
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
                </>
              )}
            </dl>
            <div className="ew-ci-links">
              <button type="button" title="Pause at compression top dead centre" onClick={() => seek(0)}>
                {rotary ? 'Peak compression' : 'Compression TDC'}
              </button>
              {!hotBulb && (
                <button
                  type="button"
                  ref={spark}
                  title={config.dieselId?'Pause at the estimated start of combustion':'Pause at the configured ignition angle'}
                  onClick={() => seek(-latest.current.advance)}
                />
              )}
              <span>
                {hotBulb ? 'Hot-bulb ignition · ' : ''}
                {timing}
              </span>
            </div>
          </div>,
          detailHost,
        )}
    </section>
  );
});
export default CylinderInspector;
