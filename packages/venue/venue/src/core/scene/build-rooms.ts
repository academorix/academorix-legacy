// Spaces inside buildings and the pickup lane: pool hall, mat hall, reception, changing rooms, studios,
// gallery, fitness room. Built in the space's own frame (centred), like the sport builders.
import { flag, num, nums, specOf } from "../model/kinds";
import { markingsOf } from "../model/markings";
import type { Space } from "../model/model";
import { surfacePlane } from "./build-sport";
import { Batch, mrect, type BuildCtx, type MRect } from "./geo";
import {
  causticCanvas,
  flagCanvas,
  numberCanvas,
  poolFloorCanvas,
  signCanvas,
  toTexture,
} from "./textures";
import { THREE } from "./three";
import { rectsMinus } from "../model/geometry";

function floorFinish(
  ctx: BuildCtx,
  parent: THREE.Object3D,
  sp: Space,
  r: MRect,
  key: string,
  y: number,
) {
  const b = new Batch();
  b.floor(key, r.x0, r.z0, r.x1, r.z1, y);
  b.flush(parent, (k) => ctx.M.get(k), { cast: false, receive: true, name: `floor:${sp.id}` });
}

// ---- Pool hall -------------------------------------------------------------------------------------------

function waterMaterial(ctx: BuildCtx) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x14bcd6,
    emissive: 0x0aa6c8,
    emissiveIntensity: 0.5,
    metalness: 0,
    roughness: 0.03,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.7,
    ior: 1.33,
    specularIntensity: 1,
    clearcoat: 0.3,
    clearcoatRoughness: 0.05,
  });
  m.userData.envBase = 1.7;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.shared.uniforms.time;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uTime; varying vec3 vWPos;
vec2 waveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  vec2 d1 = vec2(0.92, 0.39); vec2 d2 = vec2(-0.37, 0.93); vec2 d3 = vec2(0.64, -0.77); vec2 d4 = vec2(-0.95, -0.3); vec2 d5 = vec2(0.2, 0.98);
  g += d1 * 0.050 * cos(dot(d1, p) * 1.9 + t * 1.30);
  g += d2 * 0.040 * cos(dot(d2, p) * 2.7 + t * 1.65);
  g += d3 * 0.030 * cos(dot(d3, p) * 4.1 + t * 2.10);
  g += d4 * 0.022 * cos(dot(d4, p) * 6.3 + t * 2.60);
  g += d5 * 0.016 * cos(dot(d5, p) * 9.1 + t * 3.30);
  return g;
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
{
  vec2 gw = waveGrad(vWPos.xz, uTime);
  vec3 nW = normalize(vec3(-gw.x, 1.0, -gw.y));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`,
      );
  };
  m.customProgramCacheKey = () => "venue-water";
  return ctx.M.register(m);
}

function poolFloorMaterial(ctx: BuildCtx, pw: number, ph: number, lanes: number) {
  const P = ctx.painter;
  if (!P)
    return ctx.M.register(new THREE.MeshStandardMaterial({ color: 0x96d4e0, roughness: 0.35 }));
  const map = toTexture(poolFloorCanvas(P, pw, ph, lanes), { wrap: false });
  const caus = ctx.shared.tex.caustic ?? toTexture(causticCanvas(P), { srgb: false });
  const m = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.35,
    metalness: 0,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.55,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.shared.uniforms.time;
    sh.uniforms.uCaus = { value: caus };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uTime; uniform sampler2D uCaus; varying vec3 vWPos;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  vec2 cuv = vWPos.xz * 0.28;
  float c1 = texture2D(uCaus, cuv + vec2(uTime * 0.021, uTime * 0.016)).r;
  float c2 = texture2D(uCaus, cuv * 1.21 - vec2(uTime * 0.017, -uTime * 0.022)).r;
  diffuseColor.rgb = diffuseColor.rgb * 0.82 + vec3(0.5, 0.78, 0.85) * min(c1, c2) * 0.85;
}`,
      );
  };
  m.customProgramCacheKey = () => "venue-poolfloor";
  return ctx.M.register(m);
}

/** The basin of a pool hall in the space's own frame. */
export function basinOf(sp: Space, r: MRect): MRect {
  const [px = 2.5, py = 2.7, pw = 25, ph = 12.5] = nums(specOf(sp), "pool");
  return mrect(r.x0 + px, r.z0 + py, pw, ph);
}

