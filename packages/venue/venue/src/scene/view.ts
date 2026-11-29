// The 3D view: mounts a canvas on a host element, builds a venue from its model, and gives the page what
// it needs: pick, hover, select with a camera flight, levels that lift apart, the time of day, quality
// steps with a frame-rate guard (G10), label anchors, and the bench's checks (click test, frame rate).
// No React: a thin wrapper mounts it. Returns null when the device offers no WebGL (G11: show the Plan).
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

import type { VenueLive, VenueLiveStatus } from "../planning/live";
import { choosableSpaces, type VenueModel } from "../model/model";
import {
  buildVenueScene,
  disposeSharedAssets,
  sceneCounts,
  sharedAssets,
  type SceneCounts,
  type SpaceRecord,
  type VenueScene,
} from "./build";
import { fitDistance, insidePose, SPACE_FILL } from "./camera";
import { createLighting, type Place } from "./lighting";
import { createMaterials } from "./materials";
import { initialQuality, type Quality } from "./quality";
import { browserPainter, releaseCanvas, type Canvas2D, type Painter } from "./textures";
import { THREE } from "./three";

export type { Quality };

/** Where and when the sun is measured when the host says nothing (the sample academy's zone, a November day). */
export const DEFAULT_PLACE: Place = { pin: null, bearingDeg: 0, date: "2026-11-12", utcOffset: 4 };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// high: ambient occlusion and bloom after the scene, 4096 shadows; medium: bloom only, 2048; low: no post, 1024, no shadows.
const QUALITY: Record<
  Quality,
  { shadow: number; pr: number; shadows: boolean; post: boolean; ao: boolean; bloom: boolean }
> = {
  high: { shadow: 4096, pr: 2, shadows: true, post: true, ao: true, bloom: true },
  medium: { shadow: 2048, pr: 1.5, shadows: true, post: true, ao: false, bloom: true },
  low: { shadow: 1024, pr: 1, shadows: false, post: false, ao: false, bloom: false },
};
const ORDER: Quality[] = ["high", "medium", "low"];

export interface ViewOptions {
  painter?: Painter;
  /**
   * Start at this step. "auto" (the default) starts at the step the device suggests (`initialQuality`: "medium"
   * on four cores or fewer, 4 GB or less, or reduced motion; else "high") and steps down when the frame rate
   * stays under 30.
   */
  quality?: Quality | "auto";
  reducedMotion?: boolean;
  /**
   * Where and when the sun is measured: the pin and bearing (default: the model's), the ISO date and the local
   * clock's UTC offset in hours (default `DEFAULT_PLACE`). `setPlace` changes them later.
   */
  place?: Partial<Place>;
  /** The WebGL context was lost (too many contexts, a driver reset): the loop has stopped; the host should show the Plan. Called once. */
  onContextLost?: () => void;
  /** The context came back and the view is drawing again. */
  onContextRestored?: () => void;
  onSelect?: (spaceId: string | null) => void;
  onHover?: (spaceId: string | null) => void;
  /** Called once per frame after rendering (labels, meters). */
  onFrame?: (view: VenueView) => void;
  /** Pictures: water and caustics stand still, so the same model and pose give the same picture (T3). */
  frozen?: boolean;
  /** Which spaces have their lights on at an hour (default: from dusk to 22:00, every lit space). */
  lightsOn?: (spaceId: string, hour: number, dark: number) => boolean;
  /** The academy's colours: an accent (hex) for fascias, bollards, flags and signs, and its name for the main sign. Neutral when absent. */
  brand?: { accent: string; name?: string };
}

export interface LabelAnchor {
  id: string;
  x: number;
  y: number;
  /** In front of the camera and on a visible level. */
  visible: boolean;
  /** The space's live status for a label chip; null while no live state is set. */
  status: VenueLiveStatus | null;
}

