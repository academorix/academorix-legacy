/*
 * The data-region registry (ADR 0046, Phase 0): where an academy's data lives. A data region is a
 * "cell" — one Encore environment per stage, in its own cloud account and region, with its own
 * databases, buckets and secrets. Every academy has exactly one home region, fixed at sign-up
 * (`tenants.data_region`), and all its personal data stays there.
 *
 * Not to be confused with an academy's own "regions" (`Region` in tenancy.ts: a scope level that
 * groups branches commercially). This file is about hosting and residency only.
 *
 * Phase 0 (this registry): the app is region-aware with exactly one live region, id `uae` (its
 * logic fields still describe AWS me-central-1). CTO ruling 28 Nov (ACA-2543 r4, b): the UAE is
 * the academy's OPERATING region, never where its data is stored; the id is not re-keyed and
 * nothing migrates. WHERE THE DATA IS HOSTED TODAY is the display-only
 * `hosting` text: Amazon Web Services in Milan, Italy (eu-south-1), for now (the owner-signed
 * interim EU hosting package of 3 Dec 2026, FIG-88, ACA-3137: the UAE, Bahrain and Saudi Arabia are
 * paused due to current circumstances, and the data returns to the Gulf when service there
 * resumes; Google Cloud in Doha, Qatar before it, ACA-2125); its note is the wording of
 * `DATA_LOCATION` (`company-facts.ts`, ACA-2543). Screens that
 * say where data is stored show `hosting`, never the region's name. KSA is the one region shown as "coming soon" (sign-up shows it disabled);
 * Bahrain is `planned` and shown nowhere. A region is a property of an academy — never a
 * switcher level and never a host of its own (no `uae.` / `ksa.` app hosts). Opening a
 * region later means flipping its status and filling its environments, origins and processor
 * policy here (the runbook in cbc6fc6270:docs/plans/regions-phase1.md) — this entry is data, reviewed like
 * the `regions` block of `runway.yaml`.
 *
 * EVERY processor (not only the twelve policies below) is listed in `processors.ts` and re-exported from here: the single
 * source of the Data residency page and of /trust (`PROCESSOR_CATALOGUE`, `processorGroups`).
 *
 * Read it through the helpers below; never compare region ids in a screen. The services resolve
 * their own region from the Encore environment name (`regionForEncoreEnv`, used by
 * `services/platform/service-kit/env-config.ts` `currentRegion()`).
 */

import { DATA_LOCATION } from "../company-facts";

/** A region id. A literal union so Encore's parser can read it on wire types. */
export type DataRegionId = "uae" | "ksa" | "bhr";

/**
 * `live`: academies can be created there. `coming_soon`: shown (sign-up lists it disabled),
 * never selectable. `planned`: in the registry for planning only, shown in no UI.
 */
export type DataRegionStatus = "live" | "coming_soon" | "planned";

/** The two deployed stages. Local runs and `encore test` resolve to the default region. */
export type DataRegionStage = "staging" | "production";

/**
 * How a region may use an outside processor (ADR 0046 §8):
 *   in_region          runs inside the region; nothing leaves it
 *   no_personal_data   receives no personal data (crash reports, consented product analytics)
 *   transfer_basis     receives personal data abroad under a DPA / transfer basis
 *   abroad_exception   processing abroad as a recorded exception; nothing is stored there
 *   off                not used in this region; the feature reports "not configured"
 */
export type ProcessorUse =
  | "in_region"
  | "no_personal_data"
  | "transfer_basis"
  | "abroad_exception"
  | "off";

export interface ProcessorPolicy {
  readonly use: ProcessorUse;
  /** Where the processing happens (a cloud region, `us`, `global`); null when off. */
  readonly location: string | null;
  /**
   * Where a sending provider sends from, when that differs from where its data is stored (Resend:
   * stored in the US, sent from the region of the sending domain). Absent when the same.
   */
  readonly sendsFrom?: string;
  /** The decision behind it, for the next reader (never shown to a member). */
  readonly note: string;
}

/** The processors ADR 0046 §8 lists, by key. */
export type ProcessorKey =
  | "stripe"
  | "resend"
  | "twilio"
  | "didit"
  | "anthropic"
  | "bedrock"
  | "textract"
  | "fileScan"
  | "sentry"
  | "posthog"
  | "googleWallet"
  | "cloudflareStream";

/** One Encore environment of a region. */
export interface DataRegionEnvironment {
  readonly name: string;
  readonly stage: DataRegionStage;
  /**
   * `primary`: the region's own environment for that stage. `legacy`: Encore Cloud's original
   * environment, kept until the cutover. `demo`: fake data only (demos and sales).
   */
  readonly role: "primary" | "legacy" | "demo";
}

