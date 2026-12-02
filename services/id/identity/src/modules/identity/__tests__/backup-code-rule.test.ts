import { describe, expect, it, vi } from "vitest";

import {
  BACKUP_CODE_ALPHABET,
  BACKUP_CODE_COUNT,
  BACKUP_CODES_LOW,
  backupCodeHash,
  backupCodesLow,
  backupCodesNeeded,
  enrolAllowed,
  FACTOR_LOCKOUT,
  firstEnrolmentProved,
  factorLocked,
  formatBackupCode,
  generateBackupCodes,
  matchBackupCode,
  factorCount,
  normalizeBackupCode,
  operatorEnrolmentComplete,
  regenerateAllowed,
  strongFactorLabel,
  TOTP_POLICY,
} from "../actions/backup-code-rule";
import {
  passkeyClientErrorOf,
  PASSKEY_CLIENT_ERRORS,
} from "../../session_lock/functions/session-lock-rule.function";

// Pure rules: Encore's runtime is not loaded (the rule's imports reach `encore.dev` only for
// error types and the environment name), so these run with plain Vitest, without `encore test`.
vi.mock("encore.dev", () => ({
  appMeta: () => ({ environment: { name: "test", type: "test", cloud: "local" } }),
}));
vi.mock("encore.dev/api", () => ({ APIError: class APIError extends Error {} }));
vi.mock("encore.dev/log", () => ({ error: () => undefined, warn: () => undefined }));

/* ACA-2707: the pure rules of identity's own backup codes (no Encore, no database). */

const KEY = "test-only-key-not-a-secret";

describe("backup codes: making them", () => {
  it("makes ten different codes from the look-alike-free alphabet, two groups of five", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(BACKUP_CODE_COUNT);
    expect(new Set(codes).size).toBe(BACKUP_CODE_COUNT);
    for (const c of codes) {
      expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      for (const ch of c.replace("-", "")) expect(BACKUP_CODE_ALPHABET).toContain(ch);
      expect(c).not.toMatch(/[01ilo]/);
    }
  });

  it("never repeats a code inside one issue, even when the source repeats", () => {
    let n = 0;
    // A source that gives the same code twice before moving on.
    const pick = (max: number) => Math.floor(n++ / 20) % max;
    const codes = generateBackupCodes(3, pick);
    expect(new Set(codes).size).toBe(3);
  });
});

describe("backup codes: reading them back", () => {
  it("ignores case, spaces and the hyphen", () => {
    expect(normalizeBackupCode("K7M2Q-X9P4T")).toBe("k7m2qx9p4t");
    expect(normalizeBackupCode(" k7m2q x9p4t ")).toBe("k7m2qx9p4t");
    expect(formatBackupCode("k7m2qx9p4t")).toBe("k7m2q-x9p4t");
  });

  it("refuses anything that cannot be one of ours", () => {
    for (const bad of ["", "123456", "k7m2q-x9p4", "k7m2q-x9p4tt", "k7m2q-x9p0t", "k7m2q-x9p!t"])
      expect(normalizeBackupCode(bad), bad).toBeNull();
  });
});

describe("backup codes: stored as a keyed hash", () => {
  it("is a keyed hash: never the code, different per account and per key", () => {
    const h = backupCodeHash("user-a", "k7m2qx9p4t", KEY);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("k7m2qx9p4t");
    expect(backupCodeHash("user-b", "k7m2qx9p4t", KEY)).not.toBe(h);
    expect(backupCodeHash("user-a", "k7m2qx9p4t", "another-key")).not.toBe(h);
    expect(backupCodeHash("user-a", "k7m2qx9p4t", KEY)).toBe(h);
  });

  it("matches the right row only, comparing every row", () => {
    const rows = ["aaaaabbbbb", "ccccc22222", "ddddd33333"].map((c, i) => ({
      id: `row-${i}`,
      codeHash: backupCodeHash("user-a", c, KEY),
    }));
    expect(matchBackupCode(rows, backupCodeHash("user-a", "ccccc22222", KEY))).toBe("row-1");
    expect(matchBackupCode(rows, backupCodeHash("user-a", "eeeee44444", KEY))).toBeNull();
    // Another account's code never matches.
    expect(matchBackupCode(rows, backupCodeHash("user-b", "ccccc22222", KEY))).toBeNull();
    expect(matchBackupCode([], backupCodeHash("user-a", "ccccc22222", KEY))).toBeNull();
    // A stored value of another length is compared safely (no throw) and never matches.
    expect(matchBackupCode([{ id: "x", codeHash: "short" }], "a".repeat(64))).toBeNull();
  });
});

