import { beforeAll, describe, expect, it } from "vitest";
import { finance, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  supportWorld,
  type SupportWorld,
} from "../../../../../support/src/contracts/testing/test-world";
import { resolveAuth } from "../services/auth";
import {
  forgetSupportCaches,
  isCredentialRoute,
  isImpersonatedRequest,
} from "../actions/impersonation";

/*
 * Support access end to end (spec 046): grant → operator enters → identity mints a session with
 * the impersonation marker → the authHandler resolves the Acting-For Marker, pins the academy and
 * strips special categories → every tenant request is recorded → revoke ends it.
 *
 * Properties 1 (no operator power without a session), 2 (bounded permissions, financial refused),
 * 3 (every request recorded), 4 (revoke ends the session) and 7 (flag from the roster only).
 */
describe("support access: impersonation sessions", () => {
  let W: SupportWorld;
  let grantId: string;
  let token: string;
  let sessionId: string;
  let inside: AuthData;

  beforeAll(async () => {
    W = await supportWorld("imp");
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Plans page shows an error" },
      { authData: W.owner },
    );
    grantId = g.id;
  });

  it("3.1: an operator enters an active grant and gets a session for the member", async () => {
    const r = await support.enterGrant(
      { id: grantId, idempotencyKey: idem() },
      { authData: W.operator },
    );
    expect(r.sessionId).toMatch(/^ims_/);
    expect(r.memberName).toBe("Reem Owner");
    token = r.token;
    sessionId = r.sessionId;
  });

  it("members cannot enter; a non-roster operator flag is not enough", async () => {
    await expect(
      support.enterGrant({ id: grantId, idempotencyKey: idem() }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      support.enterGrant(
        { id: grantId, idempotencyKey: idem() },
        { authData: { ...W.coach, tenantID: null, operator: true, secondFactor: "totp" } },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("the authHandler resolves the Acting-For Marker, pins the academy, strips special keys", async () => {
    forgetSupportCaches();
    inside = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(inside.userID).toBe(W.owner.userID);
    expect(inside.tenantID).toBe(W.tenantId);
    expect(inside.operator).toBe(false);
    expect(inside.actingFor).toMatchObject({
      operatorUserID: W.operator.userID,
      operatorName: "Sam Support",
      grantID: grantId,
      sessionID: sessionId,
      special: false,
    });
    expect(inside.permissions).toContain("athletes.view");
    expect(inside.permissions).not.toContain("cases.manage");
    expect(inside.permissions.some((p) => p.startsWith("medical."))).toBe(false);
  });

  it("4.1: a tenant request in the session is served and recorded", async () => {
    const plan = await tenancy.academyPlan({ authData: inside });
    expect(plan).toBeTruthy();
    const act = await support.grantActivity({ id: grantId }, { authData: W.owner });
    expect(act.sessions.map((s) => s.id)).toContain(sessionId);
    expect(act.entries.some((e) => e.route === "/tenancy/plan" && e.outcome === "ok")).toBe(true);
    expect(act.grant.activity.sessions).toBe(1);
  });

  it("3.7: financial endpoints are refused in the session, naming the restriction", async () => {
    await expect(
      finance.markPayRunPaid({ id: "prn_x", idempotencyKey: idem() } as never, {
        authData: inside,
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("3.5: an operator outside a session is not_found on tenant endpoints", async () => {
    await expect(
      tenancy.academyPlan({ authData: { ...W.owner, operator: true } }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("credential changes are refused for the impersonated session", async () => {
    expect(isCredentialRoute("/auth/change-password")).toBe(true);
    expect(isCredentialRoute("/auth/two-factor/enable")).toBe(true);
    expect(isCredentialRoute("/auth/get-session")).toBe(false);
    expect(await isImpersonatedRequest({ authorization: `Bearer ${token}` })).toBe(true);
  });

  it("5.2 / 5.6: the Operator Flag comes from the roster, never from a tenant role", async () => {
    expect((await support.isOperator({ userId: W.operator.userID })).operator).toBe(true);
    expect((await support.isOperator({ userId: W.owner.userID })).operator).toBe(false);
  });

  it("2.3 / 2.5: revoke ends the session; the next request is refused", async () => {
    await support.revokeGrant({ id: grantId, idempotencyKey: idem() }, { authData: W.owner });
    const ctx = await support.impersonationContext({ impersonationId: sessionId });
    expect(ctx.active).toBe(false);
    forgetSupportCaches();
    await expect(resolveAuth({ authorization: `Bearer ${token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(
      support.enterGrant({ id: grantId, idempotencyKey: idem() }, { authData: W.operator }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("3.6: exit ends a session; only its operator or the session itself may exit", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "account", hours: 1, reason: "Profile page is blank" },
      { authData: W.coach },
    );
    const r = await support.enterGrant(
      { id: g.id, idempotencyKey: idem() },
      { authData: W.operator },
    );
    await expect(
      support.exitSession({ id: r.sessionId }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await support.exitSession({ id: r.sessionId }, { authData: W.operator })).toEqual({
      ended: true,
    });
    forgetSupportCaches();
    await expect(resolveAuth({ authorization: `Bearer ${r.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });
});
