import { describe, expect, it } from "vitest";

import type { SecondFactor } from "../auth-data";
import {
  emailedCodeCounts,
  freshWindowMs,
  hasFresh,
  STEP_UP_MAX_AGE_MS,
  stepUpBaselineAnswer,
  stepUpCallerAnswer,
  stepUpCallerKind,
  STRONG_SECOND_FACTORS,
  type StepUpCaller,
} from "../step-up-rule";

/* ACA-2769: the pure half of requireFresh(kind, window). Runs without Encore. */

const now = Date.parse("2026-11-29T10:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const proved = (secondFactor: SecondFactor | null, msAgo = 1_000) => ({
  secondFactor,
  secondFactorAt: ago(msAgo),
  actingFor: null,
});
const actingFor = {
  operatorUserID: "usr_x",
  operatorName: "Op",
  grantID: "sag_x",
  grantScope: "academy",
  sessionID: "ims_x",
  special: false,
  expiresAt: ago(-60_000),
};

describe("strong acts", () => {
  it("take an authenticator code, a backup code or a passkey", () => {
    expect([...STRONG_SECOND_FACTORS]).toEqual(["totp", "backup_code", "passkey"]);
    for (const f of STRONG_SECOND_FACTORS)
      expect(hasFresh(proved(f), "strong", { now })).toBe(true);
  });

  it("never take the emailed code, nor a proof with no label", () => {
    expect(hasFresh(proved("email_code"), "strong", { now })).toBe(false);
    expect(hasFresh(proved(null), "strong", { now })).toBe(false);
    expect(emailedCodeCounts(proved("email_code"), "strong")).toBe(false);
  });
});

describe("standard acts", () => {
  it("take any factor for a member, the emailed code included", () => {
    for (const f of ["totp", "backup_code", "passkey", "email_code"] as const)
      expect(hasFresh(proved(f), "standard", { now })).toBe(true);
    // A row stamped before labels existed keeps counting for a member, as it always did.
    expect(hasFresh(proved(null), "standard", { now })).toBe(true);
  });

  it("never take the emailed code from an operator, an official or a realm with its factor due", () => {
    const barred = [
      { ...proved("email_code"), operator: true },
      { ...proved("email_code"), principal: "authority" as const },
      { ...proved("email_code"), realmFactorDue: true },
    ];
    for (const a of barred) {
      expect(emailedCodeCounts(a, "standard")).toBe(false);
      expect(hasFresh(a, "standard", { now })).toBe(false);
      // For them a standard act is a strong one: a label-less proof does not count either.
      expect(hasFresh({ ...a, secondFactor: null }, "standard", { now })).toBe(false);
      expect(hasFresh({ ...a, secondFactor: "passkey" }, "standard", { now })).toBe(true);
    }
  });
});