describe("the shared lockout", () => {
  const now = Date.parse("2026-11-28T22:00:00Z");

  it("is the authenticator's: ten wrong codes, fifteen minutes", () => {
    expect(FACTOR_LOCKOUT).toEqual({ maxFailedAttempts: 10, durationSeconds: 900 });
  });

  it("is in force only until its time", () => {
    expect(factorLocked(null, now)).toBe(false);
    expect(factorLocked(new Date(now + 60_000), now)).toBe(true);
    expect(factorLocked(new Date(now - 1), now)).toBe(false);
    expect(factorLocked("not a date", now)).toBe(false);
  });
});

describe("who may enrol or make new codes", () => {
  const now = Date.parse("2026-11-28T22:00:00Z");
  const ago = (ms: number) => new Date(now - ms);

  it("only an authenticator code, a backup code or a passkey is a real factor label", () => {
    for (const f of ["totp", "backup_code", "passkey"]) expect(strongFactorLabel(f)).toBe(true);
    for (const f of ["email_code", null, undefined, "", "magic_link"])
      expect(strongFactorLabel(f)).toBe(false);
  });

  it("an account with a factor enrols another only from a session that proved one, or after recovery", () => {
    const session = (secondFactor: string | null, at: Date | null = ago(60_000)) => ({
      secondFactor,
      secondFactorAt: secondFactor ? at : null,
      impersonationId: null,
    });
    const allowed = (hasFactor: boolean, s: ReturnType<typeof session>, recovery = false) =>
      enrolAllowed({ hasFactor, session: s, recovery, now });
    // A first factor needs a fresh standard proof (ACA-2769 D1): the session alone is not enough.
    expect(allowed(false, session(null))).toBe(false);
    expect(allowed(false, session("email_code"))).toBe(true);
    expect(allowed(true, session(null))).toBe(false);
    // The inbox alone (a link, the emailed code) is never enough.
    expect(allowed(true, session("email_code"))).toBe(false);
    expect(allowed(true, session("passkey"))).toBe(true);
    expect(allowed(true, session(null), true)).toBe(true);
  });

  it("enrolling on an account that has a factor needs that factor proved in the fresh window (ACA-2707 D3)", () => {
    // A session that proved its passkey hours ago may not add an authenticator (and so mint codes).
    const stale = { secondFactor: "passkey", secondFactorAt: ago(3 * 60 * 60_000) };
    expect(
      enrolAllowed({
        hasFactor: true,
        session: { ...stale, impersonationId: null },
        recovery: false,
        now,
      }),
    ).toBe(false);
    expect(
      enrolAllowed({
        hasFactor: true,
        session: { ...stale, secondFactorAt: ago(11 * 60_000), impersonationId: null },
        recovery: false,
        now,
      }),
    ).toBe(false);
    // A label without a time is not fresh either.
    expect(
      enrolAllowed({
        hasFactor: true,
        session: { secondFactor: "totp", secondFactorAt: null, impersonationId: null },
        recovery: false,
        now,
      }),
    ).toBe(false);
    // A support session never proves the member's factor.
    expect(
      enrolAllowed({
        hasFactor: true,
        session: { secondFactor: "passkey", secondFactorAt: ago(60_000), impersonationId: "ims_x" },
        recovery: false,
        now,
      }),
    ).toBe(false);
    // The first enrolment (no factor yet) asks for a FRESH proof too (ACA-2769 D1); an approved
    // recovery asks for none.
    expect(
      enrolAllowed({
        hasFactor: false,
        session: { ...stale, impersonationId: null },
        recovery: false,
        now,
      }),
    ).toBe(false);
    expect(
      enrolAllowed({
        hasFactor: true,
        session: { secondFactor: null, secondFactorAt: null, impersonationId: null },
        recovery: true,
        now,
      }),
    ).toBe(true);
  });

  it("an account with no factor adds its first one only after a fresh standard proof (ACA-2769 D1)", () => {
    const first = (
      session: {
        secondFactor: string | null;
        secondFactorAt: Date | null;
        impersonationId: string | null;
      },
      more: { recovery?: boolean; invited?: boolean } = {},
    ) => enrolAllowed({ hasFactor: false, session, recovery: false, ...more, now });
    const nobody = { secondFactor: null, secondFactorAt: null, impersonationId: null };
    // Refused: a stolen session alone (a link, a password, a trusted device) proves nothing now.
    expect(first(nobody)).toBe(false);
    // Refused: a proof past the fresh window, a stamp with no known label, an unknown label.
    expect(first({ ...nobody, secondFactor: "email_code", secondFactorAt: ago(11 * 60_000) })).toBe(
      false,
    );
    expect(first({ ...nobody, secondFactorAt: ago(60_000) })).toBe(false);
    expect(first({ ...nobody, secondFactor: "magic_link", secondFactorAt: ago(60_000) })).toBe(
      false,
    );
    // Refused: never in a support session, whatever it carries (an invite or a recovery included).
    const support = {
      secondFactor: "email_code",
      secondFactorAt: ago(60_000),
      impersonationId: "ims_x",
    };
    expect(first(support)).toBe(false);
    expect(first(support, { invited: true })).toBe(false);
    expect(first(support, { recovery: true })).toBe(false);
    // Allowed: the code emailed to the member's own address, confirmed in the last few minutes.
    expect(first({ ...nobody, secondFactor: "email_code", secondFactorAt: ago(60_000) })).toBe(
      true,
    );
    // Allowed: a strong factor proved in the window (one removed a moment ago) is a standard proof too.
    expect(first({ ...nobody, secondFactor: "passkey", secondFactorAt: ago(60_000) })).toBe(true);
    // Allowed: the next sign-in after an approved recovery, and an operator inside its invite window
    // (an operator never gets the emailed code; operator-sign-in.ts judged the roster first).
    expect(first(nobody, { recovery: true })).toBe(true);
    expect(first(nobody, { invited: true })).toBe(true);
  });

  it("firstEnrolmentProved reads the stored time as a date or an ISO string, strictly", () => {
    const at = (secondFactorAt: Date | string | null, secondFactor: string | null = "email_code") =>
      firstEnrolmentProved({ secondFactor, secondFactorAt, impersonationId: null, now });
    expect(at(ago(60_000))).toBe(true);
    expect(at(ago(60_000).toISOString())).toBe(true);
    expect(at("not a date")).toBe(false);
    expect(at(null)).toBe(false);
    // More than a minute in the future is not trusted.
    expect(at(new Date(now + 5 * 60_000))).toBe(false);
  });

  it("new backup codes need a real factor proved in the last few minutes, never in a support session", () => {
    const base = { impersonationId: null, now };
    expect(
      regenerateAllowed({ ...base, secondFactor: "passkey", secondFactorAt: ago(60_000) }),
    ).toBe(true);
    expect(
      regenerateAllowed({ ...base, secondFactor: "backup_code", secondFactorAt: ago(60_000) }),
    ).toBe(true);
    // Stale (past the fresh window).
    expect(
      regenerateAllowed({ ...base, secondFactor: "totp", secondFactorAt: ago(11 * 60_000) }),
    ).toBe(false);
    // A mailbox proof, or no proof at all.
    expect(
      regenerateAllowed({ ...base, secondFactor: "email_code", secondFactorAt: ago(60_000) }),
    ).toBe(false);
    expect(regenerateAllowed({ ...base, secondFactor: null, secondFactorAt: null })).toBe(false);
    // A label with no time is not fresh.
    expect(regenerateAllowed({ ...base, secondFactor: "passkey", secondFactorAt: null })).toBe(
      false,
    );
    expect(
      regenerateAllowed({
        impersonationId: "ims_x",
        now,
        secondFactor: "passkey",
        secondFactorAt: ago(60_000),
      }),
    ).toBe(false);
  });
});

