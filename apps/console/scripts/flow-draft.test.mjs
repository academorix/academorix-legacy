#!/usr/bin/env node
/*
 * The CreateFlow local draft (flows/flow-draft.ts): what a refresh restores — values, the
 * step, the steps passed — keyed per academy × user, and the v1 shape still readable.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DRAFT_MAX_AGE_MS,
  DRAFT_PREFIX,
  blockDraftWrites,
  clearUserDrafts,
  draftOwner,
  draftStorageKey,
  dropLegacyDraft,
  legacyDraftStorageKey,
  parseDraft,
  readDraft,
  writeDraft,
} from "../src/components/dashboard/flows/flow-draft.ts";

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    keys: () => [...m.keys()],
  };
}

const SEASON = {
  organizationScopeId: "scp_org",
  name: "2027/28",
  startsOn: "2027-09-01",
  endsOn: "2028-06-30",
  ageCutoff: "2027-12-31",
  windows: [
    {
      key: "k1",
      name: "Main registration",
      opensAt: "2027-09-01T08:00",
      closesAt: "2027-09-01T23:00",
      capacity: null,
      kind: "season",
      sportKey: "football",
    },
  ],
  rules: [{ key: "k2", ageGroup: "U10", minAge: null, maxAge: 9 }],
};

test("values, step and completed steps survive a write → read round trip", () => {
  const s = memoryStorage();
  const key = draftStorageKey(draftOwner("ten_a", "usr_1"), "m1.season");
  writeDraft(s, key, { values: SEASON, stepIndex: 2, completed: [0, 1] }, () => new Date(0));
  const d = readDraft(s, key, 4, () => 0);
  assert.deepEqual(d, {
    version: 2,
    values: SEASON,
    stepIndex: 2,
    completed: [0, 1],
    savedAt: "1970-01-01T00:00:00.000Z",
  });
});

test("a refresh on the Review step (the last of four) resumes there with the earlier steps done", () => {
  const s = memoryStorage();
  const key = draftStorageKey(draftOwner("ten_a", "usr_1"), "m1.season");
  writeDraft(s, key, { values: SEASON, stepIndex: 3, completed: [0, 1, 2] });
  const d = readDraft(s, key, 4);
  assert.equal(d.stepIndex, 3);
  assert.deepEqual(d.completed, [0, 1, 2]);
  assert.deepEqual(d.values, SEASON);
});

test("the create's idempotency key rides with the draft, so a refresh retries the same write", () => {
  const s = memoryStorage();
  const key = draftStorageKey(draftOwner("ten_a", "usr_1"), "m1.season");
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0], key: "idem-1234abcd" });
  assert.equal(readDraft(s, key, 4).key, "idem-1234abcd");
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0] });
  assert.equal("key" in readDraft(s, key, 4), false);
});

test("writing null clears the draft", () => {
  const s = memoryStorage();
  const key = draftStorageKey("ten_a.usr_1", "m1.season");
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0] });
  writeDraft(s, key, null);
  assert.equal(readDraft(s, key, 4), null);
});

test("the key is per academy × user, and there is none without both", () => {
  assert.equal(
    draftStorageKey(draftOwner("ten_a", "usr_1"), "m1.season"),
    `${DRAFT_PREFIX}ten_a.usr_1.m1.season`,
  );
  assert.equal(
    draftStorageKey("ten_a.usr_1", "m1.window", "sea_1"),
    `${DRAFT_PREFIX}ten_a.usr_1.m1.window.sea_1`,
  );
  assert.notEqual(
    draftStorageKey(draftOwner("ten_a", "usr_1"), "m1.season"),
    draftStorageKey(draftOwner("ten_b", "usr_1"), "m1.season"),
  );
  assert.equal(draftOwner(null, "usr_1"), null);
  assert.equal(draftOwner("ten_a", undefined), null);
  assert.equal(draftStorageKey(null, "m1.season"), null);
  // No key: nothing read, nothing written.
  const s = memoryStorage();
  writeDraft(s, null, { values: SEASON, stepIndex: 0, completed: [] });
  assert.equal(s.length, 0);
  assert.equal(readDraft(s, null, 4), null);
});

test("the v1 shape (bare values) still parses, on step one", () => {
  assert.deepEqual(parseDraft(JSON.stringify(SEASON), 4), {
    version: 2,
    values: SEASON,
    stepIndex: 0,
    completed: [],
    savedAt: "",
  });
});

test("the step is clamped to the flow's steps; completed keeps other valid steps", () => {
  const raw = (stepIndex, completed) =>
    JSON.stringify({ version: 2, values: SEASON, stepIndex, completed, savedAt: "x" });
  assert.equal(parseDraft(raw(9, []), 4)?.stepIndex, 3);
  assert.equal(parseDraft(raw(-2, []), 4)?.stepIndex, 0);
  assert.equal(parseDraft(raw(1.5, []), 4)?.stepIndex, 0);
  assert.deepEqual(parseDraft(raw(2, [3, 1, 1, "0", 0, 2, 7, -1]), 4)?.completed, [0, 1, 3]);
  // Missing `completed`: every earlier step counts as passed.
  const noCompleted = JSON.stringify({ version: 2, values: SEASON, stepIndex: 2 });
  assert.deepEqual(parseDraft(noCompleted, 4)?.completed, [0, 1]);
});

test("corrupt, foreign or future drafts are ignored", () => {
  assert.equal(parseDraft(null, 4), null);
  assert.equal(parseDraft("", 4), null);
  assert.equal(parseDraft("{nope", 4), null);
  assert.equal(parseDraft("[1,2]", 4), null);
  assert.equal(parseDraft('"text"', 4), null);
  assert.equal(parseDraft(JSON.stringify({ version: 3, values: SEASON }), 4), null);
  assert.equal(parseDraft(JSON.stringify({ version: 2, values: [1] }), 4), null);
});

test("undefined fields drop out (the flow merges the draft over fresh initial values)", () => {
  const s = memoryStorage();
  const key = draftStorageKey("ten_a.usr_1", "m1.season");
  writeDraft(s, key, { values: { ...SEASON, note: undefined }, stepIndex: 0, completed: [] });
  const d = readDraft(s, key, 4);
  assert.equal("note" in d.values, false);
  assert.deepEqual({ note: "initial", ...d.values }.note, "initial");
});

test("blocked storage never throws", () => {
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  const key = draftStorageKey("ten_a.usr_1", "m1.season");
  assert.equal(readDraft(blocked, key, 4), null);
  writeDraft(blocked, key, { values: SEASON, stepIndex: 0, completed: [] });
  writeDraft(blocked, key, null);
  dropLegacyDraft(blocked, "m1.season");
  clearUserDrafts(blocked, "usr_1");
});

test("the unscoped legacy draft is dropped, not adopted", () => {
  const s = memoryStorage();
  s.setItem(legacyDraftStorageKey("m1.season"), JSON.stringify(SEASON));
  dropLegacyDraft(s, "m1.season");
  assert.equal(s.length, 0);
});

test("sign-out clears this user's drafts in every academy, and only theirs", () => {
  const s = memoryStorage();
  const draft = { values: SEASON, stepIndex: 0, completed: [] };
  writeDraft(s, draftStorageKey("ten_a.usr_1", "m1.season"), draft);
  writeDraft(s, draftStorageKey("ten_b.usr_1", "m1.branch"), draft);
  writeDraft(s, draftStorageKey("ten_a.usr_2", "m1.season"), draft);
  s.setItem("academorix.onboarding.x", "keep");
  clearUserDrafts(s, "usr_1");
  assert.deepEqual(s.keys().sort(), [
    `${DRAFT_PREFIX}ten_a.usr_2.m1.season`,
    "academorix.onboarding.x",
  ]);
});

test("a draft past the max age, or without a save time, is dropped on read (CXF-004)", () => {
  const s = memoryStorage();
  const key = draftStorageKey("ten_a.usr_1", "m1.season");
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0] }, () => new Date(0));
  assert.ok(readDraft(s, key, 4, () => DRAFT_MAX_AGE_MS));
  assert.equal(
    readDraft(s, key, 4, () => DRAFT_MAX_AGE_MS + 1),
    null,
  );
  assert.equal(s.length, 0);
  s.setItem(key, JSON.stringify(SEASON)); // v1 shape: no savedAt
  assert.equal(readDraft(s, key, 4), null);
});

test("after the session ends on this tab, an open flow cannot re-save its draft", () => {
  const s = memoryStorage();
  const key = draftStorageKey("ten_a.usr_1", "m1.season");
  blockDraftWrites(true);
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0] });
  assert.equal(s.length, 0);
  blockDraftWrites(false);
  writeDraft(s, key, { values: SEASON, stepIndex: 1, completed: [0] });
  assert.equal(s.length, 1);
});
