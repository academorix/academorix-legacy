// The rest of the kinds (G2): volleyball, handball, gymnastics hall, multi-use hall, athletics track, car park,
// stand, shade canopy and store. Each builds in the space's own frame (a group at its centre, turned with it),
// and reads where things stand from the pure layouts in ../layouts so a post can never disagree with its line.
// No Math.random and no clock: the same space always builds the same scene.
import {
  BAY,
  carParkLayout,
  gymLayout,
  HANDBALL,
  handballCourt,
  LANE,
  multiUseSets,
  ovalLoop,
  standLayout,
  trackLayout,
  VOLLEYBALL,
  volleyballCourt,
} from "../model/layouts";
import { flag, num, specOf } from "../model/kinds";
import { canopyPosts, shelfRuns } from "../model/markings";
import type { Space } from "../model/model";
import { floodMast } from "./build-lights";
import { goal, SURFACE_Y, surfacePlane } from "./build-sport";
import { Batch, type BuildCtx, type MRect } from "./geo";
import { THREE } from "./three";

/** The floor line of a space: 4 cm over the paving outdoors, 1.2 cm over a building's slab. */
const floorY = (sp: Space, y0: number) => (sp.buildingId ? y0 + 0.012 : SURFACE_Y);

/** A painted floor; indoors it glows with the room's lights like the other halls. */
function paintedFloor(ctx: BuildCtx, parent: THREE.Group, sp: Space, r: MRect, y0: number) {
  const mesh = surfacePlane(ctx, parent, sp, r, floorY(sp, y0));
  if (sp.buildingId) ctx.M.addGlow(mesh.material as THREE.MeshStandardMaterial, 0.55);
  return mesh;
}

/** The colour of small flags: the academy's accent when it has one, else the product's lime. */
const flagKey = (ctx: BuildCtx) => (ctx.brand ? "brand" : "lime");

/** A net across z between two posts at x, its top at `top`, `drop` metres deep. */
function netAcross(
  b: Batch,
  x: number,
  z0: number,
  z1: number,
  base: number,
  top: number,
  drop: number,
) {
  b.quad(
    "netMat",
    [x, base + top, z0],
    [x, base + top, z1],
    [x, base + top - drop, z1],
    [x, base + top - drop, z0],
  );
  b.box("white", 0.05, 0.08, z1 - z0, x, base + top, (z0 + z1) / 2);
}

function floodPair(
  ctx: BuildCtx,
  parent: THREE.Group,
  sp: Space,
  r: MRect,
  h: number,
  power: number,
) {
  for (const [x, z, n] of [
    [r.cx - r.w * 0.2, r.z0 - 0.7, 1],
    [r.cx + r.w * 0.2, r.z1 + 0.7, 2],
  ] as const)
    floodMast(ctx, parent, {
      x,
      z,
      h,
      aim: [r.cx, 0, r.cz],
      spaceId: sp.id,
      number: n,
      angle: 0.9,
      penumbra: 0.8,
      cols: 2,
      rows: 1,
      power,
    });
}

// ---- volleyball ---------------------------------------------------------------------------------------------

export function buildVolleyball(
  ctx: BuildCtx,
  sp: Space,
  parent: THREE.Group,
  r: MRect,
  y0: number,
) {
  const base = floorY(sp, y0);
  paintedFloor(ctx, parent, sp, r, y0);
  const [x, y, w, h] = volleyballCourt(r.w, r.d);
  const nx = r.x0 + x + w / 2;
  const z0 = r.z0 + y - VOLLEYBALL.post;
  const z1 = r.z0 + y + h + VOLLEYBALL.post;
  const b = new Batch();
  for (const z of [z0, z1]) {
    b.cyl("steelDark", 0.05, 0.05, 2.55, nx, base + 1.275, z, 8);
    b.box("bagBlue", 0.14, 0.9, 0.14, nx, base + 0.45, z + (z === z0 ? -0.15 : 0.15));
  }
  netAcross(b, nx, z0, z1, base, VOLLEYBALL.net, 1);
  // antennae on the sidelines, at the net
  for (const z of [r.z0 + y, r.z0 + y + h])
    b.cyl("red", 0.005, 0.005, 1.8, nx, base + VOLLEYBALL.net + 0.4, z, 5);
  // the referee's stand at one post
  b.box("steelDark", 0.5, 1.7, 0.5, nx + 0.1, base + 0.85, z0 - 0.9);
  b.flush(parent, (k) => ctx.M.get(k), {
    castFor: { netMat: false },
    name: `volleyball:${sp.id}`,
  });
  if (!sp.buildingId && flag(specOf(sp), "lit", true)) floodPair(ctx, parent, sp, r, 8, 340);
}

