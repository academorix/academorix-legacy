import type { SiteDocument, SiteDocumentV2, SiteSectionV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config, marketing, scheduling, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import { operatorAuth } from "../../../../../../platform/config/src/__tests__/test-world";
import {
  dayFromNow,
  opsWorld,
  weekdayOf,
  type OpsWorld,
} from "../../../../../scheduling/src/__tests__/test-world";
import { liveDocument } from "../actions/site.action";
import { onPlanChanged } from "../listeners/site-sources.listener";
import { publicKey, wallTime } from "../actions/site-v2.action";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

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
  // The head coach takes the sessions below, so safety's vetting gate (row 2.56) must clear them.
  await clearStaff([w.staff.head], { authData: w.owner });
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

  it("keeps the Start template and who changed the draft since it went live", async () => {
    const W = await world("swt");
    const admin = authAs({ tenantID: W.tenantId, grants: [grant("admin", W.rootPath)] });
    const v = await marketing.siteEditorV2({ authData: W.owner });
    const one = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc(W), template: "sports" },
      { authData: W.owner },
    );
    expect(one.template).toBe("sports");
    expect(one.editedBy.map((e) => e.you)).toEqual([true]);
    // The owner can publish the brand: no one to ask.
    expect(one.brandPublishers).toEqual([]);
    // An autosave without a template keeps it; a second member joins the list, once.
    const two = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: one.version, draft: doc(W) },
      { authData: admin },
    );
    const three = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: two.version, draft: doc(W), template: "<b>" },
      { authData: admin },
    );
    expect(three.template).toBe("sports");
    expect(three.editedBy.map((e) => e.you)).toEqual([false, true]);
    // A publish empties the list; the template stays.
    const published = await publishSiteV2(
      { idempotencyKey: idem(), version: three.version },
      { authData: W.owner },
    );
    expect(published.editedBy).toEqual([]);
    expect(published.template).toBe("sports");
    expect(JSON.stringify(published.editedBy)).not.toMatch(/usr_/);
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
    const pub = await publishSiteV2(
      { idempotencyKey: idem(), version: v.version },
      { authData: A.owner },
    );
    expect(pub.renderer).toBe("v2");
    // Nothing staged for the brand: the site half only (plan §7.2).
    expect(pub.result).toEqual({ site: "ok", brand: "skipped" });
    // An older Worker (no accept=v2) and no classic copy: the same not_found as no site.
    expect(await code(marketing.resolveSite({ host: A.host }))).toBe("not_found");
    const r = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(r.renderer).toBe("v2");
    expect(JSON.stringify(r.site)).not.toMatch(INTERNAL_ID);
    expect(JSON.stringify(r.site)).not.toContain("Mini Falcons"); // labels travel in /sites/data
  });

  it("live data: chosen records only, the academy's words, numbers from the owners, nothing else", async () => {
    const served = await marketing.siteData({ host: A.host });
    // The platform's words ride along (their own tests: site-words.test.ts); they hold the form
    // placeholders ("name@example.com", "+971"), so the scan below covers the records only.
    const { words, terms, policies, ...data } = served;
    expect(words?.version).toMatch(/^\d+\.[0-9a-f]{8}$/);
    expect(terms).toEqual({ trial: null, vat: null });
    // A site goes live with a published privacy policy and no other (test-fixtures.ts publishes it).
    expect(Object.keys(policies ?? {})).toEqual(["privacy"]);
    expect(JSON.stringify(words)).not.toMatch(INTERNAL_ID);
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
    await publishSiteV2({ idempotencyKey: idem(), version: 2 }, { authData: C.owner });
    expect((await marketing.resolveSite({ host: C.host })).site.pages[0]!.title.en).toBe("Classic");
    expect((await marketing.resolveSite({ host: C.host, accept: "v2" })).renderer).toBe("v2");
    expect((await marketing.siteEditor({ authData: C.owner })).draft.pages[0]!.title.en).toBe(
      "Classic",
    );
    // Going back replaces what visitors see: a fresh second factor first (step-up).
    expect(
      await code(marketing.revertSite({ idempotencyKey: idem() }, { authData: C.owner })),
    ).toBe("permission_denied");
    const back = await marketing.revertSite(
      { idempotencyKey: idem() },
      { authData: { ...C.owner, secondFactorAt: new Date().toISOString() } },
    );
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
    await publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: D.owner });
    expect((await marketing.siteData({ host: D.host })).sections.length).toBeGreaterThan(0);
    // A take-down is never blocked by a missing second factor (SI26): it only removes content.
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

