import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import { PRESENCE_CASES } from "@academorix/oversight-api";

import {
  challengePicker,
  distanceParts,
  FORM_WAYS,
  localPlaceCheck,
  noteProblemOf,
  packChallengesLeft,
  pickPackChallenge,
  placeStatusOf,
  reasonProblemOf,
  sixDigits,
  startActionOf,
  stampSignalsOf,
  WAY_ORDER,
  WAYS,
  wayAvailability,
  type HeldChallenge,
  type WaitingItem,
} from "../presence.function.ts";

const place = {
  at: [55.3, 25.2] as [number, number],
  // About 200 m on each side of the point.
  outline: [
    [55.298, 25.198],
    [55.302, 25.198],
    [55.302, 25.202],
    [55.298, 25.202],
  ] as [number, number][],
  marginM: 150,
};

test("a distance is said for people: at the place, metres to ten, kilometres to a tenth", () => {
  assert.deepEqual(distanceParts(0), { kind: "here" });
  assert.deepEqual(distanceParts(-4), { kind: "here" });
  assert.deepEqual(distanceParts(Number.NaN), { kind: "here" });
  assert.deepEqual(distanceParts(3), { kind: "metres", n: 10 });
  assert.deepEqual(distanceParts(347), { kind: "metres", n: 350 });
  assert.deepEqual(distanceParts(999), { kind: "metres", n: 1000 });
  assert.deepEqual(distanceParts(2430), { kind: "km", n: 2.4 });
});

test("the phone checks the outline of its pack the way the server does: inside plus the margin, near, or off site", () => {
  assert.equal(localPlaceCheck(place, { at: [55.3, 25.2], accuracyM: 5 }).state, "at_place");
  // Just outside the outline but inside the margin.
  assert.equal(localPlaceCheck(place, { at: [55.3032, 25.2], accuracyM: 5 }).state, "at_place");
  const near = localPlaceCheck(place, { at: [55.305, 25.2], accuracyM: 5 });
  assert.equal(near.state, "near");
  assert.ok(near.distanceM > 150 && near.distanceM <= 450);
  const far = localPlaceCheck(place, { at: [55.4, 25.3], accuracyM: 5 });
  assert.equal(far.state, "off_site");
  assert.equal(far.marginM, 150);
});

test("a place with no outline (a session, an appointment) is the point itself", () => {
  const point = { at: place.at, outline: [], marginM: 100 };
  assert.equal(localPlaceCheck(point, { at: place.at, accuracyM: 5 }).state, "at_place");
  assert.equal(localPlaceCheck(point, { at: [55.4, 25.3], accuracyM: 5 }).state, "off_site");
});

test("where the phone stands: unknown until read, no signal when it gave none, else the server's check before the phone's own", () => {
  const read = { kind: "place" as const, place: { at: [0, 0] as [number, number], accuracyM: 5 } };
  assert.equal(placeStatusOf({ reading: null, check: null, local: null }), "unknown");
  assert.equal(
    placeStatusOf({ reading: { kind: "declined", reason: "no_signal" }, check: null, local: null }),
    "no_signal",
  );
  assert.equal(
    placeStatusOf({ reading: read, check: { state: "off_site" }, local: { state: "at_place" } }),
    "off_site",
  );
  assert.equal(placeStatusOf({ reading: read, check: null, local: { state: "near" } }), "near");
  assert.equal(placeStatusOf({ reading: read, check: null, local: null }), "unknown");
});