export interface DataRegion {
  readonly id: DataRegionId;
  /** Display names; the registry carries every catalogue locale so no screen hard-codes one. */
  readonly name: { readonly en: string; readonly ar: string; readonly ru: string };
  /** The short name a chip shows beside the flag ("UAE"). */
  readonly shortName: { readonly en: string; readonly ar: string; readonly ru: string };
  /**
   * ISO 3166-1 alpha-2 of the country the data stays in. It is also the region's flag: apps draw
   * it from `country-flag-icons` (apps/academorix/docs/src/internal/standards/ui.md: no emoji as icons), always beside the
   * name, never alone.
   */
  readonly country: string;
  readonly status: DataRegionStatus;
  /** Exactly one region is the default: local runs, tests and untagged tokens belong to it. */
  readonly default: boolean;
  readonly cloud: "aws";
  /** The cloud region; null while the provider has not opened one we can cite. */
  readonly cloudRegion: string | null;
  /** Every Encore environment that serves this region. Empty for a region not open yet. */
  readonly environments: readonly DataRegionEnvironment[];
  /**
   * Where the region's data is hosted TODAY, for display only (ACA-2125): the words every screen
   * shows for "Data hosted in", and the notice line. Null for a region that is not open. The note
   * is `DATA_LOCATION.processing` (legal v2.2, ACA-2543); change it only with the legal text.
   */
  readonly hosting: {
    /** ISO 3166-1 alpha-2 of the hosting country (never drawn as a flag: ui.md "Flags"). */
    readonly country: string;
    /**
     * The place members read wherever an app says where personal data is hosted ("Milan, Italy"):
     * the city and the country only, never the provider or a cloud region code (CTO 30 Nov 2026,
     * ACA-2872 r4). The provider is due to change (ACA-96), so member copy never depends on it; the
     * provider detail lives on the operators' providers page and in the sub-processor list only.
     */
    readonly name: { readonly en: string; readonly ar: string; readonly ru: string };
    readonly note: { readonly en: string; readonly ar: string; readonly ru: string };
    /**
     * The sign-up region card's subline (ACA-2543 r4): the region is where the academy operates,
     * this line is where its data is stored. Names the place only (city and country), never
     * the provider or a cloud region code (ACA-2872 r4).
     */
    readonly stored: { readonly en: string; readonly ar: string; readonly ru: string };
    /** The same in a few words, for the operators' region label and tooltip ("data stored in Italy, for now"). */
    readonly storedIn: { readonly en: string; readonly ar: string; readonly ru: string };
  } | null;
  /** The public API origin per stage (no trailing slash); null = none yet. */
  readonly apiOrigin: { readonly staging: string | null; readonly production: string | null };
  readonly processors: { readonly [K in ProcessorKey]: ProcessorPolicy };
}

const OFF = (note: string): ProcessorPolicy => ({ use: "off", location: null, note });

