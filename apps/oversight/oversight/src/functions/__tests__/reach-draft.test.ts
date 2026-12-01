import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addPlace,
  addSport,
  idsOf,
  kindOf,
  notYetChosen,
  offeredKinds,
  removePlace,
  removeSport,
  shortfall,
  sportsOf,
  switchKind,
} from "../reach-draft.function.ts";

test("a caller who has the whole authority is offered four kinds, a narrower one offices and areas", () => {
  assert.deepEqual(offeredKinds({ kinds: ["all", "offices", "areas", "sports"] }, null), [
    "all",
    "offices",
    "areas",
    "sports",
  ]);
  assert.deepEqual(offeredKinds({ kinds: ["offices", "areas"] }, null), ["offices", "areas"]);
  // A wider reach the caller could not give stays visible while they edit it.
  assert.deepEqual(offeredKinds({ kinds: ["offices", "areas"] }, "all"), [
    "all",
    "offices",
    "areas",
  ]);
});

test("moving to another kind keeps the sports limit between offices and areas and drops the places", () => {
  const offices = { kind: "offices" as const, officeIds: ["n", "s"], sports: ["karate" as const] };
  const areas = switchKind(offices, "areas");
  assert.deepEqual(areas, { kind: "areas", areaIds: [], sports: ["karate"] });
  assert.deepEqual(switchKind(areas, "all"), { kind: "all" });
  assert.deepEqual(switchKind(null, "offices"), { kind: "offices", officeIds: [] });
  assert.deepEqual(switchKind(offices, "sports"), { kind: "sports", sports: ["karate"] });
  assert.equal(kindOf(areas), "areas");
  assert.equal(kindOf(null), null);
});

test("a place is added once and not past the most, and removed by id", () => {
  let s = switchKind(null, "offices");
  s = addPlace(s, "n", 2);
  s = addPlace(s, "n", 2);
  s = addPlace(s, "s", 2);
  s = addPlace(s, "e", 2);
  assert.deepEqual(idsOf(s), ["n", "s"]);
  assert.deepEqual(idsOf(removePlace(s, "n")), ["s"]);
  assert.deepEqual(idsOf({ kind: "all" }), []);
  assert.deepEqual(addPlace({ kind: "all" }, "x", 5), { kind: "all" });
});

test("a sport limit is added and removed, and the whole authority has none", () => {
  let s = switchKind(null, "areas");
  s = addPlace(s, "a1", 5);
  s = addSport(s, "karate", 2);
  s = addSport(s, "karate", 2);
  s = addSport(s, "swimming", 2);
  s = addSport(s, "tennis", 2);
  assert.deepEqual(sportsOf(s), ["karate", "swimming"]);
  s = removeSport(removeSport(s, "karate"), "swimming");
  assert.deepEqual(s, { kind: "areas", areaIds: ["a1"] });
  assert.deepEqual(addSport({ kind: "all" }, "karate", 5), { kind: "all" });
  // The whole authority for some sports keeps its (possibly empty) list.
  assert.deepEqual(removeSport({ kind: "sports", sports: ["karate"] }, "karate"), {
    kind: "sports",
    sports: [],
  });
});

test("what is still missing is named: the kind, the places or the sports", () => {
  assert.equal(shortfall(null), "kind");
  assert.equal(shortfall({ kind: "all" }), null);
  assert.equal(shortfall({ kind: "offices", officeIds: [] }), "places");
  assert.equal(shortfall({ kind: "areas", areaIds: [] }), "places");
  assert.equal(shortfall({ kind: "areas", areaIds: ["a"] }), null);
  assert.equal(shortfall({ kind: "sports", sports: [] }), "sports");
  assert.equal(shortfall({ kind: "sports", sports: ["karate"] }), null);
});

test("the list offers only what is not chosen yet, in the server's order", () => {
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(notYetChosen(all, ["b"]), [{ id: "a" }, { id: "c" }]);
});
