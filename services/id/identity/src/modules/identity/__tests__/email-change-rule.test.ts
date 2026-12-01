import { describe, expect, it } from "vitest";

import {
  CHANGE_EMAIL_PATHS,
  changeCodeHash,
  cleanNewEmail,
  codeExpiry,
  confirmVerdict,
  domainOf,
  EMAIL_CHANGE_CODE_MINUTES,
  EMAIL_CHANGE_TRIES,
  EMAIL_PROPOSAL_DAYS,
  EMAIL_UNDO_DAYS,
  newChangeCode,
  newUndoToken,
  proposeCallerVerdict,
  proposeTargetVerdict,
  sameHash,
  stillHeld,
  UNDO_TOKEN,
  undoTokenHash,
  undoUntil,
  undoVerdict,
  type PendingChange,
} from "../actions/email-change-rule";

/*
 * ACA-2771: the pure rules of change email (run on the box). The endpoints' own tests are
 * email-change.test.ts (Encore, written).
 */

const KEY = "test-key";
const hashOf = (id: string, code: string) => changeCodeHash(KEY, id, code);
const NOW = Date.parse("2026-11-29T10:00:00Z");

const pending = (over: Partial<PendingChange> = {}): PendingChange => ({
  id: "chg-1",
  taken: false,
  codeHash: hashOf("chg-1", "123456"),
  attempts: 0,
  codeExpiresAt: new Date(NOW + 60_000),
  ...over,
});

describe("addresses", () => {
  it("normalises a typed address and refuses what is not one", () => {
    expect(cleanNewEmail("  Reem@Example.TEST ")).toBe("reem@example.test");
    expect(cleanNewEmail("no-at-sign")).toBeNull();
    expect(cleanNewEmail("a@b")).toBeNull();
    expect(cleanNewEmail("two words@example.test")).toBeNull();
    expect(cleanNewEmail(42)).toBeNull();
    expect(cleanNewEmail(`${"a".repeat(250)}@example.test`)).toBeNull();
  });

  it("reads the domain of an address", () => {
    expect(domainOf("reem@club.example.test")).toBe("club.example.test");
    expect(domainOf("nothing")).toBe("");
  });

  it("switches Better Auth's own change-email route off", () => {
    expect(CHANGE_EMAIL_PATHS).toEqual(["/change-email"]);
  });
});

describe("codes", () => {
  it("makes six-digit codes", () => {
    for (let i = 0; i < 50; i++) expect(newChangeCode()).toMatch(/^\d{6}$/);
  });

  it("keeps a code only as an HMAC with the change in it", () => {
    expect(hashOf("chg-1", "123456")).not.toBe(hashOf("chg-2", "123456"));
    expect(hashOf("chg-1", "123456")).not.toContain("123456");
    expect(changeCodeHash("other-key", "chg-1", "123456")).not.toBe(hashOf("chg-1", "123456"));
    expect(sameHash(hashOf("chg-1", "1"), hashOf("chg-1", "1"))).toBe(true);
    expect(sameHash(hashOf("chg-1", "1"), hashOf("chg-1", "2"))).toBe(false);
    expect(sameHash("ab", "abc")).toBe(false);
  });

  it("a person's own code lasts fifteen minutes, a proposal seven days", () => {
    expect(codeExpiry("self", NOW).getTime() - NOW).toBe(EMAIL_CHANGE_CODE_MINUTES * 60_000);
    expect(codeExpiry("proposal", NOW).getTime() - NOW).toBe(EMAIL_PROPOSAL_DAYS * 86_400_000);
  });
});

describe("the confirm", () => {
  it("confirms the right code inside its time, once", () => {
    expect(confirmVerdict(pending(), "123456", hashOf, NOW)).toEqual({ kind: "confirm" });
  });

  it("counts a wrong code, and the fifth wrong one spends the change", () => {
    expect(confirmVerdict(pending(), "000000", hashOf, NOW)).toEqual({
      kind: "wrong",
      attempts: 1,
      spent: false,
    });
    expect(
      confirmVerdict(pending({ attempts: EMAIL_CHANGE_TRIES - 1 }), "000000", hashOf, NOW),
    ).toEqual({ kind: "wrong", attempts: EMAIL_CHANGE_TRIES, spent: true });
  });

  it("never confirms once the tries are spent, even with the right code", () => {
    expect(
      confirmVerdict(pending({ attempts: EMAIL_CHANGE_TRIES }), "123456", hashOf, NOW).kind,
    ).toBe("wrong");
  });

  it("a taken address is wrong for every code (no code was mailed; nothing confirms it)", () => {
    const row = pending({ taken: true, codeHash: null });
    for (const code of ["123456", "000000", "999999"])
      expect(confirmVerdict(row, code, hashOf, NOW).kind).toBe("wrong");
  });

  it("an expired change and no change answer as such; junk is a wrong code", () => {
    expect(
      confirmVerdict(pending({ codeExpiresAt: new Date(NOW) }), "123456", hashOf, NOW),
    ).toEqual({ kind: "expired" });
    expect(confirmVerdict(null, "123456", hashOf, NOW)).toEqual({ kind: "none" });
    expect(confirmVerdict(pending(), "12345a", hashOf, NOW).kind).toBe("wrong");
    expect(confirmVerdict(pending(), "", hashOf, NOW).kind).toBe("wrong");
  });
});

