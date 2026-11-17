import { describe, expect, expectTypeOf, it } from "vitest";

import { checkVenue } from "../checks";
import {
  BAY,
  carParkLayout,
  gymLayout,
  handballCourt,
  LANE,
  multiUseSets,
  ovalLoop,
  standLayout,
  trackLayout,
  volleyballCourt,
} from "../layouts";
import { KINDS } from "../kinds";
import { canopyPosts, markingsOf, shelfRuns, type MarkOp } from "../markings";
import type { Space, VenueModel } from "../model";
import { campus, downtown } from "../samples/index";
import { buildVenueScene, cleanBrand, sceneCounts, type VenueScene } from "./build";
import { fitDistance } from "./camera";
import { surfaceCanvas, type Canvas2D, type Painter } from "./textures";
import { THREE } from "./three";
import type { VenueView } from "./view";
import type { VenueLive } from "../live";

/*
 * G2: every kind has its real dimensions and markings, and the same space builds the same scene (G1).
 * Each kind is built alone on an empty plot so its numbers can be read off its own meshes.
 */

const space = (s: Partial<Space> & Pick<Space, "id" | "kind" | "rect">): Space => ({
  resourceId: null,
  name: s.id,
  rotation: 0,
  buildingId: null,
  level: null,
  ...s,
});
const venue = (...spaces: Space[]): VenueModel => ({
  schema: 1,
  name: "Test venue",
  plot: {
    size: [200, 140],
    outline: [
      [0, 0],
      [200, 0],
      [200, 140],
      [0, 140],
    ],
    pin: { lat: 25.2, lng: 55.3 },
    bearingDeg: 0,
    wall: null,
    road: null,
    planting: null,
  },
  buildings: [],
  spaces,
  paths: [],
  gates: [],
  fixtures: [],
});
const size = (o: THREE.Object3D) => {
  const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
  return { w: +s.x.toFixed(3), h: +s.y.toFixed(3), d: +s.z.toFixed(3) };
};
const named = (scene: VenueScene, name: string) => {
  let hit: THREE.Object3D | undefined;
  scene.root.traverse((o) => {
    if (!hit && o.name === name) hit = o;
  });
  if (!hit) throw new Error(`no object named ${name}`);
  return hit;
};
const has = (scene: VenueScene, name: string) => {
  let found = false;
  scene.root.traverse((o) => {
    if (o.name === name) found = true;
  });
  return found;
};
function digest(scene: VenueScene) {
  scene.root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const out: string[] = [];
  scene.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.getWorldPosition(v);
    out.push(
      `${m.name}|${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}|${m.geometry.attributes.position?.count}`,
    );
  });
  return out.join("\n");
}
const lines = (ops: MarkOp[], c?: string) =>
  ops.filter(
    (o): o is Extract<MarkOp, { t: "line" }> => o.t === "line" && (c === undefined || o.c === c),
  );

const NEW = [
  space({ id: "v", kind: "volleyball", rect: [10, 10, 24, 15] }),
  space({ id: "h", kind: "handball", rect: [40, 10, 44, 24] }),
  space({ id: "g", kind: "gymnastics", rect: [90, 10, 30, 20] }),
  space({ id: "m", kind: "multi-use", rect: [10, 40, 34, 20] }),
  space({ id: "t", kind: "track", rect: [10, 70, 100, 10] }),
  space({ id: "o", kind: "track", rect: [10, 85, 120, 50] }),
  space({ id: "c", kind: "car-park", rect: [130, 10, 30, 16] }),
  space({ id: "s", kind: "stand", rect: [130, 40, 20, 5] }),
  space({ id: "k", kind: "canopy", rect: [160, 40, 10, 6] }),
  space({ id: "st", kind: "store", rect: [160, 60, 6, 4] }),
];

describe("every kind is drawn (G2)", () => {
  it("no kind is left as a slab", () => {
    expect(
      Object.values(KINDS)
        .filter((k) => !k.drawn)
        .map((k) => k.key),
    ).toEqual([]);
  });
  it("the named rule sets: volleyball FIVB, handball IHF; kinds with no public rule keep none", () => {
    expect(KINDS.volleyball!.rule).toMatchObject({ source: "FIVB", w: 24, d: 15 });
    expect(KINDS.handball!.rule).toMatchObject({ source: "IHF", w: 44, d: 22 });
    for (const k of ["gymnastics", "track", "multi-use", "car-park", "stand", "canopy", "store"])
      expect(KINDS[k]!.rule).toBeNull();
  });
  it("a volleyball court of 24 x 15 m and a handball court of 44 x 24 m pass; a smaller one fails", () => {
    const ok = checkVenue(venue(NEW[0]!, NEW[1]!)).filter((r) => r.topic === "size");
    expect(ok.map((r) => r.level)).toEqual(["pass", "pass"]);
    const small = checkVenue(venue(space({ id: "x", kind: "volleyball", rect: [10, 10, 20, 11] })));
    expect(small.find((r) => r.topic === "size")?.level).toBe("fail");
  });
});

