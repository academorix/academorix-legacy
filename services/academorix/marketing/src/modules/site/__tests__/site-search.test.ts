import { SITE_SEARCH_LIMITS, type SiteDocument, type SiteDocumentV2 } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { idem } from "../../../../../../platform/service-kit/testing";
import { buildTestWorld, type TestWorld } from "../../../../../people/src/__tests__/testing";
import { SEARCH_IP, SEARCH_TENANT } from "../actions/site-search";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The academy website's search (ACA-2482), `GET /sites/search`: the academy comes from the host
 * only (a client-sent tenant is ignored), only the live published document is searched (never a
 * draft, never a site in a holding mode), another academy's pages never answer, and a hit carries
 * a page's path, title and extract only (no contact detail, no quote, no id). The isolation part
 * follows the security-tenancy-isolation-test skill for this public read; the rows it reads
 * (`site_documents`) are in the service's RLS fail-closed check (isolation.test.ts).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};

let A: TestWorld;
let B: TestWorld;
let C: TestWorld;
let hostA: string;
let hostB: string;
let hostC: string;

const classic = (name: string, word: string): SiteDocument => ({
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [
    {
      path: "/",
      title: { en: name, ar: `أكاديمية ${word}` },
      sections: [
        { kind: "hero", title: { en: `${name} trains here` } },
        {
          kind: "contact",
          title: { en: "Contact" },
          email: `${word}-owner@example.test`,
          phone: "+971500001234",
          address: { en: `${word} Contact Street 1` },
        },
      ],
      seo: { description: { en: `Football and swimming at ${name}.` } },
    },
    {
      path: "/swimming",
      title: { en: `${word} swimming` },
      sections: [
        {
          kind: "text",
          title: { en: "Learn to swim" },
          body: { en: "Heated pool, small groups." },
        },
      ],
    },
  ],
  seo: { title: { en: name } },
});

async function hostOf(w: TestWorld): Promise<string> {
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  if (!academy) throw new Error("the test academy has no profile");
  return `${academy.slug}.sites.academorix.test`;
}

async function publishClassic(w: TestWorld, doc: SiteDocument): Promise<void> {
  const v = await marketing.siteEditor({ authData: w.owner });
  const saved = await marketing.saveSite(
    { idempotencyKey: idem(), version: v.version, draft: doc },
    { authData: w.owner },
  );
  await marketing.publishSite(
    { idempotencyKey: idem(), version: saved.version },
    { authData: w.owner },
  );
}

const redesigned: SiteDocumentV2 = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home", ar: "الرئيسية" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Welcome", ar: "مرحباً" } },
        {
          id: "faq",
          kind: "faq",
          title: { en: "Questions" },
          items: [
            {
              question: { en: "Do you run holiday camps?", ar: "هل تنظمون مخيمات؟" },
              answer: { en: "Every school holiday.", ar: "في كل عطلة مدرسية." },
            },
          ],
        },
      ],
    },
  ],
  seo: {},
};

beforeAll(async () => {
  A = await buildTestWorld("ssa");
  B = await buildTestWorld("ssb");
  C = await buildTestWorld("ssc");
  [hostA, hostB, hostC] = await Promise.all([hostOf(A), hostOf(B), hostOf(C)]);
  await publishClassic(A, classic("Falcons", "zephyr"));
  await publishClassic(B, classic("Hawks", "quokka"));
  const v = await marketing.siteEditorV2({ authData: C.owner });
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: redesigned },
    { authData: C.owner },
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: C.owner });
});

describe("site search: tenant isolation", () => {
  it("answers the host's own pages only: B's host never answers A's pages", async () => {
    const a = await marketing.siteSearch({ host: hostA, q: "zephyr" });
    expect(a.hits.map((h) => h.path)).toEqual(["/swimming"]);
    expect(a.total).toBe(1);
    // A's word through B's host: nothing (B's site is searched, and it doesn't say it).
    const b = await marketing.siteSearch({ host: hostB, q: "zephyr" });
    expect(b).toMatchObject({ hits: [], total: 0 });
    // And the other way round.
    expect((await marketing.siteSearch({ host: hostA, q: "quokka" })).hits).toEqual([]);
    // A word both sites use answers each academy's own pages only.
    const both = await marketing.siteSearch({ host: hostB, q: "swimming" });
    expect(both.hits.map((h) => h.title)).toContain("quokka swimming");
    expect(JSON.stringify(both)).not.toContain("zephyr");
    expect(JSON.stringify(both)).not.toContain("Falcons");
  });

  it("ignores a tenant or academy the client sends: only the host decides", async () => {
    // Extra fields a caller might try (not part of the endpoint's request): never read.
    const injected = { host: hostB, q: "zephyr", tenantId: A.tenantId, tenant: A.tenantId };
    expect((await marketing.siteSearch(injected)).hits).toEqual([]);
    const own = { host: hostA, q: "zephyr", tenantId: B.tenantId };
    expect((await marketing.siteSearch(own)).hits.map((h) => h.path)).toEqual(["/swimming"]);
  });

  it("is not_found for an unknown or empty host, never another academy's site", async () => {
    expect(await code(marketing.siteSearch({ host: "nobody.sites.academorix.test", q: "x" }))).toBe(
      "not_found",
    );
    expect(await code(marketing.siteSearch({ host: "", q: "zephyr" }))).toBe("not_found");
  });
});

