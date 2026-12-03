import { SUSPENDED_REASON, TENANT_STATUS_FIELD } from "@academorix/domain";
import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy, wallet } from "~encore/clients";

import { refusedWhileSuspended } from "#lib/read-only";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { TenantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Suspension (row 2.41, gap audit G.4): an operator suspends an academy, the authHandler reads
 * it through planState, and platform/service-kit/read-only.ts refuses every call — reads and writes — with
 * `academy_suspended`, while another academy is untouched. Reinstating restores it.
 */

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Suspend ${label}`,
    slug: testSlug(label),
    name: `Suspend ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code,
  );

const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("academy suspension", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("susa");
    B = await academy("susb");
  });

  it("needs a reason and an existing academy", async () => {
    expect(await code(tenancy.opsSuspendTenant({ id: A.tenantId, reason: "  " }))).toBe(
      "invalid_argument",
    );
    expect(await code(tenancy.opsSuspendTenant({ id: newPublicId("tenant"), reason: "x" }))).toBe(
      "not_found",
    );
  });

  it("suspending flips only that academy's state; a repeat is a no-op", async () => {
    expect(await tenancy.opsSuspendTenant({ id: A.tenantId, reason: "Fraud review" })).toEqual({
      status: "suspended",
      changed: true,
    });
    expect(await tenancy.opsSuspendTenant({ id: A.tenantId, reason: "again" })).toEqual({
      status: "suspended",
      changed: false,
    });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({
      readOnly: false,
      suspended: true,
    });
    expect(await tenancy.planState({ tenantId: B.tenantId })).toEqual({ readOnly: false });
  });

  it("a suspended academy's reads and writes are refused; other academies are unaffected", async () => {
    const s = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      suspended: true,
    });
    const read = await tenancy.context({ authData: s }).catch((x: unknown) => x);
    expect(read).toMatchObject({ code: "failed_precondition", message: SUSPENDED_REASON });
    expect(fields(read)).toEqual([
      { field: TENANT_STATUS_FIELD, message: "academy_suspended" },
      { field: "code", message: "academy_suspended" },
    ]);
    const write = await tenancy
      .saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "North" },
        { authData: s },
      )
      .catch((x: unknown) => x);
    expect(write).toMatchObject({ code: "failed_precondition", message: SUSPENDED_REASON });
    // Tenant B, same moment: reads and writes work.
    await expect(tenancy.context({ authData: B.owner })).resolves.toMatchObject({
      tenant: { id: B.tenantId },
    });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: B.rootScopeId, name: "North" },
        { authData: B.owner },
      ),
    ).resolves.toBeTruthy();
  });

  it("GET /tenancy/suspension answers while suspended; the operator's decision wins (ACA-3186)", async () => {
    const s = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      suspended: true,
    });
    expect(await tenancy.academySuspension({ authData: s })).toEqual({
      suspended: true,
      cause: "operator",
      unpaidSince: null,
      canPay: false,
    });
    expect(await tenancy.academySuspension({ authData: B.owner })).toEqual({
      suspended: false,
      cause: null,
      unpaidSince: null,
      canPay: false,
    });
  });

  it("GET /tenancy/suspension fails closed when the academy's row can't be read", async () => {
    const ghost = newPublicId("tenant");
    const s = authAs({ tenantID: ghost, grants: [grant("owner", "ghost")] });
    const e = await tenancy.academySuspension({ authData: s }).catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toContainEqual({ field: "code", message: "tenancy_suspension_unknown" });
  });

  it("services without the read-only guard (suspendedGuard) refuse a suspended academy too", async () => {
    const s = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      suspended: true,
    });
    const read = await wallet.listPasses({ authData: s }).catch((x: unknown) => x);
    expect(read).toMatchObject({ code: "failed_precondition", message: SUSPENDED_REASON });
    expect(fields(read)).toEqual([
      { field: TENANT_STATUS_FIELD, message: "academy_suspended" },
      { field: "code", message: "academy_suspended" },
    ]);
    await expect(wallet.listPasses({ authData: B.owner })).resolves.toMatchObject({ items: [] });
  });

  it("the guard's rule: every method while suspended, the ways out and child safety excepted", () => {
    expect(refusedWhileSuspended({ tags: [], tenantStatus: "suspended" })).toBe(true);
    expect(refusedWhileSuspended({ tags: [], tenantStatus: undefined })).toBe(false);
    expect(refusedWhileSuspended({ tags: [], tenantStatus: "active" })).toBe(false);
    expect(refusedWhileSuspended({ tags: ["read-only-exempt"], tenantStatus: "suspended" })).toBe(
      false,
    );
    // Owner decision 2026-11-14: a suspended academy keeps its child-safety acts and their reads.
    expect(refusedWhileSuspended({ tags: ["safety-always"], tenantStatus: "suspended" })).toBe(
      false,
    );
    expect(
      refusedWhileSuspended({ tags: ["safety-read"], tenantStatus: "suspended", method: "GET" }),
    ).toBe(false);
    expect(
      refusedWhileSuspended({ tags: ["safety-read"], tenantStatus: "suspended", method: "POST" }),
    ).toBe(true);
  });

  it("reinstating restores the academy; only a suspended one can be reinstated", async () => {
    expect(await tenancy.opsReinstateTenant({ id: A.tenantId, reason: "Cleared" })).toEqual({
      status: "active",
      changed: true,
    });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
    expect(await tenancy.opsReinstateTenant({ id: A.tenantId, reason: "again" })).toEqual({
      status: "active",
      changed: false,
    });
  });

  it("only an active academy can be suspended", async () => {
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.nativeUpdate(TenantRow, { id: B.tenantId as never }, { status: "closing" }),
    );
    expect(await code(tenancy.opsSuspendTenant({ id: B.tenantId, reason: "x" }))).toBe(
      "failed_precondition",
    );
    await withGlobal(orm, (em) =>
      em.nativeUpdate(TenantRow, { id: B.tenantId as never }, { status: "active" }),
    );
  });
});
