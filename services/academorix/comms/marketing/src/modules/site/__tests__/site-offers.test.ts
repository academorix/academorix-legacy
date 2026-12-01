import { fromPublicId, withTenant } from "@academorix/db";
import type { PublicSiteDocument, SiteDocumentV2, SiteSectionV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, marketing, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import {
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { chosenFees, dayIn, offerItems, publicOffer, scopeOf } from "../actions/site-offers.action";
import { getOrm } from "../../../database/orm";
import { recordSiteVersion } from "../functions/site-version-store.function";
import { dropSiteData } from "../actions/site-v2.action";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * Offers and the announcement bar on the academy website (wave 3g, boards EditorSectionFees and
 * EditorAnnouncementBar): chosen offers and camps are checked as the caller, shown as public terms
 * in the live data, an offer past its end drops out by itself, and the bar hides itself outside its
 * dates and loses its offer link when the offer is gone.
 */

const SENTINEL = "ZZSENTINELzz";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const message = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { message?: string }).message ?? String(e);
  }
};

interface World extends OpsWorld {
  host: string;
  plan: string;
  camp: string;
  early: string;
  term: string;
  ended: string;
  /** Website rights only: no fees. */
  web: ReturnType<typeof authAs>;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const o = { authData: w.owner };
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: `Staff rate ${SENTINEL}`,
      cadence: "monthly",
      priceMinor: 65_000,
      currency: "AED",
      description: SENTINEL,
      active: true,
    },
    o,
  );
  for (const t of [w.u10, w.u12])
    await tenancy.saveTeam(
      {
        teamId: t.id,
        name: `Team ${SENTINEL}`,
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 12,
        status: "active",
        seasonId: null,
        ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 10 },
        registrationWindow: null,
        plan: { id: plan.id, name: "Plan", price: { amountMinor: 65_000, currency: "AED" } },
        coaches: [],
      },
      o,
    );
  const camp = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "camp",
      name: `Camp ${SENTINEL}`,
      description: "",
      priceMinor: 60_000,
      currency: "AED",
      returnWindowDays: null,
      variants: [],
      sessions: null,
      active: true,
    },
    o,
  );
  const discount = (
    name: string,
    appliesTo: string[],
    validFrom: string | null,
    validUntil: string | null,
    extra: Record<string, unknown> = {},
  ) =>
    commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: `${name} ${SENTINEL}`,
        code: `CODE-${name.toUpperCase().replace(/\W/g, "")}`.slice(0, 20),
        kind: "fixed",
        value: name === "term" ? 10_000 : 6000,
        currency: "AED",
        appliesTo,
        validFrom,
        validUntil,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
        ...extra,
      },
      o,
    );
  const early = await discount("early", ["camp"], dayFromNow(-3), dayFromNow(20));
  const term = await discount("term", ["membership"], null, null, {
    sessionEligibility: { scopePaths: [w.u10.path] },
  });
  const ended = await discount("ended", ["membership"], dayFromNow(-30), dayFromNow(-10));
  return {
    ...w,
    host: `${academy!.slug}.sites.academorix.test`,
    plan: plan.id,
    camp: camp.id,
    early: early.id,
    term: term.id,
    ended: ended.id,
    web: authAs({
      tenantID: w.tenantId,
      grants: [{ ...grant("owner", w.rootPath), role: null, permission: "site.content.edit" }],
    }),
  };
}

const sections = (
  w: World,
  fees: Record<string, unknown> = {},
  items = [w.plan],
  programmes = true,
): SiteSectionV2[] => [
  { id: "hero", kind: "hero", title: { en: "Train like a falcon" }, background: "pattern" },
  ...(programmes
    ? [
        {
          id: "progs",
          kind: "programmes",
          items: [{ ref: w.u10.id, label: { en: "Mini Falcons" } }],
        } as SiteSectionV2,
      ]
    : []),
  {
    id: "fees",
    kind: "fees",
    title: { en: "Offers this term" },
    items: items.map((ref) => ({ ref, label: { en: "Juniors, monthly" } })),
    offers: [
      { ref: "sibling", label: { en: "Sibling offer" } },
      { ref: w.term, label: { en: "Pay by term" } },
      { ref: w.early, label: { en: "Early bird for the winter camp" } },
    ],
    camps: [{ ref: w.camp, label: { en: "Winter camp" } }],
    ...fees,
  } as SiteSectionV2,
];

