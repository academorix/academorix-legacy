import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import type { HandshakeSeed } from "@academorix/oversight-api";
import { handshakeCodeMatches, handshakeCodeOf } from "@academorix/oversight-api/demo-proofs";

import {
  closePartOf,
  codeFaceOf,
  enteredCode,
  factKey,
  groupCode,
  handshakeFactsOf,
  heldSeedOf,
  lookupFailureOf,
  offerOf,
  publicFailureOf,
  publicLinkOf,
  REFUSAL_REASONS,
  representativeOf,
  representativeProblemsOf,
  seedExpired,
  shouldPoll,
  SKIP_REASONS,
  stageOf,
  tokenOfHash,
  type HeldSeed,
  type HandshakeState,
} from "../handshake.function.ts";

const T0 = Date.parse("2026-11-17T10:00:00.000Z");

const seed = (extra: Partial<HandshakeSeed> = {}): HandshakeSeed => ({
  handshakeId: "hsk_1",
  phase: "start",
  seed: "hs_abc123",
  rotateSeconds: 30,
  expiresAt: new Date(T0 + 60 * 60_000).toISOString(),
  publicToken: "pt_demo12345",
  ...extra,
});
const held = (extra: Partial<HeldSeed> = {}): HeldSeed => ({ ...heldSeedOf(seed())!, ...extra });

/* ------------------------------------------------------------------------------------ who is offered the code */

const visit = (extra: object = {}) =>
  ({
    canAnswer: true,
    state: "not_started",
    visitKind: "routine",
    handshake: { start: "not_started", close: "not_started" },
    ...extra,
  }) as never;

test("the start code is offered before the visit and the close code while it is open, to its own inspector only", () => {
  assert.deepEqual(offerOf(visit(), "start"), { kind: "offer", state: "not_started" });
  assert.deepEqual(offerOf(visit(), "close"), { kind: "none" });
  assert.deepEqual(offerOf(visit({ state: "in_progress" }), "close"), {
    kind: "offer",
    state: "not_started",
  });
  assert.deepEqual(offerOf(visit({ state: "in_progress" }), "start"), { kind: "none" });
  assert.deepEqual(offerOf(visit({ state: "closed" }), "close"), { kind: "none" });
  assert.deepEqual(offerOf(visit({ canAnswer: false }), "start"), { kind: "none" });
});

test("a mystery visit has no handshake at all", () => {
  assert.deepEqual(offerOf(visit({ visitKind: "mystery" }), "start"), { kind: "none" });
  assert.deepEqual(offerOf(visit({ visitKind: "mystery", state: "in_progress" }), "close"), {
    kind: "none",
  });
});

test("an earlier refusal or skip is offered again, with its state", () => {
  assert.deepEqual(
    offerOf(visit({ handshake: { start: "refused", close: "not_started" } }), "start"),
    { kind: "offer", state: "refused" },
  );
  assert.deepEqual(
    offerOf(visit({ handshake: { start: "skipped", close: "not_started" } }), "start"),
    { kind: "offer", state: "skipped" },
  );
  // A visit read with no handshake summary (an older answer) is simply not started.
  assert.deepEqual(offerOf(visit({ handshake: undefined }), "start"), {
    kind: "offer",
    state: "not_started",
  });
});

/* ------------------------------------------------------------------------------------ the changing code */

test("the phone works out the six digits the server derives, from the seed alone", () => {
  const h = held();
  for (const at of [T0, T0 + 7_000, T0 + 29_999, T0 + 30_000, T0 + 95_000]) {
    const face = codeFaceOf(h, at)!;
    assert.equal(face.code, handshakeCodeOf(h.seed, at, 30));
    assert.match(face.code, /^\d{6}$/);
    // What the academy reads is accepted by the server's own check.
    assert.ok(handshakeCodeMatches(h.seed, face.code, at));
  }
});

test("the digits change with the window, and the clock text counts down to the change", () => {
  const h = held();
  const windowStart = Math.floor(T0 / 30_000) * 30_000;
  const early = codeFaceOf(h, windowStart + 1_000)!;
  const late = codeFaceOf(h, windowStart + 29_000)!;
  const next = codeFaceOf(h, windowStart + 30_000)!;
  assert.equal(early.code, late.code);
  assert.equal(early.window, late.window);
  assert.equal(next.window, early.window + 1);
  assert.equal(early.secondsLeft, 29);
  assert.equal(late.secondsLeft, 1);
  assert.equal(next.secondsLeft, 30);
  assert.ok(early.fractionLeft > late.fractionLeft);
  assert.ok(late.fractionLeft > 0 && next.fractionLeft <= 1);
});

test("a code is shown as two groups of three, and a seed that ran out shows no code", () => {
  assert.equal(groupCode("482913"), "482 913");
  assert.equal(groupCode("000123"), "000 123");
  const h = held();
  assert.equal(seedExpired(h, T0), false);
  assert.equal(seedExpired(h, h.expiresAtMs), true);
  assert.equal(codeFaceOf(h, h.expiresAtMs), null);
  assert.ok(codeFaceOf(h, h.expiresAtMs - 1));
});

