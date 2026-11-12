#!/usr/bin/env node
/* Backlog E18: the staff invite takes several addresses at once. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MAX_INVITE_ADDRESSES,
  parseInviteEmails,
} from "../src/components/dashboard/staff/invite-emails.ts";

describe("parseInviteEmails", () => {
  it("splits on commas, semicolons, spaces and new lines", () => {
    const r = parseInviteEmails("a@x.com, b@x.com;c@x.com\nd@x.com  e@x.com");
    assert.deepEqual(r.emails, ["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com"]);
    assert.deepEqual(r.invalid, []);
  });

  it("keeps one entry per person, ignoring case", () => {
    const r = parseInviteEmails("A@x.com\na@X.com\nb@x.com");
    assert.deepEqual(r.emails, ["A@x.com", "b@x.com"]);
  });

  it("reports what is not an address, as typed", () => {
    const r = parseInviteEmails("a@x.com, nope, b@x, c@x.co");
    assert.deepEqual(r.emails, ["a@x.com", "c@x.co"]);
    assert.deepEqual(r.invalid, ["nope", "b@x"]);
  });

  it("reads an address pasted inside angle brackets", () => {
    assert.deepEqual(parseInviteEmails("<a@x.com>").emails, ["a@x.com"]);
  });

  it("an empty box has no addresses and nothing invalid", () => {
    assert.deepEqual(parseInviteEmails("  \n "), { emails: [], invalid: [] });
  });

  it("has a sane ceiling", () => {
    assert.ok(MAX_INVITE_ADDRESSES >= 5 && MAX_INVITE_ADDRESSES <= 50);
  });
});

import {
  inviteFailure,
  inviteKey,
  isAlreadyInvited,
  safeReturnTo,
} from "../src/components/dashboard/staff/invite-emails.ts";

describe("inviteFailure", () => {
  const summary = (r) => `partial: ${r}`;
  it("returns null when nothing failed", () => {
    assert.equal(inviteFailure({ sent: 2, failed: [] }, summary), null);
  });
  it("rethrows the original error when nothing was sent", () => {
    const error = Object.assign(new Error("already"), { code: "already_exists" });
    assert.equal(inviteFailure({ sent: 0, failed: [{ email: "a@x.com", error }] }, summary), error);
  });
  it("wraps a partial failure as a precondition error with the flags", () => {
    const error = Object.assign(new Error("limit"), { planLimit: { kind: "staff" } });
    const out = inviteFailure({ sent: 1, failed: [{ email: "a@x.com", error }] }, summary);
    assert.equal(out.message, "partial: limit");
    assert.equal(out.code, "failed_precondition");
    assert.deepEqual(out.planLimit, { kind: "staff" });
  });
});

describe("inviteKey", () => {
  it("is stable per address, ignoring case and position", () => {
    assert.equal(inviteKey("k", "A@x.com"), inviteKey("k", "a@x.com"));
    assert.notEqual(inviteKey("k", "a@x.com"), inviteKey("k", "b@x.com"));
  });
});

describe("isAlreadyInvited (S10)", () => {
  const dup = Object.assign(new Error("There is already an open invite for that email"), {
    code: "failed_precondition",
    encoreCode: "already_exists",
  });
  it("knows Encore's already_exists, and the server's own sentence", () => {
    assert.equal(isAlreadyInvited(dup), true);
    assert.equal(
      isAlreadyInvited({
        code: "failed_precondition",
        message: "There is already an open invite for that email",
      }),
      true,
    );
  });
  it("does not take other refusals for it", () => {
    assert.equal(isAlreadyInvited({ code: "failed_precondition", message: "plan limit" }), false);
    assert.equal(isAlreadyInvited(new Error("x")), false);
    assert.equal(isAlreadyInvited(null), false);
  });
  it("words one plain sentence when every address already has an invite", () => {
    const out = inviteFailure(
      {
        sent: 1,
        failed: [
          { email: "a@x.com", error: dup },
          { email: "b@x.com", error: dup },
        ],
      },
      (r) => `partial: ${r}`,
      (list) => `waiting: ${list.join(", ")}`,
    );
    assert.equal(out.message, "waiting: a@x.com, b@x.com");
    assert.equal(out.code, "failed_precondition");
  });
  it("keeps the partial summary when a failure is something else", () => {
    const other = new Error("limit");
    const out = inviteFailure(
      {
        sent: 1,
        failed: [
          { email: "a@x.com", error: dup },
          { email: "b@x.com", error: other },
        ],
      },
      (r) => `partial: ${r}`,
      () => "waiting",
    );
    assert.match(out.message, /^partial:/);
  });
});

describe("safeReturnTo (S10)", () => {
  it("follows a path inside the console only", () => {
    assert.equal(safeReturnTo({ returnTo: "/settings/payments" }), "/settings/payments");
    assert.equal(safeReturnTo({ returnTo: "https://evil.example" }), undefined);
    assert.equal(safeReturnTo({ returnTo: "//evil.example" }), undefined);
    assert.equal(safeReturnTo({ returnTo: "/\\evil.example" }), undefined);
    assert.equal(safeReturnTo(null), undefined);
    assert.equal(safeReturnTo({}), undefined);
  });
});
