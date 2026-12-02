// Builds a whole venue from its model: the site, each building with its levels, each space by its kind,
// then a click volume and an outline per space. The same model always builds the same scene (G1): the
// builders read only the model and the painter; nothing here reads a clock or Math.random.
import { kindOf } from "../model/kinds";
import { levelBases, levelsOf, type Space, type VenueModel } from "../model/model";
import { basinsOn, buildBuilding } from "./build-building";
import {
  buildChanging,
  buildFitness,
  buildGallery,
  buildMatHall,
  buildPickup,
  buildPoolHall,
  buildReception,
  buildStudio,
  basinOf,
} from "./build-rooms";
import {
  buildCanopy,
  buildCarPark,
  buildGymnastics,
  buildHandball,
  buildMultiUse,
  buildStand,
  buildStore,
  buildTrack,
  buildVolleyball,
} from "./build-kinds";
import { buildSite } from "./build-site";
import { buildBasketball, buildFootball, buildPadel, buildSlab, buildTennis } from "./build-sport";
import {
  disposeObject,
  markShared,
  mrect,
  type Brand,
  rectRing,
  type BuildCtx,
  type BuildingRec,
  type Lamp,
  type LevelRec,
  type MRect,
  type Shared,
} from "./geo";
import { createMaterials, type Materials } from "./materials";
import {
  dashCanvas,
  edgeCanvas,
  glowCanvas,
  radialCanvas,
  causticCanvas,
  toTexture,
  type Painter,
} from "./textures";
import { THREE } from "./three";

export interface SpaceRecord {
  id: string;
  space: Space;
  /** World rectangle before rotation (centre is the space's centre). */
  rect: MRect;
  rotation: number;
  building: BuildingRec | null;
  levels: number[];
  /** The group the space was built in (at its centre, turned with it). */
  group: THREE.Group;
  /** Invisible boxes a pointer ray hits; userData.spaceId. */
  hits: THREE.Mesh[];
  /** Label anchors, world metres: above the roof, and at its own level (cut-away). */
  anchorTop: THREE.Vector3;
  anchorLevel: THREE.Vector3;
  outline: {
    core: THREE.Mesh;
    glow: THREE.Mesh;
    fill: THREE.Mesh;
    matCore: THREE.MeshBasicMaterial;
    matGlow: THREE.MeshBasicMaterial;
    matFill: THREE.MeshBasicMaterial;
    op: number;
    glowOp: number;
    fillOp: number;
  };
  choosable: boolean;
}

export interface VenueScene {
  model: VenueModel;
  root: THREE.Group;
  spaces: Map<string, SpaceRecord>;
  buildings: Map<string, BuildingRec>;
  lamps: Lamp[];
  hits: THREE.Mesh[];
  signs: THREE.MeshStandardMaterial[];
  waterMat: THREE.Material | null;
  /** Half the plot's size, world metres (the venue is centred on the origin). */
  half: { x: number; z: number };
  dispose(): void;
}

export function sharedAssets(painter: Painter | null): Shared {
  const tex = (make: () => THREE.Texture) => (painter ? make() : null);
  const edge = tex(() => toTexture(edgeCanvas(painter!), { srgb: false, wrap: false }));
  const bollardGlow = tex(() =>
    toTexture(
      radialCanvas(painter!, [
        [0, "rgba(255,214,150,0.9)"],
        [0.4, "rgba(255,190,110,0.28)"],
        [1, "rgba(255,170,90,0)"],
      ]),
      { wrap: false, aniso: false },
    ),
  );
  const shared: Shared = {
    tex: {
      dash: tex(() => toTexture(dashCanvas(painter!, true), { repeat: [1 / 1.4, 1] })),
      dashFine: tex(() => toTexture(dashCanvas(painter!, true), { repeat: [1 / 0.7, 1] })),
      solid: tex(() => toTexture(dashCanvas(painter!, false), { repeat: [1 / 3, 1] })),
      glowRibbon: tex(() => toTexture(glowCanvas(painter!), { srgb: false, wrap: false })),
      radial: tex(() =>
        toTexture(
          radialCanvas(painter!, [
            [0, "rgba(255,255,255,1)"],
            [0.25, "rgba(255,240,215,0.55)"],
            [1, "rgba(255,240,215,0)"],
          ]),
          { wrap: false, aniso: false },
        ),
      ),
      caustic: tex(() => toTexture(causticCanvas(painter!), { srgb: false })),
      edge,
      bollardGlow,
    },
    mats: {
      ghostLine: new THREE.LineBasicMaterial({
        color: 0xd8e2c0,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        toneMapped: false,
      }),
      ghostFill: new THREE.MeshBasicMaterial({
        color: 0xc8f23a,
        transparent: true,
        opacity: 0.03,
        depthWrite: false,
        toneMapped: false,
      }),
      contact: new THREE.MeshBasicMaterial({
        color: 0x000000,
        alphaMap: edge,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      }),
      bollard: new THREE.MeshStandardMaterial({
        color: 0xddd6c4,
        emissive: 0xffc27a,
        emissiveIntensity: 0,
      }),
      bollardGlow: new THREE.MeshBasicMaterial({
        map: bollardGlow,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        fog: false,
      }),
    },
    uniforms: { time: { value: 0 } },
  };
  for (const t of Object.values(shared.tex)) if (t) markShared(t);
  for (const m of Object.values(shared.mats)) markShared(m);
  return shared;
}

