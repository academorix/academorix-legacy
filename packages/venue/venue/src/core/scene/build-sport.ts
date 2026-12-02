// Outdoor sport spaces: football and futsal, padel, tennis, basketball; and the plain slab for any other
// kind. Each builds in the space's own frame: a group at the space's centre, turned with it, so `r` is the
// space's rectangle centred on the origin.
import { flag, num, nums, specOf } from "../model/kinds";
import { TENNIS } from "../model/markings";
import type { Space } from "../model/model";
import { floodMast } from "./build-lights";
import { Batch, type BuildCtx, type MRect } from "./geo";
import { padelNetCanvas, toTexture } from "./textures";
import { THREE } from "./three";

/** Painted surfaces sit 4 cm above the paving. */
export const SURFACE_Y = 0.04;

export function surfacePlane(
  ctx: BuildCtx,
  parent: THREE.Object3D,
  sp: Space,
  r: MRect,
  y = SURFACE_Y,
) {
  const g = new THREE.PlaneGeometry(r.w, r.d);
  g.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, ctx.M.surface(sp));
  mesh.position.set(r.cx, y, r.cz);
  mesh.receiveShadow = true;
  mesh.name = `surface:${sp.id}`;
  parent.add(mesh);
  return mesh;
}

/** Posts, rails and a see-through mesh along the edges of a rectangle. */
function fence(
  b: Batch,
  r: MRect,
  { inset = 0, h = 1.2, y = SURFACE_Y, post = "galv", mesh = "chain", step = 2.5 },
) {
  const x0 = r.x0 + inset;
  const x1 = r.x1 - inset;
  const z0 = r.z0 + inset;
  const z1 = r.z1 - inset;
  const run = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++)
      b.cyl(post, 0.04, 0.04, h, ax + ((bx - ax) * i) / n, y + h / 2, az + ((bz - az) * i) / n, 6);
    b.panel(mesh, ax, az, bx, bz, y + 0.05, y + h - 0.04);
    b.rod(post, 0.025, ax, y + h, az, bx, y + h, bz, 5);
    b.rod(post, 0.02, ax, y + 0.3, az, bx, y + 0.3, bz, 5);
  };
  run(x0, z0, x1, z0);
  run(x1, z0, x1, z1);
  run(x1, z1, x0, z1);
  run(x0, z1, x0, z0);
}

export function goal(
  b: Batch,
  x: number,
  z: number,
  dir: number,
  gw: number,
  gd: number,
  y: number,
  H: number,
) {
  const hw = gw / 2;
  const BH = H / 2;
  const rad = 0.055;
  const fx = x;
  const bx = x + dir * gd;
  b.cyl("white", rad, rad, H, fx, y + H / 2, z - hw, 10);
  b.cyl("white", rad, rad, H, fx, y + H / 2, z + hw, 10);
  b.rod("white", rad, fx, y + H, z - hw, fx, y + H, z + hw, 10);
  b.rod("white", 0.04, fx, y + H, z - hw, bx, y + BH, z - hw, 8);
  b.rod("white", 0.04, fx, y + H, z + hw, bx, y + BH, z + hw, 8);
  b.rod("white", 0.04, bx, y + BH, z - hw, bx, y + BH, z + hw, 8);
  b.rod("white", 0.04, bx, y, z - hw, bx, y + BH, z - hw, 8);
  b.rod("white", 0.04, bx, y, z + hw, bx, y + BH, z + hw, 8);
  b.quad(
    "netMat",
    [fx, y + H, z - hw],
    [fx, y + H, z + hw],
    [bx, y + BH, z + hw],
    [bx, y + BH, z - hw],
  );
  b.quad("netMat", [bx, y + BH, z - hw], [bx, y + BH, z + hw], [bx, y, z + hw], [bx, y, z - hw]);
  b.quad("netMat", [fx, y + H, z - hw], [fx, y, z - hw], [bx, y, z - hw], [bx, y + BH, z - hw]);
  b.quad("netMat", [fx, y + H, z + hw], [fx, y, z + hw], [bx, y, z + hw], [bx, y + BH, z + hw]);
}

