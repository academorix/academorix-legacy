/**
 * The region display while a cell runs on interim EU hosting (ACA-3137 wave h2; the owner's display,
 * 3 Dec 2026, FIG-88). What /trust, residency.json and the Ops banner show while `residency.interimEu`
 * is on: the region the cell runs in, ACTIVE (temporary), then the GCC regions, each "Paused due to
 * current circumstances". Data only: a key, a status, whether it is temporary, and the locale keys of
 * its words. The words are the `residency` locale namespace's
 * (`packages/academorix/domain/assets/lang/<locale>/residency.json`, `src/modules/residency/residency.locale.ts`),
 * English and Arabic written, every other language falling back to English; never a legal sentence.
 *
 * Off interim hosting there is no display (`residencyDisplay(null)` is null): every reader keeps its
 * default output exactly as before.
 */
import type { InterimRegion, InterimRegionKey } from "./data-regions";

/**
 * A row's key: an interim entry (`eu-milan`, `eu-paris`) or a paused GCC region. Written out, not
 * computed, so Encore's parser can read it on a wire type.
 */
export type ResidencyDisplayKey = InterimRegionKey | "uae" | "bhr" | "ksa";

/** Whether a region holds academy data now. */
export type ResidencyDisplayStatus = "active" | "paused";

/** The locale keys of the namespace's words (`residency.json`, nested by path). */
export type ResidencyWordKey =
  | "region.eu_milan"
  | "region.eu_paris"
  | "region.uae"
  | "region.bhr"
  | "region.ksa"
  | "city.eu_milan"
  | "city.eu_paris"
  | "status.active"
  | "status.active_temporary"
  | "status.paused"
  | "banner.placed"
  | "banner.unplaced"
  | "list.title";

/** One row of the display. */
export interface ResidencyDisplayRow {
  readonly key: ResidencyDisplayKey;
  readonly status: ResidencyDisplayStatus;
  /** True for the interim region: active only for now. */
  readonly temporary: boolean;
  /** ISO 3166-1 alpha-2 of the place (a flag beside its name, never alone). */
  readonly country: string;
  /** The cloud region of an active row ("eu-south-1"); null for a paused one. */
  readonly cloudRegion: string | null;
  /** The row's name in the namespace. */
  readonly labelKey: ResidencyWordKey;
  /** The row's status words in the namespace. */
  readonly statusKey: ResidencyWordKey;
}

/** The paused GCC regions, in the owner's order: UAE, Bahrain, Saudi Arabia. */
export const RESIDENCY_PAUSED_REGIONS: readonly ResidencyDisplayRow[] = [
  {
    key: "uae",
    status: "paused",
    temporary: false,
    country: "AE",
    cloudRegion: null,
    labelKey: "region.uae",
    statusKey: "status.paused",
  },
  {
    key: "bhr",
    status: "paused",
    temporary: false,
    country: "BH",
    cloudRegion: null,
    labelKey: "region.bhr",
    statusKey: "status.paused",
  },
  {
    key: "ksa",
    status: "paused",
    temporary: false,
    country: "SA",
    cloudRegion: null,
    labelKey: "region.ksa",
    statusKey: "status.paused",
  },
];

const LABEL_KEY = {
  "eu-milan": "region.eu_milan",
  "eu-paris": "region.eu_paris",
} as const satisfies Record<InterimRegionKey, ResidencyWordKey>;

const CITY_KEY = {
  "eu-milan": "city.eu_milan",
  "eu-paris": "city.eu_paris",
} as const satisfies Record<InterimRegionKey, ResidencyWordKey>;

/**
 * The display while a cell runs in `active` (the running interim entry): that entry, ACTIVE
 * (temporary), first, then the paused GCC regions. Paris shows only when it is the running entry.
 * Null when no interim entry is active: the default path shows no display at all.
 */
export function residencyDisplay(
  active: InterimRegion | null | undefined,
): readonly ResidencyDisplayRow[] | null {
  if (!active) return null;
  return [
    {
      key: active.key,
      status: "active",
      temporary: true,
      country: active.hosting.country,
      cloudRegion: active.cloudRegion,
      labelKey: LABEL_KEY[active.key],
      statusKey: "status.active_temporary",
    },
    ...RESIDENCY_PAUSED_REGIONS,
  ];
}

/** A `residency` namespace file: nested by path, a message at each leaf. */
export interface ResidencyWords {
  readonly region: Readonly<Record<string, string>>;
  readonly city: Readonly<Record<string, string>>;
  readonly status: Readonly<Record<string, string>>;
  readonly banner: Readonly<Record<string, string>>;
  readonly list: Readonly<Record<string, string>>;
}

/**
 * One word by key from a namespace file, falling back to `fallback` (English) when the language does
 * not have it yet; the key itself when neither has it (a gap shows, it is never invented).
 */
export function residencyWord(
  key: ResidencyWordKey,
  words: ResidencyWords | null | undefined,
  fallback?: ResidencyWords | null,
): string {
  const [group, leaf] = key.split(".") as [keyof ResidencyWords, string];
  return words?.[group]?.[leaf] ?? fallback?.[group]?.[leaf] ?? key;
}

/** `{name}` placeholders filled from `vars`; an unknown placeholder stays as written. */
export function fillResidencyWord(text: string, vars: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

/**
 * The banner line for the running entry in a language ("Interim EU hosting (Milan, eu-south-1)"),
 * or the unplaced line when the flag is on but no interim entry is running (an operator stored it
 * ON elsewhere): it then names no place it can't vouch for.
 */
export function residencyBanner(
  active: InterimRegion | null | undefined,
  words: ResidencyWords | null | undefined,
  fallback?: ResidencyWords | null,
): string {
  if (!active) return residencyWord("banner.unplaced", words, fallback);
  return fillResidencyWord(residencyWord("banner.placed", words, fallback), {
    place: residencyWord(CITY_KEY[active.key], words, fallback),
    cloudRegion: active.cloudRegion,
  });
}
