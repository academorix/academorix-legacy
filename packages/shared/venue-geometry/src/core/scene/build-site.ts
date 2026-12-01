// The site: desert ground and the paved plot (cut around pool basins), the plan's paths, the boundary
// wall along every edge of the outline with gaps at the gates, the road, gates with their signs, planting
// placed by a seeded generator, path lights, contact shadows round buildings, and the fixtures.
import { pointInPolygon, rng, spaceCorners } from "../model/geometry";
import { gateEnds, outlineEdge, type Vec2, type VenueModel } from "../model/model";
import { floodMast } from "./build-lights";
import { Batch, rectRing, type BuildCtx, type MRect } from "./geo";
import { signCanvas, toTexture } from "./textures";
import { THREE } from "./three";

/** A flat polygon (world XZ) facing up, with holes, UV in metres. */
function flatShape(outline: Vec2[], holes: MRect[], y: number) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes)
    shape.holes.push(
      new THREE.Path([
        new THREE.Vector2(h.x0, -h.z0),
        new THREE.Vector2(h.x1, -h.z0),
        new THREE.Vector2(h.x1, -h.z1),
        new THREE.Vector2(h.x0, -h.z1),
      ]),
    );
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
  return g;
}

/** A quad strip along a segment (world XZ), facing up whichever way the segment runs. */
function strip(b: Batch, key: string, a: Vec2, c: Vec2, hw: number, y: number) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const p = (q: Vec2, s: number) => [q[0] + nx * hw * s, y, q[1] + nz * hw * s];
  const quad = [p(a, 1), p(c, 1), p(c, -1), p(a, -1)];
  // The first triangle's normal (p1 - p0) x (p2 - p0) must point up (+y); reverse the corners if not.
  const [p0, p1, p2] = quad as [number[], number[], number[]];
  const ny = (p1[2]! - p0[2]!) * (p2[0]! - p0[0]!) - (p1[0]! - p0[0]!) * (p2[2]! - p0[2]!);
  const [q0, q1, q2, q3] = (ny >= 0 ? quad : [...quad].reverse()) as [
    number[],
    number[],
    number[],
    number[],
  ];
  b.quad(key, q0, q1, q2, q3);
}

function centroid(pts: Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    z += p[1];
  }
  return [x / pts.length, z / pts.length];
}