export function buildPoolHall(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const s = specOf(sp);
  const P = basinOf(sp, r);
  const lanes = Math.max(1, Math.round(num(s, "lanes", 6)));
  const depth = num(s, "depth", 1.7);
  const b = new Batch();
  for (const q of rectsMinus([r.x0, r.z0, r.w, r.d], [[P.x0, P.z0, P.w, P.d]]))
    b.floor("inDeck", q[0], q[1], q[0] + q[2], q[1] + q[3], y0 + 0.008);
  const ow = 0.22;
  b.span("poolwall", P.x0 - ow, y0 - depth - 0.2, P.z0 - ow, P.x1 + ow, y0, P.z0);
  b.span("poolwall", P.x0 - ow, y0 - depth - 0.2, P.z1, P.x1 + ow, y0, P.z1 + ow);
  b.span("poolwall", P.x0 - ow, y0 - depth - 0.2, P.z0, P.x0, y0, P.z1);
  b.span("poolwall", P.x1, y0 - depth - 0.2, P.z0, P.x1 + ow, y0, P.z1);
  b.span("white", P.x0 - 0.3, y0 + 0.002, P.z0 - 0.3, P.x1 + 0.3, y0 + 0.03, P.z0);
  b.span("white", P.x0 - 0.3, y0 + 0.002, P.z1, P.x1 + 0.3, y0 + 0.03, P.z1 + 0.3);
  b.span("white", P.x0 - 0.3, y0 + 0.002, P.z0, P.x0, y0 + 0.03, P.z1);
  b.span("white", P.x1, y0 + 0.002, P.z0, P.x1 + 0.3, y0 + 0.03, P.z1);
  // benches along the far wall and a lifeguard chair
  for (let i = 0; i < 3; i++) {
    const bx = r.x0 + 6 + i * 5;
    if (bx + 1.5 > r.x1) break;
    b.box("wood", 3, 0.06, 0.45, bx, y0 + 0.45, r.z1 - 0.9);
    b.box("steelDark", 0.08, 0.45, 0.4, bx - 1.2, y0 + 0.22, r.z1 - 0.9);
    b.box("steelDark", 0.08, 0.45, 0.4, bx + 1.2, y0 + 0.22, r.z1 - 0.9);
  }
  const cz = P.z1 + 0.8;
  const cx = P.x0 + 8;
  b.box("white", 0.8, 0.06, 0.8, cx, y0 + 1.7, cz);
  for (const [dx, dz] of [
    [-0.35, -0.35],
    [0.35, -0.35],
    [-0.35, 0.35],
    [0.35, 0.35],
  ] as const)
    b.box("white", 0.05, 1.7, 0.05, cx + dx, y0 + 0.85, cz + dz);
  b.box("red", 0.8, 0.5, 0.05, cx, y0 + 2.05, cz + 0.4);
  const laneW = P.d / lanes;
  for (let i = 0; i < lanes; i++) {
    const z = P.z0 + laneW * (i + 0.5);
    b.box("white", 0.55, 0.62, 0.7, P.x0 - 0.45, y0 + 0.31, z);
    b.box("steelDark", 0.5, 0.04, 0.64, P.x0 - 0.38, y0 + 0.64, z, 0, 0, -0.12);
  }
  b.flush(parent, (k) => ctx.M.get(k), { castFor: { inDeck: false }, name: `pool:${sp.id}` });
  if (ctx.painter)
    for (let i = 0; i < lanes; i++) {
      const nm = ctx.M.register(
        new THREE.MeshStandardMaterial({
          map: toTexture(numberCanvas(ctx.painter, i + 1), { wrap: false }),
          roughness: 0.6,
        }),
      );
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), nm);
      pl.rotation.y = -Math.PI / 2;
      pl.position.set(P.x0 - 0.75, y0 + 0.3, P.z0 + laneW * (i + 0.5));
      parent.add(pl);
    }
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(P.w, P.d),
    poolFloorMaterial(ctx, P.w, P.d, lanes),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(P.cx, y0 - depth, P.cz);
  floor.receiveShadow = true;
  floor.name = `pool-floor:${sp.id}`;
  parent.add(floor);
  ctx.waterMat ??= waterMaterial(ctx);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(P.w, P.d), ctx.waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(P.cx, y0 - 0.07, P.cz);
  water.receiveShadow = true;
  water.userData.noAO = true;
  water.renderOrder = 2;
  water.name = `water:${sp.id}`;
  parent.add(water);
  // lane ropes: blue and white floats, red within 5 m of each end
  const per = Math.floor(P.w / 0.2);
  const ropes = lanes - 1;
  if (ropes > 0) {
    const rope = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.19, 8).rotateZ(Math.PI / 2),
      ctx.M.register(new THREE.MeshStandardMaterial({ roughness: 0.5 })),
      per * ropes,
    );
    const col = new THREE.Color();
    const mtx = new THREE.Matrix4();
    let n = 0;
    for (let q = 0; q < ropes; q++) {
      const z = P.z0 + laneW * (q + 1);
      for (let i = 0; i < per; i++) {
        const x = P.x0 + 0.1 + i * 0.2;
        mtx.makeTranslation(x, y0 - 0.04, z);
        rope.setMatrixAt(n, mtx);
        col.set(
          x < P.x0 + 5 || x > P.x1 - 5 ? 0xd23a30 : Math.floor(i / 6) % 2 ? 0xf0f0ee : 0x2c63c8,
        );
        rope.setColorAt(n, col);
        n++;
      }
    }
    rope.castShadow = true;
    rope.name = `lane-ropes:${sp.id}`;
    parent.add(rope);
  }
  // backstroke flags 5 m from each end
  const flagMat = ctx.M.register(
    ctx.painter
      ? new THREE.MeshStandardMaterial({
          map: toTexture(flagCanvas(ctx.painter), { wrap: false }),
          side: THREE.DoubleSide,
          alphaTest: 0.5,
          alphaToCoverage: true,
          roughness: 0.8,
        })
      : new THREE.MeshStandardMaterial({ color: 0xd33a3a, side: THREE.DoubleSide, roughness: 0.8 }),
  );
  const fb = new Batch();
  for (const fx of nums(s, "flags", [5, 20])) {
    const x = P.x0 + fx;
    const zlo = P.z0 - 0.5;
    const zhi = P.z1 + 0.5;
    fb.cyl("steel", 0.03, 0.03, 4.2, x, y0 + 2.1, zlo, 6);
    fb.cyl("steel", 0.03, 0.03, 4.2, x, y0 + 2.1, zhi, 6);
    fb.rod("steelDark", 0.008, x, y0 + 4.0, zlo, x, y0 + 4.0, zhi, 4);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(zhi - zlo, 0.32), flagMat);
    fl.rotation.y = Math.PI / 2;
    fl.position.set(x, y0 + 3.84, (zlo + zhi) / 2);
    parent.add(fl);
  }
  fb.flush(parent, (k) => ctx.M.get(k), { name: `flags:${sp.id}` });
}

