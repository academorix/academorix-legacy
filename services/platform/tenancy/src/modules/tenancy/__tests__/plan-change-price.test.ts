import { withTenant } from "@academorix/db";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { fakeStripeBilling } from "../../../__tests__/fake-stripe-billing";
import { getOrm } from "../../../database/orm";
import { overridePriceClock } from "../actions/plans";

/*
 * Pricing review 2026-11-14. H1: the plan view shows exactly what `subscribeAcademyPlan` charges
 * (a running subscription keeps its pinned price on its plan; any other plan, or a returning
 * academy, pays the version in force). M5: allowances follow the running subscription's pin.
 * M7: a subscription from before price books gets its book and currency when it is re-pinned.
 * Price-book version 4 starts on 2026-11-15; the clock is moved either side of it.
 */

const BEFORE_V4 = new Date("2026-11-10T09:00:00Z");
const AFTER_V4 = new Date("2026-11-16T09:00:00Z");
const at = (d: Date) => overridePriceClock(() => d);

const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Price ${label}`,
    slug: testSlug(label),
    name: `Price ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    country: "AE",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner };
}

type Academy = Awaited<ReturnType<typeof academy>>;

const subscribe = (a: Academy, plan: string, interval: "month" | "year" = "month") =>
  tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan, interval, ...urls },
    { authData: a.owner },
  );

const view = (a: Academy) => tenancy.academyPlan({ authData: a.owner });

const shown = async (a: Academy, plan: string, interval: "month" | "year" = "month") =>
  (await view(a)).prices.find((p) => p.plan === plan && p.interval === interval);

const sql = async (a: Academy, query: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: a.tenantId }, (em) => em.execute(query, params));

const pin = async (a: Academy) =>
  (
    (await sql(a, `SELECT price_book, price_book_version, currency FROM tenant_subscriptions`)) as {
      price_book: string | null;
      price_book_version: number | null;
      currency: string | null;
    }[]
  )[0];

let billing: ReturnType<typeof fakeStripeBilling> | undefined;
afterEach(() => {
  billing?.restore();
  billing = undefined;
});
afterAll(() => overridePriceClock(null));

/** A Pro (or Business) academy subscribed before version 4: its pin is version 3. */
async function subscribedBeforeV4(label: string, plan: "pro" | "business"): Promise<Academy> {
  const a = await academy(label);
  at(BEFORE_V4);
  billing = fakeStripeBilling();
  await subscribe(a, plan);
  billing.restore();
  billing = undefined;
  expect((await pin(a))?.price_book_version).toBe(3);
  return a;
}

describe("the plan view shows what a plan change charges (H1)", () => {
  it("a Pro academy pinned on version 3 choosing Business sees and pays AED 1,099", async () => {
    const a = await subscribedBeforeV4("pcpro", "pro");
    at(AFTER_V4);
    const price = await shown(a, "business");
    expect(price).toMatchObject({ amountMinor: 109_900, currency: "AED", held: false });
    billing = fakeStripeBilling();
    await subscribe(a, "business");
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "business",
      amountMinor: price!.amountMinor,
      currency: price!.currency,
    });
    // The pin moved with the change.
    expect((await pin(a))?.price_book_version).toBe(4);
  });

  it("a returning (cancelled) academy pinned on version 3 sees and pays today's list", async () => {
    const a = await subscribedBeforeV4("pcret", "pro");
    await sql(a, `UPDATE tenant_subscriptions SET status = 'canceled'`);
    at(AFTER_V4);
    for (const interval of ["month", "year"] as const) {
      const price = await shown(a, "business", interval);
      expect(price?.held).toBe(false);
      billing = fakeStripeBilling();
      await subscribe(a, "business", interval);
      expect(billing.calls("price")[0]?.amountMinor).toBe(price?.amountMinor);
      billing.restore();
      billing = undefined;
      await sql(a, `UPDATE tenant_subscriptions SET status = 'canceled'`);
    }
    expect((await shown(a, "business"))?.amountMinor).toBe(109_900);
  });

  it("a Business academy pinned on version 3 keeps AED 799 on Business, marked held", async () => {
    const a = await subscribedBeforeV4("pcbiz", "business");
    at(AFTER_V4);
    expect(await shown(a, "business")).toMatchObject({ amountMinor: 79_900, held: true });
    expect(await shown(a, "pro")).toMatchObject({ amountMinor: 44_900, held: false });
    // Month ↔ year on Business stays on the held price (the view and the charge agree).
    const year = await shown(a, "business", "year");
    billing = fakeStripeBilling();
    await subscribe(a, "business", "year");
    expect(billing.calls("price")[0]?.amountMinor).toBe(year?.amountMinor);
    expect(year?.amountMinor).toBe(66_500 * 12);
  });
});

describe("allowances follow the running subscription's pin (M5)", () => {
  it("version 3 while it stays on its plan; version 4 after a plan change; none on a trial", async () => {
    const trial = await academy("pcm5t");
    expect((await tenancy.planLimits({ authData: trial.owner })).pinnedVersion).toBeNull();
    const a = await subscribedBeforeV4("pcm5", "pro");
    expect((await tenancy.planLimits({ authData: a.owner })).pinnedVersion).toBe(3);
    at(AFTER_V4);
    billing = fakeStripeBilling();
    await subscribe(a, "business");
    expect((await tenancy.planLimits({ authData: a.owner })).pinnedVersion).toBe(4);
  });
});

describe("re-pinning a subscription from before price books (M7)", () => {
  it("sets its book and currency as well as the version", async () => {
    const a = await subscribedBeforeV4("pcm7", "pro");
    await sql(
      a,
      `UPDATE tenant_subscriptions SET price_book = NULL, price_book_version = NULL, currency = NULL`,
    );
    at(AFTER_V4);
    billing = fakeStripeBilling();
    await subscribe(a, "business");
    expect(await pin(a)).toEqual({ price_book: "high", price_book_version: 4, currency: "AED" });
  });
});