test("the Start does what the lock says: plain when it is off, bind, check, stamp online, stamp kept offline, or locked with a reason", () => {
  const base = {
    lock: "on" as const,
    online: true,
    deviceBound: true,
    status: "at_place" as const,
    hasPackChallenge: true,
  };
  assert.deepEqual(startActionOf({ ...base, lock: "off", status: "off_site" }), { kind: "start" });
  assert.deepEqual(startActionOf({ ...base, deviceBound: false }), { kind: "bind" });
  assert.deepEqual(startActionOf({ ...base, status: "unknown" }), { kind: "check" });
  assert.deepEqual(startActionOf({ ...base, status: "no_signal" }), {
    kind: "locked",
    why: "no_signal",
  });
  assert.deepEqual(startActionOf({ ...base, status: "off_site" }), {
    kind: "locked",
    why: "off_site",
  });
  assert.deepEqual(startActionOf({ ...base, status: "near" }), { kind: "locked", why: "near" });
  assert.deepEqual(startActionOf(base), { kind: "stamp_live" });
  assert.deepEqual(startActionOf({ ...base, online: false }), { kind: "stamp_queued" });
  assert.deepEqual(startActionOf({ ...base, online: false, hasPackChallenge: false }), {
    kind: "locked",
    why: "offline_no_challenge",
  });
});

const challenges = [
  { challengeId: "c1", challenge: "x1", purpose: "start", expiresAt: "2026-11-17T20:00:00Z" },
  { challengeId: "c2", challenge: "x2", purpose: "start", expiresAt: "2026-11-17T20:00:00Z" },
  { challengeId: "c3", challenge: "x3", purpose: "start", expiresAt: "2026-11-17T08:00:10Z" },
  { challengeId: "e1", challenge: "y1", purpose: "evidence", expiresAt: "2026-11-17T20:00:00Z" },
  { challengeId: "k1", challenge: "z1", purpose: "close", expiresAt: "2026-11-17T20:00:00Z" },
] as const;
const now = Date.parse("2026-11-17T08:00:00Z");
const stampItem = (challengeId: string): WaitingItem => ({
  payload: {
    kind: "stamp",
    stampKind: "start",
    challengeId,
    challenge: "x",
    deviceId: "dev_1",
  },
});

test("a stamp with no signal takes a pre-issued challenge of its own purpose that is unused and not about to run out", () => {
  assert.equal(pickPackChallenge(challenges, "start", [], now)?.challengeId, "c1");
  assert.equal(pickPackChallenge(challenges, "start", [stampItem("c1")], now)?.challengeId, "c2");
  assert.equal(
    pickPackChallenge(challenges, "start", [stampItem("c1"), stampItem("c2")], now),
    null,
  );
  // c3 has ten seconds left: not taken.
  assert.equal(packChallengesLeft(challenges, [], now), 2);
  // An evidence or a close stamp takes one of its own purpose, never a start's; with its own used, none is left.
  assert.equal(pickPackChallenge(challenges, "evidence", [], now)?.challengeId, "e1");
  assert.equal(pickPackChallenge(challenges, "close", [], now)?.challengeId, "k1");
  assert.equal(pickPackChallenge(challenges, "evidence", [stampItem("e1")], now), null);
  assert.equal(packChallengesLeft(challenges, [], now, "evidence"), 1);
  assert.equal(packChallengesLeft(challenges, [stampItem("k1")], now, "close"), 0);
  // A pack saved before the batch per purpose: its challenges are a start's.
  const older: HeldChallenge[] = [
    { challengeId: "o1", challenge: "w1", expiresAt: "2026-11-17T20:00:00Z" },
  ];
  assert.equal(pickPackChallenge(older, "start", [], now)?.challengeId, "o1");
  assert.equal(pickPackChallenge(older, "evidence", [], now), null);
  assert.equal(pickPackChallenge(null, "start", [], now), null);
  assert.equal(packChallengesLeft(undefined, [], now), 0);
});

test("two stamps kept quickly with no signal never take the same challenge, though the items are a render's", () => {
  const evidence = [
    { challengeId: "e1", challenge: "y1", purpose: "evidence", expiresAt: "2026-11-17T20:00:00Z" },
    { challengeId: "e2", challenge: "y2", purpose: "evidence", expiresAt: "2026-11-17T20:00:00Z" },
  ] as const;
  const take = challengePicker();
  // Both presses see the same (empty) items: nothing was queued between them.
  assert.equal(take(evidence, "evidence", [], now)?.challengeId, "e1");
  assert.equal(take(evidence, "evidence", [], now)?.challengeId, "e2");
  assert.equal(take(evidence, "evidence", [], now), null);
  // A challenge already on a waiting stamp is not handed out either.
  assert.equal(challengePicker()(evidence, "evidence", [stampItem("e1")], now)?.challengeId, "e2");
  // The plain pick leaves out what it is told was handed out.
  assert.equal(
    pickPackChallenge(evidence, "evidence", [], now, new Set(["e1"]))?.challengeId,
    "e2",
  );
});

