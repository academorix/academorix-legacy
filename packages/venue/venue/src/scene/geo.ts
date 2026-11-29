// Geometry helpers: batched boxes with metre UVs, ribbons for outlines, and the build context.
import type { Materials } from "./materials";
import type { Painter } from "./textures";
import { mergeGeometries, THREE } from "./three";
import type { Rect, VenueModel } from "../model/model";

export function boxGeo(sx: number, sy: number, sz: number) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ] as const;
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f]![0], uv.getY(i) * dims[f]![1]);
    }
  return g;
}

/** Collects geometry per material key and merges it into one mesh per key. */
export class Batch {
  private map = new Map<string, THREE.BufferGeometry[]>();
  push(key: string, g: THREE.BufferGeometry) {
    const list = this.map.get(key) ?? [];
    list.push(g);
    this.map.set(key, list);
    return this;
  }
  box(
    key: string,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    ry = 0,
    rx = 0,
    rz = 0,
  ) {
    const g = boxGeo(sx, sy, sz);
    if (ry || rx || rz)
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")));
    g.translate(x, y, z);
    return this.push(key, g);
  }
  /** A box from its min and max corners. */
  span(key: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return this;
    return this.box(key, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  cyl(
    key: string,
    rt: number,
    rb: number,
    h: number,
    x: number,
    y: number,
    z: number,
    seg = 12,
    rx = 0,
    rz = 0,
    ry = 0,
  ) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1);
    if (rx || rz || ry)
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")));
    g.translate(x, y, z);
    return this.push(key, g);
  }
  /** A cylinder between two points. */
  rod(
    key: string,
    r: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    seg = 8,
  ) {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const d = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        q,
        new THREE.Vector3(1, 1, 1),
      ),
    );
    return this.push(key, g);
  }
  /** A flat quad facing up, UV in world metres. */
  floor(key: string, x0: number, z0: number, x1: number, z1: number, y: number) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
    return this.push(key, g);
  }
  /** A vertical quad from (ax, az) to (bx, bz) between y0 and y1, UV in metres. */
  panel(key: string, ax: number, az: number, bx: number, bz: number, y0: number, y1: number) {
    const len = Math.hypot(bx - ax, bz - az);
    const g = new THREE.PlaneGeometry(len, y1 - y0);
    g.rotateY(Math.atan2(-(bz - az), bx - ax));
    g.translate((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * (y1 - y0));
    return this.push(key, g);
  }
  disc(key: string, cx: number, cz: number, r: number, y: number, seg = 20) {
    const g = new THREE.CircleGeometry(r, seg);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, y, cz);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
    return this.push(key, g);
  }
  /** A quad from four corners, UV in metres on its plane. */
  quad(key: string, p0: number[], p1: number[], p2: number[], p3: number[]) {
    const P = [p0, p1, p2, p3].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const ax = P[1]!.clone().sub(P[0]!).normalize();
    const ay = P[3]!.clone().sub(P[0]!);
    ay.sub(ax.clone().multiplyScalar(ay.dot(ax))).normalize();
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const uv: number[] = [];
    for (const p of P) {
      pos.push(p.x, p.y, p.z);
      const d = p.clone().sub(P[0]!);
      uv.push(d.dot(ax), d.dot(ay));
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return this.push(key, g);
  }
  flush(
    parent: THREE.Object3D,
    getMat: (key: string) => THREE.Material,
    {
      cast = true,
      receive = true,
      castFor = null as Record<string, boolean> | null,
      name = "",
    } = {},
  ) {
    const meshes: THREE.Mesh[] = [];
    for (const [key, list] of this.map) {
      const g = list.length === 1 ? list[0]! : prepMerge(list);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, getMat(key));
      mesh.castShadow = castFor ? Boolean(castFor[key] ?? cast) : cast;
      mesh.receiveShadow = receive;
      mesh.name = `${name}:${key}`;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.map.clear();
    return meshes;
  }
}

/** mergeGeometries needs one attribute set: make every part indexed or every part not. */
function prepMerge(list: THREE.BufferGeometry[]) {
  const indexed = list.some((g) => g.index);
  const parts = list.map((g) => {
    const out =
      indexed && !g.index ? g.setIndex([...Array(g.attributes.position!.count).keys()]) : g;
    if (!out.attributes.normal) out.computeVertexNormals();
    for (const name of Object.keys(out.attributes))
      if (!["position", "normal", "uv"].includes(name)) out.deleteAttribute(name);
    return out;
  });
  return mergeGeometries(parts, false);
}

