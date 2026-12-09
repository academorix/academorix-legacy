import { describe, expect, it } from "vitest";

import { INTERIM_REGION_REGISTRY, dataRegion, interimRegion } from "../data-regions";
import {
  RESIDENCY_PAUSED_REGIONS,
  fillResidencyWord,
  parseResidencyStatus,
  residencyBanner,
  residencyDisplay,
  residencyStatus,
  residencyWord,
  type ResidencyWordKey,
  type ResidencyWords,
} from "../residency-display";

/*
 * The owner's region display while a cell runs on interim EU hosting (ACA-3137 wave h2, 3 Dec 2026,
 * FIG-88): the running EU region ACTIVE (temporary), then the UAE, Bahrain and Saudi Arabia, each
 * "Paused due to current circumstances"; the words from the `residency` locale namespace in English and
 * Arabic. Off interim hosting there is no display.
 */
// The namespace files themselves (vite reads JSON; the package's tsconfig has no Node types).
const words = async (locale: "en" | "ar"): Promise<ResidencyWords> =>
  (
    (await import(`../../../../assets/lang/${locale}/residency.json`)) as {
      default: ResidencyWords;
    }
  ).default;
const en = await words("en");
const ar = await words("ar");
const milan = interimRegion("eu-milan")!;
// ACA-3982 wave r6: the unsigned entry, read from the registry (interimRegion never answers it).
const paris = INTERIM_REGION_REGISTRY.find((e) => e.key === "eu-paris")!;

const ALL_KEYS: readonly ResidencyWordKey[] = [
  "region.eu_milan",
  "region.fi_helsinki",
  "region.eu_paris",
  "region.uae",
  "region.bhr",
  "region.ksa",
  "region.eu_sweden_staging",
  "city.eu_milan",
  "city.fi_helsinki",
  "city.eu_paris",
  "status.active",
  "status.active_temporary",
  "status.paused",
  "banner.placed",
  "banner.unplaced",
  "list.title",
  "fallback.line",
  "fallback.status",
];

describe("residencyDisplay", () => {
  it("is null off interim hosting (the default path shows nothing new)", () => {
    expect(residencyDisplay(null)).toBeNull();
    expect(residencyDisplay(undefined)).toBeNull();
  });

  it("Milan active (temporary) first, then UAE, Bahrain, Saudi Arabia paused", () => {
    const rows = residencyDisplay(milan)!;
    expect(rows.map((r) => [r.key, r.status, r.temporary])).toEqual([
      ["eu-milan", "active", true],
      ["uae", "paused", false],
      ["bhr", "paused", false],
      ["ksa", "paused", false],
    ]);
    expect(rows[0]).toMatchObject({
      country: "IT",
      cloudRegion: "eu-south-1",
      labelKey: "region.eu_milan",
      statusKey: "status.active_temporary",
    });
    for (const r of rows.slice(1)) {
      expect(r.cloudRegion).toBeNull();
      expect(r.statusKey).toBe("status.paused");
    }
    expect(rows.slice(1)).toEqual(RESIDENCY_PAUSED_REGIONS);
  });

  it("ACA-3982 wave r6: the unsigned entry (eu-west-3) gets no display, never a row", () => {
    expect(paris.signed).toBe(false);
    expect(residencyDisplay(paris)).toBeNull();
    expect(residencyDisplay(milan)!.some((r) => r.key === "eu-paris")).toBe(false);
  });
});

describe("the residency namespace's words", () => {
  it("English and Arabic hold every key the display reads", () => {
    for (const key of ALL_KEYS) {
      expect(residencyWord(key, en), key).not.toBe(key);
      expect(residencyWord(key, ar), key).not.toBe(key);
    }
  });

  it("the owner's words, in English", () => {
    expect(residencyWord("region.eu_milan", en)).toBe("European Union (Milan, Italy)");
    expect(residencyWord("status.active_temporary", en)).toBe("Active (temporary)");
    expect(residencyWord("status.paused", en)).toBe("Paused due to current circumstances");
    expect(residencyWord("region.uae", en)).toBe("United Arab Emirates");
    expect(residencyWord("region.bhr", en)).toBe("Bahrain");
    expect(residencyWord("region.ksa", en)).toBe("Saudi Arabia");
    expect(residencyWord("region.eu_sweden_staging", en)).toBe("EU (Sweden), staging");
  });

  it("the Arabic words are Arabic", () => {
    for (const key of ALL_KEYS) expect(residencyWord(key, ar), key).toMatch(/[؀-ۿ]/);
    expect(residencyWord("region.eu_milan", ar)).toBe("الاتحاد الأوروبي (ميلانو، إيطاليا)");
  });

  it("a language without the namespace falls back to English; a missing key shows itself", () => {
    expect(residencyWord("status.paused", null, en)).toBe("Paused due to current circumstances");
    expect(
      residencyWord(
        "status.paused",
        { region: {}, city: {}, status: {}, banner: {}, list: {} },
        en,
      ),
    ).toBe("Paused due to current circumstances");
    expect(residencyWord("status.paused", null)).toBe("status.paused");
  });

  it("carries no legal sentence and no 'no real data' wording", () => {
    for (const w of [en, ar])
      expect(JSON.stringify(w)).not.toMatch(/real|child|import|consent|GDPR|lawful|signs?\b/i);
  });
});

