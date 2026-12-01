import { withGlobal } from "@academorix/db";
import { errorCodeOf, FOUNDING_OFFER_DEFAULTS } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { support, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../audit/src/infra/topics";
import { OperatorTenantLogRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

import { db as tenancyDb } from "../../../identity/tenancy/src/infra/database";
import {
  overrideOfferClock,
  recordGrant,
  withOfferLock,
} from "../../../identity/tenancy/src/modules/founding/services/founding-grants.service";
import { overrideFoundingTerms } from "../../../identity/tenancy/src/modules/founding/services/founding-terms.service";

/*
 * The offer clock is fixed here, and the terms pinned to the settings' defaults (12 months free on
 * Pro, 10 places; ACA-2135) so a concurrent settings test never changes them.
 */
const IN_OFFER_WINDOW = new Date("2026-11-20T09:00:00Z");
beforeAll(() => {
  overrideOfferClock(() => IN_OFFER_WINDOW);
  overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS);
});
afterAll(() => {
  overrideOfferClock(null);
  overrideFoundingTerms(null);
});

/*
 * The founding offer in the ops console (L13 review, findings 3 and 5, item 7): an offer invite is
 * recorded in the operator trail (operator, invite id, offer key; no address, name or amount); the
 * academy page shows the offer and whether it prices the academy's market; an operator with the
 * `support` capability sets or clears it, with a reason, audited. Each test gives back the places
 * it took under the cap. Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";

describe("founding offer in the ops console", () => {
  let W: SupportWorld;
  let tenantId: string;

  beforeAll(async () => {
    W = await supportWorld("supfo");
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Offer pilot group",
      slug: testSlug("fopilot"),
      name: "Offer pilot academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      country: "AE",
    });
    tenantId = t.tenantId;
    await tenancy.setAcademyPlan(
      { plan: "pro", status: "trialing" },
      { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    );
  });

  it("an offer invite lands in the operator trail with the invite id and key only", async () => {
    const email = `${testSlug("fotrail")}@example.test`;
    const r = await support.issueAcademyInvite(
      { email, offer: KEY, note: "Oryx pilot" },
      { authData: W.operator },
    );
    try {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorTenantLogRow, {
          tenantId: null,
          action: "academy_invite.offer_granted",
          body: { $like: `%${r.invite.id}%` },
        }),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "action", operatorName: "Sam Support" });
      expect(rows[0]!.body).toContain(KEY);
      expect(rows[0]!.body).not.toContain(email);
      expect(rows[0]!.body).not.toContain("Oryx");
      expect(rows[0]!.body).not.toMatch(/249|AED/);
      // An invite without the offer is not a price grant, but it is an operator write: one
      // plain trail row (the invite id only, never the address or an offer).
      const plainEmail = `${testSlug("foplain")}@example.test`;
      const plain = await support.issueAcademyInvite(
        { email: plainEmail },
        { authData: W.operator },
      );
      const plainRows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorTenantLogRow, { body: { $like: `%${plain.invite.id}%` } }),
      );
      expect(plainRows).toHaveLength(1);
      expect(plainRows[0]).toMatchObject({ kind: "action", action: "academy_invite.issued" });
      expect(plainRows[0]!.body).not.toContain(plainEmail);
      expect(plainRows[0]!.body).not.toContain(KEY);
    } finally {
      await support.revokeAcademyInvite({ id: r.invite.id }, { authData: W.operator });
    }
  });

  it("set and clear: operator + support only, a reason, the page shows it, the trail records it", async () => {
    const as = { authData: W.operator };
    const input = (offer: string | null, reason = "Pilot academy agreed the founding price") => ({
      id: tenantId,
      idempotencyKey: idem(),
      reason,
      offer,
    });
    await expect(
      support.setTenantFoundingOffer(input(KEY), { authData: W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(support.setTenantFoundingOffer(input(KEY, "short"), as)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      support.setTenantFoundingOffer({ ...input(KEY), id: "ten_nope" }, as),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(support.setTenantFoundingOffer(input("free_forever"), as)).rejects.toMatchObject({
      code: "invalid_argument",
    });

    expect((await support.operatorTenant({ id: tenantId }, as)).offer).toBeNull();
    const publish = vi.spyOn(auditRecorded, "publish");
    const set = await support.setTenantFoundingOffer(input(KEY), as);
    // L13 confirming read: the set records the monthly amount during the offer: 0, free.
    const msg = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === tenantId && m.action === "plan.changed");
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offer", after: KEY }),
        expect.objectContaining({ field: "amountMinor", after: 0 }),
        expect.objectContaining({ field: "currency", after: "AED" }),
      ]),
    );
    publish.mockRestore();
    expect(set).toEqual({
      changed: true,
      offer: {
        key: KEY,
        applies: true,
        notApplicable: null,
        lockedUntil: expect.any(String),
        monthly: { amountMinor: 0, currency: "AED" },
        firstChargeAt: set.offer!.lockedUntil,
        firstCheckoutDone: false,
      },
    });
    // The same key again: nothing changes and nothing more is recorded.
    expect(await support.setTenantFoundingOffer(input(KEY), as)).toMatchObject({ changed: false });
    const d = await support.operatorTenant({ id: tenantId }, as);
    expect(d.offer).toEqual(set.offer);
    expect(d.log.filter((e) => e.action === "plan.changed")).toHaveLength(1);

    const cleared = await support.setTenantFoundingOffer(input(null), as);
    expect(cleared).toEqual({ changed: true, offer: null });
    const d2 = await support.operatorTenant({ id: tenantId }, as);
    expect(d2.offer).toBeNull();
    expect(d2.log.filter((e) => e.action === "plan.changed")).toHaveLength(2);
  });

  it("ACA-2135: places used / total; a grant past the places is refused, coded and in the trail", async () => {
    const as = { authData: W.operator };
    const freeAll = async () => {
      await tenancyDb.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
      await tenancyDb.exec`
        UPDATE academy_invites SET revoked_at = now()
         WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
    };
    await freeAll();
    try {
      await expect(support.operatorFoundingPlaces({ authData: W.owner })).rejects.toMatchObject({
        code: "not_found",
      });
      expect(await support.operatorFoundingPlaces(as)).toEqual({
        key: KEY,
        used: 0,
        total: 10,
        full: false,
        plan: "pro",
        freeMonths: 12,
        monthlyPriceMinor: 0,
        noticeDays: 30,
      });
      await withOfferLock(KEY, async (tx) => {
        for (let i = 0; i < 10; i++)
          await recordGrant(tx, {
            key: KEY,
            by: "usr_op",
            tenantId: `ten_fill_${testSlug(`p${i}`)}`,
          });
      });
      expect(await support.operatorFoundingPlaces(as)).toMatchObject({
        used: 10,
        total: 10,
        full: true,
      });
      const reason = "Eleventh academy asked to join the founders";
      const refused = await support
        .setTenantFoundingOffer({ id: tenantId, idempotencyKey: idem(), reason, offer: KEY }, as)
        .catch((e: unknown) => e);
      expect(refused).toMatchObject({ code: "failed_precondition" });
      expect(errorCodeOf((refused as { details?: unknown }).details)).toBe(
        "tenancy_founding_offer_places_full",
      );
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorTenantLogRow, {
          tenantId: tenantId as never,
          action: "founding_offer.refused",
        }),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.body).toContain("All 10 founding academy places are taken");
      expect(rows[0]!.body).toContain(reason);
      // An offer invite past the places: refused and recorded too.
      await expect(
        support.issueAcademyInvite({ email: `${testSlug("fofull")}@example.test`, offer: KEY }, as),
      ).rejects.toMatchObject({ code: "failed_precondition" });
      const inviteRows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorTenantLogRow, { tenantId: null, action: "founding_offer.refused" }),
      );
      expect(inviteRows.length).toBeGreaterThanOrEqual(1);
    } finally {
      await freeAll();
    }
  });
});