const doc = (
  w: World,
  over: Partial<SiteDocumentV2> = {},
  fees: Record<string, unknown> = {},
  programmes = true,
): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: sections(w, fees, [w.plan], programmes),
    },
  ],
  seo: {},
  ...over,
});

const instant = (days: number, hour = 9) =>
  new Date(Date.now() + days * 86_400_000 + (hour - 12) * 3_600_000).toISOString();

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("sofa");
  B = await world("sofb");
});

const save = async (w: World, d: SiteDocumentV2, as = w.owner) => {
  const v = await marketing.siteEditorV2({ authData: as });
  return marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: as },
  );
};

describe("offer terms (pure)", () => {
  it("reads what an offer applies to from its kinds and paths", () => {
    expect(scopeOf(["camp"], [])).toBe("camps");
    expect(scopeOf(["membership"], [])).toBe("all");
    expect(scopeOf(["membership", "camp"], [])).toBe("all");
    expect(scopeOf(["membership"], ["a.b"])).toBe("programmes");
    expect(scopeOf(["kit"], [])).toBe("other");
    expect(scopeOf([], [])).toBe("other");
  });

  it("names the academy's day in its own zone", () => {
    const at = new Date("2026-11-30T21:00:00Z");
    expect(dayIn("Asia/Dubai", at)).toBe("2026-12-01");
    expect(dayIn("UTC", at)).toBe("2026-11-30");
  });

  const camps = [{ key: "k_camp", amountMinor: 60_000, currency: "AED" }];
  const early = {
    ref: "dsc_x",
    type: "early_bird" as const,
    state: "live" as const,
    discount: { kind: "fixed" as const, value: 6000, currency: "AED" },
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    targets: ["camp"],
    scopePaths: [],
  };

  it("an early bird names the camp's price only when commerce says check-out gives it, never below zero", () => {
    // No flag (a code-less discount check-out never applies, or an older answer): terms only, no "after" price (SI28).
    expect(publicOffer(early, { programmes: [], camps }).appliesTo).toEqual({
      scope: "camps",
      programmes: [],
      camps: [],
    });
    const open = { ...early, restricted: false };
    expect(publicOffer(open, { programmes: [], camps }).appliesTo).toEqual({
      scope: "camps",
      programmes: [],
      camps: [{ key: "k_camp", listMinor: 60_000, afterMinor: 54_000, currency: "AED" }],
    });
    // A code, a minimum order or a per-payer limit: the terms show, the "after" price does not (SI28).
    expect(
      publicOffer({ ...early, restricted: true }, { programmes: [], camps }).appliesTo,
    ).toEqual({
      scope: "camps",
      programmes: [],
      camps: [],
    });
    const big = { ...open, discount: { kind: "fixed" as const, value: 90_000, currency: "AED" } };
    expect(publicOffer(big, { programmes: [], camps }).appliesTo.camps[0]?.afterMinor).toBe(0);
    const pct = { ...open, discount: { kind: "percent" as const, value: 1000, currency: null } };
    expect(publicOffer(pct, { programmes: [], camps }).appliesTo.camps[0]?.afterMinor).toBe(54_000);
    // A fixed amount never comes off a price in another currency.
    const usd = [{ key: "k_usd", amountMinor: 10_000, currency: "USD" }];
    expect(publicOffer(open, { programmes: [], camps: usd }).appliesTo.camps).toEqual([]);
  });

  it("a limited promotion names the programmes the site shows that sit inside its paths", () => {
    const f = {
      ...early,
      type: "promotion" as const,
      targets: ["membership"],
      scopePaths: ["elite.downtown"],
    };
    const shown = [
      { key: "k_u10", path: "elite.downtown.u10" },
      { key: "k_u12", path: "elite.marina.u12" },
      { key: "k_sib", path: "elite.downtownx.u8" },
    ];
    expect(publicOffer(f, { programmes: shown, camps }).appliesTo).toEqual({
      scope: "programmes",
      programmes: ["k_u10"],
      camps: [],
    });
  });

  it("the sibling rule applies to every group and carries its shares", () => {
    const f = {
      ref: "sibling",
      type: "sibling" as const,
      state: "live" as const,
      siblings: { secondChildBps: 1000, thirdPlusBps: 1500 },
      startsOn: null,
      endsOn: null,
      targets: [],
      scopePaths: [],
    };
    expect(publicOffer(f, { programmes: [], camps })).toMatchObject({
      type: "sibling",
      siblings: { secondChildBps: 1000, thirdPlusBps: 1500 },
      appliesTo: { scope: "all", programmes: [], camps: [] },
    });
  });

  it("keeps the academy's order, its words, and leaves out what commerce no longer lists", () => {
    const facts = new Map([[early.ref, early]]);
    const { offers, camps: items } = offerItems(
      {
        id: "fees",
        kind: "fees",
        items: [],
        offers: [
          { ref: "dsc_gone", label: { en: "Gone" } },
          { ref: early.ref, label: { en: "Early bird" }, description: { en: "Winter camp" } },
        ],
        camps: [
          { ref: "prd_a", label: { en: "Winter camp" } },
          { ref: "prd_gone", label: { en: "Retired camp" } },
        ],
      },
      facts,
      new Map([["prd_a", { amountMinor: 60_000, currency: "AED" }]]),
      new Map(),
      [],
      (r) => `k_${r}`,
    );
    expect(offers.map((o) => o.key)).toEqual(["k_dsc_x"]);
    expect(offers[0]).toMatchObject({
      label: { en: "Early bird" },
      description: { en: "Winter camp" },
    });
    expect(items).toEqual([
      expect.objectContaining({
        key: "k_prd_a",
        fee: { amountMinor: 60_000, currency: "AED", cadence: null },
      }),
    ]);
  });
});

