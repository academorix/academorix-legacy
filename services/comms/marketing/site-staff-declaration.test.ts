import { fromPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, marketing } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { auditRecorded } from "../../platform/audit/events";
import { getOrm } from "./orm";
import { onAccountErasedSiteAsks } from "./site-asks-erasure";

/*
 * The staff declaration (finding 49): the person in charge confirms that only adult staff appear on
 * the public page. The server records who (the session) and when (its own clock) as an audit event
 * and as the academy's latest confirmation; the client sends no words; one confirmation per academy
 * per day; the name is read now and is null once the account is erased; another academy never reads
 * it; nothing of it reaches the site document.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const as = (a: AuthData) => ({ authData: a });

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("sdecl");
  B = await opsWorld("sdeclb");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const named = (_a: AuthData, name: string) =>
  vi.spyOn(identity, "contacts").mockImplementation((async (req: { userIds: string[] }) => ({
    contacts: req.userIds.map((userId) => ({ userId, name })),
  })) as never);

describe("confirm the staff declaration", () => {
  it("is not confirmed before anyone confirmed", async () => {
    expect(await marketing.staffDeclarationStatus(as(A.owner))).toEqual({
      confirmed: false,
      confirmedAt: null,
      confirmedByName: null,
    });
  });

  it("records who and when from the session, audits it once a day, and shows the name after", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    named(A.owner, "Olivia Owner");
    const before = Date.now();
    const first = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(Date.parse(first.confirmedAt)).toBeGreaterThanOrEqual(before - 5_000);
    expect(Object.keys(first)).toEqual(["confirmedAt"]);

    const declared = audits.mock.calls
      .map((c) => c[0])
      .filter((m) => m.action === "site.staff_declaration_confirmed");
    expect(declared).toHaveLength(1);
    expect(declared[0]).toMatchObject({
      tenantId: A.tenantId,
      actor: { userId: A.owner.userID },
      target: { type: "site", id: "website" },
    });

    expect(await marketing.staffDeclarationStatus(as(A.owner))).toEqual({
      confirmed: true,
      confirmedAt: first.confirmedAt,
      confirmedByName: "Olivia Owner",
    });

    // The same academy, the same day, another request: the first time stands, nothing more is audited.
    const again = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(again.confirmedAt).toBe(first.confirmedAt);
    expect(
      audits.mock.calls.filter((c) => c[0].action === "site.staff_declaration_confirmed"),
    ).toHaveLength(1);
    // The same key replays the same answer.
    const key = idem();
    const one = await marketing.confirmStaffDeclaration({ idempotencyKey: key }, as(A.owner));
    const two = await marketing.confirmStaffDeclaration({ idempotencyKey: key }, as(A.owner));
    expect(two).toEqual(one);
  });

  it("a next day's confirmation records again, by whoever confirms", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const orm = await getOrm();
    // Yesterday's confirmation, as the table would hold it.
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_staff_declarations SET confirmed_at = now() - interval '2 days'
          WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    const next = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.owner));
    expect(Date.now() - Date.parse(next.confirmedAt)).toBeLessThan(60_000);
    expect(
      audits.mock.calls.filter((c) => c[0].action === "site.staff_declaration_confirmed"),
    ).toHaveLength(1);
  });

  it("answers permission_denied to a member who may not edit the site, and records nothing", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    expect(
      await code(marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(A.coach))),
    ).toBe("permission_denied");
    expect(await code(marketing.staffDeclarationStatus(as(A.coach)))).toBe("permission_denied");
    expect(audits).not.toHaveBeenCalled();
  });

  it("another academy never reads or shares it", async () => {
    expect(await marketing.staffDeclarationStatus(as(B.owner))).toMatchObject({
      confirmed: false,
      confirmedAt: null,
    });
    const b = await marketing.confirmStaffDeclaration({ idempotencyKey: idem() }, as(B.owner));
    const a = await marketing.staffDeclarationStatus(as(A.owner));
    expect(a.confirmedAt).not.toBe(b.confirmedAt);
    expect(await marketing.staffDeclarationStatus(as(B.owner))).toMatchObject({
      confirmed: true,
      confirmedAt: b.confirmedAt,
    });
  });

  it("an erased account is no longer named; the confirmation stands", async () => {
    named(A.owner, "Olivia Owner");
    expect((await marketing.staffDeclarationStatus(as(A.owner))).confirmedByName).toBe(
      "Olivia Owner",
    );
    await onAccountErasedSiteAsks({ version: 1, userId: A.owner.userID });
    const after = await marketing.staffDeclarationStatus(as(A.owner));
    expect(after.confirmed).toBe(true);
    expect(after.confirmedByName).toBeNull();
    // At-least-once delivery: again changes nothing.
    await onAccountErasedSiteAsks({ version: 1, userId: A.owner.userID });
    expect((await marketing.staffDeclarationStatus(as(A.owner))).confirmed).toBe(true);
  });
});
