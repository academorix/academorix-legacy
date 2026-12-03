import { withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { completeStepUp } from "../../../../../../id/identity/src/__tests__/step-up/testing";
import { TenantRow } from "../../../database/entities/entities";
import {
  erasureCancelRefusal,
  erasureDue,
  exitDeadline,
  exitEraseAfter,
  GRACE_DAYS,
} from "../actions/erasure.action";
import { getOrm } from "../../../database/orm";

/*
 * Closing an academy: owner-only, fresh second factor, typed name, read-only grace, cancellable.
 * ACA-3565 (CTO option (a), 3 Dec): with `security.stepUpPolicy` on, a closing that passes confirms
 * for real (`confirmed`), so identity's step-up ledger holds the proof the act claims.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** The stable code of a refusal (`details.fields[code]`), for the cases the coarse code can't tell apart. */
const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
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
  // A real member (ACA-3565): closing is the always-asked `closeAcademy` act, which claims the proof
  // identity's step-up ledger holds, so the owner is a person who can confirm for real. Named, as the
  // synthetic owner was ("Test User"): server-built AuthData, which meets today's guard.
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}-owner`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  const signedIn = authAs({
    tenantID: t.tenantId,
    userID: ownerUser.userId,
    name: "Test owner",
    grants: [grant("owner", t.rootPath)],
  });
  /** A real "Confirm it's you" (identity's shared `completeStepUp`): what closing claims. */
  const confirmed = () => completeStepUp(signedIn);
  // The owner proved a second factor a minute ago with an authenticator app (platform/service-kit/step-up.ts),
  // with no proof in the ledger (the reads and the cancel); `stale` did not recently; `byEmail`
  // confirmed with a code mailed to their own address.
  const owner = {
    ...signedIn,
    secondFactor: "totp" as const,
    secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
  };
  const stale = {
    ...signedIn,
    secondFactor: "totp" as const,
    secondFactorAt: new Date(Date.now() - 3_600_000).toISOString(),
  };
  const byEmail = {
    ...signedIn,
    secondFactor: "email_code" as const,
    secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
  };
  const admin = authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
  return { ...t, owner, confirmed, stale, byEmail, signedIn, admin, name: `${tag} academy` };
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
          { authData: await A.confirmed() },
        ),
      ),
    ).toBe("invalid_argument");
    for (const authData of [A.signedIn, A.stale, A.byEmail])
      expect(
        await code(
          tenancy.closeAcademy({ idempotencyKey: idem(), academyName: A.name }, { authData }),
        ),
      ).toBe("permission_denied");
    expect(await code(tenancy.closureStatus({ authData: A.admin }))).toBe("permission_denied");
    expect(await tenancy.closureStatus({ authData: A.owner })).toMatchObject({ closingAt: null });

    const closed = await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: await A.confirmed() },
    );
    expect(closed.status).toBe("closing");
    const days = (Date.parse(closed.eraseAfter!) - Date.parse(closed.closingAt!)) / 86_400_000;
    expect(days).toBe(30);
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });
    expect(await tenancy.closureStatus({ authData: A.owner })).toEqual(closed);

    const back = await tenancy.cancelClosing({ idempotencyKey: idem() }, { authData: A.owner });
    expect(back).toMatchObject({ status: "active", closingAt: null, eraseAfter: null });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
  });

  it("a code mailed to the owner's own address does not confirm closing, and the refusal says what to turn on", async () => {
    const A = await academy("closemail");
    // The synthetic owner has no authenticator app and no passkey: told to turn one on.
    expect(
      await stable(
        tenancy.closeAcademy(
          { idempotencyKey: idem(), academyName: A.name },
          { authData: A.byEmail },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    // No proof at all, or a stale one, is the plain "confirm again" for someone with a factor and
    // "turn one on" for someone with none; either way the academy is not closed.
    expect(
      await stable(
        tenancy.closeAcademy(
          { idempotencyKey: idem(), academyName: A.name },
          { authData: A.signedIn },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    expect(await tenancy.closureStatus({ authData: A.owner })).toMatchObject({ closingAt: null });
    // The same owner with a fresh authenticator code closes it.
    const closed = await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: await A.confirmed() },
    );
    expect(closed.status).toBe("closing");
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
    // 46 days before `now`: ended + 60 days (2027-04-15) comes before the usual grace ends.
    const ended = new Date("2027-02-14T00:00:00Z");
    const after = exitEraseAfter(now, ended);
    expect(after.getTime()).toBeLessThan(now.getTime() + GRACE_DAYS * DAY);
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

describe("an operator takes back an operator-started closure (ACA-2110)", () => {
  const now = new Date("2027-04-01T00:00:00Z");
  const later = new Date("2027-04-02T00:00:00Z");
  const earlier = new Date("2027-03-31T00:00:00Z");

  it("is allowed only while closing, operator-started and before erase_after", () => {
    const closing = { status: "closing", closureSource: "operator", eraseAfter: later };
    expect(erasureCancelRefusal(closing, now)).toBeNull();
    expect(erasureCancelRefusal({ ...closing, eraseAfter: now }, now)).toBe(
      "tenancy_erasure_past_erase_after",
    );
    expect(erasureCancelRefusal({ ...closing, eraseAfter: earlier }, now)).toBe(
      "tenancy_erasure_past_erase_after",
    );
    expect(erasureCancelRefusal({ ...closing, eraseAfter: null }, now)).toBe(
      "tenancy_erasure_past_erase_after",
    );
    expect(erasureCancelRefusal({ ...closing, closureSource: "owner" }, now)).toBe(
      "tenancy_erasure_owner_started",
    );
    for (const status of ["active", "setup", "erasing", "erased"])
      expect(erasureCancelRefusal({ ...closing, status }, now)).toBe("tenancy_erasure_not_closing");
  });

  it("before erase_after the academy is active again, with its dates cleared", async () => {
    const A = await academy("opcancel");
    await tenancy.operatorRequestErasure({ tenantId: A.tenantId, reason: "Pilot ended" });
    const r = await tenancy.operatorCancelErasure({ tenantId: A.tenantId });
    expect(r).toMatchObject({ status: "active", closingAt: null, eraseAfter: null, changed: true });
    expect(r.source).toBeNull();
    expect(await tenancy.planState({ tenantId: A.tenantId })).toMatchObject({ readOnly: false });
    // Nothing left to take back.
    expect(await stable(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe(
      "tenancy_erasure_not_closing",
    );
  });

  it("after erase_after it is refused, even before the sweep has run, and stays closing", async () => {
    const A = await academy("opcancellate");
    await tenancy.operatorRequestErasure({ tenantId: A.tenantId, reason: "Pilot ended" });
    await withGlobal(await getOrm(), async (em) => {
      const row = await em.findOneOrFail(TenantRow, { id: A.tenantId as never });
      row.eraseAfter = new Date(Date.now() - 60_000);
      await em.flush();
    });
    expect(await code(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe(
      "failed_precondition",
    );
    expect(await stable(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe(
      "tenancy_erasure_past_erase_after",
    );
    const s = await tenancy.operatorErasureStatus({ tenantId: A.tenantId });
    expect(s.status).toBe("closing");
    expect(s.source).toBe("operator");
    // Once the sweep has started erasing, it is no longer a closing academy at all.
    await tenancy.erasureSweep();
    expect(await stable(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe(
      "tenancy_erasure_not_closing",
    );
  });

  it("an owner's own closure is the owner's to cancel", async () => {
    const A = await academy("opcancelowner");
    await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: A.name },
      { authData: await A.confirmed() },
    );
    expect(await stable(tenancy.operatorCancelErasure({ tenantId: A.tenantId }))).toBe(
      "tenancy_erasure_owner_started",
    );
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
        { authData: await X.confirmed() },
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
      { authData: await A.confirmed() },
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