// ---- handball -----------------------------------------------------------------------------------------------

export function buildHandball(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const base = floorY(sp, y0);
  paintedFloor(ctx, parent, sp, r, y0);
  const [x, y, w, h] = handballCourt(r.w, r.d);
  const cz = r.z0 + y + h / 2;
  const b = new Batch();
  goal(b, r.x0 + x, cz, -1, HANDBALL.goal, HANDBALL.goalDepth, base, HANDBALL.goalHeight);
  goal(b, r.x0 + x + w, cz, 1, HANDBALL.goal, HANDBALL.goalDepth, base, HANDBALL.goalHeight);
  // the substitutes' benches on the near side, 1 m outside the sideline
  for (const bx of [-5, 5]) {
    const px = r.x0 + x + w / 2 + bx;
    b.box("wood", 3.2, 0.06, 0.4, px, base + 0.45, r.z0 + y + h + 1.1);
    b.box("steelDark", 3.2, 0.4, 0.05, px, base + 0.7, r.z0 + y + h + 1.3);
  }
  // the timekeeper's table at the centre line
  b.box("white", 3, 0.06, 0.8, r.x0 + x + w / 2, base + 0.75, r.z0 + y + h + 1.1);
  b.box("steelDark", 2.8, 0.7, 0.1, r.x0 + x + w / 2, base + 0.37, r.z0 + y + h + 1.1);
  b.flush(parent, (k) => ctx.M.get(k), {
    castFor: { netMat: false },
    name: `handball:${sp.id}`,
  });
}

// ---- gymnastics hall ---------------------------------------------------------------------------------------

export function buildGymnastics(
  ctx: BuildCtx,
  sp: Space,
  parent: THREE.Group,
  r: MRect,
  y0: number,
) {
  const base = floorY(sp, y0);
  paintedFloor(ctx, parent, sp, r, y0);
  const g = gymLayout(r.w, r.d);
  const b = new Batch();
  for (const it of g.items) {
    const [ix, iy, iw, ih] = it.rect;
    const cx = r.x0 + ix + iw / 2;
    const cz = r.z0 + iy + ih / 2;
    switch (it.kind) {
      case "beam": {
        // 5 m long, 10 cm wide, 1.25 m high on two legs
        b.box("red", iw, 0.1, 0.1, cx, base + 1.25, cz);
        for (const s of [-1, 1]) b.box("steelDark", 0.12, 1.2, 0.5, cx + s * 1.6, base + 0.6, cz);
        break;
      }
      case "bars": {
        // uneven bars: a high bar at 2.5 m and a low bar at 1.7 m, 1.3 m apart
        for (const [dz, hgt] of [
          [0.65, 2.5],
          [-0.65, 1.7],
        ] as const) {
          b.rod(
            "galv",
            0.02,
            cx - iw / 2,
            base + hgt,
            cz + dz,
            cx + iw / 2,
            base + hgt,
            cz + dz,
            6,
          );
          for (const s of [-1, 1]) {
            b.cyl("steelDark", 0.05, 0.05, hgt, cx + (s * iw) / 2, base + hgt / 2, cz + dz, 8);
            b.box("steelDark", 0.12, 0.05, 1.1, cx + (s * iw) / 2, base + 0.025, cz + dz);
          }
        }
        break;
      }
      case "vault-runway": {
        b.box("red", iw, 0.03, ih, cx, base + 0.015, cz);
        break;
      }
      case "vault-table": {
        // the table: 1.2 x 0.95 m, 1.25 m high
        b.box("black", iw, 0.22, 0.95, cx, base + 1.14, cz);
        b.box("steelDark", 0.4, 1.0, 0.4, cx, base + 0.5, cz);
        b.box("bagBlue", 1.4, 0.3, 0.7, cx - 1.2, base + 0.15, cz);
        break;
      }
    }
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `gymnastics:${sp.id}` });
}

// ---- multi-use hall ------------------------------------------------------------------------------------------

function hoop(ctx: BuildCtx, parent: THREE.Group, x: number, y: number, z: number, name: string) {
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.225, 0.011, 8, 28),
    ctx.M.register(
      new THREE.MeshStandardMaterial({ color: 0xe8591f, roughness: 0.4, metalness: 0.5 }),
    ),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(x, y, z);
  rim.castShadow = true;
  rim.name = name;
  parent.add(rim);
}

