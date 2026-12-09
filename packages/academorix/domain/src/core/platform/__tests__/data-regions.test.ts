import { describe, expect, it } from "vitest";

import { DATA_LOCATION } from "../../company-facts";

import {
  DATA_REGION_HELP_URL,
  DATA_REGION_IDS,
  DATA_REGION_REGISTRY,
  dataRegion,
  dataRegionHosting,
  dataRegionName,
  dataRegionShortName,
  dataRegionRegistryProblems,
  defaultDataRegion,
  isDataRegionId,
  liveDataRegions,
  regionForEncoreEnv,
  shownDataRegions,
  type DataRegion,
} from "../data-regions";
import { workspaceSlugProblem } from "../signup";

/* ADR 0046 Phase 0: one live region (UAE), KSA coming soon. */

describe("data-region registry", () => {
  it("is valid: one live default, ids unique, every live region complete", () => {
    expect(dataRegionRegistryProblems(DATA_REGION_REGISTRY)).toEqual([]);
  });

  it("has exactly one live region at launch, the UAE in me-central-1", () => {
    expect(liveDataRegions().map((r) => r.id)).toEqual(["uae"]);
    const uae = defaultDataRegion();
    expect(uae.id).toBe("uae");
    expect(uae.cloudRegion).toBe("me-central-1");
    expect(uae.country).toBe("AE");
    expect(dataRegion("ksa")?.status).toBe("coming_soon");
    expect(DATA_REGION_IDS).toEqual(["uae", "ksa", "bhr"]);
  });

  it("maps every UAE Encore environment, legacy and demo included, to the UAE", () => {
    for (const env of ["staging-aws", "production-aws", "staging", "prod"])
      expect(regionForEncoreEnv(env).id).toBe("uae");
    // Local runs, tests and previews belong to the default region.
    for (const env of ["local", "", "pr123", "test"])
      expect(regionForEncoreEnv(env).id).toBe("uae");
    const uae = dataRegion("uae")!;
    expect(uae.environments.find((e) => e.name === "staging")?.role).toBe("demo");
    expect(uae.environments.find((e) => e.name === "prod")?.role).toBe("legacy");
  });

  it("keeps today's API origins for the UAE (the single-region invariant)", () => {
    expect(dataRegion("uae")!.apiOrigin).toEqual({
      staging: "https://api.academorix.online",
      production: "https://api.academorix.com",
    });
  });

  it("carries a name in every catalogue locale", () => {
    for (const r of DATA_REGION_REGISTRY) {
      for (const l of ["en", "ar", "ru"] as const) expect(r.name[l].length).toBeGreaterThan(1);
      expect(dataRegionName(r, "ar-AE")).toBe(r.name.ar);
      expect(dataRegionName(r, "ru")).toBe(r.name.ru);
      expect(dataRegionName(r, "fr")).toBe(r.name.en);
      for (const l of ["en", "ar", "ru"] as const) expect(r.shortName[l].length).toBeGreaterThan(1);
      expect(dataRegionShortName(r, "ar")).toBe(r.shortName.ar);
    }
  });

  it("keeps processors that would send UAE data abroad off or recorded (ADR 0046 §8)", () => {
    const p = dataRegion("uae")!.processors;
    expect(p.textract.use).toBe("off");
    expect(p.googleWallet.use).toBe("off");
    expect(p.fileScan).toMatchObject({ use: "in_region", location: "me-central-1" });
    expect(p.anthropic.use).toBe("abroad_exception");
    // A region that is not open uses nothing.
    for (const id of ["ksa", "bhr"])
      for (const policy of Object.values(dataRegion(id)!.processors))
        expect(policy.use).toBe("off");
  });

  it("records Resend: data stored in the US, mail sent from Ireland eu-west-1 (ACA-2163)", () => {
    // Resend's regions doc: the region sets where mail is SENT FROM; account data, email metadata,
    // logs and API records are stored in the United States whatever the region. Owner, 23 Nov 2026:
    // academorix.com and mail.academorix.com are eu-west-1 domains. The trust pages say both
    // ("sent from Ireland", stored in the United States); change this and them together.
    expect(dataRegion("uae")!.processors.resend).toMatchObject({
      use: "transfer_basis",
      location: "us",
      sendsFrom: "eu-west-1",
    });
  });

  it("finds the problems of a broken registry", () => {
    const uae = dataRegion("uae")!;
    const twoDefaults: DataRegion[] = [uae, { ...dataRegion("ksa")!, default: true }];
    expect(dataRegionRegistryProblems(twoDefaults)).toContain(
      "expected exactly one default region, found 2",
    );
    const shared: DataRegion[] = [
      uae,
      {
        ...dataRegion("ksa")!,
        status: "live",
        cloudRegion: "me-south-1",
        environments: [{ name: "production-aws", stage: "production", role: "primary" }],
      },
    ];
    const problems = dataRegionRegistryProblems(shared);
    expect(problems).toContain("environment production-aws serves uae and ksa");
    expect(problems).toContain("live region ksa has no primary staging environment");
  });

  it("checks ids", () => {
    expect(isDataRegionId("uae")).toBe(true);
    expect(isDataRegionId("primary")).toBe(false);
    expect(isDataRegionId(undefined)).toBe(false);
  });

  it("never lets a region id be a workspace slug", () => {
    // "reserved", never "invalid": the sites read a short "invalid" label as an old academy's slug.
    for (const id of DATA_REGION_IDS) expect(workspaceSlugProblem(id)).toBe("reserved");
    expect(workspaceSlugProblem("uae-academy")).toBeNull();
  });

  it("shows live and coming-soon regions only; KSA is the one coming soon, Bahrain is planned", () => {
    expect(shownDataRegions().map((r) => [r.id, r.status])).toEqual([
      ["uae", "live"],
      ["ksa", "coming_soon"],
    ]);
    expect(dataRegion("bhr")).toMatchObject({ status: "planned", cloudRegion: "me-south-1" });
    expect(dataRegion("ksa")!.apiOrigin.production).toBe("https://api.ksa.academorix.com");
  });
});

