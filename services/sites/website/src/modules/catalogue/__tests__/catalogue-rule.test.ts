import {
  ACADEMY_PLAN_IDS,
  CATALOGUE_CURRENCIES,
  CODE_CATALOGUE_BOOK,
  PRICING_CATALOGUE_VERSION,
  PRICING_DECIDED_ON,
  catalogueProblems,
  offerPriceFor,
  priceBookVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  stripeCatalogueObjects,
  type CatalogueBook,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  chargedFromCodeProblems,
  cloneBook,
  dubaiMonthStart,
  earliestEffectiveDate,
  effectiveDateProblem,
  publishChecks,
  stripeDryRunProblems,
  codeBookJson,
  diffBooks,
  setLeaf,
  stripeDryRun,
  structureProblems,
  validateBook,
  versionInForce,
  versionShownState,
} from "../functions/catalogue-rule.function";
import { catalogueWire, formatFixed } from "../functions/catalogue-wire.function";
import { placeholderValues } from "../../promotions/functions/placeholders.function";

/*
 * The versioned price catalogue, pure: the code book validates, a bad draft is blocked by the SAME
 * checks the code has, the diff lists changed keys, the Stripe dry run is a report, the version in
 * force switches on its effective date, and the public wire is the price book (never a copy).
 */

const NOW = new Date("2026-11-20T12:00:00Z");
const book = (): CatalogueBook => cloneBook(codeBookJson());

describe("validation", () => {
  it("the code price book, as stored JSON, is a valid catalogue (version 1 can be imported)", () => {
    expect(structureProblems(codeBookJson())).toEqual([]);
    expect(validateBook(codeBookJson(), NOW)).toEqual([]);
    // The same function the code's own tests run.
    expect(catalogueProblems()).toEqual([]);
  });

  it("key order is irrelevant: a book that came back from jsonb in another key order still validates and diffs clean", () => {
    const reorder = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reorder)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : v;
    const shuffled = reorder(codeBookJson());
    expect(validateBook(shuffled, NOW)).toEqual([]);
    expect(diffBooks(codeBookJson(), shuffled)).toEqual([]);
  });

  it("a malformed catalogue is named before any rule runs", () => {
    expect(structureProblems(null)).not.toEqual([]);
    const b = book() as unknown as Record<string, unknown>;
    delete b.packs;
    expect(structureProblems(b).join()).toContain("packs is missing");
    const c = book();
    (c.plans.pro.monthly as { AED: number }).AED = 449.5;
    expect(structureProblems(c).join()).toContain("whole number");
    const d = book();
    (d.addOns.ads_connector.perPlan.pro as unknown) = { kind: "free" };
    expect(structureProblems(d).join()).toContain("perPlan.pro.kind");
  });

  it("a draft that breaks a governance rule is blocked by the code's own checks (G2: dearer on a higher plan)", () => {
    const b = book();
    // An add-on priced on at least two plans, in one variant: the higher plan may not cost more than a lower one.
    const id = (Object.keys(b.addOns) as (keyof CatalogueBook["addOns"])[]).find(
      (k) =>
        !b.addOns[k].variants &&
        ACADEMY_PLAN_IDS.filter((p) => b.addOns[k].perPlan[p].kind === "price").length > 1,
    );
    expect(id).toBeTruthy();
    const priced = ACADEMY_PLAN_IDS.filter((p) => b.addOns[id!].perPlan[p].kind === "price");
    const top = b.addOns[id!].perPlan[priced[priced.length - 1]!];
    if (top.kind === "price") (top.amount as { AED: number }).AED = 99_999_900;
    const problems = validateBook(b, NOW);
    expect(problems.some((p) => p.startsWith("G2:"))).toBe(true);
    // The very same list the code's own function returns for this book (one set of checks, not a copy).
    expect(problems.filter((p) => !p.startsWith("charged:"))).toEqual(catalogueProblems(b));
  });

  it("billing reads the record: plan prices, founding terms and the trial may differ from the code; the AED list may not", () => {
    const usd = book();
    (usd.plans.pro.monthly as { USD: number }).USD += 100;
    expect(validateBook(usd, NOW)).toEqual([]);
    const f = book();
    (f.foundingOffers.founding_2026 as { maxGrants: number }).maxGrants = 20;
    expect(validateBook(f, NOW)).toEqual([]);
    const t = book();
    (t.trial as { days: number }).days = 30;
    expect(validateBook(t, NOW)).toEqual([]);
    for (const days of [0, 1.5, 91])
      expect(
        validateBook(Object.assign(book(), { trial: { ...book().trial, days } }), NOW).join(),
      ).toContain("whole number of days from 1 to 90");
    // Only the trial's length is read by billing; the plan it runs on is still the code's.
    const tp = book();
    (tp.trial as { plan: string }).plan = "business";
    expect(validateBook(tp, NOW).join()).toContain("only the trial's length may differ");
    // The AED list price stays equal to ACADEMY_PLANS: the console and the landing read it from the code.
    const aed = book();
    (aed.plans.pro.monthly as { AED: number }).AED += 100;
    expect(validateBook(aed, NOW).join()).toContain(
      "plan: pro AED price differs from ACADEMY_PLANS",
    );
  });

  it("the old mode (billing reading the code) still pins prices, offers and the trial to the code", () => {
    const b = book();
    (b.plans.pro.monthly as { USD: number }).USD += 100;
    expect(chargedFromCodeProblems(b, NOW, false).join()).toContain("charged: pro USD");
    const f = book();
    (f.foundingOffers.founding_2026 as { maxGrants: number }).maxGrants = 20;
    expect(chargedFromCodeProblems(f, NOW, false).join()).toContain(
      "founding offer is enforced from its Ops settings",
    );
    const t = book();
    (t.trial as { days: number }).days = 30;
    expect(chargedFromCodeProblems(t, NOW, false).join()).toContain("trial");
    expect(chargedFromCodeProblems(f, NOW, true)).toEqual([]);
  });

  it("an add-on or pack price may change (nothing charges from the code for them yet)", () => {
    const b = book();
    const id = (Object.keys(b.addOns) as (keyof CatalogueBook["addOns"])[]).find((k) =>
      ACADEMY_PLAN_IDS.some((p) => b.addOns[k].perPlan[p].kind === "price"),
    )!;
    const plan = ACADEMY_PLAN_IDS.find((p) => b.addOns[id].perPlan[p].kind === "price")!;
    expect(setLeaf(b, `addOns.${id}.perPlan.${plan}.amount.USD`, 1)).toBeNull();
    expect(setLeaf(b, "packs.sms_ae_500.prices.AED", 9_900)).toBeNull();
    expect(validateBook(b, NOW).filter((p) => p.startsWith("charged:"))).toEqual([]);
  });
});

