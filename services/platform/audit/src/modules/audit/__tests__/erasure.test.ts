import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";

/*
 * audit's tenant-erasure handler: the audit log is never erased with the academy (its own
 * retention purges it later) — `due` only records the receipt and `requested` / `cancelled`
 * are no-ops. The handler must not throw.
 */
const A = newPublicId("tenant");

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

describe("audit tenant erasure", () => {
  it("requested, cancelled and due all leave the log alone", async () => {
    await expect(onTenantErasure(msg(A, "requested"))).resolves.toBeUndefined();
    await expect(onTenantErasure(msg(A, "cancelled"))).resolves.toBeUndefined();
    await expect(onTenantErasure(msg(A, "due"))).resolves.toBeUndefined();
    await expect(onTenantErasure(msg(A, "due"))).resolves.toBeUndefined();
  });
});
