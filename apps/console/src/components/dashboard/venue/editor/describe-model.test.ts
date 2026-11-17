import assert from "node:assert/strict";
import { test } from "node:test";

import type { VenueDraft } from "@academorix/api";
import { downtown, emptyVenue, marina, type VenueModel } from "@academorix/venue";

import { applyDraft, draftView } from "./describe-model.ts";

const draftOf = (model: VenueModel, guessed: VenueDraft["guessed"] = []): VenueDraft => ({
  model,
  guessed,
  checks: [],
  repaired: false,
  aiGenerated: true,
});

test("applyDraft takes the draft's shapes and keeps the venue's name, pin and bearing", () => {
  const current = emptyVenue("Real name", [50, 40], {
    pin: { lat: 25.2, lng: 55.3 },
    bearingDeg: 30,
  });
  const next = applyDraft(current, {
    ...marina,
    name: "AI name",
    plot: { ...marina.plot, pin: null },
  });
  assert.equal(next.name, "Real name");
  assert.deepEqual(next.plot.pin, { lat: 25.2, lng: 55.3 });
  assert.equal(next.plot.bearingDeg, 30);
  assert.equal(next.spaces, marina.spaces);
  assert.equal(next.buildings, marina.buildings);
  assert.deepEqual(current.spaces, []);
});

test("applyDraft keeps a pin the draft has when the venue has none", () => {
  const current = emptyVenue("V", [50, 40]);
  assert.deepEqual(applyDraft(current, downtown).plot.pin, downtown.plot.pin);
});

test("draftView lists every space with its size and level, and puts each guess on its space", () => {
  const v = draftView(
    draftOf(marina, [
      { spaceId: "studio-1", field: "depth", reason: "not stated" },
      { spaceId: "plot", field: "size", reason: "not stated" },
    ]),
  );
  assert.equal(v.rows.length, marina.spaces.length);
  const studio = v.rows.find((r) => r.id === "studio-1")!;
  assert.deepEqual(studio.size, [18, 14]);
  assert.equal(studio.where, "Aquatics Centre · Level 1");
  assert.deepEqual(studio.guesses, [{ spaceId: "studio-1", field: "depth", reason: "not stated" }]);
  assert.equal(v.plot.length, 1);
  assert.equal(v.toCheck, 2);
  assert.equal(v.buildings, 1);
});

test("draftView gives an outdoor space no place inside a building", () => {
  const v = draftView(draftOf(downtown));
  assert.equal(v.rows.find((r) => r.id === "pitch-1")!.where, null);
});

test("draftView collects the failing checks", () => {
  const d = draftOf(downtown);
  d.checks = [
    { topic: "size", level: "fail", spaceId: "padel-1", message: "Padel 1 is too small" },
    { topic: "link", level: "info", spaceId: null, message: "not linked" },
  ];
  assert.deepEqual(draftView(d).failing, ["Padel 1 is too small"]);
});
