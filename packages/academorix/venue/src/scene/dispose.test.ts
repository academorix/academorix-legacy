import { describe, expect, it, vi } from "vitest";

import { downtown, marina } from "../samples/index";
import { buildVenueScene, disposeSharedAssets, sharedAssets, type VenueScene } from "./build";
import { disposeObject } from "./geo";
import { createLighting } from "./lighting";
import { createMaterials } from "./materials";
import type { Canvas2D, Painter } from "./textures";
import { THREE } from "./three";

/*
 * Leaks (view dispose, setModel twice): a counting check in Node. Every geometry, material and texture a built
 * scene holds is watched through its `dispose` event. A venue's own things are freed with the venue; the
 * shared assets and the material library are freed once, by their owner, and not before (they serve the next
 * venue). The WebGL renderer cannot be made here, so the view's own dispose (forceContextLoss, the context
 * events) is covered by the browser test at the end; this covers the engine objects the view disposes.
 */

const sink: unknown = new Proxy(() => undefined, { get: () => sink, apply: () => sink });
function stubPainter(): Painter {
  return {
    canvas(w, h) {
      const data = new Uint8ClampedArray(w * h * 4);
      const ctx = new Proxy(
        {
          createImageData: () => ({ data, width: w, height: h }),
          getImageData: () => ({ data, width: w, height: h }),
        } as Record<string, unknown>,
        { get: (t, k: string) => (k in t ? t[k] : sink), set: () => true },
      );
      return { width: w, height: h, getContext: () => ctx } as unknown as Canvas2D;
    },
  };
}

type Watchable = { addEventListener(type: "dispose", fn: () => void): void };
const disposedTimes = new WeakMap<object, number>();
function watch<T extends object>(o: T): T {
  if (!disposedTimes.has(o)) {
    disposedTimes.set(o, 0);
    (o as unknown as Watchable).addEventListener("dispose", () =>
      disposedTimes.set(o, (disposedTimes.get(o) ?? 0) + 1),
    );
  }
  return o;
}
const wasDisposed = (o: object) => (disposedTimes.get(o) ?? 0) > 0;
const isShared = (o: { userData: Record<string, unknown> }) => o.userData.shared === true;

/** What a scene holds, split by who frees it. */
function inventory(scene: VenueScene) {
  const geometries = new Set<THREE.BufferGeometry>();
  const instanced = new Set<THREE.InstancedMesh>();
  const venueMaterials = new Set<THREE.Material>();
  const libraryMaterials = new Set<THREE.Material>();
  const venueTextures = new Set<THREE.Texture>();
  const libraryTextures = new Set<THREE.Texture>();
  const sharedTextures = new Set<THREE.Texture>();
  scene.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geometries.add(watch(mesh.geometry));
    if ((o as THREE.InstancedMesh).isInstancedMesh) instanced.add(watch(o as THREE.InstancedMesh));
    if (!mesh.material) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      watch(m);
      (isShared(m) ? libraryMaterials : venueMaterials).add(m);
      for (const v of Object.values(m)) {
        const t = v as THREE.Texture | null;
        if (!t || !t.isTexture) continue;
        watch(t);
        // a clone of a library material is the venue's, but its maps are the library's
        const borrowed = isShared(m) || m.userData.borrowsTextures === true;
        (isShared(t) ? sharedTextures : borrowed ? libraryTextures : venueTextures).add(t);
      }
    }
  });
  return {
    geometries,
    instanced,
    venueMaterials,
    libraryMaterials,
    venueTextures,
    libraryTextures,
    sharedTextures,
  };
}
const none = (s: Iterable<object>) => [...s].filter(wasDisposed);
const notDisposed = (s: Iterable<object>) => [...s].filter((o) => !wasDisposed(o));
const canvasWidth = (t: THREE.Texture) => (t.image as { width: number }).width;

// The stub painter replaces the browser canvas, not the work: the texture builders still run their per-pixel noise
// loops over every canvas, for the library, the shared assets and each venue. That is about 2.4 s on a loaded
// machine (150 ms without a painter) and went past vitest's 5 s on a busy CI runner, so these tests get a limit
// that fits a slow runner; the assertions are what they were.
const SLOW = { timeout: 30_000 };

