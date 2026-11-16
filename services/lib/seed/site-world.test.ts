import { newPublicId } from "@academorix/db";
import {
  publicSiteView,
  sitePublishProblems,
  siteSafetyProblems,
  type SiteDocumentV2,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { buildDemoWorld } from "./demo-world";
import {
  buildSiteDocument,
  canonical,
  coreOnly,
  dubaiTime,
  nextWeekday,
  downloadSlots,
  pictureSlots,
  readSitePdf,
  readSitePicture,
  seriesOf,
  type SiteIds,
} from "./site-seed";
import { SITE_ACADEMIES, type SiteAcademySpec } from "./site-world";

/*
 * The demo academies' websites (./site-world.ts, ./site-seed.ts), pure: each document the step
 * builds passes the editor's save and publish checks, speaks every language the site offers,
 * names only fictional contacts, and every picture is a seed file with a declaration.
 */

const NOW = new Date("2026-11-15T08:00:00Z");

/** Ids as the services would answer them, one per spec key. */
function fakeIds(spec: SiteAcademySpec): SiteIds {
  const map = <T>(
    xs: readonly T[],
    k: (x: T) => string,
    prefix: Parameters<typeof newPublicId>[0],
  ) => new Map(xs.map((x) => [k(x), newPublicId(prefix)]));
  const assets = new Set([
    ...[...pictureSlots(spec.content).values()].flatMap((p) =>
      p && typeof p === "object" && "asset" in p ? [String((p as { asset: string }).asset)] : [],
    ),
    ...spec.news.map((n) => n.cover),
  ]);
  return {
    ownerId: newPublicId("user"),
    pictures: new Map(
      [...assets].map((a, i) => [a, `img_seedpicture${String(i).padStart(4, "0")}`]),
    ),
    athletes: new Map(
      spec.pictures.flatMap((p) => p.athletes ?? []).map((a) => [a, newPublicId("athlete")]),
    ),
    teams: map(spec.teams, (t) => t.key, "team"),
    plans: map(spec.plans, (p) => p.key, "plan"),
    trials: map(spec.trials, (t) => t.key, "event"),
    staff: map(spec.coaches, (c) => c.person, "staff"),
    scopes: map(spec.branches, (b) => b.node, "scope"),
    downloads: new Map(
      [...downloadSlots(spec.content).keys()].map((a, i) => [a, `dl_seeddownload${i}`]),
    ),
  };
}

const texts = (doc: unknown): Record<string, string>[] => {
  const out: Record<string, string>[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      const keys = Object.keys(o);
      if (keys.length && keys.every((k) => ["en", "ar", "ru"].includes(k)))
        out.push(o as Record<string, string>);
      else Object.values(o).forEach(walk);
    }
  };
  walk(doc);
  return out;
};

