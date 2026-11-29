import { beforeAll, describe, expect, it } from "vitest";
import { ERROR_CODES } from "@academorix/domain";
import { commerce, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { endedRecently, offerStatus, offerTypeOf } from "../actions/site-offers";

/*
 * Offers on the website (wave 3g): public terms only, never a code or a name; an offer past its end
 * drops out by itself; only pricing or finance staff choose them; another academy's never.
 */

const SENTINEL = "ZZSENTINELzz";
const TODAY = "2026-11-20";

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
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  const discount = (o: {
    name: string;
    code?: string | null;
    kind?: "percent" | "fixed";
    value?: number;
    appliesTo: string[];
    validFrom?: string | null;
    validUntil?: string | null;
    active?: boolean;
    maxRedemptions?: number | null;
    scopePaths?: string[];
    perPayerLimit?: number | null;
    minSubtotalMinor?: number;
  }) =>
    commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: o.name,
        code: o.code ?? null,
        kind: o.kind ?? "fixed",
        value: o.value ?? 6000,
        currency: (o.kind ?? "fixed") === "fixed" ? "AED" : null,
        appliesTo: o.appliesTo,
        validFrom: o.validFrom ?? null,
        validUntil: o.validUntil ?? null,
        maxRedemptions: o.maxRedemptions ?? null,
        perPayerLimit: o.perPayerLimit ?? null,
        minSubtotalMinor: o.minSubtotalMinor ?? 0,
        active: o.active ?? true,
        ...(o.scopePaths ? { sessionEligibility: { scopePaths: o.scopePaths } } : {}),
      },
      { authData: owner },
    );
  const early = await discount({
    name: `Early bird ${SENTINEL}`,
    code: "EARLY-SECRET",
    appliesTo: ["camp"],
    validFrom: "2026-11-01",
    validUntil: "2026-11-30",
  });
  const promo = await discount({
    name: `Pay by term ${SENTINEL}`,
    kind: "percent",
    value: 500,
    appliesTo: ["membership"],
    scopePaths: [t.rootPath],
  });
  const ended = await discount({
    name: "Back to school",
    appliesTo: ["membership"],
    validFrom: "2026-09-01",
    validUntil: "2026-09-15",
  });
  const later = await discount({
    name: "Spring camp",
    appliesTo: ["camp"],
    validFrom: "2027-02-01",
  });
  const off = await discount({ name: "Switched off", appliesTo: ["membership"], active: false });
  const full = await discount({
    name: "Used up",
    appliesTo: ["membership"],
    maxRedemptions: 1,
  });
  const camp = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "camp",
      name: `Winter camp ${SENTINEL}`,
      description: "",
      priceMinor: 60_000,
      currency: "AED",
      returnWindowDays: null,
      variants: [],
      sessions: null,
      active: true,
    },
    { authData: owner },
  );
  const kit = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "kit",
      name: "Kit",
      description: "",
      priceMinor: 10_000,
      currency: "AED",
      returnWindowDays: 14,
      variants: ["S"],
      sessions: null,
      active: true,
    },
    { authData: owner },
  );
  // No code, no per-payer limit, no minimum: the plainest discount, which check-out never applies (SI28).
  const bare = await discount({ name: "Bare early bird", appliesTo: ["camp"] });
  const limited = await discount({ name: "Limited", appliesTo: ["camp"], perPayerLimit: 1 });
  const minimum = await discount({ name: "Minimum", appliesTo: ["camp"], minSubtotalMinor: 5000 });
  return {
    ...t,
    owner,
    coach,
    early,
    promo,
    ended,
    later,
    off,
    full,
    camp,
    kit,
    bare,
    limited,
    minimum,
  };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("soa");
  B = await academy("sob");
});

