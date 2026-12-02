import { withGlobal } from "@academorix/db";
import {
  CODE_CATALOGUE_BOOK,
  PACK_IDS,
  PRICING_CATALOGUE_VERSION,
  PRICING_DECIDED_ON,
  CATALOGUE_CURRENCIES,
  priceBookVersionAt,
  quotedMonthlyMinor,
  type ACADEMY_PLAN_IDS,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, website } from "~encore/clients";

import { idem } from "#lib/testing";
import { catalogueInForce } from "../services/catalogue-resolver.service";
import {
  dubaiMonthStart,
  earliestEffectiveDate,
  effectiveDateProblem,
} from "../functions/catalogue-rule.function";
import { catalogueWire } from "../functions/catalogue-wire.function";
import { getOrm } from "../../../database/orm";
import {
  REASON,
  globalFlag,
  isoFromNow,
  outcome,
  websiteWorld,
  type WebsiteWorld,
} from "../../../__tests__/test-world";

/*
 * The versioned price catalogue, Encore tests, in one sequence (version 1 is imported once): flag off
 * equals the code book, import, the version state machine with the two-operator rule, validation that
 * blocks a bad draft, diff, the Stripe dry run, schedule / cancel, the effective-date switch-over, and
 * the resolver: flag off = code book, flag on = the current version. A site price and a charged price
 * never differ because both read `catalogueInForce` and plan prices are held equal to the price book.
 */

const FLAG = "billing.catalogue.fromRecord";
const STATE = "failed_precondition/website_catalogue_state";
const BLOCKED = "invalid_argument/website_catalogue_blocked";

const codeWire = (left: Record<string, number | null> = {}) =>
  JSON.parse(
    JSON.stringify(
      catalogueWire(
        CODE_CATALOGUE_BOOK,
        {
          version: PRICING_CATALOGUE_VERSION,
          decidedOn: PRICING_DECIDED_ON,
          source: "code",
          effectiveAt: null,
        },
        left,
      ),
    ),
  );

/** Move a scheduled version's effective date (a test stand-in for time passing). */
async function moveEffective(version: number, to: Date) {
  await withGlobal(await getOrm(), async (em) => {
    await em
      .getConnection()
      .execute("UPDATE website_catalogue_versions SET effective_at = ? WHERE version = ?", [
        to,
        version,
      ]);
  });
}

