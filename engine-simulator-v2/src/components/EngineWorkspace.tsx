import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SimConfig } from '../EngineSimulatorV2';
import { EngineStartCycle } from '../lib/engineStartCycle.js';
import { planAssembly, TAU, valveLayout, type PartId } from '../lib/engineAssembly';
import { createEngineAssembly, type AssemblyView, type AssemblyAppearance } from '../lib/engineAssemblyScene';
import './engine-workspace.css';

type Props = {
  config: SimConfig;
  rpm: number;
  shaftSignal: number;
  running: boolean;
  startCommand?: { action: string; serial: number };
  onToggleRunning: () => void;
};
type StoredAppearance = Record<string, AssemblyAppearance>;
const finishKey = 'apex-engine-finishes-v1';
const defaultAppearance: AssemblyAppearance = { colour: '#9b3535', cover: 'ribbed' };
const periodAppearance: AssemblyAppearance = { colour: '#9ba7ae', cover: 'classic' };
const colours = [
  ['Oxide red', '#9b3535'],
  ['Graphite', '#343c45'],
  ['Bare alloy', '#9ba7ae'],
  ['Racing green', '#285b49'],
  ['Cobalt', '#305f94'],
  ['Warm ivory', '#c4b899'],
];
const hardwareKeys: (keyof SimConfig)[] = [
  'acousticVtcMode',
  'airCleaner',
  'applicationType',
  'blowerType',
  'bore',
  'camDrive',
  'camOverlapDeg',
  'carbSecondary',
  'catalyst',
  'engineCycle',
  'engineLayout',
  'exhaustCrossover',
  'exhaustType',
  'headerType',
  'icCoreSize',
  'induction',
  'injectionType',
  'intakeCamAdvanceDeg',
  'intakeType',
  'intercoolerType',
  'marineCombustion',
  'marineExhaust',
  'marineFiring',
  'marineOutlet',
  'planeExhaust',
  'propellerBlades',
  'propellerEnabled',
  'propellerRatio',
  'runnerLength',
  'silencerCount',
  'silencerVolumeL',
  'sleeveValves',
  'stroke',
  'superchargerDriveRatio',
  'tailpipeLengthM',
  'turbineAR',
  'turboArchitecture',
  'turboBearing',
  'turboCount',
  'turboFamily',
  'v8Crank',
  'valveEvents',
  'valvesPerCylinder',
  'valvetrainLayout',
  'visualModel',
];

