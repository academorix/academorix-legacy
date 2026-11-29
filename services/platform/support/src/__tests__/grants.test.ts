import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, support, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { AccountGrantRow, SupportGrantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * Requirements 1, 2 and 5.1 — Properties 4 (forward-only lifecycle that ends sessions),
 * 5 (grantor authority) and 7 (roster changes only by a roster operator).
 */
describe("support grants", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("supg");
  });

  it("1.2 / 1.3: an account grant is active with expiry = now + hours", async () => {
    const before = Date.now();
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "account", hours: 24, reason: "My calendar does not sync" },
      { authData: W.coach },
    );
    expect(g).toMatchObject({ scope: "account", status: "active", special: false, mine: true });
    expect(g.id).toMatch(/^sag_/);
    const exp = Date.parse(g.expiresAt);
    expect(exp - before).toBeGreaterThanOrEqual(24 * 3_600_000 - 1000);
    expect(exp - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
    expect(g.canRevoke).toBe(true);
  });

  it("idempotent: the same key answers the same grant", async () => {
    const key = idem();
    const input = {
      idempotencyKey: key,
      scope: "account" as const,
      hours: 1,
      reason: "Same request twice",
    };
    const a = await support.createGrant(input, { authData: W.coach });
    const b = await support.createGrant(input, { authData: W.coach });
    expect(b.id).toBe(a.id);
  });

  it("validation: durations (7 days at most, P-11) and reason length", async () => {
    for (const hours of [2, 336])
      await expect(
        support.createGrant(
          { idempotencyKey: idem(), scope: "account", hours, reason: "A good enough reason" },
          { authData: W.coach },
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    const week = await support.createGrant(
      { idempotencyKey: idem(), scope: "account", hours: 168, reason: "A week-long sync problem" },
      { authData: W.coach },
    );
    expect(Date.parse(week.expiresAt) - Date.parse(week.createdAt)).toBe(168 * 3_600_000);
    await expect(
      support.createGrant(
        { idempotencyKey: idem(), scope: "account", hours: 1, reason: "short" },
        { authData: W.coach },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("1.4: academy scope by a non-owner is permission_denied", async () => {
    for (const who of [W.admin, W.coach])
      await expect(
        support.createGrant(
          { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Academy-wide problem" },
          { authData: who },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("academy scope is the owner at the academy's root; a branch-only owner or admin is refused (CTO 28 Nov)", async () => {
    const branch = `${W.rootPath}.branch_one`;
    for (const role of ["owner", "admin"])
      await expect(
        support.createGrant(
          { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Academy-wide problem" },
          { authData: authAs({ tenantID: W.tenantId, grants: [grant(role, branch)] }) },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    const ok = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Academy-wide problem" },
      { authData: W.owner },
    );
    expect(ok).toMatchObject({ scope: "academy", status: "active", special: false });
  });

  it("the Special Allowance also needs a special-category reader at the root; any owner may end it", async () => {
    const input: { scope: "academy"; hours: number; reason: string; special: boolean } = {
      scope: "academy",
      hours: 1,
      reason: "A medical card does not load",
      special: true,
    };
    // The root owner alone does not read special-category records (restricted, never via "*").
    await expect(
      support.createGrant({ idempotencyKey: idem(), ...input }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // The owner who is also on the DSL rota at the root may.
    const ownerDsl = authAs({
      tenantID: W.tenantId,
      userID: W.owner.userID,
      name: "Reem Owner",
      grants: [grant("owner", W.rootPath), grant("dsl", W.rootPath)],
    });
    const g = await support.createGrant(
      { idempotencyKey: idem(), ...input },
      { authData: ownerDsl },
    );
    expect(g.special).toBe(true);
    // A branch-only owner can't revoke it; the academy's owner can, special reader or not.
    await expect(
      support.revokeGrant(
        { id: g.id, idempotencyKey: idem() },
        {
          authData: authAs({
            tenantID: W.tenantId,
            grants: [grant("owner", `${W.rootPath}.branch_one`)],
          }),
        },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const owner2 = authAs({
      tenantID: W.tenantId,
      name: "Second Owner",
      grants: [grant("owner", W.rootPath)],
    });
    expect(
      (await support.revokeGrant({ id: g.id, idempotencyKey: idem() }, { authData: owner2 }))
        .status,
    ).toBe("revoked");
  });

  it("the grantor always revokes their own academy grant", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Mine to end later" },
      { authData: W.owner },
    );
    // Their owner grant later narrowed to one branch: still their own grant to end.
    const narrowed = authAs({
      tenantID: W.tenantId,
      userID: W.owner.userID,
      name: "Reem Owner",
      grants: [grant("owner", `${W.rootPath}.branch_one`)],
    });
    expect(
      (await support.revokeGrant({ id: g.id, idempotencyKey: idem() }, { authData: narrowed }))
        .status,
    ).toBe("revoked");
  });

  it("1.5: an academy grant records the designated member, default the owner", async () => {
    const own = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Owner view is broken" },
      { authData: W.owner },
    );
    expect(own.impersonated.userId).toBe(W.owner.userID);
    const coach = await support.createGrant(
      {
        idempotencyKey: idem(),
        scope: "academy",
        hours: 1,
        reason: "The coach cannot see a team",
        impersonatedUserId: W.coach.userID,
      },
      { authData: W.owner },
    );
    expect(coach.impersonated).toEqual({ userId: W.coach.userID, name: "Coach Carter" });
    expect(coach.tenantId).toBe(W.tenantId);
  });

  it("2.4: owners and admins see academy grants; a coach sees only their own", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 72, reason: "Visible to the admins" },
      { authData: W.owner },
    );
    expect((await support.listGrants({ authData: W.admin })).grants.map((x) => x.id)).toContain(
      g.id,
    );
    expect((await support.listGrants({ authData: W.coach })).grants.map((x) => x.id)).not.toContain(
      g.id,
    );
    const admin = (await support.listGrants({ authData: W.admin })).grants.find(
      (x) => x.id === g.id,
    )!;
    expect(admin.canRevoke).toBe(false);
  });

  it("canRevoke is the revoke gate: a branch-only owner sees an academy grant but cannot revoke it (CTO 28 Nov)", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Seen from a branch" },
      { authData: W.owner },
    );
    const branchOwner = authAs({
      tenantID: W.tenantId,
      grants: [grant("owner", `${W.rootPath}.branch_one`)],
    });
    const seen = (await support.listGrants({ authData: branchOwner })).grants.find(
      (x) => x.id === g.id,
    );
    expect(seen?.canRevoke).toBe(false);
    const root = (await support.listGrants({ authData: W.owner })).grants.find(
      (x) => x.id === g.id,
    );
    expect(root?.canRevoke).toBe(true);
    const owner2 = authAs({
      tenantID: W.tenantId,
      name: "Second Owner",
      grants: [grant("owner", W.rootPath)],
    });
    const other = (await support.listGrants({ authData: owner2 })).grants.find(
      (x) => x.id === g.id,
    );
    expect(other?.canRevoke).toBe(true);
  });

  it("2.3 / Property 4: revoke is forward-only and idempotent", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "To be revoked soon" },
      { authData: W.owner },
    );
    await expect(
      support.revokeGrant({ id: g.id, idempotencyKey: idem() }, { authData: W.admin }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const r1 = await support.revokeGrant(
      { id: g.id, idempotencyKey: idem() },
      { authData: W.owner },
    );
    expect(r1.status).toBe("revoked");
    expect(r1.endedAt).not.toBeNull();
    const r2 = await support.revokeGrant(
      { id: g.id, idempotencyKey: idem() },
      { authData: W.owner },
    );
    expect(r2.status).toBe("revoked");
    expect(r2.endedAt).toBe(r1.endedAt);
  });

  it("2.1: the sweep expires grants past their expiry", async () => {
    const acc = await support.createGrant(
      { idempotencyKey: idem(), scope: "account", hours: 1, reason: "Expires in the test" },
      { authData: W.coach },
    );
    const aca = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 1, reason: "Expires in the test too" },
      { authData: W.owner },
    );
    const orm = await getOrm();
    const past = new Date(Date.now() - 60_000);
    await withGlobal(orm, (em) =>
      em.nativeUpdate(AccountGrantRow, { id: acc.id as never }, { expiresAt: past }),
    );
    await withTenant(orm, W.owner, (em) =>
      em.nativeUpdate(SupportGrantRow, { id: aca.id as never }, { expiresAt: past }),
    );
    // Before the sweep the view already reads expired; after it the row is.
    const r = await support.expirySweep();
    expect(r.expired).toBeGreaterThanOrEqual(2);
    const rows = await withTenant(orm, W.owner, (em) =>
      em.findOne(SupportGrantRow, { id: aca.id as never }),
    );
    expect(rows?.status).toBe("expired");
    const list = await support.listGrants({ authData: W.coach });
    expect(list.grants.find((x) => x.id === acc.id)?.status).toBe("expired");
  });

  it("support access is never managed from inside an Impersonation Session", async () => {
    const inside = {
      ...W.owner,
      actingFor: {
        operatorUserID: W.operator.userID,
        operatorName: "Sam Support",
        grantID: "sag_x",
        grantScope: "academy",
        sessionID: "ims_x",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    await expect(
      support.createGrant(
        { idempotencyKey: idem(), scope: "account", hours: 1, reason: "Operator self-grant" },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(support.listGrants({ authData: inside })).rejects.toMatchObject({
      code: "permission_denied",
    });
    const s = await support.supportSession({ authData: inside });
    expect(s.actingFor).toMatchObject({ operatorName: "Sam Support", memberName: "Reem Owner" });
  });

  it("5.1 / Property 7: the roster changes only through a roster operator", async () => {
    await expect(
      support.addOperator(
        { userId: W.coach.userID, reason: "Not allowed to self-add" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // No caller (bootstrap) is refused once the roster has members.
    await expect(
      support.addOperator({ userId: W.coach.userID, reason: "Bootstrap is over by now" }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const added = await support.addOperator(
      { userId: W.admin.userID, reason: "New support hire", capabilities: ["support"] },
      { authData: W.operator },
    );
    expect(added.capabilities).toEqual(["support"]);
    expect((await support.isOperator({ userId: W.admin.userID })).operator).toBe(true);
    expect((await support.isOperator({ userId: W.coach.userID })).operator).toBe(false);
    const removed = await support.removeOperator(
      { userId: W.admin.userID, reason: "Left the support team" },
      { authData: W.operator },
    );
    expect(removed.removed).toBe(true);
    expect((await support.isOperator({ userId: W.admin.userID })).operator).toBe(false);
  });

  it("operator routes are not_found for members", async () => {
    await expect(support.operatorGrants({ authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(support.operatorTenants({ authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(support.operatorPayments({ authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("20.19 Payments: an operator reads each academy's Connect state, counts only", async () => {
    const { payments, summary } = await support.operatorPayments({ authData: W.operator });
    const mine = payments.find((p) => p.tenantId === W.tenantId);
    expect(mine).toMatchObject({ available: true, connectState: "not_started", openDisputes: 0 });
    expect(mine?.accountRef).toBeNull();
    expect(summary.academies).toBe(payments.length);
  });

  it("row 2.41: only an operator suspends / reinstates an academy, with a reason", async () => {
    const req = (reason: string) => ({ id: W.tenantId, idempotencyKey: idem(), reason });
    await expect(support.suspendTenant(req("x"), { authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(support.suspendTenant(req(" "), { authData: W.operator })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(
      await support.suspendTenant(req("Chargeback under review"), { authData: W.operator }),
    ).toEqual({ status: "suspended" });
    expect((await tenancy.planState({ tenantId: W.tenantId })).suspended).toBe(true);
    expect(
      await support.reinstateTenant(req("Chargeback resolved"), { authData: W.operator }),
    ).toEqual({ status: "active" });
    expect((await tenancy.planState({ tenantId: W.tenantId })).suspended).toBeUndefined();
    // Both land in the operator trail with their reasons (the academy page and the trail screen).
    const { log } = await support.operatorTenant({ id: W.tenantId }, { authData: W.operator });
    expect(log.find((e) => e.action === "tenant.suspended")?.body).toBe("Chargeback under review");
    expect(log.find((e) => e.action === "tenant.reinstated")?.body).toBe("Chargeback resolved");
  });

  it("6.3: a ticket is created with an id", async () => {
    const t = await support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "mobile",
        route: "/schedule/calendar",
        category: "problem",
        message: "The schedule does not load for me",
        appVersion: "2.3.0",
        locale: "ar",
      },
      { authData: W.coach },
    );
    expect(t.id).toMatch(/^stk_/);
    expect(t.status).toBe("open");
    // ACA-2124: no Help Centre address by default, so no Help Centre link and no article list.
    const none = await support.help({ route: "/nowhere" }, { authData: W.coach });
    expect(none).toEqual({ route: "/nowhere", articles: [], helpCentreUrl: "", searchUrl: "" });
  });

  it("help: once ops set the Help Centre address, a route with no help of its own falls back to the general articles", async () => {
    const key = "support.helpCentre.url";
    const help = () => support.help({ route: "/nowhere" }, { authData: W.coach });
    // `settings-changed` drops support's cached set asynchronously: poll until it moves.
    const until = async (done: (r: Awaited<ReturnType<typeof help>>) => boolean) => {
      let r = await help();
      for (let i = 0; i < 50 && !done(r); i++) {
        await new Promise((ok) => setTimeout(ok, 100));
        r = await help();
      }
      return r;
    };
    try {
      await settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "platform",
          key,
          value: "https://docs.example.test",
          reason: "Help Centre test",
        },
        { authData: W.operator },
      );
      const h = await until((r) => r.helpCentreUrl !== "");
      expect(h.articles.map((x) => x.id)).toContain("getting-started");
      expect(h.helpCentreUrl).toBe("https://docs.example.test/en");
      expect(h.searchUrl).toBe("https://docs.example.test/en/search");
    } finally {
      await settings.resetValueWithReason(
        { idempotencyKey: idem(), scope: "platform", key, reason: "Help Centre test" },
        { authData: W.operator },
      );
      await until((r) => r.helpCentreUrl === "");
    }
  });

  it("support chat: no provider until an operator picks one; Chatwoot needs its settings and token", async () => {
    // `support.chat.provider` defaults to "none": no chat anywhere.
    const none = await support.supportChatIdentity({}, { authData: W.owner });
    expect(none).toEqual({ provider: "none", enabled: false, reason: "disabled", chatwoot: null });

    const put = (key: string, value: unknown) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "platform", key, value, reason: "Support chat test" },
        { authData: W.operator },
      );
    const reset = (key: string) =>
      settings.resetValueWithReason(
        { idempotencyKey: idem(), scope: "platform", key, reason: "Support chat test" },
        { authData: W.operator },
      );
    // `settings-changed` drops support's cached set asynchronously: poll until it moves.
    const until = async (
      done: (r: Awaited<ReturnType<typeof support.supportChatIdentity>>) => boolean,
    ) => {
      let r = await support.supportChatIdentity({}, { authData: W.owner });
      for (let i = 0; i < 50 && !done(r); i++) {
        await new Promise((ok) => setTimeout(ok, 100));
        r = await support.supportChatIdentity({}, { authData: W.owner });
      }
      return r;
    };
    try {
      await put("support.chat.provider", "chatwoot");
      // Pinned: only desk.figentra.com (Figentra Desk) is ever stored.
      await expect(
        put("support.chatwoot.baseUrl", "https://support.example.test"),
      ).rejects.toThrow();
      await put("support.chatwoot.baseUrl", "https://desk.figentra.com");
      await put("support.chatwoot.websiteToken", "abcDEF123456");
      // The academy has not turned chat on for its staff yet.
      const off = await until((r) => r.provider === "chatwoot");
      expect(off).toMatchObject({ provider: "chatwoot", enabled: false, reason: "disabled" });
      await settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "support.chat.enabled", value: true },
        { authData: W.owner },
      );
      // Settings in place, but `ChatwootIdentityValidationToken` is never read under `encore test`.
      const noToken = await until((r) => r.reason !== "disabled");
      expect(noToken).toMatchObject({ enabled: false, reason: "not_configured", chatwoot: null });
      // Intercom chosen: this endpoint defers to /support/intercom/identity.
      await put("support.chat.provider", "intercom");
      const intercom = await until((r) => r.provider === "intercom");
      expect(intercom).toMatchObject({ enabled: false, reason: "intercom", chatwoot: null });
    } finally {
      await settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "support.chat.enabled", value: false },
        { authData: W.owner },
      );
      for (const k of [
        "support.chat.provider",
        "support.chatwoot.baseUrl",
        "support.chatwoot.websiteToken",
      ])
        await reset(k);
      await until((r) => r.provider === "none");
    }
  });

  it("6.7 / 6.8: Intercom stays off until the flag, the app id and the secret are set", async () => {
    const r = await support.intercomIdentity({}, { authData: W.owner });
    expect(r.enabled).toBe(false);
    expect(r.intercomUserJwt).toBeNull();
    expect(r.attributes).toBeNull();
    expect(r.region).toBe("eu");
    expect(r.reason).toBe("disabled");
    // The academy turns chat on (spec 049 `support.chat.enabled`): next it needs the app id.
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "support.chat.enabled", value: true },
      { authData: W.owner },
    );
    // `settings-changed` drops support's cached set asynchronously.
    let on = await support.intercomIdentity({}, { authData: W.owner });
    for (let i = 0; i < 50 && on.reason === "disabled"; i++) {
      await new Promise((done) => setTimeout(done, 100));
      on = await support.intercomIdentity({}, { authData: W.owner });
    }
    expect(on.reason).toBe("not_configured");
    expect(on.enabled).toBe(false);
  });
});