test("the seed is read into numbers, a phase the phone does not show is refused, and a bad rotation falls back to thirty", () => {
  const h = heldSeedOf(seed())!;
  assert.equal(h.rotateSeconds, 30);
  assert.equal(h.expiresAtMs, T0 + 60 * 60_000);
  assert.equal(heldSeedOf(seed({ phase: "reveal" })), null);
  assert.equal(heldSeedOf(seed({ rotateSeconds: 0 }))!.rotateSeconds, 30);
});

/* ------------------------------------------------------------------------------------ the inspector's stage */

const stage = (over: Partial<Parameters<typeof stageOf>[0]> = {}): ReturnType<typeof stageOf> =>
  stageOf({
    held: held(),
    nowMs: T0,
    begin: "idle",
    baseline: "not_started",
    current: "not_started",
    skippedHere: false,
    ...over,
  });

test("the stage follows the seed, the connection and the academy's answer", () => {
  assert.equal(stage(), "showing");
  assert.equal(stage({ held: null, begin: "pending" }), "starting");
  assert.equal(stage({ held: null, begin: "idle" }), "starting");
  assert.equal(stage({ held: null, begin: "offline" }), "no_connection");
  assert.equal(stage({ held: null, begin: "refused" }), "failed");
  assert.equal(stage({ held: null, begin: "failed" }), "failed");
  assert.equal(stage({ nowMs: held().expiresAtMs + 1 }), "expired");
  assert.equal(stage({ current: "confirmed" }), "confirmed");
  assert.equal(stage({ current: "refused" }), "refused");
  assert.equal(stage({ current: "skipped" }), "skipped");
  assert.equal(stage({ skippedHere: true }), "skipped");
});

test("an answer that was already on the visit is not the answer of this code", () => {
  // An earlier refusal is the baseline: the new code is still showing, waiting.
  assert.equal(stage({ baseline: "refused", current: "refused" }), "showing");
  assert.equal(stage({ baseline: "skipped", current: "skipped" }), "showing");
  // A yes where there was a no is this code's answer.
  assert.equal(stage({ baseline: "refused", current: "confirmed" }), "confirmed");
  // A confirmed visit stays confirmed whatever the seed does.
  assert.equal(stage({ held: null, begin: "failed", current: "confirmed" }), "confirmed");
});

test("the screen asks the visit again only while the code is on show", () => {
  const every = [
    "starting",
    "no_connection",
    "failed",
    "showing",
    "expired",
    "confirmed",
    "refused",
    "skipped",
  ] as const;
  assert.deepEqual(
    every.filter((s) => shouldPoll(s)),
    ["showing"],
  );
});

/* ------------------------------------------------------------------------------------ the public address */

test("the public address carries the token in the fragment, which no server sees", () => {
  assert.equal(
    publicLinkOf("https://oversight.example", "pt_abc12345"),
    "https://oversight.example/confirm-visit#pt_abc12345",
  );
  assert.equal(
    publicLinkOf("https://oversight.example/", "pt_abc12345"),
    "https://oversight.example/confirm-visit#pt_abc12345",
  );
  assert.ok(!publicLinkOf("https://x.example", "pt_abc12345").includes("?"));
});

test("a token is read from the fragment, with or without t=, and nothing odd is taken for one", () => {
  assert.equal(tokenOfHash("#pt_abc12345"), "pt_abc12345");
  assert.equal(tokenOfHash("#t=pt_abc12345"), "pt_abc12345");
  assert.equal(tokenOfHash("pt_abc12345"), "pt_abc12345");
  assert.equal(tokenOfHash(""), null);
  assert.equal(tokenOfHash("#"), null);
  assert.equal(tokenOfHash("#short"), null);
  assert.equal(tokenOfHash("#pt_abc<script>12345"), null);
  assert.equal(tokenOfHash(`#${"a".repeat(129)}`), null);
});

/* ------------------------------------------------------------------------------ who stands for the academy */

test("a representative is a role and a name of one to sixty characters, naming no person", () => {
  assert.deepEqual(representativeProblemsOf({ role: "manager", name: "Layla Hassan" }), []);
  assert.deepEqual(representativeProblemsOf({ role: null, name: "Layla" }), ["role"]);
  assert.deepEqual(representativeProblemsOf({ role: "nobody", name: "Layla" }), ["role"]);
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "   " }), ["name"]);
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "x".repeat(61) }), ["long"]);
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "x".repeat(60) }), []);
  // The contract's rule for free text: a reference to a child, an email address, an identifying number.
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "ATH-2291" }), ["person"]);
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "a@b.example" }), ["person"]);
  assert.deepEqual(representativeProblemsOf({ role: "owner", name: "0501234567" }), ["person"]);
  assert.deepEqual(representativeProblemsOf({ role: null, name: "" }), ["role", "name"]);
});

