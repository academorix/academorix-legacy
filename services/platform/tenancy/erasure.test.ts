import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { TenantRow } from "./entities";
import { erasureDue } from "./erasure";
import { getOrm } from "./orm";

/* Closing an academy: owner-only, fresh second factor, typed name, read-only grace, cancellable. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const signedIn = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  // The owner proved a second factor a minute ago (lib/step-up.ts); `stale` did not recently.
  const owner = { ...signedIn, secondFactorAt: new Date(Date.now() - 60_000).toISOString() };
  const stale = { ...signedIn, secondFactorAt: new Date(Date.now() - 3_600_000).toISOString() };
  const admin = authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
  return { ...t, owner, stale, signedIn, admin, name: `${tag} academy` };
}

describe("tenant closure", () => {
  it("needs the owner and the typed name, then is read-only for 30 days and cancellable", async () => {
    const A = await academy("close");
    expect(
      await code(
        tenancy.closeAcademy(
          { idempotencyKey: idem(), academyName: A.name },
          { authData: A.admin },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        tenancy.closeAcademy(
          { idempotencyKey: idem(), academyName: "nope" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    for (const authData of [A.signedIn, A.stale])
      expect(
        await code(
          tenancy.closeAcademy({ idempotencyKey: idem(), academyName: A.name }, { authData }),
        ),
      ).toBe("permission_denied");
    expect(await code(tenancy.closureStatus({ authData: A.admin }))).toBe("permission_denied");
    expect(await tenancy.closureStatus({ authData: A.owner })).toMatchObject({ closingAt: null });

    const closed = await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: A.owner },
    );
    expect(closed.status).toBe("closing");
    const days = (Date.parse(closed.eraseAfter!) - Date.parse(closed.closingAt!)) / 86_400_000;
    expect(days).toBe(30);
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });
    expect(await tenancy.closureStatus({ authData: A.owner })).toEqual(closed);

    const back = await tenancy.cancelClosing({ idempotencyKey: idem() }, { authData: A.owner });
    expect(back).toEqual({ status: "active", closingAt: null, eraseAfter: null });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
  });

  it("an operator closure needs a reason", async () => {
    const A = await academy("opclose");
    expect(await code(tenancy.operatorRequestErasure({ tenantId: A.tenantId, reason: " " }))).toBe(
      "invalid_argument",
    );
    const r = await tenancy.operatorRequestErasure({
      tenantId: A.tenantId,
      reason: "Chargeback abuse",
    });
    expect(r.status).toBe("closing");
  });
});

describe("erasure due", () => {
  it("is due only for a closing academy past eraseAfter", () => {
    const now = new Date("2026-11-01T00:00:00Z");
    const past = new Date("2026-10-31T00:00:00Z");
    const future = new Date("2026-11-02T00:00:00Z");
    expect(erasureDue({ status: "closing", eraseAfter: past }, now)).toBe(true);
    expect(erasureDue({ status: "closing", eraseAfter: now }, now)).toBe(true);
    expect(erasureDue({ status: "closing", eraseAfter: future }, now)).toBe(false);
    expect(erasureDue({ status: "closing", eraseAfter: null }, now)).toBe(false);
    expect(erasureDue({ status: "active", eraseAfter: past }, now)).toBe(false);
  });

  it("the sweep moves a lapsed closure to erasing once; it stays read-only and can't be cancelled", async () => {
    const A = await academy("erasedue");
    const B = await academy("erasewait");
    for (const X of [A, B])
      await tenancy.closeAcademy(
        { idempotencyKey: idem(), academyName: X.name },
        { authData: X.owner },
      );
    await withGlobal(await getOrm(), async (em) => {
      const row = await em.findOneOrFail(TenantRow, { id: A.tenantId as never });
      row.eraseAfter = new Date(Date.now() - 60_000);
      await em.flush();
    });
    const status = async (id: string) =>
      withGlobal(
        await getOrm(),
        async (em) => (await em.findOneOrFail(TenantRow, { id: id as never })).status,
      );

    expect((await tenancy.erasureSweep()).due).toBeGreaterThanOrEqual(1);
    expect(await status(A.tenantId)).toBe("erasing");
    expect(await status(B.tenantId)).toBe("closing");
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });

    const back = await tenancy.cancelClosing({ idempotencyKey: idem() }, { authData: A.owner });
    expect(back.status).toBe("erasing");

    await tenancy.erasureSweep();
    expect(await status(A.tenantId)).toBe("erasing");
  });
});