export function buildFootball(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  const s = specOf(sp);
  const inset = num(s, "inset", 1.4);
  surfacePlane(ctx, parent, sp, r);
  const b = new Batch();
  fence(b, r, { inset: 0.15, h: 1.15 });
  const [gd = 0.8, gw = 5] = nums(s, "goal");
  const goalH = gw >= 4 ? 2 : 2; // 7-a-side and futsal goals are both 2 m high
  goal(b, r.x0 + inset, r.cz, -1, gw, gd, SURFACE_Y, goalH);
  goal(b, r.x1 - inset, r.cz, 1, gw, gd, SURFACE_Y, goalH);
  for (const [fx, fz] of [
    [r.x0 + inset, r.z0 + inset],
    [r.x1 - inset, r.z0 + inset],
    [r.x0 + inset, r.z1 - inset],
    [r.x1 - inset, r.z1 - inset],
  ] as const) {
    b.cyl("white", 0.012, 0.012, 1.5, fx, SURFACE_Y + 0.75, fz, 5);
    b.box("lime", 0.3, 0.22, 0.01, fx + 0.15, SURFACE_Y + 1.38, fz);
  }
  // the technical area bench
  b.box("steelDark", 3.2, 0.06, 0.4, r.cx, SURFACE_Y + 0.45, r.z1 + 0.9);
  b.box("steelDark", 3.2, 0.4, 0.05, r.cx, SURFACE_Y + 0.7, r.z1 + 1.1);
  b.flush(parent, (k) => ctx.M.get(k), {
    castFor: { netMat: false, chain: false },
    name: `football:${sp.id}`,
  });
  if (!flag(s, "lit", true)) return;
  const masts = num(s, "masts", 4);
  const mastH = num(s, "mastHeight", 15);
  const spots: [number, number, number][] =
    masts >= 4
      ? [
          [r.x0 - 1.4, r.z0 - 1.4, 1],
          [r.x1 + 1.4, r.z0 - 1.4, 2],
          [r.x1 + 1.4, r.z1 + 1.4, 3],
          [r.x0 - 1.4, r.z1 + 1.4, 4],
        ]
      : [
          [r.cx - r.w * 0.2, r.z0 - 1.3, 1],
          [r.cx + r.w * 0.2, r.z1 + 1.3, 2],
        ];
  const far = Math.hypot(r.w / 2, r.d / 2);
  for (const [x, z, n] of spots)
    floodMast(ctx, parent, {
      x,
      z,
      h: mastH,
      aim: [r.cx, 0, r.cz],
      spaceId: sp.id,
      number: n,
      angle: Math.min(1.15, Math.atan2(far * 0.95, mastH) + 0.15),
      penumbra: 0.8,
      cols: 3,
      rows: 2,
      power: masts >= 4 ? 1500 : 650,
    });
}