describe("offer terms (pure)", () => {
  it("a discount for camps only is an early bird; any other is a promotion", () => {
    expect(offerTypeOf(["camp"])).toBe("early_bird");
    expect(offerTypeOf(["camp", "membership"])).toBe("promotion");
    expect(offerTypeOf(["membership"])).toBe("promotion");
    expect(offerTypeOf([])).toBe("promotion");
  });

  it("an offer that ended lately is recent for the days asked, and never when none are", () => {
    expect(endedRecently("2026-11-30", "2026-12-01", 30)).toBe(true);
    expect(endedRecently("2026-11-30", "2026-12-30", 30)).toBe(true);
    expect(endedRecently("2026-11-30", "2026-12-31", 30)).toBe(false);
    expect(endedRecently("2026-11-30", "2026-12-01")).toBe(false);
    expect(endedRecently("2026-11-30", "2026-12-01", 0)).toBe(false);
    expect(endedRecently(null, "2026-12-01", 30)).toBe(false);
  });

  it("a day is live from its first to its last day, upcoming before, ended after", () => {
    const o = { active: true, startsOn: "2026-11-16", endsOn: "2026-11-30" };
    expect(offerStatus(o, "2026-11-15")).toBe("upcoming");
    expect(offerStatus(o, "2026-11-16")).toBe("live");
    expect(offerStatus(o, "2026-11-30")).toBe("live");
    expect(offerStatus(o, "2026-12-01")).toBe("ended");
    expect(offerStatus({ ...o, active: false }, "2026-11-20")).toBe("off");
    expect(offerStatus({ ...o, usedUp: true }, "2026-11-20")).toBe("off");
    expect(offerStatus({ active: true, startsOn: null, endsOn: null }, "2026-11-20")).toBe("live");
    // Switched off or used up wins over past its end: Finance's record is never a "recently ended" offer.
    expect(offerStatus({ ...o, active: false }, "2027-01-01")).toBe("off");
    expect(offerStatus({ ...o, usedUp: true }, "2027-01-01")).toBe("off");
  });
});

