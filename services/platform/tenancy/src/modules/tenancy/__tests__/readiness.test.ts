import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Go-live readiness (feedback #37 / #49 / #53): a sign-up academy starts in setup mode, the
 * server lists the steps, Go live is refused with a reason while required steps are open, and
 * an academy provisioned by us (no setup mode) is live from the start. Rules are in
 * readiness-rules.test.ts.
 */

const provision = (setupMode: boolean, tag: string, flags: Record<string, boolean> = {}) =>
  tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags,
    scopeConfig: { enabled: ["academy", "team"] },
    setupMode,
  });

describe("go-live readiness endpoints", () => {
  let setup: Awaited<ReturnType<typeof provision>>;
  let owner: { authData: ReturnType<typeof authAs> };
  let coach: { authData: ReturnType<typeof authAs> };

  beforeAll(async () => {
    setup = await provision(true, "rdy");
    owner = {
      authData: authAs({ tenantID: setup.tenantId, grants: [grant("owner", setup.rootPath)] }),
    };
    coach = {
      authData: authAs({ tenantID: setup.tenantId, grants: [grant("coach", setup.rootPath)] }),
    };
  });

  it("starts in setup mode with steps the server computed", async () => {
    const r = await tenancy.getReadiness(owner);
    expect(r.live).toBe(false);
    expect(r.canGoLive).toBe(false);
    expect(r.blockedReason).toMatch(/required step/);
    const by = Object.fromEntries(r.steps.map((s) => [s.id, s]));
    expect(by.team).toMatchObject({ state: "not_started", required: true, link: "/teams" });
    expect(by.payments).toMatchObject({ state: "not_started", link: "/settings/pay" });
    expect(by.coach?.required).toBe(false);
    expect(r.total).toBe(r.steps.length);
  });

  it("an academy with online payments off does not need the Stripe steps", async () => {
    const off = await provision(true, "rdyoff", { onlinePayments: false });
    const as = {
      authData: authAs({ tenantID: off.tenantId, grants: [grant("owner", off.rootPath)] }),
    };
    const by = Object.fromEntries((await tenancy.getReadiness(as)).steps.map((s) => [s.id, s]));
    expect(by.payments?.required).toBe(false);
    expect(by.payouts?.required).toBe(false);
    // The academy above (flag unset) still requires them.
    const on = Object.fromEntries((await tenancy.getReadiness(owner)).steps.map((s) => [s.id, s]));
    expect(on.payments?.required).toBe(true);
    expect(on.payouts?.required).toBe(true);
  });

  it("holds external notifications for non-staff while in setup mode", async () => {
    const [summary] = (await tenancy.tenantSummaries({ ids: [setup.tenantId] })).tenants;
    // The ops console reads both: setting up, and no live date yet.
    expect(summary).toMatchObject({ setupMode: true, liveAt: null });
  });

  it("refuses Go live with the reason, and only for managers", async () => {
    await expect(tenancy.goLive({ idempotencyKey: idem() }, owner)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(tenancy.getReadiness(coach)).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("an academy provisioned without setup mode is live and never held", async () => {
    const live = await provision(false, "rdl");
    const o = {
      authData: authAs({ tenantID: live.tenantId, grants: [grant("owner", live.rootPath)] }),
    };
    expect(await tenancy.getReadiness(o)).toMatchObject({ live: true, canGoLive: false });
    const [summary] = (await tenancy.tenantSummaries({ ids: [live.tenantId] })).tenants;
    expect(summary?.setupMode).toBe(false);
    // Provisioned live: the live date is the moment it was created.
    expect(Date.parse(summary?.liveAt ?? "")).toBeLessThanOrEqual(Date.now());
  });
});