describe("where the data is hosted today (ACA-2125; interim EU, ACA-3137)", () => {
  it("the UAE region's members read the place alone: Helsinki, Finland, in every catalogue language", () => {
    const uae = dataRegion("uae");
    if (!uae) throw new Error("the UAE region is in the registry");
    // the owner-signed Hetzner pack (9 Dec 2026, W2, ACA-4070): Helsinki, Finland, for now
    expect(uae.hosting?.country).toBe("FI");
    const PLACE = {
      en: "Helsinki, Finland",
      ar: "هلسنكي، فنلندا",
      ru: "Хельсинки, Финляндия",
    } as const;
    for (const locale of ["en", "ar", "ru"] as const) {
      const h = dataRegionHosting(uae, locale);
      expect(h?.name).toBe(PLACE[locale]);
      // legal v2.2 (ACA-2543): the note is the source's processing clause, never a planned move
      expect(h?.note).toBe(DATA_LOCATION[locale].processing);
      expect(h?.note).not.toMatch(/move|Amazon Web Services|نقل|перен/i);
    }
  });

  it("no member-facing hosting text names a provider or a cloud region code (ACA-2872 r4)", () => {
    // The provider is due to change (ACA-96): the place members read never depends on it. The
    // provider detail stays on the operators' providers page and in the sub-processor list.
    const PROVIDER = /Google|Encore|AWS|Amazon|me-central/i;
    for (const region of DATA_REGION_REGISTRY)
      for (const locale of ["en", "ar", "ru", "de"] as const) {
        const h = dataRegionHosting(region, locale);
        if (!h) continue;
        // every member field, the sign-up card's `stored` line included
        for (const line of Object.values(h))
          expect(line, `${region.id} ${locale}: ${line}`).not.toMatch(PROVIDER);
      }
    // the guard catches the words it is for
    for (const planted of ["Google Cloud in Doha, Qatar", "Encore", "AWS UAE", "me-central1"])
      expect(planted).toMatch(PROVIDER);
  });

  it("the logic fields are unchanged", () => {
    const uae = dataRegion("uae")!;
    expect(uae.country).toBe("AE");
    expect(uae.cloudRegion).toBe("me-central-1");
    expect(dataRegionRegistryProblems(DATA_REGION_REGISTRY)).toEqual([]);
  });

  it("the UAE is the operating region; the stored lines name Milan, Italy, for now (ACA-2543 r4)", () => {
    const uae = dataRegion("uae")!;
    expect(dataRegionName(uae, "en")).toBe("United Arab Emirates");
    expect(dataRegionHosting(uae, "en")!.stored).toBe("Data stored in Helsinki, Finland, for now");
    expect(dataRegionHosting(uae, "en")!.storedIn).toBe("data stored in Finland, for now");
    const COUNTRY = { en: "Finland", ar: "فنلندا", ru: "Финлянд" } as const;
    for (const locale of ["en", "ar", "ru"] as const) {
      const h = dataRegionHosting(uae, locale)!;
      for (const line of [h.stored, h.storedIn]) {
        expect(line).toContain(COUNTRY[locale]);
        expect(line).not.toMatch(/UAE|Emirates|الإمارات|ОАЭ|Эмират/);
      }
    }
    // the twelve newer languages read the English (ACA-2125)
    expect(dataRegionHosting(uae, "de")!.stored).toBe(dataRegionHosting(uae, "en")!.stored);
  });

  it("a live region without hosting text is a registry problem", () => {
    const uae = dataRegion("uae")!;
    expect(dataRegionRegistryProblems([{ ...uae, hosting: null }])).toEqual([
      "live region uae has no hosting text",
    ]);
  });

  it("regions not open have no hosting text", () => {
    expect(dataRegion("ksa")!.hosting).toBeNull();
    expect(dataRegionHosting(dataRegion("bhr")!, "en")).toBeNull();
  });

  it("the help link goes to the privacy policy, never the help centre (ACA-2124)", () => {
    expect(DATA_REGION_HELP_URL).toBe("https://academorix.com/legal/privacy#transfers");
    expect(DATA_REGION_HELP_URL).not.toContain("help.academorix.com");
  });
});
