/**
 * @file realm-entry-rule.test.ts
 * @description The realm entry rule (ACA-2778), pure: an academy's policy and r5's organization
 * rule judged for an existing session whatever host it came from, each realm only while it is in use.
 */
import { defaultSignInPolicy, type SignInMethod, type SignInPolicy } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { OrgSsoAcademyRole, OrgSsoMembership } from "../actions/org-sso-rule";
import {
  academyEntry,
  attemptOfSession,
  orgEntries,
  shorterStepUp,
  type AcademyEntryInput,
} from "../actions/realm-entry-rule";
import type { RealmSessionFacts } from "../actions/realm-session-rule";

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

/** An academy that opted in, allowing only these ways in. */
const academyPolicy = (
  allowed: SignInMethod[],
  over: Partial<Pick<SignInPolicy, "secondFactor">> = {},
): SignInPolicy => {
  const base = defaultSignInPolicy("academy");
  return { ...base, ...over, methods: { allowed, required: null } };
};

const session = (over: Partial<RealmSessionFacts> = {}): RealmSessionFacts => ({
  createdAt: hoursAgo(1),
  lastActiveAt: hoursAgo(0.1),
  signInMethod: "password",
  secondFactor: null,
  secondFactorAt: null,
  providerMfa: false,
  ...over,
});

const entry = (over: Partial<AcademyEntryInput>) =>
  academyEntry({
    policy: academyPolicy(["sso"]),
    olderMaxAgeHours: 720,
    facts: session(),
    owner: false,
    now: NOW,
    ...over,
  });

describe("academy entry", () => {
  it("refuses a password session in an academy that signs in through single sign-on only", () => {
    expect(entry({})).toEqual({ ok: false, reason: "method" });
  });

  it("admits a single sign-on session there", () => {
    expect(entry({ facts: session({ signInMethod: "sso" }) })).toMatchObject({
      ok: true,
      breakGlass: false,
    });
  });

  it("lets an owner's passkey in by break-glass, and nobody else's", () => {
    const passkey = session({ signInMethod: "passkey", secondFactor: "passkey" });
    expect(entry({ facts: passkey, owner: true })).toMatchObject({ ok: true, breakGlass: true });
    expect(entry({ facts: passkey, owner: false })).toEqual({ ok: false, reason: "method" });
    // An owner's password is refused like anyone's.
    expect(entry({ owner: true })).toEqual({ ok: false, reason: "method" });
  });

  it("offers no break-glass where the academy doesn't sign in through single sign-on", () => {
    const passkey = session({ signInMethod: "passkey" });
    expect(
      entry({ policy: academyPolicy(["password", "email_code"]), facts: passkey, owner: true }),
    ).toEqual({ ok: false, reason: "method" });
  });

  it("never lets break-glass outlive the academy's lifetime or idle time", () => {
    const old = session({ signInMethod: "passkey", createdAt: hoursAgo(10_000) });
    expect(entry({ facts: old, owner: true })).toEqual({ ok: false, reason: "absolute" });
    const idle = session({ signInMethod: "passkey", lastActiveAt: hoursAgo(10_000) });
    expect(entry({ facts: idle, owner: true })).toEqual({ ok: false, reason: "idle" });
  });

  it("refuses a session with no recorded way in (an ended session, a JWT without its session)", () => {
    expect(entry({ facts: session({ signInMethod: null }) })).toEqual({
      ok: false,
      reason: "method",
    });
  });

  it("says a second factor is due when the academy requires one for everyone", () => {
    const policy = academyPolicy(["sso", "password"], { secondFactor: "everyone" });
    expect(entry({ policy, facts: session() })).toMatchObject({ ok: true, factorDue: true });
    expect(
      entry({ policy, facts: session({ secondFactor: "totp", secondFactorAt: hoursAgo(1) }) }),
    ).toMatchObject({ ok: true, factorDue: false });
    // A code emailed for a step-up is not a second factor here.
    expect(entry({ policy, facts: session({ secondFactor: "email_code" }) })).toMatchObject({
      ok: true,
      factorDue: true,
    });
  });

  it("holds an academy that kept its older settings to its own lifetime only", () => {
    const older = { policy: null, olderMaxAgeHours: 12 };
    expect(entry({ ...older, facts: session({ createdAt: hoursAgo(11) }) })).toMatchObject({
      ok: true,
      factorDue: false,
      stepUpMinutes: null,
    });
    expect(entry({ ...older, facts: session({ createdAt: hoursAgo(13) }) })).toEqual({
      ok: false,
      reason: "absolute",
    });
    // Any way in: the older settings never judged it.
    expect(entry({ ...older, facts: session({ signInMethod: null }) })).toMatchObject({ ok: true });
  });

  it("judges each academy on its own: a strict one never reaches an open one", () => {
    const facts = session({ createdAt: hoursAgo(13) });
    expect(entry({ policy: null, olderMaxAgeHours: 12, facts }).ok).toBe(false);
    expect(entry({ policy: null, olderMaxAgeHours: 720, facts }).ok).toBe(true);
  });
});