describe("price catalogue", () => {
  let W: WebsiteWorld;
  const pack = PACK_IDS[0]!;

  beforeAll(async () => {
    W = await websiteWorld();
    await globalFlag(FLAG, null);
  });
  afterAll(async () => {
    await globalFlag(FLAG, null);
  });

  it("the flag is off by default; the public catalogue is exactly the price book (no copy of numbers)", async () => {
    expect(await config.capabilityFlag({ key: FLAG }, { authData: W.a })).toMatchObject({
      on: false,
    });
    const pub = await website.publicWebsiteCatalogue();
    expect(pub.cacheControl).toBe("public, max-age=60");
    const { cacheControl: _c, signup, ...body } = JSON.parse(JSON.stringify(pub));
    void _c;
    // ACA-2135: the sign-up policy rides along (the Ops setting, off by default: open).
    expect(signup).toEqual({ inviteOnly: false });
    const places = Object.fromEntries(pub.foundingOffers.map((o) => [o.key, o.placesLeft]));
    expect(body).toEqual(codeWire(places));
    expect(pub.source).toBe("code");
    expect(pub.version).toBe(PRICING_CATALOGUE_VERSION);
    expect(pub.decidedOn).toBe(PRICING_DECIDED_ON);
    expect(pub.currencies).toEqual(["AED", "SAR", "USD"]);
    // Plans: the charged price (price book) in every currency, two-decimal strings per locale.
    const v = priceBookVersionAt(new Date()).version;
    for (const plan of pub.plans)
      for (const c of CATALOGUE_CURRENCIES) {
        expect(plan.monthly![c]!.amountMinor).toBe(
          quotedMonthlyMinor(
            { book: "high", version: v, currency: c },
            plan.id as (typeof ACADEMY_PLAN_IDS)[number],
          ),
        );
        expect(plan.monthly![c]!.formatted.en).toMatch(/\d\.\d\d$|\d,\d\d/);
      }
    // The public answer has no operator or person data.
    expect(JSON.stringify(pub)).not.toMatch(/usr_|createdBy|approvedBy/);
  });

  it("nothing exists until an operator imports version 1 (never silently)", async () => {
    const o = await website.websiteCatalogue({ authData: W.reader });
    expect(o).toMatchObject({
      flagOn: false,
      imported: false,
      currentVersion: null,
      versions: [],
      canEdit: false,
    });
    expect(o.inForce).toEqual({
      source: "code",
      version: PRICING_CATALOGUE_VERSION,
      effectiveAt: null,
    });
    expect(
      await outcome(
        website.createWebsiteCatalogueVersion({ idempotencyKey: idem() }, { authData: W.a }),
      ),
    ).toBe("failed_precondition/website_catalogue_not_imported");
    expect(
      await outcome(
        website.importWebsiteCatalogue({ idempotencyKey: idem() }, { authData: W.reader }),
      ),
    ).toBe("not_found/website_not_found");
  });

  it("imports version 1 from the code book as a draft that validates", async () => {
    const v1 = await website.importWebsiteCatalogue({ idempotencyKey: idem() }, { authData: W.a });
    expect(v1).toMatchObject({ version: 1, state: "draft", shownState: "draft", basedOn: null });
    expect(
      await outcome(website.importWebsiteCatalogue({ idempotencyKey: idem() }, { authData: W.a })),
    ).toBe(STATE);
    const d = await website.websiteCatalogueVersion({ version: 1 }, { authData: W.a });
    expect(d.problems).toEqual([]);
    expect(JSON.parse(JSON.stringify(d.content))).toEqual(
      JSON.parse(JSON.stringify(CODE_CATALOGUE_BOOK)),
    );
    expect((await website.websiteCatalogueValidate({ version: 1 }, { authData: W.a })).ok).toBe(
      true,
    );
    // One open draft at a time.
    expect(
      await outcome(
        website.createWebsiteCatalogueVersion({ idempotencyKey: idem() }, { authData: W.a }),
      ),
    ).toBe(STATE);
  });

  it("version 1: submit, a different operator approves with a fresh factor, then it is scheduled", async () => {
    expect(
      (
        await website.submitWebsiteCatalogueVersion(
          { version: 1, idempotencyKey: idem() },
          { authData: W.a },
        )
      ).state,
    ).toBe("submitted");
    expect(
      await outcome(
        website.updateWebsiteCatalogueVersion(
          { version: 1, idempotencyKey: idem(), note: "x" },
          { authData: W.a },
        ),
      ),
    ).toBe(STATE);
    expect(
      await outcome(
        website.approveWebsiteCatalogueVersion(
          { version: 1, idempotencyKey: idem(), reason: REASON },
          { authData: W.a },
        ),
      ),
    ).toBe("permission_denied/website_second_operator_needed");
    expect(
      await outcome(
        website.approveWebsiteCatalogueVersion(
          { version: 1, idempotencyKey: idem(), reason: REASON },
          { authData: W.stale },
        ),
      ),
    ).toBe("permission_denied/operator_step_up_required");
    const ap = await website.approveWebsiteCatalogueVersion(
      { version: 1, idempotencyKey: idem(), reason: REASON },
      { authData: W.b },
    );
    expect(ap).toMatchObject({ state: "approved", approvedBy: W.b.userID });
    // Schedule: a date is required, the 1st of a month at 00:00 Dubai time, at least 30 days away; a fresh factor.
    const sched = (effectiveAt: string, a = W.a) =>
      website.scheduleWebsiteCatalogueVersion(
        { version: 1, idempotencyKey: idem(), reason: REASON, effectiveAt },
        { authData: a },
      );
    const E = earliestEffectiveDate();
    expect(effectiveDateProblem(E)).toBeNull();
    expect(await outcome(sched(""))).toBe("invalid_argument/website_catalogue_invalid");
    expect(await outcome(sched(isoFromNow(-3_600_000)))).toBe(
      "invalid_argument/website_catalogue_invalid",
    );
    expect(await outcome(sched(new Date(E.getTime() + 86_400_000).toISOString()))).toBe(
      "invalid_argument/website_catalogue_invalid",
    );
    expect(await outcome(sched(new Date(E.getTime() + 3_600_000).toISOString()))).toBe(
      "invalid_argument/website_catalogue_invalid",
    );
    const thisMonth = new Date(Date.now() + 4 * 3_600_000);
    expect(
      await outcome(
        sched(dubaiMonthStart(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth()).toISOString()),
      ),
    ).toBe("invalid_argument/website_catalogue_invalid");
    expect(await outcome(sched(E.toISOString(), W.stale))).toBe(
      "permission_denied/operator_step_up_required",
    );
    const s = await sched(E.toISOString());
    expect(s).toMatchObject({
      state: "scheduled",
      shownState: "scheduled",
      scheduledBy: W.a.userID,
    });
    expect(s.effectiveAt).toBe(E.toISOString());
    // Cancel returns it to approved; schedule again.
    expect(
      (
        await website.cancelWebsiteCatalogueSchedule(
          { version: 1, idempotencyKey: idem(), reason: REASON },
          { authData: W.a },
        )
      ).state,
    ).toBe("approved");
    await sched(E.toISOString());
  });

  it("the six publish checks: what is waiting, what fails, and when the version can be published", async () => {
    const before = await website.websiteCatalogueChecks({ version: 1 }, { authData: W.a });
    expect(before.checks.map((c) => c.key)).toEqual([
      "complete",
      "governance",
      "charged",
      "stripe",
      "effective_date",
      "second_operator",
    ]);
    // Version 1 is imported, approved by a second operator and scheduled on an allowed date: all six pass.
    expect(before.checks.every((c) => c.ok && !c.pending)).toBe(true);
    expect(before.canPublish).toBe(true);
    const draftDate = await website.websiteCatalogueChecks(
      { version: 1, effectiveAt: earliestEffectiveDate().toISOString() },
      { authData: W.reader },
    );
    expect(draftDate.checks.find((c) => c.key === "effective_date")!.ok).toBe(true);
    const bad = await website.websiteCatalogueChecks(
      { version: 1, effectiveAt: isoFromNow(86_400_000) },
      { authData: W.reader },
    );
    expect(bad.checks.find((c) => c.key === "effective_date")).toMatchObject({
      ok: false,
      pending: false,
    });
    expect(before.subscribersKeep.length).toBeGreaterThan(2);
    const o = await website.websiteCatalogue({ authData: W.reader });
    expect(o).toMatchObject({ timeZone: "Asia/Dubai", minNoticeDays: 30 });
    expect(o.earliestEffectiveAt).toBe(earliestEffectiveDate().toISOString());
  });

  it("flag off: everything reads the code book, even with a version scheduled or current", async () => {
    await moveEffective(1, new Date(Date.now() - 60_000));
    expect((await website.websiteCatalogue({ authData: W.a })).versions[0]!.shownState).toBe(
      "current",
    );
    const o = await website.websiteCatalogue({ authData: W.a });
    expect(o).toMatchObject({ flagOn: false, currentVersion: 1 });
    expect(o.inForce.source).toBe("code");
    expect((await catalogueInForce()).meta.source).toBe("code");
    expect((await website.publicWebsiteCatalogue()).source).toBe("code");
  });

  it("flag on: the resolver and the public endpoint read the current approved version; flag off again: the code", async () => {
    await globalFlag(FLAG, true);
    const r = await catalogueInForce();
    expect(r.meta).toMatchObject({ source: "record", version: 1 });
    const pub = await website.publicWebsiteCatalogue();
    expect(pub).toMatchObject({ source: "record", version: 1 });
    expect(pub.effectiveAt).not.toBeNull();
    expect(pub.decidedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    // Version 1 IS the code book, so the amounts are identical: switching the flag changed nothing visible.
    expect(pub.plans).toEqual(codeWire().plans);
    expect(pub.addOns).toEqual(codeWire().addOns);
    expect((await website.websiteCatalogue({ authData: W.a })).inForce).toMatchObject({
      source: "record",
      version: 1,
    });
    await globalFlag(FLAG, null);
    expect((await website.publicWebsiteCatalogue()).source).toBe("code");
  });

  it("a draft from the current version: edit by key, diff, a bad draft is blocked, the dry run reports", async () => {
    const d = await website.createWebsiteCatalogueVersion(
      { idempotencyKey: idem() },
      { authData: W.a },
    );
    expect(d).toMatchObject({ version: 2, state: "draft", basedOn: 1 });
    const prices = CODE_CATALOGUE_BOOK.packs[pack].prices;
    const key = `packs.${pack}.prices.${Object.keys(prices)[0]}`;
    const before = Object.values(prices)[0]!;
    expect(
      await outcome(
        website.updateWebsiteCatalogueVersion(
          { version: 2, idempotencyKey: idem(), set: { "packs.nope.prices.AED": 1 } },
          { authData: W.a },
        ),
      ),
    ).toBe("invalid_argument/website_catalogue_invalid");
    expect(
      await outcome(
        website.updateWebsiteCatalogueVersion(
          { version: 2, idempotencyKey: idem(), set: { [key]: 1.5 } },
          { authData: W.a },
        ),
      ),
    ).toBe("invalid_argument/website_catalogue_invalid");
    const u = await website.updateWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), set: { [key]: before + 100 }, note: "Raise one pack" },
      { authData: W.a },
    );
    expect(u.changedKeys).toEqual([key]);
    expect(u.problems).toEqual([]);
    const diff = await website.websiteCatalogueDiff({ version: 2 }, { authData: W.a });
    expect(diff.against).toEqual({ version: 1, source: "record" });
    expect(diff.changes).toEqual([{ key, before, after: before + 100 }]);
    expect(
      (await website.websiteCatalogueDiff({ version: 2, against: 1 }, { authData: W.a })).changes,
    ).toHaveLength(1);

    // Billing reads the record now, so a USD price may change; the AED list price stays equal to
    // ACADEMY_PLANS (the console and landing still read it from code), so this draft is blocked.
    const bad = await website.updateWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), set: { "plans.pro.monthly.AED": 99_900 } },
      { authData: W.a },
    );
    expect(bad.problems.join()).toContain("plan: pro AED price differs from ACADEMY_PLANS");
    expect(
      await outcome(
        website.submitWebsiteCatalogueVersion(
          { version: 2, idempotencyKey: idem() },
          { authData: W.a },
        ),
      ),
    ).toBe(BLOCKED);
    const fix = await website.updateWebsiteCatalogueVersion(
      {
        version: 2,
        idempotencyKey: idem(),
        set: { "plans.pro.monthly.AED": CODE_CATALOGUE_BOOK.plans.pro.monthly.AED },
      },
      { authData: W.a },
    );
    expect(fix.problems).toEqual([]);

    // Stripe: a report only. One changed amount = one new price; the rest is reused.
    const dry = await website.websiteCatalogueStripeDryRun({ version: 2 }, { authData: W.a });
    expect(dry).toMatchObject({
      dryRun: true,
      version: 2,
      comparedWith: 1,
      comparedWithSource: "record",
      create: 1,
    });
    expect(dry.items.filter((i) => i.action === "create")[0]!.lookupKey).toContain("_v2_");
    expect(dry.unchanged).toBe(dry.total - 1);
  });

  it("version 2 goes through submit, a second operator, schedule; the effective date switches what is read", async () => {
    await website.submitWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem() },
      { authData: W.a },
    );
    // Rejecting returns it to the editor with the reason.
    const rej = await website.rejectWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), reason: "Check the pack price again" },
      { authData: W.b },
    );
    expect(rej).toMatchObject({ state: "rejected", rejectionReason: "Check the pack price again" });
    await website.updateWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), note: "Reconsidered" },
      { authData: W.a },
    );
    await website.submitWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem() },
      { authData: W.a },
    );
    await website.approveWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), reason: REASON },
      { authData: W.b },
    );
    // Not before the date of the version already in force.
    const E = earliestEffectiveDate();
    const next = new Date(E.getTime() + 4 * 3_600_000);
    const at = dubaiMonthStart(next.getUTCFullYear(), next.getUTCMonth() + 1);
    // Not a date inside the 30 days of notice.
    expect(
      await outcome(
        website.scheduleWebsiteCatalogueVersion(
          {
            version: 2,
            idempotencyKey: idem(),
            reason: REASON,
            effectiveAt: dubaiMonthStart(
              next.getUTCFullYear(),
              next.getUTCMonth() - 1,
            ).toISOString(),
          },
          { authData: W.a },
        ),
      ),
    ).toBe("invalid_argument/website_catalogue_invalid");
    await website.scheduleWebsiteCatalogueVersion(
      { version: 2, idempotencyKey: idem(), reason: REASON, effectiveAt: at.toISOString() },
      { authData: W.a },
    );

    const prices = CODE_CATALOGUE_BOOK.packs[pack].prices;
    const cur = Object.keys(prices)[0] as "AED" | "SAR" | "USD";
    const packOf = async () =>
      (await website.publicWebsiteCatalogue()).packs.find((p) => p.id === pack)!.prices![cur]!
        .amountMinor;
    await globalFlag(FLAG, true);
    // Before the date: version 1 is still in force.
    expect(await packOf()).toBe(prices[cur]);
    expect(
      (await website.websiteCatalogue({ authData: W.a })).versions.find((v) => v.version === 2)!
        .shownState,
    ).toBe("scheduled");
    // The date passes: version 2 is current, version 1 superseded.
    await moveEffective(2, new Date(Date.now() - 60_000));
    expect(await packOf()).toBe(prices[cur]! + 100);
    const o = await website.websiteCatalogue({ authData: W.a });
    expect(o.versions.map((v) => [v.version, v.shownState])).toEqual([
      [2, "current"],
      [1, "superseded"],
    ]);
    expect(o.inForce).toMatchObject({ source: "record", version: 2 });
    // The flag governs everyone: off, and the code price is back for the site, the resolver and the dry run base.
    await globalFlag(FLAG, null);
    expect(await packOf()).toBe(prices[cur]);
    expect((await catalogueInForce()).meta.source).toBe("code");
    // A current version cannot be cancelled.
    expect(
      await outcome(
        website.cancelWebsiteCatalogueSchedule(
          { version: 2, idempotencyKey: idem(), reason: REASON },
          { authData: W.a },
        ),
      ),
    ).toBe(STATE);
  });

  it("a site price and a charged price never differ: the plan prices of every version equal the price book, with the flag either way", async () => {
    const v = priceBookVersionAt(new Date()).version;
    for (const on of [false, true]) {
      await globalFlag(FLAG, on ? true : null);
      const pub = await website.publicWebsiteCatalogue();
      for (const plan of pub.plans)
        for (const c of CATALOGUE_CURRENCIES)
          expect(plan.monthly![c]!.amountMinor).toBe(
            quotedMonthlyMinor(
              { book: "high", version: v, currency: c },
              plan.id as (typeof ACADEMY_PLAN_IDS)[number],
            ),
          );
      expect(pub.foundingOffers[0]!.lockMonths).toBe(
        CODE_CATALOGUE_BOOK.foundingOffers.founding_2026!.lockMonths,
      );
    }
    await globalFlag(FLAG, null);
  });

  it("history lists each step with version numbers and changed keys, never amounts", async () => {
    const h = await website.websiteCatalogueHistory({ version: 2 }, { authData: W.a });
    expect(h.changes.map((c) => c.action)).toEqual(
      expect.arrayContaining(["created", "edited", "submit", "reject", "approve", "schedule"]),
    );
    expect(h.changes.every((c) => c.version === 2)).toBe(true);
    expect(JSON.stringify(h)).not.toMatch(/\b\d{5,}\b/);
    expect(await outcome(website.websiteCatalogueVersion({ version: 99 }, { authData: W.a }))).toBe(
      "not_found/website_not_found",
    );
  });
});