// ---- Mat hall ---------------------------------------------------------------------------------------------

export function buildMatHall(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  const mesh = surfacePlane(ctx, parent, sp, r, y0 + 0.012);
  ctx.M.addGlow(mesh.material as THREE.MeshStandardMaterial, 0.55);
  const b = new Batch();
  b.box("bagBlue", 0.18, 1.5, Math.max(1, r.d - 2.4), r.x1 - 0.5, y0 + 0.95, r.cz);
  b.box("red", 0.04, 0.08, Math.max(1, r.d - 2.4), r.x1 - 0.58, y0 + 1.4, r.cz);
  b.box("wood", 0.5, 0.5, 2.4, r.x0 + 0.5, y0 + 0.25, r.z0 + 1.6);
  for (let i = 0; i < 3; i++) {
    const z = r.z0 + 2.4 + i * 2.2;
    if (z > r.z1 - 1) break;
    b.rod("steel", 0.01, r.x0 + 1.4, y0 + 4.4, z, r.x0 + 1.4, y0 + 3.0, z, 4);
    b.cyl("red", 0.2, 0.2, 1.1, r.x0 + 1.4, y0 + 2.45, z, 12);
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `mat-hall:${sp.id}` });
}

// ---- Reception: a front desk; with changing rooms behind when the spec draws their walls -----------------