/** The registry. Order is display order. */
export const DATA_REGION_REGISTRY: readonly DataRegion[] = [
  {
    id: "uae",
    name: {
      en: "United Arab Emirates",
      ar: "الإمارات العربية المتحدة",
      ru: "Объединённые Арабские Эмираты",
    },
    shortName: { en: "UAE", ar: "الإمارات", ru: "ОАЭ" },
    country: "AE",
    status: "live",
    default: true,
    cloud: "aws",
    cloudRegion: "me-central-1",
    environments: [
      { name: "staging-aws", stage: "staging", role: "primary" },
      { name: "production-aws", stage: "production", role: "primary" },
      // Encore Cloud's original environments (owner, 2026-11-12): `staging` stays as the demo
      // environment with fake data only; `prod` is deleted after the cutover to `production-aws`.
      { name: "staging", stage: "staging", role: "demo" },
      { name: "prod", stage: "production", role: "legacy" },
    ],
    // The interim EU hosting (owner-signed package, 3 Dec 2026, FIG-88, ACA-3137): the data is in
    // Milan, Italy (AWS eu-south-1) for now, and returns to the Gulf when service there resumes.
    hosting: {
      country: "IT",
      name: {
        en: "Milan, Italy",
        ar: "ميلانو، إيطاليا",
        ru: "Милан, Италия",
      },
      note: {
        en: DATA_LOCATION.en.processing,
        ar: DATA_LOCATION.ar.processing,
        ru: DATA_LOCATION.ru.processing,
      },
      stored: {
        en: "Data stored in Milan, Italy, for now",
        ar: "البيانات مخزّنة حالياً في ميلانو، إيطاليا",
        ru: "Данные пока хранятся в Милане, Италия",
      },
      storedIn: {
        en: "data stored in Italy, for now",
        ar: "البيانات مخزّنة حالياً في إيطاليا",
        ru: "данные пока хранятся в Италии",
      },
    },
    // The origins of the primary environments: `staging-aws` lives on academorix.online; the
    // demo environment `staging` keeps `staging.api.academorix.com` (services/platform/service-kit/env-config.ts).
    apiOrigin: {
      staging: "https://api.academorix.online",
      production: "https://api.academorix.com",
    },
    processors: {
      stripe: {
        use: "transfer_basis",
        location: "global",
        note: "One Figentra platform account for every region; Stripe's DPA / SCCs.",
      },
      resend: {
        use: "transfer_basis",
        location: "us",
        sendsFrom: "eu-west-1",
        note: "Email delivery (address, subject, body). Stored in the US: Resend keeps account data, email metadata, logs and API records in the United States whatever the sending region (resend.com/docs/dashboard/domains/regions). Sent from Ireland: the sending domains academorix.com and mail.academorix.com are in the eu-west-1 region (owner, 23 Nov 2026), which only chooses where the mail leaves from. Needs its DPA.",
      },
      twilio: {
        use: "transfer_basis",
        location: "us",
        note: "SMS and Verify; off for the pilot (E-7) until the DPA is in place.",
      },
      didit: {
        use: "transfer_basis",
        location: "eu",
        note: "Identity checks; off for the pilot (P-12) until the DPA is in place.",
      },
      anthropic: {
        use: "abroad_exception",
        location: "us",
        note: "Owner 2026-11-12: AI processing abroad is a recorded exception; nothing is stored there. Off until the DPIA is signed.",
      },
      bedrock: {
        use: "abroad_exception",
        location: "eu-north-1",
        note: "Z.ai GLM-5 only (not offered in me-central-1); the same recorded exception as Anthropic.",
      },
      textract: OFF("OCR runs in eu-west-1 only; stays off for UAE academies (owner 2026-11-12)."),
      fileScan: {
        use: "in_region",
        location: "me-central-1",
        note: "Malware scanning must run inside the region; the scan bucket moves into me-central-1 (ADR 0046 §8).",
      },
      sentry: {
        use: "no_personal_data",
        location: "eu",
        note: "No user, IP, screenshot or replay (ADR 0008).",
      },
      posthog: {
        use: "no_personal_data",
        location: "eu",
        note: "Catalogued props only, consent-gated; off for the pilot (E-6).",
      },
      googleWallet: OFF("Google would store member names abroad (owner 2026-11-12)."),
      cloudflareStream: OFF("Until Cloudflare confirms in-region processing (owner 2026-11-12)."),
    },
  },
  {
    id: "ksa",
    name: { en: "Saudi Arabia", ar: "المملكة العربية السعودية", ru: "Саудовская Аравия" },
    shortName: { en: "KSA", ar: "السعودية", ru: "КСА" },
    country: "SA",
    status: "coming_soon",
    default: false,
    cloud: "aws",
    // AWS has announced its Saudi region for December 2026 but publishes no region code yet:
    // confirm the code (and Encore's support for it) at launch, then fill it in (ADR 0046).
    cloudRegion: null,
    environments: [],
    hosting: null,
    // Regional API hosts are `api.<region>.academorix.com`; today's `api.academorix.com` is the UAE.
    apiOrigin: { staging: null, production: "https://api.ksa.academorix.com" },
    processors: {
      stripe: OFF("Not open yet."),
      resend: OFF("Not open yet."),
      twilio: OFF("Not open yet."),
      didit: OFF("Not open yet."),
      anthropic: OFF("Not open yet."),
      bedrock: OFF("Not open yet."),
      textract: OFF("Not open yet."),
      fileScan: OFF("Not open yet."),
      sentry: OFF("Not open yet."),
      posthog: OFF("Not open yet."),
      googleWallet: OFF("Not open yet."),
      cloudflareStream: OFF("Not open yet."),
    },
  },
  {
    // Planned (owner, 2026-11-13): an option for GCC academies; listed for planning, shown nowhere.
    id: "bhr",
    name: { en: "Bahrain", ar: "البحرين", ru: "Бахрейн" },
    shortName: { en: "Bahrain", ar: "البحرين", ru: "Бахрейн" },
    country: "BH",
    status: "planned",
    default: false,
    cloud: "aws",
    cloudRegion: "me-south-1",
    environments: [],
    hosting: null,
    apiOrigin: { staging: null, production: "https://api.bhr.academorix.com" },
    processors: {
      stripe: OFF("Not open."),
      resend: OFF("Not open."),
      twilio: OFF("Not open."),
      didit: OFF("Not open."),
      anthropic: OFF("Not open."),
      bedrock: OFF("Not open."),
      textract: OFF("Not open."),
      fileScan: OFF("Not open."),
      sentry: OFF("Not open."),
      posthog: OFF("Not open."),
      googleWallet: OFF("Not open."),
      cloudflareStream: OFF("Not open."),
    },
  },
];