export interface VenueView {
  readonly canvas: HTMLCanvasElement;
  setModel(model: VenueModel): { buildMs: number; counts: SceneCounts };
  /** Move the sun: any of the pin, the plot's bearing, the ISO date ("2026-11-12") and the UTC offset (hours). Invalid values are ignored. */
  setPlace(place: Partial<Place>): void;
  setTime(hour: number): void;
  /** Choose a space and fly to it (it fills about 60% of the view); `select(null)` returns to the overview. */
  select(spaceId: string | null, opts?: { fly?: boolean }): void;
  /** Show what is on: outlines per status, floodlights from `lightsOn`. `null` clears it (the dusk rule applies again). */
  setLive(live: VenueLive | null): void;
  /** Wall mode (G9): a slow orbit with no controls and no picking; still under reduced motion. */
  setWall(on: boolean): void;
  readonly wall: boolean;
  hover(spaceId: string | null): void;
  /** Lift the levels of every building apart (or stack them), or show one level alone. */
  setLevels(mode: { explode: boolean; isolate: number | null }): void;
  fitAll(): void;
  /** Look at the whole venue from a compass-free pose: azimuth from the plan's down side, polar from straight up. */
  setPose(azimuthDeg: number, polarDeg: number, target?: string | null): void;
  /** Stand inside a space at eye height and look across it (G3, "inside the pool"); a no-op for an unknown space. */
  setEye(spaceId: string, azimuthDeg: number, eyeHeight?: number): void;
  /** Frames rendered since the last model was set (pictures wait for a few). */
  framesSinceModel(): number;
  zoomBy(factor: number): void;
  resetNorth(): void;
  setQuality(q: Quality | "auto"): void;
  readonly quality: Quality;
  readonly autoQuality: boolean;
  fps(): number;
  /** Measure the frame rate for `ms` (default 4 s): the median and the worst second. */
  measureFps(ms?: number): Promise<{ median: number; worst: number; frames: number }>;
  /** Click every choosable space through the camera at its on-screen centre (T4, as a person would). */
  clickTest(): { tested: number; found: number; missed: string[] };
  /** One anchor per choosable space. The array is new on each call; the anchors inside are reused, so copy one to keep it. */
  anchors(): LabelAnchor[];
  /** The WebGL context is lost (see `onContextLost`). */
  readonly contextLost: boolean;
  counts(): SceneCounts | null;
  readonly selected: string | null;
  dispose(): void;
}

const ACCENT = new THREE.Color("#d4ff3a");
const WHITE = new THREE.Color("#ffffff");
const HIRED = new THREE.Color("#eef1e6");
const DANGER = new THREE.Color("#ff4d4d");
const CLOSED = new THREE.Color("#8a9099");