describe("editing by key", () => {
  it("sets an existing value, refuses an unknown key and a group", () => {
    const b = book();
    expect(setLeaf(b, "packs.sms_ae_500.prices.AED", 9_900)).toBeNull();
    expect(b.packs.sms_ae_500.prices.AED).toBe(9_900);
    expect(setLeaf(b, "packs.sms_ae_500.price.AED", 1)).toContain("not a key");
    expect(setLeaf(b, "packs.nope.prices.AED", 1)).toContain("not a key");
    expect(setLeaf(b, "packs.sms_ae_500.prices", 5)).toContain("group");
  });
});

describe("diff", () => {
  it("lists changed keys with before and after, sorted; arrays compare whole", () => {
    const a = book();
    const b = book();
    (b.packs.sms_ae_500.prices as { AED: number }).AED += 100;
    (b.plans.pro.includedAddOns as unknown as string[]) = [
      ...b.plans.pro.includedAddOns,
      "payroll",
    ];
    const d = diffBooks(a, b);
    expect(d.map((c) => c.key)).toEqual([
      "packs.sms_ae_500.prices.AED",
      "plans.pro.includedAddOns",
    ]);
    expect(d[0]).toEqual({
      key: "packs.sms_ae_500.prices.AED",
      before: CODE_CATALOGUE_BOOK.packs.sms_ae_500.prices.AED!,
      after: CODE_CATALOGUE_BOOK.packs.sms_ae_500.prices.AED! + 100,
    });
    expect(diffBooks(a, book())).toEqual([]);
  });
});

