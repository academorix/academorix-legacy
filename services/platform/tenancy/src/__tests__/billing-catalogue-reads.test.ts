import { CODE_CATALOGUE_BOOK, type CatalogueBook } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { afterAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { overrideStoredCatalogue } from "../modules/billing/services/billing-catalogue.service";
import { getOrm } from "../database/orm";
import { overridePriceClock } from "../modules/tenancy/actions/plans.action";

/*
 * ACA-1543: what the plan view quotes and how long a new trial runs follow the stored catalogue.
 * The stored list is injected (`overrideStoredCatalogue`), the way the website service would hand it over.
 */

const DAY_MS = 86_400_000;
const book = (change: (b: CatalogueBook) => void): CatalogueBook => {
  const b = JSON.parse(JSON.stringify(CODE_CATALOGUE_BOOK)) as CatalogueBook;
  change(b);
  return b;
};
const changed = book((b) => {
  (b.plans.pro.monthly as { SAR: number }).SAR = 49_900;
  (b.trial as { days: number }).days = 30;
});
const stored = [
  { version: 1, effectiveAt: "2026-11-15T00:00:00.000Z", book: CODE_CATALOGUE_BOOK },
  { version: 2, effectiveAt: "2026-12-31T20:00:00.000Z", book: changed }, // 1 Jan 2027, 00:00 in Dubai
];

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Catalogue ${label}`,
    slug: testSlug(label),
    name: `Catalogue ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "SAR",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    country: "SA",
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

const proMonth = async (a: Awaited<ReturnType<typeof academy>>) =>
  (await tenancy.academyPlan({ authData: a.owner })).prices.find(
    (p) => p.plan === "pro" && p.interval === "month",
  );

afterAll(() => {
  overrideStoredCatalogue(null);
  overridePriceClock(null);
});

describe("billing reads the stored catalogue", () => {
  it("quotes the code price before a stored version starts and the stored price from its instant", async () => {
    overrideStoredCatalogue(stored);
    const a = await academy("quote");
    overridePriceClock(() => new Date("2026-12-31T19:59:59Z"));
    expect(await proMonth(a)).toMatchObject({ amountMinor: 44_900, currency: "SAR" });
    overridePriceClock(() => new Date("2026-12-31T20:00:00Z"));
    expect(await proMonth(a)).toMatchObject({ amountMinor: 49_900, currency: "SAR" });
  });

  it("with nothing stored, the code is quoted at every date", async () => {
    overrideStoredCatalogue([]);
    const a = await academy("code");
    overridePriceClock(() => new Date("2027-02-01T00:00:00Z"));
    expect(await proMonth(a)).toMatchObject({ amountMinor: 44_900, currency: "SAR" });
  });

  it("a new trial runs for the length in force when it starts", async () => {
    overridePriceClock(null);
    overrideStoredCatalogue([
      { version: 1, effectiveAt: "2026-11-15T00:00:00.000Z", book: changed },
    ]);
    const a = await academy("trial");
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: a.owner });
    const v = await tenancy.academyPlan({ authData: a.owner });
    const days = (new Date(v.trialEndsAt!).getTime() - Date.now()) / DAY_MS;
    expect(Math.round(days)).toBe(30);
    // The length is stored with the trial: the reminders are worked out from it, not from today's catalogue.
    const storedRow = await withTenant(await getOrm(), { tenantID: a.tenantId }, (em) =>
      em.execute<{ trial_days: number | null }[]>(`SELECT trial_days FROM tenant_plans`),
    );
    expect(storedRow[0]!.trial_days).toBe(30);
    // An operator then moves the length back to the code's 15: the running trial keeps its 30.
    overrideStoredCatalogue([
      { version: 1, effectiveAt: "2026-11-15T00:00:00.000Z", book: CODE_CATALOGUE_BOOK },
    ]);
    const after = await withTenant(await getOrm(), { tenantID: a.tenantId }, (em) =>
      em.execute<{ trial_days: number | null }[]>(`SELECT trial_days FROM tenant_plans`),
    );
    expect(after[0]!.trial_days).toBe(30);
  });
});
