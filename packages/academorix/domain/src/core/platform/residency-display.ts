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
 *
 * Wave h3 (CTO, 3 Dec): `residencyStatus` is the public answer of `GET /platform/residency` (config
 * service), the same rows reduced to what a page needs to say where data is NOW, read at request time;
 * `parseResidencyStatus` is the strict reader a page uses on it (anything else: null, and the page shows
 * the always-true `fallback.*` words, never a Gulf region as active).
 *
 * Wave h4 (CTO, 3 Dec): the self-hosted STAGING cell in eu-north-1 answers its staging place label
 * ("EU (Sweden), staging", `STAGING_REGION_REGISTRY`) as active. Test data only: the label is never in
 * `residencyDisplay`, and `parseResidencyStatus` refuses it, so no /trust page ever shows it.
 */
import {
  INTERIM_REGION_REGISTRY,
  isSignedInterimRegion,
  type DataRegionId,
  type InterimRegion,
  type InterimRegionKey,
  type StagingRegion,
  type StagingRegionKey,
} from "./data-regions";

/**
 * A row's key: an interim entry (`eu-milan`, `fi-helsinki`, `eu-paris`) or a paused GCC region. Written out, not
 * computed, so Encore's parser can read it on a wire type.
 */
export type ResidencyDisplayKey = InterimRegionKey | "uae" | "bhr" | "ksa";

/** Whether a region holds academy data now. */
export type ResidencyDisplayStatus = "active" | "paused";

/** The locale keys of the namespace's words (`residency.json`, nested by path). */
export type ResidencyWordKey =
  | "region.eu_milan"
  | "region.fi_helsinki"
  | "region.eu_paris"
  | "region.uae"
  | "region.bhr"
  | "region.ksa"
  | "region.eu_sweden_staging"
  | "city.eu_milan"
  | "city.fi_helsinki"
  | "city.eu_paris"
  | "status.active"
  | "status.active_temporary"
  | "status.paused"
  | "banner.placed"
  | "banner.unplaced"
  | "list.title"
  | "fallback.line"
  | "fallback.status";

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
  "fi-helsinki": "region.fi_helsinki",
  "eu-paris": "region.eu_paris",
} as const satisfies Record<InterimRegionKey, ResidencyWordKey>;

const CITY_KEY = {
  "eu-milan": "city.eu_milan",
  "fi-helsinki": "city.fi_helsinki",
  "eu-paris": "city.eu_paris",
} as const satisfies Record<InterimRegionKey, ResidencyWordKey>;

/**
 * The display while a cell runs in `active` (the running interim entry): that entry, ACTIVE
 * (temporary), first, then the paused GCC regions. Null when no interim entry is active: the default
 * path shows no display at all. ACA-3982 wave r6: an entry the owner has not signed
 * (`signed: false`) is never active, so it gets no display either (fail closed).
 */
export function residencyDisplay(
  active: InterimRegion | null | undefined,
): readonly ResidencyDisplayRow[] | null {
  if (!active || !isSignedInterimRegion(active)) return null;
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
  /** The always-true words a page shows when it can't read where data is now (wave h3). */
  readonly fallback?: Readonly<Record<string, string>>;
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
  if (!active || !isSignedInterimRegion(active))
    return residencyWord("banner.unplaced", words, fallback);
  return fillResidencyWord(residencyWord("banner.placed", words, fallback), {
    place: residencyWord(CITY_KEY[active.key], words, fallback),
    cloudRegion: active.cloudRegion,
  });
}

/* ------------------------------------------------- the public answer, read at request time (h3) */

/**
 * The key of the active row: a display key, or the staging place label of the self-hosted staging cell
 * (wave h4; never on a production cell, never read back by `parseResidencyStatus`). Written out.
 */
export type ResidencyStatusKey = ResidencyDisplayKey | StagingRegionKey;

/** Where academy data is served from now: the one active row of `GET /platform/residency`. */
export interface ResidencyStatusActive {
  /**
   * The running interim entry (`eu-milan`, `fi-helsinki`, `eu-paris`), else the staging place label on the staging
   * self-hosted cell (`eu-sweden-staging`, test data), else the cell's own data region.
   */
  readonly key: ResidencyStatusKey;
  /** Its name in the `residency` namespace. */
  readonly labelKey: ResidencyWordKey;
  /** The provider's (AWS) region the cell runs in ("eu-south-1"); null when none can be cited. */
  readonly providerRegion: string | null;
  /** True exactly for interim hosting: active only for now. */
  readonly temporary: boolean;
}

/** A region that holds no academy data for now (listed only while the cell runs on interim hosting). */
export interface ResidencyStatusPaused {
  readonly key: ResidencyDisplayKey;
  readonly labelKey: ResidencyWordKey;
}

/**
 * The body of `GET /platform/residency`: exactly `active` and `paused`, nothing else. No personal
 * data, no tenant data, no hostname: a region key, a locale key, a cloud region code and a boolean.
 */
export interface ResidencyStatus {
  readonly active: ResidencyStatusActive;
  readonly paused: readonly ResidencyStatusPaused[];
}