describe("the organization rule for an existing session", () => {
  const strict = (accountId: string, role = "viewer", guest = false): OrgSsoMembership => ({
    accountId,
    name: `Org ${accountId}`,
    role,
    ssoRequired: true,
    guest,
  });
  const lax = (accountId: string): OrgSsoMembership => ({
    accountId,
    name: `Org ${accountId}`,
    role: "viewer",
    ssoRequired: false,
  });

  it("reads the way a session was made as a sign-in attempt", () => {
    expect(attemptOfSession("sso")).toEqual({ kind: "sso" });
    expect(attemptOfSession("password")).toEqual({ kind: "sign_in", method: "password" });
    expect(attemptOfSession(null)).toEqual({ kind: "sign_in", method: "other" });
    expect(attemptOfSession("made-up")).toEqual({ kind: "sign_in", method: "other" });
  });

  it("refuses a password session in each strict organization, never in a lax one", () => {
    expect(
      orgEntries(
        attemptOfSession("password"),
        [strict("acc_b"), lax("acc_c"), strict("acc_a")],
        [],
      ),
    ).toEqual({ refused: ["acc_a", "acc_b"], breakGlass: [] });
  });

  it("admits a single sign-on session", () => {
    expect(orgEntries(attemptOfSession("sso"), [strict("acc_a")], [])).toEqual({
      refused: [],
      breakGlass: [],
    });
  });

  it("keeps an owner's passkey in by break-glass, per organization", () => {
    expect(
      orgEntries(attemptOfSession("passkey"), [strict("acc_a", "owner"), strict("acc_b")], []),
    ).toEqual({ refused: ["acc_b"], breakGlass: ["acc_a"] });
  });

  it("lets a guest use a passkey or an email code, and refuses a guest holding an admin role", () => {
    expect(
      orgEntries(attemptOfSession("email_code"), [strict("acc_a", "viewer", true)], []),
    ).toEqual({ refused: [], breakGlass: [] });
    expect(orgEntries(attemptOfSession("sso"), [strict("acc_a", "admin", true)], [])).toEqual({
      refused: ["acc_a"],
      breakGlass: [],
    });
  });

  it("refuses a guest's forbidden academy-level role in that organization only", () => {
    const role: OrgSsoAcademyRole = {
      accountId: "acc_a",
      name: "Org acc_a",
      tenantId: "ten_x",
      role: "owner",
      ssoRequired: true,
      guest: true,
    };
    expect(orgEntries(attemptOfSession("email_code"), [lax("acc_b")], [role])).toEqual({
      refused: ["acc_a"],
      breakGlass: [],
    });
  });
});

describe("the step-up window", () => {
  it("is the shorter of the host's and the academy's, or the default", () => {
    expect(shorterStepUp(null, null)).toBeNull();
    expect(shorterStepUp(10, null)).toBe(10);
    expect(shorterStepUp(null, 5)).toBe(5);
    expect(shorterStepUp(10, 5)).toBe(5);
  });
});
