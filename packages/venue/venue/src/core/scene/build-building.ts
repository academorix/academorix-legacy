// A building: slabs, walls with thickness and openings, glazing, partitions, cores, a roof and a ghost
// outline per level. Everything comes from the building record and the rooms on each level.
import { rectsMinus, rng } from "../model/geometry";
import { levelsOf, type Building, type Rect } from "../model/model";
import { Batch, type BuildCtx, type BuildingRec, type MRect } from "./geo";
import { signCanvas, toTexture } from "./textures";
import { THREE } from "./three";

const T = 0.36;
const SKIN = 0.12;
const PT = 0.16;

interface WallOp {
  a: number;
  b: number;
  type: string;
  sill?: number | undefined;
  head?: number | undefined;
}

function wallRun(
  b: Batch,
  g: Batch,
  o: {
    axis: "x" | "z";
    c: number;
    a0: number;
    a1: number;
    inward: number;
    y0: number;
    y1: number;
    ext: boolean;
    t: number;
    ops: WallOp[];
  },
) {
  const { axis, c, a0, a1, inward, y0, y1, ext, t, ops } = o;
  const box = (
    key: string,
    a: number,
    bb: number,
    ya: number,
    yb: number,
    p0: number,
    p1: number,
  ) => {
    if (bb - a < 1e-3 || yb - ya < 1e-3) return;
    const lo = Math.min(p0, p1);
    const hi = Math.max(p0, p1);
    if (axis === "x") b.span(key, a, ya, lo, bb, yb, hi);
    else b.span(key, lo, ya, a, hi, yb, bb);
  };
  const solid = (a: number, bb: number, ya: number, yb: number) => {
    if (ext) {
      box("plaster", a, bb, ya, yb, c, c + inward * SKIN);
      box("inWall", a, bb, ya, yb, c + inward * SKIN, c + inward * t);
    } else box("inWall", a, bb, ya, yb, c, c + inward * t);
  };
  const cm = c + (inward * t) / 2;
  const pane = (a: number, bb: number, ya: number, yb: number) => {
    if (axis === "x") g.panel("glass", a, cm, bb, cm, ya, yb);
    else g.panel("glass", cm, a, cm, bb, ya, yb);
  };
  const frame = (a: number, ya: number, yb: number, w = 0.07) => {
    if (axis === "x") g.box("alu", w, yb - ya, t * 0.8, a, (ya + yb) / 2, cm);
    else g.box("alu", t * 0.8, yb - ya, w, cm, (ya + yb) / 2, a);
  };
  const rail = (a: number, bb: number, y: number, h = 0.07) => {
    if (axis === "x") g.box("alu", bb - a, h, t * 0.8, (a + bb) / 2, y, cm);
    else g.box("alu", t * 0.8, h, bb - a, cm, y, (a + bb) / 2);
  };
  const H = y1 - y0;
  const list = ops
    .map((p) => ({ ...p, a: Math.max(a0, p.a), b: Math.min(a1, p.b) }))
    .filter((p) => p.b - p.a > 0.3)
    .sort((p, q) => p.a - q.a);
  let cur = a0;
  for (const p of list) {
    if (p.a > cur) solid(cur, p.a, y0, y1);
    const full = p.type === "door" || p.type === "gap" || p.type === "glassfront";
    const sill = full ? 0 : (p.sill ?? 1);
    const head = Math.min(H, p.head ?? (p.type === "door" || p.type === "gap" ? 2.4 : 3.2));
    if (sill > 0) solid(p.a, p.b, y0, y0 + sill);
    if (head < H) solid(p.a, p.b, y0 + head, y1);
    if (p.type !== "gap") {
      pane(p.a, p.b, y0 + sill + 0.04, y0 + head - 0.04);
      const n = Math.max(1, Math.round((p.b - p.a) / (p.type === "door" ? 1.1 : 1.6)));
      for (let i = 0; i <= n; i++) frame(p.a + ((p.b - p.a) * i) / n, y0 + sill, y0 + head);
      rail(p.a, p.b, y0 + head - 0.03);
      if (sill > 0) rail(p.a, p.b, y0 + sill + 0.03);
      if (p.type === "glassfront" || p.type === "glass")
        rail(p.a, p.b, y0 + sill + (head - sill) * 0.35, 0.05);
    } else {
      frame(p.a, y0, y0 + head, 0.1);
      frame(p.b, y0, y0 + head, 0.1);
      rail(p.a, p.b, y0 + head, 0.1);
    }
    cur = p.b;
  }
  if (cur < a1) solid(cur, a1, y0, y1);
}