describe("today is required (follow-up 47)", () => {
  it("refuses a call without the academy's day, and a malformed one", async () => {
    for (const today of [undefined, "", "2026-1-5", "tomorrow"])
      await expect(
        commerce.siteOffers({ tenantId: A.tenantId, refs: ["sibling"], campRefs: [], today }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("the refusal's error code is in the catalogue", () => {
    expect(ERROR_CODES).toContain("commerce_today_required");
  });
});

describe("siteOffers (public terms, no caller)", () => {
  it("returns the chosen offers as exact terms: no code, no name, no counts", async () => {
    const { offers, camps } = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: ["sibling", A.early.id, A.promo.id],
      campRefs: [A.camp.id],
      today: TODAY,
    });
    expect(offers).toEqual([
      {
        ref: "sibling",
        type: "sibling",
        state: "live",
        siblings: { secondChildBps: 1000, thirdPlusBps: 1500 },
        startsOn: null,
        endsOn: null,
        targets: [],
        scopePaths: [],
      },
      {
        ref: A.early.id,
        type: "early_bird",
        state: "live",
        discount: { kind: "fixed", value: 6000, currency: "AED" },
        startsOn: "2026-11-01",
        endsOn: "2026-11-30",
        targets: ["camp"],
        scopePaths: [],
        // It has a promo code: the site shows its terms but never a price after it (SI28).
        restricted: true,
      },
      {
        ref: A.promo.id,
        type: "promotion",
        state: "live",
        discount: { kind: "percent", value: 500, currency: null },
        startsOn: null,
        endsOn: null,
        targets: ["membership"],
        scopePaths: [A.rootPath],
        // No code either: check-out never applies a code-less discount, so no "after" price (SI28).
        restricted: true,
      },
    ]);
    expect(camps).toEqual([{ ref: A.camp.id, amountMinor: 60_000, currency: "AED" }]);
    const json = JSON.stringify({ offers, camps });
    expect(json).not.toContain(SENTINEL);
    expect(json).not.toContain("EARLY-SECRET");
    expect(json).not.toMatch(/redeem|code|name/i);
  });

  it("an offer past its end, switched off or used up drops out; one that starts later is upcoming", async () => {
    const { offers } = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: [A.ended.id, A.off.id, A.later.id, A.early.id],
      today: TODAY,
    });
    expect(offers.map((o) => [o.ref, o.state])).toEqual(
      expect.arrayContaining([
        [A.later.id, "upcoming"],
        [A.early.id, "live"],
      ]),
    );
    expect(offers).toHaveLength(2);
    // The day after the end, the early bird is gone by itself.
    const after = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: [A.early.id],
      today: "2026-12-01",
    });
    expect(after.offers).toEqual([]);
    // Asked to keep what ended lately (the site's "Recently ended"), it stays, as ended.
    const recent = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: [A.early.id, A.ended.id],
      today: "2026-12-01",
      endedWithinDays: 30,
    });
    expect(recent.offers.map((o) => [o.ref, o.state, o.endsOn])).toEqual([
      [A.early.id, "ended", "2026-11-30"],
    ]);
    // A month and more later, it is gone by itself. Switched off never stays.
    expect(
      (
        await commerce.siteOffers({
          tenantId: A.tenantId,
          refs: [A.early.id, A.off.id],
          today: "2027-01-05",
          endedWithinDays: 30,
        })
      ).offers,
    ).toEqual([]);
  });

  it("only camps are camps: a kit or a plan ref is not one; another academy's refs give nothing", async () => {
    const mixed = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: [],
      campRefs: [A.kit.id, A.camp.id],
      today: TODAY,
    });
    expect(mixed.camps.map((c) => c.ref)).toEqual([A.camp.id]);
    const other = await commerce.siteOffers({
      tenantId: B.tenantId,
      refs: [A.early.id, A.promo.id],
      campRefs: [A.camp.id],
      today: TODAY,
    });
    expect(other).toEqual({ offers: [], camps: [] });
  });

  it("answers nothing for malformed refs", async () => {
    expect(
      await commerce.siteOffers({
        tenantId: A.tenantId,
        refs: ["dsc_", "../x", "pln_zzzzzzzz"],
        campRefs: ["prd_"],
        today: TODAY,
      }),
    ).toEqual({ offers: [], camps: [] });
  });
});