export function buildMultiUse(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const base = floorY(sp, y0);
  paintedFloor(ctx, parent, sp, r, y0);
  const b = new Batch();
  const rims: [number, number][] = [];
  for (const s of multiUseSets(r.w, r.d)) {
    const [x, y, w, h] = s.rect;
    const x0 = r.x0 + x;
    const z0 = r.z0 + y;
    const cx = x0 + w / 2;
    const cz = z0 + h / 2;
    switch (s.key) {
      case "volleyball": {
        const za = z0 - VOLLEYBALL.post;
        const zb = z0 + h + VOLLEYBALL.post;
        for (const z of [za, zb]) b.cyl("steelDark", 0.05, 0.05, 2.55, cx, base + 1.275, z, 8);
        netAcross(b, cx, za, zb, base, VOLLEYBALL.net, 1);
        break;
      }
      case "badminton": {
        // across the hall: posts 0.5 m outside the sidelines, net 1.55 m at the posts
        const xa = x0 - 0.5;
        const xb = x0 + w + 0.5;
        for (const px of [xa, xb]) b.cyl("steelDark", 0.025, 0.025, 1.55, px, base + 0.775, cz, 6);
        b.quad(
          "netMat",
          [xa, base + 1.55, cz],
          [xb, base + 1.55, cz],
          [xb, base + 0.8, cz],
          [xa, base + 0.8, cz],
        );
        break;
      }
      case "basketball":
        for (const dir of [1, -1]) {
          const bx = dir === 1 ? x0 : x0 + w;
          b.cyl("steelDark", 0.1, 0.12, 3.5, bx - dir * 1.1, base + 1.75, cz, 10);
          b.box("white", 0.05, 1.05, 1.8, bx + dir * 1.2, base + 3.43, cz);
          b.rod(
            "steelDark",
            0.05,
            bx - dir * 1.1,
            base + 3.45,
            cz,
            bx + dir * 1.16,
            base + 3.2,
            cz,
            8,
          );
          rims.push([bx + dir * 1.575, cz]);
        }
        break;
      case "futsal":
        goal(b, x0, cz, -1, 3, 0.8, base, 2);
        goal(b, x0 + w, cz, 1, 3, 0.8, base, 2);
        break;
    }
  }
  b.flush(parent, (k) => ctx.M.get(k), { castFor: { netMat: false }, name: `multi-use:${sp.id}` });
  for (const [x, z] of rims) hoop(ctx, parent, x, base + 3.05, z, `rim:${sp.id}`);
}

// ---- athletics track -----------------------------------------------------------------------------------------

export function buildTrack(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  surfacePlane(ctx, parent, sp, r, SURFACE_Y);
  const t = trackLayout(r.w, r.d, num(specOf(sp), "lanes", 0));
  const b = new Batch();
  if (t.mode === "straight") {
    const [bx, by, bl, bw] = t.box;
    const fx = r.x0 + bx + bl - 0.5;
    // finish posts on both sides of the lanes, a start block at the head of each lane
    for (const z of [r.z0 + by - 0.5, r.z0 + by + bw + 0.5]) {
      b.cyl("white", 0.04, 0.04, 1.6, fx, SURFACE_Y + 0.8, z, 8);
      b.box(flagKey(ctx), 0.02, 0.3, 0.3, fx, SURFACE_Y + 1.45, z);
    }
    for (let k = 0; k < t.lanes; k++)
      b.box(
        "steelDark",
        0.5,
        0.1,
        0.4,
        r.x0 + bx + 0.35,
        SURFACE_Y + 0.05,
        r.z0 + by + (k + 0.5) * LANE,
      );
  } else {
    // a white kerb round the inside of lane 1, a finish post on the home straight
    const loop = ovalLoop(t, t.rIn - 0.15);
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const c = loop[(i + 1) % loop.length]!;
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      b.box(
        "white",
        len + 0.02,
        0.07,
        0.06,
        r.x0 + (a[0] + c[0]) / 2,
        SURFACE_Y + 0.035,
        r.z0 + (a[1] + c[1]) / 2,
        -Math.atan2(dz, dx),
      );
    }
    const fx = r.x0 + t.cx + t.straight / 2 - 2;
    for (const z of [r.z0 + t.cy + t.rIn - 0.6, r.z0 + t.cy + t.rIn + t.lanes * LANE + 0.5]) {
      b.cyl("white", 0.04, 0.04, 1.6, fx, SURFACE_Y + 0.8, z, 8);
      b.box(flagKey(ctx), 0.02, 0.3, 0.3, fx, SURFACE_Y + 1.45, z);
    }
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `track:${sp.id}` });
}

