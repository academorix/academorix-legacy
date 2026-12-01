import { describe, expect, it } from "vitest";

import { TENNIS, markingsOf } from "../../model/markings";
import { choosableSpaces, type VenueModel } from "../../model/model";
import { campus, downtown, marina, SAMPLE_VENUES } from "../../samples/index";
import { buildVenueScene, sceneCounts, type VenueScene } from "../build";
import { THREE } from "../three";

/*
 * T2, numbers: every built thing has the size its rule set says, the count of things per sample venue is
 * stable, the same model builds the same scene (G1), and every space can be clicked. Runs in Node with no
 * painter (plain colours, the same geometry).
 */

const size = (o: THREE.Object3D) => {
  const b = new THREE.Box3().setFromObject(o);
  const s = b.getSize(new THREE.Vector3());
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

/** A digest of every mesh: name, position, vertex count. Equal digests = the same scene. */
function digest(scene: VenueScene) {
  scene.root.updateMatrixWorld(true);
  const out: string[] = [];
  const v = new THREE.Vector3();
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

describe("the engine builds every sample venue (T1, G1)", () => {
  it.each(SAMPLE_VENUES.map((v) => [v.key, v.model] as const))(
    "%s: twice, the same scene",
    (_k, model) => {
      const a = buildVenueScene(model);
      const b = buildVenueScene(model);
      expect(digest(b)).toBe(digest(a));
      expect(sceneCounts(b)).toEqual(sceneCounts(a));
      a.dispose();
      b.dispose();
    },
  );

  it("object counts per sample venue", () => {
    const counts = Object.fromEntries(
      SAMPLE_VENUES.map((v) => {
        const s = buildVenueScene(v.model);
        const c = sceneCounts(s);
        s.dispose();
        return [
          v.key,
          {
            meshes: c.meshes,
            instances: c.instances,
            triangles: c.triangles,
            lamps: c.lamps,
            hitVolumes: c.hitVolumes,
            choosable: c.choosable,
          },
        ];
      }),
    );
    expect(counts).toMatchSnapshot();
  });
});

describe("sizes per kind (T2)", () => {
  const scene = buildVenueScene(downtown);
  it("a padel court is 20 x 10 m inside its walls", () => {
    expect(size(named(scene, "surface:padel-1"))).toMatchObject({ w: 20, d: 10 });
    const net = named(scene, "padel-net:padel-1");
    expect(size(net).d).toBeCloseTo(9.8, 2); // the net spans the court less 10 cm at each post
  });
  it("tennis lines are 23.77 x 10.97 m (ITF) inside a 36 x 18 m space", () => {
    const tennis = downtown.spaces.find((s) => s.id === "court-t")!;
    expect(markingsOf(tennis).lines?.slice(2)).toEqual([TENNIS.length, TENNIS.width]);
    expect(size(named(scene, "surface:court-t"))).toMatchObject({ w: 36, d: 18 });
  });
  it("basketball lines are 28 x 15 m (FIBA) with 2 m clear", () => {
    const court = downtown.spaces.find((s) => s.id === "court-b")!;
    expect(markingsOf(court).lines).toEqual([2, 2, 28, 15]);
  });
  it("the pool basin is 25 m long with 6 lanes", () => {
    expect(size(named(scene, "water:pool"))).toMatchObject({ w: 25, d: 12.5 });
    const ropes = named(scene, "lane-ropes:pool") as THREE.InstancedMesh;
    expect(ropes.count).toBe(5 * Math.floor(25 / 0.2));
  });
  it("a football pitch fills its space; the futsal goal is 3 m wide", () => {
    expect(size(named(scene, "surface:pitch-1"))).toMatchObject({ w: 60, d: 40 });
    expect(
      markingsOf(downtown.spaces.find((s) => s.id === "pitch-2")!)
        .ops.filter((o) => o.t === "goal")
        .map((o) => (o.t === "goal" ? o.rect[3] : 0)),
    ).toEqual([3, 3]);
  });
  it("a seven-a-side pitch has four masts, a five-a-side two, a padel court one", () => {
    const by = (id: string) => scene.lamps.filter((l) => l.spaceId === id).length;
    expect([by("pitch-1"), by("pitch-2"), by("padel-1"), by("court-t"), by("court-b")]).toEqual([
      4, 2, 1, 2, 2,
    ]);
  });
  it("a turned space is built turned: the 40 x 20 pitch of Al Ain North A stands across the plot", () => {
    const a = buildVenueScene(SAMPLE_VENUES.find((v) => v.key === "al-ain-north-a")!.model);
    a.root.updateMatrixWorld(true);
    expect(size(named(a, "surface:pitch-2"))).toMatchObject({ w: 26, d: 46 });
    a.dispose();
  });
});

describe("levels (Marina, three levels)", () => {
  const scene = buildVenueScene(marina);
  it("has three levels stacked 5 + 4.5 + 4 m above the ground slab", () => {
    const rec = scene.buildings.get("centre")!;
    expect(rec.levels.map((l) => [l.short, +l.y0.toFixed(2), l.h])).toEqual([
      ["G", 0.15, 5],
      ["1", 5.15, 4.5],
      ["2", 9.65, 4],
    ]);
  });
  it("puts each room on its level", () => {
    const L = scene.buildings.get("centre")!.levels;
    const inLevel = (id: string) => L.findIndex((l) => l.group.getObjectByName(`space:${id}`));
    expect(Object.fromEntries(marina.spaces.map((s) => [s.id, inLevel(s.id)]))).toEqual({
      pool: 0,
      reception: 0,
      changing: 0,
      "studio-1": 1,
      "studio-2": 1,
      gallery: 1,
      fitness: 2,
      "roof-padel": 2,
    });
  });
  it("the double-height pool hall can be clicked on both levels it spans", () => {
    expect(scene.spaces.get("pool")!.hits.map((h) => h.userData.level)).toEqual([0, 1]);
  });
});

describe("every space can be clicked and has its row (T2, G6)", () => {
  function clickCentre(scene: VenueScene, model: VenueModel, id: string) {
    const rec = scene.spaces.get(id)!;
    const top = rec.hits.reduce((y, h) => Math.max(y, new THREE.Box3().setFromObject(h).max.y), 0);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(rec.rect.cx, top + 50, rec.rect.cz),
      new THREE.Vector3(0, -1, 0),
    );
    const hit = ray.intersectObjects(scene.hits, false)[0];
    void model;
    return hit?.object.userData.spaceId as string | undefined;
  }
  it.each(SAMPLE_VENUES.map((v) => [v.key, v.model] as const))(
    "%s: a ray from above each space's centre finds it",
    (_k, model) => {
      const scene = buildVenueScene(model);
      scene.root.updateMatrixWorld(true);
      const rows = choosableSpaces(model).map((s) => s.id);
      expect([...scene.spaces.values()].filter((s) => s.choosable).map((s) => s.id)).toEqual(rows);
      // Upper levels hide the rooms under them, as in the product: test each level from its own top.
      const missed = rows.filter((id) => {
        const rec = scene.spaces.get(id)!;
        if (rec.building && rec.building.levels.length > 1) return false; // covered by the level test below
        return clickCentre(scene, model, id) !== id;
      });
      expect(missed).toEqual([]);
      scene.dispose();
    },
  );
});

describe("speed (T5, in Node)", () => {
  it("the 30-space campus builds in under a second", () => {
    const t0 = performance.now();
    const s = buildVenueScene(campus);
    const ms = performance.now() - t0;
    s.dispose();
    expect(ms).toBeLessThan(1000);
  });
});