describe("residencyBanner", () => {
  it("names the running region, neutral, in the operator's language", () => {
    expect(residencyBanner(milan, en)).toBe("Interim EU hosting (Milan, eu-south-1)");
    // ACA-3982 wave r6: the unsigned entry names no place
    expect(residencyBanner(paris, en)).toBe("Interim EU hosting");
    expect(residencyBanner(milan, ar)).toBe("استضافة مؤقتة في الاتحاد الأوروبي (ميلانو، eu-south-1)");
    expect(residencyBanner(milan, null, en)).toBe("Interim EU hosting (Milan, eu-south-1)");
  });

  it("matches the startup line the backend logs for the same region", () => {
    expect(residencyBanner(milan, en)).toBe(milan.notice);
  });

  it("names no place when no interim region runs (the flag stored ON elsewhere)", () => {
    expect(residencyBanner(null, en)).toBe("Interim EU hosting");
  });

  it("fills only known placeholders", () => {
    expect(fillResidencyWord("{a} {b}", { a: "x" })).toBe("x {b}");
  });
});

/*
 * Wave h3 (CTO, 3 Dec): the public answer of GET /platform/residency, read by /trust at request time,
 * and its strict reader. Exactly { active: { key, labelKey, providerRegion, temporary }, paused: [ { key,
 * labelKey } ] }: no personal data, no tenant data, no hostname.
 */
describe("residencyStatus (GET /platform/residency)", () => {
  const uae = dataRegion("uae")!;

  it("has exactly the agreed fields, on interim hosting and off it", () => {
    for (const s of [residencyStatus(milan, uae), residencyStatus(null, uae)]) {
      expect(Object.keys(s).sort()).toEqual(["active", "paused"]);
      expect(Object.keys(s.active).sort()).toEqual([
        "key",
        "labelKey",
        "providerRegion",
        "temporary",
      ]);
      for (const p of s.paused) expect(Object.keys(p).sort()).toEqual(["key", "labelKey"]);
    }
  });

  it("Milan active and temporary with its cloud region, then the UAE, Bahrain, Saudi Arabia paused", () => {
    expect(residencyStatus(milan, uae)).toEqual({
      active: {
        key: "eu-milan",
        labelKey: "region.eu_milan",
        providerRegion: "eu-south-1",
        temporary: true,
      },
      paused: [
        { key: "uae", labelKey: "region.uae" },
        { key: "bhr", labelKey: "region.bhr" },
        { key: "ksa", labelKey: "region.ksa" },
      ],
    });
    // ACA-3982 wave r6: the unsigned entry is never active; the cell's own region answers
    expect(residencyStatus(paris, uae)).toEqual(residencyStatus(null, uae));
  });

  it("off interim hosting: the cell's own region, not temporary, nothing paused", () => {
    expect(residencyStatus(null, uae)).toEqual({
      active: {
        key: "uae",
        labelKey: "region.uae",
        providerRegion: "me-central-1",
        temporary: false,
      },
      paused: [],
    });
    expect(residencyStatus(undefined, { id: "ksa", cloudRegion: null }).active).toEqual({
      key: "ksa",
      labelKey: "region.ksa",
      providerRegion: null,
      temporary: false,
    });
  });

  it("never carries a hostname, a URL or anything that is not a region code as the provider region", () => {
    expect(
      residencyStatus(null, { id: "uae", cloudRegion: "api.internal.example:443" }).active
        .providerRegion,
    ).toBeNull();
    const body = JSON.stringify([residencyStatus(milan, uae), residencyStatus(null, uae)]);
    expect(body).not.toMatch(/https?:|\.com|\.online|@|tenant|academy_id/i);
  });

  it("reads back through its own strict reader unchanged", () => {
    for (const s of [
      residencyStatus(milan, uae),
      residencyStatus(paris, uae),
      residencyStatus(null, uae),
    ])
      expect(parseResidencyStatus(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe("parseResidencyStatus (the page's reader)", () => {
  const good = residencyStatus(milan, dataRegion("uae")!);
  const withActive = (patch: Record<string, unknown>) => ({
    ...good,
    active: { ...good.active, ...patch },
  });

  it("is null for anything that is not the server's shape", () => {
    for (const bad of [
      null,
      undefined,
      "eu-milan",
      [],
      {},
      { active: good.active },
      { paused: [] },
      withActive({ key: "eu-rome", labelKey: "region.eu_rome" }),
      // ACA-3982 wave r6: the unsigned interim key, active or paused
      withActive({ key: "eu-paris", labelKey: "region.eu_paris", providerRegion: "eu-west-3" }),
      { ...good, paused: [...good.paused, { key: "eu-paris", labelKey: "region.eu_paris" }] },
      withActive({ labelKey: "region.uae" }),
      withActive({ temporary: false }),
      withActive({ temporary: "true" }),
      withActive({ providerRegion: "https://api.example.com" }),
      withActive({ providerRegion: undefined }),
      {
        active: {
          key: "uae",
          labelKey: "region.uae",
          providerRegion: "me-central-1",
          temporary: true,
        },
        paused: [],
      },
      { ...good, paused: [{ key: "eu-milan", labelKey: "region.eu_milan" }] },
      { ...good, paused: [{ key: "uae", labelKey: "region.ksa" }] },
      { ...good, paused: ["uae"] },
    ])
      expect(parseResidencyStatus(bad), JSON.stringify(bad)).toBeNull();
  });

  it("drops extra fields", () => {
    const parsed = parseResidencyStatus({
      ...good,
      host: "internal",
      active: { ...good.active, extra: 1 },
      paused: good.paused.map((p) => ({ ...p, extra: 1 })),
    });
    expect(parsed).toEqual(good);
  });
});