export function buildSite(ctx: BuildCtx) {
  const { model: m, M, root } = ctx;
  const outline: Vec2[] = m.plot.outline.map(([x, y]) => [ctx.X(x), ctx.Z(y)]);
  const mid = centroid(outline);
  const span = Math.max(m.plot.size[0], m.plot.size[1]);
  const b = new Batch();
  // desert ground far beyond the plot, then the paved plot; pool basins at ground level are holes
  const far = span * 12 + 600;
  const groundPits = ctx.pits;
  b.push(
    "sand",
    flatShape(
      [
        [-far, -far],
        [far, -far],
        [far, far],
        [-far, far],
      ],
      groundPits,
      -0.06,
    ),
  );
  b.push("paving", flatShape(outline, groundPits, 0));
  for (const p of m.paths)
    for (let i = 0; i < p.points.length - 1; i++) {
      const a = p.points[i]!;
      const c = p.points[i + 1]!;
      strip(b, "path", [ctx.X(a[0]), ctx.Z(a[1])], [ctx.X(c[0]), ctx.Z(c[1])], p.width / 2, 0.012);
      b.disc("path", ctx.X(c[0]), ctx.Z(c[1]), p.width / 2, 0.0121, 16);
      if (i === 0) b.disc("path", ctx.X(a[0]), ctx.Z(a[1]), p.width / 2, 0.0121, 16);
    }
  // the road along one edge, outside the plot
  if (m.plot.road) {
    const [pa, pb] = outlineEdge(m, m.plot.road.edge);
    const A: Vec2 = [ctx.X(pa[0]), ctx.Z(pa[1])];
    const B: Vec2 = [ctx.X(pb[0]), ctx.Z(pb[1])];
    const dx = B[0] - A[0];
    const dz = B[1] - A[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    let nx = -uz;
    let nz = ux;
    const em: Vec2 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if ((em[0] - mid[0]) * nx + (em[1] - mid[1]) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    const ext = 40;
    const at = (q: Vec2, along: number, out: number): Vec2 => [
      q[0] + ux * along + nx * out,
      q[1] + uz * along + nz * out,
    ];
    const line = (o0: number, o1: number, key: string, y: number, e = ext) =>
      strip(b, key, at(A, -e, (o0 + o1) / 2), at(B, e, (o0 + o1) / 2), Math.abs(o1 - o0) / 2, y);
    const w = m.plot.road.width;
    line(0, 3.2, "paving", 0.02);
    line(3.5, 3.5 + w, "asphalt", -0.01, 90);
    // the kerbs, as thin boxes along the road
    for (const o of [3.35, 3.65 + w]) {
      const c0 = at(A, -ext, o);
      const c1 = at(B, ext, o);
      b.box(
        "kerb",
        Math.hypot(c1[0] - c0[0], c1[1] - c0[1]),
        0.14,
        0.3,
        (c0[0] + c1[0]) / 2,
        0.07,
        (c0[1] + c1[1]) / 2,
        Math.atan2(-uz, ux),
      );
    }
    for (let s = -80; s < len + 80; s += 6)
      strip(b, "white", at(A, s, 3.5 + w / 2), at(A, s + 3, 3.5 + w / 2), 0.08, 0.0);
  }
  b.flush(root, (k) => M.get(k), { cast: false, receive: true, name: "site" });

  // the boundary wall, run by run, with gaps at the gates
  if (m.plot.wall) {
    const { height: wh, thickness: wt } = m.plot.wall;
    const wb = new Batch();
    m.plot.outline.forEach((_, i) => {
      const [pa, pb] = outlineEdge(m, i);
      const A: Vec2 = [ctx.X(pa[0]), ctx.Z(pa[1])];
      const B: Vec2 = [ctx.X(pb[0]), ctx.Z(pb[1])];
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (len < 0.05) return;
      const ux = (B[0] - A[0]) / len;
      const uz = (B[1] - A[1]) / len;
      let nx = -uz;
      let nz = ux;
      const em: Vec2 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      if ((mid[0] - em[0]) * nx + (mid[1] - em[1]) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const ry = Math.atan2(-uz, ux);
      const cuts: [number, number][] = [];
      let cur = 0;
      for (const g of m.gates.filter((x) => x.edge === i).sort((p, q) => p.at - q.at)) {
        const g0 = Math.max(0, g.at - g.width / 2);
        if (g0 > cur) cuts.push([cur, g0]);
        cur = Math.min(len, g.at + g.width / 2);
      }
      if (cur < len) cuts.push([cur, len]);
      for (const [s0, s1] of cuts) {
        const l = s1 - s0;
        if (l < 0.05) continue;
        const cx = A[0] + ux * (s0 + l / 2) + nx * (wt / 2);
        const cz = A[1] + uz * (s0 + l / 2) + nz * (wt / 2);
        wb.box("plaster", l, wh, wt, cx, wh / 2, cz, ry);
        wb.box("kerb", l, 0.1, wt + 0.08, cx, wh + 0.05, cz, ry);
        const n = Math.floor(l / 7);
        for (let k = 0; k <= n; k++) {
          const a = s0 + (k === n ? l : k * 7);
          const px = A[0] + ux * a + nx * (wt - 0.25);
          const pz = A[1] + uz * a + nz * (wt - 0.25);
          wb.box("plaster", 0.5, wh + 0.28, 0.5, px, (wh + 0.28) / 2, pz, ry);
        }
      }
    });
    wb.flush(root, (k) => M.get(k), { name: "wall" });
  }

  for (const g of m.gates) buildGate(ctx, g.id, mid);
  plant(ctx);
  pathLights(ctx);
  fixtures(ctx);

  if (ctx.shared.tex.edge)
    for (const bld of m.buildings) {
      const R = ctx.R(bld.rect);
      const ring = new THREE.Mesh(
        rectRing(R.x0 - 1.4, R.z0 - 1.4, R.x1 + 1.4, R.z1 + 1.4, 2.8, 0.045),
        ctx.shared.mats.contact,
      );
      ring.renderOrder = 1;
      ring.userData.noAO = true;
      ring.name = `contact:${bld.id}`;
      root.add(ring);
    }
}

function buildGate(ctx: BuildCtx, gateId: string, mid: Vec2) {
  const { model: m, M, root } = ctx;
  const g = m.gates.find((x) => x.id === gateId)!;
  const ends = gateEnds(m, g);
  const A: Vec2 = [ctx.X(ends.a[0]), ctx.Z(ends.a[1])];
  const B: Vec2 = [ctx.X(ends.b[0]), ctx.Z(ends.b[1])];
  const C: Vec2 = [ctx.X(ends.centre[0]), ctx.Z(ends.centre[1])];
  const ux = ends.dir[0];
  const uz = ends.dir[1];
  let nx = -uz;
  let nz = ux;
  if ((mid[0] - C[0]) * nx + (mid[1] - C[1]) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  const ry = Math.atan2(-uz, ux);
  const wt = m.plot.wall?.thickness ?? 0.3;
  const b = new Batch();
  for (const [p, s] of [
    [A, -1],
    [B, 1],
  ] as const) {
    const x = p[0] + ux * 0.35 * s + nx * (wt / 2);
    const z = p[1] + uz * 0.35 * s + nz * (wt / 2);
    b.box("plaster", 0.7, 3.1, 0.7, x, 1.55, z, ry);
    b.box("kerb", 0.85, 0.12, 0.85, x, 3.16, z, ry);
  }
  // the leaf, slid open along the inside of the wall
  const n = Math.max(2, Math.round(g.width / 0.14));
  for (let i = 0; i <= n; i++) {
    const a = g.width / 2 + 0.7 + (g.width * i) / n;
    b.box(
      "steelDark",
      0.04,
      2.05,
      0.04,
      C[0] + ux * a + nx * (wt + 0.25),
      1.05,
      C[1] + uz * a + nz * (wt + 0.25),
      ry,
    );
  }
  for (const y of [0.15, 1.0, 2.0]) {
    const a = g.width / 2 + 0.7 + g.width / 2;
    b.box(
      "steelDark",
      g.width,
      0.06,
      0.06,
      C[0] + ux * a + nx * (wt + 0.25),
      y,
      C[1] + uz * a + nz * (wt + 0.25),
      ry,
    );
  }
  b.box(
    "steelDark",
    g.width + 1.4,
    0.28,
    0.25,
    C[0] + nx * (wt / 2),
    3.3,
    C[1] + nz * (wt / 2),
    ry,
  );
  b.flush(root, (k) => M.get(k), { name: `gate:${g.id}` });
  if (!ctx.painter) return;
  const signMat = M.register(
    new THREE.MeshStandardMaterial({
      map: toTexture(signCanvas(ctx.painter, g.name, g.note, 640, 160, ctx.brand?.accent), {
        wrap: false,
      }),
      roughness: 0.5,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    }),
  );
  signMat.emissiveMap = signMat.map;
  ctx.signs.push(signMat);
  const sw = Math.min(4, g.width + 0.6);
  for (const face of [1, -1]) {
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(sw, (sw * 160) / 640), signMat);
    sg.position.set(C[0] + nx * (wt / 2 + face * 0.14), 3.8, C[1] + nz * (wt / 2 + face * 0.14));
    sg.rotation.y = Math.atan2(nx * -face, nz * -face);
    root.add(sg);
  }
}

function palmGeometry() {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const V = (x: number, y: number, z: number, c: number[]) => {
    pos.push(x, y, z);
    col.push(c[0]!, c[1]!, c[2]!);
    return pos.length / 3 - 1;
  };
  const lin = (c: number[]) => c.map((v) => Math.pow(v / 255, 2.2));
  const rings = 12;
  const sides = 8;
  const H = 6.8;
  const rnd = rng(5);
  const idxRing: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const y = t * H;
    const bend = 0.55 * t * t;
    const rad = 0.22 - 0.075 * t + 0.022 * (r % 2);
    const row: number[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const tone = 0.85 + 0.2 * rnd();
      row.push(
        V(bend + Math.cos(a) * rad, y, Math.sin(a) * rad, lin([128 * tone, 100 * tone, 72 * tone])),
      );
    }
    idxRing.push(row);
  }
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < sides; s++) {
      const a = idxRing[r]![s]!;
      const b = idxRing[r]![(s + 1) % sides]!;
      const c = idxRing[r + 1]![(s + 1) % sides]!;
      const d = idxRing[r + 1]![s]!;
      idx.push(a, b, c, a, c, d);
    }
  const nF = 14;
  for (let i = 0; i < nF; i++) {
    const yaw = (i / nF) * Math.PI * 2 + rnd() * 0.3;
    const L = 3.2 + rnd();
    const A = 2.1 + rnd() * 0.5;
    const Bq = 3.1 + rnd() * 0.5;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const px = -dz;
    const pz = dx;
    const tone = 0.8 + 0.3 * rnd();
    let prev: number[] | null = null;
    const seg = 9;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const l = L * t;
      const y = H + 0.1 + (A * t - Bq * t * t) * 0.9;
      const w =
        (0.06 + 0.52 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.02)), 0.7)) *
        (1 - 0.2 * t);
      const c = lin([48 + 40 * t, 92 + 46 * t, 34 + 18 * t].map((v) => v * tone));
      const cx = 0.55 + dx * l;
      const cz = dz * l;
      const left = V(cx + px * w, y - 0.12 * w, cz + pz * w, c);
      const midv = V(cx, y + 0.07, cz, c);
      const right = V(cx - px * w, y - 0.12 * w, cz - pz * w, c);
      if (prev) {
        idx.push(prev[0]!, prev[1]!, midv, prev[0]!, midv, left);
        idx.push(prev[1]!, prev[2]!, right, prev[1]!, right, midv);
      }
      prev = [left, midv, right];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Is a plan point clear of every space, building, path and gate (with margins)? */