function balustrade(
  b: Batch,
  g: Batch,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  h = 1.1,
) {
  const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.8));
  g.panel("balustrade", ax, az, bx, bz, y + 0.12, y + h);
  for (let i = 0; i <= n; i++)
    b.box("steel", 0.06, h, 0.06, ax + ((bx - ax) * i) / n, y + h / 2, az + ((bz - az) * i) / n);
  b.rod("steel", 0.03, ax, y + h, az, bx, y + h, bz, 6);
  b.rod("steel", 0.03, ax, y + 0.12, az, bx, y + 0.12, bz, 6);
}

/** Pool basins of the rooms on one level of a building, absolute plan rectangles. */
export function basinsOn(ctx: BuildCtx, bld: Building, k: number): Rect[] {
  const out: Rect[] = [];
  for (const s of ctx.model.spaces) {
    if (s.buildingId !== bld.id || s.kind !== "pool-hall" || levelsOf(s)[0] !== k) continue;
    const p = (s.spec?.pool as number[] | undefined) ?? [2.5, 2.7, 25, 12.5];
    out.push([s.rect[0] + (p[0] ?? 0), s.rect[1] + (p[1] ?? 0), p[2] ?? 25, p[3] ?? 12.5]);
  }
  return out;
}

export function buildBuilding(ctx: BuildCtx, bld: Building, rec: BuildingRec) {
  const M = ctx.M;
  const R = rec.rect;
  const roofMats = new Map<string, THREE.Material>();
  const roofMat = (key: string) => {
    let m = roofMats.get(key);
    if (!m) {
      m = M.register(M.get(key).clone());
      // a clone is the venue's own (faded per building, freed with the venue), but `clone` copied the library's
      // `shared` flag and its maps are the library's: freeing the clone must not free them
      m.userData.shared = false;
      m.userData.borrowsTextures = true;
      m.userData.envBase = 1;
      roofMats.set(key, m);
    }
    return m;
  };
  const roofB = new Batch();
  const last = bld.levels.length - 1;

  bld.levels.forEach((lv, k) => {
    const L = rec.levels[k]!;
    const y0 = L.y0;
    const y1 = L.y1;
    const b = new Batch();
    const g = new Batch();
    // slab, with holes for voids and pool basins
    for (const r of rectsMinus(bld.rect, [...(lv.voids ?? []), ...basinsOn(ctx, bld, k)])) {
      const m = ctx.R(r);
      b.span("paving", m.x0, y0 - 0.3, m.z0, m.x1, y0, m.z1);
    }
    const enclose = lv.enclose ?? [bld.rect];
    if (lv.deck) {
      const d = ctx.R(lv.deck);
      g.floor("deck", d.x0, d.z0, d.x1, d.z1, y0 + 0.006);
      const encl = enclose.map((e) => ctx.R(e));
      const near = (a: number, c: number) => Math.abs(a - c) < 1e-6;
      const sideHasWall = (x0: number, z0: number, x1: number, z1: number) =>
        encl.some((e) =>
          near(x0, x1)
            ? (near(e.x0, x0) || near(e.x1, x0)) &&
              e.z0 <= Math.min(z0, z1) + 1e-6 &&
              e.z1 >= Math.max(z0, z1) - 1e-6
            : (near(e.z0, z0) || near(e.z1, z0)) &&
              e.x0 <= Math.min(x0, x1) + 1e-6 &&
              e.x1 >= Math.max(x0, x1) - 1e-6,
        );
      const edges: [number, number, number, number][] = [
        [d.x0, d.z0, d.x1, d.z0],
        [d.x1, d.z0, d.x1, d.z1],
        [d.x1, d.z1, d.x0, d.z1],
        [d.x0, d.z1, d.x0, d.z0],
      ];
      for (const [ax, az, bx, bz] of edges)
        if (!sideHasWall(ax, az, bx, bz)) balustrade(b, g, ax, az, bx, bz, y0, 1.2);
    }
    // outer walls round each enclosed volume
    const opsFor = (side: string) => bld.openings.filter((o) => o.side === side && o.level === k);
    for (const er of enclose) {
      const E = ctx.R(er);
      const bp = bld.rect;
      const sides = [
        {
          s: "N",
          axis: "x" as const,
          c: E.z0,
          a0: E.x0,
          a1: E.x1,
          inward: 1,
          onEdge: Math.abs(er[1] - bp[1]) < 1e-6,
          along: (fr: number) => R.x0 + fr * R.w,
        },
        {
          s: "S",
          axis: "x" as const,
          c: E.z1,
          a0: E.x0,
          a1: E.x1,
          inward: -1,
          onEdge: Math.abs(er[1] + er[3] - bp[1] - bp[3]) < 1e-6,
          along: (fr: number) => R.x0 + fr * R.w,
        },
        {
          s: "W",
          axis: "z" as const,
          c: E.x0,
          a0: E.z0,
          a1: E.z1,
          inward: 1,
          onEdge: Math.abs(er[0] - bp[0]) < 1e-6,
          along: (fr: number) => R.z0 + fr * R.d,
        },
        {
          s: "E",
          axis: "z" as const,
          c: E.x1,
          a0: E.z0,
          a1: E.z1,
          inward: -1,
          onEdge: Math.abs(er[0] + er[2] - bp[0] - bp[2]) < 1e-6,
          along: (fr: number) => R.z0 + fr * R.d,
        },
      ];
      for (const sd of sides) {
        const ops = sd.onEdge
          ? opsFor(sd.s).map((o) => ({
              a: sd.along(o.a),
              b: sd.along(o.b),
              type: o.type,
              sill: o.sill,
              head: o.head,
            }))
          : [];
        wallRun(b, g, {
          axis: sd.axis,
          c: sd.c,
          a0: sd.a0,
          a1: sd.a1,
          inward: sd.inward,
          y0,
          y1,
          ext: true,
          t: T,
          ops,
        });
      }
    }
    // partitions along the borders of rooms on this level (a doorway in every long run)
    const seen = new Set<string>();
    const rooms = ctx.model.spaces.filter(
      (s) => s.buildingId === bld.id && levelsOf(s).includes(k),
    );
    const onEnclosure = (axis: "x" | "z", c: number, a0: number, a1: number) =>
      enclose.some((er) => {
        const E = ctx.R(er);
        return axis === "x"
          ? (Math.abs(E.z0 - c) < 1e-3 || Math.abs(E.z1 - c) < 1e-3) &&
              E.x0 <= a0 + 1e-3 &&
              E.x1 >= a1 - 1e-3
          : (Math.abs(E.x0 - c) < 1e-3 || Math.abs(E.x1 - c) < 1e-3) &&
              E.z0 <= a0 + 1e-3 &&
              E.z1 >= a1 - 1e-3;
      });
    for (const sp of rooms) {
      const r = ctx.R(sp.rect);
      const open =
        sp.kind === "gallery" ? ["N", "S", "W", "E"][Number(sp.spec?.openSide ?? 0)] : null;
      const segs: [string, "x" | "z", number, number, number, number][] = [
        ["N", "x", r.z0, r.x0, r.x1, 1],
        ["S", "x", r.z1, r.x0, r.x1, -1],
        ["W", "z", r.x0, r.z0, r.z1, 1],
        ["E", "z", r.x1, r.z0, r.z1, -1],
      ];
      for (const [s, axis, c, a0, a1, inward] of segs) {
        if (open === s) continue;
        if (onEnclosure(axis, c, a0, a1)) continue;
        // a double-height room has no floor above its lowest level: no partition there either
        if (sp.levels && sp.levels.length > 1 && k !== levelsOf(sp)[0]) continue;
        const key = `${axis}${c.toFixed(2)}:${a0.toFixed(2)}:${a1.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const len = a1 - a0;
        const mid = (a0 + a1) / 2;
        wallRun(b, g, {
          axis,
          c,
          a0,
          a1,
          inward,
          y0,
          y1,
          ext: false,
          t: PT,
          ops: len >= 3.5 ? [{ a: mid - 0.6, b: mid + 0.6, type: "gap" }] : [],
        });
      }
    }
    for (const core of bld.cores) {
      const c = ctx.R(core.rect);
      b.span("core", c.x0, y0 - (k ? 0.3 : 0), c.z0, c.x1, y1, c.z1);
      if (core.kind === "stairs")
        g.box("alu", Math.min(0.9, c.w * 0.6), 2.1, 0.06, c.x1 - 0.5, y0 + 1.05, c.z1 + 0.03);
      else g.box("galv", Math.min(1, c.w * 0.8), 2.1, 0.06, c.cx, y0 + 1.05, c.z1 + 0.03);
    }
    // the academy's fascia: a band in its accent just under the roof edge, all round each enclosed volume
    if (ctx.brand && k === last)
      for (const er of enclose) {
        const E = ctx.R(er);
        const fy0 = y1 - 0.46;
        const fy1 = y1 - 0.06;
        const o = 0.05;
        b.span("brand", E.x0 - o, fy0, E.z0 - o, E.x1 + o, fy1, E.z0);
        b.span("brand", E.x0 - o, fy0, E.z1, E.x1 + o, fy1, E.z1 + o);
        b.span("brand", E.x0 - o, fy0, E.z0, E.x0, fy1, E.z1);
        b.span("brand", E.x1, fy0, E.z0, E.x1 + o, fy1, E.z1);
      }
    b.flush(L.group, (key) => M.get(key), { cast: true, receive: true, name: `${bld.id}:L${k}` });
    // the academy's name on the front of its first building (a painted sign, when there is a painter)
    if (ctx.brand?.name && ctx.painter && k === last && ctx.model.buildings[0]?.id === bld.id) {
      const E = ctx.R(enclose[0]!);
      const sw = Math.min(8, Math.max(2, E.w * 0.6));
      const signMat = M.register(
        new THREE.MeshStandardMaterial({
          map: toTexture(
            signCanvas(ctx.painter, ctx.brand.name, undefined, 768, 128, ctx.brand.accent),
            {
              wrap: false,
            },
          ),
          roughness: 0.5,
          emissive: 0xffffff,
          emissiveIntensity: 0,
        }),
      );
      signMat.emissiveMap = signMat.map;
      ctx.signs.push(signMat);
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(sw, (sw * 128) / 768), signMat);
      sg.position.set(E.cx, y1 - 1.05, E.z1 + 0.07);
      sg.name = `brand-sign:${bld.id}`;
      L.group.add(sg);
    }
    g.flush(L.group, (key) => M.get(key), {
      castFor: { glass: false, balustrade: false },
      receive: false,
      name: `${bld.id}:glass${k}`,
    });

    if (k === last) {
      for (const er of enclose) {
        const E = ctx.R(er);
        const gable = bld.roof.type === "gable" && E.w >= E.d;
        const ce = new THREE.PlaneGeometry(Math.max(0.1, E.w - T * 2), Math.max(0.1, E.d - T * 2));
        ce.rotateX(Math.PI / 2);
        ce.translate(E.cx, y1 - 0.02, E.cz);
        roofB.push("ceiling", ce);
        if (!gable) {
          roofB.span("roofFlat", E.x0 - 0.25, y1, E.z0 - 0.25, E.x1 + 0.25, y1 + 0.3, E.z1 + 0.25);
          const py = y1 + 0.3;
          roofB.span("plaster", E.x0 - 0.25, py, E.z0 - 0.25, E.x1 + 0.25, py + 0.32, E.z0 - 0.05);
          roofB.span("plaster", E.x0 - 0.25, py, E.z1 + 0.05, E.x1 + 0.25, py + 0.32, E.z1 + 0.25);
          roofB.span("plaster", E.x0 - 0.25, py, E.z0 - 0.05, E.x0 - 0.05, py + 0.32, E.z1 + 0.05);
          roofB.span("plaster", E.x1 + 0.05, py, E.z0 - 0.05, E.x1 + 0.25, py + 0.32, E.z1 + 0.05);
          const rnd = rng(Math.round(Math.abs(E.x0 * 13 + E.z0 * 7)) + 5);
          const n = Math.max(1, Math.round((E.w * E.d) / 140));
          for (let i = 0; i < n; i++) {
            const px = E.x0 + 2 + rnd() * Math.max(0.1, E.w - 5);
            const pz = E.z0 + 2 + rnd() * Math.max(0.1, E.d - 5);
            roofB.box("galv", 1.8, 1.0, 1.2, px, py + 0.5, pz);
            roofB.box("steelDark", 1.2, 0.08, 0.8, px, py + 1.04, pz);
          }
        } else {
          const rise = bld.roof.rise;
          const oh = 0.5;
          const half = E.d / 2;
          const slope = rise / half;
          const alpha = Math.atan(slope);
          const len = Math.hypot(half + oh, rise + slope * oh);
          const w = E.w + 2 * oh;
          const midY = y1 + (rise - slope * oh) / 2;
          roofB.box("roofMetal", w, 0.22, len, E.cx, midY, (E.z0 - oh + E.cz) / 2, 0, -alpha, 0);
          roofB.box("roofMetal", w, 0.22, len, E.cx, midY, (E.z1 + oh + E.cz) / 2, 0, alpha, 0);
          roofB.box("steel", w, 0.2, 0.34, E.cx, y1 + rise + 0.08, E.cz);
          for (const x of [E.x0, E.x1 - T]) {
            const sh = new THREE.Shape();
            sh.moveTo(-half, 0);
            sh.lineTo(half, 0);
            sh.lineTo(0, rise);
            sh.lineTo(-half, 0);
            const eg = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false });
            eg.rotateY(-Math.PI / 2);
            eg.translate(x + T, y1, E.cz);
            const clean = new THREE.BufferGeometry();
            clean.setAttribute("position", eg.attributes.position!);
            clean.setAttribute("normal", eg.attributes.normal!);
            clean.setAttribute("uv", eg.attributes.uv!);
            roofB.push("plaster", clean);
          }
        }
      }
    }
    // the ghost outline of this level (shown when the level is hidden)
    const gb = new THREE.BoxGeometry(R.w, lv.height, R.d);
    const ghost = new THREE.LineSegments(new THREE.EdgesGeometry(gb), ctx.shared.mats.ghostLine);
    ghost.position.set(R.cx, (y0 + y1) / 2, R.cz);
    ghost.visible = false;
    ghost.name = `ghost:${bld.id}:${k}`;
    L.ghost = ghost;
    L.root.add(ghost);
    gb.dispose();
  });

  const top = rec.levels[last]!;
  const roofGroup = new THREE.Group();
  roofGroup.name = `roof:${bld.id}`;
  const meshes = roofB.flush(roofGroup, (key) => roofMat(key), {
    cast: true,
    receive: true,
    name: "roof",
  });
  top.group.add(roofGroup);
  rec.roof = { group: roofGroup, meshes, mats: [...roofMats.values()], opacity: 1 };
}

export type { MRect };