describe.each([
  ["without a painter", null],
  ["with a painter", stubPainter()],
] as const)("a view's life, %s: setModel twice, then dispose", (_name, painter) => {
  it("frees each venue's own things at once and the shared things once, at the end", SLOW, () => {
    const M = createMaterials(painter);
    const shared = sharedAssets(painter);
    for (const t of Object.values(shared.tex)) if (t) watch(t);
    for (const m of Object.values(shared.mats)) watch(m);
    const build = (model: Parameters<typeof buildVenueScene>[0]) =>
      buildVenueScene(model, { painter, materials: M, shared });

    // setModel #1, then #2 (the view disposes the old venue first)
    const seen: ReturnType<typeof inventory>[] = [];
    for (const model of [downtown, marina]) {
      const scene = build(model);
      const inv = inventory(scene);
      seen.push(inv);
      expect(inv.geometries.size).toBeGreaterThan(10);
      expect(inv.instanced.size).toBeGreaterThan(0); // palms, bollards: their matrix buffers too
      scene.dispose();
      expect(notDisposed(inv.geometries)).toEqual([]);
      expect(notDisposed(inv.instanced)).toEqual([]);
      expect(notDisposed(inv.venueMaterials)).toEqual([]);
      expect(notDisposed(inv.venueTextures)).toEqual([]);
      // what serves the next venue stays alive, and its canvases keep their pixels
      expect(inv.libraryMaterials.size).toBeGreaterThan(0);
      expect(none(inv.libraryMaterials)).toEqual([]);
      expect(none(inv.libraryTextures)).toEqual([]);
      expect(none(inv.sharedTextures)).toEqual([]);
      expect(none(Object.values(shared.mats))).toEqual([]);
      for (const t of inv.sharedTextures) expect(canvasWidth(t)).toBeGreaterThan(0);
      expect(inv.venueTextures.size > 0).toBe(painter !== null);
      for (const t of inv.venueTextures) expect(canvasWidth(t)).toBe(0); // the canvas is released too
    }

    // the view's dispose: the library and the shared assets, once
    M.dispose();
    disposeSharedAssets(shared);
    for (const inv of seen) {
      expect(notDisposed(inv.libraryMaterials)).toEqual([]);
      expect(notDisposed(inv.libraryTextures)).toEqual([]);
      expect(notDisposed(inv.sharedTextures)).toEqual([]);
      for (const t of inv.sharedTextures) expect(canvasWidth(t)).toBe(0);
    }
    expect(notDisposed(Object.values(shared.mats))).toEqual([]);
    const made = Object.values(shared.tex).filter((t): t is THREE.Texture => t !== null);
    expect(made.length > 0).toBe(painter !== null);
    expect(notDisposed(made)).toEqual([]);
  });

  it(
    "a scene built with no library of its own frees the library and the shared assets with itself",
    SLOW,
    () => {
      const scene = buildVenueScene(downtown, { painter });
      const inv = inventory(scene);
      scene.dispose();
      for (const set of [
        inv.geometries,
        inv.venueMaterials,
        inv.libraryMaterials,
        inv.venueTextures,
        inv.libraryTextures,
        inv.sharedTextures,
      ])
        expect(notDisposed(set)).toEqual([]);
    },
  );
});

describe("geo.disposeObject", () => {
  it("frees a light's shadow map, an instanced mesh's buffers and a mesh's geometry and material", () => {
    const root = new THREE.Group();
    const geo = watch(new THREE.BoxGeometry(1, 1, 1));
    const mat = watch(new THREE.MeshBasicMaterial());
    const inst = watch(new THREE.InstancedMesh(geo, mat, 4));
    const spot = new THREE.SpotLight();
    const dispose = vi.fn();
    spot.shadow.map = { dispose } as unknown as THREE.WebGLRenderTarget;
    root.add(inst, spot);
    disposeObject(root);
    expect(wasDisposed(geo)).toBe(true);
    expect(wasDisposed(mat)).toBe(true);
    expect(wasDisposed(inst)).toBe(true);
    expect(dispose).toHaveBeenCalled();
  });
  it("leaves a shared material and its textures alone", () => {
    const tex = watch(new THREE.Texture());
    const mat = watch(new THREE.MeshBasicMaterial({ map: tex }));
    mat.userData.shared = true;
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    disposeObject(root);
    expect(wasDisposed(mat)).toBe(false);
    expect(wasDisposed(tex)).toBe(false);
  });
  it("frees a venue material's own texture but not a shared texture it holds", () => {
    const own = watch(new THREE.Texture());
    const common = watch(new THREE.Texture());
    common.userData.shared = true;
    const mat = watch(new THREE.MeshBasicMaterial({ map: own, alphaMap: common }));
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    disposeObject(root);
    expect(wasDisposed(mat)).toBe(true);
    expect(wasDisposed(own)).toBe(true);
    expect(wasDisposed(common)).toBe(false);
  });
  it("a built scene's lamp shadow maps are freed with the scene", () => {
    const scene = buildVenueScene(downtown);
    const dispose = vi.fn();
    scene.lamps[0]!.spot.shadow.map = { dispose } as unknown as THREE.WebGLRenderTarget;
    scene.dispose();
    expect(dispose).toHaveBeenCalled();
  });
});

describe("lighting.dispose", () => {
  it("frees the sun's shadow map, the sky's geometry and material, and takes the lights out of the scene", () => {
    const scene = new THREE.Scene();
    // the renderer is only touched by update(); dispose needs none
    const lighting = createLighting(scene, {} as THREE.WebGLRenderer);
    const sky = scene.children.find((c) => c.userData.noAO) as THREE.Mesh;
    expect(sky).toBeDefined();
    watch(sky.geometry);
    watch(sky.material as THREE.Material);
    const dispose = vi.fn();
    lighting.sun.shadow.map = { dispose } as unknown as THREE.WebGLRenderTarget;
    lighting.dispose();
    expect(dispose).toHaveBeenCalled();
    expect(wasDisposed(sky.geometry)).toBe(true);
    expect(wasDisposed(sky.material as THREE.Material)).toBe(true);
    expect(scene.children).toEqual([]);
    expect(scene.fog).toBeNull();
  });
});
