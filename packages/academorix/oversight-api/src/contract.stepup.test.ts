import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth, MINUTE, START } from "./auth-test-kit";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  STEP_UP_FOLLOWS_POLICY,
  type OversightApi,
} from "./index";

/*
 * AUTH, step-up: the calls that need a fresh proof of who the caller is answer `reauth_required`
 * when the last proof is older than the window; beginStepUp and completeStepUp give a new one.
 * The demo starts with every sign-in counted as fresh (nothing changes for a screen that never
 * asks); `setDemoAuth({ stepUp: "stale" })` ages it so the rule can be seen.
 */

const exportAudit = (api: OversightApi) =>
  api.recordAuditExport({
    from: "2026-11-01",
    to: "2026-11-14",
    format: "csv",
    reason: "Quarterly internal audit",
    idempotencyKey: key(),
  });

describe("the step-up table", () => {
  it("names only calls that exist, and every purpose is known", () => {
    for (const method of Object.keys(OVERSIGHT_STEP_UP))
      expect(Object.keys(OVERSIGHT_METHOD_DOMAINS)).toContain(method);
    for (const purpose of Object.values(OVERSIGHT_STEP_UP))
      expect(Object.keys(STEP_UP_FOLLOWS_POLICY)).toContain(purpose);
  });

  it("asks for a step-up before approving, opening a named record, exporting the audit log or changing security", () => {
    expect(OVERSIGHT_STEP_UP).toMatchObject({
      getRequestView: "named_record",
      approveRequest: "approval",
      declineRequest: "approval",
      approvePackPublication: "approval",
      confirmAppealDecision: "approval",
      recordAuditExport: "export_sensitive",
      saveSignInPolicy: "security_setting",
      beginPasskeyRegistration: "security_setting",
    });
    // The security setting is always asked; the others follow the policy's switch.
    expect(STEP_UP_FOLLOWS_POLICY.security_setting).toBe(false);
    expect(STEP_UP_FOLLOWS_POLICY.approval).toBe(true);
  });
});