describe("the passkey ceremony report (names only)", () => {
  it("keeps the browser's error names and turns anything else into 'other'", () => {
    for (const name of PASSKEY_CLIENT_ERRORS) expect(passkeyClientErrorOf(name)).toBe(name);
    for (const junk of ["", "nope", 42, null, undefined, "NotAllowedError: the user cancelled"])
      expect(passkeyClientErrorOf(junk)).toBe("other");
  });
});

/* ACA-2764: backup codes for every account, the operator floor and the pinned TOTP window. */

describe("an operator's enrolment is complete only with two factors and codes", () => {
  it("one factor of any kind is never enough, whatever the codes", () => {
    for (const f of [
      { passkeys: 1, totp: false, codes: 10 },
      { passkeys: 0, totp: true, codes: 10 },
      { passkeys: 0, totp: false, codes: 10 },
    ])
      expect(operatorEnrolmentComplete(f)).toBe(false);
  });

  it("two factors without an unused code are not enough", () => {
    expect(operatorEnrolmentComplete({ passkeys: 1, totp: true, codes: 0 })).toBe(false);
    expect(operatorEnrolmentComplete({ passkeys: 2, totp: false, codes: 0 })).toBe(false);
  });

  it("a passkey and the app, or two passkeys, plus codes open Ops", () => {
    expect(operatorEnrolmentComplete({ passkeys: 1, totp: true, codes: 1 })).toBe(true);
    expect(operatorEnrolmentComplete({ passkeys: 2, totp: false, codes: 10 })).toBe(true);
    expect(operatorEnrolmentComplete({ passkeys: 3, totp: true, codes: 4 })).toBe(true);
  });

  it("a nonsense count reads as nothing (fails closed)", () => {
    expect(factorCount({ passkeys: -3, totp: false })).toBe(0);
    expect(operatorEnrolmentComplete({ passkeys: -1, totp: true, codes: 10 })).toBe(false);
    expect(operatorEnrolmentComplete({ passkeys: 1, totp: true, codes: -2 })).toBe(false);
  });
});