export function buildPadel(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0 = 0) {
  const s = specOf(sp);
  const y = y0 + SURFACE_Y;
  surfacePlane(ctx, parent, sp, r, y);
  const b = new Batch();
  // the walls stand on the court's edge: 20 x 10 m inside them
  const x0 = r.x0;
  const x1 = r.x1;
  const z0 = r.z0;
  const z1 = r.z1;
  const H = 3.0;
  const HT = 4.0;
  const postRun = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
    for (let i = 0; i <= n; i++)
      b.box(
        "steelDark",
        0.08,
        HT,
        0.08,
        ax + ((bx - ax) * i) / n,
        y + HT / 2,
        az + ((bz - az) * i) / n,
      );
    b.rod("steelDark", 0.03, ax, y + HT, az, bx, y + HT, bz, 6);
  };
  postRun(x0, z0, x1, z0);
  postRun(x1, z0, x1, z1);
  postRun(x1, z1, x0, z1);
  postRun(x0, z1, x0, z0);
  for (const x of [x0, x1]) {
    b.panel("padelGlass", x, z0, x, z1, y + 0.03, y + H);
    b.panel("meshPadel", x, z0, x, z1, y + H, y + HT);
  }
  for (const z of [z0, z1]) {
    b.panel("padelGlass", x0, z, x0 + 2, z, y + 0.03, y + H);
    b.panel("padelGlass", x1 - 2, z, x1, z, y + 0.03, y + H);
    b.panel("meshPadel", x0 + 2, z, x1 - 2, z, y + 0.03, y + H);
    b.panel("meshPadel", x0, z, x1, z, y + H, y + HT);
  }
  b.cyl("steelDark", 0.05, 0.05, 1.07, r.cx, y + 0.535, z0 + 0.05, 8);
  b.cyl("steelDark", 0.05, 0.05, 1.07, r.cx, y + 0.535, z1 - 0.05, 8);
  b.flush(parent, (k) => ctx.M.get(k), {
    castFor: { padelGlass: false, meshPadel: false },
    name: `padel:${sp.id}`,
  });
  const netMat = ctx.M.register(
    ctx.painter
      ? new THREE.MeshStandardMaterial({
          map: toTexture(padelNetCanvas(ctx.painter), { wrap: false }),
          alphaTest: 0.3,
          alphaToCoverage: true,
          side: THREE.DoubleSide,
          roughness: 0.9,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xeeeeee,
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
          roughness: 0.9,
        }),
  );
  const net = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0 - 0.2, 0.92), netMat);
  net.rotation.y = Math.PI / 2;
  net.position.set(r.cx, y + 0.55, r.cz);
  net.castShadow = true;
  net.name = `padel-net:${sp.id}`;
  parent.add(net);
  if (flag(s, "lit", true))
    floodMast(ctx, parent, {
      x: r.x1 + 0.6,
      z: r.cz,
      y0,
      h: 7,
      aim: [r.cx, y0, r.cz],
      spaceId: sp.id,
      number: 1,
      angle: 0.85,
      penumbra: 0.7,
      cols: 2,
      rows: 1,
      power: 260,
    });
}

export function buildTennis(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  surfacePlane(ctx, parent, sp, r);
  const b = new Batch();
  fence(b, r, { inset: 0.5, h: 3.4, step: 3, mesh: "chain" });
  const hw = TENNIS.width / 2 + TENNIS.netOut;
  b.cyl("steelDark", 0.05, 0.05, 1.07, r.cx, SURFACE_Y + 0.535, r.cz - hw, 8);
  b.cyl("steelDark", 0.05, 0.05, 1.07, r.cx, SURFACE_Y + 0.535, r.cz + hw, 8);
  b.quad(
    "netMat",
    [r.cx, SURFACE_Y + 1.0, r.cz - hw],
    [r.cx, SURFACE_Y + 1.0, r.cz + hw],
    [r.cx, SURFACE_Y + 0.08, r.cz + hw],
    [r.cx, SURFACE_Y + 0.08, r.cz - hw],
  );
  b.box("white", 0.04, 0.08, hw * 2, r.cx, SURFACE_Y + 1.0, r.cz);
  b.box("steelDark", 0.5, 0.06, 0.5, r.cx + 0.4, SURFACE_Y + 1.7, r.cz + hw + 0.5);
  b.box("steelDark", 0.05, 1.7, 0.05, r.cx + 0.2, SURFACE_Y + 0.85, r.cz + hw + 0.3);
  b.box("steelDark", 0.05, 1.7, 0.05, r.cx + 0.6, SURFACE_Y + 0.85, r.cz + hw + 0.3);
  b.flush(parent, (k) => ctx.M.get(k), {
    castFor: { netMat: false, chain: false },
    name: `tennis:${sp.id}`,
  });
  if (flag(specOf(sp), "lit", true))
    for (const [x, z, n] of [
      [r.cx - 8, r.z0 - 0.9, 1],
      [r.cx + 8, r.z1 + 0.9, 2],
    ] as const)
      floodMast(ctx, parent, {
        x,
        z,
        h: 10,
        aim: [r.cx, 0, r.cz],
        spaceId: sp.id,
        number: n,
        angle: 0.95,
        penumbra: 0.8,
        cols: 3,
        rows: 1,
        power: 480,
      });
}

