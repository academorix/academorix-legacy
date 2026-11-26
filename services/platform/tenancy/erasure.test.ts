import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { TenantRow } from "./entities";
import { erasureDue, exitDeadline, exitEraseAfter, GRACE_DAYS } from "./erasure";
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

describe("operator exit erasure (ACA-2110, pilot agreement clause 9.3)", () => {
  const DAY = 86_400_000;
  const now = new Date("2027-04-01T00:00:00Z");

  it("keeps the usual grace without an end date, or when the end is recent", () => {
    expect(exitEraseAfter(now, null).getTime()).toBe(now.getTime() + GRACE_DAYS * DAY);
    expect(exitEraseAfter(now, now).getTime()).toBe(now.getTime() + GRACE_DAYS * DAY);
  });

  it("brings due forward so the 90-day deadline holds, never sooner than a day", () => {
    const ended = new Date("2027-03-14T00:00:00Z");
    const after = exitEraseAfter(now, ended);
    expect(after.getTime()).toBe(ended.getTime() + 60 * DAY);
    expect(after.getTime()).toBeLessThanOrEqual(exitDeadline(ended).getTime() - 30 * DAY);
    const long = new Date("2026-12-01T00:00:00Z");
    expect(exitEraseAfter(now, long).getTime()).toBe(now.getTime() + DAY);
  });

  it("refuses an end date in the future; reports progress by service name", async () => {
    const A = await academy("opexit");
    expect(
      await code(
        tenancy.operatorRequestErasure({
          tenantId: A.tenantId,
          reason: "Pilot ended",
          endedAt: new Date(Date.now() + 3 * DAY).toISOString(),
        }),
      ),
    ).toBe("invalid_argument");
    const ended = new Date(Date.now() - 80 * DAY).toISOString();
    const r = await tenancy.operatorRequestErasure({
      tenantId: A.tenantId,
      reason: "Pilot ended",
      endedAt: ended,
    });
    expect(r.status).toBe("closing");
    const lag = new Date(r.eraseAfter!).getTime() - Date.now();
    expect(lag).toBeGreaterThan(DAY - 60_000);
    expect(lag).toBeLessThan(DAY + 60_000);
    const s = await tenancy.operatorErasureStatus({ tenantId: A.tenantId });
    expect(s.source).toBe("operator");
    expect(s.reported).toEqual([]);
    expect(s.waiting).toEqual([]);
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

  it("the sweep keeps the academy's own retention and VAT period settings (module-prefix reads)", async () => {
    // settings answers only one-segment module prefixes ("tax."): a "tax.vat." read threw, and
    // the sweep never started. The snapshot must carry what the academy set, not the defaults.
    const A = await academy("erasevat");
    const put = (key: string, value: unknown) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key, value },
        { authData: A.owner },
      );
    await put("tax.vat.period", "monthly");
    await put("retention.financial.years", 7);
    await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: A.owner },
    );
    await withGlobal(await getOrm(), async (em) => {
      const row = await em.findOneOrFail(TenantRow, { id: A.tenantId as never });
      row.eraseAfter = new Date(Date.now() - 60_000);
      await em.flush();
    });

    await tenancy.erasureSweep();
    const row = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: A.tenantId as never }),
    );
    expect(row.status).toBe("erasing");
    expect(row.retentionVatPeriod).toBe("monthly");
    expect(row.retentionFinancialYears).toBe(7);
  });
});