describe("the undo", () => {
  it("makes a 43-character token and keeps only its hash", () => {
    const t = newUndoToken();
    expect(t).toMatch(UNDO_TOKEN);
    expect(undoTokenHash(t)).not.toContain(t);
    expect(undoTokenHash(t)).toBe(undoTokenHash(t));
    expect(UNDO_TOKEN.test("short")).toBe(false);
  });

  it("works for seven days after the change and fails after", () => {
    const until = undoUntil(NOW);
    expect(until.getTime() - NOW).toBe(EMAIL_UNDO_DAYS * 86_400_000);
    const row = { status: "confirmed", undoUntil: until };
    expect(undoVerdict(row, NOW + 6 * 86_400_000)).toBe("undo");
    expect(undoVerdict(row, until.getTime())).toBe("gone");
    expect(undoVerdict(row, NOW + 8 * 86_400_000)).toBe("gone");
  });

  it("works once: an undone, cancelled or pending change, or none, is gone", () => {
    const until = undoUntil(NOW);
    for (const status of ["undone", "cancelled", "pending"])
      expect(undoVerdict({ status, undoUntil: until }, NOW)).toBe("gone");
    expect(undoVerdict(null, NOW)).toBe("gone");
    expect(undoVerdict({ status: "confirmed", undoUntil: null }, NOW)).toBe("gone");
  });

  it("holds the previous address only while the window is open", () => {
    expect(stillHeld(new Date(NOW + 1), NOW)).toBe(true);
    expect(stillHeld(new Date(NOW), NOW)).toBe(false);
    expect(stillHeld(null, NOW)).toBe(false);
  });
});

describe("an owner's or admin's proposal", () => {
  const ok = { method: "session_cookie", readOnly: false, actingFor: false, permitted: true };

  it("lets an owner or admin of the whole academy propose", () => {
    expect(proposeCallerVerdict({ ...ok, role: "owner" })).toEqual({ ok: true, role: "owner" });
    expect(proposeCallerVerdict({ ...ok, role: "admin" })).toEqual({ ok: true, role: "admin" });
  });

  it("refuses an API key, a job, a support session and anyone without the permission or role", () => {
    expect(proposeCallerVerdict({ ...ok, method: "api_key", role: "owner" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(proposeCallerVerdict({ ...ok, readOnly: true, role: "owner" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(proposeCallerVerdict({ ...ok, actingFor: true, role: "owner" })).toEqual({
      ok: false,
      refusal: "support_session",
    });
    expect(proposeCallerVerdict({ ...ok, permitted: false, role: "admin" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(proposeCallerVerdict({ ...ok, role: null })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
  });

  const target = {
    callerId: "usr_admin",
    targetId: "usr_coach",
    callerRole: "admin" as const,
    member: true,
    staff: true,
    owner: false,
  };

  it("reaches a staff member of the caller's academy", () => {
    expect(proposeTargetVerdict(target)).toEqual({ ok: true });
  });

  it("refuses yourself, anyone not staff here (not found) and an owner by an admin", () => {
    expect(proposeTargetVerdict({ ...target, targetId: "usr_admin" })).toEqual({
      ok: false,
      refusal: "self",
    });
    expect(proposeTargetVerdict({ ...target, member: false })).toEqual({
      ok: false,
      refusal: "not_found",
    });
    expect(proposeTargetVerdict({ ...target, staff: false })).toEqual({
      ok: false,
      refusal: "not_found",
    });
    expect(proposeTargetVerdict({ ...target, owner: true })).toEqual({
      ok: false,
      refusal: "owner_needs_owner",
    });
    expect(proposeTargetVerdict({ ...target, owner: true, callerRole: "owner" })).toEqual({
      ok: true,
    });
  });
});
