import type { SiteDocument, SiteDocumentV2, SiteSectionV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config, marketing, scheduling, tenancy } from "~encore/clients";

import { idem } from "../../lib/testing";
import { operatorAuth } from "../../platform/config/test-world";
import {
  dayFromNow,
  opsWorld,
  weekdayOf,
  type OpsWorld,
} from "../../academy/scheduling/test-world";
import { liveDocument } from "./site";
import { publicKey, wallTime } from "./site-v2";

/*
 * The academy website v2 (plan sites-builder-2026-11-12 §5–6, review F1 / F4 / F5 / F6): the
 * Website editor's endpoints kept apart from the v1 editor's, choices re-checked as the caller,
 * the public live data (whitelisted, keyed, nothing written by staff, nothing about a person),
 * `accept=v2`, revert, unpublish and isolation.
 */

const SENTINEL = "ZZSENTINELzz";
const RSVP = { required: false, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };
const INTERNAL_ID = /\b(?:ten|ath|per|usr|fil|gdn|stf|tea|scp|pln|evt|ser|sea|win)_[A-Za-z0-9]{6,}/;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface World extends OpsWorld {
  host: string;
  plan: string;
  trial: string;
}

/** An academy whose staff wrote SENTINEL in every free-text field the site could touch. */
async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: `Staff rate ${SENTINEL}`,
      cadence: "monthly",
      priceMinor: 65_000,
      currency: "AED",
      description: `For the Haddad family ${SENTINEL}`,
      active: true,
    },
    { authData: w.owner },
  );
  for (const [t, capacity] of [
    [w.u10, 12],
    [w.u12, 4],
  ] as const)
    await tenancy.saveTeam(
      {
        teamId: t.id,
        name: `Omar K 1:1 ${SENTINEL}`,
        sportKey: "football",
        ageGroup: `U10 ${SENTINEL}`,
        level: "development",
        capacity,
        status: "active",
        seasonId: null,
        ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 10 },
        registrationWindow: null,
        plan: {
          id: plan.id,
          name: `Plan ${SENTINEL}`,
          price: { amountMinor: 65_000, currency: "AED" },
        },
        coaches: [],
      },
      { authData: w.owner },
    );
  const session = (kind: "training" | "trial", days: number, weekly: boolean) =>
    scheduling.createSessions(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        kind,
        title: `Trial: Sara H ${SENTINEL}`,
        notes: `Villa 12 ${SENTINEL}`,
        startLocal: `${dayFromNow(days)}T17:00`,
        durationMinutes: 60,
        resourceIds: [w.resources.pitch1],
        coachStaffIds: [w.staff.head],
        recurrence: weekly
          ? {
              frequency: "weekly",
              interval: 1,
              weekdays: [weekdayOf(days)],
              until: null,
              count: null,
            }
          : null,
        skipBreaks: false,
        rsvp: RSVP,
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    );
  await session("training", 3, true);
  const trial = (await session("trial", 6, false)).eventIds[0]!;
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: trial, bookable: true, capacity: 10 },
    { authData: w.owner },
  );
  return { ...w, host: `${academy!.slug}.sites.academorix.test`, plan: plan.id, trial };
}

const live = (w: World, overrides: Partial<Record<string, unknown>> = {}): SiteSectionV2[] => [
  { id: "hero", kind: "hero", title: { en: "Train like a falcon" }, background: "pattern" },
  {
    id: "progs",
    kind: "programmes",
    showFee: true,
    items: [
      {
        ref: w.u10.id,
        label: { en: "Mini Falcons", ar: "الصقور الصغار" },
        description: { en: "Ball mastery" },
      },
      { ref: w.u12.id, label: { en: "Tiny group" } },
    ],
    ...overrides,
  } as SiteSectionV2,
  {
    id: "week",
    kind: "schedule",
    items: [
      { ref: w.u10.id, label: { en: "Mini Falcons" } },
      { ref: w.u12.id, label: { en: "Tiny group" } },
    ],
  },
  {
    id: "trials",
    kind: "trials",
    items: [
      { ref: w.trial, label: { en: "Free trial, ages 8 to 10" }, place: { en: "Al Barsha pitch" } },
    ],
  },
  { id: "fees", kind: "fees", items: [{ ref: w.plan, label: { en: "Juniors, monthly" } }] },
];

const doc = (w: World, sections = live(w)): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections }],
  seo: {},
});

const classic: SiteDocument = {
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [
    { path: "/", title: { en: "Classic" }, sections: [{ kind: "hero", title: { en: "Classic" } }] },
  ],
  seo: {},
};

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("swa");
  B = await world("swb");
});