describe("codes needed and running low", () => {
  it("an account with a factor and no unused codes needs codes; one with no factor does not", () => {
    expect(backupCodesNeeded({ passkeys: 1, totp: false, codes: 0 })).toBe(true);
    expect(backupCodesNeeded({ passkeys: 0, totp: true, codes: 0 })).toBe(true);
    expect(backupCodesNeeded({ passkeys: 1, totp: false, codes: 1 })).toBe(false);
    expect(backupCodesNeeded({ passkeys: 0, totp: false, codes: 0 })).toBe(false);
  });

  it("the nudge starts at two left", () => {
    expect(BACKUP_CODES_LOW).toBe(2);
    expect(backupCodesLow({ passkeys: 1, totp: false, codes: 3 })).toBe(false);
    expect(backupCodesLow({ passkeys: 1, totp: false, codes: 2 })).toBe(true);
    expect(backupCodesLow({ passkeys: 0, totp: true, codes: 0 })).toBe(true);
    expect(backupCodesLow({ passkeys: 0, totp: false, codes: 0 })).toBe(false);
  });
});

describe("the authenticator window", () => {
  it("is pinned to six digits, thirty seconds and one step either way", () => {
    expect(TOTP_POLICY).toEqual({ period: 30, digits: 6, window: 1 });
  });
});
