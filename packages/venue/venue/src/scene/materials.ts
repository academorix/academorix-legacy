// Physically based material library. Textures come from textures.ts; nothing is loaded.
// Without a painter (tests, a device without canvas) every material is a plain colour.
import { kindOf } from "../model/kinds";
import type { Space } from "../model/model";
import { isShared } from "./geo";
import { THREE } from "./three";
import {
  bumpFrom,
  chainCanvas,
  netCanvas,
  setAnisotropy,
  surfaceCanvas,
  TILE,
  toTexture,
  type Painter,
} from "./textures";

/** Plain colours of the tiled materials (what the texture averages to). */
const FLAT: Record<string, number> = {
  sand: 0xe6d0aa,
  concrete: 0xafada7,
  pavers: 0xc8b9a2,
  asphalt: 0x434549,
  plaster: 0xeae4d8,
  roofMetal: 0x9ea6af,
  deck: 0xe2d9c7,
  poolwall: 0x83c6d9,
  lawn: 0x46743a,
  mulch: 0x6e513a,
  rubber: 0x303236,
  floorWood: 0xc29462,
  floorTile: 0xd3d3cf,
};

type Glow = { mat: THREE.MeshStandardMaterial; scale: number; venue: boolean };

export interface Materials {
  get(key: string): THREE.Material;
  surface(space: Space): THREE.MeshStandardMaterial;
  setEnv(k: number): void;
  setGlow(k: number): void;
  /** The academy's accent for fascias, bollards and signs (hex), or null for the neutral colour. */
  setBrand(hex: string | null): void;
  addGlow(mat: THREE.MeshStandardMaterial, scale: number): THREE.MeshStandardMaterial;
  register<M extends THREE.Material>(m: M): M;
  painter: Painter | null;
  /** Free the materials of the current venue (shared ones stay). */
  resetVenue(): void;
  dispose(): void;
}