describe("website v2: editor endpoints kept apart (F4)", () => {
  it("saves a v2 draft; the old editor then reads canEdit false and refuses to write", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc(A) },
      { authData: A.owner },
    );
    expect(saved.version).toBe(v.version + 1);
    const old = await marketing.siteEditor({ authData: A.owner });
    expect(old.canEdit).toBe(false);
    expect(
      await code(
        marketing.saveSite(
          { idempotencyKey: idem(), version: old.version, draft: classic },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        marketing.publishSite(
          { idempotencyKey: idem(), version: old.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("refuses an unsafe draft, and choices the caller can't read (F6)", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const bad = doc(A);
    bad.header.links.push({ label: { en: "x" }, href: "javascript:alert(1)" });
    expect(
      await code(
        marketing.saveSiteV2(
          { idempotencyKey: idem(), version: v.version, draft: bad },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    // Another academy's records, as A's owner.
    expect(
      await code(
        marketing.saveSiteV2(
          { idempotencyKey: idem(), version: v.version, draft: doc(B) },
          { authData: A.owner },
        ),
      ),
    ).toBe("permission_denied");
    // Fee rights are commerce's answer (site-data.test.ts there: a coach gets `fees: false`).
  });
});

describe("website v2: publish and the public live data (F1, F5)", () => {
  it("publishes; resolve serves v2 only to a Worker that accepts it", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const pub = await marketing.publishSiteV2(
      { idempotencyKey: idem(), version: v.version },
      { authData: A.owner },
    );
    expect(pub.renderer).toBe("v2");
    // An older Worker (no accept=v2) and no classic copy: the same not_found as no site.
    expect(await code(marketing.resolveSite({ host: A.host }))).toBe("not_found");
    const r = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(r.renderer).toBe("v2");
    expect(JSON.stringify(r.site)).not.toMatch(INTERNAL_ID);
    expect(JSON.stringify(r.site)).not.toContain("Mini Falcons"); // labels travel in /sites/data
  });

  it("live data: chosen records only, the academy's words, numbers from the owners, nothing else", async () => {
    const data = await marketing.siteData({ host: A.host });
    const json = JSON.stringify(data);
    // Nothing written by staff in tenancy, scheduling or commerce; no person; no id; no contact.
    for (const banned of [
      SENTINEL,
      "Haddad",
      "Adam",
      "Sara",
      "Omar",
      "Villa 12",
      "Staff rate",
      "Downtown",
      "Coach ",
    ])
      expect(json, banned).not.toContain(banned);
    expect(json).not.toMatch(INTERNAL_ID);
    expect(json).not.toMatch(/@|\+\d{6,}/);

    const by = (id: string) => data.sections.find((s) => s.sectionId === id)!;
    // Programmes: the group under six places is gone; fee in minor units with its period.
    expect(by("progs").items).toHaveLength(1);
    expect(by("progs").items[0]).toMatchObject({
      label: { en: "Mini Falcons", ar: "الصقور الصغار" },
      description: { en: "Ball mastery" },
      minAge: 8,
      maxAge: 10,
      fee: { amountMinor: 65_000, currency: "AED", cadence: "monthly" },
    });
    expect(by("progs").items[0]!.slots).toEqual([
      {
        weekday: ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(weekdayOf(3)),
        start: "17:00",
        end: "18:00",
      },
    ]);
    expect(by("week").items.map((i) => i.label.en)).toEqual(["Mini Falcons"]);
    // Trials: the academy's label and place, venue wall time, a yes/no.
    expect(by("trials").items[0]).toMatchObject({
      label: { en: "Free trial, ages 8 to 10" },
      place: { en: "Al Barsha pitch" },
      startsAt: `${dayFromNow(6)}T17:00`,
      bookable: true,
    });
    expect(by("fees").items[0]).toMatchObject({
      label: { en: "Juniors, monthly" },
      fee: { amountMinor: 65_000, currency: "AED", cadence: "monthly" },
    });
    // Keys are stable per site and never the ref.
    const again = await marketing.siteData({ host: A.host });
    expect(again.sections[0]!.items[0]!.key).toBe(data.sections[0]!.items[0]!.key);
    expect(data.sections[0]!.items[0]!.key).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });

  it("the same not_found for an unknown host, another academy without a v2 site, and a classic site", async () => {
    expect(await code(marketing.siteData({ host: "nobody.sites.academorix.test" }))).toBe(
      "not_found",
    );
    expect(await code(marketing.siteData({ host: B.host }))).toBe("not_found");
    await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: classic },
      { authData: B.owner },
    );
    await marketing.publishSite({ idempotencyKey: idem(), version: 1 }, { authData: B.owner });
    expect(await code(marketing.siteData({ host: B.host }))).toBe("not_found");
    // B's host never shows A's content, whatever it asks.
    const b = await marketing.resolveSite({ host: B.host, accept: "v2" });
    expect(JSON.stringify(b)).not.toContain("Train like a falcon");
  });
});

describe("website v2: way back and take-down (F4, F5)", () => {
  it("keeps the classic copy, serves it to older Workers, and revert restores it", async () => {
    const C = await world("swc");
    await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: classic },
      { authData: C.owner },
    );
    await marketing.publishSite({ idempotencyKey: idem(), version: 1 }, { authData: C.owner });
    await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: 1, draft: doc(C) },
      { authData: C.owner },
    );
    await marketing.publishSiteV2({ idempotencyKey: idem(), version: 2 }, { authData: C.owner });
    expect((await marketing.resolveSite({ host: C.host })).site.pages[0]!.title.en).toBe("Classic");
    expect((await marketing.resolveSite({ host: C.host, accept: "v2" })).renderer).toBe("v2");
    expect((await marketing.siteEditor({ authData: C.owner })).draft.pages[0]!.title.en).toBe(
      "Classic",
    );
    const back = await marketing.revertSite({ idempotencyKey: idem() }, { authData: C.owner });
    expect(back.renderer).toBe("classic");
    const after = await marketing.resolveSite({ host: C.host, accept: "v2" });
    expect(after.renderer).toBeUndefined();
    expect(after.site.pages[0]!.title.en).toBe("Classic");
    expect((await marketing.siteEditor({ authData: C.owner })).canEdit).toBe(true);
  });

  it("unpublish takes the site and its data offline at once", async () => {
    const D = await world("swd");
    await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: 0, draft: doc(D) },
      { authData: D.owner },
    );
    await marketing.publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: D.owner });
    expect((await marketing.siteData({ host: D.host })).sections.length).toBeGreaterThan(0);
    expect(
      await marketing.unpublishSite({ idempotencyKey: idem() }, { authData: D.owner }),
    ).toEqual({
      unpublished: true,
    });
    expect(await code(marketing.resolveSite({ host: D.host, accept: "v2" }))).toBe("not_found");
    expect(await code(marketing.siteData({ host: D.host }))).toBe("not_found");
    expect(
      await code(marketing.unpublishSite({ idempotencyKey: idem() }, { authData: D.coach })),
    ).toBe("permission_denied");
  });
});

