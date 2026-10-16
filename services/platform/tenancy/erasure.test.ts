import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";

/* Closing an academy: owner-only, typed name, read-only grace period, cancellable. */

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
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const admin = authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
  return { ...t, owner, admin, name: `${tag} academy` };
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

    const closed = await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: A.owner },
    );
    expect(closed.status).toBe("closing");
    const days = (Date.parse(closed.eraseAfter!) - Date.parse(closed.closingAt!)) / 86_400_000;
    expect(days).toBe(30);
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });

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