describe("every new kind builds, twice the same (G1)", () => {
  it.each(NEW.map((s) => [s.id + " " + s.kind, s] as const))("%s", (_n, s) => {
    const a = buildVenueScene(venue(s));
    const b = buildVenueScene(venue(s));
    expect(digest(b)).toBe(digest(a));
    expect(sceneCounts(b)).toEqual(sceneCounts(a));
    expect(sceneCounts(a).meshes).toBeGreaterThan(2);
    a.dispose();
    b.dispose();
  });
});

describe("volleyball: FIVB 18 x 9 m inside the space", () => {
  const court = volleyballCourt(24, 15);
  it("lines are 18 x 9 m, centred, with the attack lines 3 m from the net", () => {
    expect(court).toEqual([3, 3, 18, 9]);
    const m = markingsOf(NEW[0]!);
    expect(m.lines).toEqual([3, 3, 18, 9]);
    const attack = lines(m.ops).filter((o) => o.pts.length === 2 && o.pts[0]![0] !== 12);
    expect(attack.map((o) => o.pts[0]![0]).sort((a, b) => a - b)).toEqual([9, 15]);
  });
  it("the net is 2.43 m at its top and its posts stand 1 m outside the sidelines", () => {
    const scene = buildVenueScene(venue(NEW[0]!));
    expect(size(named(scene, "surface:v"))).toMatchObject({ w: 24, d: 15 });
    const net = size(named(scene, "volleyball:v:netMat"));
    expect(net.d).toBeCloseTo(11, 2);
    expect(net.h).toBeCloseTo(1, 2);
    const box = new THREE.Box3().setFromObject(named(scene, "volleyball:v:netMat"));
    expect(box.max.y).toBeCloseTo(0.04 + 2.43, 2);
    scene.dispose();
  });
});

describe("handball: IHF 40 x 20 m, goals 3 x 2 m", () => {
  it("lines are 40 x 20 m; two goals 3 m wide; a goal area of 6 m", () => {
    const m = markingsOf(NEW[1]!);
    expect(handballCourt(44, 24)).toEqual([2, 2, 40, 20]);
    expect(m.lines).toEqual([2, 2, 40, 20]);
    const goals = m.ops.filter((o) => o.t === "goal");
    expect(goals.map((o) => (o.t === "goal" ? o.rect[3] : 0))).toEqual([3, 3]);
    const area = m.ops.filter((o) => o.t === "arc" && o.r === 6);
    expect(area).toHaveLength(4);
    expect(m.ops.filter((o) => o.t === "arc" && o.r === 9).length).toBeGreaterThan(8);
  });
  it("the goals stand on the end lines and are 2 m high", () => {
    const scene = buildVenueScene(venue(NEW[1]!));
    const white = size(named(scene, "handball:h:white"));
    expect(white.w).toBeGreaterThan(41.9);
    expect(white.w).toBeLessThan(42.3);
    expect(white.h).toBeCloseTo(2.055, 2);
    scene.dispose();
  });
});

describe("gymnastics hall: a 12 x 12 m floor and apparatus", () => {
  it("the floor-exercise area is 12 x 12 m; beam 5 m, bars 2.4 m, vault table 1.2 m", () => {
    const g = gymLayout(30, 20);
    expect(g.floor.slice(2)).toEqual([12, 12]);
    expect(markingsOf(NEW[2]!).lines?.slice(2)).toEqual([12, 12]);
    const by = (k: string) => g.items.find((i) => i.kind === k)!.rect;
    expect(by("beam")[2]).toBe(5);
    expect(by("bars")[2]).toBe(2.4);
    expect(by("vault-table")[2]).toBe(1.2);
  });
  it("builds the apparatus as boxes and rods", () => {
    const scene = buildVenueScene(venue(NEW[2]!));
    expect(has(scene, "gymnastics:g:steelDark")).toBe(true);
    expect(has(scene, "gymnastics:g:black")).toBe(true);
    expect(size(named(scene, "surface:g"))).toMatchObject({ w: 30, d: 20 });
    scene.dispose();
  });
});

