import {rotary} from '../lib/wankel';
import {Learn} from './Learn';
import {engineAngleFor} from '../lib/cylinderInspection';
import { engineLabels } from '../lib/engineLabels';
import CylinderInspector, { type CylinderInspectorHandle } from './CylinderInspector';
import type { VisualState, FinishMode } from '../lib/enginePresentation';
import { profileFinish } from '../lib/engineProfiles';
import { turboDisplayRate } from '../lib/engineBoostEffects';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SimConfig } from '../EngineSimulatorV2';
import { planAssembly, TAU, valveLayout, type PartId } from '../lib/engineAssembly';
import { createEngineAssembly, type AssemblyView, type AssemblyAppearance } from '../lib/engineAssemblyScene';
import './engine-workspace.css';

type Props = {
  config: SimConfig;
  rpm: number;
  shaftSignal: number;
  point?: Pick<VisualState, 'boostPsi' | 'pr' | 'chargeTempC' | 'compressorEff' | 'ignitionDeg' | 'rotor' | 'fuelCut' | 'ignitionCut'> & {diesel?:{advance:number;delayDeg:number}};
  throttle?: number;
  running: boolean;
  sweeping: boolean;
  inspecting?: boolean;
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
  'blockMaterial',
  'dieselId',
  'dieselInjection',
  'dieselNozzle',
  'dieselPump',
  'calibrationId',
  'chargeReleaseMode',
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
  'rotaryId',
  'rotorCount',
  'rotorCc',
  'rotaryInjectorCc',
  'rotarySecondary',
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

type Viewpoint = { position: number[]; target: number[]; zoom: number };
const bookmarks = new Map<string, Viewpoint>();
function readView(name: string) {
  if (bookmarks.has(name)) return bookmarks.get(name);
  try {
    const item = JSON.parse(localStorage.getItem('engine-view-v1:' + name) ?? 'null');
    if (
      item &&
      [item.position, item.target].every(
        (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 10000),
      ) &&
      Number.isFinite(item.zoom) &&
      item.zoom >= 0.01 &&
      item.zoom <= 100
    )
      return item as Viewpoint;
  } catch {
    /* Local storage can be disabled in embedded previews. */
  }
}

export default function EngineWorkspace({
  config,
  rpm,
  shaftSignal = 0,
  point,
  throttle = 0.25,
  running,
  sweeping,
  inspecting=true,
}: Props) {
  const [tool,setTool]=useState<'Parts'|'Learn'|'Finish'|'Overlays'|'Camera'>('Parts');

  const [motion,setMotion]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const allowMotion=useRef(false);
  const [detailHost, setDetailHost] = useState<HTMLDivElement | null>(null);
  const inspector = useRef<CylinderInspectorHandle>(null);
  const [cylinder, setCylinder] = useState<number | null>(null);
  const [style, setStyle] = useState<FinishMode>('workshop');
  const [combustion, setCombustion] = useState(true);
  const [flow, setFlow] = useState(false);
  const [labels, setLabels] = useState(false);
  const [orbit, setOrbit] = useState(false);
  const [present, setPresent] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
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
  allowMotion.current=motion&&!internals&&!valveView&&mode==='assembled'&&tool!=='Learn';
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
  const [bookmark, setBookmark] = useState(() => readView(identity));
  const [saved, setSaved] = useState('');
  useEffect(() => {
    setBookmark(readView(identity));
    setSaved('');
  }, [identity]);
  useEffect(() => {
    if (!present) return;
    const container = stage.current;
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresent(false);
    };
    const onFull = () => {
      if (document.fullscreenElement !== container) setPresent(false);
    };
    window.addEventListener('keydown', escape);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      document.body.style.overflow = original;
      window.removeEventListener('keydown', escape);
      document.removeEventListener('fullscreenchange', onFull);
      if (container && document.fullscreenElement === container) void document.exitFullscreen().catch(() => {});
    };
  }, [present]);
  const spec=rotary(config);
  const savedFinish = finishes?.[identity];
  const baseAppearance = profileFinish(config) ?? (config.visualModel?.style === 'period' ? periodAppearance : defaultAppearance);
  const appearance: AssemblyAppearance = {
    colour: savedFinish && /^#[0-9a-f]{6}$/i.test(savedFinish.colour) ? savedFinish.colour : baseAppearance.colour,
    cover: savedFinish && ['ribbed', 'smooth', 'classic'].includes(savedFinish.cover) ? savedFinish.cover : baseAppearance.cover,
  };
  const key = useMemo(() => JSON.stringify([spec?config.porting:undefined,...hardwareKeys.map((k) => config[k])]), [config]);
  // Runtime changes update a ref; only hardware/finish changes rebuild geometry.
  const plan = useMemo(() => planAssembly(config), [key, identity]);
  const seats = useMemo(() => spec ? [] : valveLayout(config), [key]);
  const intakeValves = useMemo(() => seats.filter((s) => s.inlet).length, [seats]);
  const live = useRef({
    rpm,
    shaftSignal,
    running,
    paused,
    speed,
    config,
    throttle,
    point,
    combustion,
    flow,
    labels,
    orbit,
  });
  live.current = { rpm, shaftSignal, running, paused, speed, config, throttle, point, combustion, flow, labels, orbit };
  // Reset incompatible part selections when moving between a rotor
  // stack and a reciprocating assembly. Hardware changes keep the view.
  const isRotary=!!spec;
  const wasRotary=useRef(isRotary);
  useEffect(()=>{
    if(wasRotary.current===isRotary)return;
    wasRotary.current=isRotary;
    setCylinder(null);setSelected(null);setHidden(new Set());setInternals(false);
    setMode('assembled');setTool('Parts');
  },[isRotary]);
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
      style,
      cylinder,
      internals: internals && !valveView,
      inspectCaseAngle: valveView ? valveFrame.current : undefined,
    }),
    [mode, cut, axis, explode, hiddenParts, selected, valveView, cylinder, style, internals],
  );
  const view = useRef(inspection);
  view.current = inspection;
  const commands = useRef<{
    save?: () => Viewpoint;
    recall?: (viewpoint: Viewpoint) => void;
    reset?: () => void;
    preset?: (view: 'front' | 'side' | 'top') => void;
    step?: () => void;
    seek?: (degrees: number) => void;
    valves?: (index?: number, save?: boolean) => void;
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
    if (cylinder != null && cylinder >= plan.count) setCylinder(null);
    if (selected && !plan.parts.some((p) => p.id === selected)) setSelected(null);
    if (valveView && (spec || config.engineCycle === 'two' || config.sleeveValves)) leaveValves();
    if (!internals && plan.parts.every((p) => hidden.has(p.id))) setHidden(new Set());
  }, [plan]);
  useEffect(() => {
    if (!expanded || present) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [expanded, present]);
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
    const stopOrbit = () => setOrbit(false);
    controls.addEventListener('start', stopOrbit);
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
        if (!(child instanceof THREE.Mesh) || child.userData.effect) return;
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
      setOrbit(false);
      const focus = new THREE.Box3();
      assembly.root.updateMatrixWorld(true);
      assembly.root.traverseVisible((item) => {
        if (!(item instanceof THREE.Mesh) || item.userData.effect) return;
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
        if (!(item instanceof THREE.Mesh) || item.userData.effect) return;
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
      // Preserve orbit, zoom and target when transferring from the square preview
      // to a wide inspection stage. Adjust the lens, not the stored viewpoint.
      const framing = Math.min(1.32, Math.max(.68, camera.aspect));
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(18.5)) / framing));
      camera.updateProjectionMatrix();
      if (!hasFramed) frame();
    }
    const resize = new ResizeObserver(sizeRenderer);
    resize.observe(container);
    sizeRenderer();
    // Move only the assembly. The camera, grid and ground stay fixed.
    const mount=new THREE.Group();
    scene.add(mount);
    let rock=0,velocity=0,load=0,mountPhase=0;
    let angle = 0,
      turboPhase = 0,
      atCycleEnd = false;
    let drawLabels: ReturnType<typeof engineLabels> | undefined;
    let lastLabels = false,
      lastOverlay = -Infinity;
    let shadowView: AssemblyView | undefined;
    let framedEngine: string | undefined;
    workspace.current = {
      colour(colour) {
        assembly?.setColour(colour);
        dirty = true;
      },
      rebuild(nextConfig, nextAppearance) {
        // Keep the renderer, controls, camera and crank angle alive while only
        // replacing geometry. Hardware edits must not move the user's viewpoint.
        const nextAssembly = createEngineAssembly(nextConfig, nextAppearance);
        if (framedEngine !== nextConfig.gameMeta?.name) {
          framedEngine = nextConfig.gameMeta?.name;
          hasFramed = false;
        }
        if (assembly) {
          mount.remove(assembly.root);
          assembly.dispose();
        }
        if (assembly?.plan.cycle !== nextAssembly.plan.cycle) atCycleEnd = false;
        assembly = nextAssembly;
        mount.add(assembly.root);
        drawLabels = engineLabels(assembly.root, assembly.plan);
        if (overlay.current) overlay.current.width = 0;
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
      save: () => ({ position: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom }),
      recall: (bookmark) => {
        setOrbit(false);
        controls.target.fromArray(bookmark.target);
        camera.position.fromArray(bookmark.position);
        camera.zoom = bookmark.zoom;
        camera.updateProjectionMatrix();
        controls.update();
        dirty = true;
      },
      leaveValves: () => {
        controls.reset();
        dirty = true;
      },
      valves: (index = 0, save = true) => {
        if (!assembly) return;
        if (save) controls.saveState();
        valveFrame.current = angle;
        // Look from inside the chosen bore towards the seat faces. Only this explicit
        // inspection command moves the camera, including on angled banks.
        const { cylinders, deck, rotating } = assembly.plan;
        const first = cylinders[index] ?? cylinders[0];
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
        // Keep the exact cycle endpoint until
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
    let cycleIdentity = config.gameMeta?.name ?? 'Custom engine';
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
      dirty = true;
      visible = entries[0]?.isIntersecting ?? true;
    });
    intersection.observe(container.closest('.engine-workspace') ?? container);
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
        if (hit.object.userData.effect || (view.current.style === 'xray' && material?.transparent && material.opacity < 0.35))
          continue;
        if (!shown || material?.clippingPlanes?.some((p) => p.distanceToPoint(hit.point) < 0)) continue;
        if (id) {
          let index = hit.instanceId == null ? undefined : hit.object.userData.cylinders?.[hit.instanceId];
          for (let joint: THREE.Object3D | null = hit.object; joint && index == null; joint = joint.parent)
            index = joint.userData.cylinderIndex;
          if (index == null && ['head', 'block', 'covers', 'pistons', 'valvetrain'].includes(id)) {
            const p = assembly.root.worldToLocal(hit.point.clone());
            const plan = assembly.plan;
            if (plan.rotating) p.applyAxisAngle(new THREE.Vector3(0, 0, 1), -(view.current.inspectCaseAngle ?? angle));
            let distance = Infinity;
            for (const c of plan.cylinders) {
              const x = p.x * Math.cos(c.angle) - p.y * Math.sin(c.angle);
              const y = p.x * Math.sin(c.angle) + p.y * Math.cos(c.angle);
              const d = x * x + (p.z - c.z) ** 2 + Math.max(0, plan.barrelBase - y) ** 2;
              if (d < distance) {
                distance = d;
                index = c.index;
              }
            }
          }
          if (index != null && view.current.inspectCaseAngle === undefined) setCylinder(index);
          setSelected(id);
          return;
        }
      }
      setSelected(null);
      if (view.current.inspectCaseAngle === undefined) setCylinder(null);
    };
    const contextLost = (e: Event) => {
      e.preventDefault();
      setError('The browser interrupted 3D rendering. Reload this page to restore the workspace.');
    };
    renderer.domElement.addEventListener('pointerdown', pointerDown);
    renderer.domElement.addEventListener('pointerup', pointerUp);
    renderer.domElement.addEventListener('webglcontextlost', contextLost);
    const visual: VisualState = {
      config,
      rpm,
      shaftSignal,
      running,
      throttle,
      boostPsi: 0,
      chargeTempC: config.ambientTemp,
      pr: 1,
      compressorEff: 0.72,
      ignitionDeg: 0,
      firing: false,
      combustion,
      flow,
      speed,
    };
    let turboHz = 0,
      heatUntil = 0;
    function render(now: number) {
      frameId = requestAnimationFrame(render);
      const elapsed = Math.min(0.5, Math.max(0, (now - last) / 1000));
      last = now;
      if (document.hidden || !assembly) return;
      const state = live.current;
      const nextIdentity = state.config.gameMeta?.name ?? 'Custom engine';
      if (nextIdentity !== cycleIdentity) {
        cycleIdentity = nextIdentity;
        turboHz = 0;
        heatUntil = 0;
      }
      const modelRpm = state.rpm;
      if (!visible) return;
      const firing =
        modelRpm > 0 && !state.point?.fuelCut && !state.point?.ignitionCut &&
        !(state.config.engineLayout === 'rotary9' && state.config.rotaryBlip);
      const advancing = !state.paused && state.running && modelRpm > 0;
      if (advancing) {
        atCycleEnd = false;
        // Keep unwrapped phases so fractional gear ratios never jump at cycle boundaries.
        const time = elapsed * state.speed;
        angle += (modelRpm / 60) * TAU * time;
      }
      const timing=state.point?.diesel
        ? state.point.diesel.advance-state.point.diesel.delayDeg
        : (state.point?.ignitionDeg??0);
      // Even while the model is frozen its sampled RPM and timing can change.
      if (
        visual.running !== state.running ||
        Math.round(visual.rpm) !== Math.round(modelRpm) ||
        Math.round(10 * visual.ignitionDeg) !== Math.round(10 * timing)
      )
        dirty = true;
      visual.config = state.config;
      visual.throttle = state.throttle;
      visual.rpm = modelRpm;
      visual.running = state.running;
      visual.firing = firing;
      visual.shaftSignal = state.shaftSignal;
      visual.rotor = state.point?.rotor;
      visual.boostPsi = state.point?.boostPsi ?? 0;
      visual.chargeTempC = state.point?.chargeTempC ?? state.config.ambientTemp;
      visual.pr = state.point?.pr ?? 1;
      visual.compressorEff = state.point?.compressorEff ?? 0.72;
      visual.ignitionDeg = timing;
      visual.speed = state.speed;
      if (lastLabels !== state.labels) dirty = true;
      if (visual.combustion !== state.combustion || visual.flow !== state.flow) dirty = true;
      visual.combustion = state.combustion;
      visual.flow = state.flow;
      const dt = !state.paused ? elapsed : 0;
      if (state.config.induction === 'turbo') {
        turboHz = turboDisplayRate(turboHz, visual, dt);
        turboPhase += turboHz * dt * state.speed * TAU;
      } else turboHz = 0;
      if (advancing && firing) heatUntil = now + 6500;
      if (state.orbit) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.15;
        controls.update(elapsed);
        controls.autoRotate = false;
      }
      const rounded = Math.round(modelRpm);
      if (rpmDisplay.current && displayedRpm !== rounded) {
        rpmDisplay.current.textContent = formatRpm.format(rounded);
        displayedRpm = rounded;
      }
      const current = view.current;
      const lastRock=rock;
      if (advancing&&allowMotion.current&&firing&&current.cylinder==null&&!current.hidden.size&&!assembly.plan.rotating) {
        const idle=1/(1+(modelRpm/1750)**2);
        const frequency=Math.min(6,modelRpm/60*state.speed*assembly.plan.count/(assembly.plan.cycle===2*TAU?2:1));
        mountPhase=(mountPhase+Math.min(.1,elapsed)*frequency*TAU)%TAU;
        const ripple=(.001+.004*idle)*Math.sin(mountPhase);
        const target=ripple+.006*state.throttle;
        velocity+=.115*(state.throttle-load);
        const n=Math.ceil(Math.min(elapsed,.1)*120);
        for(let i=0;i<n;i++){
          const step=Math.min(elapsed,.1)/n;
          velocity+=((target-rock)*600-velocity*32)*step;
          rock=Math.max(-.012,Math.min(.012,rock+velocity*step));
        }
      }else{rock=0;velocity=0}
      load=state.throttle;
      mount.rotation.z=rock;
      if(lastRock!==rock)dirty=true;
      if (!dirty && !advancing && !(dt > 0 && (turboHz > 0.1 || now < heatUntil)) && current === renderedView && firing === lastFiring)
        return;
      assembly.update(angle, current, turboPhase, firing, visual, dt);
      if (
        !shadowView ||
        shadowView.hidden !== current.hidden ||
        shadowView.mode !== current.mode ||
        (assembly.plan.layout==='rotary2' && shadowView.cylinder!==current.cylinder) ||
        shadowView.explode !== current.explode
      ) {
        shadeGround();
        shadowView = current;
      }
      renderer.toneMappingExposure = current.style === 'engineering' ? 0.96 : 1.04;
      renderer.render(scene, camera);
      if (overlay.current && (dirty || renderedView !== current || now - lastOverlay >= 50)) {
        drawLabels?.(overlay.current, camera, current, state.labels);
        lastOverlay = now;
      }
      lastLabels = state.labels;
      renderedView = current;
      lastFiring = firing;
      dirty = false;
      if (!advancing || now - lastReadout >= 50) {
        const phase = Math.round(THREE.MathUtils.radToDeg(atCycleEnd ? assembly.plan.cycle : angle % assembly.plan.cycle));
        if (scrub.current) scrub.current.value = String(phase);
        if (degrees.current) degrees.current.value = phase + '°';
        inspector.current?.sample(angle, modelRpm, firing, visual.ignitionDeg);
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
      controls.removeEventListener('start', stopOrbit);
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

  const canSeeBurn =
    !valveView &&
    !hiddenParts.has('pistons') &&
    mode !== 'exploded' &&
    (internals || mode === 'cutaway' || style === 'xray' || hiddenParts.has('block') || (!!spec && hiddenParts.has('covers')));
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
  const hasFinish=!plan.radial && config.visualModel?.cooling !== 'air' && config.marineCombustion !== 'hot_bulb';
  // A rotor close-up moves the camera onto the shaft axis. Restore the
  // user's orbit and zoom when returning to the full assembly.
  const rotorCamera=useRef<Viewpoint|null>(null);
  useEffect(()=>{
    if(!internals && rotorCamera.current){
      commands.current.recall?.(rotorCamera.current);
      rotorCamera.current=null;
    }
  },[internals]);
  useEffect(()=>{
    if(rotorCamera.current){
      rotorCamera.current=null;
      setInternals(false);
      setCylinder(null);
      requestAnimationFrame(()=>commands.current.reset?.());
    }
  },[identity]);
  const savedLesson=useRef<null|(()=>void)>(null);
  function endLesson(){
    savedLesson.current?.();savedLesson.current=null;
  }
  function showStep(deg:number){
    if(!savedLesson.current){
      const savedView=commands.current.save?.();
      savedLesson.current=()=>{
        if(savedView)commands.current.recall?.(savedView);
        setHidden(hidden);setInternals(internals);setMode(mode);setSelected(selected);
        setCylinder(cylinder);setPaused(paused);setSpeed(speed);setOrbit(orbit);
        setCombustion(combustion);setFlow(flow);setLabels(labels);setStyle(style);
      }
    }
    leaveValves();setMode('assembled');setInternals(true);setHidden(new Set());
    setOrbit(false);setCylinder(0);setSelected(null);setPaused(true);setSpeed(.01);
    setCombustion(true);setFlow(true);setLabels(false);setStyle('workshop');
    commands.current.seek?.(spec?deg:engineAngleFor(plan,plan.cylinders[0],deg));
    requestAnimationFrame(()=>commands.current.preset?.('front'));
  }
  useEffect(()=>{
    if (!inspecting && savedLesson.current) {
      endLesson();
      setTool('Parts');
    }
  },[inspecting]);
  useEffect(()=>{if(savedLesson.current){endLesson();commands.current.reset?.()}},[identity,plan.cycle]);
  const activeTool=tool==='Finish'&&!hasFinish?'Parts':tool;
  return (
    <section
      className={`engine-workspace${expanded ? ' ew-expanded' : ''}${present ? ' ew-present' : ''}`}
      aria-label="Engine 3D workspace"
    >
      <div className="ew-main">
      <header className="ew-header">
        <div>
          <div className="ew-eyebrow">ENGINE WORKSPACE</div>
          <h2>{identity}</h2>
          <p>
            {spec ? <>{spec.rotors}-rotor Wankel <span>·</span> {spec.cc} cc per rotor</> : <>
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
            {config.engineCycle !== 'two' && !config.sleeveValves && ` · ${config.valvesPerCylinder}V per cylinder`}</>} <span>·</span>{' '}
            {config.induction === 'na' ? 'Naturally aspirated' : config.induction === 'turbo' ? 'Turbocharged' : 'Supercharged'}
          </p>
        </div>
        <div className="ew-window">
          <button
            className={button()}
            onClick={() => {
              setPresent(true);
              void stage.current?.requestFullscreen?.().catch(() => {
                /* CSS presentation remains available. */
              });
            }}
          >
            Present
          </button>
          <button
            className={button()}
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Close expanded workspace' : 'Expand workspace'}
          >
            {expanded ? 'Close ↙' : 'Expand ↗'}
          </button>
        </div>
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
        <select
          className="ew-button"
          value={style}
          onChange={(e) => setStyle(e.target.value as FinishMode)}
          aria-label="Rendering style"
        >
          <option value="workshop">Workshop</option>
          <option value="engineering">Engineering</option>
          <option value="xray">X-ray</option>
        </select>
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
            <option value="z">{spec?'Along eccentric shaft':'Along crankshaft'}</option>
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
      <div ref={stage} className="ew-stage">
        <div ref={host} className="ew-canvas" data-testid="engine-viewport" />
        <canvas className="ew-leaders" ref={overlay} aria-hidden="true" />
        {error ? (
          <div className="ew-error" role="status">
            {error}
          </div>
        ) : (
          <>
            <div className="ew-rpm">
              <strong ref={rpmDisplay} />
              <span>{sweeping?'SWEEP RPM':'ENGINE RPM'}</span>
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
            {present ? (
              <div className="ew-camera">
                <button aria-pressed={orbit} onClick={() => setOrbit((v) => !v)}>
                  {orbit ? 'Stop orbit' : 'Orbit'}
                </button>
                <button onClick={() => setPresent(false)}>Exit</button>
              </div>
            ) : (
              null
            )}
            {present ? (
              <div className="ew-presentation-name">{identity}</div>
            ) : spec && internals && rotorCamera.current ? (
              <div className="ew-valve-caption">
                <span>{cylinder==null?'Rotor stack':'Rotor '+(cylinder+1)}</span>
                <button className={button()} onClick={()=>{setCylinder(null);setInternals(false)}}>Return to engine</button>
              </div>
            ) : valveView ? (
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
      </div>
      <label className="ew-cycle">
        <span>{spec ? 'Shaft angle' : plan.rotating ? 'Case angle' : 'Crank angle'}</span>
        <input
          ref={scrub}
          aria-label="Cycle angle in degrees"
          type="range"
          min="0"
          max={Math.round(THREE.MathUtils.radToDeg(plan.cycle))}
          step="1"
          defaultValue="0"
          onChange={(e) => {
            setPaused(true);
            commands.current.seek?.(Number(e.target.value));
          }}
        />
        <output ref={degrees} aria-live="off" />
      </label>
      <CylinderInspector
        ref={inspector}
        detailHost={detailHost}
        config={config}
        plan={plan}
        selected={cylinder}
        onSelect={(index) => {
          setCylinder(index);
          if (valveView) commands.current.valves?.(index ?? 0, false);
        }}
        onSeek={(angle) => {
          setPaused(true);
          commands.current.seek?.(angle);
        }}
      />
      </div>
      <div className="ew-side">
        <div ref={setDetailHost} className="ew-ci ew-probe" hidden={activeTool==='Learn'} />
        <div className="modes" aria-label="Model tools">
          {(['Parts','Learn','Finish','Overlays','Camera'] as const).map(name=>
            name==='Finish'&&!hasFinish?null:<button key={name} aria-pressed={activeTool===name} onClick={()=>{if(tool!==name){endLesson();leaveValves();setTool(name)}}}>{name}</button>)}
        </div>
        <div className="ew-toolbody" key={activeTool}>
          {activeTool==='Learn'&&<Learn key={identity+plan.cycle} rotary={!!spec} ported={config.engineCycle==='two'} show={showStep} finish={endLesson} play={()=>setPaused(false)} paused={paused} turning={running}/>}
          {activeTool==='Parts'&&(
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
            {spec&&<button onClick={()=>{
              rotorCamera.current??=commands.current.save?.()??null;
              setCylinder(cylinder??0);setSelected(null);setMode('assembled');setInternals(true);setCombustion(true);
              requestAnimationFrame(()=>commands.current.preset?.('front'));
            }}>Inspect rotors</button>}
            {!spec && !valveView && config.engineCycle !== 'two' && !config.sleeveValves && (
              <button
                onClick={() => {
                  setPaused(true);
                  setSelected(null);
                  setValveView(true);
                  setOrbit(false);
                  commands.current.valves?.(cylinder ?? 0);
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
          )}
          {activeTool==='Finish'&&(
          <details className="ew-finish" open>
            <summary>Workshop finish</summary>
            <label>
              {spec?'Front cover':'Valve cover'}
              <select
                aria-label={spec?'Front cover style':'Valve cover style'}
                value={appearance.cover}
                onChange={(e) => finish({ cover: e.target.value as AssemblyAppearance['cover'] })}
              >
                <option value="ribbed">Ribbed alloy</option>
                <option value="smooth">Smooth pressed cover</option>
                <option value="classic">{spec?'Classic concentric rings':'Classic rocker boxes'}</option>
              </select>
            </label>
            <div className="ew-swatches">
              {colours.map(([name, colour]) => (
                <button
                  key={name}
                  title={name}
                  aria-label={name+(spec?' front cover':' valve covers')}
                  aria-pressed={appearance.colour === colour}
                  style={{ background: colour }}
                  onClick={() => finish({ colour })}
                />
              ))}
              <input
                aria-label={spec?'Custom front cover colour':'Custom valve cover colour'}
                type="color"
                value={appearance.colour}
                onChange={(e) => finish({ colour: e.target.value })}
              />
            </div>
            <p>{spec?'Colour applies to the front cover and painted intake parts. ':''}Finish saved for this engine.</p>
          </details>
        )}
          {activeTool==='Overlays'&&<>
            <h3>Model overlays</h3>
            {!plan.rotating&&<label className="motion"><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/> Engine movement on mounts</label>}
      <div className="ew-tools">
        <button
          className={button(combustion && canSeeBurn)}
          aria-pressed={combustion && canSeeBurn}
          onClick={() => {
            if (!canSeeBurn) {
              leaveValves();
              setMode('cutaway');
              setInternals(false);
              setHidden(new Set());
              setCombustion(true);
            } else setCombustion((v) => !v);
          }}
        >
          Combustion
        </button>
        {config.induction !== 'na' && !plan.rotating && mode !== 'exploded' && !hiddenParts.has('induction') && (
          <button className={button(flow)} aria-pressed={flow} onClick={() => setFlow((v) => !v)}>
            Airflow
          </button>
        )}
        {!valveView && (
          <button className={button(labels)} aria-pressed={labels} onClick={() => setLabels((v) => !v)}>
            Labels
          </button>
        )}
            </div>
            <p>Combustion switches to a cutaway when the chamber is hidden. Airflow is available on assembled boost systems.</p>
          </>}
          {activeTool==='Camera'&&<>
            <h3>Camera views</h3>
            <div className="ew-tools">
              {(['front','side','top'] as const).map(v=><button key={v} className={button()} onClick={()=>commands.current.preset?.(v)}>{v}</button>)}
        <button className={button(orbit)} aria-pressed={orbit} onClick={() => setOrbit((v) => !v)}>
          Auto orbit
        </button>
        {!valveView && (
          <>
            <button
              className={button()}
              onClick={() => {
                const b = commands.current.save?.();
                if (!b) return;
                setOrbit(false);
                setBookmark(b);
                bookmarks.set(identity, b);
                try {
                  localStorage.setItem('engine-view-v1:' + identity, JSON.stringify(b));
                  setSaved('View saved');
                } catch {
                  setSaved('Saved for this session');
                }
              }}
            >
              Save view
            </button>
            {bookmark && (
              <button
                className={button()}
                onClick={() => {
                  commands.current.recall?.(bookmark);
                  setSaved('View recalled');
                }}
              >
                Recall view
              </button>
            )}
            <span role="status">{saved}</span>
          </>
        )}
      </div>
            <p>Drag to orbit, right-drag to pan and scroll or pinch to zoom.</p>
          </>}
          <details className="ew-debug"><summary>Model information</summary>
      <footer className="ew-footer">
        <span>
          {plan.rotating && config.induction !== 'na'
            ? 'Boost hardware omitted from this historical rotary model'
            : 'Illustrative geometry, timing, heat and flow' +
              (config.induction === 'turbo' ? ' · Turbo motion follows estimated spool' : '')}
        </span>
        <span>
          {(stats.triangles / 1000).toFixed(1)}k triangles · {stats.calls} draws
        </span>
      </footer>
          </details>
        </div>
      </div>
    </section>
  );
}