describe.each(SITE_ACADEMIES.map((s) => [s.slug, s] as const))("the %s website", (_slug, spec) => {
  const doc = buildSiteDocument(spec, fakeIds(spec), NOW);

  it("passes the editor's save and publish checks", () => {
    expect(siteSafetyProblems(doc)).toEqual([]);
    expect(sitePublishProblems(doc)).toEqual([]);
    expect(sitePublishProblems(coreOnly(doc))).toEqual([]);
    // The public view keeps every shown page; the hidden booking pages leave room for the
    // site's own trial and register pages (withBookingPages).
    const shown = doc.pages.filter((p) => !p.hidden).map((p) => p.path);
    expect(publicSiteView(doc).pages.map((p) => p.path)).toEqual(shown);
    expect(shown).not.toContain("/trial");
    expect(doc.pages.filter((p) => p.hidden).map((p) => p.path)).toEqual(["/trial", "/register"]);
  });

  it("writes every text in every language the site offers", () => {
    for (const t of texts(doc))
      for (const l of doc.locales) expect(t[l], JSON.stringify(t)).toBeTruthy();
  });

  it("fills every live section from the academy's records", () => {
    const live = doc.pages.flatMap((p) =>
      (p.sections as unknown as { id: string; items?: unknown[] }[])
        .filter((s) => spec.choose[s.id])
        .map((s) => [`${p.id}/${s.id}`, s.items?.length ?? 0] as const),
    );
    expect(live.length).toBeGreaterThan(0);
    expect(live.filter(([, n]) => n === 0)).toEqual([]);
  });

  it("names only fictional contacts: .example emails and 555 numbers", () => {
    const raw = JSON.stringify(doc);
    for (const m of raw.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g))
      expect(m[0]).toMatch(/\.example$/);
    for (const m of raw.matchAll(/\+971[\d ]{6,}/g))
      expect(m[0].replace(/\s/g, "")).toMatch(/^\+971\d555\d{4}$/);
    for (const c of spec.coaches) expect(c.photo).toMatch(/^coach-/);
  });

  it("has a file and a declaration for every picture, and no child is shown without a tag", () => {
    const used = new Set([
      ...[...pictureSlots(spec.content).values()].flatMap((p) =>
        p && typeof p === "object" && "asset" in p ? [String((p as { asset: string }).asset)] : [],
      ),
      ...spec.news.map((n) => n.cover),
      ...spec.coaches.map((c) => c.photo),
    ]);
    for (const asset of used) {
      const bytes = readSitePicture(asset);
      expect(bytes, asset).not.toBeNull();
      // Small enough for the files service (10 MB) and a quick seed.
      expect(bytes!.length).toBeLessThan(200_000);
    }
    const untagged = spec.pictures.filter((p) => p.people === "athletes" && !p.athletes?.length);
    expect(untagged).toEqual([]);
    // Every download section's PDF is a seed file, small, and really a PDF.
    for (const asset of downloadSlots(spec.content).keys()) {
      const pdf = readSitePdf(asset);
      expect(pdf, asset).not.toBeNull();
      expect(new TextDecoder().decode(pdf!.slice(0, 5))).toBe("%PDF-");
      expect(pdf!.length).toBeLessThan(200_000);
    }
  });
});

describe("the wave 3f sections on the boards' pages", () => {
  const kindsOn = (slug: string) => {
    const spec = SITE_ACADEMIES.find((s) => s.slug === slug)!;
    const doc = buildSiteDocument(spec, fakeIds(spec), NOW);
    return new Map(doc.pages.map((p) => [p.path, p.sections.map((s) => s.kind)]));
  };

  it("Elite: camps carry the video, the timetable PDF and the map link; home the app", () => {
    const elite = kindsOn("elite");
    expect(elite.get("/camps")).toEqual(
      expect.arrayContaining(["openday", "video", "download", "map"]),
    );
    expect(elite.get("/")).toContain("app");
    expect(elite.get("/news")).toContain("social");
    expect(elite.get("/about")).toContain("partners");
    expect(elite.get("/contact")).toContain("form");
    const spec = SITE_ACADEMIES[0]!;
    const camps = buildSiteDocument(spec, fakeIds(spec), NOW).pages.find(
      (p) => p.path === "/camps",
    )!;
    const dl = camps.sections.find((s) => s.kind === "download") as { file?: unknown };
    expect(dl.file).toEqual({ key: "dl_seeddownload0", name: "winter-camp-timetable.pdf" });
    expect(spec.brandedApp?.playPackage).toMatch(/^com\.example\./);
  });

  it("Elite: the offers note, the open day's place and hours, and the trial form's branch and programmes", () => {
    const spec = SITE_ACADEMIES[0]!;
    const ids = fakeIds(spec);
    const sections = buildSiteDocument(spec, ids, NOW).pages.flatMap((p) => p.sections);
    const fees = sections.find((s) => s.kind === "fees") as {
      offersNote?: Record<string, string>;
      note?: Record<string, string>;
    };
    for (const l of ["en", "ar", "ru"]) {
      expect(fees.offersNote?.[l], l).toBeTruthy();
      // The site states no business claim in words: VAT and discounts come from records.
      expect(JSON.stringify(fees.note)).not.toMatch(/VAT|ضريبة|НДС|%|free|مجان|бесплат/i);
    }
    const open = sections.find((s) => s.kind === "openday") as {
      startTime?: string;
      endTime?: string;
      branch?: { ref: string };
      body?: unknown;
    };
    expect(open).toMatchObject({ startTime: "09:00", endTime: "13:00" });
    expect(open.branch?.ref).toBe(ids.scopes.get("scp_downtown"));
    // The hours and the place are fields, not words in the body.
    expect(open.body).toBeUndefined();
    const form = sections.find((s) => s.id === "pform") as {
      variant: string;
      branch?: { ref: string };
      programmes?: { ref: string }[];
      doneText?: Record<string, string>;
    };
    expect(form.variant).toBe("trial");
    expect(form.branch?.ref).toBe(ids.scopes.get("scp_downtown"));
    expect(form.programmes?.length).toBeGreaterThan(0);
    expect(Object.keys(form.doneText ?? {}).sort()).toEqual(["ar", "en", "ru"]);
  });

  it("the offers' sentences are full sentences, in every language", () => {
    for (const o of SITE_ACADEMIES.flatMap((s) => s.offers?.items ?? []))
      for (const l of ["en", "ar", "ru"] as const) {
        const d = o.description?.[l];
        expect(d, `${o.key} ${l}`).toBeTruthy();
        expect(d!.trim().endsWith("."), `${o.key} ${l}`).toBe(true);
        expect(d!.split(/\s+/).length, `${o.key} ${l}`).toBeGreaterThanOrEqual(5);
      }
  });

  it("Dunes promotes the Academorix app with the academy chosen (no add-on)", () => {
    expect(kindsOn("dunes").get("/")).toContain("app");
    expect(SITE_ACADEMIES.find((s) => s.slug === "dunes")!.brandedApp).toBeUndefined();
  });

  it("a PDF that could not be registered takes its section off the page", () => {
    const spec = SITE_ACADEMIES[0]!;
    const doc = buildSiteDocument(spec, { ...fakeIds(spec), downloads: new Map() }, NOW);
    expect(doc.pages.flatMap((p) => p.sections).some((s) => s.kind === "download")).toBe(false);
    expect(sitePublishProblems(doc)).toEqual([]);
  });
});

