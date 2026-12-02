import { describe, expect, it } from "vitest";

import {
  SITE_GENERATED_DEFAULTS,
  SITE_GENERATED_KINDS,
  publicSiteView,
  safePublicSiteView,
  siteChanges,
  sitePublishProblems,
  siteGeneratedOn,
  siteSafetyProblems,
  type SiteDocumentV2,
  type SiteGenerated,
} from "../site-v2";

/*
 * The generated-pages switches (open decision G; canvas EditorSettings "Generated pages"): an
 * additive block of the v2 document. Absent means the defaults (every document saved before it
 * keeps its branch and programme pages); only known kinds and booleans are stored; the public view
 * carries the switches by name and nothing else; a publish lists it as a site setting.
 */

const doc = (generated?: unknown): SiteDocumentV2 => ({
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
      sections: [{ id: "hero", kind: "hero", title: { en: "Sport for every child" } }],
    },
  ],
  seo: {},
  ...(generated === undefined ? {} : { generated: generated as SiteGenerated }),
});

describe("generated pages switches", () => {
  it("takes the defaults when the document says nothing (events off, the rest on)", () => {
    for (const k of SITE_GENERATED_KINDS)
      expect(siteGeneratedOn(doc(), k)).toBe(SITE_GENERATED_DEFAULTS[k]);
    expect(siteGeneratedOn(doc(), "branch")).toBe(true);
    expect(siteGeneratedOn(doc(), "events")).toBe(false);
    expect(siteGeneratedOn(null, "programme")).toBe(true);
  });

  it("follows the document per kind", () => {
    const d = doc({ branch: false, events: true });
    expect(siteGeneratedOn(d, "branch")).toBe(false);
    expect(siteGeneratedOn(d, "events")).toBe(true);
    expect(siteGeneratedOn(d, "programme")).toBe(true);
  });

  it("accepts known kinds with yes or no, on save and on publish", () => {
    const d = doc({ branch: false, programme: true, timetable: false, events: true });
    expect(siteSafetyProblems(d)).toEqual([]);
    expect(sitePublishProblems(d)).toEqual([]);
  });

  it("refuses an unknown kind, a value that is not yes or no, and a block that is not an object", () => {
    expect(siteSafetyProblems(doc({ coaches: true }))).toContain(
      "generated.coaches: not a generated page",
    );
    expect(siteSafetyProblems(doc({ branch: "off" }))).toContain(
      "generated.branch: must be yes or no",
    );
    expect(siteSafetyProblems(doc(["branch"]))).toContain(
      "generated: must be a yes or no per kind",
    );
  });

  it("projects the switches by name, booleans only, and nothing when absent", () => {
    expect(publicSiteView(doc()).generated).toBeUndefined();
    const stored = { branch: false, events: true, secret: "x" } as unknown as SiteGenerated;
    expect(publicSiteView(doc(stored)).generated).toEqual({ branch: false, events: true });
  });

  it("drops a malformed block from the safe public view instead of the site", () => {
    const r = safePublicSiteView(doc({ branch: "no" }));
    expect(r).not.toBeNull();
    expect(r!.view.generated).toBeUndefined();
    expect(r!.dropped).toContain("generated");
    expect(r!.view.pages).toHaveLength(1);
  });

  it("is a site setting in the publish summary", () => {
    expect(siteChanges(doc(), doc({ events: true })).settings).toEqual(["generated"]);
    expect(siteChanges(doc({ events: true }), doc({ events: true })).settings).toEqual([]);
  });
});