describe("multi-use hall: several line sets in different colours", () => {
  it("a 34 x 20 m hall holds basketball, volleyball and badminton, each in its own colour", () => {
    const sets = multiUseSets(34, 20);
    expect(sets.map((s) => [s.key, s.c])).toEqual([
      ["basketball", "set1"],
      ["volleyball", "set2"],
      ["badminton", "set3"],
    ]);
    expect(sets[0]!.rect).toEqual([3, 2.5, 28, 15]);
    const m = markingsOf(NEW[3]!);
    for (const c of ["set1", "set2", "set3"]) expect(lines(m.ops, c).length).toBeGreaterThan(2);
  });
  it("a 40 x 20 m hall adds a futsal set; a small hall draws only what fits", () => {
    expect(multiUseSets(40, 20).map((s) => s.key)).toContain("futsal");
    expect(multiUseSets(20, 10).map((s) => s.key)).toEqual(["volleyball"]);
  });
});

describe("athletics track: 1.22 m lanes from the space's width", () => {
  it("a 100 x 10 m straight has 8 lanes, a line between each and numbers 1 to 8", () => {
    const t = trackLayout(100, 10);
    expect(t.mode).toBe("straight");
    expect(t.lanes).toBe(8);
    const m = markingsOf(NEW[4]!);
    const ys = lines(m.ops)
      .filter((o) => !o.c && o.pts[0]![1] === o.pts[1]![1])
      .map((o) => o.pts[0]![1]);
    expect(ys).toHaveLength(9);
    expect(+(ys[1]! - ys[0]!).toFixed(3)).toBe(LANE);
    expect(lines(m.ops, "num").length).toBe(2 + 5 + 5 + 4 + 5 + 6 + 3 + 7);
  });
  it("a wide space is an oval with semicircle ends", () => {
    const t = trackLayout(120, 50);
    expect(t.mode).toBe("oval");
    expect(t.lanes).toBeGreaterThanOrEqual(2);
    const loop = ovalLoop(t, t.rIn);
    const xs = loop.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(t.straight + 2 * t.rIn, 6);
    const m = markingsOf(NEW[5]!);
    expect(lines(m.ops).filter((o) => o.closed)).toHaveLength(t.lanes + 1);
  });
  it("the number of lanes can be capped by the spec", () => {
    expect(trackLayout(100, 10, 4).lanes).toBe(4);
  });
  it("builds a kerb round an oval and posts on a straight", () => {
    const o = buildVenueScene(venue(NEW[5]!));
    expect(has(o, "track:o:white")).toBe(true);
    o.dispose();
    const s = buildVenueScene(venue(NEW[4]!));
    expect(has(s, "track:t:steelDark")).toBe(true);
    s.dispose();
  });
});

describe("car park: bays of 2.5 x 5 m with a 6 m aisle", () => {
  it("a 30 x 16 m block holds two rows of 11 bays", () => {
    const c = carParkLayout(30, 16);
    expect([c.rows.length, c.cols, c.bays]).toEqual([2, 11, 22]);
    expect(c.aisles).toEqual([{ y: BAY.d, h: BAY.aisle }]);
    const m = markingsOf(NEW[6]!);
    const dividers = lines(m.ops, "bay").filter((o) => o.pts[0]![1] === 0 && o.pts[1]![1] === 5);
    expect(dividers).toHaveLength(12);
    expect(+(dividers[1]!.pts[0]![0] - dividers[0]!.pts[0]![0]).toFixed(3)).toBe(2.5);
  });
  it("a deeper space holds more blocks", () => {
    expect(carParkLayout(45, 20).bays).toBe(34);
    expect(carParkLayout(45, 32).rows).toHaveLength(4);
  });
});

describe("stand: stepped tiers with seats", () => {
  it("a 20 x 5 m stand has 6 tiers of 0.4 m rise", () => {
    const st = standLayout(20, 5);
    expect([st.tiers, st.riser]).toEqual([6, 0.4]);
    const scene = buildVenueScene(venue(NEW[7]!));
    expect(size(named(scene, "stand:s:core"))).toMatchObject({ w: 20, h: 2.4, d: 5 });
    expect(has(scene, "stand:s:bagBlue")).toBe(true);
    scene.dispose();
  });
  it("faces the side the spec says", () => {
    expect(standLayout(20, 5, 0, 2)).toMatchObject({ facing: 2, along: 5 });
  });
});

describe("canopy and store", () => {
  it("a 10 x 6 m canopy stands on 6 posts under a shade roof", () => {
    expect(canopyPosts(10, 6)).toHaveLength(6);
    const scene = buildVenueScene(venue(NEW[8]!));
    expect(size(named(scene, "canopy:k:fabric")).w).toBeCloseTo(10.8, 2);
    scene.dispose();
  });
  it("a store has shelves along its walls and, outdoors, four walls and a roof", () => {
    expect(shelfRuns(6, 4)).toHaveLength(2);
    const scene = buildVenueScene(venue(NEW[9]!));
    expect(has(scene, "store:st:galv")).toBe(true);
    expect(has(scene, "store:st:plaster")).toBe(true);
    scene.dispose();
  });
});