// ---- car park ------------------------------------------------------------------------------------------------

export function buildCarPark(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  surfacePlane(ctx, parent, sp, r, SURFACE_Y);
  const c = carParkLayout(r.w, r.d);
  const b = new Batch();
  for (const row of c.rows) {
    const back = row.open === 1 ? row.y + 0.1 : row.y + BAY.d - 0.1;
    for (let i = 0; i < c.cols; i++)
      b.box("kerb", 0.9, 0.1, 0.16, r.x0 + c.x0 + (i + 0.5) * BAY.w, SURFACE_Y + 0.05, r.z0 + back);
  }
  const t = 0.12;
  b.span("kerb", r.x0, 0, r.z0, r.x1, 0.1, r.z0 + t);
  b.span("kerb", r.x0, 0, r.z1 - t, r.x1, 0.1, r.z1);
  b.span("kerb", r.x0, 0, r.z0, r.x0 + t, 0.1, r.z1);
  b.span("kerb", r.x1 - t, 0, r.z0, r.x1, 0.1, r.z1);
  b.flush(parent, (k) => ctx.M.get(k), { cast: false, name: `car-park:${sp.id}` });
}

// ---- stand ---------------------------------------------------------------------------------------------------

export function buildStand(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const s = specOf(sp);
  const st = standLayout(r.w, r.d, num(s, "tiers", 0), num(s, "facing", 0));
  const vertical = st.facing <= 1;
  // the depth runs from the front (the side the pitch is on) to the back; "from" is where the front sits
  const front = vertical ? (st.facing === 0 ? r.z0 : r.z1) : st.facing === 2 ? r.x0 : r.x1;
  const dir = vertical ? (st.facing === 0 ? 1 : -1) : st.facing === 2 ? 1 : -1;
  const aStart = vertical ? r.x0 : r.z0;
  const b = new Batch();
  const place = (
    key: string,
    along0: number,
    along1: number,
    d0: number,
    d1: number,
    h0: number,
    h1: number,
  ) => {
    // a box from along0..along1 (along the rows), d0..d1 (metres from the front, going back), h0..h1 (up)
    const da = front + dir * d0;
    const db = front + dir * d1;
    const lo = Math.min(da, db);
    const hi = Math.max(da, db);
    if (vertical) b.span(key, aStart + along0, y0 + h0, lo, aStart + along1, y0 + h1, hi);
    else b.span(key, lo, y0 + h0, aStart + along0, hi, y0 + h1, aStart + along1);
  };
  const seatKeys = ["bagBlue", "bagBlue", "white", "bagBlue", "red", "bagBlue"];
  const pitch = 0.5;
  const seats = Math.max(0, Math.floor((st.along - 0.8) / pitch));
  const seatDepth = Math.min(0.4, st.tread * 0.55);
  for (let i = 0; i < st.tiers; i++) {
    const top = (i + 1) * st.riser;
    place("core", 0, st.along, i * st.tread, (i + 1) * st.tread, 0, top);
    const dSeat = i * st.tread + st.tread * 0.18;
    for (let j = 0; j < seats; j++) {
      const a0 = 0.4 + j * pitch + 0.03;
      const key = seatKeys[(i * 2 + Math.floor(j / 6)) % seatKeys.length]!;
      place(key, a0, a0 + pitch - 0.06, dSeat, dSeat + seatDepth, top + 0.38, top + 0.43);
      place(
        key,
        a0,
        a0 + pitch - 0.06,
        dSeat + seatDepth - 0.04,
        dSeat + seatDepth,
        top + 0.43,
        top + 0.8,
      );
      place("steelDark", a0 + 0.2, a0 + 0.24, dSeat + 0.1, dSeat + 0.14, top, top + 0.38);
    }
  }
  // the gangways: a handrail along each end
  for (const a of [0, st.along - 0.06])
    place("galv", a, a + 0.06, 0, st.tiers * st.tread, st.riser, st.riser + 1.0);
  b.flush(parent, (k) => ctx.M.get(k), { name: `stand:${sp.id}` });
}

// ---- shade canopy --------------------------------------------------------------------------------------------