export function buildBasketball(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  const s = specOf(sp);
  const inset = num(s, "inset", 2);
  const hoop = num(s, "hoop", 1.575);
  surfacePlane(ctx, parent, sp, r);
  const b = new Batch();
  const hoops: number[] = [];
  for (const dir of [1, -1]) {
    const baseX = dir === 1 ? r.x0 + inset : r.x1 - inset;
    const poleX = baseX - dir * 0.7;
    const boardX = baseX + dir * 1.2;
    const rimX = baseX + dir * hoop;
    b.cyl("steelDark", 0.1, 0.12, 3.5, poleX, SURFACE_Y + 1.75, r.cz, 10);
    b.box("bagBlue", 0.5, 1.9, 0.6, poleX, SURFACE_Y + 0.95, r.cz);
    b.rod(
      "steelDark",
      0.05,
      poleX,
      SURFACE_Y + 3.45,
      r.cz,
      boardX - dir * 0.06,
      SURFACE_Y + 3.2,
      r.cz,
      8,
    );
    b.box("white", 0.05, 1.05, 1.8, boardX, SURFACE_Y + 3.43, r.cz);
    b.box("white", 0.06, 0.45, 0.59, boardX + dir * 0.03, SURFACE_Y + 3.2, r.cz);
    b.rod(
      "galv",
      0.012,
      boardX,
      SURFACE_Y + 3.05,
      r.cz,
      rimX - dir * 0.225,
      SURFACE_Y + 3.05,
      r.cz,
      6,
    );
    hoops.push(rimX);
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `basket:${sp.id}` });
  const rimMat = ctx.M.register(
    new THREE.MeshStandardMaterial({ color: 0xe8591f, roughness: 0.4, metalness: 0.5 }),
  );
  for (const x of hoops) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.011, 8, 28), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, SURFACE_Y + 3.05, r.cz);
    rim.castShadow = true;
    rim.name = `rim:${sp.id}`;
    parent.add(rim);
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.14, 0.42, 14, 1, true),
      ctx.M.get("netMat"),
    );
    net.position.set(x, SURFACE_Y + 2.84, r.cz);
    parent.add(net);
  }
  if (flag(s, "lit", true))
    for (const [x, z, n] of [
      [r.cx - 5, r.z0 - 0.7, 1],
      [r.cx + 5, r.z1 + 0.7, 2],
    ] as const)
      floodMast(ctx, parent, {
        x,
        z,
        h: 8,
        aim: [r.cx, 0, r.cz],
        spaceId: sp.id,
        number: n,
        angle: 0.9,
        penumbra: 0.8,
        cols: 2,
        rows: 1,
        power: 340,
      });
}

/** Any kind without a builder: a flat coloured slab, 12 cm proud, with a kerb. Its name is the label. */
export function buildSlab(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0 = 0) {
  surfacePlane(ctx, parent, sp, r, y0 + 0.12);
  const b = new Batch();
  b.span("kerb", r.x0, y0, r.z0, r.x1, y0 + 0.1, r.z0 + 0.15);
  b.span("kerb", r.x0, y0, r.z1 - 0.15, r.x1, y0 + 0.1, r.z1);
  b.span("kerb", r.x0, y0, r.z0, r.x0 + 0.15, y0 + 0.1, r.z1);
  b.span("kerb", r.x1 - 0.15, y0, r.z0, r.x1, y0 + 0.1, r.z1);
  b.flush(parent, (k) => ctx.M.get(k), { cast: false, name: `slab:${sp.id}` });
}