describe.each(AUTHORITIES)("step-up (%s)", (authorityId) => {
  it("changes nothing for a screen that never asks: the demo counts a sign-in as fresh", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    t.advance(25 * MINUTE);
    await t.api.extendSession();
    await exportAudit(t.api);
    const { auth } = await t.api.getSession();
    expect(auth.authLevel).toBe("elevated");
  });

  it("answers reauth_required, with the purpose, while the step-up is stale", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const { auth } = await t.api.getSession();
    expect(auth.authLevel).toBe("standard");
    expect(auth.stepUpUntil).toBeNull();
    const e = await apiFailure(() => exportAudit(t.api));
    // The platform's own step-up refusal is a 403 (`step_up_required`, services/lib/step-up.ts).
    expect(e.code).toBe("permission_denied");
    expect(e.reason).toBe("reauth_required");
    expect(e.details).toEqual([{ field: "purpose", message: "export_sensitive" }]);
    // Reading the log is not asked for.
    await t.api.listAuditEntries();
  });

  it("asks for named records and approvals the same way, before the call's own rules", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const view = await apiFailure(() => t.api.getRequestView({ requestId: "REQ-none" }));
    expect(view.reason).toBe("reauth_required");
    expect(view.details[0]!.message).toBe("named_record");
    const approve = await apiFailure(() =>
      t.api.approveRequest({ requestId: "REQ-none", idempotencyKey: key() }),
    );
    expect(approve.reason).toBe("reauth_required");
    expect(approve.details[0]!.message).toBe("approval");
    // A role that cannot open the section is refused for that, not asked to step up.
    await t.signInAs("call_centre");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const denied = await apiFailure(() => t.api.getRequestView({ requestId: "REQ-none" }));
    expect(denied.code).toBe("permission_denied");
  });

  it("asks for a security setting even when the policy does not ask for records", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const settings = await t.api.getSignInSettings();
    await t.api.saveSignInPolicy({
      ...settings.policy,
      reauthForRecords: false,
      revision: settings.revision,
      idempotencyKey: key(),
    });
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    // Records and approvals are not asked while the switch is off.
    const view = await apiFailure(() => t.api.getRequestView({ requestId: "REQ-none" }));
    expect(view.code).not.toBe("failed_precondition");
    // A security setting is.
    const next = await t.api.getSignInSettings();
    const e = await apiFailure(() =>
      t.api.saveSignInPolicy({
        ...next.policy,
        revision: next.revision,
        idempotencyKey: key(),
      }),
    );
    expect(e.reason).toBe("reauth_required");
    expect(e.details[0]!.message).toBe("security_setting");
  });

  it("gives a fresh window with a code, then the write goes through", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const begun = await t.api.beginStepUp({ purpose: "export_sensitive" });
    expect(begun.purpose).toBe("export_sensitive");
    expect(begun.methods).toEqual(["code", "passkey"]);
    expect(begun.codeLength).toBe(6);
    expect(begun.passkey!.userVerification).toBe("required");
    expect(begun.attemptsLeft).toBe(5);
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    const done = await t.api.completeStepUp({ state: begun.state, code: secondFactorCode });
    expect(done.outcome).toBe("elevated");
    if (done.outcome !== "elevated") throw new Error("unreachable");
    expect(Date.parse(done.stepUpUntil)).toBe(START + 10 * MINUTE);
    const { auth } = await t.api.getSession();
    expect(auth.authLevel).toBe("elevated");
    expect(auth.stepUpUntil).toBe(done.stepUpUntil);
    await exportAudit(t.api);
    // The window is real from now on: ten minutes later it is stale again.
    t.advance(11 * MINUTE);
    await t.api.extendSession();
    expect((await t.api.getSession()).auth.authLevel).toBe("standard");
    expect((await apiFailure(() => exportAudit(t.api))).reason).toBe("reauth_required");
  });

  it("gives a fresh window with a passkey, and refuses another person's", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("auditor");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const begun = await t.api.beginStepUp({ purpose: "approval" });
    const stranger = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      officialId: (await t.api.demo!.listDemoOfficials()).find((o) => o.id !== me.id)!.id,
      idempotencyKey: key(),
    });
    expect((await t.api.completeStepUp({ state: begun.state, passkey: stranger })).outcome).toBe(
      "failed",
    );
    const b2 = await t.api.beginStepUp({ purpose: "approval" });
    const mine = await t.api.demo!.simulateAuthenticator({
      state: b2.state,
      idempotencyKey: key(),
    });
    // The demo's authenticator answers for the caller's own passkey when none is named.
    const forThem = { ...mine, id: `pk_seed_${me.id}` };
    expect((await t.api.completeStepUp({ state: b2.state, passkey: forThem })).outcome).toBe(
      "elevated",
    );
  });

  it("counts wrong codes towards the same lock as the second factor", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const begun = await t.api.beginStepUp({ purpose: "export_sensitive" });
    const left: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const r = await t.api.completeStepUp({ state: begun.state, code: "000000" });
      expect(r.outcome).toBe("wrong_code");
      if (r.outcome === "wrong_code") left.push(r.attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);
    const locked = await t.api.completeStepUp({ state: begun.state, code: "000000" });
    expect(locked).toMatchObject({ outcome: "locked", reason: "too_many_attempts" });
    if (locked.outcome === "locked") expect(Date.parse(locked.until)).toBe(START + 15 * 60_000);
    // Locked for a sign-in too.
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    expect(
      (await t.api.completeStepUp({ state: begun.state, code: secondFactorCode })).outcome,
    ).toBe("locked");
  });

  it("refuses an unknown purpose, an empty answer and a state that ran out", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    expect(
      (await apiFailure(() => t.api.beginStepUp({ purpose: "because" as never }))).details[0]!
        .field,
    ).toBe("purpose");
    const begun = await t.api.beginStepUp({ purpose: "approval" });
    expect((await apiFailure(() => t.api.completeStepUp({ state: begun.state }))).code).toBe(
      "invalid_argument",
    );
    t.advance(11 * MINUTE);
    await t.api.extendSession().catch(() => undefined);
    await t.signInAs("auditor");
    const gone = await apiFailure(() => t.api.completeStepUp({ state: begun.state, code: "1" }));
    expect(gone.reason).toBe("state_expired");
  });

  it("needs a session, and the audit log says who stepped up", async () => {
    const t = makeAuth(authorityId);
    expect((await apiFailure(() => t.api.beginStepUp({ purpose: "approval" }))).code).toBe(
      "unauthenticated",
    );
    await t.signInAs("auditor");
    const begun = await t.api.beginStepUp({ purpose: "approval" });
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    await t.api.completeStepUp({ state: begun.state, code: secondFactorCode });
    const log = await t.api.listAuditEntries({ kind: "sign_in", limit: 100 });
    expect(log.items.some((e) => e.what.key === "stepped_up")).toBe(true);
  });

  it("returns to the demo's default with the switch, and with the reset", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("auditor");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    await t.api.demo!.setDemoAuth({ stepUp: "fresh", idempotencyKey: key() });
    await expect(exportAudit(t.api)).resolves.toMatchObject({ kind: "export" });
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    await t.signInAs("auditor");
    await expect(exportAudit(t.api)).resolves.toMatchObject({ kind: "export" });
  });
});