/** Frees the shared assets (textures, their canvases, materials): once, by whoever made them. */
export function disposeSharedAssets(shared: Shared) {
  for (const t of Object.values(shared.tex)) t?.dispose();
  for (const m of Object.values(shared.mats)) m.dispose();
}

export interface BuildOptions {
  painter?: Painter | null;
  /** Reuse a material library across venues (the view keeps one). */
  materials?: Materials;
  shared?: Shared;
  /** The academy's colours: an accent (hex like "#12ab34") for fascias, bollards, flags and signs, and its name for the main sign. Neutral when absent or not a hex. */
  brand?: { accent: string; name?: string } | null;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Only a plain 6-digit hex is taken, so nothing else can reach a canvas colour. */
export function cleanBrand(b: BuildOptions["brand"]): Brand | null {
  if (!b || !HEX.test(b.accent)) return null;
  const name = [...(b.name ?? "")]
    .map((c) => (c.charCodeAt(0) < 32 ? " " : c))
    .join("")
    .trim()
    .slice(0, 40);
  return name ? { accent: b.accent.toLowerCase(), name } : { accent: b.accent.toLowerCase() };
}

export function buildVenueScene(model: VenueModel, opts: BuildOptions = {}): VenueScene {
  const painter = opts.painter ?? null;
  // What this call made it frees with the scene; what the caller passed in stays the caller's.
  const ownMaterials = !opts.materials;
  const ownShared = !opts.shared;
  const M = opts.materials ?? createMaterials(painter);
  const shared = opts.shared ?? sharedAssets(painter);
  const brand = cleanBrand(opts.brand);
  M.setBrand(brand?.accent ?? null);
  const root = new THREE.Group();
  root.name = `venue:${model.name}`;
  const cx = model.plot.size[0] / 2;
  const cy = model.plot.size[1] / 2;
  const ctx: BuildCtx = {
    model,
    M,
    painter,
    root,
    shared,
    X: (x) => x - cx,
    Z: (y) => y - cy,
    R: (r) => mrect(r[0] - cx, r[1] - cy, r[2], r[3]),
    buildings: new Map(),
    pits: [],
    lamps: [],
    signs: [],
    waterMat: null,
    brand,
  };
  // pool basins at ground level are holes in the ground
  for (const s of model.spaces)
    if (s.kind === "pool-hall" && (levelsOf(s)[0] ?? 0) === 0) {
      const b = basinOf(s, mrect(-s.rect[2] / 2, -s.rect[3] / 2, s.rect[2], s.rect[3]));
      ctx.pits.push(
        mrect(
          b.x0 + ctx.X(s.rect[0] + s.rect[2] / 2),
          b.z0 + ctx.Z(s.rect[1] + s.rect[3] / 2),
          b.w,
          b.d,
        ),
      );
    }
  void basinsOn;

  for (const bld of model.buildings) {
    const bases = levelBases(bld);
    const rec: BuildingRec = {
      id: bld.id,
      name: bld.name,
      rect: ctx.R(bld.rect),
      levels: [],
      roof: null,
      roofType: bld.roof.type,
      roofRise: bld.roof.rise,
    };
    bld.levels.forEach((lv, k) => {
      const L: LevelRec = {
        k,
        id: lv.id,
        name: lv.name,
        short: lv.short,
        root: new THREE.Group(),
        group: new THREE.Group(),
        ghost: null,
        y0: bases[k]!,
        y1: bases[k]! + lv.height,
        h: lv.height,
        offset: 0,
        target: 0,
        solid: true,
      };
      L.root.name = `${bld.id}:level:${lv.id}`;
      L.root.add(L.group);
      root.add(L.root);
      rec.levels.push(L);
    });
    ctx.buildings.set(bld.id, rec);
  }

  buildSite(ctx);
  for (const bld of model.buildings) buildBuilding(ctx, bld, ctx.buildings.get(bld.id)!);

  const records = new Map<string, SpaceRecord>();
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hits: THREE.Mesh[] = [];
  for (const sp of model.spaces) {
    const rec = sp.buildingId ? (ctx.buildings.get(sp.buildingId) ?? null) : null;
    const lv = levelsOf(sp);
    const L0 = rec ? rec.levels[lv[0]!]! : null;
    const parent = L0 ? L0.group : root;
    const y0 = L0 ? L0.y0 : 0;
    const R = ctx.R(sp.rect);
    // the space's own frame: a group at its centre, turned with it (plan clockwise = world -Y)
    const g = new THREE.Group();
    g.name = `space:${sp.id}`;
    g.position.set(R.cx, 0, R.cz);
    g.rotation.y = -(sp.rotation * Math.PI) / 180;
    parent.add(g);
    const r = mrect(-R.w / 2, -R.d / 2, R.w, R.d);
    const kind = kindOf(sp.kind);
    switch (kind.key) {
      case "football":
      case "futsal":
        buildFootball(ctx, sp, g, r);
        break;
      case "padel":
        buildPadel(ctx, sp, g, r, y0);
        break;
      case "tennis":
        buildTennis(ctx, sp, g, r);
        break;
      case "basketball":
        buildBasketball(ctx, sp, g, r);
        break;
      case "pool-hall":
        buildPoolHall(ctx, sp, g, r, y0);
        break;
      case "mat-hall":
        buildMatHall(ctx, sp, g, r, y0);
        break;
      case "reception":
        buildReception(ctx, sp, g, r, y0);
        break;
      case "changing":
        buildChanging(ctx, sp, g, r, y0);
        break;
      case "studio":
        buildStudio(ctx, sp, g, r, y0);
        break;
      case "gallery":
        buildGallery(ctx, sp, g, r, y0);
        break;
      case "fitness":
        buildFitness(ctx, sp, g, r, y0);
        break;
      case "pickup":
        buildPickup(ctx, sp, g, r);
        break;
      case "volleyball":
        buildVolleyball(ctx, sp, g, r, y0);
        break;
      case "handball":
        buildHandball(ctx, sp, g, r, y0);
        break;
      case "gymnastics":
        buildGymnastics(ctx, sp, g, r, y0);
        break;
      case "multi-use":
        buildMultiUse(ctx, sp, g, r, y0);
        break;
      case "track":
        buildTrack(ctx, sp, g, r);
        break;
      case "car-park":
        buildCarPark(ctx, sp, g, r);
        break;
      case "stand":
        buildStand(ctx, sp, g, r, y0);
        break;
      case "canopy":
        buildCanopy(ctx, sp, g, r, y0);
        break;
      case "store":
        buildStore(ctx, sp, g, r, y0);
        break;
      case "part":
        break; // drawn by its whole; it has its own click volume and outline below
      default:
        if (L0) floorSlabIndoor(ctx, sp, g, r, y0);
        else buildSlab(ctx, sp, g, r);
    }

    // click volumes: one per level the space occupies, under that level so it hides with it
    const top = rec && L0 ? rec.levels[lv[lv.length - 1]!]! : null;
    const roofRise =
      rec && top && top.k === rec.levels.length - 1
        ? rec.roofType === "gable"
          ? rec.roofRise + 0.6
          : 1.3
        : 0;
    const choosable = !sp.group;
    const spaceHits: THREE.Mesh[] = [];
    if (choosable) {
      if (rec) {
        for (const k of lv) {
          const Lk = rec.levels[k]!;
          const h = Lk.h + (k === rec.levels.length - 1 ? roofRise : 0);
          const box = new THREE.Mesh(new THREE.BoxGeometry(R.w, h, R.d), hitMat);
          box.position.set(R.cx, Lk.y0 + h / 2, R.cz);
          box.userData = { spaceId: sp.id, level: k, enabled: true };
          box.visible = false;
          box.name = `hit:${sp.id}:${k}`;
          Lk.group.add(box);
          spaceHits.push(box);
        }
      } else {
        const H = kindOf(
          sp.parentId ? (model.spaces.find((x) => x.id === sp.parentId)?.kind ?? sp.kind) : sp.kind,
        ).hitHeight;
        const box = new THREE.Mesh(new THREE.BoxGeometry(R.w, H, R.d), hitMat);
        box.position.set(0, H / 2 + 0.04, 0);
        box.userData = { spaceId: sp.id, level: null, enabled: true };
        box.visible = false;
        box.name = `hit:${sp.id}`;
        g.add(box);
        spaceHits.push(box);
      }
      hits.push(...spaceHits);
    }
    // outline: a core ribbon, a soft glow ribbon and a faint fill (styled by the view)
    const y = y0 + (rec ? 0.07 : 0.085);
    const mk = (p: THREE.MeshBasicMaterialParameters) =>
      M.register(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          opacity: 0,
          side: THREE.DoubleSide,
          fog: false,
          ...p,
        }),
      );
    const matCore = mk({ map: shared.tex.solid });
    const matGlow = mk({ alphaMap: shared.tex.glowRibbon, blending: THREE.AdditiveBlending });
    const matFill = mk({});
    const inset = 0.28;
    const core = new THREE.Mesh(
      rectRing(r.x0 + inset, r.z0 + inset, r.x1 - inset, r.z1 - inset, 0.32, y),
      matCore,
    );
    const glow = new THREE.Mesh(
      rectRing(
        r.x0 + inset - 0.1,
        r.z0 + inset - 0.1,
        r.x1 - inset + 0.1,
        r.z1 - inset + 0.1,
        1.3,
        y - 0.002,
      ),
      matGlow,
    );
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(
        Math.max(0.1, r.w - 2 * inset),
        Math.max(0.1, r.d - 2 * inset),
      ).rotateX(-Math.PI / 2),
      matFill,
    );
    fill.position.set(0, y - 0.004, 0);
    for (const o of [core, glow, fill]) {
      o.renderOrder = 5;
      o.userData.noAO = true;
      o.frustumCulled = false;
      o.visible = false;
      o.name = `outline:${sp.id}`;
      g.add(o);
    }
    const anchorTop = new THREE.Vector3(
      R.cx,
      rec && top ? top.y1 + roofRise + 1.4 : kind.hitHeight + 1.2,
      R.cz,
    );
    const anchorLevel = new THREE.Vector3(
      R.cx,
      L0 ? L0.y0 + Math.min(L0.h, 4.2) * 0.62 : anchorTop.y,
      R.cz,
    );
    records.set(sp.id, {
      id: sp.id,
      space: sp,
      rect: R,
      rotation: sp.rotation,
      building: rec,
      levels: lv,
      group: g,
      hits: spaceHits,
      anchorTop,
      anchorLevel,
      outline: { core, glow, fill, matCore, matGlow, matFill, op: 0, glowOp: 0, fillOp: 0 },
      choosable,
    });
  }

  root.updateMatrixWorld(true);
  for (const l of ctx.lamps) l.spot.getWorldPosition(l.pos);

  return {
    model,
    root,
    spaces: records,
    buildings: ctx.buildings,
    lamps: ctx.lamps,
    hits,
    signs: ctx.signs,
    waterMat: ctx.waterMat,
    half: { x: cx, z: cy },
    dispose() {
      disposeObject(root);
      M.resetVenue();
      hitMat.dispose();
      root.parent?.remove(root);
      if (ownMaterials) M.dispose();
      if (ownShared) disposeSharedAssets(shared);
    },
  };
}