describe("flags off: exactly as before (plan §11)", () => {
  it("the Website editor's endpoints refuse, and a classic publish stays classic", async () => {
    const E = await world("swe");
    const off = (key: string) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: E.tenantId,
          key,
          value: false,
          reason: "test",
        },
        { authData: operatorAuth() },
      );
    await off("sites.builder");
    await off("sites.renderer");
    expect(await code(marketing.siteEditorV2({ authData: E.owner }))).toBe("failed_precondition");
    expect(
      await code(
        marketing.saveSiteV2(
          { idempotencyKey: idem(), version: 0, draft: doc(E) },
          { authData: E.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: classic },
      { authData: E.owner },
    );
    await marketing.publishSite({ idempotencyKey: idem(), version: 1 }, { authData: E.owner });
    // Even a Worker that can draw v2 gets the classic answer, with exactly the classic keys.
    const r = await marketing.resolveSite({ host: E.host, accept: "v2" });
    expect(Object.keys(r).sort()).toEqual([
      "academy",
      "moved",
      "primaryHost",
      "publishedAt",
      "site",
    ]);
    expect(r.site).toEqual(classic);
    expect(await code(marketing.siteData({ host: E.host }))).toBe("not_found");
    expect((await marketing.siteEditor({ authData: E.owner })).canEdit).toBe(true);
  });
});

describe("pure helpers", () => {
  it("public keys: stable, opaque, per salt", () => {
    expect(publicKey("s1", "tea_abc")).toBe(publicKey("s1", "tea_abc"));
    expect(publicKey("s1", "tea_abc")).not.toBe(publicKey("s2", "tea_abc"));
    expect(publicKey("s1", "tea_abc")).not.toContain("tea_");
  });

  it("wall time in the academy zone", () => {
    expect(wallTime("2026-11-21T13:00:00.000Z", "Asia/Dubai")).toBe("2026-11-21T17:00");
  });

  it("liveDocument: classic for a Worker without v2, nothing when there is no classic copy", () => {
    const v2doc = doc(A);
    expect(
      liveDocument(
        { published: v2doc, published_at: null, published_renderer: "v2", classic_published: null },
        false,
      ),
    ).toBeNull();
    expect(
      liveDocument(
        {
          published: v2doc,
          published_at: null,
          published_renderer: "v2",
          classic_published: classic,
        },
        false,
      ),
    ).toMatchObject({ v2: false, site: classic });
    expect(
      liveDocument(
        {
          published: classic,
          published_at: null,
          published_renderer: null,
          classic_published: null,
        },
        true,
      ),
    ).toMatchObject({ v2: false });
    expect(
      liveDocument(
        {
          published: classic,
          published_at: null,
          published_renderer: "v2",
          classic_published: null,
        },
        true,
      ),
    ).toMatchObject({ v2: true });
  });
});