describe("Stripe dry run (a report; nothing here talks to Stripe)", () => {
  it("version 1 against nothing creates everything; the object list is what the code builds", () => {
    const r = stripeDryRun(book(), 1, null);
    const objects = stripeCatalogueObjects(book(), 1);
    expect(r.dryRun).toBe(true);
    expect(r.total).toBe(objects.length);
    expect(r.create).toBe(objects.length);
    expect(r.comparedWith).toBeNull();
    expect(r.items.map((i) => i.lookupKey)).toEqual(objects.map((o) => o.lookupKey));
  });

  it("against the code book, unchanged amounts are reused and a changed one creates a new price under the new lookup key", () => {
    const b = book();
    (b.packs.sms_ae_500.prices as { AED: number }).AED += 100;
    const r = stripeDryRun(b, 2, {
      book: codeBookJson(),
      version: PRICING_CATALOGUE_VERSION,
      source: "code",
    });
    const created = r.items.filter((i) => i.action === "create" && i.object === "price");
    expect(created).toHaveLength(1);
    expect(created[0]!.lookupKey).toContain("sms_ae_500");
    expect(created[0]!.lookupKey).toContain("_v2_");
    expect(created[0]!.previousAmountMinor).toBe(
      CODE_CATALOGUE_BOOK.packs.sms_ae_500.prices.AED ?? null,
    );
    expect(r.comparedWithSource).toBe("code");
    expect(r.unchanged).toBe(r.total - r.create);
    expect(r.create).toBe(1);
  });

  it("the default lookup keys of the code book are unchanged by the version parameter", () => {
    expect(stripeCatalogueObjects().map((o) => o.lookupKey)).toEqual(
      stripeCatalogueObjects(CODE_CATALOGUE_BOOK, PRICING_CATALOGUE_VERSION).map(
        (o) => o.lookupKey,
      ),
    );
  });
});