describe("site search: only the live published site", () => {
  it("never searches a draft: a word saved but not published finds nothing", async () => {
    const v = await marketing.siteEditor({ authData: A.owner });
    const draft = classic("Falcons", "zephyr");
    const swimming = draft.pages.find((p) => p.path === "/swimming");
    if (!swimming) throw new Error("the test document has no swimming page");
    swimming.sections.push({ kind: "text", body: { en: "Unpublished marmalade words." } });
    await marketing.saveSite(
      { idempotencyKey: idem(), version: v.version, draft },
      { authData: A.owner },
    );
    expect((await marketing.siteSearch({ host: hostA, q: "marmalade" })).hits).toEqual([]);
    // The live copy still answers.
    expect((await marketing.siteSearch({ host: hostA, q: "heated pool" })).total).toBe(1);
  });

  it("is not_found while the site is in a holding mode (coming soon)", async () => {
    await marketing.saveSiteVisibility(
      { idempotencyKey: idem(), mode: "coming_soon" },
      { authData: B.owner },
    );
    expect(await code(marketing.siteSearch({ host: hostB, q: "quokka" }))).toBe("not_found");
    await marketing.saveSiteVisibility(
      { idempotencyKey: idem(), mode: "live" },
      { authData: B.owner },
    );
    expect((await marketing.siteSearch({ host: hostB, q: "quokka" })).total).toBe(1);
  });

  it("searches a redesigned site in the visited language, the default one otherwise", async () => {
    const ar = await marketing.siteSearch({ host: hostC, q: "مخيمات", locale: "ar" });
    expect(ar).toMatchObject({ locale: "ar", total: 1 });
    expect(ar.hits[0]).toMatchObject({ path: "/", title: "الرئيسية" });
    // A language the site doesn't publish (or no language code at all) reads the default one.
    expect((await marketing.siteSearch({ host: hostC, q: "camps", locale: "ru" })).locale).toBe(
      "en",
    );
    expect((await marketing.siteSearch({ host: hostC, q: "camps", locale: "xx" })).locale).toBe(
      "en",
    );
  });
});

describe("site search: what a hit carries", () => {
  it("a page's path, title and extract only: no contact detail, no id", async () => {
    // Words that are only in the contact section are never searched.
    expect((await marketing.siteSearch({ host: hostA, q: "zephyr-owner" })).hits).toEqual([]);
    expect((await marketing.siteSearch({ host: hostA, q: "500001234" })).hits).toEqual([]);
    expect((await marketing.siteSearch({ host: hostA, q: "Contact Street" })).hits).toEqual([]);
    const r = await marketing.siteSearch({ host: hostA, q: "swimming" });
    expect(Object.keys(r).sort()).toEqual(["hits", "locale", "query", "total"]);
    for (const h of r.hits) expect(Object.keys(h).sort()).toEqual(["path", "snippet", "title"]);
    const wire = JSON.stringify(r);
    expect(wire).not.toContain("@");
    expect(wire).not.toContain(A.tenantId);
  });

  it("reads at most the query limit and answers nothing for one letter", async () => {
    const long = await marketing.siteSearch({ host: hostA, q: `zephyr ${"x".repeat(500)}` });
    expect([...long.query].length).toBeLessThanOrEqual(SITE_SEARCH_LIMITS.query);
    expect((await marketing.siteSearch({ host: hostA, q: "z" })).hits).toEqual([]);
    expect((await marketing.siteSearch({ host: hostA })).hits).toEqual([]);
  });

  it("is rate-limited per visitor address and per academy, like the other public site reads", () => {
    expect(SEARCH_IP).toMatchObject({ bucket: "site-search-ip", windowMs: 600_000 });
    expect(SEARCH_TENANT).toMatchObject({ bucket: "site-search-tenant", windowMs: 600_000 });
    expect(SEARCH_IP.max).toBeLessThan(SEARCH_TENANT.max);
  });
});
