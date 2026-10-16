import { fromPublicId, withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { closingError, refusedWhileReadOnly } from "../../lib/read-only";
import { endOfYearPlus, financialKeptUntil } from "../../lib/tenant-erasure";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { TenantRow } from "./entities";
import { beginClosing, GRACE_DAYS, nameMatches } from "./erasure";
import { ERASURE_SERVICES, retentionFrom, runErasureSweep } from "./erasure-run";
import { getOrm } from "./orm";
import { RETENTION_DEFAULTS } from "./settings";

/*
 * Closing an academy (docs/policies/tenant-erasure.md): owner-only with the typed name (the
 * fresh step-up is covered by identity/step-up.test.ts), a read-only grace period of 30 days,
 * cancellable by whoever started it; then the sweep starts erasure, every service reports, and
 * the academy is erased — its registry row anonymised, kept rows purged when their date comes.
 */

const DAY = 86_400_000;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const name = `${tag} academy`;
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const admin = authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
  return { ...t, owner, admin, name };
}

const row = async (tenantId: string) =>
  withGlobal(await getOrm(), (em) => em.findOneOrFail(TenantRow, { id: tenantId as never }));

describe("tenant closure", () => {
  it("is refused to an admin, a wrong name and an owner without a fresh step-up", async () => {
    const A = await academy("close");
    const req = { idempotencyKey: idem(), academyName: A.name };
    expect(await code(tenancy.closeAcademy(req, { authData: A.admin }))).toBe("permission_denied");
    expect(
      await code(
        tenancy.closeAcademy(
          { idempotencyKey: idem(), academyName: "nope" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    // A synthetic owner has no session, so no step-up: refused.
    expect(await code(tenancy.closeAcademy(req, { authData: A.owner }))).toBe("permission_denied");
    expect((await row(A.tenantId)).status).not.toBe("closing");
  });

  it("matches the typed name loosely on case and spaces only", () => {
    expect(nameMatches("  elite   SPORTS academy ", "Elite Sports Academy")).toBe(true);
    expect(nameMatches("Elite Sports", "Elite Sports Academy")).toBe(false);
    expect(nameMatches("", "")).toBe(false);
  });

  it("is read-only for 30 days, shown to members and cancellable by the owner", async () => {
    const A = await academy("grace");
    const { closure } = await beginClosing(A.tenantId, "owner", null);
    expect(closure.status).toBe("closing");
    expect((Date.parse(closure.eraseAfter!) - Date.parse(closure.closingAt!)) / DAY).toBe(
      GRACE_DAYS,
    );
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({
      readOnly: true,
      closing: true,
      closed: false,
    });
    const view = await tenancy.closureState({ authData: A.admin });
    expect(view).toMatchObject({ status: "closing", canClose: false, canCancel: false });
    expect(await tenancy.closureState({ authData: A.owner })).toMatchObject({ canCancel: true });

    const back = await tenancy.cancelClosing({ idempotencyKey: idem() }, { authData: A.owner });
    expect(back).toEqual({ status: "active", closingAt: null, eraseAfter: null, source: null });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toMatchObject({
      readOnly: false,
      closing: false,
    });
  });

  it("an operator closure needs a reason and only an operator cancels it", async () => {
    const A = await academy("opclose");
    expect(await code(tenancy.operatorRequestErasure({ tenantId: A.tenantId, reason: " " }))).toBe(
      "invalid_argument",
    );
    const r = await tenancy.operatorRequestErasure({
      tenantId: A.tenantId,
      reason: "Chargeback abuse",
    });
    expect(r).toMatchObject({ status: "closing", source: "operator" });
    expect(await tenancy.closureState({ authData: A.owner })).toMatchObject({
      canCancel: false,
      reason: "Chargeback abuse",
    });
    expect(
      await code(tenancy.cancelClosing({ idempotencyKey: idem() }, { authData: A.owner })),
    ).toBe("permission_denied");
    expect(await tenancy.operatorCancelErasure({ tenantId: A.tenantId })).toMatchObject({
      status: "active",
    });
  });

  it("refuses writes with the closing wording, not the plan prompt", () => {
    expect(refusedWhileReadOnly({ method: "POST", tags: [], readOnly: true })).toBe(true);
    expect(
      refusedWhileReadOnly({ method: "POST", tags: ["read-only-exempt"], readOnly: true }),
    ).toBe(false);
    const e = closingError();
    expect(e.code).toBe("failed_precondition");
    expect(JSON.stringify(e.details)).toContain("tenant_status");
  });
});

describe("tenant erasure", () => {
  it("keeps retention at or above the platform floors", () => {
    expect(retentionFrom({})).toEqual(RETENTION_DEFAULTS);
    expect(
      retentionFrom({
        "privacy.retention.financialYears": 6,
        "privacy.retention.safeguardingAge": 30,
        "privacy.retention.auditYears": 12,
      }),
    ).toEqual({ ...RETENTION_DEFAULTS, safeguardingAge: 30, auditYears: 12 });
  });

  it("counts financial retention from the end of the erasure's year", () => {
    const at = new Date("2026-03-10T08:00:00Z");
    expect(endOfYearPlus(at, 10).toISOString()).toBe("2036-12-31T23:59:59.000Z");
    expect(
      financialKeptUntil({ erasingAt: at, retention: { ...RETENTION_DEFAULTS } }).toISOString(),
    ).toBe("2036-12-31T23:59:59.000Z");
  });

  it("starts after the grace period, locks the academy, and finishes when every service reported", async () => {
    const A = await academy("erase");
    await beginClosing(A.tenantId, "owner", null);
    expect(await tenancy.erasureClearance({ tenantId: A.tenantId })).toMatchObject({
      erasing: false,
    });

    // Not yet: day 29.
    await runErasureSweep(new Date(Date.now() + 29 * DAY));
    expect((await row(A.tenantId)).status).toBe("closing");

    const later = new Date(Date.now() + (GRACE_DAYS + 1) * DAY);
    await runErasureSweep(later);
    expect((await row(A.tenantId)).status).toBe("erasing");
    expect(await tenancy.planState({ tenantId: A.tenantId })).toMatchObject({ closed: true });
    const c = await tenancy.erasureClearance({ tenantId: A.tenantId });
    expect(c).toMatchObject({ erasing: true, retention: RETENTION_DEFAULTS });
    // Too late to cancel.
    expect(await code(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe("ok");
    expect((await row(A.tenantId)).status).toBe("erasing");

    const keptUntil = new Date(later.getTime() + 5 * DAY).toISOString();
    for (const service of ERASURE_SERVICES)
      await tenancy.recordErasureStep({
        tenantId: A.tenantId,
        service,
        phase: "erase",
        deleted: 1,
        anonymised: 0,
        keptTables: service === "commerce" ? ["invoices"] : [],
        retainedTables: [],
        keptUntil: service === "commerce" ? keptUntil : null,
      });
    await runErasureSweep(later);
    const t = await row(A.tenantId);
    expect(t).toMatchObject({ status: "erased", name: "Erased academy", logoUrl: null });
    expect(t.slug.startsWith("erased-")).toBe(true);

    // The commerce step's kept rows: a purge is requested once their date passed, once a day.
    const after = new Date(later.getTime() + 6 * DAY);
    const first = await runErasureSweep(after);
    expect(first.purges).toBeGreaterThanOrEqual(1);
    const steps = await withGlobal(await getOrm(), (em) =>
      em.execute<{ purge_requested_at: Date | null }[]>(
        `SELECT purge_requested_at FROM tenant_erasure_steps WHERE tenant_id = ?::uuid AND service = 'commerce'`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(steps[0]?.purge_requested_at).not.toBeNull();

    const overview = await tenancy.erasureOverview();
    const mine = overview.academies.find((x) => x.tenantId === A.tenantId);
    expect(mine).toMatchObject({ status: "erased", waitingFor: [] });
    expect(mine!.steps.find((s) => s.service === "commerce")).toMatchObject({ status: "kept" });
  });

  it("a blocked service holds the academy in erasing", async () => {
    const A = await academy("blocked");
    await beginClosing(A.tenantId, "operator", "Test");
    const later = new Date(Date.now() + (GRACE_DAYS + 1) * DAY);
    await runErasureSweep(later);
    for (const service of ERASURE_SERVICES)
      await tenancy.recordErasureStep({
        tenantId: A.tenantId,
        service,
        phase: "erase",
        deleted: 0,
        anonymised: 0,
        keptTables: [],
        retainedTables: service === "people" ? ["athletes"] : [],
        keptUntil: null,
      });
    await runErasureSweep(later);
    expect((await row(A.tenantId)).status).toBe("erasing");
  });
});