export function createVenueView(host: HTMLElement, opts: ViewOptions = {}): VenueView | null {
  const canvas = document.createElement("canvas");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.touchAction = "none";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    if (!renderer.getContext()) throw new Error("no context");
  } catch {
    canvas.remove();
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Every canvas the painter hands out is released with the view (a texture also releases its own when freed).
  const basePainter = opts.painter ?? browserPainter();
  const canvases = new Set<Canvas2D>();
  const painter: Painter = {
    canvas(w, h) {
      const c = basePainter.canvas(w, h);
      canvases.add(c);
      return c;
    },
  };
  const M = createMaterials(painter, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const shared = sharedAssets(painter);
  const scene = new THREE.Scene();
  const lighting = createLighting(scene, renderer);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.3, 6000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.085;
  controls.rotateSpeed = 0.6;
  controls.maxPolarAngle = Math.PI / 2 - 0.045;
  controls.screenSpacePanning = false;
  controls.minDistance = 6;
  controls.maxDistance = 900;
  const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
  let reduce = opts.reducedMotion ?? motionQuery.matches;
  const onMotion = (e: MediaQueryListEvent) => {
    if (opts.reducedMotion === undefined) {
      reduce = e.matches;
      controls.autoRotate = wall && !reduce;
    }
  };
  motionQuery.addEventListener?.("change", onMotion);

  // ---- the WebGL context: a page keeps about 16; a lost one stops the loop and tells the host --------
  let contextLost = false;
  let lostNotified = false;
  const onContextLost = (e: Event) => {
    e.preventDefault(); // without this the browser never restores the context
    if (disposed) return;
    contextLost = true;
    cancelAnimationFrame(frameId);
    if (measuring) {
      measuring.resolve({ median: 0, worst: 0, frames: measuring.frames });
      measuring = null;
    }
    if (!lostNotified) {
      lostNotified = true;
      opts.onContextLost?.();
    }
  };
  const onContextRestored = () => {
    if (disposed || !contextLost) return;
    // three.js has set its state up again; what lived only on the GPU is gone: sky environment, post targets.
    contextLost = false;
    lostNotified = false;
    disposeComposer();
    applyQuality(quality);
    forceEnv = true;
    timeDirty = true;
    last = performance.now();
    frameId = requestAnimationFrame(frame);
    opts.onContextRestored?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  let venue: VenueScene | null = null;
  let counts: SceneCounts | null = null;
  let hour = 17;
  let place: Place = { ...DEFAULT_PLACE };
  // A pin or bearing the host chose stays; otherwise the model's own (set with each model) applies.
  let pinChosen = false;
  let bearingChosen = false;
  let forceEnv = false;
  let selected: string | null = null;
  let hovered: string | null = null;
  let levelMode = { explode: false, isolate: null as number | null };
  // The device's own hints, read here and nowhere else (a builder never looks at the device).
  const deviceStep = (): Quality =>
    initialQuality({
      hardwareConcurrency:
        typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined,
      deviceMemory:
        typeof navigator !== "undefined"
          ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
          : undefined,
      reducedMotion: reduce,
    });
  let quality: Quality = opts.quality && opts.quality !== "auto" ? opts.quality : deviceStep();
  let auto = !opts.quality || opts.quality === "auto";
  let wall = false;
  let live: VenueLive | null = null;
  let liveLights: Set<string> | null = null;
  const liveColors = new Map<string, THREE.Color>();
  let timeDirty = true;
  let disposed = false;
  let frameId = 0;
  let framesSinceModel = 0;
  let tween: {
    t: number;
    dur: number;
    from: { target: THREE.Vector3; pos: THREE.Vector3 };
    to: { target: THREE.Vector3; pos: THREE.Vector3 };
  } | null = null;
  const guard = { fps: 60, low: 0, grace: 3 };
  const samples: number[] = [];
  let measuring: {
    until: number;
    frames: number;
    perSecond: number[];
    secStart: number;
    secFrames: number;
    resolve: (v: { median: number; worst: number; frames: number }) => void;
  } | null = null;

  // ---- post: ambient occlusion, bloom and the output pass (ported from the design lab's buildComposer) ----
  let composer: EffectComposer | null = null;
  let gtao: GTAOPass | null = null;
  let bloom: UnrealBloomPass | null = null;
  function buildComposer() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    try {
      gtao = new GTAOPass(scene, camera, w, h);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = 0.9;
      gtao.updateGtaoMaterial({
        radius: 1.3,
        distanceExponent: 1.4,
        thickness: 1.5,
        scale: 1,
        samples: 12,
        distanceFallOff: 1,
        screenSpaceRadius: false,
      });
      gtao.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 4,
        rings: 2,
        samples: 16,
      });
      // Leave out what ambient occlusion would smear: sky, outlines, lines, sprites and anything see-through.
      (
        gtao as unknown as {
          overrideVisibility: (this: {
            scene: THREE.Scene;
            _visibilityCache: Map<THREE.Object3D, boolean>;
          }) => void;
        }
      ).overrideVisibility = function () {
        const cache = this._visibilityCache;
        this.scene.traverse((o) => {
          cache.set(o, o.visible);
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          const pts = o as THREE.Points;
          const ln = o as THREE.Line;
          const sp = o as THREE.Sprite;
          if (pts.isPoints || ln.isLine || sp.isSprite || o.userData.noAO || m?.transparent)
            o.visible = false;
        });
      };
      composer.addPass(gtao);
    } catch {
      gtao = null;
    }
    bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.5, 1.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  function disposeComposer() {
    if (!composer) return;
    for (const p of composer.passes) (p as { dispose?: () => void }).dispose?.();
    composer.dispose();
    composer = null;
    gtao = null;
    bloom = null;
  }

  function applyQuality(q: Quality) {
    quality = q;
    const Q = QUALITY[q];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
    if (renderer.shadowMap.enabled !== Q.shadows) {
      renderer.shadowMap.enabled = Q.shadows;
      // the shadow code is compiled into each material: have them rebuilt so "low" really stops sampling the map
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
      });
    }
    lighting.setShadowSize(Q.shadow);
    if (Q.post && !composer) buildComposer();
    if (!Q.post) disposeComposer();
    if (gtao) gtao.enabled = Q.ao;
    if (bloom) bloom.enabled = Q.bloom;
    guard.grace = 3;
    guard.low = 0;
    resize();
  }

  function resize() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  // ---- camera poses -------------------------------------------------------------------------------
  function poseFor(box: THREE.Box3, azimuth: number, polar: number) {
    const centre = box.getCenter(new THREE.Vector3());
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const fov = (camera.fov * Math.PI) / 180;
    const fit = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * camera.aspect));
    const dist = Math.max(14, (sphere.radius / Math.sin(fit / 2)) * 0.74);
    const pos = new THREE.Vector3(
      centre.x + dist * Math.sin(polar) * Math.sin(azimuth),
      centre.y + dist * Math.cos(polar),
      centre.z + dist * Math.sin(polar) * Math.cos(azimuth),
    );
    return { target: centre, pos };
  }
  /** A pose that leaves the box filling about 60% of the view (G5, G6). */
  function poseForSpace(box: THREE.Box3, azimuth: number, polar: number) {
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.z, size.y) / 2;
    const dist = Math.max(10, fitDistance(radius, camera.fov, camera.aspect, SPACE_FILL));
    return {
      target: centre,
      pos: new THREE.Vector3(
        centre.x + dist * Math.sin(polar) * Math.sin(azimuth),
        centre.y + dist * Math.cos(polar),
        centre.z + dist * Math.sin(polar) * Math.cos(azimuth),
      ),
    };
  }
  function flyTo(p: { target: THREE.Vector3; pos: THREE.Vector3 }, dur = 1) {
    if (reduce || dur <= 0) {
      controls.target.copy(p.target);
      camera.position.copy(p.pos);
      tween = null;
      return;
    }
    tween = {
      t: 0,
      dur,
      from: { target: controls.target.clone(), pos: camera.position.clone() },
      to: p,
    };
  }
  const currentAzimuth = () =>
    Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  function venueBox() {
    if (!venue) return new THREE.Box3(new THREE.Vector3(-50, 0, -50), new THREE.Vector3(50, 6, 50));
    const { x, z } = venue.half;
    return new THREE.Box3(new THREE.Vector3(-x, 0, -z), new THREE.Vector3(x, 6, z));
  }
  function spaceBox(id: string) {
    const r = venue?.spaces.get(id);
    if (!r) return null;
    const pad = 1.5;
    const b = new THREE.Box3();
    for (const h of r.hits) b.union(new THREE.Box3().setFromObject(h));
    if (b.isEmpty())
      b.set(new THREE.Vector3(r.rect.x0, 0, r.rect.z0), new THREE.Vector3(r.rect.x1, 4, r.rect.z1));
    return b.expandByVector(new THREE.Vector3(pad, 0, pad));
  }

  // ---- levels and outlines ------------------------------------------------------------------------
  const GAP = 8;
  function applyLevels() {
    if (!venue) return;
    const sel = selected ? venue.spaces.get(selected) : null;
    for (const rec of venue.buildings.values()) {
      const cap =
        sel && sel.building === rec && !levelMode.explode ? Math.max(...sel.levels) : null;
      rec.levels.forEach((L, k) => {
        L.target = levelMode.explode ? k * GAP : 0;
        const solid =
          levelMode.isolate != null ? k === levelMode.isolate : cap != null ? k <= cap : true;
        L.solid = solid;
        L.group.visible = solid;
        if (L.ghost) L.ghost.visible = !solid;
      });
    }
    for (const r of venue.spaces.values())
      for (const h of r.hits) {
        const lv = h.userData.level as number | null;
        h.userData.enabled = lv == null || !r.building ? true : r.building.levels[lv]!.solid;
      }
  }
  function styleOutlines(dt: number) {
    if (!venue) return;
    const k = Math.min(1, dt * 12);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
    const shared_ = shared.tex;
    for (const r of venue.spaces.values()) {
      if (!r.choosable) continue;
      const o = r.outline;
      const sel = selected === r.id;
      const hov = hovered === r.id;
      const onLevel = !r.building || r.levels.some((lv) => r.building!.levels[lv]!.solid);
      let wantOp = 0;
      let wantGlow = 0;
      let wantFill = 0;
      let col = WHITE;
      let tex = shared_.solid;
      if (onLevel) {
        // what is on, by status (L1): live solid in the programme's colour, next dashed, hired fine dashed
        // white, a clash red and pulsing, closed grey
        const row = live ? live.spaces[r.id] : undefined;
        if (row) {
          const prog = liveColors.get(r.id) ?? ACCENT;
          switch (row.status) {
            case "live":
              col = prog;
              wantOp = 1;
              wantGlow = 0.3;
              wantFill = 0.08;
              break;
            case "next":
              col = prog;
              tex = shared_.dash;
              wantOp = 0.9;
              wantGlow = 0.18;
              break;
            case "hired":
              col = HIRED;
              tex = shared_.dashFine;
              wantOp = 0.95;
              wantGlow = 0.15;
              wantFill = 0.05;
              break;
            case "clash":
              col = DANGER;
              wantOp = 1;
              wantGlow = 0.55 + 0.35 * pulse;
              wantFill = 0.12 + 0.05 * pulse;
              break;
            case "closed":
              col = CLOSED;
              wantOp = 0.6;
              wantGlow = 0;
              wantFill = 0.05;
              break;
            default:
              break;
          }
        }
        if (sel) {
          col = ACCENT;
          tex = shared_.solid;
          wantOp = 1;
          wantGlow = 0.9;
          wantFill = Math.max(wantFill, 0.12);
        } else if (hov) {
          wantOp = Math.max(wantOp, 0.9);
          wantGlow = Math.max(wantGlow, 0.55);
          wantFill = Math.max(wantFill, 0.06);
        }
      }
      o.op += (wantOp - o.op) * k;
      o.glowOp += (wantGlow - o.glowOp) * k;
      o.fillOp += (wantFill - o.fillOp) * k;
      o.matCore.color.copy(col);
      o.matGlow.color.copy(col).multiplyScalar(0.8);
      o.matFill.color.copy(col);
      o.matCore.opacity = o.op;
      o.matGlow.opacity = o.glowOp;
      o.matFill.opacity = o.fillOp;
      o.core.visible = o.op > 0.01;
      o.glow.visible = o.glowOp > 0.01;
      o.fill.visible = o.fillOp > 0.01;
      if (o.matCore.map !== tex) {
        o.matCore.map = tex;
        o.matCore.needsUpdate = true;
      }
    }
  }

  // ---- picking --------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX: number, clientY: number): string | null {
    if (!venue) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const res = ray.intersectObjects(
      venue.hits.filter((h) => h.userData.enabled),
      false,
    );
    return (res[0]?.object.userData.spaceId as string | undefined) ?? null;
  }
  let down: { x: number; y: number } | null = null;
  let moved = false;
  const onDown = (e: PointerEvent) => {
    if (wall) return;
    down = { x: e.clientX, y: e.clientY };
    moved = false;
  };
  const onMove = (e: PointerEvent) => {
    if (wall) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) moved = true;
    if (e.buttons === 0 && e.pointerType !== "touch") {
      const id = pickAt(e.clientX, e.clientY);
      if (id !== hovered) {
        hovered = id;
        opts.onHover?.(id);
      }
      canvas.style.cursor = id ? "pointer" : "";
    }
  };
  const onLeave = () => {
    if (hovered) {
      hovered = null;
      opts.onHover?.(null);
    }
    canvas.style.cursor = "";
  };
  const onUp = (e: PointerEvent) => {
    if (!down || wall) return;
    const was = moved;
    down = null;
    if (was || e.button !== 0) return;
    const id = pickAt(e.clientX, e.clientY);
    view.select(id);
    opts.onSelect?.(id);
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerup", onUp);
  controls.addEventListener("start", () => {
    tween = null;
  });

  // ---- the loop -------------------------------------------------------------------------------------
  const lightsOn =
    opts.lightsOn ?? ((_id: string, h: number, dark: number) => dark > 0.2 && h < 22);
  let last = performance.now();
  let elapsed = 0;
  function frame(now: number) {
    if (disposed || contextLost) return;
    frameId = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    elapsed += dt;
    if (!venue) return;
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const t = tween.t;
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      controls.target.lerpVectors(tween.from.target, tween.to.target, e);
      camera.position.lerpVectors(tween.from.pos, tween.to.pos, e);
      if (t >= 1) tween = null;
    }
    controls.update(dt);
    const dist = camera.position.distanceTo(controls.target);
    const near = Math.min(4, Math.max(0.25, dist * 0.02));
    if (Math.abs(near - camera.near) > 0.01) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    const L = timeDirty ? lighting.update(hour, place, forceEnv) : lighting.state;
    timeDirty = false;
    forceEnv = false;
    shared.uniforms.time.value = opts.frozen ? 0 : elapsed;
    for (const l of venue.lamps) {
      // with a live state the floodlights follow its list; without one, the dusk rule
      const want = (liveLights ? liveLights.has(l.spaceId) : lightsOn(l.spaceId, hour, L.lampDark))
        ? 1
        : 0;
      l.level += (want - l.level) * Math.min(1, dt * 3.5);
      if (Math.abs(want - l.level) < 0.004) l.level = want;
      l.mat.emissiveIntensity = l.level * 9;
      l.spot.intensity = l.level * l.power;
      l.spot.visible = l.level > 0.01 && quality !== "low";
      (l.sprite.material as THREE.SpriteMaterial).opacity = l.level * (0.25 + 0.75 * L.dark);
      l.sprite.visible = l.level > 0.01;
    }
    for (const rec of venue.buildings.values()) {
      for (const Lv of rec.levels) {
        Lv.offset += (Lv.target - Lv.offset) * (reduce ? 1 : Math.min(1, dt * 4.5));
        if (Math.abs(Lv.target - Lv.offset) < 0.003) Lv.offset = Lv.target;
        Lv.root.position.y = Lv.offset;
      }
      if (rec.roof) {
        const open =
          levelMode.explode ||
          levelMode.isolate != null ||
          (selected != null && venue.spaces.get(selected)?.building === rec);
        const tgt = open ? 0 : 1;
        rec.roof.opacity += (tgt - rec.roof.opacity) * (reduce ? 1 : Math.min(1, dt * 5));
        if (Math.abs(tgt - rec.roof.opacity) < 0.005) rec.roof.opacity = tgt;
        for (const m of rec.roof.mats) {
          m.opacity = rec.roof.opacity;
          m.transparent = rec.roof.opacity < 0.999;
          m.depthWrite = rec.roof.opacity > 0.6;
        }
        for (const m of rec.roof.meshes) m.visible = rec.roof.opacity > 0.02;
      }
    }
    M.setGlow(0.34 + 0.66 * L.dark);
    M.setEnv(0.5 + 0.35 * L.dark);
    if (venue.waterMat)
      (venue.waterMat as THREE.MeshPhysicalMaterial).emissiveIntensity = 0.42 + 1.1 * L.dark;
    shared.mats.bollard.emissiveIntensity = L.lampDark * 3.5;
    shared.mats.bollardGlow.opacity = L.lampDark * 0.55;
    shared.mats.contact.opacity = 0.34 + 0.2 * (1 - L.dark);
    for (const s of venue.signs) s.emissiveIntensity = L.lampDark * 0.8;
    styleOutlines(dt);
    if (composer && QUALITY[quality].post) composer.render(dt);
    else renderer.render(scene, camera);
    framesSinceModel++;
    // frame rate: a smoothed figure, the measure in progress, and the guard that steps quality down
    if (dt > 0 && dt < 0.5) {
      const fps = 1 / dt;
      guard.fps += (fps - guard.fps) * 0.08;
      samples.push(fps);
      if (samples.length > 240) samples.shift();
      if (guard.grace > 0) guard.grace -= dt;
      else if (auto && !document.hidden) {
        guard.low = guard.fps < 30 ? guard.low + dt : Math.max(0, guard.low - dt * 2);
        if (guard.low > 2) {
          const i = ORDER.indexOf(quality);
          if (i < ORDER.length - 1) applyQuality(ORDER[i + 1]!);
          guard.low = 0;
        }
      }
    }
    if (measuring) {
      measuring.frames++;
      measuring.secFrames++;
      if (now - measuring.secStart >= 1000) {
        measuring.perSecond.push((measuring.secFrames * 1000) / (now - measuring.secStart));
        measuring.secStart = now;
        measuring.secFrames = 0;
      }
      if (now >= measuring.until) {
        const per = [...measuring.perSecond].sort((a, b) => a - b);
        const med = per.length ? per[Math.floor(per.length / 2)]! : 0;
        measuring.resolve({
          median: Math.round(med),
          worst: Math.round(per[0] ?? 0),
          frames: measuring.frames,
        });
        measuring = null;
      }
    }
    opts.onFrame?.(view);
  }

  const tmp = new THREE.Vector3();
  const projected = { x: 0, y: 0, front: false };
  /** Projects to the screen into one reused object (valid until the next call). */
  const project = (v: THREE.Vector3) => {
    tmp.copy(v).project(camera);
    projected.x = (tmp.x * 0.5 + 0.5) * host.clientWidth;
    projected.y = (-tmp.y * 0.5 + 0.5) * host.clientHeight;
    projected.front = tmp.z > -1 && tmp.z < 1;
    return projected;
  };
  // One slot per choosable space, made once per model: the label anchors cost no allocation per frame.
  let anchorSlots: { rec: SpaceRecord; v: THREE.Vector3; out: LabelAnchor }[] | null = null;

  function applyPlace(p: Partial<Place>) {
    const next = { ...place };
    if (p.pin !== undefined) {
      pinChosen = p.pin !== null;
      next.pin = p.pin ?? venue?.model.plot.pin ?? null;
    }
    if (p.bearingDeg !== undefined && Number.isFinite(p.bearingDeg)) {
      bearingChosen = true;
      next.bearingDeg = p.bearingDeg;
    }
    if (typeof p.date === "string" && ISO_DATE.test(p.date)) next.date = p.date;
    if (typeof p.utcOffset === "number" && p.utcOffset >= -12 && p.utcOffset <= 14)
      next.utcOffset = p.utcOffset;
    place = next;
    forceEnv = true; // a new place or day changes the sky, not just the sun
    timeDirty = true;
  }
  if (opts.place) applyPlace(opts.place);

  const view: VenueView = {
    canvas,
    setModel(model) {
      venue?.dispose();
      if (venue) scene.remove(venue.root);
      for (const c of canvases) if (c.width === 0) canvases.delete(c); // those the freed textures released
      anchorSlots = null;
      // the host shows what is selected: tell it when the new model clears it
      const hadSelected = selected !== null;
      const hadHovered = hovered !== null;
      selected = null;
      hovered = null;
      canvas.style.cursor = "";
      const t0 = performance.now();
      venue = buildVenueScene(model, { painter, materials: M, shared, brand: opts.brand ?? null });
      const buildMs = performance.now() - t0;
      scene.add(venue.root);
      venue.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.receiveShadow = m.receiveShadow || false;
      });
      lighting.state.shadowRadius = Math.hypot(model.plot.size[0], model.plot.size[1]) / 2 + 12;
      place = {
        ...place,
        pin: pinChosen ? place.pin : model.plot.pin,
        bearingDeg: bearingChosen ? place.bearingDeg : model.plot.bearingDeg,
      };
      timeDirty = true;
      lighting.update(hour, place, true);
      counts = sceneCounts(venue);
      applyLevels();
      flyTo(poseFor(venueBox(), (-22 * Math.PI) / 180, (58 * Math.PI) / 180), 0);
      guard.grace = 3;
      framesSinceModel = 0;
      if (hadSelected) opts.onSelect?.(null);
      if (hadHovered) opts.onHover?.(null);
      return { buildMs, counts };
    },
    setPlace(p) {
      applyPlace(p);
    },
    setTime(h) {
      hour = Math.min(23.99, Math.max(0, h));
      timeDirty = true;
    },
    select(id, o = {}) {
      if (id && !venue?.spaces.get(id)?.choosable) id = null;
      selected = id;
      applyLevels();
      if (o.fly === false) return;
      const box = id ? spaceBox(id) : null;
      if (box) flyTo(poseForSpace(box, currentAzimuth(), (52 * Math.PI) / 180), 1);
      else flyTo(poseFor(venueBox(), currentAzimuth(), (58 * Math.PI) / 180), 1);
    },
    setLive(next) {
      live = next;
      liveLights = next ? new Set(next.lightsOn) : null;
      liveColors.clear();
      if (!next) return;
      for (const [id, row] of Object.entries(next.spaces)) {
        if (!row.programmeColor) continue;
        const c = ACCENT.clone();
        try {
          c.setStyle(row.programmeColor);
        } catch {
          // not a colour: the accent stands
        }
        liveColors.set(id, c);
      }
    },
    setWall(on) {
      if (on === wall) return;
      wall = on;
      controls.enabled = !on;
      controls.autoRotate = on && !reduce;
      controls.autoRotateSpeed = 0.5; // one turn in two minutes
      if (on) {
        const hadSelected = selected !== null;
        selected = null;
        hovered = null;
        down = null;
        if (hadSelected) opts.onSelect?.(null); // the host shows the selection: tell it wall mode cleared it
        applyLevels();
        canvas.style.cursor = "";
        flyTo(poseFor(venueBox(), currentAzimuth(), (56 * Math.PI) / 180), 1.2);
      }
    },
    get wall() {
      return wall;
    },
    hover(id) {
      hovered = id;
    },
    setLevels(mode) {
      const changed = mode.isolate !== levelMode.isolate || mode.explode !== levelMode.explode;
      levelMode = mode;
      applyLevels();
      if (!changed || !venue) return;
      // Choosing a level flies to it: the levels above it are lifted off, the level fills the view.
      const rec = [...venue.buildings.values()].find((b) => b.levels.length > 1);
      if (rec && mode.isolate != null) {
        const L = rec.levels[mode.isolate];
        if (L) {
          const r = rec.rect;
          const box = new THREE.Box3(
            new THREE.Vector3(r.x0 - 2, L.y0, r.z0 - 2),
            new THREE.Vector3(r.x1 + 2, L.y0 + Math.min(L.h, 4), r.z1 + 2),
          );
          flyTo(poseFor(box, currentAzimuth(), (48 * Math.PI) / 180), 0.9);
          return;
        }
      }
      if (rec && mode.explode) {
        const r = rec.rect;
        const top = rec.levels.length - 1;
        const box = new THREE.Box3(
          new THREE.Vector3(r.x0 - 3, 0, r.z0 - 3),
          new THREE.Vector3(r.x1 + 3, rec.levels[top]!.y1 + top * GAP, r.z1 + 3),
        );
        flyTo(poseFor(box, currentAzimuth(), (58 * Math.PI) / 180), 1);
        return;
      }
      flyTo(poseFor(venueBox(), currentAzimuth(), (58 * Math.PI) / 180), 0.9);
    },
    fitAll() {
      flyTo(poseFor(venueBox(), currentAzimuth(), (58 * Math.PI) / 180), 0.9);
    },
    setPose(az, polar, target = null) {
      const box = target ? spaceBox(target) : null;
      flyTo(poseFor(box ?? venueBox(), (az * Math.PI) / 180, (polar * Math.PI) / 180), 0);
    },
    setEye(id, az, eyeHeight = 1.7) {
      const box = spaceBox(id);
      if (!box) return;
      const p = insidePose(
        { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] },
        az,
        eyeHeight,
      );
      flyTo({ target: new THREE.Vector3(...p.target), pos: new THREE.Vector3(...p.pos) }, 0);
    },
    framesSinceModel: () => framesSinceModel,
    zoomBy(f) {
      const off = camera.position.clone().sub(controls.target).multiplyScalar(f);
      flyTo({ target: controls.target.clone(), pos: controls.target.clone().add(off) }, 0.35);
    },
    resetNorth() {
      const off = camera.position.clone().sub(controls.target);
      const d = off.length();
      const polar = Math.acos(Math.min(1, Math.max(-1, off.y / d)));
      flyTo(
        {
          target: controls.target.clone(),
          pos: controls.target
            .clone()
            .add(new THREE.Vector3(0, d * Math.cos(polar), d * Math.sin(polar))),
        },
        0.6,
      );
    },
    setQuality(q) {
      auto = q === "auto";
      applyQuality(q === "auto" ? deviceStep() : q);
    },
    get quality() {
      return quality;
    },
    get autoQuality() {
      return auto;
    },
    get selected() {
      return selected;
    },
    fps: () => Math.round(guard.fps),
    measureFps(ms = 4000) {
      return new Promise((resolve) => {
        const now = performance.now();
        measuring = {
          until: now + ms,
          frames: 0,
          perSecond: [],
          secStart: now,
          secFrames: 0,
          resolve,
        };
      });
    },
    clickTest() {
      if (!venue) return { tested: 0, found: 0, missed: [] };
      camera.updateMatrixWorld();
      const r = canvas.getBoundingClientRect();
      const missed: string[] = [];
      let tested = 0;
      for (const s of choosableSpaces(venue.model)) {
        const rec = venue.spaces.get(s.id);
        if (!rec) continue;
        const onLevel = !rec.building || rec.levels.some((lv) => rec.building!.levels[lv]!.solid);
        if (!onLevel) continue;
        tested++;
        const c = rec.hits[0]
          ? new THREE.Box3().setFromObject(rec.hits[0]).getCenter(new THREE.Vector3())
          : new THREE.Vector3(rec.rect.cx, 0.5, rec.rect.cz);
        const p = project(c);
        if (!p.front || p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) {
          missed.push(`${s.name} (off screen)`);
          continue;
        }
        if (pickAt(r.left + p.x, r.top + p.y) !== s.id) missed.push(s.name);
      }
      return { tested, found: tested - missed.length, missed };
    },
    anchors() {
      if (!venue) return [];
      if (!anchorSlots) {
        anchorSlots = [];
        for (const rec of venue.spaces.values())
          if (rec.choosable)
            anchorSlots.push({
              rec,
              v: new THREE.Vector3(),
              out: { id: rec.id, x: 0, y: 0, visible: false, status: null },
            });
      }
      const inSelectedBuilding = selected != null ? venue.spaces.get(selected)?.building : null;
      const out: LabelAnchor[] = [];
      for (const slot of anchorSlots) {
        const r = slot.rec;
        const b = r.building;
        let onLevel = !b;
        if (b) for (const lv of r.levels) if (b.levels[lv]!.solid) onLevel = true;
        const cut =
          b && (levelMode.explode || levelMode.isolate != null || inSelectedBuilding === b);
        const base = cut ? r.anchorLevel : r.anchorTop;
        const lift = b ? b.levels[cut ? r.levels[0]! : b.levels.length - 1]!.offset : 0;
        slot.v.set(base.x, base.y + lift, base.z);
        const p = project(slot.v);
        slot.out.x = p.x;
        slot.out.y = p.y;
        slot.out.visible = onLevel && p.front;
        slot.out.status = live ? (live.spaces[r.id]?.status ?? "free") : null;
        out.push(slot.out);
      }
      return out;
    },
    get contextLost() {
      return contextLost;
    },
    counts: () => counts,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frameId);
      ro.disconnect();
      motionQuery.removeEventListener?.("change", onMotion);
      // the listeners go first: forcing the context loss below would otherwise call back into the host
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      disposeComposer();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerup", onUp);
      controls.dispose();
      if (measuring) {
        measuring.resolve({ median: 0, worst: 0, frames: measuring.frames });
        measuring = null;
      }
      venue?.dispose();
      venue = null;
      M.dispose();
      disposeSharedAssets(shared);
      lighting.dispose();
      for (const c of canvases) releaseCanvas(c);
      canvases.clear();
      renderer.dispose();
      // a page may hold about 16 WebGL contexts: give this one back now, not when the garbage collector runs
      renderer.forceContextLoss();
      canvas.width = 1;
      canvas.height = 1;
      canvas.remove();
    },
  };

  applyQuality(quality);
  frameId = requestAnimationFrame(frame);
  return view;
}
