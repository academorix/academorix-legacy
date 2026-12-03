import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canReleaseOfferPlace,
  canRevoke,
  consoleOrigin,
  inviteProblem,
  issueInput,
  NOTE_MAX,
  signUpLink,
  visibleInvites,
} from "../invites.function.ts";

const form = { email: "founder@example.com", note: "", ttlDays: 14, language: "en" as const };

test("the founder's email is required and must look like an address", () => {
  assert.equal(inviteProblem({ ...form, email: "" }), "email");
  assert.equal(inviteProblem({ ...form, email: "   " }), "email");
  assert.equal(inviteProblem({ ...form, email: "founder@example" }), "email");
  assert.equal(inviteProblem({ ...form, email: "two words@example.com" }), "email");
  assert.equal(inviteProblem({ ...form, email: "  founder@example.com " }), null);
});

test("a note is optional and at most 200 characters after trimming", () => {
  assert.equal(inviteProblem({ ...form, note: "x".repeat(NOTE_MAX) }), null);
  assert.equal(inviteProblem({ ...form, note: ` ${"x".repeat(NOTE_MAX)} ` }), null);
  assert.equal(inviteProblem({ ...form, note: "x".repeat(NOTE_MAX + 1) }), "note");
});

test("the request is trimmed and carries no empty note", () => {
  assert.deepEqual(
    issueInput({ ...form, email: " founder@example.com ", note: "  ", ttlDays: 30 }),
    {
      email: "founder@example.com",
      ttlDays: 30,
      language: "en",
    },
  );
  assert.deepEqual(issueInput({ ...form, note: " First academy " }), {
    email: "founder@example.com",
    note: "First academy",
    ttlDays: 14,
    language: "en",
  });
  assert.equal(issueInput({ ...form, language: "ru" }).language, "ru");
});

test("the list filter keeps one status, or everything", () => {
  const invites = [
    { id: "a", status: "open" },
    { id: "b", status: "redeemed" },
    { id: "c", status: "open" },
    { id: "d", status: "expired" },
  ];
  assert.equal(visibleInvites(invites, "all").length, 4);
  assert.deepEqual(
    visibleInvites(invites, "open").map((i) => i.id),
    ["a", "c"],
  );
  assert.deepEqual(visibleInvites(invites, "revoked"), []);
});

test("the expiring filter keeps open invites that lapse within a week", () => {
  const now = Date.parse("2026-11-11T00:00:00Z");
  const invites = [
    { id: "soon", status: "open", expiresAt: "2026-11-15T00:00:00Z" },
    { id: "later", status: "open", expiresAt: "2026-12-30T00:00:00Z" },
    { id: "lapsed", status: "open", expiresAt: "2026-11-01T00:00:00Z" },
    { id: "used", status: "redeemed", expiresAt: "2026-11-15T00:00:00Z" },
  ];
  assert.deepEqual(
    visibleInvites(invites, "expiring", now).map((i) => i.id),
    ["soon"],
  );
});

test("only an open invite can be revoked", () => {
  assert.equal(canRevoke({ status: "open" }), true);
  for (const status of ["redeemed", "revoked", "expired"])
    assert.equal(canRevoke({ status }), false);
});

test("the sign-up link is the console of the same environment, at the academy step", () => {
  assert.equal(
    signUpLink("ops.academorix.com"),
    "https://console.academorix.com/sign-up?step=academy",
  );
  assert.equal(
    signUpLink("staging.ops.academorix.com"),
    "https://staging.console.academorix.com/sign-up?step=academy",
  );
  assert.equal(
    signUpLink("ops.academorix.online"),
    "https://console.academorix.online/sign-up?step=academy",
  );
  assert.equal(
    signUpLink("academorix-operator-dev.academorix.workers.dev"),
    "https://academorix-console-dev.academorix.workers.dev/sign-up?step=academy",
  );
  assert.equal(signUpLink("localhost"), "http://localhost:3200/sign-up?step=academy");
  assert.equal(consoleOrigin("OPS.academorix.com"), "https://console.academorix.com");
});

test("an unknown ops host gets no link, and a link never carries a code", () => {
  assert.equal(signUpLink("ops.example.com"), null);
  assert.equal(signUpLink("constructor"), null);
  for (const host of ["ops.academorix.com", "staging.ops.academorix.com", "localhost"])
    assert.equal(new URL(signUpLink(host)!).search, "?step=academy");
});

test("issueInput carries a founding offer only when one is chosen (L13)", () => {
  assert.equal("offer" in issueInput(form), false);
  assert.equal("offer" in issueInput({ ...form, offer: "" }), false);
  assert.equal(issueInput({ ...form, offer: "founding_2026" }).offer, "founding_2026");
});

test("only a redeemed invite that carried an offer can free a founding place", () => {
  assert.equal(canReleaseOfferPlace({ status: "redeemed", offer: "founding-100" }), true);
  assert.equal(canReleaseOfferPlace({ status: "redeemed", offer: null }), false);
  assert.equal(canReleaseOfferPlace({ status: "open", offer: "founding-100" }), false);
  assert.equal(canReleaseOfferPlace({ status: "revoked", offer: "founding-100" }), false);
});