const STAGING_LABEL_KEY = {
  "eu-sweden-staging": "region.eu_sweden_staging",
} as const satisfies Record<StagingRegionKey, ResidencyWordKey>;

const REGION_LABEL_KEY = {
  uae: "region.uae",
  bhr: "region.bhr",
  ksa: "region.ksa",
} as const satisfies Record<DataRegionId, ResidencyWordKey>;

/** Every row key with its one name key (the reader checks the pair). */
const STATUS_LABEL_KEY = {
  ...LABEL_KEY,
  ...REGION_LABEL_KEY,
} as const satisfies Record<ResidencyDisplayKey, ResidencyWordKey>;

/** A cloud region code ("eu-south-1", "me-central-1"); nothing else passes as `providerRegion`. */
const PROVIDER_REGION = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/;

/**
 * The public residency answer for a cell (the config service's `GET /platform/residency`). On interim
 * hosting (`active`, the running entry): that entry active and temporary with its cloud region, then
 * the paused GCC regions in the owner's order (`residencyDisplay`). Anywhere else: the cell's own data
 * region (`cell.id`) active, not temporary, with `cell.cloudRegion`, and nothing paused. On the
 * self-hosted staging cell (`staging`, from `stagingRegionForEncoreEnv`; wave h4) with no interim entry:
 * the staging place label active, not temporary, with its cloud region, nothing paused. Built field by
 * field, so nothing else can reach the wire.
 */
export function residencyStatus(
  active: InterimRegion | null | undefined,
  cell: { readonly id: DataRegionId; readonly cloudRegion: string | null },
  staging?: StagingRegion | null,
): ResidencyStatus {
  const rows = residencyDisplay(active);
  if (!rows && staging) {
    return {
      active: {
        key: staging.key,
        labelKey: STAGING_LABEL_KEY[staging.key],
        providerRegion: PROVIDER_REGION.test(staging.cloudRegion) ? staging.cloudRegion : null,
        temporary: false,
      },
      paused: [],
    };
  }
  if (!rows) {
    const providerRegion =
      cell.cloudRegion && PROVIDER_REGION.test(cell.cloudRegion) ? cell.cloudRegion : null;
    return {
      active: {
        key: cell.id,
        labelKey: REGION_LABEL_KEY[cell.id],
        providerRegion,
        temporary: false,
      },
      paused: [],
    };
  }
  const [first, ...rest] = rows as [ResidencyDisplayRow, ...ResidencyDisplayRow[]];
  return {
    active: {
      key: first.key,
      labelKey: first.labelKey,
      providerRegion: first.cloudRegion,
      temporary: true,
    },
    paused: rest.map((r) => ({ key: r.key, labelKey: r.labelKey })),
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The interim keys the owner has not signed (ACA-3982 wave r6: `eu-paris`): never a key a page
 * accepts, active or paused.
 */
const UNSIGNED_INTERIM_KEYS: ReadonlySet<string> = new Set(
  INTERIM_REGION_REGISTRY.filter((e) => !isSignedInterimRegion(e)).map((e) => e.key),
);

const isStatusKey = (v: unknown): v is ResidencyDisplayKey =>
  typeof v === "string" && Object.hasOwn(STATUS_LABEL_KEY, v) && !UNSIGNED_INTERIM_KEYS.has(v);

/**
 * The strict reader of a `GET /platform/residency` body (a page reads it at request time). Null for
 * anything that is not exactly the server's shape: an unknown key, a name key that is not the key's
 * own, a provider region that is not a region code, `temporary` that disagrees with the key (only an
 * interim entry is temporary, and it always is), a paused row repeating the active one, and the
 * staging place label (wave h4: a staging cell's test-data label is never a page's answer), and an
 * interim key the owner has not signed (wave r6, ACA-3982: `eu-paris`). Extra fields
 * are dropped. A page that gets null shows the always-true fallback words, never a Gulf region as active.
 */
export function parseResidencyStatus(json: unknown): ResidencyStatus | null {
  if (!isRecord(json) || !isRecord(json.active) || !Array.isArray(json.paused)) return null;
  const a = json.active;
  if (!isStatusKey(a.key) || a.labelKey !== STATUS_LABEL_KEY[a.key]) return null;
  if (typeof a.temporary !== "boolean" || a.temporary !== Object.hasOwn(LABEL_KEY, a.key))
    return null;
  const providerRegion = a.providerRegion;
  if (
    providerRegion !== null &&
    !(typeof providerRegion === "string" && PROVIDER_REGION.test(providerRegion))
  )
    return null;
  const paused: ResidencyStatusPaused[] = [];
  for (const p of json.paused as unknown[]) {
    if (!isRecord(p) || !isStatusKey(p.key) || p.key === a.key) return null;
    if (p.labelKey !== STATUS_LABEL_KEY[p.key]) return null;
    paused.push({ key: p.key, labelKey: STATUS_LABEL_KEY[p.key] });
  }
  return {
    active: {
      key: a.key,
      labelKey: STATUS_LABEL_KEY[a.key],
      providerRegion: (providerRegion as string | null) ?? null,
      temporary: a.temporary,
    },
    paused,
  };
}