function clearSpot(m: VenueModel, x: number, y: number, margin: number, pathMargin: number) {
  if (!pointInPolygon([x, y], m.plot.outline, 0)) return false;
  const edgeDist = Math.min(
    ...m.plot.outline.map((_, i) => {
      const [a, b] = outlineEdge(m, i);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
    }),
  );
  if (edgeDist < 1.4) return false;
  for (const s of m.spaces) {
    if (s.parentId) continue;
    const c = spaceCorners(s);
    const xs = c.map((q) => q[0]);
    const ys = c.map((q) => q[1]);
    if (
      x > Math.min(...xs) - margin &&
      x < Math.max(...xs) + margin &&
      y > Math.min(...ys) - margin &&
      y < Math.max(...ys) + margin
    )
      return false;
  }
  for (const b of m.buildings) {
    const [bx, by, bw, bd] = b.rect;
    if (x > bx - margin && x < bx + bw + margin && y > by - margin && y < by + bd + margin)
      return false;
  }
  for (const p of m.paths)
    for (let i = 0; i < p.points.length - 1; i++) {
      const a = p.points[i]!;
      const c = p.points[i + 1]!;
      const dx = c[0] - a[0];
      const dy = c[1] - a[1];
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      if (Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)) < p.width / 2 + pathMargin)
        return false;
    }
  for (const g of m.gates) {
    const c = gateEnds(m, g).centre;
    if (Math.hypot(x - c[0], y - c[1]) < 6) return false;
  }
  return true;
}

