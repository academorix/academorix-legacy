import { describe, expect, it } from "vitest";

import { interimRegion } from "../data-regions";
import {
  RESIDENCY_PAUSED_REGIONS,
  fillResidencyWord,
  residencyBanner,
  residencyDisplay,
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
const paris = interimRegion("eu-paris")!;

const ALL_KEYS: readonly ResidencyWordKey[] = [
  "region.eu_milan",
  "region.eu_paris",
  "region.uae",
  "region.bhr",
  "region.ksa",
  "city.eu_milan",
  "city.eu_paris",
  "status.active",
  "status.active_temporary",
  "status.paused",
  "banner.placed",
  "banner.unplaced",
  "list.title",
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

  it("the active row follows the running region: Paris shows only when it runs there", () => {
    const rows = residencyDisplay(paris)!;
    expect(rows.map((r) => r.key)).toEqual(["eu-paris", "uae", "bhr", "ksa"]);
    expect(rows[0]).toMatchObject({ status: "active", country: "FR", cloudRegion: "eu-west-3" });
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
    expect(residencyWord("region.eu_milan", en)).toBe("Milan, Italy");
    expect(residencyWord("status.active_temporary", en)).toBe("Active (temporary)");
    expect(residencyWord("status.paused", en)).toBe("Paused due to current circumstances");
    expect(residencyWord("region.uae", en)).toBe("United Arab Emirates");
    expect(residencyWord("region.bhr", en)).toBe("Bahrain");
    expect(residencyWord("region.ksa", en)).toBe("Saudi Arabia");
  });

  it("the Arabic words are Arabic", () => {
    for (const key of ALL_KEYS) expect(residencyWord(key, ar), key).toMatch(/[؀-ۿ]/);
    expect(residencyWord("region.eu_milan", ar)).toBe("ميلانو، إيطاليا");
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
    expect(residencyBanner(paris, en)).toBe("Interim EU hosting (Paris, eu-west-3)");
    expect(residencyBanner(milan, ar)).toBe("استضافة مؤقتة في الاتحاد الأوروبي (ميلانو، eu-south-1)");
    expect(residencyBanner(milan, null, en)).toBe("Interim EU hosting (Milan, eu-south-1)");
  });

  it("matches the startup line the backend logs for the same region", () => {
    expect(residencyBanner(milan, en)).toBe(milan.notice);
    expect(residencyBanner(paris, en)).toBe(paris.notice);
  });

  it("names no place when no interim region runs (the flag stored ON elsewhere)", () => {
    expect(residencyBanner(null, en)).toBe("Interim EU hosting");
  });

  it("fills only known placeholders", () => {
    expect(fillResidencyWord("{a} {b}", { a: "x" })).toBe("x {b}");
  });
});
