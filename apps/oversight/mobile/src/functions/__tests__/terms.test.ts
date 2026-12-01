import { describe, expect, it } from "vitest";

import { bandKey, inSentence, termValues, type ProfileTerms } from "../terms.function";

const words: Record<string, string> = {
  "oversight.term.inspection.visit.capMany": "Visits",
  "oversight.term.inspection.visit.personCap": "Inspector",
  "oversight.term.licence.accreditation.doneCap": "Accredited",
};
const word = (key: string, fallback: string) => words[key] ?? fallback;

describe("the words of a jurisdiction", () => {
  it("reads the authority's choice of word", () => {
    const profile: ProfileTerms = {
      terms: {
        licence: "accreditation",
        inspection: "visit",
        case: "case",
        warning: "warning",
        bands: "compliance",
      },
    };
    const values = termValues(profile, "en", word);
    expect(values.Inspections).toBe("Visits");
    expect(values.Licensed).toBe("Accredited");
    expect(values.Inspector).toBe("Inspector");
    expect(bandKey(profile, "meets")).toBe("oversight.band.compliance.meets");
  });

  it("falls back to the product's words before a profile is known", () => {
    const values = termValues(null, "en", () => "");
    expect(values.minCount).toBe(6);
    expect(bandKey(null, "below")).toBe("oversight.band.standards.below");
  });

  it("takes the authority's own override over the catalogue", () => {
    const profile: ProfileTerms = {
      terms: {
        licence: "licence",
        inspection: "inspection",
        case: "case",
        warning: "warning",
        bands: "standards",
      },
      termOverrides: { licence: { one: { en: "permit", ar: "تصريح" }, many: { en: "permits" } } },
    };
    expect(termValues(profile, "en", word).Licence).toBe("Permit");
    expect(termValues(profile, "ar", word).licence).toBe("تصريح");
    // A language the override has no word in reads the English one.
    expect(termValues(profile, "ru", word).licences).toBe("permits");
  });

  it("lowers a word inside a sentence only where the language has case", () => {
    expect(inSentence("Area", "en")).toBe("area");
    expect(inSentence("Район", "ru")).toBe("район");
    expect(inSentence("المنطقة", "ar")).toBe("المنطقة");
  });
});