export default function EngineWorkspace({ config, rpm, shaftSignal, running, startCommand, onToggleRunning }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const degrees = useRef<HTMLOutputElement>(null);
  const rpmDisplay = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<AssemblyView['mode']>('assembled');
  const valveFrame = useRef(0);
  const [valveView, setValveView] = useState(false);
  const [internals, setInternals] = useState(false);
  const [cut, setCut] = useState(0.5);
  const [axis, setAxis] = useState<'x' | 'z'>('x');
  const [explode, setExplode] = useState(0.7);
  const [speed, setSpeed] = useState(0.02);
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden, setHidden] = useState<Set<PartId>>(() => new Set());
  const [selected, setSelected] = useState<PartId | null>(null);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({ triangles: 0, calls: 0 });
  const [expanded, setExpanded] = useState(false);
  const [finishes, setFinishes] = useState<StoredAppearance>(() => {
    try {
      return JSON.parse(localStorage.getItem(finishKey) ?? '{}');
    } catch {
      return {};
    }
  });
  const identity = config.gameMeta?.name ?? 'Custom engine';
  const savedFinish = finishes?.[identity];
  const baseAppearance = config.visualModel?.style === 'period' ? periodAppearance : defaultAppearance;
  const appearance: AssemblyAppearance = {
    colour: savedFinish && /^#[0-9a-f]{6}$/i.test(savedFinish.colour) ? savedFinish.colour : baseAppearance.colour,
    cover: savedFinish && ['ribbed', 'smooth', 'classic'].includes(savedFinish.cover) ? savedFinish.cover : baseAppearance.cover,
  };
  const key = useMemo(() => JSON.stringify(hardwareKeys.map((k) => config[k])), [config]);
  // Runtime changes update a ref; only hardware/finish changes rebuild geometry.
  const plan = useMemo(() => planAssembly(config), [key, identity]);
  const seats = useMemo(() => valveLayout(config), [key]);
  const intakeValves = useMemo(() => seats.filter((s) => s.inlet).length, [seats]);
  const live = useRef({ rpm, shaftSignal, running, paused, speed, startCommand, config });
  live.current = { rpm, shaftSignal, running, paused, speed, startCommand, config };
  const hiddenParts = useMemo(
    () =>
      valveView
        ? new Set(plan.parts.filter((p) => p.id !== 'head' && p.id !== 'valvetrain').map((p) => p.id))
        : internals
          ? new Set(plan.parts.filter((part) => !['crank', 'pistons', 'valvetrain'].includes(part.id)).map((part) => part.id))
          : hidden,
    [plan, hidden, internals, valveView],
  );
  const inspection = useMemo<AssemblyView>(
    () => ({
      mode: valveView ? 'assembled' : mode,
      cut,
      axis,
      explode,
      hidden: hiddenParts,
      selected,
      inspectCaseAngle: valveView ? valveFrame.current : undefined,
    }),
    [mode, cut, axis, explode, hiddenParts, selected, valveView],
  );
  const view = useRef(inspection);
  view.current = inspection;
  const commands = useRef<{
    reset?: () => void;
    preset?: (view: 'front' | 'side' | 'top') => void;
    step?: () => void;
    seek?: (degrees: number) => void;
    valves?: () => void;
    leaveValves?: () => void;
    focus?: (part: PartId) => void;
  }>({});
  const workspace = useRef<{
    rebuild: (nextConfig: SimConfig, nextAppearance: AssemblyAppearance) => void;
    colour: (colour: string) => void;
  } | null>(null);

  function finish(change: Partial<AssemblyAppearance>) {
    setFinishes((current) => {
      const next = { ...current, [identity]: { ...appearance, ...change } };
      try {
        localStorage.setItem(finishKey, JSON.stringify(next));
      } catch {
        /* Cosmetic settings can remain session-only. */
      }
      return next;
    });
  }
  useEffect(() => {
    // Keep inspection choices across hardware swaps, unless the selected part no longer exists.
    if (selected && !plan.parts.some((p) => p.id === selected)) setSelected(null);
    if (valveView && (config.engineCycle === 'two' || config.sleeveValves)) leaveValves();
    if (!internals && plan.parts.every((p) => hidden.has(p.id))) setHidden(new Set());
  }, [plan]);
  useEffect(() => {
    if (!expanded) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [expanded]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const container: HTMLDivElement = element;
    setError('');
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setError('The 3D workspace needs WebGL 2. Enable hardware acceleration in your browser and reload to try again.');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.localClippingEnabled = true;
    renderer.domElement.setAttribute('aria-label', 'Interactive engine model. Drag to rotate, right-drag to pan, scroll to zoom.');
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.tabIndex = 0;
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.environmentIntensity = 0.68;
    let dirty = true;
    const camera = new THREE.PerspectiveCamera(37, 1, 0.01, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    // A released drag must stay put even on slow GPUs where inertia can last
    // several seconds and continue moving the view during a hardware change.
    controls.enableDamping = false;
    controls.screenSpacePanning = true;
    controls.listenToKeyEvents(renderer.domElement);
    controls.minDistance = 1;
    controls.maxDistance = 90;
    const recordCamera = () => {
      dirty = true;
      // Read-only diagnostics for verifying orbit/pan/zoom persistence.
      renderer.domElement.dataset.cameraPosition = camera.position
        .toArray()
        .map((v) => v.toFixed(6))
        .join(',');
      renderer.domElement.dataset.cameraTarget = controls.target
        .toArray()
        .map((v) => v.toFixed(6))
        .join(',');
      renderer.domElement.dataset.cameraZoom = camera.zoom.toFixed(6);
    };
    controls.addEventListener('change', recordCamera);
    const hemi = new THREE.HemisphereLight('#daebff', '#4e433b', 1.25);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#fff1de', 3.2);
    keyLight.position.set(4, 8, -3);
    scene.add(keyLight);
    const rim = new THREE.DirectionalLight('#8fbfed', 3.0);
    rim.position.set(-5, 4, 5);
    scene.add(rim);
    const environmentScene = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(environmentScene, 0.05);
    scene.environment = environment.texture;
    environmentScene.dispose();
    pmrem.dispose();
    let assembly: ReturnType<typeof createEngineAssembly> | null = null;
    const centre = new THREE.Vector3();
    let span = 1,
      bore = 1,
      hasFramed = false;
    const grid = new THREE.GridHelper(1, 32, '#466077', '#354c60');
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    scene.add(grid);
    // Bake a soft occlusion footprint from component bounds only when visibility
    // or geometry changes. No shadow pass or texture uploads during animation.
    const map = document.createElement('canvas');
    map.width = map.height = 256;
    const texture = new THREE.CanvasTexture(map);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    function shadeGround() {
      const context = map.getContext('2d');
      if (!context || !assembly) return;
      const scale = map.width / (span * 1.8);
      context.clearRect(0, 0, map.width, map.height);
      const bounds = new THREE.Box3(),
        size = new THREE.Vector3(),
        mid = new THREE.Vector3();
      assembly.root.updateMatrixWorld(true);
      assembly.root.traverseVisible((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        if (child instanceof THREE.InstancedMesh) child.computeBoundingBox();
        bounds.setFromObject(child);
        const height = Math.max(0, bounds.min.y - floor.position.y) / bore;
        if (height > 3) return;
        bounds.getSize(size);
        bounds.getCenter(mid);
        const spread = (0.48 + 0.22 * height) * bore;
        context.save();
        context.translate(map.width / 2 + (mid.x - centre.x) * scale, map.height / 2 + (mid.z - centre.z) * scale);
        context.scale((size.x * 0.72 + spread) * scale, (size.z * 0.72 + spread) * scale);
        context.globalAlpha = Math.min(0.76, (size.x + size.z) / (5 * bore)) / (1 + height * height);
        const fade = context.createRadialGradient(0, 0, 0, 0, 0, 1);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, '#0000');
        context.fillStyle = fade;
        context.fillRect(-1, -1, 2, 2);
        context.restore();
      });
      texture.needsUpdate = true;
    }
    function belongsTo(item: THREE.Object3D, part: PartId) {
      let parent = item.parent;
      while (parent && !parent.userData.part) parent = parent.parent;
      return parent?.userData.part === part;
    }
    function frame(direction = new THREE.Vector3(1.25, 0.75, -1.35), part?: PartId) {
      if (!assembly) return;
      const focus = new THREE.Box3();
      assembly.root.updateMatrixWorld(true);
      assembly.root.traverseVisible((item) => {
        if (!(item instanceof THREE.Mesh)) return;
        if (item instanceof THREE.InstancedMesh) item.computeBoundingBox();
        if (!part || belongsTo(item, part)) focus.expandByObject(item);
      });
      if (focus.isEmpty()) focus.copy(assembly.bounds);

      focus.getCenter(controls.target);
      // Project the visible surfaces into the requested view. A single span
      // overfits long engines from the front and crops angled views on phones.
      direction.normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
      const up = new THREE.Vector3().crossVectors(direction, right);
      const point = new THREE.Vector3(),
        transform = new THREE.Matrix4();
      const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      let distance = bore;
      assembly.root.traverseVisible((item) => {
        if (!(item instanceof THREE.Mesh)) return;
        if (part && !belongsTo(item, part)) return;
        const points = item.geometry.getAttribute('position');
        const batch = item instanceof THREE.InstancedMesh ? item : null;
        for (let slot = 0; slot < (batch?.count ?? 1); slot++) {
          if (batch) {
            batch.getMatrixAt(slot, transform);
            transform.premultiply(item.matrixWorld);
          } else transform.copy(item.matrixWorld);
          for (let i = 0; i < points.count; i++) {
            point.fromBufferAttribute(points, i).applyMatrix4(transform).sub(controls.target);
            const extent = Math.max(Math.abs(point.dot(right)) / camera.aspect, Math.abs(point.dot(up)));
            distance = Math.max(distance, point.dot(direction) + (extent * 1.23) / slope);
          }
        }
      });
      camera.position.copy(controls.target).addScaledVector(direction, distance);
      controls.minDistance = bore * 0.4;
      controls.maxDistance = Math.max(span * 8, distance * 5);
      controls.update();
      hasFramed = true;
      dirty = true;
    }
    function sizeRenderer() {
      const width = container.clientWidth,
        height = container.clientHeight;
      if (!width || !height) return;
      dirty = true;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!hasFramed) frame();
    }
    const resize = new ResizeObserver(sizeRenderer);
    resize.observe(container);
    sizeRenderer();
    let angle = 0,
      turboPhase = 0,
      atCycleEnd = false;
    let shadowView: AssemblyView | undefined;
    workspace.current = {
      colour(colour) {
        assembly?.setColour(colour);
        dirty = true;
      },
      rebuild(nextConfig, nextAppearance) {
        // Keep the renderer, controls, camera and crank angle alive while only
        // replacing geometry. Hardware edits must not move the user's viewpoint.
        const nextAssembly = createEngineAssembly(nextConfig, nextAppearance);
        if (assembly) {
          scene.remove(assembly.root);
          assembly.dispose();
        }
        if (assembly?.plan.cycle !== nextAssembly.plan.cycle) atCycleEnd = false;
        assembly = nextAssembly;
        scene.add(assembly.root);
        const bounds = assembly.bounds;
        bounds.getCenter(centre);
        span = Math.max(...bounds.getSize(new THREE.Vector3()).toArray());
        bore = assembly.plan.bore;
        grid.scale.setScalar(span * 2.4);
        grid.position.set(centre.x, bounds.min.y - bore * 0.09, centre.z);
        floor.position.copy(grid.position);
        floor.position.y += 0.002;
        floor.scale.setScalar(span * 1.8);
        assembly.update(angle, view.current, turboPhase);
        shadowView = undefined;
        dirty = true;
        if (!hasFramed && container.clientWidth && container.clientHeight) frame();
      },
    };
    commands.current = {
      leaveValves: () => {
        controls.reset();
        dirty = true;
      },
      valves: () => {
        if (!assembly) return;
        controls.saveState();
        valveFrame.current = angle;
        // Look from inside bore one towards the seat faces. Only this explicit
        // inspection command moves the camera, including on angled banks.
        const { cylinders, deck, rotating } = assembly.plan;
        const first = cylinders[0];
        const axis = first.angle - assembly.root.rotation.z - (rotating ? angle : 0);
        const normal = new THREE.Vector3(Math.sin(axis), Math.cos(axis), 0);
        const distance = (bore * 1.93) / Math.min(1, camera.aspect);

        controls.target.copy(normal).multiplyScalar(deck + 0.07 * bore);
        controls.target.z = first.z;
        camera.position.copy(controls.target).addScaledVector(normal, -distance);
        camera.position.z -= 0.46 * bore;
        controls.update();
        dirty = true;
      },
      focus: (part) => frame(camera.position.clone().sub(controls.target), part),
      seek: (value) => {
        if (!assembly) return;
        const cycle = assembly.plan.cycle;
        // Keep the right endpoint at 720° (360° on a two-stroke) until
        // playback resumes, so dragging back never skips a cycle of the drive.
        const offset = atCycleEnd ? cycle : angle % cycle;
        const seekAngle = THREE.MathUtils.degToRad(value);
        angle += seekAngle - offset;
        atCycleEnd = seekAngle === cycle;
        dirty = true;
      },
      reset: () => frame(),
      preset: (name) =>
        frame(
          name === 'front'
            ? new THREE.Vector3(0, 0.05, -1)
            : name === 'top'
              ? new THREE.Vector3(0, 1, -0.001)
              : new THREE.Vector3(1, 0.05, 0),
        ),
      step: () => {
        atCycleEnd = false;
        angle += Math.PI / 12;
        dirty = true;
      },
    };
    let cycle = new EngineStartCycle(config);
    let cycleIdentity = config.gameMeta?.name ?? 'Custom engine';
    let command = startCommand;
    if (command?.action === 'stop') {
      cycle.state = 'stopped';
      cycle.rpm = 0;
    }
    let visible = true,
      last = performance.now(),
      lastStats = -Infinity,
      frameId = 0;
    let renderedView: AssemblyView | undefined;
    let lastFiring = false,
      lastReadout = -Infinity,
      displayedRpm = -1;
    const formatRpm = new Intl.NumberFormat();
    const intersection = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    });
    intersection.observe(container);
    const raycaster = new THREE.Raycaster();
    let down = { x: 0, y: 0 };
    const pointerDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const pointerUp = (e: PointerEvent) => {
      if (!assembly) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || e.button !== 0) return;
      const rect = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, (-(e.clientY - rect.top) / rect.height) * 2 + 1),
        camera,
      );
      const hits = raycaster.intersectObject(assembly.root, true);
      for (const hit of hits) {
        let object: THREE.Object3D | null = hit.object,
          id: PartId | undefined,
          shown = true;
        while (object) {
          if (!object.visible) shown = false;
          if (object.userData.part) id = object.userData.part;
          object = object.parent;
        }
        const material = (hit.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (!shown || material?.clippingPlanes?.some((p) => p.distanceToPoint(hit.point) < 0)) continue;
        if (id) {
          setSelected(id);
          return;
        }
      }
      setSelected(null);
    };
    const contextLost = (e: Event) => {
      e.preventDefault();
      setError('The browser interrupted 3D rendering. Reload this page to restore the workspace.');
    };
    renderer.domElement.addEventListener('pointerdown', pointerDown);
    renderer.domElement.addEventListener('pointerup', pointerUp);
    renderer.domElement.addEventListener('webglcontextlost', contextLost);
    function render(now: number) {
      frameId = requestAnimationFrame(render);
      const elapsed = Math.min(0.5, Math.max(0, (now - last) / 1000));
      last = now;
      if (document.hidden || !assembly) return;
      const state = live.current;
      const nextIdentity = state.config.gameMeta?.name ?? 'Custom engine';
      if (nextIdentity !== cycleIdentity) {
        cycleIdentity = nextIdentity;
        // Audio starts a new cycle for a different named engine. Keep the last
        // command token so an old ignition cut/start is not replayed on a swap.
        cycle = new EngineStartCycle(state.config);
      }
      let modelRpm = state.rpm;
      if (state.config.applicationType === 'plane') {
        cycle.config = state.config;
        if (state.startCommand !== command) {
          command = state.startCommand;
          if (command?.action === 'restart') {
            cycle.rpm = 0;
            cycle.state = 'stopped';
            cycle.start();
          }
          if (command?.action === 'stop') cycle.stop();
        }
        // Keep starts and ignition cuts on elapsed time even if WebGL misses
        // frames. The visual warm-start solver accepts at most 100 ms per step.
        if (state.running) {
          for (let left = elapsed; left > 1e-7; left -= 0.1) cycle.step(Math.min(left, 0.1), state.rpm);
        }
        modelRpm = cycle.rpm;
      }
      if (!visible) return;
      const firing =
        state.running &&
        modelRpm > 0 &&
        !(state.config.engineLayout === 'rotary9' && state.config.rotaryBlip) &&
        (state.config.applicationType !== 'plane' || cycle.firing > 0);
      const advancing = !state.paused && state.running && modelRpm > 0;
      if (advancing) {
        atCycleEnd = false;
        // Keep unwrapped phases so fractional gear ratios never jump at cycle boundaries.
        const time = elapsed * state.speed;
        angle += (modelRpm / 60) * TAU * time;
        // The point solver supplies a spool fraction, not a measured turbo RPM.
        // This display-only rate keeps the impeller readable in slow motion.
        if (state.config.induction === 'turbo') turboPhase += (4 + 80 * state.shaftSignal) * TAU * time;
      }
      const rounded = Math.round(modelRpm);
      if (rpmDisplay.current && displayedRpm !== rounded) {
        rpmDisplay.current.textContent = formatRpm.format(rounded);
        displayedRpm = rounded;
      }
      const current = view.current;
      if (!dirty && !advancing && current === renderedView && firing === lastFiring) return;
      assembly.update(angle, current, turboPhase, firing);
      if (
        !shadowView ||
        shadowView.hidden !== current.hidden ||
        shadowView.mode !== current.mode ||
        shadowView.explode !== current.explode
      ) {
        shadeGround();
        shadowView = current;
      }
      renderer.render(scene, camera);
      renderedView = current;
      lastFiring = firing;
      dirty = false;
      if (!advancing || now - lastReadout >= 50) {
        const phase = Math.round(THREE.MathUtils.radToDeg(atCycleEnd ? assembly.plan.cycle : angle % assembly.plan.cycle));
        if (scrub.current) scrub.current.value = String(phase);
        if (degrees.current) degrees.current.value = phase + '°';
        lastReadout = now;
      }
      if (now - lastStats > 1500 || !advancing) {
        lastStats = now;
        const { triangles, calls } = renderer.info.render;
        setStats((previous) => (previous.triangles === triangles && previous.calls === calls ? previous : { triangles, calls }));
      }
    }
    frameId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frameId);
      resize.disconnect();
      intersection.disconnect();
      controls.removeEventListener('change', recordCamera);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', pointerDown);
      renderer.domElement.removeEventListener('pointerup', pointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      assembly?.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      texture.dispose();
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      commands.current = {};
      workspace.current = null;
    };
  }, []);
  useEffect(() => {
    workspace.current?.rebuild(config, appearance);
  }, [key, identity, appearance.cover]);
  useEffect(() => {
    workspace.current?.colour(appearance.colour);
  }, [appearance.colour]);

  const selectedPart = plan.parts.find((p) => p.id === selected);
  const button = (active = false) => `ew-button${active ? ' ew-active' : ''}`;
  function leaveValves() {
    if (!valveView) return;
    setValveView(false);
    commands.current.leaveValves?.();
  }
  function changeVisibility(next: Set<PartId>) {
    leaveValves();
    setInternals(false);
    setHidden(next);
  }
  function toggle(id: PartId) {
    const next = new Set(hiddenParts);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    changeVisibility(next);
  }
  return (
    <section className={`engine-workspace${expanded ? ' ew-expanded' : ''}`} aria-label="Engine 3D workspace">
      <header className="ew-header">
        <div>
          <div className="ew-eyebrow">ENGINE WORKSPACE</div>
          <h2>{identity}</h2>
          <p>
            {plan.count} {plan.count === 1 ? 'cylinder' : 'cylinders'} <span>·</span>{' '}
            {config.engineCycle === 'two'
              ? 'Two-stroke'
              : config.sleeveValves
                ? 'Sleeve valves'
                : plan.rotating
                  ? 'Rotary aircraft'
                  : plan.radial
                    ? 'Radial'
                    : config.valvetrainLayout.toUpperCase()}
            {config.engineCycle !== 'two' && !config.sleeveValves && ` · ${config.valvesPerCylinder}V per cylinder`} <span>·</span>{' '}
            {config.induction === 'na' ? 'Naturally aspirated' : config.induction === 'turbo' ? 'Turbocharged' : 'Supercharged'}
          </p>
        </div>
        <button
          className={button()}
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Close expanded workspace' : 'Expand workspace'}
        >
          {expanded ? 'Close ↙' : 'Expand ↗'}
        </button>
      </header>
      <div className="ew-toolbar" role="group" aria-label="Model view">
        {(['assembled', 'internals', 'cutaway', 'exploded'] as const).map((v) => {
          const active = !valveView && (internals ? v === 'internals' : mode === v);
          return (
            <button
              key={v}
              className={button(active)}
              aria-pressed={active}
              onClick={() => {
                leaveValves();
                setInternals(v === 'internals');
                setMode(v === 'internals' ? 'assembled' : v);
              }}
            >
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          );
        })}
        <div className="ew-toolbar-spacer" />
        <button className={button()} onClick={() => (valveView ? leaveValves() : commands.current.reset?.())}>
          Reset view
        </button>
      </div>
      {!valveView && mode === 'cutaway' && (
        <div className="ew-adjust">
          <label>
            Cut position
            <input
              aria-label="Cut position"
              type="range"
              min="0"
              max="1"
              step=".01"
              value={cut}
              onChange={(e) => setCut(Number(e.target.value))}
            />
          </label>
          <select aria-label="Cut direction" value={axis} onChange={(e) => setAxis(e.target.value as 'x' | 'z')}>
            <option value="x">Across engine</option>
            <option value="z">Along crankshaft</option>
          </select>
        </div>
      )}
      {!valveView && mode === 'exploded' && (
        <div className="ew-adjust">
          <label>
            Separation
            <input
              aria-label="Exploded separation"
              type="range"
              min="0"
              max="1.5"
              step=".01"
              value={explode}
              onChange={(e) => setExplode(Number(e.target.value))}
            />
          </label>
        </div>
      )}
      <div className="ew-stage">
        <div ref={host} className="ew-canvas" data-testid="engine-viewport" />
        {error ? (
          <div className="ew-error" role="status">
            {error}
          </div>
        ) : (
          <>
            <div className="ew-rpm">
              <strong ref={rpmDisplay} />
              <span>ENGINE RPM</span>
              <small>
                {paused
                  ? 'Model frozen'
                  : !running
                    ? 'Simulation paused'
                    : speed === 1
                      ? 'Real time'
                      : `${Math.round(1 / speed)}× slower motion`}
              </small>
            </div>
            <div className="ew-camera" role="group" aria-label="Camera views">
              {(['front', 'side', 'top'] as const).map((v) => (
                <button key={v} onClick={() => commands.current.preset?.(v)}>
                  {v}
                </button>
              ))}
            </div>
            {valveView ? (
              <div className="ew-valve-caption">
                <span>
                  {intakeValves} intake · {seats.length - intakeValves} exhaust
                </span>
                <button className={button()} onClick={leaveValves}>
                  Return to engine
                </button>
              </div>
            ) : (
              <div className="ew-hint">Drag to orbit · Right-drag to move · Scroll / pinch to zoom</div>
            )}
          </>
        )}
      </div>
      <div className="ew-playback">
        <button className={button()} aria-pressed={paused} onClick={() => setPaused((v) => !v)}>
          {paused ? '▶ Animate' : 'Ⅱ Freeze model'}
        </button>
        <button
          className={button()}
          onClick={() => {
            setPaused(true);
            commands.current.step?.();
          }}
        >
          Step 15°
        </button>
        <label>
          Motion
          <select aria-label="Animation speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value="0.01">1/100 speed</option>
            <option value="0.02">1/50 speed</option>
            <option value="0.1">1/10 speed</option>
            <option value="1">Real time</option>
          </select>
        </label>
        <button className={button(running)} onClick={onToggleRunning}>
          {running ? 'Pause simulator' : 'Run simulator'}
        </button>
      </div>
      <label className="ew-cycle">
        <span>{plan.rotating ? 'Case angle' : 'Crank angle'}</span>
        <input
          ref={scrub}
          aria-label="Cycle angle in degrees"
          type="range"
          min="0"
          max={plan.cycle === TAU ? 360 : 720}
          step="1"
          defaultValue="0"
          onChange={(e) => {
            setPaused(true);
            commands.current.seek?.(Number(e.target.value));
          }}
        />
        <output ref={degrees} aria-live="off" />
      </label>
      <div className="ew-bottom">
        <details className="ew-parts" open>
          <summary>
            Components <span>{plan.parts.length} assemblies</span>
          </summary>
          <div className="ew-part-list">
            {plan.parts.map((p) => (
              <div className={`ew-part${selected === p.id ? ' ew-selected' : ''}`} key={p.id}>
                <input
                  type="checkbox"
                  aria-label={`Show ${p.label.toLowerCase()}`}
                  checked={!hiddenParts.has(p.id)}
                  onChange={() => toggle(p.id)}
                />
                <button aria-pressed={selected === p.id} onClick={() => setSelected(selected === p.id ? null : p.id)}>
                  {p.label}
                </button>
              </div>
            ))}
          </div>
          <div className="ew-part-actions">
            <button onClick={() => changeVisibility(new Set())}>Show all</button>
            {!valveView && config.engineCycle !== 'two' && !config.sleeveValves && (
              <button
                onClick={() => {
                  setPaused(true);
                  setSelected(null);
                  setValveView(true);
                  commands.current.valves?.();
                }}
              >
                Inspect valves
              </button>
            )}
            {selectedPart && (
              <>
                <button onClick={() => changeVisibility(new Set(plan.parts.filter((p) => p.id !== selected).map((p) => p.id)))}>
                  Isolate selected
                </button>
                {!hiddenParts.has(selectedPart.id) && (
                  <button onClick={() => commands.current.focus?.(selectedPart.id)}>Frame selected</button>
                )}
              </>
            )}
          </div>
          {selectedPart && (
            <p className="ew-inspector">
              <strong>{selectedPart.label}</strong> {selectedPart.detail}
            </p>
          )}
        </details>
        {!plan.radial && config.visualModel?.cooling !== 'air' && config.marineCombustion !== 'hot_bulb' && (
          <details className="ew-finish">
            <summary>Workshop finish</summary>
            <label>
              Valve cover
              <select
                aria-label="Valve cover style"
                value={appearance.cover}
                onChange={(e) => finish({ cover: e.target.value as AssemblyAppearance['cover'] })}
              >
                <option value="ribbed">Ribbed alloy</option>
                <option value="smooth">Smooth pressed cover</option>
                <option value="classic">Classic rocker boxes</option>
              </select>
            </label>
            <div className="ew-swatches">
              {colours.map(([name, colour]) => (
                <button
                  key={name}
                  title={name}
                  aria-label={`${name} valve covers`}
                  aria-pressed={appearance.colour === colour}
                  style={{ background: colour }}
                  onClick={() => finish({ colour })}
                />
              ))}
              <input
                aria-label="Custom valve cover colour"
                type="color"
                value={appearance.colour}
                onChange={(e) => finish({ colour: e.target.value })}
              />
            </div>
            <p>Finish saved for this engine.</p>
          </details>
        )}
      </div>
      <footer className="ew-footer">
        <span>
          {plan.rotating && config.induction !== 'na'
            ? 'Boost hardware omitted from this historical rotary model'
            : 'Representative geometry and timing' + (config.induction === 'turbo' ? ' · Turbo motion follows estimated spool' : '')}
        </span>
        <span>
          {(stats.triangles / 1000).toFixed(1)}k triangles · {stats.calls} draws
        </span>
      </footer>
    </section>
  );
}