describe("the demo world's athletes in the pictures", () => {
  const world = buildDemoWorld(NOW);
  it("are real demo athletes with photo consent from a guardian", () => {
    for (const spec of SITE_ACADEMIES)
      for (const id of spec.pictures.flatMap((p) => p.athletes ?? [])) {
        expect(
          world.athletes.some((a) => a.id === id),
          id,
        ).toBe(true);
        const links = world.guardians.filter((g) => g.athleteId === id);
        expect(links.length, id).toBeGreaterThan(0);
        expect(
          links.some((g) => g.consents.photo),
          id,
        ).toBe(true);
      }
  });

  it("has a login for every site owner and coach", () => {
    const people = new Set([...world.users, ...world.tenancy.people].map((u) => u.id));
    for (const spec of SITE_ACADEMIES) {
      expect(people.has(spec.owner), spec.owner).toBe(true);
      for (const c of spec.coaches) expect(people.has(c.person), c.person).toBe(true);
    }
  });
});

describe("the step's helpers", () => {
  it("finds the next weekday in Dubai and reads a Dubai wall time", () => {
    // 15 Nov 2026 is a Sunday.
    expect(nextWeekday(NOW, 0, [0])).toBe("2026-11-15");
    expect(nextWeekday(NOW, 1, [6])).toBe("2026-11-21");
    expect(nextWeekday(NOW, 22, [1, 3])).toBe("2026-12-07");
    expect(dubaiTime("2026-11-21T06:30:00.000Z")).toBe("10:30");
  });

  it("groups weekly slots into one series per start time", () => {
    expect(
      seriesOf([
        { weekday: 1, start: "17:00", minutes: 90 },
        { weekday: 3, start: "17:00", minutes: 90 },
        { weekday: 6, start: "09:00", minutes: 60 },
      ]),
    ).toEqual([
      { start: "17:00", minutes: 90, weekdays: [1, 3] },
      { start: "09:00", minutes: 60, weekdays: [6] },
    ]);
  });

  it("compares documents by content, whatever the key order", () => {
    expect(canonical({ a: 1, b: { d: [1, { f: 1, e: 2 }], c: 3 } })).toBe(
      canonical({ b: { c: 3, d: [1, { e: 2, f: 1 }] }, a: 1 }),
    );
  });

  it("leaves the wave 3f blocks out of a retry", () => {
    const doc = buildSiteDocument(SITE_ACADEMIES[0]!, fakeIds(SITE_ACADEMIES[0]!), NOW);
    const kinds = (d: SiteDocumentV2) =>
      new Set(d.pages.flatMap((p) => p.sections.map((s) => s.kind)));
    expect(kinds(doc).has("openday")).toBe(true);
    expect(kinds(coreOnly(doc)).has("openday")).toBe(false);
    expect(kinds(coreOnly(doc)).has("gallery")).toBe(true);
  });
});