export function createMaterials(painter: Painter | null, maxAniso = 8): Materials {
  setAnisotropy(maxAniso);
  const cache = new Map<string, THREE.Material>();
  const envList: THREE.Material[] = [];
  const venueOwned: THREE.Material[] = [];
  const glow: Glow[] = [];

  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  function tiled(name: string, o: THREE.MeshStandardMaterialParameters & { bump?: number } = {}) {
    const { bump, ...rest } = o;
    const def = TILE[name];
    if (!painter || !def)
      return std({ color: FLAT[name] ?? 0x999999, roughness: 0.9, metalness: 0, ...rest });
    const map = toTexture(def.make(painter), { repeat: [1 / def.m, 1 / def.m] });
    const m = std({ map, roughness: 0.9, metalness: 0, ...rest });
    if (bump) {
      m.bumpMap = toTexture(bumpFrom(painter, name), {
        srgb: false,
        repeat: [1 / def.m, 1 / def.m],
      });
      m.bumpScale = bump;
    }
    return m;
  }
  function glass(color: number, opacity: number, rough = 0.04) {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0,
      roughness: rough,
      transparent: true,
      opacity,
      envMapIntensity: 1.5,
      side: THREE.DoubleSide,
      depthWrite: false,
      ior: 1.5,
      specularIntensity: 1,
    });
    m.userData.envBase = 1.5;
    return m;
  }
  const glowing = (m: THREE.MeshStandardMaterial, scale: number) => {
    if (m.map) m.emissiveMap = m.map;
    m.emissive = new THREE.Color(0xffe2b8);
    m.emissiveIntensity = 0;
    glow.push({ mat: m, scale, venue: false });
    return m;
  };
  const alpha = (
    paint: (P: Painter) => unknown,
    tile: number,
    p: THREE.MeshStandardMaterialParameters,
  ) => {
    if (!painter)
      return std({
        ...p,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    const map = toTexture(paint(painter) as never, { repeat: [1 / tile, 1 / tile] });
    const m = std({ map, alphaTest: 0.25, side: THREE.DoubleSide, ...p });
    // A hard alpha cut breaks a fine mesh into blocks at a distance; alpha to coverage blends it (needs MSAA).
    m.alphaToCoverage = true;
    return m;
  };

  function make(key: string): THREE.Material {
    switch (key) {
      case "sand":
        return tiled("sand", { roughness: 1, bump: 0.5 });
      case "paving":
        return tiled("concrete", { roughness: 0.92, bump: 0.8 });
      case "path":
        return tiled("pavers", { roughness: 0.85, bump: 0.6 });
      case "asphalt":
        return tiled("asphalt", { roughness: 0.95, bump: 1 });
      case "plaster":
        return tiled("plaster", { roughness: 0.95, bump: 0.6 });
      case "roofMetal":
        return tiled("roofMetal", { roughness: 0.45, metalness: 0.6 });
      case "deck":
        return tiled("deck", { roughness: 0.7, bump: 0.4 });
      case "poolwall":
        return tiled("poolwall", { roughness: 0.35 });
      case "lawn":
        return tiled("lawn", { roughness: 1, bump: 2 });
      case "mulch":
        return tiled("mulch", { roughness: 1, bump: 2 });
      case "rubber":
        return tiled("rubber", { roughness: 0.85, bump: 0.6 });
      case "inWall":
        return glowing(tiled("plaster", { roughness: 0.95, color: 0xf4eadb }), 0.55);
      case "inDeck":
        return glowing(tiled("deck", { roughness: 0.55, bump: 0.4 }), 0.5);
      case "inWood":
        return glowing(tiled("floorWood", { roughness: 0.45 }), 0.5);
      case "inTile":
        return glowing(tiled("floorTile", { roughness: 0.35 }), 0.5);
      case "ceiling":
        return glowing(std({ color: 0xeeeae0, roughness: 0.9 }), 0.45);
      case "roofFlat":
        return tiled("concrete", { color: 0x80838a, roughness: 0.9, bump: 0.6 });
      case "core":
        return tiled("concrete", { color: 0x9a968c, roughness: 0.95, bump: 0.8 });
      case "kerb":
        return tiled("concrete", { color: 0xcfcbc2, roughness: 0.9 });
      case "steel":
        return std({ color: 0x7c838a, metalness: 0.85, roughness: 0.38 });
      case "steelDark":
        return std({ color: 0x2b2f34, metalness: 0.75, roughness: 0.45 });
      case "galv":
        return std({ color: 0xa6adb4, metalness: 0.8, roughness: 0.42 });
      case "white":
        return std({ color: 0xf1f1ec, roughness: 0.42, metalness: 0.1 });
      case "black":
        return std({ color: 0x1b1d20, roughness: 0.6, metalness: 0.2 });
      case "alu":
        return std({ color: 0x2f3338, metalness: 0.7, roughness: 0.42 });
      case "wood":
        return std({ color: 0x8a6a46, roughness: 0.6 });
      case "brand":
        return std({ color: 0xb4b9c0, roughness: 0.5, metalness: 0.1 });
      case "lime":
        return std({ color: 0xc8f23a, roughness: 0.5, emissive: 0x3c4a0c, emissiveIntensity: 0.6 });
      case "fabric":
        return std({ color: 0x3b4a56, roughness: 0.95 });
      case "red":
        return std({ color: 0xc23a30, roughness: 0.6 });
      case "green":
        return std({ color: 0x1f9e55, roughness: 0.5 });
      case "bagBlue":
        return std({ color: 0x2b4f9c, roughness: 0.55 });
      case "mirror":
        return std({ color: 0xcfd8de, metalness: 1, roughness: 0.04 });
      case "glass":
        return glass(0xbdd6df, 0.22);
      case "padelGlass":
        return glass(0xa9d4e6, 0.2, 0.03);
      case "balustrade":
        return glass(0xcfe6ee, 0.22, 0.03);
      case "chain":
        return alpha(chainCanvas, 0.16, { color: 0x7f878e, metalness: 0.6, roughness: 0.55 });
      case "meshPadel":
        return alpha(chainCanvas, 0.1, { color: 0x1d2024, metalness: 0.4, roughness: 0.6 });
      case "netMat":
        return alpha(netCanvas, 0.12, { color: 0xf0f0ea, roughness: 0.9 });
      case "leaf":
        return std({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
      case "shrub":
        return std({ vertexColors: true, roughness: 0.95 });
      default:
        throw new Error(`no material ${key}`);
    }
  }

  function get(key: string) {
    let m = cache.get(key);
    if (!m) {
      m = make(key);
      m.name = key;
      m.userData.shared = true; // the library outlives each venue: disposeObject leaves it, dispose() frees it
      cache.set(key, m);
      envList.push(m);
    }
    return m;
  }

  const ROUGH: Record<string, number> = {
    football: 1,
    futsal: 1,
    padel: 0.62,
    tennis: 0.95,
    basketball: 0.42,
    "mat-hall": 0.7,
    pickup: 0.92,
    volleyball: 0.55,
    handball: 0.5,
    gymnastics: 0.65,
    "multi-use": 0.5,
    track: 0.92,
    "car-park": 0.95,
  };
  function surface(space: Space) {
    const cv = painter ? surfaceCanvas(painter, space) : null;
    const rough = ROUGH[space.kind] ?? 0.8;
    const m = cv
      ? std({ map: toTexture(cv, { wrap: false }), roughness: rough, metalness: 0 })
      : std({ color: new THREE.Color(kindOf(space.kind).tint), roughness: rough, metalness: 0 });
    if (cv && painter && (space.kind === "football" || space.kind === "futsal")) {
      m.bumpMap = toTexture(bumpFrom(painter, "lawn"), {
        srgb: false,
        repeat: [space.rect[2] / 0.7, space.rect[3] / 0.7],
      });
      m.bumpScale = 2.2;
    }
    m.name = `surface:${space.id}`;
    envList.push(m);
    venueOwned.push(m);
    return m;
  }

  // Frees a material and every texture it holds, except the shared assets' textures (freed once by their owner).
  const disposeMat = (m: THREE.Material) => {
    if (!m.userData.borrowsTextures)
      for (const v of Object.values(m)) {
        const t = v as THREE.Texture | null;
        if (t && t.isTexture && !isShared(t)) t.dispose();
      }
    m.dispose();
  };

  return {
    painter,
    get,
    surface,
    setEnv: (k) => {
      for (const m of envList)
        (m as THREE.MeshStandardMaterial).envMapIntensity =
          ((m.userData.envBase as number | undefined) ?? 1) * k;
    },
    setGlow: (k) => {
      for (const g of glow) g.mat.emissiveIntensity = k * g.scale;
    },
    setBrand: (hex) => {
      const m = get("brand") as THREE.MeshStandardMaterial;
      m.color.set(hex ?? "#b4b9c0");
      m.emissive.set(hex ?? "#000000");
      m.emissiveIntensity = hex ? 0.12 : 0;
    },
    addGlow: (mat, scale) => {
      if (mat.map) mat.emissiveMap = mat.map;
      mat.emissive = new THREE.Color(0xffe2b8);
      mat.emissiveIntensity = 0;
      glow.push({ mat, scale, venue: true });
      return mat;
    },
    register: (m) => {
      envList.push(m);
      venueOwned.push(m);
      return m;
    },
    resetVenue: () => {
      for (const m of venueOwned) {
        disposeMat(m);
        const i = envList.indexOf(m);
        if (i >= 0) envList.splice(i, 1);
      }
      venueOwned.length = 0;
      for (let i = glow.length - 1; i >= 0; i--) if (glow[i]!.venue) glow.splice(i, 1);
    },
    dispose: () => {
      for (const m of cache.values()) disposeMat(m);
      cache.clear();
      envList.length = 0;
      glow.length = 0;
    },
  };
}