function pot(ctx: BuildCtx, parent: THREE.Object3D, x: number, z: number, y0: number) {
  const b = new Batch();
  b.cyl("white", 0.28, 0.2, 0.5, x, y0 + 0.25, z, 12);
  b.flush(parent, (k) => ctx.M.get(k), { name: "pot" });
  const leaf = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.5, 1),
    ctx.M.register(new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 0.9 })),
  );
  leaf.scale.set(1, 1.5, 1);
  leaf.position.set(x, y0 + 1.2, z);
  leaf.castShadow = true;
  parent.add(leaf);
}

export function buildReception(
  ctx: BuildCtx,
  sp: Space,
  parent: THREE.Group,
  r: MRect,
  y0: number,
) {
  floorFinish(ctx, parent, sp, r, "inTile", y0 + 0.01);
  const b = new Batch();
  const bands = nums(specOf(sp), "bands");
  const T = 0.16;
  const H = 3.6;
  if (bands.length === 2) {
    for (const o of markingsOf(sp).ops) {
      if (o.t !== "wall") continue;
      const [[ax, ay], [bx, by]] = o.pts as [[number, number], [number, number]];
      const x0 = r.x0 + Math.min(ax, bx);
      const x1 = r.x0 + Math.max(ax, bx);
      const z0 = r.z0 + Math.min(ay, by);
      const z1 = r.z0 + Math.max(ay, by);
      if (Math.abs(ay - by) < 1e-6) {
        const mid = (x0 + x1) / 2;
        b.span("inWall", x0, y0, z0 - T / 2, mid - 0.6, y0 + H, z0 + T / 2);
        b.span("inWall", mid + 0.6, y0, z0 - T / 2, x1, y0 + H, z0 + T / 2);
        b.span("inWall", mid - 0.6, y0 + 2.3, z0 - T / 2, mid + 0.6, y0 + H, z0 + T / 2);
      } else b.span("inWall", x0 - T / 2, y0, z0, x0 + T / 2, y0 + H, z1);
    }
    const band = r.z0 + (bands[1] ?? 0);
    const y1 = r.z0 + (bands[0] ?? 0);
    b.box("wood", 4.2, 1.05, 0.8, r.cx - 1.5, y0 + 0.53, band + 1.6);
    b.box("lime", 4.2, 0.12, 0.06, r.cx - 1.5, y0 + 0.9, band + 1.19);
    b.box("white", 4.3, 0.05, 0.9, r.cx - 1.5, y0 + 1.07, band + 1.6);
    b.box("black", 0.6, 0.4, 0.04, r.cx - 2.4, y0 + 1.35, band + 1.55);
    for (const [lx0, lx1] of [
      [r.x0, r.cx],
      [r.cx, r.x1],
    ] as const) {
      b.box("steel", lx1 - lx0 - 0.6, 1.8, 0.4, (lx0 + lx1) / 2, y0 + 0.9, r.z0 + 0.4);
      b.box("wood", lx1 - lx0 - 1.4, 0.06, 0.4, (lx0 + lx1) / 2, y0 + 0.45, y1 - 1.0);
    }
  } else {
    const deskW = Math.min(4.8, r.w * 0.45);
    b.box("wood", deskW, 1.05, 0.8, r.cx - 1, y0 + 0.53, r.z0 + Math.min(3, r.d * 0.3));
    b.box("lime", deskW, 0.12, 0.06, r.cx - 1, y0 + 0.9, r.z0 + Math.min(3, r.d * 0.3) - 0.41);
    b.box("white", deskW + 0.1, 0.05, 0.9, r.cx - 1, y0 + 1.07, r.z0 + Math.min(3, r.d * 0.3));
  }
  b.box("fabric", 2.6, 0.45, 0.6, r.x0 + 1.8, y0 + 0.23, r.z1 - 0.7);
  b.box("fabric", 2.6, 0.5, 0.1, r.x0 + 1.8, y0 + 0.6, r.z1 - 0.38);
  b.flush(parent, (k) => ctx.M.get(k), { name: `reception:${sp.id}` });
  pot(ctx, parent, r.x1 - 0.9, r.z1 - 0.9, y0);
}