/** A rectangle outline ribbon on the XZ plane; u runs along the perimeter in metres. */
export function rectRing(x0: number, z0: number, x1: number, z1: number, w: number, y = 0) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let u0 = 0;
  const quad = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    ua: number,
    ub: number,
  ) => {
    const i = pos.length / 3;
    pos.push(ax, y, az, bx, y, bz, cx, y, cz, dx, y, dz);
    uv.push(ua, 0, ub, 0, ub, 1, ua, 1);
    idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  };
  const hw = w / 2;
  const W = x1 - x0;
  const H = z1 - z0;
  quad(x0 - hw, z0 - hw, x1 + hw, z0 - hw, x1 + hw, z0 + hw, x0 - hw, z0 + hw, u0, u0 + W);
  u0 += W;
  quad(x1 + hw, z0 + hw, x1 + hw, z1 - hw, x1 - hw, z1 - hw, x1 - hw, z0 + hw, u0, u0 + H);
  u0 += H;
  quad(x1 + hw, z1 + hw, x0 - hw, z1 + hw, x0 - hw, z1 - hw, x1 + hw, z1 - hw, u0, u0 + W);
  u0 += W;
  quad(x0 - hw, z1 - hw, x0 - hw, z0 + hw, x0 + hw, z0 + hw, x0 + hw, z1 - hw, u0, u0 + H);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A rectangle in world metres (x east on the plan, z down the plan). */
export interface MRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  w: number;
  d: number;
  cx: number;
  cz: number;
}
export const mrect = (x0: number, z0: number, w: number, d: number): MRect => ({
  x0,
  z0,
  x1: x0 + w,
  z1: z0 + d,
  w,
  d,
  cx: x0 + w / 2,
  cz: z0 + d / 2,
});

export interface Lamp {
  spaceId: string;
  number: number;
  mat: THREE.MeshStandardMaterial;
  spot: THREE.SpotLight;
  sprite: THREE.Sprite;
  power: number;
  level: number;
  /** Lamp head, world metres (after the venue is built). */
  pos: THREE.Vector3;
}

export interface Shared {
  tex: Record<
    "dash" | "dashFine" | "solid" | "glowRibbon" | "radial" | "caustic" | "edge" | "bollardGlow",
    THREE.Texture | null
  >;
  mats: {
    ghostLine: THREE.LineBasicMaterial;
    ghostFill: THREE.MeshBasicMaterial;
    contact: THREE.MeshBasicMaterial;
    bollard: THREE.MeshStandardMaterial;
    bollardGlow: THREE.MeshBasicMaterial;
  };
  uniforms: { time: { value: number } };
}

export interface LevelRec {
  k: number;
  id: string;
  name: string;
  short: string;
  /** Moves the level when levels lift apart. */
  root: THREE.Group;
  /** Holds the level's geometry (hidden when the level is a ghost). */
  group: THREE.Group;
  ghost: THREE.LineSegments | null;
  y0: number;
  y1: number;
  h: number;
  offset: number;
  target: number;
  solid: boolean;
}

export interface BuildingRec {
  id: string;
  name: string;
  rect: MRect;
  levels: LevelRec[];
  roof: {
    group: THREE.Group;
    meshes: THREE.Mesh[];
    mats: THREE.Material[];
    opacity: number;
  } | null;
  roofType: "flat" | "gable";
  roofRise: number;
}

export interface BuildCtx {
  model: VenueModel;
  M: Materials;
  painter: Painter | null;
  root: THREE.Group;
  shared: Shared;
  /** Plan metres to world metres (the venue is centred on the origin). */
  X(x: number): number;
  Z(y: number): number;
  R(r: Rect): MRect;
  buildings: Map<string, BuildingRec>;
  /** Pool basins, world rectangles, cut from the ground and slabs. */
  pits: MRect[];
  lamps: Lamp[];
  signs: THREE.MeshStandardMaterial[];
  waterMat: THREE.Material | null;
  /** The academy's colours (a validated hex accent and an optional name); null = the neutral look. */
  brand: Brand | null;
}

export interface Brand {
  accent: string;
  name?: string;
}

/** Marks an asset that outlives one venue (the shared assets, the material library): `disposeObject` leaves it alone. */
export function markShared<T extends { userData: Record<string, unknown> }>(x: T): T {
  x.userData.shared = true;
  return x;
}
export const isShared = (x: { userData: Record<string, unknown> }) => x.userData.shared === true;

/**
 * Frees a material and the textures it holds, unless it (or the texture) is shared. A clone of a library material
 * (`borrowsTextures`) is the venue's own, but its maps are the library's: they stay.
 */
export function disposeMaterial(m: THREE.Material) {
  if (isShared(m)) return;
  if (!m.userData.borrowsTextures)
    for (const v of Object.values(m)) {
      const t = v as THREE.Texture | null;
      if (t && t.isTexture && !isShared(t)) t.dispose();
    }
  m.dispose();
}

/**
 * Frees what an object tree holds on the GPU: geometries, instanced buffers, light shadow maps, and the
 * materials and textures that are not shared (the shared assets and the material library are freed once, by
 * their owners).
 */
export function disposeObject(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
    if (m.material)
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) disposeMaterial(x);
    const l = c as THREE.Light & { shadow?: THREE.LightShadow };
    if (l.isLight) {
      l.shadow?.map?.dispose();
      l.dispose?.();
    }
  });
}
