import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "#lib/testing";
import type { TenantErasureRequestedV1 } from "../../../../../identity/tenancy/src/infra/topics";
import { ERASED_TABLES, onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";
import { installTestDefinitions, provisionAcademy } from "../../../__tests__/test-fixtures";

/*
 * settings' tenant-erasure handler: `due` hard-deletes the academy's values, history, secrets
 * and data keys (history's append-only trigger lets only this path through); `requested` and
 * `cancelled` change nothing; another academy is untouched; a redelivery is a no-op.
 */

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

async function counts(tenantId: string): Promise<Record<string, number>> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const out: Record<string, number> = {};
    for (const t of ERASED_TABLES) {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`);
      out[t] = r!.n;
    }
    return out;
  });
}

async function seed(a: Academy) {
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "security.password.minLength", value: 12 },
    { authData: a.owner },
  );
  await settings.putValue(
    {
      idempotencyKey: idem(),
      scope: "tenant",
      key: "zztest.provider.credentials",
      value: "erasure-test-value",
    },
    { authData: a.owner },
  );
}

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("era");
  B = await provisionAcademy("erb");
  await seed(A);
  await seed(B);
});

describe("settings tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    const before = await counts(A.tenantId);
    await onTenantErasure(msg(A.tenantId, "requested"));
    await onTenantErasure(msg(A.tenantId, "cancelled"));
    expect(await counts(A.tenantId)).toEqual(before);
    expect(before.scope_values).toBeGreaterThan(0);
    expect(before.value_history).toBeGreaterThan(0);
  });

  it("due erases every settings table for that academy only, and redelivery is a no-op", async () => {
    const otherBefore = await counts(B.tenantId);
    await onTenantErasure(msg(A.tenantId, "due"));
    const zero = Object.fromEntries(ERASED_TABLES.map((t) => [t, 0]));
    expect(await counts(A.tenantId)).toEqual(zero);
    await onTenantErasure(msg(A.tenantId, "due"));
    expect(await counts(A.tenantId)).toEqual(zero);
    expect(await counts(B.tenantId)).toEqual(otherBefore);
  });

  it("history stays append-only outside the erasure path", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.execute(`DELETE FROM value_history`),
      ),
    ).rejects.toThrow(/append-only/);
  });
});