describe("the window", () => {
  it("is 10 minutes by default; the act's or the realm's shorter window wins; never past an hour", () => {
    expect(freshWindowMs({})).toBe(STEP_UP_MAX_AGE_MS);
    expect(freshWindowMs({}, 5)).toBe(5 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 3 }, 5)).toBe(3 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 30 })).toBe(30 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 600 })).toBe(60 * 60_000);
    expect(freshWindowMs({}, 600)).toBe(10 * 60_000);
    expect(freshWindowMs({}, 0)).toBe(10 * 60_000);
    expect(freshWindowMs({}, -4)).toBe(10 * 60_000);
  });

  it("decides freshness", () => {
    expect(hasFresh(proved("totp", 4 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(true);
    expect(hasFresh(proved("totp", 6 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(false);
    expect(hasFresh(proved("totp", STEP_UP_MAX_AGE_MS), "strong", { now })).toBe(true);
    expect(hasFresh(proved("totp", STEP_UP_MAX_AGE_MS + 1), "strong", { now })).toBe(false);
  });
});

describe("refusals", () => {
  it("a proof from more than a minute in the future, a malformed or a missing one", () => {
    expect(hasFresh(proved("totp", -59_000), "strong", { now })).toBe(true);
    expect(hasFresh(proved("totp", -5 * 60_000), "strong", { now })).toBe(false);
    expect(hasFresh({ ...proved("totp"), secondFactorAt: "not a date" }, "strong", { now })).toBe(
      false,
    );
    expect(hasFresh({ ...proved("totp"), secondFactorAt: null }, "standard", { now })).toBe(false);
  });

  it("never inside an Impersonation Session, whatever was proved", () => {
    for (const f of ["totp", "backup_code", "passkey", "email_code"] as const)
      for (const kind of ["standard", "strong"] as const)
        expect(hasFresh({ ...proved(f), actingFor }, kind, { now })).toBe(false);
  });
});

/* ACA-3962: only a member's own sign-in can confirm a step-up policy act. */
describe("who stands behind a policy act", () => {
  const noSession: StepUpCaller = { method: "bearer", sessionRef: null, actingFor: null };
  const chatWrite: StepUpCaller = {
    ...noSession,
    readOnly: false,
    aiChannelWrite: { channel: "whatsapp", linkId: "acl_x" },
  };
  const workflow: StepUpCaller = {
    ...noSession,
    purpose: "ai.workflow.coach_brief",
    readOnly: true,
  };
  // identity's OAuth member AuthData (an outside app): no session, no label, no mark.
  const outsideApp: StepUpCaller = { ...noSession };
  const key: StepUpCaller = { method: "api_key", sessionRef: null, actingFor: null };
  const server: StepUpCaller = { ...noSession, actorLabel: "Calendar sync" };

  it("sorts the callers", () => {
    expect(stepUpCallerKind({ ...noSession, method: "session_cookie", sessionRef: "s" })).toBe(
      "session",
    );
    expect(stepUpCallerKind({ ...noSession, method: "jwt" })).toBe("session");
    expect(stepUpCallerKind({ ...noSession, sessionRef: "s", actingFor })).toBe("session");
    expect(stepUpCallerKind(key)).toBe("api_key");
    expect(stepUpCallerKind(server)).toBe("server");
    for (const delegated of [chatWrite, workflow, outsideApp])
      expect(stepUpCallerKind(delegated)).toBe("delegated");
  });

  it("never takes a label on a delegated member's AuthData as server-built", () => {
    expect(stepUpCallerKind({ ...chatWrite, actorLabel: "Calendar sync" })).toBe("delegated");
    expect(stepUpCallerKind({ ...workflow, actorLabel: "Calendar sync" })).toBe("delegated");
    expect(stepUpCallerKind({ ...noSession, readOnly: true, actorLabel: "x" })).toBe("delegated");
    expect(stepUpCallerKind({ ...noSession, actorLabel: "  " })).toBe("delegated");
  });

  it("refuses a delegated member with no session every act that asks, always-asked ones included", () => {
    expect(stepUpCallerAnswer("delegated", { always: true, asks: true, hadGuard: false })).toBe(
      "refuse_no_session",
    );
    expect(stepUpCallerAnswer("delegated", { always: true, asks: true, hadGuard: true })).toBe(
      "refuse_no_session",
    );
    expect(stepUpCallerAnswer("delegated", { always: false, asks: true, hadGuard: false })).toBe(
      "refuse_no_session",
    );
    // An academy row that is off (or a refund under its amount) does not ask anyone.
    expect(stepUpCallerAnswer("delegated", { always: false, asks: false, hadGuard: false })).toBe(
      "pass",
    );
  });

  it("refuses an API key the always-asked acts and lets it through the academy's own rows", () => {
    expect(stepUpCallerAnswer("api_key", { always: true, asks: true, hadGuard: false })).toBe(
      "refuse_api_key",
    );
    expect(stepUpCallerAnswer("api_key", { always: true, asks: true, hadGuard: true })).toBe(
      "refuse_api_key",
    );
    expect(stepUpCallerAnswer("api_key", { always: false, asks: true, hadGuard: false })).toBe(
      "pass",
    );
  });

  it("checks a member's session when the act asks; server-built AuthData meets only an older guard", () => {
    expect(stepUpCallerAnswer("session", { always: true, asks: true, hadGuard: false })).toBe(
      "check",
    );
    expect(stepUpCallerAnswer("session", { always: false, asks: false, hadGuard: false })).toBe(
      "pass",
    );
    expect(stepUpCallerAnswer("server", { always: true, asks: true, hadGuard: false })).toBe(
      "pass",
    );
    expect(stepUpCallerAnswer("server", { always: true, asks: true, hadGuard: true })).toBe(
      "check",
    );
  });
});

/* ACA-3978: payout and payroll are a member's own session's, whatever the policy flag says. */
describe("the session-only baseline", () => {
  it("refuses an API key and a delegated member with no session a session-only act", () => {
    expect(stepUpBaselineAnswer("api_key", true)).toBe("refuse_api_key");
    expect(stepUpBaselineAnswer("delegated", true)).toBe("refuse_no_session");
  });

  it("lets a member's own session and server-built AuthData go on", () => {
    expect(stepUpBaselineAnswer("session", true)).toBeNull();
    expect(stepUpBaselineAnswer("session", true, false)).toBeNull();
    expect(stepUpBaselineAnswer("server", true)).toBeNull();
  });

  it("refuses a support session (an operator acting for a member) a session-only act (p2)", () => {
    // stepUpCallerKind sorts a support session as "session"; actingFor is what tells them apart.
    expect(stepUpCallerKind({ method: "session_cookie", sessionRef: "sr_1", actingFor })).toBe(
      "session",
    );
    expect(stepUpBaselineAnswer("session", true, true)).toBe("refuse_support_session");
    // Whatever else the AuthData looks like, support is refused first.
    for (const kind of ["api_key", "server", "delegated"] as const)
      expect(stepUpBaselineAnswer(kind, true, true)).toBe("refuse_support_session");
  });

  it("says nothing about any other act (the policy decides those)", () => {
    for (const kind of ["session", "api_key", "server", "delegated"] as const) {
      expect(stepUpBaselineAnswer(kind, false)).toBeNull();
      expect(stepUpBaselineAnswer(kind, false, true)).toBeNull();
    }
  });
});