describe("website v2: one Publish with the staged brand (plan §7.2, F7)", () => {
  const brand = (primary: string) => ({
    logo: { light: null, dark: null },
    favicon: null,
    primary,
    accent: null,
    radius: "lg",
    fontId: "geist",
    defaultMode: "system",
    allowUserMode: true,
  });
  const heroOnly = (title: string): SiteSectionV2[] => [
    { id: "hero", kind: "hero", title: { en: title }, background: "pattern" },
  ];
  const stage = async (w: World, primary: string) => {
    const { baseVersion } = await tenancy.themeDraft({ authData: w.owner });
    return tenancy.stageThemeDraft(
      { idempotencyKey: idem(), theme: brand(primary), baseVersion },
      { authData: w.owner },
    );
  };
  const saveHero = (w: World, title: string, version: number, by = w.owner) =>
    marketing.saveSiteV2(
      { idempotencyKey: idem(), version, draft: doc(w, heroOnly(title)) },
      { authData: by },
    );

  it("applies the staged brand, then publishes the site; a replay changes nothing", async () => {
    const F = await world("swf");
    const staged = await stage(F, "#0F766E");
    expect(staged.draft?.primary).toMatch(/^oklch\(/);
    await saveHero(F, "Train like a falcon", 0);
    const key = idem();
    const pub = await publishSiteV2({ idempotencyKey: key, version: 1 }, { authData: F.owner });
    expect(pub.result).toEqual({ site: "ok", brand: "ok" });
    expect(pub.renderer).toBe("v2");
    // The brand is live for everyone, and nothing is staged any more.
    expect((await tenancy.tenantTheme({ authData: F.coach })).theme?.primary).toBe(
      staged.draft?.primary,
    );
    expect((await tenancy.themeDraft({ authData: F.owner })).draft).toBeNull();
    // A retried Publish (same key) answers the same and applies nothing twice.
    const again = await publishSiteV2({ idempotencyKey: key, version: 1 }, { authData: F.owner });
    expect(again.result).toEqual(pub.result);
  });

  it("skips the brand for a website editor who can't change it; the staged brand waits", async () => {
    const G = await world("swg");
    await stage(G, "#7C2D12");
    // Website rights only: no `settings.tenant.edit`.
    const web = authAs({
      tenantID: G.tenantId,
      grants: [{ ...grant("owner", G.rootPath), role: null, permission: "site.content.edit" }],
    });
    await saveHero(G, "Train like a falcon", 0, web);
    const pub = await publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: web });
    expect(pub.result).toEqual({ site: "ok", brand: "skipped" });
    expect(pub.renderer).toBe("v2");
    expect((await tenancy.tenantTheme({ authData: G.owner })).theme).toBeNull();
    expect((await tenancy.themeDraft({ authData: G.owner })).draft).not.toBeNull();
    // And tenancy itself refuses that caller, whatever marketing asks (tenancy decides).
    expect(await code(tenancy.applyThemeDraft({ idempotencyKey: idem() }, { authData: web }))).toBe(
      "permission_denied",
    );
  });

  it("a site that can't go live leaves the brand untouched", async () => {
    const H = await world("swh");
    await stage(H, "#1E3A8A");
    // Saved half-typed (no hero title): fine as a draft, refused at Publish.
    await saveHero(H, "", 0);
    expect(
      await code(publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: H.owner })),
    ).toBe("failed_precondition");
    // An editor working on an old copy: refused before anything is touched too.
    expect(
      await code(publishSiteV2({ idempotencyKey: idem(), version: 0 }, { authData: H.owner })),
    ).toBe("aborted");
    expect((await tenancy.tenantTheme({ authData: H.owner })).theme).toBeNull();
    expect((await tenancy.themeDraft({ authData: H.owner })).draft).not.toBeNull();
    expect(await code(marketing.resolveSite({ host: H.host, accept: "v2" }))).toBe("not_found");
  });

  it("a refused brand keeps the site as it was (never site new over brand old)", async () => {
    const J = await world("swj");
    await stage(J, "#065F46");
    // The old Branding page saves after the stage: the staged brand is out of date.
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: brand("#9D174D") },
      { authData: J.owner },
    );
    await saveHero(J, "Train like a falcon", 0);
    const pub = await publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: J.owner });
    expect(typeof pub.result.brand).toBe("object");
    expect(typeof pub.result.site).toBe("object");
    // The site half says why too (the dialog reports the site's failure first).
    expect((pub.result.site as { error: string }).error).toContain("Branding page");
    expect(pub.renderer).toBeNull();
    expect(await code(marketing.resolveSite({ host: J.host, accept: "v2" }))).toBe("not_found");
    // The Branding page's save stands; the staged brand is kept for review.
    const draft = await tenancy.themeDraft({ authData: J.owner });
    expect(draft.stale).toBe(true);
    expect(draft.draft).not.toBeNull();
  });
});

describe("website v2: a plan change drops the cached live data (§13 follow-up)", () => {
  // The handler of marketing's plan-changed subscription, called directly: commerce's own test
  // proves upsertPlan publishes the event; this one proves the event drops the cached answer.
  const fees = async (w: World) =>
    (await marketing.siteData({ host: w.host })).sections.find((s) => s.sectionId === "fees")!
      .items;
  const plan = (w: World, priceMinor: number, active: boolean) =>
    commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        id: w.plan,
        name: `Staff rate ${SENTINEL}`,
        cadence: "monthly",
        priceMinor,
        currency: "AED",
        description: `For the Haddad family ${SENTINEL}`,
        active,
      },
      { authData: w.owner },
    );

  it("a repriced plan shows its new price, and a retired one leaves the site, at once", async () => {
    const K = await world("swk");
    await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: 0, draft: doc(K) },
      { authData: K.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: 1 }, { authData: K.owner });
    // Read once: the answer is now cached for this published version.
    expect((await fees(K))[0]?.fee?.amountMinor).toBe(65_000);
    await plan(K, 70_000, true);
    await onPlanChanged({ tenantId: K.tenantId, planId: K.plan });
    expect((await fees(K))[0]?.fee?.amountMinor).toBe(70_000);
    await plan(K, 70_000, false);
    await onPlanChanged({ tenantId: K.tenantId, planId: K.plan });
    expect(await fees(K)).toHaveLength(0);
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