test("a whole representative is trimmed, an unfinished one is nothing", () => {
  assert.deepEqual(representativeOf({ role: "reception", name: "  Omar Saleh " }), {
    role: "reception",
    displayName: "Omar Saleh",
  });
  assert.equal(representativeOf({ role: "reception", name: "" }), null);
  assert.equal(representativeOf({ role: null, name: "Omar" }), null);
});

/* ------------------------------------------------------------------------------ the receipt at the close */

test("received on the academy's own screen needs nothing more and is not flagged", () => {
  const r = closePartOf({ choice: "received", signedOn: "academy_screen", role: null, name: "" });
  assert.deepEqual(r, { ok: true, part: { receipt: "received", signature: "signed" } });
});

test("received on the inspector's phone needs who held it and is flagged hand_phone", () => {
  const bad = closePartOf({ choice: "received", signedOn: "this_phone", role: null, name: "" });
  assert.deepEqual(bad, { ok: false, problems: ["role", "name"] });
  const person = closePartOf({
    choice: "received",
    signedOn: "this_phone",
    role: "owner",
    name: "ATH-2291",
  });
  assert.deepEqual(person, { ok: false, problems: ["person"] });
  const good = closePartOf({
    choice: "received",
    signedOn: "this_phone",
    role: "manager",
    name: " Layla Hassan ",
  });
  assert.deepEqual(good, {
    ok: true,
    part: {
      receipt: "received",
      signature: "signed",
      representative: { role: "manager", displayName: "Layla Hassan" },
      handPhone: true,
    },
  });
});

test("declining or refusing to sign is recorded as it is, never flagged, and never stops the close", () => {
  for (const signedOn of ["academy_screen", "this_phone"] as const) {
    assert.deepEqual(closePartOf({ choice: "declined", signedOn, role: null, name: "" }), {
      ok: true,
      part: { receipt: "declined", signature: "declined" },
    });
    assert.deepEqual(closePartOf({ choice: "refused", signedOn, role: null, name: "" }), {
      ok: true,
      part: { receipt: "refused", signature: "declined" },
    });
  }
});

/* ------------------------------------------------------------------------------ facts on the visit page */

test("the handshake is two facts, start first, in neutral states", () => {
  assert.deepEqual(handshakeFactsOf(undefined), []);
  const facts = handshakeFactsOf({ start: "confirmed", close: "refused" });
  assert.deepEqual(facts, [
    { phase: "start", state: "confirmed" },
    { phase: "close", state: "refused" },
  ]);
  const states: HandshakeState[] = ["not_started", "confirmed", "refused", "skipped"];
  for (const phase of ["start", "close"] as const)
    for (const state of states)
      assert.equal(factKey({ phase, state }), `oversight.handshake.fact.${phase}.${state}`);
});

/* ------------------------------------------------------------------------------ what a refusal means */

const apiError = (code: string, extra: object = {}) => ({ code, ...extra });

test("the academy's lookup answers one thing for a code that does not work, and its lock apart", () => {
  assert.equal(lookupFailureOf(apiError("not_found")), "not_found");
  assert.equal(
    lookupFailureOf(apiError("resource_exhausted", { reason: "too_many_attempts" })),
    "locked",
  );
  assert.equal(lookupFailureOf(apiError("unavailable", { kind: "network" })), "offline");
  assert.equal(lookupFailureOf(apiError("permission_denied")), "not_available");
  assert.equal(lookupFailureOf(apiError("internal")), "other");
  assert.equal(lookupFailureOf(null), "other");
});

test("the public page cannot tell a code that ran out from a used one, and says so", () => {
  assert.equal(
    publicFailureOf(apiError("permission_denied", { reason: "code_invalid" })),
    "wrong_code",
  );
  assert.equal(
    publicFailureOf(apiError("resource_exhausted", { reason: "too_many_attempts" })),
    "locked",
  );
  assert.equal(publicFailureOf(apiError("resource_exhausted")), "limited");
  assert.equal(publicFailureOf(apiError("unavailable", { kind: "network" })), "offline");
  assert.equal(
    publicFailureOf(apiError("invalid_argument", { reason: "person_in_text" })),
    "person",
  );
  assert.equal(publicFailureOf(apiError("invalid_argument")), "fields");
  assert.equal(publicFailureOf(apiError("internal")), "other");
});

test("a typed code is six Latin digits whatever script it was typed in", () => {
  assert.equal(enteredCode("482 913"), "482913");
  assert.equal(enteredCode("482-913"), "482913");
  assert.equal(enteredCode("٤٨٢٩١٣"), "482913");
  assert.equal(enteredCode("48291"), null);
  assert.equal(enteredCode("4829133"), null);
  assert.equal(enteredCode("48291a"), null);
});

test("the reasons are the contract's lists", () => {
  assert.deepEqual(
    [...SKIP_REASONS],
    ["academy_off_system", "no_one_to_scan", "camera_failed", "other"],
  );
  assert.deepEqual(
    [...REFUSAL_REASONS],
    ["not_expected", "cannot_verify", "no_one_available", "other"],
  );
});