export function buildChanging(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  floorFinish(ctx, parent, sp, r, "inTile", y0 + 0.01);
  const b = new Batch();
  for (let i = 0; i < Math.floor(r.d / 3.2); i++)
    b.box("steel", 0.45, 1.9, 2.8, r.x1 - 0.5, y0 + 0.95, r.z0 + 0.5 + i * 3.2 + 1.4);
  b.box("steel", Math.max(1, r.w - 3), 1.9, 0.45, r.cx - 1, y0 + 0.95, r.z0 + 0.5);
  for (let i = 0; i < 3; i++) {
    const x = r.x0 + 4 + i * 4.2;
    if (x > r.x1 - 1.5) break;
    b.box("wood", 0.5, 0.45, Math.min(5.2, r.d - 3), x, y0 + 0.23, r.cz + 0.6);
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `changing:${sp.id}` });
}

export function buildStudio(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  floorFinish(ctx, parent, sp, r, "inWood", y0 + 0.01);
  const b = new Batch();
  b.box("mirror", 0.04, 2.4, r.d - 1.2, r.x0 + 0.3, y0 + 1.5, r.cz);
  b.rod("galv", 0.025, r.x0 + 0.55, y0 + 1.0, r.z0 + 1.0, r.x0 + 0.55, y0 + 1.0, r.z1 - 1.0, 6);
  if (flag(specOf(sp), "mats")) {
    const cols = ["bagBlue", "lime", "red"];
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 2; j++) {
        const x = r.x0 + 3 + i * 1.7;
        if (x > r.x1 - 1) break;
        b.box(cols[(i + j) % 3]!, 0.65, 0.02, 1.9, x, y0 + 0.03, r.cz - 1.4 + j * 3.1);
      }
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `studio:${sp.id}` });
}

export function buildGallery(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  floorFinish(ctx, parent, sp, r, "inTile", y0 + 0.01);
  const b = new Batch();
  const g = new Batch();
  const side = num(specOf(sp), "openSide", 0);
  // the open edge (default north) gets a glass balustrade; seats face it
  const edge: [number, number, number, number] =
    side === 1
      ? [r.x0, r.z1 - 0.05, r.x1, r.z1 - 0.05]
      : side === 2
        ? [r.x0 + 0.05, r.z0, r.x0 + 0.05, r.z1]
        : side === 3
          ? [r.x1 - 0.05, r.z0, r.x1 - 0.05, r.z1]
          : [r.x0, r.z0 + 0.05, r.x1, r.z0 + 0.05];
  const [ax, az, bx, bz] = edge;
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(len / 1.8));
  g.panel("balustrade", ax, az, bx, bz, y0 + 0.12, y0 + 1.1);
  for (let i = 0; i <= n; i++)
    b.box("steel", 0.06, 1.1, 0.06, ax + ((bx - ax) * i) / n, y0 + 0.55, az + ((bz - az) * i) / n);
  b.rod("steel", 0.03, ax, y0 + 1.1, az, bx, y0 + 1.1, bz, 6);
  b.rod("steel", 0.03, ax, y0 + 0.12, az, bx, y0 + 0.12, bz, 6);
  if (side === 0)
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 6; i++) {
        const x = r.x0 + 2.4 + i * 5;
        if (x > r.x1 - 1.7) break;
        const z = r.z0 + 1.8 + row * 1.6;
        b.box("fabric", 3.4, 0.45, 0.5, x, y0 + 0.23 + row * 0.12, z);
        b.box("fabric", 3.4, 0.5, 0.1, x, y0 + 0.6 + row * 0.12, z + 0.22);
      }
  b.flush(parent, (k) => ctx.M.get(k), { name: `gallery:${sp.id}` });
  g.flush(parent, (k) => ctx.M.get(k), {
    cast: false,
    receive: false,
    name: `gallery-glass:${sp.id}`,
  });
}