describe("siteOfferChoices (the drawer, as the editor)", () => {
  it("lists every offer with its state and name for finance staff", async () => {
    const r = await commerce.siteOfferChoices({ today: TODAY }, { authData: A.owner });
    expect(r.allowed).toBe(true);
    const by = new Map(r.offers.map((o) => [o.ref, o]));
    expect(by.get("sibling")).toMatchObject({ type: "sibling", status: "live", name: "" });
    expect(by.get(A.early.id)).toMatchObject({ status: "live", type: "early_bird" });
    expect(by.get(A.early.id)?.name).toContain(SENTINEL);
    expect(by.get(A.ended.id)?.status).toBe("ended");
    expect(by.get(A.later.id)?.status).toBe("upcoming");
    expect(by.get(A.off.id)?.status).toBe("off");
    expect(by.get(A.full.id)?.status).toBe("live");
    expect(r.camps).toEqual([
      {
        ref: A.camp.id,
        name: expect.stringContaining(SENTINEL),
        amountMinor: 60_000,
        currency: "AED",
      },
    ]);
    expect(JSON.stringify(r)).not.toContain("EARLY-SECRET");
    // SI28: check-out applies a discount only through a typed code, so every offer is restricted
    // (no "after" price): with a code, a limit or a minimum, and with none of the three.
    for (const d of [A.early, A.later, A.full, A.promo, A.bare, A.limited, A.minimum])
      expect(by.get(d.id)?.restricted, d.id).toBe(true);
  });

  it("a code-less discount with no limit and no minimum reaches the public terms as restricted", async () => {
    const { offers } = await commerce.siteOffers({
      tenantId: A.tenantId,
      refs: [A.bare.id, A.limited.id, A.minimum.id],
      today: TODAY,
    });
    expect(offers.map((o) => [o.ref, o.restricted])).toEqual(
      expect.arrayContaining([
        [A.bare.id, true],
        [A.limited.id, true],
        [A.minimum.id, true],
      ]),
    );
    expect(offers).toHaveLength(3);
  });

  it("staff who may not change offers see the terms of the offers the site names, without a staff name (F70)", async () => {
    // With nothing named on the site they receive no discount's terms at all, live or not.
    const none = await commerce.siteOfferChoices({ today: TODAY }, { authData: A.coach });
    expect(none.allowed).toBe(false);
    expect(none.offers).toEqual([]);
    expect(none.camps).toEqual([]);
    const coach = await commerce.siteOfferChoices(
      {
        today: TODAY,
        refs: [A.early.id, A.later.id, A.ended.id, A.off.id, B.early.id],
        campRefs: [A.camp.id, B.camp.id],
      },
      { authData: A.coach },
    );
    expect(coach.allowed).toBe(false);
    expect(coach.offers.map((o) => o.ref)).toContain(A.early.id);
    expect(coach.offers.every((o) => o.name === "")).toBe(true);
    expect(coach.camps.every((c) => c.name === "")).toBe(true);
    // Only what the site can show (F37) and only what it names: the academy's other live offers
    // (the full one, the sibling rule) are not sent.
    expect(coach.offers.map((o) => o.ref)).toContain(A.later.id);
    expect(coach.offers.map((o) => o.ref)).not.toContain(A.ended.id);
    expect(coach.offers.map((o) => o.ref)).not.toContain(A.off.id);
    expect(coach.offers.map((o) => o.ref)).not.toContain(A.full.id);
    expect(coach.offers.map((o) => o.ref)).not.toContain("sibling");
    expect(coach.offers.every((o) => o.status === "live" || o.status === "upcoming")).toBe(true);
    expect(JSON.stringify(coach)).not.toContain(SENTINEL);
    expect(JSON.stringify(coach)).not.toContain("EARLY-SECRET");
    // Another academy's refs name nothing here.
    expect(coach.offers.map((o) => o.ref)).not.toContain(B.early.id);
    expect(coach.camps.map((c) => c.ref)).not.toContain(B.camp.id);
    const b = await commerce.siteOfferChoices({ today: TODAY }, { authData: B.owner });
    expect(b.offers.map((o) => o.ref)).not.toContain(A.early.id);
    expect(b.camps.map((c) => c.ref)).not.toContain(A.camp.id);
  });
});

describe("siteChoicesAllowed with offers", () => {
  it("pricing or finance staff choose offers and camps; an ended or off one is flagged", async () => {
    const refs = ["sibling", A.early.id, A.ended.id, A.off.id, A.camp.id, B.early.id, B.camp.id];
    const r = await commerce.siteChoicesAllowed({ refs, today: TODAY }, { authData: A.owner });
    expect(r.fees).toBe(true);
    expect(r.allowed).toEqual(["sibling", A.early.id, A.ended.id, A.off.id, A.camp.id]);
    expect(r.unavailable).toEqual(
      expect.arrayContaining([
        { ref: A.ended.id, why: "ended" },
        { ref: A.off.id, why: "off" },
      ]),
    );
    expect(r.unavailable).toHaveLength(2);
  });

  it("says nothing of availability when every choice can be shown", async () => {
    const r = await commerce.siteChoicesAllowed(
      { refs: ["sibling", A.early.id], today: TODAY },
      { authData: A.owner },
    );
    expect(r).toEqual({ allowed: ["sibling", A.early.id], fees: true });
  });

  it("a coach may choose none of them", async () => {
    expect(
      await commerce.siteChoicesAllowed({ refs: ["sibling", A.early.id] }, { authData: A.coach }),
    ).toEqual({ allowed: [], fees: false });
  });
});