/** An indoor room of a kind with no builder: its floor, tiled. */
function floorSlabIndoor(ctx: BuildCtx, sp: Space, g: THREE.Group, r: MRect, y0: number) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(r.w, r.d).rotateX(-Math.PI / 2),
    ctx.M.surface(sp),
  );
  mesh.position.set(0, y0 + 0.012, 0);
  mesh.receiveShadow = true;
  mesh.name = `surface:${sp.id}`;
  g.add(mesh);
}

/** What a build made, for the number tests and the bench (deterministic: same model, same counts). */
export interface SceneCounts {
  objects: number;
  meshes: number;
  instances: number;
  triangles: number;
  lamps: number;
  hitVolumes: number;
  choosable: number;
  materials: number;
}

export function sceneCounts(scene: VenueScene): SceneCounts {
  let objects = 0;
  let meshes = 0;
  let instances = 0;
  let triangles = 0;
  const mats = new Set<string>();
  scene.root.traverse((o) => {
    objects++;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.name.startsWith("hit:") || mesh.name.startsWith("outline:")) return;
    meshes++;
    const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
    instances += inst;
    const g = mesh.geometry;
    const tris = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    triangles += tris * inst;
    const mat = mesh.material as THREE.Material;
    mats.add(mat.name || mat.uuid.slice(0, 0) || mat.type);
  });
  return {
    objects,
    meshes,
    instances,
    triangles: Math.round(triangles),
    lamps: scene.lamps.length,
    hitVolumes: scene.hits.length,
    choosable: [...scene.spaces.values()].filter((s) => s.choosable).length,
    materials: mats.size,
  };
}
