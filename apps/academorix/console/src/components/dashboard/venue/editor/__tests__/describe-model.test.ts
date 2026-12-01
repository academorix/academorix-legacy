import assert from "node:assert/strict";
import { test } from "node:test";

import type { VenueDraft } from "@academorix/api";
import { downtown, emptyVenue, marina, type VenueModel } from "@academorix/venue-geometry";

import { applyDraft, draftReplacesDrawing, draftView } from "../describe-model.ts";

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
  assert.deepEqual(next.spaces, marina.spaces);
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

test("applyDraft keeps the schedule link of a space the draft draws again (same name and kind)", () => {
  const current: VenueModel = {
    ...marina,
    spaces: marina.spaces.map((s, i) => ({ ...s, resourceId: `res_${i}` })),
  };
  const draft: VenueModel = {
    ...marina,
    spaces: marina.spaces.map((s) => ({ ...s, id: `${s.id}-new`, resourceId: null })),
  };
  const next = applyDraft(current, draft);
  assert.equal(next.spaces.length, draft.spaces.length);
  next.spaces.forEach((s, i) => assert.equal(s.resourceId, `res_${i}`));
  // each link is used once
  assert.equal(new Set(next.spaces.map((s) => s.resourceId)).size, next.spaces.length);
});

test("applyDraft leaves a draft space with no match unlinked and never reuses a link the draft already holds", () => {
  const current: VenueModel = {
    ...marina,
    spaces: marina.spaces.map((s, i) => ({ ...s, resourceId: `res_${i}` })),
  };
  const first = marina.spaces[0]!;
  const draft: VenueModel = {
    ...marina,
    spaces: [
      { ...first, id: "other", name: "A different name", resourceId: null },
      { ...first, id: "same", resourceId: "res_9" },
    ],
  };
  const next = applyDraft(current, draft);
  assert.equal(next.spaces[0]!.resourceId, null);
  assert.equal(next.spaces[1]!.resourceId, "res_9");
});

test("draftReplacesDrawing is true only when the venue already has spaces", () => {
  assert.equal(draftReplacesDrawing(emptyVenue("V", [50, 40]), marina), false);
  assert.equal(draftReplacesDrawing(marina, downtown), true);
});