/** Every region id, in display order. */
export const DATA_REGION_IDS: readonly DataRegionId[] = DATA_REGION_REGISTRY.map((r) => r.id);

/**
 * Where academy data is hosted, in full: the privacy policy's "International transfers" clause
 * (v1.0 §10). Not the help centre (ACA-2124: help.academorix.com is not served yet).
 */
export const DATA_REGION_HELP_URL = "https://academorix.com/legal/privacy#transfers";

export const isDataRegionId = (v: unknown): v is DataRegionId =>
  typeof v === "string" && (DATA_REGION_IDS as readonly string[]).includes(v);

/** One region by id; undefined for an id the registry does not hold. */
export function dataRegion(id: string): DataRegion | undefined {
  return DATA_REGION_REGISTRY.find((r) => r.id === id);
}

/** The default region (exactly one; `dataRegionRegistryProblems` checks it). */
export function defaultDataRegion(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion {
  return registry.find((r) => r.default) ?? registry[0]!;
}

/**
 * Regions any UI may show: live ones and the ones coming soon. `planned` regions are left out.
 */
export function shownDataRegions(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion[] {
  return registry.filter((r) => r.status === "live" || r.status === "coming_soon");
}

/** Regions academies can be created in today. */
export function liveDataRegions(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion[] {
  return registry.filter((r) => r.status === "live");
}

/**
 * The region an Encore environment serves, by its name. An unknown name (a local run, a test,
 * a preview) belongs to the default region, so with one region every environment is the UAE.
 */
export function regionForEncoreEnv(
  envName: string,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion {
  return (
    registry.find((r) => r.environments.some((e) => e.name === envName)) ??
    defaultDataRegion(registry)
  );
}

/** A region's display name in a catalogue locale (English for any other). */
export function dataRegionName(region: DataRegion, locale: string): string {
  return pick(region.name, locale);
}

/**
 * Where a region's data is hosted today, in a catalogue locale (English for any other): the words
 * and the notice line every "Data hosted in" screen shows (ACA-2125). `name` is the place alone
 * ("Milan, Italy", ACA-2872 r4). Null for a region not open.
 */
export function dataRegionHosting(
  region: DataRegion,
  locale: string,
): { country: string; name: string; note: string; stored: string; storedIn: string } | null {
  if (!region.hosting) return null;
  return {
    country: region.hosting.country,
    name: pick(region.hosting.name, locale),
    note: pick(region.hosting.note, locale),
    stored: pick(region.hosting.stored, locale),
    storedIn: pick(region.hosting.storedIn, locale),
  };
}

/** A region's short name ("UAE") for a chip, in a catalogue locale (English for any other). */
export function dataRegionShortName(region: DataRegion, locale: string): string {
  return pick(region.shortName, locale);
}

function pick(names: DataRegion["name"], locale: string): string {
  const lang = locale.slice(0, 2);
  return lang === "ar" ? names.ar : lang === "ru" ? names.ru : names.en;
}

/**
 * What is wrong with a registry ([] = nothing): exactly one default, the default is live, ids
 * unique, every live region has a cloud region, an environment per stage and a production
 * origin, and no Encore environment serves two regions.
 */
export function dataRegionRegistryProblems(registry: readonly DataRegion[]): string[] {
  const out: string[] = [];
  const defaults = registry.filter((r) => r.default);
  if (defaults.length !== 1)
    out.push(`expected exactly one default region, found ${defaults.length}`);
  if (defaults[0] && defaults[0].status !== "live") out.push("the default region must be live");
  const ids = new Set<string>();
  const envs = new Map<string, string>();
  for (const r of registry) {
    if (ids.has(r.id)) out.push(`duplicate region id ${r.id}`);
    ids.add(r.id);
    if (!/^[a-z]{2,8}$/.test(r.id)) out.push(`region id ${r.id} must be 2-8 lowercase letters`);
    for (const e of r.environments) {
      const other = envs.get(e.name);
      if (other && other !== r.id) out.push(`environment ${e.name} serves ${other} and ${r.id}`);
      envs.set(e.name, r.id);
    }
    if (r.status !== "live") continue;
    if (!r.cloudRegion) out.push(`live region ${r.id} has no cloud region`);
    // a live region's chip and sign-up card say where its data is stored (ACA-2543 r4)
    if (!r.hosting) out.push(`live region ${r.id} has no hosting text`);
    if (!r.apiOrigin.production) out.push(`live region ${r.id} has no production API origin`);
    for (const stage of ["staging", "production"] as const)
      if (!r.environments.some((e) => e.stage === stage && e.role === "primary"))
        out.push(`live region ${r.id} has no primary ${stage} environment`);
  }
  return out;
}

// Every outside processor, in one typed list (the Data residency page and /trust read it): see processors.ts.
export * from "./processors";