test("a browser says it has no attestation, and that a stamp was made with no signal when it was", () => {
  assert.deepEqual(stampSignalsOf({ offline: false }), { attestation: "unavailable" });
  assert.deepEqual(stampSignalsOf({ offline: true }), {
    attestation: "unavailable",
    offline: true,
  });
});

test("every one of the sixteen ways has an entry, in the document's order, and the forms are the ones the board names", () => {
  assert.equal(WAY_ORDER.length, 16);
  assert.deepEqual([...WAY_ORDER], [...PRESENCE_CASES]);
  for (const c of PRESENCE_CASES) assert.ok(WAYS[c], c);
  assert.equal(WAYS.weak_signal.form, "code");
  assert.equal(WAYS.not_at_this_address.form, "propose_place");
  assert.equal(WAYS.nobody_there.form, "attempt");
  assert.equal(WAYS.appears_permanently_closed.form, "closed");
  assert.equal(WAYS.entry_refused.form, "refused");
  assert.equal(WAYS.not_safe.form, "help");
  assert.equal(WAYS.cannot_make_it.form, "cannot_make");
  assert.equal(WAYS.conflict_of_interest.form, "conflict");
  assert.equal(WAYS.anything_else.form, "approval");
  assert.equal(FORM_WAYS.length, 10);
});

test("the safety prompt comes before the ways that leave the visit", () => {
  const safety = PRESENCE_CASES.filter((c) => WAYS[c].safety);
  assert.deepEqual(safety.sort(), ["cannot_make_it", "not_safe"]);
});

test("a way is open before the start, while the visit is open, or whenever; an explanation is always open", () => {
  const open = (state: "not_started" | "in_progress" | "closed", reassigned = false) => ({
    state,
    reassigned,
  });
  assert.deepEqual(wayAvailability("weak_signal", open("not_started")), { available: true });
  assert.deepEqual(wayAvailability("weak_signal", open("in_progress")), {
    available: false,
    why: "started",
  });
  assert.deepEqual(wayAvailability("entry_refused", open("in_progress")), { available: true });
  assert.deepEqual(wayAvailability("entry_refused", open("closed")), {
    available: false,
    why: "closed",
  });
  assert.deepEqual(wayAvailability("cannot_make_it", open("not_started", true)), {
    available: false,
    why: "reassigned",
  });
  for (const c of PRESENCE_CASES)
    if (WAYS[c].form === "none")
      assert.deepEqual(wayAvailability(c, open("closed", true)), { available: true });
});

test("a reason is ten to five hundred characters and names no person; a note is optional", () => {
  assert.equal(reasonProblemOf("short"), "short");
  assert.equal(reasonProblemOf("a".repeat(501)), "long");
  assert.equal(reasonProblemOf("The signal is weak and the place is hard to reach."), null);
  assert.equal(reasonProblemOf("Ask me at ahmed@example.com about it now"), "person");
  assert.equal(noteProblemOf(""), null);
  assert.equal(noteProblemOf("   "), null);
  assert.equal(noteProblemOf("a".repeat(301)), "long");
  assert.equal(noteProblemOf("The gate was chained."), null);
});

test("a code is six digits, Latin whatever script they were typed in, with or without spaces", () => {
  assert.equal(sixDigits("123 456"), "123456");
  assert.equal(sixDigits("123-456"), "123456");
  assert.equal(sixDigits("١٢٣٤٥٦"), "123456");
  assert.equal(sixDigits("12345"), null);
  assert.equal(sixDigits("1234567"), null);
  assert.equal(sixDigits("12a456"), null);
});
