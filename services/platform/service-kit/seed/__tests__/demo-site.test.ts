import { SITE_LOCALES, validateSite, type SiteDocument } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { DEMO_SITE_LOCALES, eliteSiteDocument, onlyLocale, sameDoc } from "../demo-site";
import { buildDemoWorld } from "../demo-world";
import { demoSiteSeedAllowed, type SeedEnvironment } from "../policy";

/*
 * The Elite demo website (staging launch item) and the guard that keeps it out of production.
 * Pure: the document is built from the demo world alone; the seed block that publishes it is
 * tested against a running backend in tenancy/demo-world-site.test.ts.
 */

const env = (name: string, type: string, cloud: string): SeedEnvironment => ({ name, type, cloud });
const TERMS_EN = "Elite Sports Academy terms of enrolment. Families pay each period in advance.";
const TERMS = {
  en: TERMS_EN,
  ar: "شروط التسجيل في أكاديمية إيليت الرياضية. تدفع العائلات رسوم كل فترة مقدّمًا.",
  ru: "Условия зачисления в Elite Sports Academy. Семьи оплачивают каждый период заранее.",
};

/** The English-only document this seed published before ACA-2262 (its output then, verbatim). */
const ENGLISH_ONLY: SiteDocument = {
  defaultLocale: "en",
  menus: {
    header: [{ label: { en: "Terms" }, href: "/terms" }],
    footer: [{ label: { en: "Terms and conditions" }, href: "/terms" }],
  },
  pages: [
    {
      path: "/",
      title: { en: "Home" },
      sections: [
        {
          kind: "hero",
          title: { en: "Elite Sports Academy" },
          subtitle: { en: "Football, Swimming and Tennis in Dubai and Riyadh." },
        },
        {
          kind: "features",
          title: { en: "Where we train" },
          items: [
            {
              title: { en: "Downtown Sports Park" },
              body: {
                en: "Al Wasl Rd, Pitch 2, Dubai. 3 floodlit 7-a-side pitches, 2 hard tennis courts, Changing rooms.",
              },
            },
            {
              title: { en: "Marina Aquatics Centre" },
              body: {
                en: "Marina Walk, 25m Pool, Dubai. 25m pool (6 lanes), Teaching pool, Dryland gym.",
              },
            },
            {
              title: { en: "Riyadh Aquatics Club" },
              body: {
                en: "King Fahd Rd, Al Olaya, Riyadh. 50m pool (8 lanes), Diving well, Family changing.",
              },
            },
          ],
        },
      ],
      seo: {
        title: { en: "Elite Sports Academy" },
        description: {
          en: "Elite Sports Academy: Football, Swimming and Tennis in Dubai and Riyadh.",
        },
      },
    },
    {
      path: "/terms",
      title: { en: "Terms and conditions" },
      sections: [{ kind: "text", title: { en: "Terms of enrolment" }, body: { en: TERMS_EN } }],
    },
  ],
  seo: {
    title: { en: "Elite Sports Academy" },
    description: { en: "Elite Sports Academy: Football, Swimming and Tennis in Dubai and Riyadh." },
  },
};

/** Every SiteText in a document (an object whose keys are all site languages). */
function texts(v: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(v)) for (const x of v) texts(x, out);
  else if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => (SITE_LOCALES as readonly string[]).includes(k)))
      out.push(v as Record<string, unknown>);
    else for (const x of Object.values(v)) texts(x, out);
  }
  return out;
}