describe("the version in force (effective-date switch-over)", () => {
  const row = (version: number, state: string, at: string | null) => ({
    version,
    state,
    effectiveAt: at ? new Date(at) : null,
  });
  const rows = [
    row(1, "scheduled", "2026-11-15T00:00:00Z"),
    row(2, "scheduled", "2026-12-01T00:00:00Z"),
    row(3, "approved", null),
    row(4, "draft", null),
  ];

  it("the scheduled version with the latest effective date not after now is current", () => {
    expect(versionInForce(rows, new Date("2026-11-14T23:59:59Z"))).toBeNull();
    expect(versionInForce(rows, new Date("2026-11-20T00:00:00Z"))?.version).toBe(1);
    expect(versionInForce(rows, new Date("2026-12-01T00:00:00Z"))?.version).toBe(2);
    expect(versionInForce(rows, new Date("2027-06-01T00:00:00Z"))?.version).toBe(2);
  });

  it("shown states derive from the clock: scheduled, current, superseded; the rest as stored", () => {
    const at = new Date("2026-12-02T00:00:00Z");
    expect(versionShownState(rows[0]!, rows, at)).toBe("superseded");
    expect(versionShownState(rows[1]!, rows, at)).toBe("current");
    expect(versionShownState(rows[2]!, rows, at)).toBe("approved");
    expect(versionShownState(rows[3]!, rows, at)).toBe("draft");
    expect(versionShownState(rows[1]!, rows, new Date("2026-11-20T00:00:00Z"))).toBe("scheduled");
    expect(versionShownState(rows[0]!, rows, new Date("2026-11-20T00:00:00Z"))).toBe("current");
  });

  it("a cancelled schedule (back to approved) is never in force", () => {
    expect(versionInForce([row(2, "approved", null)], new Date("2030-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("the public catalogue is the price book, not a copy", () => {
  const wire = catalogueWire(
    CODE_CATALOGUE_BOOK,
    {
      version: PRICING_CATALOGUE_VERSION,
      decidedOn: PRICING_DECIDED_ON,
      source: "code",
      effectiveAt: null,
    },
    { founding_2026: 7 },
    NOW,
  );

  it("carries the version, the decision date and every plan monthly / yearly amount per currency", () => {
    expect(wire.version).toBe(PRICING_CATALOGUE_VERSION);
    expect(wire.decidedOn).toBe(PRICING_DECIDED_ON);
    expect(wire.source).toBe("code");
    expect(wire.currencies).toEqual(["AED", "SAR", "USD"]);
    const v = priceBookVersionAt(NOW).version;
    for (const plan of wire.plans)
      for (const c of CATALOGUE_CURRENCIES) {
        const id = plan.id as (typeof ACADEMY_PLAN_IDS)[number];
        const monthly = quotedMonthlyMinor({ book: "high", version: v, currency: c }, id);
        expect(plan.monthly![c]!.amountMinor).toBe(monthly);
        expect(plan.yearly![c]!.amountMinor).toBe(
          quotedPeriodMinor({ book: "high", version: v, currency: c }, id, "year"),
        );
        for (const l of ["en", "ar", "ru"] as const)
          expect(plan.monthly![c]!.formatted[l]).toBe(formatFixed(monthly!, c, l));
      }
  });

  it("formats two decimals per locale (Arabic digits in ar)", () => {
    expect(formatFixed(44_900, "AED", "en")).toMatch(/449\.00/);
    expect(formatFixed(44_900, "USD", "en")).toBe("$449.00");
    expect(formatFixed(5, "AED", "en")).toMatch(/0\.05/);
    expect(formatFixed(44_900, "AED", "ar")).toMatch(/٤٤٩|449/);
  });

  it("founding terms come from the book through offerPriceFor; places left only where a number was given", () => {
    const o = wire.foundingOffers[0]!;
    const offer = CODE_CATALOGUE_BOOK.foundingOffers.founding_2026!;
    expect(o.lockMonths).toBe(offer.lockMonths);
    expect(o.maxGrants).toBe(offer.maxGrants);
    expect(o.placesLeft).toBe(7);
    const aed = offerPriceFor(offer, { book: "high", currency: "AED" });
    expect(o.monthly!.AED!.amountMinor).toBe(aed!.monthlyPriceMinor);
    const none = catalogueWire(
      CODE_CATALOGUE_BOOK,
      { version: 1, decidedOn: null, source: "code", effectiveAt: null },
      {},
      NOW,
    );
    expect(none.foundingOffers[0]!.placesLeft).toBeNull();
  });

  it("the code's Coming wins over a stored version that still says live (the Ads connector, CTO 28 Nov)", () => {
    expect(wire.addOns.find((a) => a.id === "ads_connector")?.launchState).toBe("soon");
    const older = codeBookJson();
    older.addOns.ads_connector.launchState = "live";
    const fromRecord = catalogueWire(
      older,
      { version: 2, decidedOn: null, source: "record", effectiveAt: null },
      {},
      NOW,
    );
    expect(fromRecord.addOns.find((a) => a.id === "ads_connector")?.launchState).toBe("soon");
    // A version may still take an add-on on sale off it: the code's live never overrides that.
    const offSale = codeBookJson();
    offSale.addOns.own_domain.launchState = "soon";
    const taken = catalogueWire(
      offSale,
      { version: 2, decidedOn: null, source: "record", effectiveAt: null },
      {},
      NOW,
    );
    expect(taken.addOns.find((a) => a.id === "own_domain")?.launchState).toBe("soon");
  });

  it("never lists an unlisted add-on and never invents an add-on price", () => {
    expect(wire.addOns.some((a) => a.launchState === "unlisted")).toBe(false);
    const priced: { amountMinor: number | undefined; code: number }[] = [];
    for (const a of wire.addOns) {
      const src = CODE_CATALOGUE_BOOK.addOns[a.id as keyof typeof CODE_CATALOGUE_BOOK.addOns];
      for (const [plan, on] of Object.entries(a.perPlan)) {
        const code = src.perPlan[plan as (typeof ACADEMY_PLAN_IDS)[number]];
        expect(on.kind).toBe(code.kind);
        if (code.kind === "price")
          priced.push({ amountMinor: on.amount!.AED!.amountMinor, code: code.amount.AED });
      }
    }
    for (const row of priced) expect(row.amountMinor).toBe(row.code);
  });
});

describe("placeholders come from the catalogue in force", () => {
  it("{price} and {months} from the founding terms with two decimals; {placesLeft} only with a number", () => {
    const withLeft = placeholderValues(CODE_CATALOGUE_BOOK, "founding_2026", "en", "AED", 6);
    const offer = CODE_CATALOGUE_BOOK.foundingOffers.founding_2026!;
    const price = offerPriceFor(offer, { book: "high", currency: "AED" })!;
    expect(withLeft.price).toBe(formatFixed(price.monthlyPriceMinor, "AED", "en"));
    expect(withLeft.price).toMatch(/\.00$/);
    expect(withLeft.months).toBe(String(offer.lockMonths));
    expect(withLeft.placesLeft).toBe("6");
    for (const none of [null, 0])
      expect(
        placeholderValues(CODE_CATALOGUE_BOOK, "founding_2026", "en", "AED", none),
      ).not.toHaveProperty("placesLeft");
    expect(placeholderValues(CODE_CATALOGUE_BOOK, "unknown_offer", "en", "AED", 3)).toEqual({});
  });

  it("a record version's founding terms feed the placeholders (the same function as the public catalogue)", () => {
    const b = book();
    (b.foundingOffers.founding_2026 as { lockMonths: number }).lockMonths = 18;
    expect(placeholderValues(b, "founding_2026", "en", "AED", 3).months).toBe("18");
  });
});

describe("the effective date: the 1st of a month at 00:00 Dubai time, 30 days or more away", () => {
  const now = new Date("2026-11-20T12:00:00Z");
  it("accepts only a Dubai month start with notice", () => {
    expect(dubaiMonthStart(2027, 0).toISOString()).toBe("2026-12-31T20:00:00.000Z");
    expect(effectiveDateProblem(new Date("2026-12-31T20:00:00Z"), now)).toBeNull(); // 1 Jan 2027, 00:00 Dubai, 41 days
    expect(effectiveDateProblem(new Date("2027-01-01T00:00:00Z"), now)).toContain("1st of a month"); // 04:00 Dubai
    expect(effectiveDateProblem(new Date("2026-12-15T20:00:00Z"), now)).toContain("1st of a month");
    expect(effectiveDateProblem(new Date("2026-11-30T20:00:00Z"), now)).toContain("30 days"); // 1 Dec: 10 days
    expect(effectiveDateProblem(new Date("2026-10-31T20:00:00Z"), now)).toContain("30 days"); // past
  });
  it("offers the earliest allowed date", () => {
    expect(earliestEffectiveDate(now).toISOString()).toBe("2026-12-31T20:00:00.000Z");
    expect(earliestEffectiveDate(new Date("2026-12-01T08:00:00Z")).toISOString()).toBe(
      "2026-12-31T20:00:00.000Z",
    );
    // 30 days after 1 Nov 08:00 UTC is 1 Dec 08:00 UTC, after 1 Dec 00:00 Dubai (30 Nov 20:00 UTC): next month.
    expect(earliestEffectiveDate(new Date("2026-11-01T08:00:00Z")).toISOString()).toBe(
      "2026-12-31T20:00:00.000Z",
    );
    expect(earliestEffectiveDate(new Date("2026-10-31T10:00:00Z")).toISOString()).toBe(
      "2026-11-30T20:00:00.000Z",
    );
  });
});

describe("the six publish checks", () => {
  const now = new Date("2026-11-20T12:00:00Z");
  const base = {
    book: codeBookJson(),
    version: 2,
    submittedBy: "u1",
    approvedBy: null,
    state: "submitted",
    now,
  };
  it("a clean draft waits on the date and the second operator, nothing else", () => {
    const c = publishChecks({ ...base, effectiveAt: null });
    expect(c.map((x) => x.key)).toEqual([
      "complete",
      "governance",
      "charged",
      "stripe",
      "effective_date",
      "second_operator",
    ]);
    expect(c.filter((x) => x.ok).map((x) => x.key)).toEqual([
      "complete",
      "governance",
      "charged",
      "stripe",
    ]);
    expect(c.filter((x) => x.pending).map((x) => x.key)).toEqual([
      "effective_date",
      "second_operator",
    ]);
  });
  it("all six pass with a date and a different approver; the same operator never counts", () => {
    const at = new Date("2026-12-31T20:00:00Z");
    expect(publishChecks({ ...base, approvedBy: "u2", effectiveAt: at }).every((x) => x.ok)).toBe(
      true,
    );
    expect(
      publishChecks({ ...base, approvedBy: "u1", effectiveAt: at }).find(
        (x) => x.key === "second_operator",
      )!.ok,
    ).toBe(false);
  });
  it("a broken book fails the first checks and leaves the rest waiting", () => {
    const b = book();
    delete (b as unknown as Record<string, unknown>).packs;
    const c = publishChecks({ ...base, book: b, effectiveAt: null });
    expect(c[0]!.ok).toBe(false);
    expect(c[0]!.problems.join()).toContain("packs");
    expect(c.slice(1, 4).every((x) => x.pending)).toBe(true);
  });
  it("a failed Stripe dry run blocks: a zero price or a duplicate lookup key", () => {
    expect(stripeDryRunProblems(book(), 2)).toEqual([]);
    const b = book();
    (b.packs.sms_ae_500.prices as { AED: number }).AED = 0;
    expect(stripeDryRunProblems(b, 2).join()).toContain("whole, positive amount");
    expect(validateBook(b, now).join()).toContain("whole, positive amount");
    expect(
      publishChecks({ ...base, book: b, effectiveAt: null }).find((x) => x.key === "stripe")!.ok,
    ).toBe(false);
  });
});