export function buildCanopy(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const b = new Batch();
  const tilt = 0.06;
  const top = 3.6;
  for (const [px, py] of canopyPosts(r.w, r.d)) {
    const x = r.x0 + px;
    const z = r.z0 + py;
    // the roof leans toward the bottom of the plan: the posts follow it
    const h = top - (z - r.cz) * Math.sin(tilt) - 0.05;
    b.cyl("steelDark", 0.07, 0.09, h, x, y0 + h / 2, z, 8);
    b.box("kerb", 0.3, 0.1, 0.3, x, y0 + 0.05, z);
  }
  b.box("fabric", r.w + 0.8, 0.05, r.d + 0.8, r.cx, y0 + top, r.cz, 0, tilt, 0);
  const iy = Math.min(0.5, r.d / 4);
  for (const z of [r.z0 + iy, r.z1 - iy])
    b.box("steelDark", r.w, 0.12, 0.12, r.cx, y0 + top - (z - r.cz) * Math.sin(tilt) - 0.12, z);
  b.flush(parent, (k) => ctx.M.get(k), { name: `canopy:${sp.id}` });
}

// ---- store ---------------------------------------------------------------------------------------------------

export function buildStore(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const b = new Batch();
  const indoors = Boolean(sp.buildingId);
  b.floor(indoors ? "inTile" : "paving", r.x0, r.z0, r.x1, r.z1, y0 + 0.01);
  if (!indoors) {
    // outdoors the store is a small plain building: four walls, a door on the south side, a flat roof
    const T = 0.2;
    const H = 2.8;
    b.span("plaster", r.x0, y0, r.z0, r.x1, y0 + H, r.z0 + T);
    b.span("plaster", r.x0, y0, r.z0, r.x0 + T, y0 + H, r.z1);
    b.span("plaster", r.x1 - T, y0, r.z0, r.x1, y0 + H, r.z1);
    const door = Math.min(1.4, r.w * 0.4);
    b.span("plaster", r.x0, y0, r.z1 - T, r.cx - door / 2, y0 + H, r.z1);
    b.span("plaster", r.cx + door / 2, y0, r.z1 - T, r.x1, y0 + H, r.z1);
    b.span("plaster", r.cx - door / 2, y0 + 2.2, r.z1 - T, r.cx + door / 2, y0 + H, r.z1);
    b.span("roofFlat", r.x0 - 0.15, y0 + H, r.z0 - 0.15, r.x1 + 0.15, y0 + H + 0.2, r.z1 + 0.15);
  }
  const crates = ["wood", "bagBlue", "wood", "red"];
  shelfRuns(r.w, r.d).forEach(([sx, sy, sw, sd], n) => {
    const x0 = r.x0 + sx;
    const z0 = r.z0 + sy;
    const alongX = sw >= sd;
    const len = alongX ? sw : sd;
    const boards = [0.15, 0.62, 1.09, 1.56, 2.03];
    for (const h of boards)
      b.box("galv", alongX ? len : sw, 0.03, alongX ? sd : len, x0 + sw / 2, y0 + h, z0 + sd / 2);
    const posts = Math.max(2, Math.round(len / 1.2) + 1);
    for (let i = 0; i < posts; i++) {
      const a = (len * i) / (posts - 1);
      for (const e of [0.03, (alongX ? sd : sw) - 0.03])
        b.box(
          "steelDark",
          0.05,
          2.05,
          0.05,
          alongX ? x0 + a : x0 + e,
          y0 + 1.02,
          alongX ? z0 + e : z0 + a,
        );
    }
    // crates on the boards, a gap here and there (a fixed pattern, never random)
    boards.slice(0, 4).forEach((h, j) => {
      for (let i = 0; i < Math.floor(len / 0.6); i++) {
        if ((i * 7 + j * 3 + n) % 5 === 0) continue;
        const a = 0.35 + i * 0.6;
        if (a > len - 0.2) break;
        const ch = 0.26 + 0.08 * ((i + j) % 3);
        const key = crates[(i + j + n) % crates.length]!;
        const cw = 0.44;
        const cd = Math.min(sd, sw) - 0.08;
        b.box(
          key,
          alongX ? cw : cd,
          ch,
          alongX ? cd : cw,
          alongX ? x0 + a : x0 + sw / 2,
          y0 + h + 0.015 + ch / 2,
          alongX ? z0 + sd / 2 : z0 + a,
        );
      }
    });
  });
  b.flush(parent, (k) => ctx.M.get(k), { name: `store:${sp.id}` });
}