describe("the Elite demo website document", () => {
  const world = buildDemoWorld(new Date("2026-11-25T10:00:00Z"));
  const doc = eliteSiteDocument(world, TERMS);

  it("passes the same validation a save does", () => {
    expect(validateSite(doc)).toEqual([]);
  });

  it("is the academy's own name, branches and terms — nothing the demo world does not hold", () => {
    const text = JSON.stringify(doc);
    expect(doc.pages.map((p) => p.path)).toEqual(["/", "/terms"]);
    expect(text).toContain(world.tenant.name);
    for (const b of world.branches) {
      expect(text).toContain(b.name);
      expect(text).toContain(b.address);
    }
    expect(text).toContain(TERMS_EN);
    // No contact detail, price or link out is invented.
    expect(text).not.toMatch(/https?:|@|\+\d|AED|\d{4}-\d{2}-\d{2}/);
  });

  it("writes every text in English, Arabic and Russian (ACA-2262)", () => {
    const all = texts(doc);
    expect(all.length).toBe(19);
    for (const t of all)
      for (const l of DEMO_SITE_LOCALES)
        expect(String(t[l] ?? "").trim(), `${l} of ${t.en}`).not.toBe("");
  });

  it("the Arabic is Arabic: no English branch, sport or menu word left in it", () => {
    const english = [
      ...world.branches.flatMap((b) => [b.name, b.address, b.city, ...b.facilities]),
      "Football",
      "Swimming",
      "Tennis",
      "Terms",
      "Where we train",
      "Home",
    ];
    for (const t of texts(doc)) {
      const ar = String(t.ar);
      expect(ar).toMatch(/\p{Script=Arabic}/u);
      for (const w of english) expect(ar, ar).not.toContain(w);
    }
    expect(doc.menus.header[0]!.label).toEqual({ en: "Terms", ar: "الشروط", ru: "Условия" });
    const hero = doc.pages[0]!.sections[0]!;
    expect(hero).toMatchObject({
      subtitle: {
        ar: "كرة القدم والسباحة والتنس في دبي والرياض.",
        ru: "Футбол, плавание и теннис в Дубае и Эр-Рияде.",
      },
    });
  });

  it("keeps the English exactly as before: cut to English it is the old document", () => {
    expect(onlyLocale(doc, "en")).toEqual(ENGLISH_ONLY);
    expect(sameDoc(onlyLocale(doc, "en"), ENGLISH_ONLY)).toBe(true);
    expect(sameDoc(doc, ENGLISH_ONLY)).toBe(false);
    // Pure: the document itself keeps its three languages.
    expect(doc.menus.footer[0]!.label.ar).toBe("الشروط والأحكام");
  });

  it("throws on a sport, city or branch it has no words for, never falling back to English", () => {
    const sportless = buildDemoWorld(new Date("2026-11-25T10:00:00Z"));
    sportless.tenant.sports = [...sportless.tenant.sports, { sportKey: "padel", enabled: true }];
    expect(() => eliteSiteDocument(sportless, TERMS)).toThrow(/sport padel/);
    const branchless = buildDemoWorld(new Date("2026-11-25T10:00:00Z"));
    branchless.branches = [{ ...branchless.branches[0]!, scopeId: "scp_new" as never }];
    expect(() => eliteSiteDocument(branchless, TERMS)).toThrow(/branch scp_new/);
    const cityless = buildDemoWorld(new Date("2026-11-25T10:00:00Z"));
    cityless.branches = [{ ...cityless.branches[0]!, city: "Doha" }];
    expect(() => eliteSiteDocument(cityless, TERMS)).toThrow(/city Doha/);
    expect(() => eliteSiteDocument(world, { ...TERMS, ru: " " })).toThrow(/no ru copy/);
  });

  it("is the same document on every run (an idempotent seed compares it)", () => {
    expect(
      sameDoc(doc, eliteSiteDocument(buildDemoWorld(new Date("2027-01-01T00:00:00Z")), TERMS)),
    ).toBe(true);
  });
});

describe("sameDoc", () => {
  it("ignores key order (a jsonb read-back reorders keys) but not content", () => {
    expect(
      sameDoc(
        { a: 1, b: { c: [1, { y: 1, x: 2 }], d: 2 } },
        { b: { d: 2, c: [1, { x: 2, y: 1 }] }, a: 1 },
      ),
    ).toBe(true);
    expect(sameDoc({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameDoc({ l: [1, 2] }, { l: [2, 1] })).toBe(false);
  });
});

describe("demoSiteSeedAllowed (a demo site is published in staging, never in production)", () => {
  it("staging, local runs, dev and previews may", () => {
    // Staging by its exact seedable name only (ACA-2016; AWS only, ACA-3083): staging-aws.
    expect(demoSiteSeedAllowed(env("staging-aws", "development", "aws"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("staging-aws", "production", "aws"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("staging-gcp", "development", "gcp"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("local", "test", "local"), "test")).toBe(true);
    expect(demoSiteSeedAllowed(env("local", "development", "local"), "local")).toBe(true);
    expect(demoSiteSeedAllowed(env("dev", "development", "encore"), "staging")).toBe(true);
    expect(demoSiteSeedAllowed(env("pr-12", "ephemeral", "encore"), "staging")).toBe(true);
  });

  it("production never may, by environment name, type or envConfig name", () => {
    for (const e of [
      env("production", "production", "aws"),
      env("prod", "production", "encore"),
      env("prod", "development", "encore"),
      env("production-aws", "production", "aws"),
    ])
      expect(demoSiteSeedAllowed(e, "production")).toBe(false);
    // Either check alone is enough: a staging-looking environment whose config says production,
    // and a production-looking one whose config says staging, are both refused.
    expect(demoSiteSeedAllowed(env("staging-aws", "development", "aws"), "production")).toBe(false);
    expect(demoSiteSeedAllowed(env("production", "production", "aws"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging-aws", "development", "aws"), " Production ")).toBe(
      false,
    );
  });

  it("an unknown environment never may", () => {
    expect(demoSiteSeedAllowed(env("ci", "test", "aws"), "staging")).toBe(false);
  });

  it("plain staging and staging look-alikes never may: they are not seedable (ACA-2016)", () => {
    expect(demoSiteSeedAllowed(env("staging", "development", "encore"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging", "production", "aws"), "staging")).toBe(false);
    expect(demoSiteSeedAllowed(env("staging-eu", "production", "gcp"), "staging")).toBe(false);
  });
});