function plant(ctx: BuildCtx) {
  const { model: m, M, root } = ctx;
  const cfg = m.plot.planting;
  if (!cfg) return;
  const rnd = rng(cfg.seed);
  const [W, D] = m.plot.size;
  const palms: Vec2[] = [];
  for (let tries = 0; tries < 6000 && palms.length < cfg.palms; tries++) {
    const x = rnd() * W;
    const y = rnd() * D;
    if (!clearSpot(m, x, y, 2.4, 2.0)) continue;
    if (palms.some((p) => Math.hypot(p[0] - x, p[1] - y) < 7)) continue;
    palms.push([x, y]);
  }
  const shrubs: Vec2[] = [];
  for (let tries = 0; tries < 12000 && shrubs.length < cfg.shrubs; tries++) {
    const x = rnd() * W;
    const y = rnd() * D;
    const nearPalm = palms.some((p) => Math.hypot(p[0] - x, p[1] - y) < 2.2);
    const nearEdge = m.plot.outline.some((_, i) => {
      const [a, b] = outlineEdge(m, i);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)) < 3.2;
    });
    if (!(nearEdge || nearPalm)) continue;
    if (!clearSpot(m, x, y, 1.4, 1.2)) continue;
    if (shrubs.some((p) => Math.hypot(p[0] - x, p[1] - y) < 1.6)) continue;
    shrubs.push([x, y]);
  }
  const bb = new Batch();
  for (const p of palms) bb.disc("mulch", ctx.X(p[0]), ctx.Z(p[1]), 1.5, 0.022, 18);
  for (const p of shrubs) bb.disc("mulch", ctx.X(p[0]), ctx.Z(p[1]), 1.05, 0.021, 14);
  bb.flush(root, (k) => M.get(k), { cast: false, receive: true, name: "beds" });
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  if (palms.length) {
    const mesh = new THREE.InstancedMesh(palmGeometry(), M.get("leaf"), palms.length);
    palms.forEach((p, i) => {
      const s = 0.85 + rnd() * 0.5;
      q.setFromAxisAngle(up, rnd() * 6.28);
      mtx.compose(
        new THREE.Vector3(ctx.X(p[0]), 0.02, ctx.Z(p[1])),
        q,
        new THREE.Vector3(s, s * (0.9 + rnd() * 0.3), s),
      );
      mesh.setMatrixAt(i, mtx);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "palms";
    root.add(mesh);
  }
  if (shrubs.length) {
    const g = new THREE.IcosahedronGeometry(0.75, 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors: number[] = [];
    const r2 = rng(3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = 0.85 + 0.3 * Math.abs(Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3 + x * 2.1));
      pos.setXYZ(i, x * n, Math.max(y, -0.1) * n * 0.8, z * n);
      const t = 0.7 + 0.5 * r2();
      colors.push(
        Math.pow((46 * t) / 255, 2.2),
        Math.pow((94 * t) / 255, 2.2),
        Math.pow((40 * t) / 255, 2.2),
      );
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(g, M.get("shrub"), shrubs.length);
    shrubs.forEach((p, i) => {
      const s = 0.8 + rnd() * 0.9;
      q.setFromAxisAngle(up, rnd() * 6.28);
      mtx.compose(
        new THREE.Vector3(ctx.X(p[0]), 0.3 * s, ctx.Z(p[1])),
        q,
        new THREE.Vector3(s, s * (0.8 + rnd() * 0.4), s),
      );
      mesh.setMatrixAt(i, mtx);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "shrubs";
    root.add(mesh);
  }
}

function pathLights(ctx: BuildCtx) {
  const { model: m, root } = ctx;
  const pts: Vec2[] = [];
  for (const p of m.paths)
    for (let i = 0; i < p.points.length - 1; i++) {
      const ax = ctx.X(p.points[i]![0]);
      const az = ctx.Z(p.points[i]![1]);
      const bx = ctx.X(p.points[i + 1]![0]);
      const bz = ctx.Z(p.points[i + 1]![1]);
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1) continue;
      const n = Math.max(1, Math.floor(len / 14));
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      const off = p.width / 2 + 0.6;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        pts.push([ax + (bx - ax) * t + nx * off, az + (bz - az) * t + nz * off]);
      }
    }
  if (!pts.length) return;
  const stem = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.06, 0.07, 0.9, 8),
    ctx.M.get("steelDark"),
    pts.length,
  );
  const head = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.16, 10),
    ctx.shared.mats.bollard,
    pts.length,
  );
  const glow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
    ctx.shared.mats.bollardGlow,
    pts.length,
  );
  const mtx = new THREE.Matrix4();
  pts.forEach((p, i) => {
    mtx.makeTranslation(p[0], 0.46, p[1]);
    stem.setMatrixAt(i, mtx);
    mtx.makeTranslation(p[0], 0.98, p[1]);
    head.setMatrixAt(i, mtx);
    mtx.makeTranslation(p[0], 0.07, p[1]);
    glow.setMatrixAt(i, mtx);
  });
  stem.castShadow = true;
  glow.renderOrder = 3;
  glow.userData.noAO = true;
  stem.name = "bollards";
  head.name = "bollard-heads";
  glow.name = "bollard-glow";
  root.add(stem, head, glow);
}

function fixtures(ctx: BuildCtx) {
  const { model: m, M, root } = ctx;
  const b = new Batch();
  for (const f of m.fixtures) {
    const x = ctx.X(f.at[0]);
    const z = ctx.Z(f.at[1]);
    if (f.kind === "floodlight") {
      floodMast(ctx, root, {
        x,
        z,
        h: 12,
        aim: [x, 0, z + 10],
        spaceId: `fixture:${f.id}`,
        number: 1,
        angle: 0.9,
        power: 600,
      });
      continue;
    }
    // a first-aid point or a defibrillator: a post with a green box and a white cross
    b.cyl("steelDark", 0.05, 0.05, 1.6, x, 0.8, z, 8);
    b.box("green", 0.45, 0.45, 0.2, x, 1.5, z);
    b.box("white", 0.28, 0.08, 0.21, x, 1.5, z);
    b.box("white", 0.08, 0.28, 0.21, x, 1.5, z);
  }
  b.flush(root, (k) => M.get(k), { name: "fixtures" });
}
