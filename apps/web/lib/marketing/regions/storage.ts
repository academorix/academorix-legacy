/**
 * Where a visitor's data is stored: the site's one region setting (ACA-2327, CTO decision 26 Nov).
 *
 * Every note that says where data is kept (the founding application form, the demo request form,
 * the founding benefit, the footer's residency line) reads this module, so the flag and the words
 * change in every place together when a region opens or the hosting moves. The rules:
 *
 *   - A note names only the LIVE region where that person's data is stored, with its real flag and
 *     provider. Planned and scheduled regions appear only on the data residency page, with their
 *     dates (`./rollout.ts`, ACA-2318); a note never lists them.
 *   - With more than one live region, an applicant's data goes to the live region of their country
 *     (the registry's `country`), and to the first live region when none matches.
 *   - The words are the registry's display-only `hosting` text (DPA v1.0 §8, ACA-2125) without the
 *     cloud region code: "Google Cloud in Doha, Qatar". The privacy notice, the DPA and the
 *     sub-processor list are owner-approved legal text that is not rewritten here; the guard
 *     (`scripts/region-setting.test.mjs`) fails when they stop saying what this setting says.
 *
 * Content carries the place as a token, filled after translation by the content loader with the
 * rollout's dates (`resolveRolloutText`), so a dictionary entry keeps the token of its English key:
 *   `{{storedIn}}`  "Google Cloud in Doha, Qatar" / "Google Cloud في الدوحة، قطر" /
 *                   "Google Cloud в Дохе, Катар" (every other language reads the English).
 *
 * The registry is read through the residency door (`../residency.ts`), never from the package.
 */
import { defaultDataRegion, liveDataRegions } from "../residency";

/** A region of the registry, as the door returns it. */
type Region = ReturnType<typeof defaultDataRegion>;

/** The token a sentence carries for the place its data is stored. */
export const STORED_IN_TOKEN = "{{storedIn}}";

/** What a note shows: the live region, the hosting country's flag and the place in words. */
export interface StoragePlace {
  /** The registry id of the live region that holds the data. */
  regionId: string;
  /** ISO 3166-1 alpha-2 of the hosting country (upper case): the flag drawn beside the words. */
  flag: string;
  /** Provider and place, in the page's language: "Google Cloud in Doha, Qatar". */
  place: string;
}

/**
 * The live region an applicant's data is stored in: the live region of `applicantCountry` (ISO
 * 3166-1 alpha-2, any case), else the first live region in registry order, else the default region.
 * A region without hosting words (not open yet) is never chosen while a live one has them.
 */
export function storageRegion(
  applicantCountry?: string | null,
  registry?: readonly Region[],
): Region {
  const live = liveDataRegions(registry).filter((r) => r.hosting);
  const country = applicantCountry?.trim().toUpperCase();
  return (
    (country ? live.find((r) => r.country.toUpperCase() === country) : undefined) ??
    live[0] ??
    defaultDataRegion(registry)
  );
}

/** "Google Cloud in Doha, Qatar (me-central1)" without the trailing cloud region code. */
const withoutCode = (words: string) => words.replace(/\s*\([^()]*\)\s*$/, "").trim();

/** The region's words in a catalogue locale; English for any other. */
function pick(
  words: { readonly en: string; readonly ar: string; readonly ru: string },
  locale: string,
) {
  return locale === "ar" ? words.ar : locale === "ru" ? words.ru : words.en;
}

/** Where an applicant's data is stored, for a note in `locale`. */
export function storagePlace(
  locale: string,
  applicantCountry?: string | null,
  registry?: readonly Region[],
): StoragePlace {
  const region = storageRegion(applicantCountry, registry);
  const hosting = region.hosting ?? defaultDataRegion(registry).hosting;
  if (!hosting) throw new Error(`data region "${region.id}" has no hosting words`);
  return {
    regionId: region.id,
    flag: hosting.country.toUpperCase(),
    place: withoutCode(pick(hosting.name, locale)),
  };
}

/** The hosting country's flag code for a note (`<CountryFlag code={storageFlag()} />`). */
export function storageFlag(applicantCountry?: string | null): string {
  return storagePlace("en", applicantCountry).flag;
}
