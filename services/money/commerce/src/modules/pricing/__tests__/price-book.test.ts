import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Row 15.16 / spec 058 E.7: the price-book admin — offers, append-only price versions (publish,
 * schedule, archive), PAYG rate heads and versioned credit rules. `pricing.manage` only; every row
 * stays inside its tenant (RLS + tenant filter), and a selector path outside the caller's academy
 * is refused.
 */

let W: World;
let other: World;
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

let planId: string;
let packId: string;

beforeAll(async () => {
  W = await makeWorld("prb");
  other = await makeWorld("prb2");
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: "Twice weekly",
      cadence: "monthly",
      priceMinor: 60_000,
      currency: "AED",
      description: "",
      active: true,
    },
    { authData: W.finance },
  );
  planId = plan.id;
  const pack = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "session_pack",
      name: "10 sessions",
      description: "",
      priceMinor: 120_000,
      currency: "AED",
      returnWindowDays: null,
      variants: [],
      sessions: 10,
      active: true,
    },
    { authData: W.finance },
  );
  packId = pack.id;
});

describe("price versions", () => {
  it("publishes, numbers and schedules versions; offers show today's and the scheduled one", async () => {
    const v1 = await commerce.publishPriceVersion(
      {
        idempotencyKey: idem(),
        offerId: planId,
        effectiveFrom: day(0),
        priceMinor: 60_000,
        currency: "AED",
        terms: { allowanceMode: "fixed_cycle", sessionsPerCycle: 8 },
        eligibility: { kinds: ["training"] },
      },
      { authData: W.finance },
    );
    expect(v1.id).toMatch(/^prv_/);
    expect(v1.version).toBe(1);
    expect(v1.terms).toMatchObject({ allowanceMode: "fixed_cycle", sessionsPerCycle: 8 });
    expect(v1.eligibility.kinds).toEqual(["training"]);

    const v2 = await commerce.publishPriceVersion(
      {
        idempotencyKey: idem(),
        offerId: planId,
        effectiveFrom: day(30),
        priceMinor: 65_000,
        currency: "AED",
        terms: { allowanceMode: "fixed_cycle", sessionsPerCycle: 8 },
      },
      { authData: W.finance },
    );
    expect(v2.version).toBe(2);

    const { offers } = await commerce.listPricingOffers({ authData: W.finance });
    const plan = offers.find((o) => o.id === planId)!;
    expect(plan.kind).toBe("plan");
    expect(plan.current?.id).toBe(v1.id);
    expect(plan.scheduled.map((v) => v.id)).toEqual([v2.id]);

    const { versions } = await commerce.listPriceVersions(
      { offerId: planId },
      { authData: W.finance },
    );
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("checks terms, money, dates and the offer's currency", async () => {
    const base = { offerId: packId, effectiveFrom: day(0), priceMinor: 100, currency: "AED" };
    await expect(
      commerce.publishPriceVersion(
        { ...base, idempotencyKey: idem(), terms: {} },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/credits/);
    await expect(
      commerce.publishPriceVersion(
        { ...base, idempotencyKey: idem(), terms: { credits: 10 }, priceMinor: 10.5 },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/minor units/);
    await expect(
      commerce.publishPriceVersion(
        { ...base, idempotencyKey: idem(), terms: { credits: 10 }, effectiveFrom: "2000-01-01" },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/past/);
    await expect(
      commerce.publishPriceVersion(
        { ...base, idempotencyKey: idem(), terms: { credits: 10 }, currency: "SAR" },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/currency/);
    const ok = await commerce.publishPriceVersion(
      { ...base, idempotencyKey: idem(), terms: { credits: 10 } },
      { authData: W.finance },
    );
    expect(ok.terms).toEqual({ credits: 10, validityDays: 90 });
  });

  it("replays an Idempotency-Key, archives once and refuses non-pricing staff", async () => {
    const req = {
      idempotencyKey: idem(),
      offerId: packId,
      effectiveFrom: day(1),
      priceMinor: 90_000,
      currency: "AED",
      terms: { credits: 8 },
    };
    const a = await commerce.publishPriceVersion(req, { authData: W.finance });
    const b = await commerce.publishPriceVersion(req, { authData: W.finance });
    expect(b.id).toBe(a.id);

    const archived = await commerce.archivePriceVersion(
      { idempotencyKey: idem(), id: a.id },
      { authData: W.finance },
    );
    expect(archived.archivedAt).not.toBeNull();
    const again = await commerce.archivePriceVersion(
      { idempotencyKey: idem(), id: a.id },
      { authData: W.finance },
    );
    expect(again.archivedAt).toBe(archived.archivedAt);

    await expect(commerce.listPricingOffers({ authData: W.family })).rejects.toThrow();
    await expect(commerce.listPricingOffers({ authData: W.frontDesk })).rejects.toThrow();
    await expect(
      commerce.publishPriceVersion({ ...req, idempotencyKey: idem() }, { authData: W.family }),
    ).rejects.toThrow();
  });
});

describe("PAYG rates and credit rules", () => {
  it("creates a rate with a selector, prices it and archives it", async () => {
    const coach = newPublicId("staff");
    const rate = await commerce.createPaygRate(
      {
        idempotencyKey: idem(),
        name: "Private with coach",
        selector: { kind: "private", scopePath: W.dubai.path, coachId: coach },
      },
      { authData: W.finance },
    );
    expect(rate.id).toMatch(/^prt_/);
    expect(rate.selector).toEqual({
      kind: "private",
      scopePath: W.dubai.path,
      resourceId: null,
      coachId: coach,
    });

    const v = await commerce.publishPriceVersion(
      {
        idempotencyKey: idem(),
        offerId: rate.id,
        effectiveFrom: day(0),
        priceMinor: 25_000,
        currency: "AED",
      },
      { authData: W.finance },
    );
    expect(v.offerKind).toBe("payg");
    expect(v.terms).toEqual({});

    const archived = await commerce.archivePaygRate(
      { idempotencyKey: idem(), id: rate.id },
      { authData: W.finance },
    );
    expect(archived.active).toBe(false);
    await expect(
      commerce.publishPriceVersion(
        {
          idempotencyKey: idem(),
          offerId: rate.id,
          effectiveFrom: day(0),
          priceMinor: 1,
          currency: "AED",
        },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/archived/);
  });

  it("refuses a selector path outside the caller's academy", async () => {
    await expect(
      commerce.createPaygRate(
        { idempotencyKey: idem(), name: "Elsewhere", selector: { scopePath: other.dubai.path } },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/outside your academy/);
    await expect(
      commerce.publishPriceVersion(
        {
          idempotencyKey: idem(),
          offerId: packId,
          effectiveFrom: day(0),
          priceMinor: 1,
          currency: "AED",
          terms: { credits: 1 },
          eligibility: { scopePaths: [other.rootPath] },
        },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/outside your academy/);
  });

  it("versions a credit rule and archives every live version", async () => {
    const r1 = await commerce.publishCreditRule(
      { idempotencyKey: idem(), selector: { kind: "camp" }, units: 2, effectiveFrom: day(0) },
      { authData: W.finance },
    );
    expect(r1.ruleId).toMatch(/^crr_/);
    expect(r1.version).toBe(1);
    const r2 = await commerce.publishCreditRule(
      {
        idempotencyKey: idem(),
        ruleId: r1.ruleId,
        selector: { kind: "camp" },
        units: 3,
        effectiveFrom: day(7),
      },
      { authData: W.finance },
    );
    expect(r2.version).toBe(2);
    await expect(
      commerce.publishCreditRule(
        {
          idempotencyKey: idem(),
          ruleId: newPublicId("creditRule"),
          units: 1,
          effectiveFrom: day(0),
        },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/not found/);
    await expect(
      commerce.publishCreditRule(
        { idempotencyKey: idem(), units: 0, effectiveFrom: day(0) },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/units/);

    const { archived } = await commerce.archiveCreditRule(
      { idempotencyKey: idem(), id: r1.ruleId },
      { authData: W.finance },
    );
    expect(archived).toBe(2);
    const { rules } = await commerce.listCreditRules({ authData: W.finance });
    expect(rules.filter((r) => r.ruleId === r1.ruleId).every((r) => r.archivedAt !== null)).toBe(
      true,
    );
  });
});

describe("tenant isolation", () => {
  it("another academy cannot see, version or archive these rows", async () => {
    const rate = await commerce.createPaygRate(
      { idempotencyKey: idem(), name: "Default PAYG" },
      { authData: W.finance },
    );
    const v = await commerce.publishPriceVersion(
      {
        idempotencyKey: idem(),
        offerId: rate.id,
        effectiveFrom: day(0),
        priceMinor: 5_000,
        currency: "AED",
      },
      { authData: W.finance },
    );
    const rule = await commerce.publishCreditRule(
      { idempotencyKey: idem(), units: 1, effectiveFrom: day(0) },
      { authData: W.finance },
    );

    const { offers } = await commerce.listPricingOffers({ authData: other.finance });
    expect(offers.map((o) => o.id)).not.toContain(rate.id);
    expect(offers.map((o) => o.id)).not.toContain(planId);
    const { versions } = await commerce.listPriceVersions(
      { offerId: rate.id },
      { authData: other.finance },
    );
    expect(versions).toEqual([]);
    const { rules } = await commerce.listCreditRules({ authData: other.finance });
    expect(rules.map((r) => r.ruleId)).not.toContain(rule.ruleId);

    for (const call of [
      () =>
        commerce.publishPriceVersion(
          {
            idempotencyKey: idem(),
            offerId: planId,
            effectiveFrom: day(0),
            priceMinor: 1,
            currency: "AED",
            terms: { allowanceMode: "fixed_cycle", sessionsPerCycle: 1 },
          },
          { authData: other.finance },
        ),
      () =>
        commerce.archivePriceVersion(
          { idempotencyKey: idem(), id: v.id },
          { authData: other.finance },
        ),
      () =>
        commerce.archivePaygRate(
          { idempotencyKey: idem(), id: rate.id },
          { authData: other.finance },
        ),
      () =>
        commerce.archiveCreditRule(
          { idempotencyKey: idem(), id: rule.ruleId },
          { authData: other.finance },
        ),
      () =>
        commerce.publishCreditRule(
          { idempotencyKey: idem(), ruleId: rule.ruleId, units: 2, effectiveFrom: day(0) },
          { authData: other.finance },
        ),
    ])
      await expect(call()).rejects.toThrow(/not found/);
  });

  it("an unwrapped query (no tenant set) sees no price-book rows", async () => {
    const orm = await getOrm();
    const bare = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM payg_rates) + (SELECT COUNT(*) FROM price_versions)
                + (SELECT COUNT(*) FROM credit_rules) AS n`,
      ),
    );
    expect(Number(bare[0]!.n)).toBe(0);
    // And the tenant context sees its own rows.
    const mine = await withTenant(orm, W.owner, (e) =>
      e.execute<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM price_versions`),
    );
    expect(mine[0]!.n).toBeGreaterThan(0);
  });
});