describe("choosing offers (checked as the caller)", () => {
  it("finance staff save offers and camps", async () => {
    const saved = await save(A, doc(A));
    expect(saved.draft.pages[0]?.sections.find((s) => s.kind === "fees")).toMatchObject({
      offers: [{ ref: "sibling" }, { ref: A.term }, { ref: A.early }],
      camps: [{ ref: A.camp }],
    });
  });

  it("an offer that has ended cannot be saved: remove it first", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const bad = doc(
      A,
      {},
      {
        offers: [
          { ref: A.early, label: { en: "Early" } },
          { ref: A.ended, label: { en: "Ended" } },
        ],
      },
    );
    const attempt = marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: bad },
      { authData: A.owner },
    );
    expect(await code(attempt)).toBe("invalid_argument");
    expect(
      await message(
        marketing.saveSiteV2(
          { idempotencyKey: idem(), version: v.version, draft: bad },
          { authData: A.owner },
        ),
      ),
    ).toMatch(/offers\[1\]: this offer has ended\. Remove it to save\./);
  });

  it("another academy's offer or camp is never allowed", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    for (const fees of [
      { offers: [{ ref: B.early, label: { en: "Theirs" } }] },
      { camps: [{ ref: B.camp, label: { en: "Theirs" } }] },
    ])
      expect(
        await code(
          marketing.saveSiteV2(
            { idempotencyKey: idem(), version: v.version, draft: doc(A, {}, fees) },
            { authData: A.owner },
          ),
        ),
      ).toBe("permission_denied");
  });

  it("a record of another kind is no offer or camp", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    expect(
      await code(
        marketing.saveSiteV2(
          {
            idempotencyKey: idem(),
            version: v.version,
            draft: doc(A, {}, { offers: [{ ref: A.plan, label: { en: "A plan" } }] }),
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("someone who edits the words keeps the offers but cannot choose new ones", async () => {
    const v = await marketing.siteEditorV2({ authData: A.web });
    const same = doc(A, {}, { title: { en: "Offers this term, updated" } }, false);
    // Fees as they were: the title changes, nothing else (board: "You can edit the words, not the offers").
    const ok = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: same },
      { authData: A.web },
    );
    expect(ok.version).toBe(v.version + 1);
    const added = doc(
      A,
      {},
      {
        offers: [
          { ref: "sibling", label: { en: "Sibling offer" } },
          { ref: A.term, label: { en: "Pay by term" } },
          { ref: A.early, label: { en: "Early bird for the winter camp" } },
          { ref: A.ended, label: { en: "Another" } },
        ],
      },
      false,
    );
    expect(
      await code(
        marketing.saveSiteV2(
          { idempotencyKey: idem(), version: ok.version, draft: added },
          { authData: A.web },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("the drawer lists the offers for finance staff and closes for everyone else", async () => {
    const r = await marketing.siteOfferChoices({ authData: A.owner });
    expect(r.allowed).toBe(true);
    expect(r.limits).toEqual({ offers: 6, camps: 6 });
    const by = new Map(r.offers.map((o) => [o.ref, o]));
    expect(by.get("sibling")).toMatchObject({ type: "sibling", status: "live" });
    expect(by.get(A.early)).toMatchObject({
      type: "early_bird",
      status: "live",
      appliesTo: { scope: "camps", names: [] },
    });
    expect(by.get(A.term)?.appliesTo.scope).toBe("programmes");
    expect(by.get(A.term)?.appliesTo.names).toHaveLength(1);
    expect(by.get(A.ended)?.status).toBe("ended");
    expect(r.camps.map((c) => c.ref)).toEqual([A.camp]);
    expect(JSON.stringify(r)).not.toMatch(/CODE-/);
    // Staff who may edit the site but not change offers see the terms, read-only, with no staff name.
    const web = await marketing.siteOfferChoices({ authData: A.web });
    expect(web.allowed).toBe(false);
    expect(web.offers.map((o) => o.ref)).toContain(A.early);
    expect(web.offers.every((o) => o.name === "" && o.appliesTo.names.length === 0)).toBe(true);
    expect(web.offers.find((o) => o.ref === A.early)).toMatchObject({
      type: "early_bird",
      status: "live",
      appliesTo: { scope: "camps" },
    });
    expect(JSON.stringify(web)).not.toMatch(/CODE-/);
    const other = await marketing.siteOfferChoices({ authData: B.owner });
    expect(other.offers.map((o) => o.ref)).not.toContain(A.early);
  });
});

describe("the refs a draft names (F70, pure)", () => {
  it("collects offer and camp refs from fees sections only, ignoring anything malformed", () => {
    expect(
      chosenFees({
        pages: [
          {
            sections: [
              {
                kind: "fees",
                offers: [{ ref: "dsc_1" }, { ref: 7 }, null],
                camps: [{ ref: "prd_1" }],
              },
              { kind: "hero" },
              { offers: [{ ref: "dsc_1" }, { ref: "dsc_2" }] },
            ],
          },
          { sections: "nope" },
        ],
      }),
    ).toEqual({ refs: ["dsc_1", "dsc_2"], campRefs: ["prd_1"] });
    expect(chosenFees(null)).toEqual({ refs: [], campRefs: [] });
    expect(chosenFees({ pages: "x" })).toEqual({ refs: [], campRefs: [] });
  });
});

describe("the public live data and the bar", () => {
  let published: SiteDocumentV2;

  it("shows each offer's terms and the camp's price, and nothing a family or finance staff wrote", async () => {
    published = doc(A, {
      announcement: {
        text: { en: "Early bird: winter camp AED 540.00." },
        link: { label: { en: "See the offer" }, href: "/#fees" },
        startsAt: instant(-1),
        endsAt: instant(10),
        offerRef: A.early,
      },
    });
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: published },
      { authData: A.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: A.owner });
    const data = await marketing.siteData({ host: A.host });
    const fees = data.sections.find((s) => s.sectionId === "fees")!;
    expect(fees.offers?.map((o) => o.offer?.type)).toEqual(["sibling", "promotion", "early_bird"]);
    const [sibling, term, early] = fees.offers!;
    expect(sibling!.offer).toMatchObject({
      siblings: { secondChildBps: 1000, thirdPlusBps: 1500 },
      appliesTo: { scope: "all" },
    });
    expect(term!.offer).toMatchObject({
      discount: { kind: "fixed", value: 10_000, currency: "AED" },
      appliesTo: { scope: "programmes" },
    });
    // The programme the offer is limited to is the one the site shows.
    const progs = data.sections.find((s) => s.sectionId === "progs")!;
    expect(term!.offer!.appliesTo.programmes).toEqual([progs.items[0]!.key]);
    expect(early!.offer).toMatchObject({
      type: "early_bird",
      state: "live",
      discount: { kind: "fixed", value: 6000, currency: "AED" },
      endsOn: dayFromNow(20),
    });
    // This early bird has a promo code: check-out gives the camp's price only with the code, so the
    // site shows the terms but no "price after the offer" (SI28).
    expect(early!.offer!.appliesTo.camps).toEqual([]);
    expect(fees.camps![0]).toMatchObject({
      label: { en: "Winter camp" },
      fee: { amountMinor: 60_000, currency: "AED" },
    });
    // The academy's words travel; the records' names, codes, ids never do.
    const json = JSON.stringify(data);
    expect(json).not.toContain(SENTINEL);
    expect(json).not.toMatch(/CODE-|dsc_|prd_|redeem/);
  });

  it("the bar carries its dates and the live offer's key, never the offer's ref", async () => {
    const r = await marketing.resolveSite({ host: A.host, accept: "v2" });
    const bar = (r.site as { announcement: Record<string, unknown> | null }).announcement;
    expect(bar).toMatchObject({
      text: { en: "Early bird: winter camp AED 540.00." },
      startsAt: published.announcement!.startsAt,
      endsAt: published.announcement!.endsAt,
    });
    const data = await marketing.siteData({ host: A.host });
    const early = data.sections
      .find((s) => s.sectionId === "fees")!
      .offers!.find((o) => o.offer?.type === "early_bird")!;
    expect(bar!.offer).toBe(early.key);
    expect(JSON.stringify(r.site)).not.toMatch(/dsc_|offerRef/);
  });

  const endEarly = async (lastDay: string) => {
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        id: A.early,
        name: `early ${SENTINEL}`,
        code: null,
        kind: "fixed",
        value: 6000,
        currency: "AED",
        appliesTo: ["camp"],
        validFrom: dayFromNow(-60),
        validUntil: lastDay,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: A.owner },
    );
    await dropSiteData(A.tenantId);
  };

  it("an offer past its end stays as Recently ended, the bar stays and its link opens the section", async () => {
    await endEarly(dayFromNow(-1));
    const data = await marketing.siteData({ host: A.host });
    const fees = data.sections.find((s) => s.sectionId === "fees")!;
    expect(fees.offers?.map((o) => [o.offer?.type, o.offer?.state])).toEqual([
      ["sibling", "live"],
      ["promotion", "live"],
      ["early_bird", "ended"],
    ]);
    expect(fees.offers![2]!.offer!.endsOn).toBe(dayFromNow(-1));
    const r = await marketing.resolveSite({ host: A.host, accept: "v2" });
    const bar = (r.site as { announcement: Record<string, unknown> | null }).announcement;
    expect(bar).not.toBeNull();
    expect(bar!.offer).toBeUndefined();
  });

  it("a month after its last day an offer drops out by itself", async () => {
    await endEarly(dayFromNow(-45));
    const data = await marketing.siteData({ host: A.host });
    const fees = data.sections.find((s) => s.sectionId === "fees")!;
    expect(fees.offers?.map((o) => o.offer?.type)).toEqual(["sibling", "promotion"]);
  });

  it("a bar scheduled for later or already ended is not on the site", async () => {
    const later = await world("sofc");
    const set = async (startsAt: string, endsAt: string) => {
      const d = doc(later, {
        announcement: {
          text: { en: "Open day on Saturday" },
          link: null,
          startsAt,
          endsAt,
        },
      });
      const v = await marketing.siteEditorV2({ authData: later.owner });
      const saved = await marketing.saveSiteV2(
        { idempotencyKey: idem(), version: v.version, draft: d },
        { authData: later.owner },
      );
      await publishSiteV2(
        { idempotencyKey: idem(), version: saved.version },
        { authData: later.owner },
      );
      return (await marketing.resolveSite({ host: later.host, accept: "v2" }))
        .site as PublicSiteDocument;
    };
    expect((await set(instant(2), instant(9))).announcement).toBeNull();
    expect((await set(instant(-9), instant(-2))).announcement).toBeNull();
    expect((await set(instant(-1), instant(9))).announcement).toMatchObject({
      text: { en: "Open day on Saturday" },
    });
  });
});

describe("the visitor's light and dark switch", () => {
  it("is on in the public view unless the academy turned it off", async () => {
    const W = await world("sofd");
    const publish = async (design: SiteDocumentV2["design"]) => {
      const v = await marketing.siteEditorV2({ authData: W.owner });
      const saved = await marketing.saveSiteV2(
        { idempotencyKey: idem(), version: v.version, draft: doc(W, { design }) },
        { authData: W.owner },
      );
      await publishSiteV2(
        { idempotencyKey: idem(), version: saved.version },
        { authData: W.owner },
      );
      return (
        (await marketing.resolveSite({ host: W.host, accept: "v2" })).site as PublicSiteDocument
      ).design;
    };
    expect(await publish({ preset: "bold", mode: "system" })).toMatchObject({
      visitorThemeSwitch: true,
    });
    expect(
      await publish({ preset: "bold", mode: "system", visitorThemeSwitch: false }),
    ).toMatchObject({ mode: "system", visitorThemeSwitch: false });
  });
});

describe("restoring a version (offers and camps)", () => {
  const recordVersion = async (w: World, d: SiteDocumentV2) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      recordSiteVersion(em, {
        document: d,
        previous: null,
        draftVersion: 1,
        publishedBy: fromPublicId("user", w.owner.userID),
      }),
    );

  const fresh = async (tag: string) => {
    const w = await world(tag);
    await save(w, doc(w));
    return w;
  };

  const restore = async (w: World, as = w.owner) => {
    const top = (await marketing.siteVersions({ authData: as })).versions[0]!;
    const v = await marketing.siteEditorV2({ authData: as });
    return marketing.restoreSiteVersion(
      { idempotencyKey: idem(), id: top.id, version: v.version },
      { authData: as },
    );
  };

  it("a restored version leaves out an ended offer and a camp no longer sold", async () => {
    const C = await fresh("sofr");
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        id: C.camp,
        kind: "camp",
        name: `Camp ${SENTINEL}`,
        description: "",
        priceMinor: 60_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: false,
      },
      { authData: C.owner },
    );
    await recordVersion(
      C,
      doc(
        C,
        {},
        {
          offers: [
            { ref: "sibling", label: { en: "Sibling offer" } },
            { ref: C.term, label: { en: "Pay by term" } },
            { ref: C.ended, label: { en: "Ended" } },
          ],
          camps: [{ ref: C.camp, label: { en: "Winter camp" } }],
        },
      ),
    );
    // At the tip this was a 400 (marketing_that_offer_cannot_be_shown).
    const r = await restore(C);
    expect(r.restored.leftOutRecords).toBe(2);
    const fees = r.draft.pages[0]!.sections.find((s) => s.kind === "fees") as unknown as {
      offers: { ref: string }[];
      camps: { ref: string }[];
    };
    expect(fees.offers.map((o) => o.ref)).not.toContain(C.ended);
    expect(fees.camps).toEqual([]);
  });

  it("website-only staff keep the plans the draft already shows when they restore", async () => {
    const C = await fresh("sofw");
    // No programmes section, as the sibling website-only tests: a team needs teams.view (below).
    // Rule: a restore leaves out what tenancy.siteChoicesAllowed refuses the caller since
    // a2ed501ac0 "feat(sites): the revamp by subject, part 9 of 29: 09-marketing-code-1"; a team
    // needs teams.view there since afb252add6 "feat(tenancy,scheduling,commerce): whitelisted
    // internal reads for the academy website's live data".
    await recordVersion(C, doc(C, {}, {}, false));
    const r = await restore(C, C.web);
    expect(r.restored.leftOutRecords).toBe(0);
    const fees = r.draft.pages[0]!.sections.find((s) => s.kind === "fees") as unknown as {
      items: { ref: string }[];
    };
    // At the tip every fees plan was stripped for a caller without fee rights.
    expect(fees.items.map((i) => i.ref)).toEqual([C.plan]);
  });

  it("website-only staff restoring a version that names a team get the team left out", async () => {
    const C = await fresh("sofwt");
    await recordVersion(C, doc(C));
    const r = await restore(C, C.web);
    // site.content.edit alone does not choose teams (tenancy siteChoicesAllowed needs teams.view):
    // a2ed501ac0 (restore asks the caller's choices) and afb252add6 (teams.view), as above.
    expect(r.restored.leftOutRecords).toBe(1);
    const progs = r.draft.pages[0]!.sections.find((s) => s.kind === "programmes") as unknown as {
      items: { ref: string }[];
    };
    expect(progs.items).toEqual([]);
    const fees = r.draft.pages[0]!.sections.find((s) => s.kind === "fees") as unknown as {
      items: { ref: string }[];
    };
    expect(fees.items.map((i) => i.ref)).toEqual([C.plan]);
  });
});