export function buildFitness(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect, y0: number) {
  floorFinish(ctx, parent, sp, r, "rubber", y0 + 0.01);
  const b = new Batch();
  b.box("mirror", r.w - 1, 2.4, 0.04, r.cx, y0 + 1.5, r.z1 - 0.3);
  for (let i = 0; i < 6; i++) {
    const x = r.x0 + 4.6 + i * 2;
    if (x > r.x1 - 1) break;
    b.box("black", 0.9, 0.2, 1.9, x, y0 + 0.3, r.z0 + 1.4);
    b.box("black", 0.9, 1.1, 0.12, x, y0 + 0.95, r.z0 + 0.6);
    b.box("lime", 0.4, 0.02, 0.06, x, y0 + 1.3, r.z0 + 0.66);
  }
  for (let i = 0; i < 3; i++) {
    const x = r.x0 + 4 + i * 4.6;
    if (x > r.x1 - 1.5) break;
    const z = r.cz + Math.min(4, r.d / 4);
    for (const dx of [-0.6, 0.6]) b.box("steelDark", 0.08, 2.2, 0.08, x + dx, y0 + 1.1, z);
    b.rod("steelDark", 0.03, x - 0.9, y0 + 1.45, z, x + 0.9, y0 + 1.45, z, 6);
    b.box("black", 0.35, 0.4, 1.2, x, y0 + 0.2, z + 1.0);
  }
  b.flush(parent, (k) => ctx.M.get(k), { name: `fitness:${sp.id}` });
}

// ---- Pickup lane ------------------------------------------------------------------------------------------

export function buildPickup(ctx: BuildCtx, sp: Space, parent: THREE.Group, r: MRect) {
  const s = specOf(sp);
  surfacePlane(ctx, parent, sp, r, 0.03);
  const b = new Batch();
  b.span("kerb", r.x0, 0.03, r.z0 - 0.25, r.x1, 0.19, r.z0);
  b.span("kerb", r.x0, 0.03, r.z1, r.x1, 0.19, r.z1 + 0.25);
  const [ca = 16, cb = 34] = nums(s, "canopy");
  const c0 = r.x0 + ca;
  const c1 = r.x0 + Math.min(cb, r.w - 1);
  const h = 3.7;
  const zc0 = r.z0 + 1.0;
  const zc1 = r.z0 + Math.min(5.9, r.d - 1);
  const nx = Math.max(1, Math.round((c1 - c0) / 6));
  for (let i = 0; i <= nx; i++) {
    const x = c0 + ((c1 - c0) * i) / nx;
    b.box("steelDark", 0.2, h, 0.2, x, h / 2, zc0);
    b.box("steelDark", 0.2, h, 0.2, x, h / 2, zc1);
  }
  b.box("steelDark", c1 - c0 + 0.8, 0.18, zc1 - zc0 + 1.0, (c0 + c1) / 2, h + 0.1, (zc0 + zc1) / 2);
  b.box("roofFlat", c1 - c0 + 1.2, 0.12, zc1 - zc0 + 1.4, (c0 + c1) / 2, h + 0.25, (zc0 + zc1) / 2);
  for (let i = 0; i < 3; i++) {
    const x = c0 + 3 + (i * (c1 - c0 - 6)) / 2;
    b.box("wood", 2.2, 0.06, 0.45, x, 0.5, zc0 + 0.6);
    b.box("steelDark", 0.08, 0.45, 0.4, x - 0.9, 0.25, zc0 + 0.6);
    b.box("steelDark", 0.08, 0.45, 0.4, x + 0.9, 0.25, zc0 + 0.6);
  }
  for (let x = r.x0 + 2; x < r.x1; x += 5)
    b.cyl(ctx.brand ? "brand" : "lime", 0.07, 0.07, 0.8, x, 0.43, r.z1 + 0.5, 8);
  b.flush(parent, (k) => ctx.M.get(k), { name: `pickup:${sp.id}` });
  if (!ctx.painter) return;
  const signMat = ctx.M.register(
    new THREE.MeshStandardMaterial({
      map: toTexture(
        signCanvas(
          ctx.painter,
          "Pickup",
          "Wait here until you are called",
          768,
          128,
          ctx.brand?.accent,
        ),
        { wrap: false },
      ),
      roughness: 0.5,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    }),
  );
  signMat.emissiveMap = signMat.map;
  ctx.signs.push(signMat);
  const w = Math.min(7, (c1 - c0) * 0.5);
  for (const side of [1, -1]) {
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * 128) / 768), signMat);
    sg.position.set((c0 + c1) / 2, h + 0.12, side === 1 ? zc1 + 0.52 : zc0 - 0.52);
    sg.rotation.y = side === 1 ? 0 : Math.PI;
    parent.add(sg);
  }
}