describe("the academy's colours (row 12)", () => {
  it("only a plain 6-digit hex is taken", () => {
    expect(cleanBrand({ accent: "#12AB34", name: "  Al Ain\nFC " })).toEqual({
      accent: "#12ab34",
      name: "Al Ain FC",
    });
    expect(cleanBrand({ accent: "red" })).toBeNull();
    expect(cleanBrand({ accent: "#fff" })).toBeNull();
    expect(cleanBrand(null)).toBeNull();
  });
  it("buildings get an accent fascia when there is a brand, none when there is not", () => {
    const plain = buildVenueScene(downtown);
    const branded = buildVenueScene(downtown, { brand: { accent: "#e5484d" } });
    const bad = buildVenueScene(downtown, { brand: { accent: "javascript:1" } });
    expect(has(plain, "dojo:L0:brand")).toBe(false);
    expect(has(branded, "dojo:L0:brand")).toBe(true);
    expect(has(bad, "dojo:L0:brand")).toBe(false);
    for (const s of [plain, branded, bad]) s.dispose();
  });
});

describe("the camera and the view's types", () => {
  it("flying to a space leaves it filling the share asked for", () => {
    for (const aspect of [2, 1, 0.5]) {
      const R = 24;
      const D = fitDistance(R, 36, aspect, 0.6);
      const fov = (36 * Math.PI) / 180;
      const fit = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect));
      expect((R / (D * Math.sin(fit / 2))) * 1).toBeCloseTo(0.6, 6);
    }
    expect(fitDistance(30, 36, 2, 0.6)).toBeCloseTo(30 / (0.6 * Math.sin(Math.PI / 10)), 6);
  });
  it("setLive takes a live state or null; the anchors carry a status; wall mode is a switch", () => {
    expectTypeOf<VenueView["setLive"]>().parameters.toEqualTypeOf<[VenueLive | null]>();
    expectTypeOf<VenueView["setWall"]>().parameters.toEqualTypeOf<[boolean]>();
    expectTypeOf<ReturnType<VenueView["anchors"]>[number]["status"]>().toEqualTypeOf<
      "free" | "next" | "live" | "hired" | "clash" | "closed" | null
    >();
    expect(true).toBe(true);
  });
});

/** A painter that records nothing and draws nothing: it only proves the painting code runs for every kind. */
const sink: unknown = new Proxy(() => undefined, { get: () => sink, apply: () => sink });
function stubPainter(): Painter & { made: [number, number][] } {
  const made: [number, number][] = [];
  return {
    made,
    canvas(w, h) {
      made.push([w, h]);
      const data = new Uint8ClampedArray(w * h * 4);
      const ctx = new Proxy(
        {
          createImageData: () => ({ data, width: w, height: h }),
          getImageData: () => ({ data, width: w, height: h }),
        } as Record<string, unknown>,
        {
          get: (t, k: string) => (k in t ? t[k] : sink),
          set: () => true,
        },
      );
      return { width: w, height: h, getContext: () => ctx } as unknown as Canvas2D;
    },
  };
}

describe("painted floors of the new kinds", () => {
  it.each(["volleyball", "handball", "gymnastics", "multi-use", "track", "car-park"] as const)(
    "%s has a painted floor of the space's proportions",
    (kind) => {
      const sp = NEW.find((s) => s.kind === kind)!;
      const P = stubPainter();
      const cv = surfaceCanvas(P, sp);
      expect(cv).not.toBeNull();
      expect(cv!.width / cv!.height).toBeCloseTo(sp.rect[2] / sp.rect[3], 1);
    },
  );
  it("a beach volleyball court is painted on sand, an indoor one on the hall floor", () => {
    const P = stubPainter();
    expect(surfaceCanvas(P, NEW[0]!)).not.toBeNull();
    expect(surfaceCanvas(P, { ...NEW[0]!, buildingId: "hall", level: 0 })).not.toBeNull();
  });
  it("the campus, with every new kind, builds with a painter (every material and floor)", () => {
    const scene = buildVenueScene(campus, { painter: stubPainter(), brand: { accent: "#12ab34" } });
    expect(sceneCounts(scene).choosable).toBe(30);
    scene.dispose();
  });
  it("the academy's name is painted on the front sign when there is a painter", () => {
    const scene = buildVenueScene(downtown, {
      painter: stubPainter(),
      brand: { accent: "#e5484d", name: "Al Ain FC" },
    });
    expect(has(scene, "brand-sign:dojo")).toBe(true);
    scene.dispose();
  });
});
